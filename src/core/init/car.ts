import {
  getBluetoothMusicState,
  onA2dpStateChanged,
  onApkReceived,
  onRemoteCommand,
  setAutoStart,
  setHotspotEnabled,
  speak,
  startApkReceive,
  startApkShare,
  startRemoteControl,
  stopApkReceive,
  stopApkShare,
  stopRemoteControl,
} from '@/utils/nativeModules/car'
import { isCarModeActive } from '@/core/car'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { pause, play, playNext, playPrev, togglePlay } from '@/core/player/player'
import { updateSetting } from '@/core/common'
import { seekBy } from '@/core/player/progress'
import { setVolume } from '@/plugins/player'
import { toast } from '@/utils/tools'
import BackgroundTimer from 'react-native-background-timer'
import { installApk } from '@/utils/nativeModules/utils'
import { APP_PROVIDER_NAME } from '@/config/constant'

const REMOTE_CONTROL_PORT = 8765
const BLUETOOTH_MUSIC_CHECK_INTERVAL = 1000

let bluetoothMusicCheckTimer: number | null = null
let bluetoothConnected = false
let bluetoothCheckBusy = false
// 本应用因手机蓝牙音乐播放而自动暂停，手机音乐停止后需要恢复
let pausedByPhoneMusic = false
// 蓝牙连接时手机正在播放音乐，延后到手机音乐停止后再自动续播
let resumeAfterPhoneMusicStops = false
// 上一次检测时本播放器是否正在播放
let wasOwnPlaying = false

const stopBluetoothMusicCheck = () => {
  if (bluetoothMusicCheckTimer != null) {
    BackgroundTimer.clearInterval(bluetoothMusicCheckTimer)
    bluetoothMusicCheckTimer = null
  }
  bluetoothConnected = false
  pausedByPhoneMusic = false
  resumeAfterPhoneMusicStops = false
  wasOwnPlaying = false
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
    if (!state.connected) return
    await applyBluetoothMusicState(state.phonePlaying, isConnectCheck)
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

const changeVolume = (delta: number) => {
  const volume = Math.min(Math.max(Math.round((settingState.setting['player.volume'] + delta) * 100) / 100, 0), 1)
  updateSetting({ 'player.volume': volume })
  void setVolume(volume)
}

const handleRemoteCommand = (command: string) => {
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

const syncAutoHotspot = async() => {
  const autoHotspot = settingState.setting['car.remoteControl'] && settingState.setting['car.autoHotspot']
  if (autoHotspot === autoHotspotActive) return
  autoHotspotActive = autoHotspot
  const result = await setHotspotEnabled(autoHotspot)
  if (autoHotspot && (result == 'manual' || result == 'failed')) {
    toast(global.i18n.t('car_hotspot_open_failed'), 'long')
  }
}

const announceMusic = () => {
  if (!settingState.setting['car.voiceAnnounce'] || !isCarModeActive()) return
  const { name, singer } = playerState.musicInfo
  if (!name) return
  void speak(singer ? `${name} - ${singer}` : name)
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
        void startBluetoothMusicCheckIfConnected()
      } else {
        stopBluetoothMusicCheck()
      }
    }
  })

  onRemoteCommand(handleRemoteCommand)

  global.app_event.on('musicToggled', announceMusic)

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

  void startBluetoothMusicCheckIfConnected()
}
