import playerActions from '@/store/player/action'
import playerState from '@/store/player/state'


export const setIsPlay = (val: boolean) => {
  if (playerState.isPlay == val) return
  playerActions.setIsPlay(val)
}


export const setStatusText = (val: string) => {
  if (playerState.statusText == val) return
  playerActions.setStatusText(val)
}

let preCacheStatusText = ''

/**
 * 后台预缓存状态：仅在当前没有其它播放操作提示时展示，避免覆盖正在加载歌曲的状态
 */
export const setPreCacheStatusText = (val: string) => {
  if (playerState.statusText && playerState.statusText !== preCacheStatusText) return
  preCacheStatusText = val
  setStatusText(val)
}

export const clearPreCacheStatusText = () => {
  const current = preCacheStatusText
  preCacheStatusText = ''
  if (!current || playerState.statusText !== current) return
  setStatusText('')
}
