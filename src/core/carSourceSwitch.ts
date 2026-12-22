import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { setResource } from '@/plugins/player'
import { getOtherSource, getOnlineOtherSourceMusicUrl } from '@/core/music/utils'
import { rememberToggledMusicInfo, trySamePlatformSourceSwitch } from '@/core/carSources'
import { isCarModeActive } from '@/core/car'
import { saveMusicUrl } from '@/utils/data'
import { toast } from '@/utils/tools'

const switchMusicSource = async(musicInfo: LX.Music.MusicInfoOnline, manual = false): Promise<{ url: string, name: string } | null> => {
  const sameSourceResult = await trySamePlatformSourceSwitch({ musicInfo, isRefresh: true, force: true, manual }).catch(() => null)
  if (sameSourceResult) {
    return { url: sameSourceResult.url, name: sameSourceResult.sourceName }
  }

  try {
    const otherSource = await getOtherSource(musicInfo, true)
    if (otherSource.length) {
      const musicInfos = isCarModeActive() ? otherSource.slice(0, 2) : otherSource
      const result = await getOnlineOtherSourceMusicUrl({
        musicInfos: [...musicInfos],
        onToggleSource: () => {},
        isRefresh: true,
      })
      void rememberToggledMusicInfo(musicInfo, result.musicInfo)
      void saveMusicUrl(result.musicInfo, result.quality, result.url)
      void saveMusicUrl(musicInfo, result.quality, result.url)
      return { url: result.url, name: result.musicInfo.source }
    }
  } catch (err) {
    console.log(err)
  }
  return null
}

/**
 * 车机一键换源：优先同平台切换到其它已启用的内置音源，失败后再跨平台匹配换源
 */
export const switchCurrentMusicSource = async(): Promise<boolean> => {
  const musicInfo = playerState.playMusicInfo.musicInfo
  if (musicInfo == null || 'progress' in musicInfo || musicInfo.source == 'local') {
    toast(global.i18n.t('car_switch_source_failed'), 'short')
    return false
  }
  toast(global.i18n.t('car_switch_source_doing'), 'short')
  const playTime = playerState.progress.nowPlayTime

  const result = await switchMusicSource(musicInfo, true)
  if (result) {
    if (playerState.musicInfo.id !== musicInfo.id) return false
    setResource(musicInfo, result.url, playTime)
    toast(global.i18n.t('car_switch_source_success', { name: result.name }), 'short')
    return true
  }
  toast(global.i18n.t('car_switch_source_failed'), 'long')
  return false
}

let isAutoSwitching = false

export const isAutoSourceSwitching = () => isAutoSwitching

/**
 * 播放失败（音频错误/加载超时）时自动换源：先同平台多源切换，再跨平台匹配换源
 */
export const switchSourceForPlayError = async(musicInfo: LX.Music.MusicInfo | LX.Download.ListItem): Promise<boolean> => {
  if (isAutoSwitching) return false
  if ('progress' in musicInfo || musicInfo.source == 'local') return false
  if (!settingState.setting['player.autoSourceSwitch']) return false
  if (settingState.setting['player.offlineMode']) return false
  isAutoSwitching = true
  try {
    const playTime = playerState.progress.nowPlayTime
    const result = await switchMusicSource(musicInfo)
    if (!result) return false
    if (playerState.musicInfo.id !== musicInfo.id) return false
    setResource(musicInfo, result.url, playTime)
    toast(global.i18n.t('car_switch_source_success', { name: result.name }), 'short')
    return true
  } finally {
    // eslint-disable-next-line require-atomic-updates
    isAutoSwitching = false
  }
}
