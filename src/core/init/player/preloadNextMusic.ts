import BackgroundTimer from 'react-native-background-timer'
import { getMusicUrl } from '@/core/music'
import { getNextPlayMusicInfo, resetRandomNextMusicInfo } from '@/core/player/player'
import { checkUrl } from '@/utils/request'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { isCached } from '@/plugins/player/utils'
import { clearPreCacheStatusText, setPreCacheStatusText } from '@/core/player/playStatus'
import {
  cancelPreCacheJob,
  clearPendingPreCache,
  getPreCacheKey,
  initPreCache,
  preCacheMusicAudio,
} from '@/core/player/preCache'


const preloadMusicInfo = {
  isLoading: false,
  preProgress: 0,
  info: null as LX.Player.PlayMusicInfo | null,
  tried: false,
}
let preloadSeq = 0
let preCacheStatusTimer: number | null = null
let lastPreCacheProgress = -1

const clearPreCacheStatusTimer = () => {
  if (preCacheStatusTimer != null) {
    BackgroundTimer.clearTimeout(preCacheStatusTimer)
    preCacheStatusTimer = null
  }
}

const resetPreCacheStatus = () => {
  clearPreCacheStatusTimer()
  lastPreCacheProgress = -1
  clearPreCacheStatusText()
}

const showPreCacheResultStatus = (text: string) => {
  clearPreCacheStatusTimer()
  setPreCacheStatusText(text)
  preCacheStatusTimer = BackgroundTimer.setTimeout(() => {
    preCacheStatusTimer = null
    clearPreCacheStatusText()
  }, 2500)
}

const resetPreloadInfo = () => {
  preloadSeq++
  preloadMusicInfo.preProgress = 0
  preloadMusicInfo.info = null
  preloadMusicInfo.isLoading = false
  preloadMusicInfo.tried = false
  resetPreCacheStatus()
}

const isPreCacheEnabled = () => {
  if (!settingState.setting['player.preCacheNext']) return false
  const cacheSize = parseInt(settingState.setting['player.cacheSize'])
  return Number.isFinite(cacheSize) && cacheSize > 0
}

const getOnlineMusicInfo = (musicInfo: LX.Player.PlayMusic): LX.Music.MusicInfoOnline | null => {
  if ('progress' in musicInfo || musicInfo.source == 'local') return null
  return musicInfo
}

const preloadNextMusicUrl = async(musicInfo: LX.Music.MusicInfoOnline, seq: number) => {
  const url = await getMusicUrl({ musicInfo }).catch(() => '')
  if (seq !== preloadSeq || !url) return
  console.log('preload url', url)
  const [cached, available] = await Promise.all([isCached(url).catch(() => false), checkUrl(url).then(() => true).catch(() => false)])
  if (seq !== preloadSeq) return
  if (!cached && !available) {
    const refreshUrl = await getMusicUrl({ musicInfo, isRefresh: true }).catch(() => '')
    if (seq === preloadSeq) console.log('preload url refresh', refreshUrl)
  }
}

const preCacheNextMusic = async(musicInfo: LX.Music.MusicInfoOnline, seq: number) => {
  if (!isPreCacheEnabled()) return
  const currentMusicInfo = playerState.playMusicInfo.musicInfo
  if (currentMusicInfo && currentMusicInfo.id == musicInfo.id) return
  const currentOnlineMusicInfo = currentMusicInfo ? getOnlineMusicInfo(currentMusicInfo) : null
  const currentKey = currentOnlineMusicInfo ? getPreCacheKey(currentOnlineMusicInfo) : undefined
  const name = musicInfo.name || musicInfo.singer || '-'
  const downloadWithProgress = async(url: string) => {
    lastPreCacheProgress = -1
    return preCacheMusicAudio(musicInfo, url, currentKey, (progress) => {
      if (seq !== preloadSeq || progress === lastPreCacheProgress) return
      lastPreCacheProgress = progress
      setPreCacheStatusText(global.i18n.t('player__precache_next_downloading', { name, progress }))
    })
  }
  const finishFailed = () => {
    if (seq !== preloadSeq) return
    showPreCacheResultStatus(global.i18n.t('player__precache_next_failed', { name }))
  }
  const finishDone = () => {
    if (seq !== preloadSeq) return
    showPreCacheResultStatus(global.i18n.t('player__precache_next_done', { name }))
  }

  clearPreCacheStatusTimer()
  lastPreCacheProgress = -1
  setPreCacheStatusText(global.i18n.t('player__precache_next_preparing', { name }))
  console.log('preCache next music', musicInfo.name, musicInfo.singer)
  const url = await getMusicUrl({ musicInfo }).catch(() => '')
  if (seq !== preloadSeq) return
  if (!url) {
    finishFailed()
    return
  }
  try {
    if (await isCached(url)) {
      finishDone()
      return
    }
  } catch {}
  if (seq !== preloadSeq) return
  if (await downloadWithProgress(url)) {
    finishDone()
    return
  }
  if (seq !== preloadSeq) return

  setPreCacheStatusText(global.i18n.t('player__precache_next_retry', { name }))
  const refreshUrl = await getMusicUrl({ musicInfo, isRefresh: true }).catch(() => '')
  if (seq !== preloadSeq) return
  if (!refreshUrl || refreshUrl === url) {
    finishFailed()
    return
  }
  try {
    if (await isCached(refreshUrl)) {
      finishDone()
      return
    }
  } catch {}
  if (seq !== preloadSeq) return
  console.log('preCache next music refresh', musicInfo.name, refreshUrl)
  if (await downloadWithProgress(refreshUrl)) finishDone()
  else finishFailed()
}

const preloadNextMusic = async(curTime: number, preCache: boolean) => {
  if (preloadMusicInfo.isLoading || curTime - preloadMusicInfo.preProgress < 3) return
  preloadMusicInfo.isLoading = true
  preloadMusicInfo.tried = true
  preloadMusicInfo.preProgress = curTime
  const seq = preloadSeq
  console.log(preCache ? 'preCache next music info' : 'preload next music url')
  try {
    const info = await getNextPlayMusicInfo()
    if (seq !== preloadSeq || !info) return
    preloadMusicInfo.info = info
    const musicInfo = getOnlineMusicInfo(info.musicInfo)
    if (!musicInfo) return
    if (preCache) await preCacheNextMusic(musicInfo, seq)
    else await preloadNextMusicUrl(musicInfo, seq)
  } catch (err) {
    console.log('preload next music error', err)
  } finally {
    if (seq === preloadSeq) preloadMusicInfo.isLoading = false
  }
}

export default () => {
  void initPreCache()

  const setProgress = (time: number) => {
    if (!playerState.musicInfo.id) return
    preloadMusicInfo.preProgress = time
  }

  const handleSetPlayInfo = () => {
    resetPreloadInfo()
    void cancelPreCacheJob()
  }

  const handleConfigUpdated: typeof global.state_event.configUpdated = (keys) => {
    if (keys.includes('player.preCacheNext') || keys.includes('player.cacheSize')) {
      resetPreloadInfo()
      void cancelPreCacheJob()
      if (!isPreCacheEnabled()) clearPendingPreCache()
      return
    }
    if (!keys.includes('player.togglePlayMethod')) return
    if (!preloadMusicInfo.info || preloadMusicInfo.info.isTempPlay) return
    resetRandomNextMusicInfo()
    resetPreloadInfo()
    void cancelPreCacheJob()
    clearPendingPreCache()
    preloadMusicInfo.preProgress = playerState.progress.nowPlayTime
  }

  const handlePlayProgressChanged: typeof global.state_event.playProgressChanged = (progress) => {
    const duration = progress.maxPlayTime
    if (duration <= 0 || preloadMusicInfo.info != null || preloadMusicInfo.tried) return
    if (isPreCacheEnabled()) {
      const triggerTime = Math.min(5, duration / 4)
      if (progress.nowPlayTime >= triggerTime) {
        void preloadNextMusic(progress.nowPlayTime, true)
      }
      return
    }
    if (duration > 10 && duration - progress.nowPlayTime < 10) {
      void preloadNextMusic(progress.nowPlayTime, false)
    }
  }

  global.app_event.on('setProgress', setProgress)
  global.app_event.on('musicToggled', handleSetPlayInfo)
  global.state_event.on('configUpdated', handleConfigUpdated)
  global.state_event.on('playProgressChanged', handlePlayProgressChanged)
}
