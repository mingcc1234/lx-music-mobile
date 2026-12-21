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

interface CarNativeModule {
  getCarInfo: () => Promise<CarInfo>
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
