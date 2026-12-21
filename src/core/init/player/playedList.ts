import { getPlayedList, savePlayedList } from '@/utils/data'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { setPlayedList } from '@/core/player/playedList'

let saveQueue = Promise.resolve()

const saveCurrentPlayedList = () => {
  const playedList = [...playerState.playedList]
  saveQueue = saveQueue
    .then(async() => {
      await savePlayedList(playedList)
    })
    .catch(() => {})
}

/**
 * 恢复随机播放的已播放列表并持久化后续变化，
 * 保证车机重启后随机模式仍记得本轮已随机过的歌曲，不会重新从头重复随机
 */
export default async() => {
  if (settingState.setting['player.togglePlayMethod'] == 'random') {
    const savedList = await getPlayedList()
    if (Array.isArray(savedList)) {
      const validList = savedList.filter(item => typeof item?.musicInfo?.id == 'string')
      if (validList.length) {
        const playMusicInfo = playerState.playMusicInfo
        const currentMusicInfo = playMusicInfo.musicInfo
        if (currentMusicInfo && !playMusicInfo.isTempPlay &&
          !validList.some(item => item.musicInfo.id == currentMusicInfo.id)) {
          validList.push({ ...(playMusicInfo as LX.Player.PlayMusicInfo) })
        }
        setPlayedList(validList)
      }
    }
  }

  global.state_event.on('playPlayedListChanged', saveCurrentPlayedList)
  global.state_event.on('configUpdated', (keys) => {
    if (keys.includes('player.togglePlayMethod')) saveCurrentPlayedList()
  })
}
