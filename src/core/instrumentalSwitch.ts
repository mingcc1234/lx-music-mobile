import { switchMusicInPlace } from '@/core/player/player'
import { setStatusText } from '@/core/player/playStatus'
import playerState from '@/store/player/state'
import { toast } from '@/utils/tools'
import {
  findAccompanimentFor,
  findOriginalFor,
  getActiveInstrumentalSwitch,
  getMusicName,
  isAccompanimentName,
  setActiveInstrumentalSwitch,
  setInstrumentalModeEnabled,
} from '@/core/instrumental'

export { isAccompanimentName } from '@/core/instrumental'

let switching = false

export const isInstrumentalSwitching = () => switching

/**
 * 原曲/伴奏来回切换：保持当前播放进度无缝切换，不中断播放；
 * 手动切到伴奏后固定伴奏模式，后续切歌也自动使用伴奏；切回原唱后恢复原曲模式
 */
export const switchInstrumentalVersion = async(): Promise<boolean> => {
  if (switching) return false
  const playMusicInfo = playerState.playMusicInfo
  const currentMusic = playMusicInfo.musicInfo
  if (!currentMusic) {
    toast(global.i18n.t('instrumental_switch_failed'), 'short')
    return false
  }
  switching = true
  const currentId = currentMusic.id
  const listId = playMusicInfo.listId ?? null
  const active = getActiveInstrumentalSwitch()
  const currentIsAccompaniment = isAccompanimentName(getMusicName(currentMusic)) ||
    (active != null && active.accompaniment.id === currentId)
  const switchingText = global.i18n.t(currentIsAccompaniment ? 'instrumental_switch_original_switching' : 'instrumental_switch_switching')
  try {
    setStatusText(switchingText)
    if (currentIsAccompaniment) {
      toast(global.i18n.t('instrumental_switch_original_switching'), 'short')
      const matchedActive = active && active.accompaniment.id === currentId ? active : null
      let original: LX.Player.PlayMusic | null = matchedActive?.original ?? null
      if (!original) original = await findOriginalFor(currentMusic)
      if (!original) {
        toast(global.i18n.t('instrumental_switch_original_failed'), 'short')
        return false
      }
      const switched = await switchMusicInPlace(original, original)
      if (!switched) {
        toast(global.i18n.t('instrumental_switch_original_failed'), 'short')
        return false
      }
      setInstrumentalModeEnabled(false)
      setActiveInstrumentalSwitch({
        original,
        originalListId: matchedActive?.originalListId ?? listId,
        accompaniment: currentMusic,
        accompanimentListId: listId,
      })
      toast(global.i18n.t('instrumental_switch_original_success'), 'short')
      return true
    }
    toast(global.i18n.t('instrumental_switch_switching'), 'short')
    const matchedActive = active && active.original.id === currentId ? active : null
    let accompaniment: LX.Player.PlayMusic | null = matchedActive?.accompaniment ?? null
    if (!accompaniment) {
      const found = await findAccompanimentFor(currentMusic)
      if (found) accompaniment = found
    }
    if (!accompaniment) {
      toast(global.i18n.t('instrumental_switch_failed'), 'short')
      return false
    }
    // 伴奏通常没有独立歌词，使用原曲信息获取歌词
    const switched = await switchMusicInPlace(accompaniment, currentMusic)
    if (!switched) {
      toast(global.i18n.t('instrumental_switch_failed'), 'short')
      return false
    }
    setInstrumentalModeEnabled(true)
    setActiveInstrumentalSwitch({
      original: currentMusic,
      originalListId: listId,
      accompaniment,
      accompanimentListId: listId,
    })
    toast(global.i18n.t('instrumental_switch_success', { name: getMusicName(accompaniment) }), 'short')
    return true
  } catch (err) {
    console.log(err)
    toast(global.i18n.t(currentIsAccompaniment ? 'instrumental_switch_original_failed' : 'instrumental_switch_failed'), 'short')
    return false
  } finally {
    if (playerState.statusText === switchingText) setStatusText('')
    // eslint-disable-next-line require-atomic-updates
    switching = false
  }
}
