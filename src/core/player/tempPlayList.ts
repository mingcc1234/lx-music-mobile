import playerActions from '@/store/player/action'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { playNext } from './player'

/**
 * 按点歌人轮流排列待播队列：每位点歌人内部保持自己的点歌顺序，再按轮次每人取一首
 */
export const arrangeTempPlayListRoundRobin = (): boolean => {
  const list = playerState.tempPlayList
  if (list.length < 2) return false
  const groups = new Map<string, LX.Player.PlayMusicInfo[]>()
  for (const item of list) {
    const key = item.ktvOwnerId ? item.ktvOwnerId : '__local__'
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  if (groups.size < 2) return false
  const arrays = [...groups.values()]
  const result: LX.Player.PlayMusicInfo[] = []
  for (let round = 0; ; round++) {
    let added = false
    for (const arr of arrays) {
      const item = arr[round]
      if (item) {
        result.push(item)
        added = true
      }
    }
    if (!added) break
  }
  if (result.every((item, index) => item === list[index])) return false
  playerActions.setTempPlayList(result)
  return true
}

/**
 * 开启轮流演唱后重新整理待播队列顺序
 */
export const applyKtvQueueOrder = (force = false) => {
  if (!force && !settingState.setting['tv.ktvOneSong']) return
  arrangeTempPlayListRoundRobin()
}

/**
 * 添加歌曲到稍后播放列表
 * @param list 歌曲列表
 */
export const addTempPlayList = (list: LX.Player.TempPlayListItem[]) => {
  playerActions.addTempPlayList(list)
  applyKtvQueueOrder()
  if (!playerState.playMusicInfo.musicInfo) void playNext()
}
/**
 * 从稍后播放列表移除歌曲
 * @param index 歌曲位置
 */
export const removeTempPlayList = (index: number) => {
  playerActions.removeTempPlayList(index)
  applyKtvQueueOrder()
}
/**
 * 将稍后播放列表内指定歌曲置顶
 * @param index 歌曲位置
 */
export const topTempPlayList = (index: number) => {
  playerActions.topTempPlayList(index)
  applyKtvQueueOrder()
}
/**
 * 清空稍后播放列表
 */
export const clearTempPlayeList = () => {
  playerActions.clearTempPlayeList()
}
/**
 * 随机打乱稍后播放列表
 */
export const shuffleTempPlayList = () => {
  playerActions.shuffleTempPlayList()
  applyKtvQueueOrder()
}
