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

export type HotspotEnableResult =
  | 'enabled'
  | 'already_enabled'
  | 'disabled'
  | 'noop'
  | 'need_permission'
  | 'manual'
  | 'failed'
  | 'shizuku_not_installed'
  | 'shizuku_not_running'
  | 'shizuku_need_permission'
  | 'shizuku_not_supported'
export type HotspotSettingsPage = 'write_settings' | 'hotspot_settings' | 'failed'
export type ShizukuStatus = 'authorized' | 'shizuku_need_permission' | 'shizuku_not_installed' | 'shizuku_not_running' | 'shizuku_not_supported'
export type ShizukuInstallResult = 'installer_opened' | 'already_installed' | 'failed'
export type ShizukuStartResult = 'started' | 'launched' | 'not_installed' | 'failed'

export interface BluetoothMusicState {
  connected: boolean
  phonePlaying: boolean
  title: string
  artist: string
  album: string
  duration: number
  position: number
  playing: boolean
  listenerEnabled: boolean
  source: string
  packageName: string
  // 以下为排查检测问题用的诊断字段
  btEnabled: boolean
  btProfiles: string
  sdkInt: number
  btBonded: number
  audioFallback: boolean
  sinkPlaying: boolean
  hasSession: boolean
  sessionPlaying: boolean
  sessionPackage: string
  hasNotification: boolean
  notificationPackage: string
  musicActive: boolean
  activeMediaCount: number
  btCandidates: string
}

export type PhoneMusicCommand = 'play' | 'pause' | 'toggle' | 'next' | 'prev'

export interface InstalledAppInfo {
  packageName: string
  label: string
  activityName: string
}

export interface AppActivityInfo {
  name: string
  label: string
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

export interface AppVersionInfo {
  versionName: string
  versionCode: number
  apkSize: number
  lastUpdateTime: number
}

export interface PushedApkInfo {
  versionName: string
  versionCode: number
  size: number
}

interface CarNativeModule {
  getCarInfo: () => Promise<CarInfo>
  getAppVersionInfo: () => Promise<AppVersionInfo | null>
  consumePendingBootLaunch: () => Promise<boolean>
  getBluetoothMusicState: (ownPlaying: boolean) => Promise<BluetoothMusicState>
  sendPhoneMusicCommand: (command: PhoneMusicCommand) => Promise<boolean>
  isPhoneMusicAccessEnabled: () => Promise<boolean>
  openPhoneMusicAccessSettings: () => Promise<boolean>
  openBluetoothMusicApp: (preferredPackage: string, preferredActivity: string) => Promise<string>
  getInstalledApps: () => Promise<InstalledAppInfo[]>
  getAppActivities: (packageName: string) => Promise<AppActivityInfo[]>
  startApkShare: () => Promise<number>
  stopApkShare: () => Promise<boolean>
  discoverApkShareServers: () => Promise<ApkShareServer[]>
  startApkReceive: () => Promise<number>
  stopApkReceive: () => Promise<boolean>
  discoverApkReceivers: () => Promise<ApkShareServer[]>
  getPushApkInfo: () => Promise<PushedApkInfo | null>
  uploadApkToCar: (host: string, port: number) => Promise<PushedApkInfo | boolean>
  setAutoStart: (enabled: boolean) => Promise<boolean>
  setHotspotEnabled: (enabled: boolean) => Promise<HotspotEnableResult>
  openHotspotSettings: (requestWriteSettings: boolean) => Promise<HotspotSettingsPage>
  getShizukuStatus: () => Promise<ShizukuStatus>
  requestShizukuPermission: () => Promise<boolean>
  installBundledShizuku: () => Promise<ShizukuInstallResult>
  tryStartShizuku: () => Promise<ShizukuStartResult>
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

export const getAppVersionInfo = async(): Promise<AppVersionInfo | null> => {
  if (typeof CarModule?.getAppVersionInfo != 'function') return null
  try {
    const info = await CarModule.getAppVersionInfo()
    if (!info) return null
    return {
      versionName: typeof info.versionName == 'string' ? info.versionName : '',
      versionCode: typeof info.versionCode == 'number' ? info.versionCode : 0,
      apkSize: typeof info.apkSize == 'number' ? info.apkSize : 0,
      lastUpdateTime: typeof info.lastUpdateTime == 'number' ? info.lastUpdateTime : 0,
    }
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

const createEmptyBluetoothMusicState = (): BluetoothMusicState => ({
  connected: false,
  phonePlaying: false,
  title: '',
  artist: '',
  album: '',
  duration: 0,
  position: 0,
  playing: false,
  listenerEnabled: false,
  source: '',
  packageName: '',
  btEnabled: false,
  btProfiles: '',
  sdkInt: 0,
  btBonded: 0,
  audioFallback: false,
  sinkPlaying: false,
  hasSession: false,
  sessionPlaying: false,
  sessionPackage: '',
  hasNotification: false,
  notificationPackage: '',
  musicActive: false,
  activeMediaCount: 0,
  btCandidates: '',
})

const parseBluetoothMusicState = (state: Partial<BluetoothMusicState> | null | undefined): BluetoothMusicState => {
  return {
    connected: !!state?.connected,
    phonePlaying: !!state?.phonePlaying,
    title: typeof state?.title == 'string' ? state.title : '',
    artist: typeof state?.artist == 'string' ? state.artist : '',
    album: typeof state?.album == 'string' ? state.album : '',
    duration: typeof state?.duration == 'number' ? state.duration : 0,
    position: typeof state?.position == 'number' ? state.position : 0,
    playing: !!state?.playing,
    listenerEnabled: !!state?.listenerEnabled,
    source: typeof state?.source == 'string' ? state.source : '',
    packageName: typeof state?.packageName == 'string' ? state.packageName : '',
    btEnabled: !!state?.btEnabled,
    btProfiles: typeof state?.btProfiles == 'string' ? state.btProfiles : '',
    sdkInt: typeof state?.sdkInt == 'number' ? state.sdkInt : 0,
    btBonded: typeof state?.btBonded == 'number' ? state.btBonded : 0,
    audioFallback: !!state?.audioFallback,
    sinkPlaying: !!state?.sinkPlaying,
    hasSession: !!state?.hasSession,
    sessionPlaying: !!state?.sessionPlaying,
    sessionPackage: typeof state?.sessionPackage == 'string' ? state.sessionPackage : '',
    hasNotification: !!state?.hasNotification,
    notificationPackage: typeof state?.notificationPackage == 'string' ? state.notificationPackage : '',
    musicActive: !!state?.musicActive,
    activeMediaCount: typeof state?.activeMediaCount == 'number' ? state.activeMediaCount : 0,
    btCandidates: typeof state?.btCandidates == 'string' ? state.btCandidates : '',
  }
}

export const getBluetoothMusicState = async(ownPlaying: boolean): Promise<BluetoothMusicState> => {
  if (typeof CarModule?.getBluetoothMusicState != 'function') return createEmptyBluetoothMusicState()
  try {
    const state = await CarModule.getBluetoothMusicState(ownPlaying)
    return parseBluetoothMusicState(state)
  } catch {
    return createEmptyBluetoothMusicState()
  }
}

export const sendPhoneMusicCommand = async(command: PhoneMusicCommand): Promise<boolean> => {
  if (typeof CarModule?.sendPhoneMusicCommand != 'function') return false
  try {
    return !!(await CarModule.sendPhoneMusicCommand(command))
  } catch {
    return false
  }
}

export const isPhoneMusicAccessEnabled = async(): Promise<boolean> => {
  if (typeof CarModule?.isPhoneMusicAccessEnabled != 'function') return false
  try {
    return !!(await CarModule.isPhoneMusicAccessEnabled())
  } catch {
    return false
  }
}

export const openPhoneMusicAccessSettings = async(): Promise<boolean> => {
  if (typeof CarModule?.openPhoneMusicAccessSettings != 'function') return false
  try {
    return !!(await CarModule.openPhoneMusicAccessSettings())
  } catch {
    return false
  }
}

export const openBluetoothMusicApp = async(preferredPackage = '', preferredActivity = ''): Promise<string> => {
  if (typeof CarModule?.openBluetoothMusicApp != 'function') return ''
  try {
    const pkg = await CarModule.openBluetoothMusicApp(preferredPackage, preferredActivity)
    return typeof pkg == 'string' ? pkg : ''
  } catch {
    return ''
  }
}

export const getAppActivities = async(packageName: string): Promise<AppActivityInfo[]> => {
  if (typeof CarModule?.getAppActivities != 'function') return []
  try {
    const list = await CarModule.getAppActivities(packageName)
    if (!Array.isArray(list)) return []
    return list
      .filter(item => item && typeof item.name == 'string' && item.name)
      .map(item => ({
        name: item.name,
        label: typeof item.label == 'string' && item.label ? item.label : item.name,
      }))
  } catch {
    return []
  }
}

export const getInstalledApps = async(): Promise<InstalledAppInfo[]> => {
  if (typeof CarModule?.getInstalledApps != 'function') return []
  try {
    const list = await CarModule.getInstalledApps()
    if (!Array.isArray(list)) return []
    return list
      .filter(item => item && typeof item.packageName == 'string' && item.packageName)
      .map(item => ({
        packageName: item.packageName,
        label: typeof item.label == 'string' && item.label ? item.label : item.packageName,
        activityName: typeof item.activityName == 'string' ? item.activityName : '',
      }))
  } catch {
    return []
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

const parsePushedApkInfo = (info: Partial<PushedApkInfo> | null | undefined): PushedApkInfo => ({
  versionName: typeof info?.versionName == 'string' ? info.versionName : '',
  versionCode: typeof info?.versionCode == 'number' ? info.versionCode : 0,
  size: typeof info?.size == 'number' ? info.size : 0,
})

export const getPushApkInfo = async(): Promise<PushedApkInfo | null> => {
  if (typeof CarModule?.getPushApkInfo != 'function') return null
  try {
    const info = await CarModule.getPushApkInfo()
    return info ? parsePushedApkInfo(info) : null
  } catch {
    return null
  }
}

export const uploadApkToCar = async(host: string, port: number): Promise<PushedApkInfo | null> => {
  if (typeof CarModule?.uploadApkToCar != 'function') {
    console.warn('CarModule.uploadApkToCar is unavailable, please reinstall the latest APK')
    return null
  }
  try {
    const result = await CarModule.uploadApkToCar(host, port)
    if (!result) return null
    if (typeof result == 'object') return parsePushedApkInfo(result)
    return { versionName: '', versionCode: 0, size: 0 }
  } catch (err) {
    console.warn('uploadApkToCar failed:', err)
    return null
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

export const openHotspotSettings = async(requestWriteSettings: boolean): Promise<HotspotSettingsPage> => {
  if (typeof CarModule?.openHotspotSettings != 'function') return 'failed'
  try {
    const page = await CarModule.openHotspotSettings(requestWriteSettings)
    return page || 'failed'
  } catch {
    return 'failed'
  }
}

export const getShizukuStatus = async(): Promise<ShizukuStatus> => {
  if (typeof CarModule?.getShizukuStatus != 'function') return 'shizuku_not_supported'
  try {
    return await CarModule.getShizukuStatus() || 'shizuku_not_supported'
  } catch {
    return 'shizuku_not_supported'
  }
}

export const requestShizukuPermission = async(): Promise<boolean> => {
  if (typeof CarModule?.requestShizukuPermission != 'function') return false
  try {
    return !!(await CarModule.requestShizukuPermission())
  } catch {
    return false
  }
}

export const installBundledShizuku = async(): Promise<ShizukuInstallResult> => {
  if (typeof CarModule?.installBundledShizuku != 'function') return 'failed'
  try {
    return await CarModule.installBundledShizuku() || 'failed'
  } catch {
    return 'failed'
  }
}

export const tryStartShizuku = async(): Promise<ShizukuStartResult> => {
  if (typeof CarModule?.tryStartShizuku != 'function') return 'failed'
  try {
    return await CarModule.tryStartShizuku() || 'failed'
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

export const speak = async(text: string): Promise<boolean> => {
  if (typeof CarModule?.speak != 'function') return false
  try {
    return !!(await CarModule.speak(text))
  } catch {
    return false
  }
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

export const onPhoneMusicStateChanged = (handler: (state: BluetoothMusicState) => void): (() => void) => {
  const eventEmitter = createCarEventEmitter()
  if (eventEmitter == null) return () => {}
  const eventListener = eventEmitter.addListener('carPhoneMusicStateChanged', event => {
    handler(parseBluetoothMusicState(event as Partial<BluetoothMusicState> | null))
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
