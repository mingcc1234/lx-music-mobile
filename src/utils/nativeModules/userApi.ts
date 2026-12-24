import { NativeEventEmitter, NativeModules } from 'react-native'

const { UserApiModule } = NativeModules

export const MAIN_INSTANCE_ID = 'main'

const loadScriptInfoMap = new Map<string, LX.UserApi.UserApiInfo>()
export const getLoadScriptInfo = (instanceId: string = MAIN_INSTANCE_ID) => loadScriptInfoMap.get(instanceId)

const updateInfoMap = new Map<string, { log?: string, updateUrl?: string }>()
export const setUserApiUpdateInfo = (id: string, info: { log?: string, updateUrl?: string }) => {
  updateInfoMap.set(id, { ...updateInfoMap.get(id), ...info })
}
export const getUserApiUpdateInfo = (id: string): { log?: string, updateUrl?: string } | undefined => {
  return updateInfoMap.get(id)
}
export const loadScript = (info: LX.UserApi.UserApiInfo & { script: string }, instanceId: string = MAIN_INSTANCE_ID) => {
  loadScriptInfoMap.set(instanceId, info)
  UserApiModule.loadInstanceScript(instanceId, {
    id: info.id,
    name: info.name,
    description: info.description,
    version: info.version ?? '',
    author: info.author ?? '',
    homepage: info.homepage ?? '',
    script: info.script,
  })
}

export interface SendResponseParams {
  requestKey: string
  error: string | null
  response: {
    statusCode: number
    statusMessage: string
    headers: Record<string, string>
    body: any
  } | null
}
export interface SendActions {
  request: LX.UserApi.UserApiRequestParams
  response: SendResponseParams
}
export const sendAction = <T extends keyof SendActions>(action: T, data: SendActions[T], instanceId: string = MAIN_INSTANCE_ID) => {
  UserApiModule.sendInstanceAction(instanceId, action, JSON.stringify(data))
}

// export const clearAppCache = CacheModule.clearAppCache as () => Promise<void>

export interface InitParams {
  status: boolean
  errorMessage: string
  info: LX.UserApi.UserApiInfo
}

export interface ResponseParams {
  status: boolean
  errorMessage?: string
  requestKey: string
  result: any
}
export interface UpdateInfoParams {
  name: string
  log: string
  updateUrl: string
}
export interface RequestParams {
  requestKey: string
  url: string
  options: {
    method: string
    data: any
    timeout: number
    headers: any
    binary: boolean
  }
}
export type CancelRequestParams = string

export interface Actions {
  init: InitParams
  request: RequestParams
  cancelRequest: CancelRequestParams
  response: ResponseParams
  showUpdateAlert: UpdateInfoParams
  log: string
}
export type ActionsEvent = { [K in keyof Actions]: { action: K, data: Actions[K], instanceId: string } }[keyof Actions]

export const onScriptAction = (handler: (event: ActionsEvent) => void): () => void => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  const eventEmitter = new NativeEventEmitter(UserApiModule)
  const eventListener = eventEmitter.addListener('api-action', event => {
    const rawInstanceId = event?.instanceId as unknown
    const instanceId: string = typeof rawInstanceId === 'string' && rawInstanceId ? rawInstanceId : MAIN_INSTANCE_ID
    const loadScriptInfo = loadScriptInfoMap.get(instanceId)
    // 多个监听器会收到同一个原生事件对象，这里不直接修改原对象，避免重复 JSON.parse
    let data = event.data as unknown
    if (typeof data === 'string' && data) {
      try {
        data = JSON.parse(data)
      } catch {
        data = null
      }
    }
    if (event.action == 'init') {
      const infoData = data as { info?: Record<string, unknown> } | null
      if (infoData?.info) infoData.info = { ...loadScriptInfo, ...infoData.info }
      else if (infoData) infoData.info = { ...loadScriptInfo }
    }
    const actionEvent: ActionsEvent = { ...event, data, instanceId }
    handler(actionEvent)
  })

  return () => {
    eventListener.remove()
  }
}

export const destroy = (instanceId: string = MAIN_INSTANCE_ID) => {
  loadScriptInfoMap.delete(instanceId)
  UserApiModule.destroyInstance(instanceId)
}
