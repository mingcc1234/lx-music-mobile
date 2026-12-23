import { NativeModules, NativeEventEmitter } from 'react-native'

export interface TvInfo {
  uiModeType: number
  isTvUiMode: boolean
  isCarUiMode: boolean
  hasTelevision: boolean
  hasLeanback: boolean
  hasTouch: boolean
  isLandscape: boolean
  widthPx: number
  heightPx: number
  densityDpi: number
  sdkInt: number
}

export type TvKey = 'up' | 'down' | 'left' | 'right' | 'center' | 'menu'

export interface KtvRequestPayload {
  requestId: string
  action: string
  params: Record<string, string>
}

interface TvNativeModule {
  getTvInfo: () => Promise<TvInfo>
  setRemoteKeyEnabled: (enabled: boolean) => Promise<boolean>
  startKtvServer: (port: number) => Promise<number>
  stopKtvServer: () => Promise<boolean>
  respondKtvRequest: (requestId: string, responseJson: string) => void
  addListener: (eventType: string) => void
  removeListeners: (count: number) => void
}

const TvNative = NativeModules.TvModule as TvNativeModule | undefined

export const getTvInfo = async(): Promise<TvInfo | null> => {
  if (typeof TvNative?.getTvInfo != 'function') return null
  try {
    return await TvNative.getTvInfo()
  } catch {
    return null
  }
}

export const setRemoteKeyEnabled = async(enabled: boolean): Promise<void> => {
  if (typeof TvNative?.setRemoteKeyEnabled != 'function') return
  try {
    await TvNative.setRemoteKeyEnabled(enabled)
  } catch {}
}

export const startKtvServer = async(port: number): Promise<boolean> => {
  if (typeof TvNative?.startKtvServer != 'function') return false
  try {
    await TvNative.startKtvServer(port)
    return true
  } catch (err) {
    console.warn('startKtvServer failed:', err)
    return false
  }
}

export const stopKtvServer = async(): Promise<void> => {
  if (typeof TvNative?.stopKtvServer != 'function') return
  try {
    await TvNative.stopKtvServer()
  } catch {}
}

export const respondKtvRequest = (requestId: string, responseJson: string) => {
  if (typeof TvNative?.respondKtvRequest != 'function') return
  try {
    TvNative.respondKtvRequest(requestId, responseJson)
  } catch {}
}

const createTvEventEmitter = () => {
  if (TvNative == null) return null
  return new NativeEventEmitter(TvNative)
}

export const onTvKey = (handler: (key: TvKey) => void): (() => void) => {
  const eventEmitter = createTvEventEmitter()
  if (eventEmitter == null) return () => {}
  const eventListener = eventEmitter.addListener('tvKeyEvent', event => {
    const key = (event as { key?: string } | null)?.key
    if (!key) return
    switch (key) {
      case 'up':
      case 'down':
      case 'left':
      case 'right':
      case 'center':
      case 'menu':
        handler(key)
        break
    }
  })
  return () => {
    eventListener.remove()
  }
}

export const onKtvRequest = (handler: (payload: KtvRequestPayload) => void): (() => void) => {
  const eventEmitter = createTvEventEmitter()
  if (eventEmitter == null) return () => {}
  const eventListener = eventEmitter.addListener('ktvRequest', event => {
    const data = event as KtvRequestPayload | null
    if (!data?.requestId || !data.action) return
    const rawParams = data.params ?? {}
    const params: Record<string, string> = {}
    for (const [key, value] of Object.entries(rawParams)) {
      params[key] = typeof value == 'string' ? value : String(value ?? '')
    }
    handler({
      requestId: data.requestId,
      action: data.action,
      params,
    })
  })
  return () => {
    eventListener.remove()
  }
}
