/* eslint-disable @typescript-eslint/no-var-requires */
import manifestJson from '@/resources/userApi/index.json'
import recommendedScriptsJson from '@/resources/userApi/scripts.recommended.json'
import settingState from '@/store/setting/state'
import { state as userApiState } from '@/store/userApi'
import { updateSetting } from '@/core/common'
import { importUserApi, removeUserApi, updateUserApiScript } from '@/core/userApi'
import { clearProbeApiId, setApiSource, setApiSourceForProbe } from '@/core/apiSource'
import { getUserApiList, getUserApiScript, saveMusicUrl } from '@/utils/data'
import { getUserApiUpdateInfo } from '@/utils/nativeModules/userApi'
import { httpFetch } from '@/utils/request'
import { getData, saveData } from '@/plugins/storage'
import { storageDataPrefix } from '@/config/constant'
import { toNewMusicInfo, toOldMusicInfo } from '@/utils'
import { log as writeLog } from '@/utils/log'
import { toast } from '@/utils/tools'
import musicSdk from '@/utils/musicSdk'
import { inspectMusicUrl, isLikelyPreviewByLength } from '@/core/music/urlCheck'
import { destroyPoolSource, getPoolSource } from '@/core/sourcePool'
import BackgroundTimer from 'react-native-background-timer'

export interface BuiltinSourceMeta {
  id: string
  file: string
  name: string
  version: string
  author: string
  sizeKB: number
  upstreamUrl: string
  recommended: boolean
}

interface BuiltinManifest {
  upstream: string
  updatedAt: string
  sourceCount: number
  sources: BuiltinSourceMeta[]
}

interface BuiltinSourceMapping {
  apiId: string
  version: string
}

interface BuiltinImportResult {
  apiId: string
  version: string
  updated: boolean
  replacedApiId?: string
}

export type SourceFailCode = 'init_timeout' | 'init_failed' | 'import_failed' | 'platform_unsupported' | 'empty_url' | 'request_failed'

export interface SourceFailReason {
  code: SourceFailCode
  detail?: string
  at: number
}

interface SourceStatsItem {
  ok: number
  fail: number
  lastAt: number
  lastError?: SourceFailReason
  speedMs?: number
}

type SourceStats = Record<string, SourceStatsItem>

export interface BuiltinSourceStatus {
  slug: string
  speedMs?: number
  lastError?: SourceFailReason
  usable: boolean
}

export interface SamePlatformSwitchResult {
  url: string
  quality: LX.Quality
  musicInfo: LX.Music.MusicInfoOnline
  isFromCache: boolean
  apiId: string
  sourceName: string
}

const builtinManifest = manifestJson as BuiltinManifest
const recommendedScripts = recommendedScriptsJson as Record<string, string>
const API_INIT_TIMEOUT = 6000
const PROBE_INIT_TIMEOUT = 10000
const MAX_TRY_SOURCES = 5
const TOGGLE_CACHE_TTL = 7 * 24 * 60 * 60 * 1000
const TRY_QUALITYS_LIST = ['flac24bit', 'flac', '320k'] as const
const PROBE_KEYWORD = '周杰伦 晴天'
const PROBE_SEARCH_TIMEOUT = 6000
const PROBE_URL_TIMEOUT = 6000
const PROBE_PLATFORMS: LX.OnlineSource[] = ['wy', 'tx', 'kw', 'kg', 'mg']

let extraScripts: Record<string, string> | null = null
let mappingCache: Record<string, BuiltinSourceMapping> | null = null
let statsCache: SourceStats | null = null
let switchQueue: Promise<unknown> = Promise.resolve()
let switchDepth = 0
let playRequestPending = 0
let probeActive = false
let abortProbe: (() => void) | null = null
let probeDonePromise: Promise<void> = Promise.resolve()
let resolveProbeDone: (() => void) | null = null
let sourceSelfCheckPromise: Promise<void> | null = null

export const isBuiltinSourceSwitching = () => switchDepth > 0
export const beginMusicUrlRequest = () => {
  playRequestPending += 1
}
export const endMusicUrlRequest = () => {
  playRequestPending -= 1
}
export const isMusicUrlRequestPending = () => playRequestPending > 0

const sleep = async(ms: number): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms)
})

const getExtraScripts = (): Record<string, string> => {
  if (extraScripts == null) {
    // 非推荐源脚本体积较大，按需懒加载
    extraScripts = require('../resources/userApi/scripts.extra.json') as Record<string, string>
  }
  return extraScripts
}

const getBuiltinScript = (slug: string): string => {
  if (recommendedScripts[slug]) return recommendedScripts[slug]
  return getExtraScripts()[slug] ?? ''
}

const truncateSourceName = (name: string) => name.length > 24 ? name.substring(0, 24) + '...' : name

const getMappingMap = async(): Promise<Record<string, BuiltinSourceMapping>> => {
  if (mappingCache == null) {
    // eslint-disable-next-line require-atomic-updates
    mappingCache = await getData<Record<string, BuiltinSourceMapping>>(storageDataPrefix.carBuiltinSourceMap) ?? {}
  }
  return mappingCache
}

const saveMappingMap = async(map: Record<string, BuiltinSourceMapping>) => {
  mappingCache = map
  await saveData(storageDataPrefix.carBuiltinSourceMap, map)
}

const getStatsMap = async(): Promise<SourceStats> => {
  if (statsCache == null) {
    // eslint-disable-next-line require-atomic-updates
    statsCache = await getData<SourceStats>(storageDataPrefix.carSourceStats) ?? {}
  }
  return statsCache
}

export const getEnabledBuiltinIds = (): string[] => {
  const raw = settingState.setting['car.builtinSources'] ?? ''
  const ids = raw.split(',').map(id => id.trim()).filter(Boolean)
  return ids.filter(id => builtinManifest.sources.some(source => source.id === id))
}

const disposePoolSourceBySlug = async(slug: string) => {
  try {
    const mapping = await getMappingMap()
    const apiId = mapping[slug]?.apiId
    if (apiId) destroyPoolSource(apiId)
  } catch {}
}

export const setEnabledBuiltinIds = (ids: string[]) => {
  const prevIds = getEnabledBuiltinIds()
  const list: string[] = []
  for (const id of ids) {
    if (!list.includes(id) && builtinManifest.sources.some(source => source.id === id)) list.push(id)
  }
  updateSetting({ 'car.builtinSources': list.join(',') })
  // 被停用的内置音源释放并发实例，避免占用内存
  for (const slug of prevIds) {
    if (!list.includes(slug)) void disposePoolSourceBySlug(slug)
  }
}

export const recordSourceResult = async(slug: string, success: boolean, reason?: SourceFailReason, speedMs?: number) => {
  try {
    const stats = await getStatsMap()
    const item = stats[slug] ?? { ok: 0, fail: 0, lastAt: 0 }
    if (success) {
      item.ok += 1
      delete item.lastError
      if (speedMs != null) item.speedMs = Math.max(0, Math.round(speedMs))
    } else {
      item.fail += 1
      if (reason) item.lastError = reason
    }
    item.lastAt = Date.now()
    stats[slug] = item
    await saveData(storageDataPrefix.carSourceStats, stats)
  } catch {}
  global.state_event.carSourceStatusUpdated()
}

/**
 * 清除指定内置音源的历史失败记录与测速结果，用于重新启用或音源脚本更新后重新评估
 */
const clearSourceFailure = async(slugs: string[]) => {
  if (!slugs.length) return
  try {
    const stats = await getStatsMap()
    let changed = false
    for (const slug of slugs) {
      const item = stats[slug]
      if (!item) continue
      if (item.lastError == null && item.speedMs == null) continue
      delete item.lastError
      delete item.speedMs
      changed = true
    }
    if (!changed) return
    await saveData(storageDataPrefix.carSourceStats, stats)
    global.state_event.carSourceStatusUpdated()
  } catch {}
}

/**
 * 获取内置音源状态映射（key 为自定义源 apiId），用于界面展示速度、失败原因及排序
 */
export const getBuiltinSourceStatusMap = async(): Promise<Record<string, BuiltinSourceStatus>> => {
  const mapping = await getMappingMap()
  const stats = await getStatsMap()
  const enabledIds = getEnabledBuiltinIds()
  const map: Record<string, BuiltinSourceStatus> = {}
  for (const [slug, mapped] of Object.entries(mapping)) {
    if (!mapped?.apiId) continue
    const stat = stats[slug]
    map[mapped.apiId] = {
      slug,
      speedMs: stat?.speedMs,
      lastError: stat?.lastError,
      usable: enabledIds.includes(slug),
    }
  }
  return map
}

/**
 * 按可用性与已测得的音源速度从快到慢排序返回已启用内置源，最近失败过的音源排在最后但仍保留作为候选
 */
export const getOrderedEnabledBuiltinIds = async(): Promise<string[]> => {
  const ids = getEnabledBuiltinIds()
  const stats = await getStatsMap()
  return ids
    .map((id, index) => ({ id, index, speedMs: stats[id]?.speedMs, lastError: stats[id]?.lastError }))
    .sort((a, b) => {
      const aFailed = a.lastError != null
      const bFailed = b.lastError != null
      if (aFailed !== bFailed) return aFailed ? 1 : -1
      if (aFailed && bFailed) return a.index - b.index
      if (a.speedMs == null && b.speedMs == null) return a.index - b.index
      if (a.speedMs == null) return 1
      if (b.speedMs == null) return -1
      return a.speedMs - b.speedMs || a.index - b.index
    })
    .map(item => item.id)
}

const sortEnabledBuiltinIdsBySpeed = async(): Promise<string[]> => {
  const sorted = await getOrderedEnabledBuiltinIds()
  const current = getEnabledBuiltinIds()
  if (sorted.join(',') !== current.join(',')) setEnabledBuiltinIds(sorted)
  return sorted
}

const truncateDetail = (text: string): string => text.length > 200 ? text.slice(0, 200) + '...' : text

const getErrorDetail = (err: unknown): string => {
  let message = ''
  if (err instanceof Error) message = err.message
  else if (typeof err === 'string') message = err
  else if (err && typeof err === 'object' && 'message' in err) message = String((err as { message?: unknown }).message ?? '')
  return message.trim()
}

const getFailureReasonFromError = (err: unknown): SourceFailReason => {
  const detail = getErrorDetail(err)
  if (detail === 'source init failed') {
    const message = userApiState.status.message
    const initDetail = message && message !== 'initing' ? message : ''
    return {
      code: initDetail ? 'init_failed' : 'init_timeout',
      detail: initDetail ? truncateDetail(initDetail) : undefined,
      at: Date.now(),
    }
  }
  if (detail === 'empty url' || detail === 'unplayable url') return { code: 'empty_url', at: Date.now() }
  return {
    code: 'request_failed',
    detail: detail ? truncateDetail(detail) : undefined,
    at: Date.now(),
  }
}

/**
 * 停用内置音源并记录停用原因（用于获取歌曲失败/初始化失败）
 */
const stopBuiltinSource = async(slug: string, reason: SourceFailReason) => {
  const enabledIds = getEnabledBuiltinIds()
  if (enabledIds.includes(slug)) setEnabledBuiltinIds(enabledIds.filter(id => id !== slug))
  else void disposePoolSourceBySlug(slug)
  await recordSourceResult(slug, false, reason)
  const meta = builtinManifest.sources.find(source => source.id === slug)
  writeLog.info(`[carSources] 音源已停用：${meta?.name ?? slug}(${slug})，原因：${reason.code}${reason.detail ? ` - ${reason.detail}` : ''}`)
}

const getBuiltinSlugByApiId = async(apiId: string): Promise<string> => {
  if (!apiId.startsWith('user_api')) return ''
  const mapping = await getMappingMap()
  return Object.keys(mapping).find(slug => mapping[slug].apiId === apiId) ?? ''
}

const SOURCE_UPDATE_TIMEOUT = 15_000
const SOURCE_UPDATE_MAX_SIZE = 9_000_000
const BUILTIN_AUTO_UPDATE_INTERVAL = 24 * 60 * 60 * 1000
const BUILTIN_AUTO_UPDATE_CONCURRENCY = 3
const UPDATE_URL_KEYS = ['url', 'scriptUrl', 'script_url', 'downloadUrl', 'download_url', 'updateUrl', 'update_url']

export type SourceUpdateStatus = 'updated' | 'latest' | 'unsupported' | 'failed'
export interface SourceUpdateResult {
  status: SourceUpdateStatus
  version?: string
  message?: string
}

const sourceUpdateTasks = new Map<string, Promise<SourceUpdateResult>>()

const normalizeScriptContent = (script: string): string => script.replace(/\r\n/g, '\n').trim()

const isUserApiScriptContent = (text: string): boolean => {
  return text.length <= SOURCE_UPDATE_MAX_SIZE && /^\/\*[\S\s]+?\*\//.test(text)
}

const collectUpdateUrlsFromJson = (data: unknown): string[] => {
  const urls: string[] = []
  const visit = (value: unknown, depth: number) => {
    if (value == null || depth > 4) return
    if (Array.isArray(value)) {
      value.forEach(item => { visit(item, depth + 1) })
      return
    }
    if (typeof value !== 'object') return
    const record = value as Record<string, unknown>
    for (const key of UPDATE_URL_KEYS) {
      const candidate = record[key]
      if (typeof candidate === 'string' && /^https?:\/\//i.test(candidate) && !urls.includes(candidate)) {
        urls.push(candidate)
      }
    }
    for (const [key, child] of Object.entries(record)) {
      if (UPDATE_URL_KEYS.includes(key)) continue
      visit(child, depth + 1)
    }
  }
  visit(data, 0)
  return urls
}

const fetchUpdateScript = async(url: string, visited: Set<string> = new Set(), depth = 0): Promise<string | null> => {
  if (depth > 2 || visited.has(url)) return null
  visited.add(url)
  const resp = await httpFetch(url, {
    method: 'get',
    timeout: SOURCE_UPDATE_TIMEOUT,
    headers: { Accept: '*/*' },
  }).promise
  if (resp.statusCode && (resp.statusCode < 200 || resp.statusCode >= 300)) return null
  let body = resp.body as unknown
  if (typeof body === 'string') {
    if (isUserApiScriptContent(body)) return body
    try {
      body = JSON.parse(body)
    } catch {
      return null
    }
  }
  if (!body || typeof body !== 'object') return null
  for (const nextUrl of collectUpdateUrlsFromJson(body)) {
    const script = await fetchUpdateScript(nextUrl, visited, depth + 1).catch(() => null)
    if (script) return script
  }
  return null
}

const toJsdelivrUrl = (url: string): string => {
  const match = /^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i.exec(url)
  return match ? `https://cdn.jsdelivr.net/gh/${match[1]}/${match[2]}@${match[3]}/${match[4]}` : ''
}

const getSourceUpdateUrls = async(apiId: string, preferredUrl?: string): Promise<string[]> => {
  const urls: string[] = []
  const add = (url?: string | null) => {
    const trimmed = url?.trim()
    if (trimmed && /^https?:\/\//i.test(trimmed) && !urls.includes(trimmed)) urls.push(trimmed)
  }
  add(preferredUrl)
  add(getUserApiUpdateInfo(apiId)?.updateUrl)
  const slug = await getBuiltinSlugByApiId(apiId)
  if (slug) {
    const upstreamUrl = builtinManifest.sources.find(source => source.id === slug)?.upstreamUrl
    add(upstreamUrl)
    if (upstreamUrl) add(toJsdelivrUrl(upstreamUrl))
  }
  return urls
}

const doUpdateSourceScript = async(apiId: string, preferredUrl?: string): Promise<SourceUpdateResult> => {
  const currentScript = await getUserApiScript(apiId)
  if (!currentScript) return { status: 'failed', message: 'script not found' }
  const urls = await getSourceUpdateUrls(apiId, preferredUrl)
  if (!urls.length) return { status: 'unsupported' }
  const currentNorm = normalizeScriptContent(currentScript)
  let lastError = ''
  for (const url of urls) {
    let script: string | null = null
    try {
      script = await fetchUpdateScript(url)
    } catch (err) {
      lastError = getErrorDetail(err)
      continue
    }
    if (!script) continue
    if (normalizeScriptContent(script) === currentNorm) return { status: 'latest' }
    try {
      const info = await updateUserApiScript(apiId, script)
      const slug = await getBuiltinSlugByApiId(apiId)
      if (slug) {
        const enabledIds = getEnabledBuiltinIds()
        if (!enabledIds.includes(slug)) setEnabledBuiltinIds([...enabledIds, slug])
        await clearSourceFailure([slug])
      }
      if (settingState.setting['common.apiSource'] === apiId) setApiSource(apiId)
      return { status: 'updated', version: info.version }
    } catch (err) {
      lastError = getErrorDetail(err)
    }
  }
  return { status: 'failed', message: lastError || 'download failed' }
}

/**
 * 更新指定自定义源脚本，优先使用脚本上报的更新地址，其次使用内置源清单的上游地址
 */
export const updateSourceScript = async(apiId: string, preferredUrl?: string): Promise<SourceUpdateResult> => {
  const running = sourceUpdateTasks.get(apiId)
  if (running) return running
  const task = doUpdateSourceScript(apiId, preferredUrl).finally(() => {
    sourceUpdateTasks.delete(apiId)
  })
  sourceUpdateTasks.set(apiId, task)
  return task
}

/**
 * 启动后自动检查并更新内置源脚本（默认每天最多检查一次）
 */
export const autoUpdateBuiltinSources = async(): Promise<void> => {
  try {
    const lastCheckedAt = await getData<number>(storageDataPrefix.carSourceUpdateCheckedAt) ?? 0
    if (Date.now() - lastCheckedAt < BUILTIN_AUTO_UPDATE_INTERVAL) return
    const mapping = await getMappingMap()
    const apiIds: string[] = []
    for (const meta of builtinManifest.sources) {
      const apiId = mapping[meta.id]?.apiId
      if (apiId && !apiIds.includes(apiId)) apiIds.push(apiId)
    }
    if (!apiIds.length) return
    let cursor = 0
    const worker = async() => {
      while (cursor < apiIds.length) {
        const apiId = apiIds[cursor++]
        try {
          const result = await updateSourceScript(apiId)
          if (result.status === 'updated') {
            const name = userApiState.list.find(api => api.id === apiId)?.name ?? apiId
            writeLog.info(`[carSources] 音源已自动更新：${name}${result.version ? ` (${result.version})` : ''}`)
          }
        } catch (err) {
          writeLog.warn(`[carSources] 音源自动更新失败：${apiId} - ${getErrorDetail(err)}`)
        }
      }
    }
    const workers: Array<Promise<void>> = []
    for (let i = 0; i < Math.min(BUILTIN_AUTO_UPDATE_CONCURRENCY, apiIds.length); i++) workers.push(worker())
    await Promise.all(workers)
    await saveData(storageDataPrefix.carSourceUpdateCheckedAt, Date.now())
  } catch (err) {
    console.log(err)
  }
}

/**
 * 旧版本默认只启用 4 个推荐源，升级后默认改为启用全部内置源
 */
const LEGACY_DEFAULT_BUILTIN_IDS = ['huibq', 'huanyin', 'changqing', 'qingliang']

/**
 * 同步内置音源清单：
 * - 首次运行（或从旧版 4 推荐源升级）时补齐全部内置源并清理旧的失败记录
 * - 后续清单新增音源时自动追加到启用列表
 */
export const migrateBuiltinSourceDefaults = async() => {
  const manifestIds = builtinManifest.sources.map(source => source.id)
  let knownIds: string[] = []
  try {
    const rawKnown = await getData<string>(storageDataPrefix.carBuiltinKnownIds)
    if (typeof rawKnown === 'string') knownIds = rawKnown.split(',').map(id => id.trim()).filter(Boolean)
  } catch {}
  const isFirstSync = knownIds.length === 0
  const enabledIds = getEnabledBuiltinIds()
  const isLegacyDefault = enabledIds.length > 0 && enabledIds.every(id => LEGACY_DEFAULT_BUILTIN_IDS.includes(id))
  const missingIds = manifestIds.filter(id => !enabledIds.includes(id))
  const addedIds = isFirstSync || isLegacyDefault
    ? missingIds
    : missingIds.filter(id => !knownIds.includes(id))
  if (addedIds.length) setEnabledBuiltinIds([...enabledIds, ...addedIds])
  if (isFirstSync) {
    await clearSourceFailure(manifestIds)
  } else if (addedIds.length) {
    await clearSourceFailure(addedIds)
  }
  if (isFirstSync || manifestIds.some(id => !knownIds.includes(id))) {
    await saveData(storageDataPrefix.carBuiltinKnownIds, manifestIds.join(','))
  }
}

const getPreferredSourceSlug = async(musicId: string): Promise<string> => {
  try {
    return await getData<string>(`${storageDataPrefix.carSourcePref}${musicId}`) ?? ''
  } catch {
    return ''
  }
}

const savePreferredSource = async(musicId: string, slug: string) => {
  try {
    await saveData(`${storageDataPrefix.carSourcePref}${musicId}`, slug)
  } catch {}
}

/**
 * 确保内置音源已导入自定义源列表，必要时按版本更新
 */
export const ensureBuiltinSourceImported = async(slug: string): Promise<BuiltinImportResult | null> => {
  const meta = builtinManifest.sources.find(source => source.id === slug)
  if (!meta) return null
  const script = getBuiltinScript(slug)
  if (!script) return null
  const mapping = await getMappingMap()
  const userApiList = await getUserApiList()
  const mapped = mapping[slug]
  let existing = mapped ? userApiList.find(api => api.id === mapped.apiId) : undefined
  if (!existing) {
    const expectedName = truncateSourceName(meta.name)
    existing = userApiList.find(api => api.name === expectedName)
  }
  if (existing) {
    // mapping 记录的版本与内置清单一致时，说明已处理过内置脚本（或已通过在线更新到更新版本），无需重新导入内置旧脚本
    if (existing.version === meta.version || mapped?.version === meta.version) {
      if (!mapped || mapped.apiId !== existing.id || mapped.version !== meta.version) {
        await saveMappingMap({ ...mapping, [slug]: { apiId: existing.id, version: meta.version } })
      }
      return { apiId: existing.id, version: existing.version, updated: false }
    }
    await removeUserApi([existing.id])
    // 脚本更新后旧的并发实例已失效，下次匹配时重新加载新脚本
    destroyPoolSource(existing.id)
  }
  const info = await importUserApi(script)
  await saveMappingMap({ ...(await getMappingMap()), [slug]: { apiId: info.id, version: meta.version } })
  if (existing) {
    // 音源脚本版本更新后，清理旧版本的失败记录并重新启用，避免被历史错误永久屏蔽
    const enabledIds = getEnabledBuiltinIds()
    if (!enabledIds.includes(slug)) setEnabledBuiltinIds([...enabledIds, slug])
    await clearSourceFailure([slug])
  }
  if (existing && settingState.setting['common.apiSource'] === existing.id) {
    // 旧脚本被移除且正在使用，先将当前音源指向新脚本 id，由调用方/启动流程负责加载
    updateSetting({ 'common.apiSource': info.id })
  }
  return {
    apiId: info.id,
    version: meta.version,
    updated: true,
    replacedApiId: existing?.id,
  }
}

/**
 * 导入所有已启用的内置音源；返回第一个导入成功源的 apiId
 */
export const ensureEnabledBuiltinSourcesImported = async(): Promise<{ firstApiId: string | null }> => {
  const enabledIds = getEnabledBuiltinIds()
  let firstApiId: string | null = null
  for (const slug of enabledIds) {
    try {
      const imported = await ensureBuiltinSourceImported(slug)
      if (imported && firstApiId == null) firstApiId = imported.apiId
    } catch (err) {
      console.log(err)
      const detail = getErrorDetail(err)
      await stopBuiltinSource(slug, {
        code: 'import_failed',
        detail: detail ? truncateDetail(detail) : undefined,
        at: Date.now(),
      })
    }
  }
  return { firstApiId }
}

const waitApiReady = async(): Promise<void> => {
  if (global.lx.apiInitPromise[1]) return
  await Promise.race([global.lx.apiInitPromise[0], sleep(API_INIT_TIMEOUT)])
}

/**
 * 激活并加载一个内置音源（如已激活且状态正常则直接复用）
 */
export const activateBuiltinSource = async(slug: string): Promise<{ apiId: string, ok: boolean, reason?: SourceFailReason }> => {
  const imported = await ensureBuiltinSourceImported(slug)
  if (!imported) return { apiId: '', ok: false, reason: { code: 'import_failed', at: Date.now() } }
  const currentApiId = settingState.setting['common.apiSource']
  if (currentApiId === imported.apiId && userApiState.status.status && Object.keys(global.lx.qualityList).length > 0) {
    return { apiId: imported.apiId, ok: true }
  }
  await waitApiReady()
  setApiSource(imported.apiId)
  const ok = await Promise.race([
    global.lx.apiInitPromise[0],
    sleep(API_INIT_TIMEOUT).then(() => false),
  ])
  if (ok) return { apiId: imported.apiId, ok: true }
  const message = userApiState.status.message
  const detail = message && message !== 'initing' ? message : ''
  return {
    apiId: imported.apiId,
    ok: false,
    reason: {
      code: detail ? 'init_failed' : 'init_timeout',
      detail: detail ? truncateDetail(detail) : undefined,
      at: Date.now(),
    },
  }
}

interface SelfCheckResult {
  slug: string
  apiId: string
  ok: boolean
  aborted?: boolean
  phase?: 'import' | 'init' | 'url'
  urlTested?: boolean
  speedMs?: number
  reason?: SourceFailReason
}

interface ProbeControl {
  abortPromise: Promise<never>
  isAborted: () => boolean
}

const probeSongCache: Partial<Record<LX.OnlineSource, LX.Music.MusicInfoOnline | null>> = {}

const loadProbeSongs = async(): Promise<void> => {
  await Promise.all(PROBE_PLATFORMS.map(async(platform) => {
    if (platform in probeSongCache) return
    try {
      const musicSearch = (musicSdk[platform] as unknown as {
        musicSearch?: { search: (str: string, page: number, limit: number) => Promise<{ list?: any[] }> }
      }).musicSearch
      if (!musicSearch) {
        probeSongCache[platform] = null
        return
      }
      const result = await Promise.race([
        musicSearch.search(PROBE_KEYWORD, 1, 1),
        sleep(PROBE_SEARCH_TIMEOUT).then(() => null),
      ])
      const item = result?.list?.[0]
      if (!item) {
        probeSongCache[platform] = null
        return
      }
      const musicInfo = toNewMusicInfo(item) as LX.Music.MusicInfoOnline
      if (!musicInfo.meta?._qualitys || !Object.keys(musicInfo.meta._qualitys).length) {
        probeSongCache[platform] = null
        return
      }
      probeSongCache[platform] = musicInfo
    } catch {
      probeSongCache[platform] = null
    }
  }))
}

const getProbeTargets = (qualityList: LX.QualityList) => {
  const targets: Array<{ platform: LX.OnlineSource, musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality }> = []
  for (const platform of PROBE_PLATFORMS) {
    if (!qualityList[platform]) continue
    const musicInfo = probeSongCache[platform]
    if (!musicInfo) continue
    const supported = qualityList[platform] ?? []
    const songQualitys = musicInfo.meta._qualitys
    const quality = (['128k', '320k', 'flac', 'flac24bit'] as LX.Quality[])
      .find(q => supported.includes(q) && songQualitys[q])
    if (quality) targets.push({ platform, musicInfo, quality })
    if (targets.length >= 2) break
  }
  return targets
}

const beginProbeState = (): ProbeControl => {
  probeActive = true
  probeDonePromise = new Promise(resolve => {
    resolveProbeDone = resolve
  })
  let aborted = false
  let abortReject: ((err: Error) => void) | null = null
  const abortPromise = new Promise<never>((resolve, reject) => {
    void resolve
    abortReject = reject
  })
  abortProbe = () => {
    aborted = true
    abortReject?.(new Error('probe aborted'))
  }
  return {
    abortPromise,
    isAborted: () => aborted,
  }
}

const endProbeState = () => {
  probeActive = false
  abortProbe = null
  const resolve = resolveProbeDone
  resolveProbeDone = null
  resolve?.()
}

/**
 * 有播放取 URL 请求时，立即中止当前音源探测并等待恢复原音源，避免播放误用探测中的音源
 */
export const waitForSourceProbeIdle = async(): Promise<void> => {
  if (!probeActive) return
  if (abortProbe) {
    const abort = abortProbe
    abortProbe = null
    abort()
  }
  await probeDonePromise
}

const enqueueSwitchTask = async<T>(task: () => Promise<T>): Promise<T> => {
  const run = switchQueue.then(task)
  switchQueue = run.catch(() => null)
  return await run
}

const probeBuiltinSource = async(slug: string, restoreApiId: string, control: ProbeControl): Promise<SelfCheckResult> => {
  let apiId = ''
  try {
    const imported = await ensureBuiltinSourceImported(slug)
    if (!imported) {
      return { slug, apiId: '', ok: false, phase: 'import', reason: { code: 'import_failed', at: Date.now() } }
    }
    apiId = imported.apiId
    if (control.isAborted()) return { slug, apiId, ok: false, aborted: true }
    const startedAt = Date.now()
    try {
      await setApiSourceForProbe(apiId)
    } catch (err) {
      return {
        slug,
        apiId,
        ok: false,
        phase: 'init',
        reason: { code: 'init_failed', detail: truncateDetail(getErrorDetail(err)), at: Date.now() },
      }
    }
    const initResult = await Promise.race([
      global.lx.apiInitPromise[0],
      control.abortPromise,
      sleep(PROBE_INIT_TIMEOUT).then(() => false),
    ]).catch(() => false)
    if (control.isAborted()) return { slug, apiId, ok: false, aborted: true }
    if (!initResult) {
      const message = userApiState.status.message
      const detail = message && message !== 'initing' ? message : ''
      return {
        slug,
        apiId,
        ok: false,
        phase: 'init',
        reason: {
          code: detail ? 'init_failed' : 'init_timeout',
          detail: detail ? truncateDetail(detail) : undefined,
          at: Date.now(),
        },
      }
    }
    const targets = getProbeTargets(global.lx.qualityList)
    if (!targets.length) return { slug, apiId, ok: true, urlTested: false }
    let lastReason: SourceFailReason | null = null
    for (const target of targets) {
      const api = global.lx.apis[target.platform] as unknown as {
        getMusicUrl?: (songInfo: unknown, type: LX.Quality) => { promise: Promise<{ url?: string }> }
      } | undefined
      if (!api?.getMusicUrl) continue
      try {
        const response = await Promise.race([
          api.getMusicUrl(toOldMusicInfo(target.musicInfo), target.quality).promise,
          control.abortPromise,
          sleep(PROBE_URL_TIMEOUT).then(() => { throw new Error('probe timeout') }),
        ])
        if (control.isAborted()) return { slug, apiId, ok: false, aborted: true }
        if (!response?.url) throw new Error('empty url')
        return { slug, apiId, ok: true, urlTested: true, speedMs: Date.now() - startedAt }
      } catch (err) {
        if (control.isAborted()) return { slug, apiId, ok: false, aborted: true }
        lastReason = getFailureReasonFromError(err)
      }
    }
    if (!lastReason) return { slug, apiId, ok: true, urlTested: false }
    return { slug, apiId, ok: false, phase: 'url', urlTested: true, reason: lastReason }
  } catch (err) {
    return {
      slug,
      apiId,
      ok: false,
      phase: 'init',
      reason: { code: 'init_failed', detail: truncateDetail(getErrorDetail(err)), at: Date.now() },
    }
  } finally {
    clearProbeApiId()
    try {
      if (restoreApiId) {
        setApiSource(restoreApiId)
        await Promise.race([global.lx.apiInitPromise[0], sleep(API_INIT_TIMEOUT).then(() => false)])
      }
    } catch {}
    endProbeState()
  }
}

const chooseRestoreApiId = async(): Promise<string | null> => {
  const candidates = await getOrderedEnabledBuiltinIds()
  for (const slug of candidates) {
    const imported = await ensureBuiltinSourceImported(slug)
    if (imported) return imported.apiId
  }
  return null
}

/**
 * 启动后自检已启用的内置音源：逐个探测初始化与取链，停用不可用音源，并按速度排序
 */
export const startBuiltinSourceSelfCheck = async(): Promise<void> => {
  if (sourceSelfCheckPromise) return sourceSelfCheckPromise
  const run = (async() => {
    const enabledIds = getEnabledBuiltinIds()
    if (!enabledIds.length) return
    writeLog.info(`[carSources] 开始自检内置音源，共 ${enabledIds.length} 个`)
    await loadProbeSongs()
    let restoreApiId = settingState.setting['common.apiSource']
    if (!restoreApiId) {
      const imported = await ensureBuiltinSourceImported(enabledIds[0])
      if (imported) {
        // eslint-disable-next-line require-atomic-updates
        restoreApiId = imported.apiId
        setApiSource(restoreApiId)
      }
    }
    const checkedSlugs = new Set<string>()
    const retriedSlugs = new Set<string>()
    const queue = [...enabledIds]
    while (queue.length) {
      const slug = queue.shift()!
      if (checkedSlugs.has(slug)) continue
      if (!getEnabledBuiltinIds().includes(slug)) continue
      while (isMusicUrlRequestPending() || isBuiltinSourceSwitching() || !global.lx.apiInitPromise[1]) {
        await sleep(100)
      }
      // 同步进入探测状态，避免与播放取 URL 请求产生竞态
      const control = beginProbeState()
      let result: SelfCheckResult
      try {
        result = await enqueueSwitchTask(async() => {
          switchDepth++
          try {
            return await probeBuiltinSource(slug, restoreApiId, control)
          } finally {
            // eslint-disable-next-line require-atomic-updates
            switchDepth--
          }
        })
      } catch (err) {
        endProbeState()
        result = {
          slug,
          apiId: '',
          ok: false,
          phase: 'init',
          reason: { code: 'init_failed', detail: truncateDetail(getErrorDetail(err)), at: Date.now() },
        }
      }
      if (result.aborted) {
        if (!retriedSlugs.has(slug)) {
          retriedSlugs.add(slug)
          queue.push(slug)
        }
        continue
      }
      checkedSlugs.add(slug)
      if (result.ok) {
        await recordSourceResult(slug, true, undefined, result.urlTested ? result.speedMs : undefined)
        continue
      }
      if (result.phase === 'url') {
        // 自检取链失败可能由探测歌曲版权限制或临时波动引起，不据此停用音源，待实际播放失败时再记录
        const name = builtinManifest.sources.find(source => source.id === slug)?.name ?? slug
        const reason = result.reason
        writeLog.info(`[carSources] 音源自检取链失败（保持启用）：${name}(${slug})，原因：${reason?.code ?? 'request_failed'}${reason?.detail ? ` - ${reason.detail}` : ''}`)
        continue
      }
      await stopBuiltinSource(slug, result.reason ?? { code: 'init_failed', at: Date.now() })
      if (result.apiId && result.apiId === restoreApiId) {
        const nextRestoreApiId = await chooseRestoreApiId()
        if (nextRestoreApiId && nextRestoreApiId !== restoreApiId) {
          restoreApiId = nextRestoreApiId
          setApiSource(restoreApiId)
        }
      }
    }
    const sorted = await sortEnabledBuiltinIdsBySpeed()
    const currentApiId = settingState.setting['common.apiSource']
    const currentSlug = await getBuiltinSlugByApiId(currentApiId)
    let targetSlug: string | null = null
    if (currentSlug) {
      // 保留用户当前选择，仅在当前音源已失效/被停用时才切换到最快可用音源
      if (!sorted.includes(currentSlug)) targetSlug = sorted[0] ?? null
    } else if (!currentApiId) {
      targetSlug = sorted[0] ?? null
    }
    if (targetSlug) {
      const candidates = [targetSlug, ...sorted.filter(slug => slug !== targetSlug)]
      for (const slug of candidates) {
        if (!getEnabledBuiltinIds().includes(slug)) continue
        const activation = await activateBuiltinSource(slug)
        if (activation.ok) {
          const name = builtinManifest.sources.find(source => source.id === slug)?.name ?? slug
          writeLog.info(`[carSources] 音源自检完成，当前使用：${name}(${slug})`)
          break
        }
        await stopBuiltinSource(slug, activation.reason ?? { code: 'init_failed', at: Date.now() })
      }
    }
    const finalOrder = await getOrderedEnabledBuiltinIds()
    writeLog.info(`[carSources] 音源自检完成：可用 ${finalOrder.length}/${enabledIds.length}，速度顺序：${finalOrder.join(',')}`)
  })().catch((err) => {
    console.log(err)
  }).finally(() => {
    sourceSelfCheckPromise = null
  })
  sourceSelfCheckPromise = run
  await run
}

export const recordActiveBuiltinSourceSuccess = async(apiId: string, speedMs?: number) => {
  try {
    if (!apiId.startsWith('user_api')) return
    const slug = await getBuiltinSlugByApiId(apiId)
    if (!slug) return
    if (!getEnabledBuiltinIds().includes(slug)) return
    await recordSourceResult(slug, true, undefined, speedMs)
  } catch {}
}

const resolveQuality = (musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality | undefined, qualityList: LX.QualityList): LX.Quality => {
  const playQuality = quality ?? settingState.setting['player.playQuality']
  if (TRY_QUALITYS_LIST.includes(playQuality as typeof TRY_QUALITYS_LIST[number])) {
    const list = qualityList[musicInfo.source]
    const targetQuality = TRY_QUALITYS_LIST
      .slice(TRY_QUALITYS_LIST.indexOf(playQuality as typeof TRY_QUALITYS_LIST[number]))
      .find(q => musicInfo.meta._qualitys[q] && list?.includes(q))
    if (targetQuality) return targetQuality
  }
  return '128k'
}

const parseIntervalSeconds = (interval?: string | null): number => {
  if (!interval) return 0
  const parts = interval.trim().split(':').map(part => Number(part))
  if (!parts.length || parts.some(part => !Number.isFinite(part))) return 0
  return parts.reduce((total, part) => total * 60 + part, 0)
}

const promiseWithTimeout = async<T>(promise: Promise<T>, ms: number, message: string): Promise<T> => {
  let timeoutId: number | null = null
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutId = BackgroundTimer.setTimeout(() => {
      reject(new Error(message))
    }, ms)
  })
  try {
    return await Promise.race([promise, timeoutPromise])
  } finally {
    if (timeoutId != null) BackgroundTimer.clearTimeout(timeoutId)
  }
}

export interface SourceMatchCandidate {
  slug: string
  apiId: string
  sourceName: string
  ok: boolean
  url?: string
  quality?: LX.Quality
  speedMs: number
  matchScore: number
  likelyPreview?: boolean
  reason?: SourceFailReason
}

export interface SourceMatchResult {
  candidates: SourceMatchCandidate[]
  best: SourceMatchCandidate | null
}

export interface MatchMusicOptions {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  excludeSlugs?: string[]
  excludeApiIds?: string[]
  timeoutMs?: number
}

const lastMatchedSourceMap = new Map<string, { slug: string, apiId: string, sourceName: string }>()
// 音源近期初始化失败/超时后短暂跳过，避免每次匹配都被慢音源拖住
const sourceCooldownMap = new Map<string, number>()
const SOURCE_INIT_FAIL_COOLDOWN = 60_000
const SOURCE_TIMEOUT_COOLDOWN = 20_000
const MATCH_EVALUATE_TIMEOUT = 7500

const isSourceCoolingDown = (slug: string): boolean => (sourceCooldownMap.get(slug) ?? 0) > Date.now()
const setSourceCooldown = (slug: string, ms: number) => {
  sourceCooldownMap.set(slug, Date.now() + ms)
}
const clearSourceCooldown = (slug: string) => {
  sourceCooldownMap.delete(slug)
}

/**
 * 最近一次为某首歌匹配成功的音源 slug，用于换源时排除刚失败/正在使用的源，取下一个匹配度高且快的
 */
export const getLastMatchedSourceSlug = (musicId: string): string => lastMatchedSourceMap.get(musicId)?.slug ?? ''

export const isAllSourceMatchEnabled = (): boolean => {
  if (!settingState.setting['player.autoSourceSwitch']) return false
  if (settingState.setting['player.offlineMode']) return false
  return getEnabledBuiltinIds().length > 0
}

const evaluateSourceForMusic = async(slug: string, musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality | undefined, timeoutMs: number): Promise<SourceMatchCandidate | null> => {
  const sourceName = builtinManifest.sources.find(source => source.id === slug)?.name ?? slug
  const imported = await ensureBuiltinSourceImported(slug)
  if (!imported) {
    setSourceCooldown(slug, SOURCE_INIT_FAIL_COOLDOWN)
    return {
      slug,
      apiId: '',
      sourceName,
      ok: false,
      speedMs: 0,
      matchScore: 0,
      reason: { code: 'import_failed', at: Date.now() },
    }
  }
  const startedAt = Date.now()
  const instance = await getPoolSource(imported.apiId).catch(() => null)
  if (!instance) {
    const reason: SourceFailReason = { code: 'init_failed', detail: 'source pool load failed', at: Date.now() }
    setSourceCooldown(slug, SOURCE_INIT_FAIL_COOLDOWN)
    await recordSourceResult(slug, false, reason)
    return {
      slug,
      apiId: imported.apiId,
      sourceName,
      ok: false,
      speedMs: Date.now() - startedAt,
      matchScore: 0,
      reason,
    }
  }
  const api = instance.apis[musicInfo.source]
  if (!api?.getMusicUrl || !instance.qualityList[musicInfo.source]) {
    // 该音源不支持当前平台，跳过且不记失败
    return null
  }
  const targetQuality = resolveQuality(musicInfo, quality, instance.qualityList)
  if (!musicInfo.meta._qualitys[targetQuality]) return null
  try {
    const result = await promiseWithTimeout(api.getMusicUrl(toOldMusicInfo(musicInfo), targetQuality).promise, timeoutMs, 'request timeout')
    const url = result?.url
    if (!url) throw new Error('empty url')
    const inspect = await inspectMusicUrl(url, 3000)
    if (!inspect.playable) throw new Error('unplayable url')
    const qualityOut = result.type ?? targetQuality
    const speedMs = Date.now() - startedAt
    const intervalSeconds = parseIntervalSeconds(musicInfo.interval)
    const likelyPreview = isLikelyPreviewByLength(intervalSeconds, qualityOut, inspect.contentLength)
    // 匹配度评分：可播放为基础，非试听片段、能确认完整文件大小时更高
    let matchScore = 100
    if (!likelyPreview) matchScore += 20
    if (inspect.contentLength != null) matchScore += 5
    clearSourceCooldown(slug)
    await recordSourceResult(slug, true, undefined, speedMs)
    return {
      slug,
      apiId: imported.apiId,
      sourceName,
      ok: true,
      url,
      quality: qualityOut,
      speedMs,
      matchScore,
      likelyPreview,
    }
  } catch (err) {
    const reason = getFailureReasonFromError(err)
    if (reason.detail === 'request timeout' || reason.detail === 'unplayable url' || reason.code === 'empty_url') {
      setSourceCooldown(slug, SOURCE_TIMEOUT_COOLDOWN)
    }
    await recordSourceResult(slug, false, reason)
    writeLog.info(`[carSources] 音源匹配失败：${sourceName}(${slug})，原因：${reason.code}${reason.detail ? ` - ${reason.detail}` : ''}`)
    return {
      slug,
      apiId: imported.apiId,
      sourceName,
      ok: false,
      speedMs: Date.now() - startedAt,
      matchScore: 0,
      reason,
    }
  }
}

const compareMatchCandidates = (a: SourceMatchCandidate, b: SourceMatchCandidate): number => {
  if (a.ok !== b.ok) return a.ok ? -1 : 1
  if (a.matchScore !== b.matchScore) return b.matchScore - a.matchScore
  return a.speedMs - b.speedMs
}

/**
 * 并发向所有已启用音源匹配歌曲播放链接，按匹配度优先、速度次之排序
 */
export const matchMusicWithAllSources = async({
  musicInfo,
  quality,
  excludeSlugs = [],
  excludeApiIds = [],
  timeoutMs = 6000,
}: MatchMusicOptions): Promise<SourceMatchResult> => {
  const excludes = new Set(excludeSlugs)
  for (const apiId of excludeApiIds) {
    const slug = await getBuiltinSlugByApiId(apiId)
    if (slug) excludes.add(slug)
  }
  const enabledIds = await getOrderedEnabledBuiltinIds()
  const candidateSlugs = enabledIds.filter(slug => !excludes.has(slug) && !isSourceCoolingDown(slug))
  const results = await Promise.all(candidateSlugs.map(async slug => {
    const sourceName = builtinManifest.sources.find(source => source.id === slug)?.name ?? slug
    try {
      // 单个音源整体（加载 + 取链 + 校验）限时，保证匹配总耗时有上限
      return await promiseWithTimeout(
        evaluateSourceForMusic(slug, musicInfo, quality, timeoutMs),
        MATCH_EVALUATE_TIMEOUT,
        'match timeout',
      )
    } catch (err) {
      const reason = getFailureReasonFromError(err)
      if (reason.detail === 'match timeout') setSourceCooldown(slug, SOURCE_TIMEOUT_COOLDOWN)
      writeLog.info(`[carSources] 音源匹配异常：${sourceName}(${slug}) - ${reason.detail ?? reason.code}`)
      const failureCandidate: SourceMatchCandidate = {
        slug,
        apiId: '',
        sourceName,
        ok: false,
        speedMs: MATCH_EVALUATE_TIMEOUT,
        matchScore: 0,
        reason,
      }
      return failureCandidate
    }
  }))
  const candidates = results.filter((item): item is SourceMatchCandidate => item != null)
  candidates.sort(compareMatchCandidates)
  const okList = candidates.filter(item => item.ok)
  const best = okList[0] ?? null
  if (best) {
    if (lastMatchedSourceMap.size > 100) lastMatchedSourceMap.clear()
    lastMatchedSourceMap.set(musicInfo.id, { slug: best.slug, apiId: best.apiId, sourceName: best.sourceName })
    void savePreferredSource(musicInfo.id, best.slug)
  }
  return {
    candidates: [...okList, ...candidates.filter(item => !item.ok)],
    best,
  }
}

const runSamePlatformSwitch = async({ musicInfo, quality, manual, excludeApiIds }: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  manual: boolean
  excludeApiIds?: string[]
}): Promise<SamePlatformSwitchResult | null> => {
  switchDepth++
  try {
    return await runSamePlatformSwitchInner({ musicInfo, quality, manual, excludeApiIds })
  } finally {
    // eslint-disable-next-line require-atomic-updates
    switchDepth--
  }
}

const runSamePlatformSwitchInner = async({ musicInfo, quality, manual, excludeApiIds }: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  manual: boolean
  excludeApiIds?: string[]
}): Promise<SamePlatformSwitchResult | null> => {
  const enabledIds = await getOrderedEnabledBuiltinIds()
  if (!enabledIds.length) return null
  const excludeSlugs: string[] = []
  const addExcludeSlug = (slug?: string | null) => {
    if (slug && !excludeSlugs.includes(slug)) excludeSlugs.push(slug)
  }
  // 排除最近匹配成功（当前正在使用/刚失败）的源，取下一个匹配度高且快的
  addExcludeSlug(getLastMatchedSourceSlug(musicInfo.id))
  addExcludeSlug(await getPreferredSourceSlug(musicInfo.id))
  if (manual) addExcludeSlug(await getBuiltinSlugByApiId(settingState.setting['common.apiSource']))
  const { best } = await matchMusicWithAllSources({
    musicInfo,
    quality,
    excludeSlugs,
    excludeApiIds,
  })
  if (!best?.url) return null
  const finalQuality = best.quality ?? '128k'
  void saveMusicUrl(musicInfo, finalQuality, best.url)
  return {
    url: best.url,
    quality: finalQuality,
    musicInfo,
    isFromCache: false,
    apiId: best.apiId,
    sourceName: best.sourceName,
  }
}

const createInitFailReason = (errorMessage?: string): SourceFailReason => {
  const detail = errorMessage?.trim() ?? ''
  return {
    code: 'init_failed',
    detail: detail ? truncateDetail(detail) : undefined,
    at: Date.now(),
  }
}

/**
 * 当前音源初始化失败时，自动停用该音源并切换到下一个启用的内置音源
 */
export const recoverFromSourceInitFailure = async(apiId: string, errorMessage?: string): Promise<boolean> => {
  if (switchDepth > 0 || playRequestPending > 0) return false
  if (!settingState.setting['player.autoSourceSwitch']) return false
  switchDepth++
  try {
    const run = switchQueue.then(async() => {
      if (settingState.setting['common.apiSource'] !== apiId) return false
      const failedSlug = await getBuiltinSlugByApiId(apiId)
      const reason = createInitFailReason(errorMessage)
      if (failedSlug) {
        if (getEnabledBuiltinIds().includes(failedSlug)) await stopBuiltinSource(failedSlug, reason)
        else await recordSourceResult(failedSlug, false, reason)
      } else {
        writeLog.info(`[carSources] 音源初始化失败，尝试自动切换：${apiId}${errorMessage ? ` - ${errorMessage}` : ''}`)
      }
      const candidates = await getOrderedEnabledBuiltinIds()
      let tried = 0
      for (const slug of candidates) {
        if (tried >= MAX_TRY_SOURCES) break
        tried++
        const activation = await activateBuiltinSource(slug)
        if (activation.ok) {
          const name = builtinManifest.sources.find(source => source.id === slug)?.name ?? slug
          writeLog.info(`[carSources] 音源初始化失败已自动切换至：${name}(${slug})`)
          toast(global.i18n.t('car_switch_source_success', { name }), 'short')
          return true
        }
        await stopBuiltinSource(slug, activation.reason ?? { code: 'init_failed', at: Date.now() })
      }
      return false
    })
    switchQueue = run.catch(() => false)
    return await run
  } finally {
    // eslint-disable-next-line require-atomic-updates
    switchDepth--
  }
}

/**
 * 当前正在使用的内置音源获取歌曲失败时，记录失败原因供排序与展示，但不停用该音源
 * （单曲取链失败不代表音源整体失效，换源时仍可作为最后备选）
 */
export const recordActiveBuiltinSourceFailure = async(apiId: string, err: unknown) => {
  try {
    const slug = await getBuiltinSlugByApiId(apiId)
    if (!slug) return
    if (!getEnabledBuiltinIds().includes(slug)) return
    const reason = getFailureReasonFromError(err)
    await recordSourceResult(slug, false, reason)
    const meta = builtinManifest.sources.find(source => source.id === slug)
    writeLog.info(`[carSources] 音源获取失败：${meta?.name ?? slug}(${slug})，原因：${reason.code}${reason.detail ? ` - ${reason.detail}` : ''}`)
  } catch {}
}

/**
 * L1 同平台多源并发匹配切换：同时匹配全部已启用音源，排除刚失败的源后取下一个匹配度高且快的
 */
export const trySamePlatformSourceSwitch = async({ musicInfo, quality, force = false, manual = false, excludeApiIds }: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh?: boolean
  force?: boolean
  manual?: boolean
  excludeApiIds?: string[]
}): Promise<SamePlatformSwitchResult | null> => {
  if (!force && !settingState.setting['player.autoSourceSwitch']) return null
  const run = switchQueue.then(async() => runSamePlatformSwitch({ musicInfo, quality, manual, excludeApiIds }))
  switchQueue = run.catch(() => null)
  return run
}

/**
 * 记录跨平台换源成功的映射（meta.toggleMusicInfo + 本地缓存）
 */
export const rememberToggledMusicInfo = async(original: LX.Music.MusicInfo | LX.Download.ListItem, target: LX.Music.MusicInfoOnline) => {
  if ('progress' in original) return
  if (original.source == 'local') return
  if (original.id == target.id && original.source == target.source) return
  original.meta.toggleMusicInfo = target
  try {
    await saveData(`${storageDataPrefix.carSourceToggle}${original.id}`, {
      info: target,
      savedAt: Date.now(),
    })
  } catch {}
}

/**
 * 读取跨平台换源成功的缓存映射（带过期时间）
 */
export const getRememberedToggledMusicInfo = async(musicId: string): Promise<LX.Music.MusicInfoOnline | null> => {
  try {
    const data = await getData<{ info?: LX.Music.MusicInfoOnline, savedAt?: number }>(`${storageDataPrefix.carSourceToggle}${musicId}`)
    if (data?.info == null) return null
    if (data.savedAt != null && Date.now() - data.savedAt > TOGGLE_CACHE_TTL) return null
    return data.info
  } catch {
    return null
  }
}


