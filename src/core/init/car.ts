import {
  getBluetoothMusicState,
  installBundledShizuku,
  onA2dpStateChanged,
  onApkReceived,
  onPhoneMusicStateChanged,
  onRemoteCommand,
  openBluetoothMusicApp as nativeOpenBluetoothMusicApp,
  openHotspotSettings,
  requestShizukuPermission,
  setAutoStart,
  setHotspotEnabled,
  speak,
  startApkReceive,
  startApkShare,
  startRemoteControl,
  stopApkReceive,
  stopApkShare,
  stopRemoteControl,
  tryStartShizuku,
} from '@/utils/nativeModules/car'
import type { HotspotEnableResult } from '@/utils/nativeModules/car'
import { isCarModeActive } from '@/core/car'
import {
  isPhoneMusicActive,
  resetPhoneMusicState,
  sendPhoneMusicCommand,
  updatePhoneMusicFromNative,
} from '@/core/phoneMusic'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import phoneMusicState from '@/store/phoneMusic/state'
import { pause, play, playNext, playPrev, togglePlay } from '@/core/player/player'
import { updateSetting } from '@/core/common'
import { seekBy } from '@/core/player/progress'
import { setVolume } from '@/plugins/player'
import { toast } from '@/utils/tools'
import { AppState } from 'react-native'
import BackgroundTimer from 'react-native-background-timer'
import { installApk } from '@/utils/nativeModules/utils'
import { APP_PROVIDER_NAME } from '@/config/constant'

const REMOTE_CONTROL_PORT = 8765
const BLUETOOTH_MUSIC_CHECK_INTERVAL = 1000
const BLUETOOTH_CONNECT_WATCH_INTERVAL = 3000

let bluetoothMusicCheckTimer: number | null = null
let bluetoothWatcherTimer: number | null = null
let bluetoothConnected = false
let bluetoothCheckBusy = false
// 本应用因手机蓝牙音乐播放而自动暂停，手机音乐停止后需要恢复
let pausedByPhoneMusic = false
// 蓝牙连接时手机正在播放音乐，延后到手机音乐停止后再自动续播
let resumeAfterPhoneMusicStops = false
// 上一次检测时本播放器是否正在播放
let wasOwnPlaying = false
let phoneMusicAccessTipShown = false
// 单次手机播放期间只自动打开一次车机蓝牙音乐应用
let bluetoothAppOpenedForPhoneMusic = false

const stopBluetoothMusicCheck = () => {
  if (bluetoothMusicCheckTimer != null) {
    BackgroundTimer.clearInterval(bluetoothMusicCheckTimer)
    bluetoothMusicCheckTimer = null
  }
  bluetoothConnected = false
  pausedByPhoneMusic = false
  resumeAfterPhoneMusicStops = false
  wasOwnPlaying = false
  bluetoothAppOpenedForPhoneMusic = false
  resetPhoneMusicState()
}

const canAutoPlayOwnMusic = () => {
  return !playerState.isPlay && !!playerState.playMusicInfo.musicInfo &&
    settingState.setting['car.autoResumeOnBluetooth']
}

const applyBluetoothMusicState = async(phonePlaying: boolean, isConnectCheck: boolean) => {
  if (phonePlaying) {
    if (playerState.isPlay) {
      pausedByPhoneMusic = true
      resumeAfterPhoneMusicStops = false
      await pause()
    } else if (wasOwnPlaying) {
      // 本播放器因音频焦点被手机音乐抢占而暂停，手机音乐停止后需要恢复
      pausedByPhoneMusic = true
    } else if (isConnectCheck && canAutoPlayOwnMusic()) {
      resumeAfterPhoneMusicStops = true
    }
    return
  }
  if (isConnectCheck) {
    if (canAutoPlayOwnMusic()) play()
    return
  }
  if (!pausedByPhoneMusic && !resumeAfterPhoneMusicStops) return
  const shouldResume = pausedByPhoneMusic || canAutoPlayOwnMusic()
  pausedByPhoneMusic = false
  resumeAfterPhoneMusicStops = false
  if (shouldResume && !playerState.isPlay) play()
}

const checkBluetoothMusicState = async(isConnectCheck = false) => {
  if (bluetoothCheckBusy || !bluetoothConnected) return
  if (!isCarModeActive()) {
    stopBluetoothMusicCheck()
    return
  }
  bluetoothCheckBusy = true
  const resetBusy = () => { bluetoothCheckBusy = false }
  try {
    const state = await getBluetoothMusicState(playerState.isPlay)
    if (!bluetoothConnected || !isCarModeActive()) return
    if (!state.connected) {
      updatePhoneMusicFromNative(state)
      await applyBluetoothMusicState(false, isConnectCheck)
      bluetoothAppOpenedForPhoneMusic = false
      wasOwnPlaying = playerState.isPlay
      return
    }
    updatePhoneMusicFromNative(state)
    if (state.phonePlaying && !state.listenerEnabled && !phoneMusicAccessTipShown) {
      phoneMusicAccessTipShown = true
      toast(global.i18n.t('car_phone_music_access_denied'), 'long')
    }
    await applyBluetoothMusicState(state.phonePlaying, isConnectCheck)
    if (state.phonePlaying) {
      // 同一次蓝牙连接期间只自动打开一次车机蓝牙音乐应用，避免暂停后继续播放时反复跳出切回
      if (!bluetoothAppOpenedForPhoneMusic && AppState.currentState == 'active') {
        bluetoothAppOpenedForPhoneMusic = true
        void nativeOpenBluetoothMusicApp(
          settingState.setting['car.bluetoothMusicApp'] || '',
          settingState.setting['car.bluetoothMusicActivity'] || '',
        )
      }
    }
    wasOwnPlaying = playerState.isPlay
  } catch {} finally {
    resetBusy()
  }
}

const startBluetoothMusicCheck = () => {
  if (bluetoothMusicCheckTimer != null) return
  bluetoothConnected = true
  bluetoothMusicCheckTimer = BackgroundTimer.setInterval(() => {
    void checkBluetoothMusicState()
  }, BLUETOOTH_MUSIC_CHECK_INTERVAL)
  void checkBluetoothMusicState(true)
}

const startBluetoothMusicCheckIfConnected = async() => {
  if (!isCarModeActive() || bluetoothConnected) return
  const state = await getBluetoothMusicState(playerState.isPlay)
  if (!state.connected || !isCarModeActive() || bluetoothConnected) return
  startBluetoothMusicCheck()
}

const startBluetoothConnectWatcher = () => {
  if (bluetoothWatcherTimer != null) return
  bluetoothWatcherTimer = BackgroundTimer.setInterval(() => {
    void startBluetoothMusicCheckIfConnected()
  }, BLUETOOTH_CONNECT_WATCH_INTERVAL)
  void startBluetoothMusicCheckIfConnected()
}

const stopBluetoothConnectWatcher = () => {
  if (bluetoothWatcherTimer == null) return
  BackgroundTimer.clearInterval(bluetoothWatcherTimer)
  bluetoothWatcherTimer = null
}

const changeVolume = (delta: number) => {
  const volume = Math.min(Math.max(Math.round((settingState.setting['player.volume'] + delta) * 100) / 100, 0), 1)
  updateSetting({ 'player.volume': volume })
  void setVolume(volume)
}

const handleRemoteCommand = (command: string) => {
  if (isPhoneMusicActive()) {
    switch (command) {
      case 'play':
      case 'pause':
      case 'toggle':
      case 'next':
      case 'prev':
        void sendPhoneMusicCommand(command)
        return
      case 'forward':
      case 'rewind':
        return
    }
  }
  switch (command) {
    case 'play':
      play()
      break
    case 'pause':
      void pause()
      break
    case 'toggle':
      togglePlay()
      break
    case 'next':
      void playNext()
      break
    case 'prev':
      void playPrev()
      break
    case 'forward':
      seekBy(10)
      break
    case 'rewind':
      seekBy(-10)
      break
    case 'volumeUp':
      changeVolume(0.1)
      break
    case 'volumeDown':
      changeVolume(-0.1)
      break
  }
}

const syncRemoteControl = async(enabled: boolean) => {
  if (enabled) {
    await startRemoteControl(REMOTE_CONTROL_PORT)
    return
  }
  await stopRemoteControl()
}

let autoHotspotActive = false
// 已引导用户去授权「修改系统设置」，授权页面返回后需要自动重试开启热点
let hotspotRetryOnResume = false
// 避免系统不支持自动开启热点时反复跳转系统热点设置页
let hotspotSettingsOpened = false
// 本次会话内已自动调起 Shizuku 安装/启动，避免返回应用时反复跳转
let shizukuInstallPrompted = false
let shizukuStartPrompted = false

const enableHotspotWithPermission = async(): Promise<HotspotEnableResult> => {
  let result = await setHotspotEnabled(true)
  if (result == 'shizuku_need_permission') {
    if (await requestShizukuPermission()) result = await setHotspotEnabled(true)
  }
  return result
}

const syncAutoHotspot = async(force = false) => {
  const autoHotspot = settingState.setting['car.remoteControl'] && settingState.setting['car.autoHotspot']
  if (!force && autoHotspot === autoHotspotActive) return
  autoHotspotActive = autoHotspot
  if (!force) hotspotSettingsOpened = false
  if (!autoHotspot) {
    hotspotRetryOnResume = false
    shizukuInstallPrompted = false
    shizukuStartPrompted = false
    await setHotspotEnabled(false)
    return
  }
  let result = await enableHotspotWithPermission()
  if (result == 'enabled' || result == 'already_enabled') return
  if (result == 'need_permission') {
    const page = await openHotspotSettings(true)
    if (page == 'write_settings') {
      hotspotRetryOnResume = true
      toast(global.i18n.t('car_hotspot_need_permission'), 'long')
      return
    }
  }
  if (result == 'shizuku_not_installed' && !shizukuInstallPrompted) {
    shizukuInstallPrompted = true
    const installResult = await installBundledShizuku()
    if (installResult == 'installer_opened' || installResult == 'already_installed') {
      hotspotRetryOnResume = true
      toast(global.i18n.t('car_hotspot_shizuku_installing'), 'long')
      return
    }
  }
  if (result == 'shizuku_not_running' && !shizukuStartPrompted) {
    shizukuStartPrompted = true
    const startResult = await tryStartShizuku()
    if (startResult == 'started') {
      result = await enableHotspotWithPermission()
      if (result == 'enabled' || result == 'already_enabled') return
    } else {
      hotspotRetryOnResume = true
      toast(global.i18n.t('car_hotspot_shizuku_start_guide'), 'long')
      return
    }
  }
  switch (result) {
    case 'shizuku_not_installed':
    case 'shizuku_not_supported':
      toast(global.i18n.t('car_hotspot_shizuku_not_installed'), 'long')
      break
    case 'shizuku_not_running':
      toast(global.i18n.t('car_hotspot_shizuku_not_running'), 'long')
      break
    case 'shizuku_need_permission':
      toast(global.i18n.t('car_hotspot_shizuku_permission_denied'), 'long')
      break
    default:
      toast(global.i18n.t('car_hotspot_open_failed'), 'long')
  }
  if (!hotspotSettingsOpened) {
    hotspotSettingsOpened = true
    void openHotspotSettings(false)
  }
}

let voiceAnnounceUnavailableTipShown = false
const announceText = (text: string) => {
  void speak(text).then((success) => {
    if (success || voiceAnnounceUnavailableTipShown) return
    voiceAnnounceUnavailableTipShown = true
    toast(global.i18n.t('player_voice_announce_unavailable'), 'long')
  })
}

const announceMusic = () => {
  if (!settingState.setting['player.voiceAnnounce']) return
  const { name, singer } = playerState.musicInfo
  if (!name) return
  announceText(singer ? `${name} - ${singer}` : name)
}

let lastPhoneMusicAnnounceKey = ''
const announcePhoneMusic = () => {
  if (!phoneMusicState.active || !phoneMusicState.title) {
    lastPhoneMusicAnnounceKey = ''
    return
  }
  if (!settingState.setting['player.voiceAnnounce'] || !isCarModeActive()) return
  const key = `${phoneMusicState.title}\u0000${phoneMusicState.artist}`
  if (key === lastPhoneMusicAnnounceKey) return
  lastPhoneMusicAnnounceKey = key
  announceText(phoneMusicState.artist ? `${phoneMusicState.title} - ${phoneMusicState.artist}` : phoneMusicState.title)
}

/**
 * 车机模式系统集成：开机自启同步、蓝牙连接/断开时的自动续播与暂停、局域网手机遥控与自动热点、TTS 语音播报
 * 手机蓝牙连接车机后，手机播放音乐时暂停本播放器让出音频，手机未播放音乐时播放本播放器音乐
 */
export default async() => {
  onApkReceived(({ path }) => {
    void installApk(path, APP_PROVIDER_NAME)
      .then(() => { toast(global.i18n.t('car_apk_received_install_tip')) })
      .catch(() => { toast(global.i18n.t('car_apk_received_install_failed'), 'long') })
  })

  const syncAutoStart = async() => {
    // 仅在车机模式下开启原生开机自启，避免普通手机被开机拉起
    await setAutoStart(!!settingState.setting['car.autoStart'] && isCarModeActive())
  }
  const syncApkShare = async() => {
    if (settingState.setting['car.shareApk']) {
      await startApkShare()
    } else {
      await stopApkShare()
    }
  }
  const syncApkReceive = async() => {
    if (settingState.setting['car.receiveApk']) {
      await startApkReceive()
    } else {
      await stopApkReceive()
    }
  }
  await syncAutoStart()
  await syncApkShare()
  await syncApkReceive()
  const remoteControl = !!settingState.setting['car.remoteControl']
  await syncRemoteControl(remoteControl)
  await syncAutoHotspot()

  global.state_event.on('configUpdated', (keys, settings) => {
    if (keys.includes('car.autoStart') || keys.includes('car.mode')) void syncAutoStart()
    if (keys.includes('car.shareApk')) void syncApkShare()
    if (keys.includes('car.receiveApk')) void syncApkReceive()
    if (keys.includes('car.remoteControl')) void syncRemoteControl(!!settings['car.remoteControl'])
    if (keys.includes('car.remoteControl') || keys.includes('car.autoHotspot')) {
      void syncAutoHotspot()
    }
    if (keys.includes('car.mode')) {
      if (isCarModeActive()) {
        startBluetoothConnectWatcher()
      } else {
        stopBluetoothConnectWatcher()
        stopBluetoothMusicCheck()
      }
    }
  })

  AppState.addEventListener('change', (state) => {
    if (state != 'active' || !hotspotRetryOnResume) return
    hotspotRetryOnResume = false
    void syncAutoHotspot(true)
  })

  onRemoteCommand(handleRemoteCommand)

  onPhoneMusicStateChanged(() => {
    if (!isCarModeActive()) return
    if (bluetoothConnected) {
      void checkBluetoothMusicState()
      return
    }
    void startBluetoothMusicCheckIfConnected()
  })

  global.app_event.on('musicToggled', announceMusic)
  global.state_event.on('phoneMusicChanged', announcePhoneMusic)

  onA2dpStateChanged((connected) => {
    if (!isCarModeActive()) return
    if (connected) {
      startBluetoothMusicCheck()
      return
    }
    stopBluetoothMusicCheck()
    if (!settingState.setting['car.pauseOnBluetoothDisconnect']) return
    if (!playerState.isPlay) return
    void pause()
  })

  if (isCarModeActive()) startBluetoothConnectWatcher()
}
