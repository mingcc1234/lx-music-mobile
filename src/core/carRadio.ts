import { LIST_IDS } from '@/config/constant'
import { getList } from '@/core/player/playInfo'
import { playList } from '@/core/player/player'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import { getRandom } from '@/utils/common'

const RADIO_LIST_IDS = [LIST_IDS.LOVE, LIST_IDS.DEFAULT] as const

/**
 * 车机漫游电台：从「我的喜欢」或默认列表中随机选歌并切到随机播放模式继续播放
 * @returns 是否成功开始播放
 */
export const startCarRadio = async(): Promise<boolean> => {
  for (const listId of RADIO_LIST_IDS) {
    const list = getList(listId)
    if (!list.length) continue
    if (settingState.setting['player.togglePlayMethod'] != 'random') {
      updateSetting({ 'player.togglePlayMethod': 'random' })
    }
    await playList(listId, getRandom(0, list.length))
    return true
  }
  return false
}
