import {
  onA2dpStateChanged,
  onRemoteCommand,
  setAutoStart,
  setHotspotEnabled,
  speak,
  startRemoteControl,
  stopRemoteControl,
} from '@/utils/nativeModules/car'
import { isCarModeActive } from '@/core/car'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { pause, play, playNext, playPrev, togglePlay } from '@/core/player/player'
import { updateSetting } from '@/core/common'
import { setVolume } from '@/plugins/player'
import { toast } from '@/utils/tools'

const REMOTE_CONTROL_PORT = 8765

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
 */
export default async() => {
  await setAutoStart(settingState.setting['car.autoStart'])
  const remoteControl = !!settingState.setting['car.remoteControl']
  await syncRemoteControl(remoteControl)
  await syncAutoHotspot()

  global.state_event.on('configUpdated', (keys, settings) => {
    if (keys.includes('car.autoStart')) void setAutoStart(!!settings['car.autoStart'])
    if (keys.includes('car.remoteControl')) void syncRemoteControl(!!settings['car.remoteControl'])
    if (keys.includes('car.remoteControl') || keys.includes('car.autoHotspot')) {
      void syncAutoHotspot()
    }
  })

  onRemoteCommand(handleRemoteCommand)

  global.app_event.on('musicToggled', announceMusic)

  onA2dpStateChanged((connected) => {
    if (!isCarModeActive()) return
    if (connected) {
      if (!settingState.setting['car.autoResumeOnBluetooth']) return
      if (playerState.isPlay || !playerState.playMusicInfo.musicInfo) return
      play()
      return
    }
    if (!settingState.setting['car.pauseOnBluetoothDisconnect']) return
    if (!playerState.isPlay) return
    void pause()
  })
}
