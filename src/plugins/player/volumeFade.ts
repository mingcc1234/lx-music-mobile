import TrackPlayer from 'react-native-track-player'
import BackgroundTimer from 'react-native-background-timer'
import settingState from '@/store/setting/state'
import { isCarModeActive } from '@/core/car'

const FADE_DURATION = 260
const FADE_STEP_INTERVAL = 40
const START_VOLUME_RATIO = 0.12

let fadeTimer: number | null = null
let fadeToken = 0

const clearFadeTimer = () => {
  if (fadeTimer == null) return
  BackgroundTimer.clearInterval(fadeTimer)
  fadeTimer = null
}

/**
 * 取消正在进行的淡入并恢复目标音量（车机模式起播/切歌防爆音）
 */
export const cancelVolumeFade = (restore = true) => {
  fadeToken++
  clearFadeTimer()
  if (restore) void TrackPlayer.setVolume(settingState.setting['player.volume'])
}

export const playWithFade = async() => {
  fadeToken++
  clearFadeTimer()
  const targetVolume = settingState.setting['player.volume']
  if (!settingState.setting['car.volumeFade'] || !isCarModeActive()) {
    await TrackPlayer.play()
    return
  }
  const token = fadeToken
  const stepCount = Math.max(Math.round(FADE_DURATION / FADE_STEP_INTERVAL), 1)
  let step = 0
  await TrackPlayer.setVolume(targetVolume * START_VOLUME_RATIO)
  await TrackPlayer.play()
  fadeTimer = BackgroundTimer.setInterval(() => {
    if (token != fadeToken) {
      clearFadeTimer()
      return
    }
    step++
    const ratio = START_VOLUME_RATIO + (1 - START_VOLUME_RATIO) * (step / stepCount)
    void TrackPlayer.setVolume(targetVolume * Math.min(ratio, 1))
    if (step >= stepCount) clearFadeTimer()
  }, FADE_STEP_INTERVAL)
}

export const pauseWithFade = async() => {
  cancelVolumeFade(false)
  await TrackPlayer.pause()
  void TrackPlayer.setVolume(settingState.setting['player.volume'])
}
