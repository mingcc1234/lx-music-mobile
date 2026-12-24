import BackgroundTimer from 'react-native-background-timer'
import { destroy, loadScript, onScriptAction, sendAction, setUserApiUpdateInfo } from '@/utils/nativeModules/userApi'
import { getUserApiList, getUserApiScript } from '@/utils/data'
import { state as userApiState } from '@/store/userApi'
import { fetchData } from '@/core/init/userApi/request'

const POOL_INSTANCE_PREFIX = 'pool:'
const INIT_TIMEOUT = 8_000
const REQUEST_TIMEOUT = 8_000
const MAX_CONCURRENT_LOADS = 6

export interface PoolMusicUrlApi {
  getMusicUrl: (songInfo: any, type: LX.Quality) => { promise: Promise<{ url: string, type: LX.Quality }> }
}

export interface PoolSourceInstance {
  apiId: string
  instanceId: string
  sources: LX.UserApi.UserApiSources
  qualityList: LX.QualityList
  apis: Partial<Record<LX.OnlineSource, PoolMusicUrlApi>>
  readyAt: number
}

interface PoolEntry {
  apiId: string
  instanceId: string
  ready: boolean
  readyAt: number
  sources?: LX.UserApi.UserApiSources
  qualityList: LX.QualityList
  apis: Partial<Record<LX.OnlineSource, PoolMusicUrlApi>>
  loadingPromise?: Promise<PoolSourceInstance | null>
  initWaiter?: (result: { status: boolean, errorMessage?: string, info?: { sources?: LX.UserApi.UserApiSources } }) => void
}

const entries = new Map<string, PoolEntry>()
const entriesByInstance = new Map<string, PoolEntry>()
const requestWaiters = new Map<string, { resolve: (value: any) => void, reject: (err: Error) => void, timer: number }>()
const scriptRequests = new Map<string, { request: Promise<any>, abort: () => void }>()

let listenerReady = false
let activeLoads = 0
const loadWaiters: Array<() => void> = []
let requestKeySeq = 0
let instanceSeq = 0

const acquireLoadSlot = async(): Promise<void> => {
  if (activeLoads < MAX_CONCURRENT_LOADS) {
    activeLoads++
    return
  }
  await new Promise<void>((resolve) => {
    loadWaiters.push(resolve)
  })
}

const releaseLoadSlot = () => {
  const next = loadWaiters.shift()
  if (next) next()
  else activeLoads--
}

const getEntryByInstanceId = (instanceId: string): PoolEntry | undefined => {
  return entriesByInstance.get(instanceId)
}

const handleInit = (entry: PoolEntry, data: { status: boolean, errorMessage?: string, info?: { sources?: LX.UserApi.UserApiSources } }) => {
  const waiter = entry.initWaiter
  if (!waiter) return
  entry.initWaiter = undefined
  waiter(data)
}

interface ScriptRequestOptions { [key: string]: any, timeout?: number }

const handleScriptRequest = (instanceId: string, data: { requestKey: string, url: string, options: ScriptRequestOptions }) => {
  const key = `${instanceId}::${data.requestKey}`
  const req = fetchData(data.url, data.options)
  req.request.then(response => {
    sendAction('response', {
      error: null,
      requestKey: data.requestKey,
      response,
    }, instanceId)
  }).catch(err => {
    sendAction('response', {
      error: err?.message ?? 'request failed',
      requestKey: data.requestKey,
      response: null,
    }, instanceId)
  }).finally(() => {
    scriptRequests.delete(key)
  })
  scriptRequests.set(key, req)
}

const handleInstanceResponse = (instanceId: string, data: { requestKey: string, status: boolean, errorMessage?: string, result?: any }) => {
  const key = `${instanceId}::${data.requestKey}`
  const waiter = requestWaiters.get(key)
  if (!waiter) return
  requestWaiters.delete(key)
  BackgroundTimer.clearTimeout(waiter.timer)
  if (data.status) waiter.resolve(data.result)
  else waiter.reject(new Error(data.errorMessage ?? 'failed'))
}

const ensureListener = () => {
  if (listenerReady) return
  listenerReady = true
  onScriptAction((event) => {
    if (!event.instanceId.startsWith(POOL_INSTANCE_PREFIX)) return
    const instanceId = event.instanceId
    const entry = getEntryByInstanceId(instanceId)
    switch (event.action) {
      case 'init':
        if (entry) {
          handleInit(entry, event.data as unknown as { status: boolean, errorMessage?: string, info?: { sources?: LX.UserApi.UserApiSources } })
        }
        break
      case 'request':
        handleScriptRequest(instanceId, event.data as unknown as { requestKey: string, url: string, options: ScriptRequestOptions })
        break
      case 'cancelRequest': {
        const key = `${instanceId}::${event.data as unknown as string}`
        const target = scriptRequests.get(key)
        if (target) {
          scriptRequests.delete(key)
          target.abort()
        }
        break
      }
      case 'response':
        handleInstanceResponse(instanceId, event.data as unknown as { requestKey: string, status: boolean, errorMessage?: string, result?: any })
        break
      case 'showUpdateAlert': {
        if (!entry) break
        const info = event.data as unknown as { log?: string, updateUrl?: string }
        setUserApiUpdateInfo(entry.apiId, { log: info.log, updateUrl: info.updateUrl })
        break
      }
      default:
        break
    }
  })
}

const sendInstanceRequest = async(instanceId: string, data: any, timeout = REQUEST_TIMEOUT): Promise<any> => {
  const requestKey = `poolreq__${Date.now()}__${++requestKeySeq}`
  return await new Promise((resolve, reject) => {
    const key = `${instanceId}::${requestKey}`
    const timer = BackgroundTimer.setTimeout(() => {
      requestWaiters.delete(key)
      reject(new Error('request timeout'))
    }, timeout)
    requestWaiters.set(key, { resolve, reject, timer })
    sendAction('request', { requestKey, data }, instanceId)
  })
}

const buildInstanceApis = (entry: PoolEntry, sources: LX.UserApi.UserApiSources) => {
  const apis: Partial<Record<LX.OnlineSource, PoolMusicUrlApi>> = {}
  const qualityList: LX.QualityList = {}
  for (const [source, sourceInfo] of Object.entries(sources)) {
    if (!sourceInfo || sourceInfo.type !== 'music') continue
    qualityList[source as LX.Source] = sourceInfo.qualitys
    if (!sourceInfo.actions?.includes('musicUrl')) continue
    apis[source as LX.OnlineSource] = {
      getMusicUrl: (songInfo, type) => {
        return {
          promise: sendInstanceRequest(entry.instanceId, {
            source,
            action: 'musicUrl',
            info: {
              type,
              musicInfo: songInfo,
            },
          }).then((res: any) => {
            return { type, url: res?.data?.url as string }
          }),
        }
      },
    }
  }
  return { apis, qualityList }
}

const toInstance = (entry: PoolEntry): PoolSourceInstance | null => {
  if (!entry.ready || !entry.sources) return null
  return {
    apiId: entry.apiId,
    instanceId: entry.instanceId,
    sources: entry.sources,
    qualityList: entry.qualityList,
    apis: entry.apis,
    readyAt: entry.readyAt,
  }
}

const doLoad = async(entry: PoolEntry): Promise<PoolSourceInstance | null> => {
  let info = userApiState.list.find(api => api.id === entry.apiId)
  if (!info) {
    const list = await getUserApiList().catch(() => [])
    info = list.find(api => api.id === entry.apiId)
  }
  if (!info) return null
  const script = await getUserApiScript(entry.apiId).catch(() => '')
  if (!script) return null
  await acquireLoadSlot()
  try {
    if (entry.ready) return toInstance(entry)
    const initPromise = new Promise<{ status: boolean, errorMessage?: string, info?: { sources?: LX.UserApi.UserApiSources } }>((resolve) => {
      const timer = BackgroundTimer.setTimeout(() => {
        entry.initWaiter = undefined
        resolve({ status: false, errorMessage: 'init timeout' })
      }, INIT_TIMEOUT)
      entry.initWaiter = (result) => {
        BackgroundTimer.clearTimeout(timer)
        resolve(result)
      }
    })
    loadScript({ ...info, script }, entry.instanceId)
    const result = await initPromise
    if (!result.status || !result.info?.sources) {
      try { destroy(entry.instanceId) } catch {}
      return null
    }
    entry.sources = result.info.sources
    const { apis, qualityList } = buildInstanceApis(entry, result.info.sources)
    entry.apis = apis
    entry.qualityList = qualityList
    entry.ready = true
    entry.readyAt = Date.now()
    return toInstance(entry)
  } catch {
    try { destroy(entry.instanceId) } catch {}
    return null
  } finally {
    releaseLoadSlot()
  }
}

/**
 * 获取（必要时加载）一个音源的独立并发实例
 */
export const getPoolSource = async(apiId: string): Promise<PoolSourceInstance | null> => {
  ensureListener()
  let entry = entries.get(apiId)
  if (entry) {
    if (entry.ready) return toInstance(entry)
    if (entry.loadingPromise) return entry.loadingPromise
  } else {
    const instanceId = `${POOL_INSTANCE_PREFIX}${apiId}:${++instanceSeq}`
    entry = {
      apiId,
      instanceId,
      ready: false,
      readyAt: 0,
      qualityList: {},
      apis: {},
    }
    entries.set(apiId, entry)
    entriesByInstance.set(instanceId, entry)
  }
  const loadPromise = doLoad(entry)
  entry.loadingPromise = loadPromise
  try {
    return await loadPromise
  } finally {
    if (entry.loadingPromise === loadPromise) entry.loadingPromise = undefined
  }
}

export const destroyPoolSource = (apiId: string) => {
  const entry = entries.get(apiId)
  if (!entry) return
  entries.delete(apiId)
  entriesByInstance.delete(entry.instanceId)
  try { destroy(entry.instanceId) } catch {}
}

export const destroyAllPoolSources = () => {
  for (const apiId of [...entries.keys()]) destroyPoolSource(apiId)
}

export const reloadPoolSource = (apiId: string) => {
  destroyPoolSource(apiId)
}
