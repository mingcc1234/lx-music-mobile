import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { setResource } from '@/plugins/player'
import { getOtherSource, getOnlineOtherSourceMusicUrl } from '@/core/music/utils'
import { rememberToggledMusicInfo, trySamePlatformSourceSwitch } from '@/core/carSources'
import { isCarModeActive } from '@/core/car'
import { saveMusicUrl } from '@/utils/data'
import { toast } from '@/utils/tools'
import { setStatusText } from '@/core/player/playStatus'

const parseIntervalSeconds = (interval?: string | null): number => {
  if (!interval) return 0
  const parts = interval.trim().split(':').map(part => Number(part))
  if (!parts.length || parts.some(part => !Number.isFinite(part))) return 0
  return parts.reduce((total, part) => total * 60 + part, 0)
}

/**
 * 判断当前音频是否为试听片段：实际时长明显短于歌曲标注时长
 */
export const isShortPreviewMusic = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem, actualDuration: number): boolean => {
  if (!Number.isFinite(actualDuration) || actualDuration <= 0) return false
  if ('progress' in musicInfo || musicInfo.source == 'local') return false
  if (!settingState.setting['player.autoSourceSwitch'] || settingState.setting['player.offlineMode']) return false
  const expected = parseIntervalSeconds(musicInfo.interval)
  if (expected > 0) {
    // 标注时长较长，而实际音频不超过 90 秒且明显短于标注时长，视为试听片段
    return expected >= 90 && actualDuration <= 90 && expected - actualDuration >= 60 && actualDuration < expected * 0.6
  }
  // 缺少时长信息时，仅将极短音频视为试听片段
  return actualDuration <= 30
}

const switchMusicSource = async(musicInfo: LX.Music.MusicInfoOnline, manual = false, options: {
  excludeApiIds?: string[]
  excludePlatforms?: LX.OnlineSource[]
} = {}): Promise<{ url: string, name: string } | null> => {
  const sameSourceResult = await trySamePlatformSourceSwitch({
    musicInfo,
    isRefresh: true,
    force: true,
    manual,
    excludeApiIds: options.excludeApiIds,
  }).catch(() => null)
  if (sameSourceResult) {
    return { url: sameSourceResult.url, name: sameSourceResult.sourceName }
  }

  try {
    const otherSourceAll = await getOtherSource(musicInfo, true)
    const excludePlatforms = options.excludePlatforms?.length ? new Set(options.excludePlatforms) : null
    const otherSource = excludePlatforms
      ? otherSourceAll.filter(item => !excludePlatforms.has(item.source))
      : otherSourceAll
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
  const switchingText = global.i18n.t('car_switch_source_doing')
  setStatusText(switchingText)
  toast(switchingText, 'short')
  const playTime = playerState.progress.nowPlayTime

  const result = await switchMusicSource(musicInfo, true)
  if (result) {
    if (playerState.musicInfo.id !== musicInfo.id) {
      if (playerState.statusText === switchingText) setStatusText('')
      return false
    }
    setResource(musicInfo, result.url, playTime)
    toast(global.i18n.t('car_switch_source_success', { name: result.name }), 'short')
    return true
  }
  if (playerState.statusText === switchingText) setStatusText('')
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
  const switchingText = global.i18n.t('toggle_source_try')
  setStatusText(switchingText)
  try {
    const playTime = playerState.progress.nowPlayTime
    const result = await switchMusicSource(musicInfo)
    if (!result) {
      if (playerState.statusText === switchingText) setStatusText('')
      return false
    }
    if (playerState.musicInfo.id !== musicInfo.id) {
      if (playerState.statusText === switchingText) setStatusText('')
      return false
    }
    setResource(musicInfo, result.url, playTime)
    toast(global.i18n.t('car_switch_source_success', { name: result.name }), 'short')
    return true
  } finally {
    // eslint-disable-next-line require-atomic-updates
    isAutoSwitching = false
  }
}

interface ShortPreviewSwitchState {
  attempts: number
  excludedApiIds: Set<string>
  excludedPlatforms: Set<LX.OnlineSource>
}

const MAX_PREVIEW_SWITCH_ATTEMPTS = 3
const previewSwitchStates = new Map<string, ShortPreviewSwitchState>()
let previewSwitchPromise: Promise<boolean> | null = null

export const isPreviewSourceSwitching = () => previewSwitchPromise != null

export const waitForPreviewSourceSwitch = async(): Promise<boolean> => {
  if (!previewSwitchPromise) return false
  return previewSwitchPromise.catch(() => false)
}

/**
 * 切歌或重新起播新歌曲时重置试听片段换源记录
 */
export const resetPreviewSwitchTracking = () => {
  previewSwitchStates.clear()
}

/**
 * 检测到试听片段时自动换源：跳过已返回试听片段的音源，重新从 0 秒播放
 */
export const switchSourceForShortPreview = async(musicInfo: LX.Music.MusicInfo | LX.Download.ListItem): Promise<boolean> => {
  if (previewSwitchPromise) return previewSwitchPromise
  if (isAutoSwitching) return false
  if ('progress' in musicInfo || musicInfo.source == 'local') return false
  if (!settingState.setting['player.autoSourceSwitch']) return false
  if (settingState.setting['player.offlineMode']) return false

  const key = `${musicInfo.source}_${musicInfo.id}`
  let state = previewSwitchStates.get(key)
  if (!state) {
    state = { attempts: 0, excludedApiIds: new Set(), excludedPlatforms: new Set() }
    previewSwitchStates.set(key, state)
  }
  if (state.attempts >= MAX_PREVIEW_SWITCH_ATTEMPTS) return false

  const currentState = state
  const run = (async() => {
    currentState.attempts++
    const activeApiId = settingState.setting['common.apiSource']
    if (activeApiId) currentState.excludedApiIds.add(activeApiId)
    const playingMusicInfo = musicInfo.meta.toggleMusicInfo
    if (playingMusicInfo) currentState.excludedPlatforms.add(playingMusicInfo.source)
    else currentState.excludedPlatforms.add(musicInfo.source)

    isAutoSwitching = true
    try {
      setStatusText(global.i18n.t('player__preview_source_switching'))
      const result = await switchMusicSource(musicInfo, false, {
        excludeApiIds: [...currentState.excludedApiIds],
        excludePlatforms: [...currentState.excludedPlatforms],
      }).catch(() => null)
      if (!result) {
        // 已无可切换音源，避免在歌曲播完后重复尝试
        currentState.attempts = MAX_PREVIEW_SWITCH_ATTEMPTS
        if (playerState.musicInfo.id === musicInfo.id) setStatusText('')
        return false
      }
      if (playerState.musicInfo.id !== musicInfo.id) return false
      setResource(musicInfo, result.url, 0)
      toast(global.i18n.t('car_switch_source_success', { name: result.name }), 'short')
      return true
    } finally {
      // eslint-disable-next-line require-atomic-updates
      isAutoSwitching = false
    }
  })()
  previewSwitchPromise = run.finally(() => {
    previewSwitchPromise = null
  })
  return previewSwitchPromise
}
