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
  isInstrumentalModeEnabled,
  setActiveInstrumentalSwitch,
  setInstrumentalModeEnabled,
} from '@/core/instrumental'

export { isAccompanimentName } from '@/core/instrumental'

let switching = false

export const isInstrumentalSwitching = () => switching

/**
 * 原曲/伴奏来回切换：保持当前播放进度无缝切换，不中断播放；
 * 切到伴奏后固定开启伴奏模式，后续切歌也保持伴奏；再次点击切回原曲并关闭伴奏模式
 * @param options.persistMode 是否在切换到伴奏后保持伴奏模式，默认 true
 */
export const switchInstrumentalVersion = async(options?: { persistMode?: boolean }): Promise<boolean> => {
  if (switching) return false
  const persistMode = options?.persistMode !== false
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
  const prevMode = isInstrumentalModeEnabled()
  const switchingText = global.i18n.t(currentIsAccompaniment ? 'instrumental_switch_original_switching' : 'instrumental_switch_switching')
  try {
    setStatusText(switchingText)
    if (currentIsAccompaniment) {
      toast(global.i18n.t('instrumental_switch_original_switching'), 'short')
      const matchedActive = active && active.accompaniment.id === currentId ? active : null
      let original: LX.Player.PlayMusic | null = matchedActive?.original ?? null
      if (!original) original = await findOriginalFor(currentMusic)
      if (!original) {
        setInstrumentalModeEnabled(prevMode)
        toast(global.i18n.t('instrumental_switch_original_failed'), 'short')
        return false
      }
      const switched = await switchMusicInPlace(original)
      if (!switched) {
        setInstrumentalModeEnabled(prevMode)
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
      setInstrumentalModeEnabled(prevMode)
      toast(global.i18n.t('instrumental_switch_failed'), 'short')
      return false
    }
    const switched = await switchMusicInPlace(accompaniment)
    if (!switched) {
      setInstrumentalModeEnabled(prevMode)
      toast(global.i18n.t('instrumental_switch_failed'), 'short')
      return false
    }
    setInstrumentalModeEnabled(persistMode)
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
    setInstrumentalModeEnabled(prevMode)
    toast(global.i18n.t(currentIsAccompaniment ? 'instrumental_switch_original_failed' : 'instrumental_switch_failed'), 'short')
    return false
  } finally {
    if (playerState.statusText === switchingText) setStatusText('')
    // eslint-disable-next-line require-atomic-updates
    switching = false
  }
}
