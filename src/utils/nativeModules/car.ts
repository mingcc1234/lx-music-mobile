import { NativeModules, NativeEventEmitter } from 'react-native'

export interface CarInfo {
  uiModeType: number
  isCarUiMode: boolean
  isAutomotive: boolean
  hasTelephony: boolean
  isLandscape: boolean
  widthPx: number
  heightPx: number
  densityDpi: number
  sdkInt: number
  a2dpConnected: boolean
}

export type HotspotEnableResult = 'enabled' | 'already_enabled' | 'disabled' | 'noop' | 'manual' | 'failed'

export interface BluetoothMusicState {
  connected: boolean
  phonePlaying: boolean
}

export interface ApkShareServer {
  ip: string
  port: number
  version: string
  versionCode: number
}

export interface ApkReceivedEvent {
  path: string
  size: number
}

interface CarNativeModule {
  getCarInfo: () => Promise<CarInfo>
  consumePendingBootLaunch: () => Promise<boolean>
  getBluetoothMusicState: (ownPlaying: boolean) => Promise<BluetoothMusicState>
  startApkShare: () => Promise<number>
  stopApkShare: () => Promise<boolean>
  discoverApkShareServers: () => Promise<ApkShareServer[]>
  startApkReceive: () => Promise<number>
  stopApkReceive: () => Promise<boolean>
  discoverApkReceivers: () => Promise<ApkShareServer[]>
  uploadApkToCar: (host: string, port: number) => Promise<boolean>
  setAutoStart: (enabled: boolean) => Promise<boolean>
  setHotspotEnabled: (enabled: boolean) => Promise<HotspotEnableResult>
  startRemoteControl: (port: number) => Promise<number>
  stopRemoteControl: () => Promise<boolean>
  getLocalIpAddress: () => Promise<string | null>
  speak: (text: string) => Promise<boolean>
  addListener: (eventType: string) => void
  removeListeners: (count: number) => void
}

const CarModule = NativeModules.CarModule as CarNativeModule | undefined

export const getCarInfo = async(): Promise<CarInfo | null> => {
  if (typeof CarModule?.getCarInfo != 'function') return null
  try {
    return await CarModule.getCarInfo()
  } catch {
    return null
  }
}

export const consumePendingBootLaunch = async(): Promise<boolean> => {
  if (typeof CarModule?.consumePendingBootLaunch != 'function') return false
  try {
    return !!(await CarModule.consumePendingBootLaunch())
  } catch {
    return false
  }
}

export const getBluetoothMusicState = async(ownPlaying: boolean): Promise<BluetoothMusicState> => {
  if (typeof CarModule?.getBluetoothMusicState != 'function') {
    return { connected: false, phonePlaying: false }
  }
  try {
    const state = await CarModule.getBluetoothMusicState(ownPlaying)
    return {
      connected: !!state?.connected,
      phonePlaying: !!state?.phonePlaying,
    }
  } catch {
    return { connected: false, phonePlaying: false }
  }
}

export const startApkShare = async(): Promise<number> => {
  if (typeof CarModule?.startApkShare != 'function') {
    console.warn('CarModule.startApkShare is unavailable, please reinstall the latest APK')
    return 0
  }
  try {
    return (await CarModule.startApkShare()) || 0
  } catch (err) {
    console.warn('startApkShare failed:', err)
    return 0
  }
}

export const stopApkShare = async(): Promise<void> => {
  if (typeof CarModule?.stopApkShare != 'function') return
  try {
    await CarModule.stopApkShare()
  } catch {}
}

export const startApkReceive = async(): Promise<number> => {
  if (typeof CarModule?.startApkReceive != 'function') {
    console.warn('CarModule.startApkReceive is unavailable, please reinstall the latest APK')
    return 0
  }
  try {
    return (await CarModule.startApkReceive()) || 0
  } catch (err) {
    console.warn('startApkReceive failed:', err)
    return 0
  }
}

export const stopApkReceive = async(): Promise<void> => {
  if (typeof CarModule?.stopApkReceive != 'function') return
  try {
    await CarModule.stopApkReceive()
  } catch {}
}

export const uploadApkToCar = async(host: string, port: number): Promise<boolean> => {
  if (typeof CarModule?.uploadApkToCar != 'function') {
    console.warn('CarModule.uploadApkToCar is unavailable, please reinstall the latest APK')
    return false
  }
  try {
    return !!(await CarModule.uploadApkToCar(host, port))
  } catch (err) {
    console.warn('uploadApkToCar failed:', err)
    return false
  }
}

export const discoverApkShareServers = async(): Promise<ApkShareServer[]> => {
  if (typeof CarModule?.discoverApkShareServers != 'function') return []
  try {
    const list = await CarModule.discoverApkShareServers()
    if (!Array.isArray(list)) return []
    return list
      .filter(item => item && typeof item.ip == 'string' && typeof item.port == 'number')
      .map(item => ({
        ip: item.ip,
        port: item.port,
        version: typeof item.version == 'string' ? item.version : '',
        versionCode: typeof item.versionCode == 'number' ? item.versionCode : 0,
      }))
  } catch {
    return []
  }
}

export const discoverApkReceivers = async(): Promise<ApkShareServer[]> => {
  if (typeof CarModule?.discoverApkReceivers != 'function') return []
  try {
    const list = await CarModule.discoverApkReceivers()
    if (!Array.isArray(list)) return []
    return list
      .filter(item => item && typeof item.ip == 'string' && typeof item.port == 'number')
      .map(item => ({
        ip: item.ip,
        port: item.port,
        version: typeof item.version == 'string' ? item.version : '',
        versionCode: typeof item.versionCode == 'number' ? item.versionCode : 0,
      }))
  } catch {
    return []
  }
}

export const setAutoStart = async(enabled: boolean): Promise<void> => {
  if (typeof CarModule?.setAutoStart != 'function') return
  try {
    await CarModule.setAutoStart(enabled)
  } catch {}
}

export const setHotspotEnabled = async(enabled: boolean): Promise<HotspotEnableResult> => {
  if (typeof CarModule?.setHotspotEnabled != 'function') return 'failed'
  try {
    const result = await CarModule.setHotspotEnabled(enabled)
    return result || 'failed'
  } catch {
    return 'failed'
  }
}

export const startRemoteControl = async(port: number): Promise<boolean> => {
  if (typeof CarModule?.startRemoteControl != 'function') return false
  try {
    await CarModule.startRemoteControl(port)
    return true
  } catch {
    return false
  }
}

export const stopRemoteControl = async(): Promise<void> => {
  if (typeof CarModule?.stopRemoteControl != 'function') return
  try {
    await CarModule.stopRemoteControl()
  } catch {}
}

export const getLocalIpAddress = async(): Promise<string | null> => {
  if (typeof CarModule?.getLocalIpAddress != 'function') return null
  try {
    const ip = await CarModule.getLocalIpAddress()
    return ip && ip != '0.0.0.0' ? ip : null
  } catch {
    return null
  }
}

export const speak = async(text: string): Promise<void> => {
  if (typeof CarModule?.speak != 'function') return
  try {
    await CarModule.speak(text)
  } catch {}
}

const createCarEventEmitter = () => {
  if (CarModule == null) return null
  return new NativeEventEmitter(CarModule)
}

export const onA2dpStateChanged = (handler: (connected: boolean) => void): (() => void) => {
  const eventEmitter = createCarEventEmitter()
  if (eventEmitter == null) return () => {}
  const eventListener = eventEmitter.addListener('carA2dpStateChanged', event => {
    handler(!!(event as { connected?: boolean } | null)?.connected)
  })

  return () => {
    eventListener.remove()
  }
}

export const onRemoteCommand = (handler: (command: string) => void): (() => void) => {
  const eventEmitter = createCarEventEmitter()
  if (eventEmitter == null) return () => {}
  const eventListener = eventEmitter.addListener('carRemoteCommand', event => {
    const command = (event as { command?: string } | null)?.command
    if (command) handler(command)
  })

  return () => {
    eventListener.remove()
  }
}

export const onApkReceived = (handler: (event: ApkReceivedEvent) => void): (() => void) => {
  const eventEmitter = createCarEventEmitter()
  if (eventEmitter == null) return () => {}
  const eventListener = eventEmitter.addListener('carApkReceived', event => {
    const data = event as { path?: string, size?: number } | null
    if (!data?.path) return
    handler({ path: data.path, size: typeof data.size == 'number' ? data.size : 0 })
  })

  return () => {
    eventListener.remove()
  }
}
