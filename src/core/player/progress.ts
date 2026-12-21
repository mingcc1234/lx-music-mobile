import playerActions from '@/store/player/action'
import playerState from '@/store/player/state'

export const seekBy = (delta: number) => {
  const { nowPlayTime, maxPlayTime } = playerState.progress
  if (!maxPlayTime) return
  const time = Math.min(Math.max(nowPlayTime + delta, 0), maxPlayTime)
  global.app_event.setProgress(time)
}

export const setNowPlayTime = (time: number) => {
  playerActions.setNowPlayTime(time)
}

export const setMaxplayTime = (time: number) => {
  playerActions.setMaxplayTime(time)
}

export const setProgress = (currentTime: number, totalTime: number) => {
  playerActions.setProgress(currentTime, totalTime)
}

