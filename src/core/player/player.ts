import { isInitialized, initial as playerInitial, isEmpty, setPause, setPlay, setResource, setResourceSeamless, setStop, initTrackInfo, getPosition } from '@/plugins/player'
import { delayUpdateMusicInfo } from '@/plugins/player/playList'
import { setProgress as setPlayerProgress } from './progress'
import {
  setStatusText,
} from '@/core/player/playStatus'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import {
  getList,
  setPlayMusicInfo,
  setMusicInfo,
  setPlayListId,
} from '@/core/player/playInfo'
import {
  clearPlayedList,
  addPlayedList,
  removePlayedList,
} from '@/core/player/playedList'
import {
  clearTempPlayeList,
  removeTempPlayList,
} from '@/core/player/tempPlayList'
import { getMusicUrl, getPicPath, getLyricInfo } from '@/core/music'
import { requestMsg } from '@/utils/message'
import { getRandom } from '@/utils/common'
import { filterList } from './utils'
import BackgroundTimer from 'react-native-background-timer'
import { checkIgnoringBatteryOptimization, checkNotificationPermission, debounceBackgroundTimer } from '@/utils/tools'
import { LIST_IDS } from '@/config/constant'
import { addListMusics, removeListMusics } from '@/core/list'
import {
  findAccompanimentFor,
  getMusicName,
  isAccompanimentName,
  isInstrumentalModeEnabled,
  setActiveInstrumentalSwitch,
} from '@/core/instrumental'
import { addDislikeInfo } from '@/core/dislikeList'
import { getRememberedToggledMusicInfo } from '@/core/carSources'
import { isAutoSourceSwitching, switchSourceForPlayError } from '@/core/carSourceSwitch'
import { discardPreCachedMusic, takePreCachedMusicPath } from '@/core/player/preCache'

// import { checkMusicFileAvailable } from '@renderer/utils/music'

const createDelayNextTimeout = (delay: number) => {
  let timeout: number | null
  const clearDelayNextTimeout = () => {
    // console.log(this.timeout)
    if (timeout) {
      BackgroundTimer.clearTimeout(timeout)
      timeout = null
    }
  }

  const addDelayNextTimeout = () => {
    clearDelayNextTimeout()
    timeout = BackgroundTimer.setTimeout(() => {
      timeout = null
      if (global.lx.isPlayedStop) return
      console.log('delay next timeout timeout', delay)
      void playNext(true)
    }, delay)
  }

  return {
    clearDelayNextTimeout,
    addDelayNextTimeout,
  }
}
const { addDelayNextTimeout, clearDelayNextTimeout } = createDelayNextTimeout(5000)
const { addDelayNextTimeout: addLoadTimeout, clearDelayNextTimeout: clearLoadTimeout } = createDelayNextTimeout(100000)

const createGettingUrlId = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem) => {
  const tInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo.meta.toggleMusicInfo : musicInfo.meta.toggleMusicInfo
  return `${musicInfo.id}_${tInfo?.id ?? ''}`
}
/**
 * 检查音乐信息是否已更改
 */
const diffCurrentMusicInfo = (curMusicInfo: LX.Music.MusicInfo | LX.Download.ListItem): boolean => {
  // return curMusicInfo !== playerState.playMusicInfo.musicInfo || playerState.isPlay
  return createGettingUrlId(curMusicInfo) != global.lx.gettingUrlId || curMusicInfo.id != playerState.playMusicInfo.musicInfo?.id || playerState.isPlay
}

let gettingUrlRequestSeq = 0
/**
 * 获取链接过程中 toggleMusicInfo 可能被缓存映射或自动换源更新，
 * 同步当前请求的 gettingUrlId，避免本次请求被误判为已切歌而丢弃结果
 */
const syncGettingUrlId = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem, requestSeq: number) => {
  if (requestSeq !== gettingUrlRequestSeq) return
  const id = createGettingUrlId(musicInfo)
  if (global.lx.gettingUrlId === id) return
  if (!global.lx.gettingUrlId.startsWith(`${musicInfo.id}_`)) return
  global.lx.gettingUrlId = id
}

let cancelDelayRetry: (() => void) | null = null
const delayRetry = async(musicInfo: LX.Music.MusicInfo | LX.Download.ListItem, isRefresh = false, requestSeq = gettingUrlRequestSeq): Promise<string | null> => {
  // if (cancelDelayRetry) cancelDelayRetry()
  return new Promise<string | null>((resolve, reject) => {
    const time = getRandom(2, 6)
    setStatusText(global.i18n.t('player__getting_url_delay_retry', { time }))
    const tiemout = setTimeout(() => {
      getMusicPlayUrl(musicInfo, isRefresh, true, requestSeq).then((result) => {
        cancelDelayRetry = null
        resolve(result)
      }).catch(async(err: any) => {
        cancelDelayRetry = null
        reject(err)
      })
    }, time * 1000)
    cancelDelayRetry = () => {
      clearTimeout(tiemout)
      cancelDelayRetry = null
      resolve(null)
    }
  })
}
const getMusicPlayUrl = async(musicInfo: LX.Music.MusicInfo | LX.Download.ListItem, isRefresh = false, isRetryed = false, requestSeq = gettingUrlRequestSeq): Promise<string | null> => {
  if (!('progress' in musicInfo) && musicInfo.source != 'local') {
    if (isRefresh) {
      // 刷新链接时丢弃预缓存，避免继续使用可能损坏的本地文件
      discardPreCachedMusic(musicInfo)
    } else {
      const cachedPath = await takePreCachedMusicPath(musicInfo)
      if (cachedPath) {
        if (global.lx.isPlayedStop || diffCurrentMusicInfo(musicInfo)) return null
        setStatusText(global.i18n.t('player__precache_hit'))
        return cachedPath
      }
    }
  }
  // this.musicInfo.url = await getMusicPlayUrl(targetSong, type)
  setStatusText(global.i18n.t('player__getting_url'))
  addLoadTimeout()

  // const type = getPlayType(settingState.setting['player.isPlayHighQuality'], musicInfo)
  let toggleMusicInfo = ('progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo).meta.toggleMusicInfo
  if (!toggleMusicInfo && !('progress' in musicInfo) && musicInfo.source != 'local') {
    // 自动换源成功后缓存的映射，下次播放优先使用已成功来源
    toggleMusicInfo = await getRememberedToggledMusicInfo(musicInfo.id)
    if (toggleMusicInfo) {
      musicInfo.meta.toggleMusicInfo = toggleMusicInfo
      syncGettingUrlId(musicInfo, requestSeq)
    }
  }

  return (toggleMusicInfo ? getMusicUrl({
    musicInfo: toggleMusicInfo,
    isRefresh,
    allowToggleSource: false,
  }) : Promise.reject(new Error('not found'))).catch(async() => {
    return getMusicUrl({
      musicInfo,
      isRefresh,
      onToggleSource(mInfo) {
        if (diffCurrentMusicInfo(musicInfo)) return
        setStatusText(global.i18n.t('toggle_source_try'))
      },
    })
  }).then(url => {
    syncGettingUrlId(musicInfo, requestSeq)
    if (global.lx.isPlayedStop || diffCurrentMusicInfo(musicInfo)) return null

    return url
  }).catch(async err => {
    // console.log('err', err.message)
    syncGettingUrlId(musicInfo, requestSeq)
    if (global.lx.isPlayedStop ||
      diffCurrentMusicInfo(musicInfo) ||
      err.message == requestMsg.cancelRequest) return null

    if (err.message == requestMsg.tooManyRequests) return delayRetry(musicInfo, isRefresh, requestSeq)

    if (!isRetryed) return getMusicPlayUrl(musicInfo, isRefresh, true, requestSeq)

    throw err
  })
}

export const setMusicUrl = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem, isRefresh?: boolean) => {
  // addLoadTimeout()
  if (!diffCurrentMusicInfo(musicInfo)) return
  if (cancelDelayRetry) cancelDelayRetry()
  const requestSeq = ++gettingUrlRequestSeq
  global.lx.gettingUrlId = createGettingUrlId(musicInfo)
  void getMusicPlayUrl(musicInfo, isRefresh, false, requestSeq).then((url) => {
    if (!url || requestSeq !== gettingUrlRequestSeq) return
    setResource(musicInfo, url, playerState.progress.nowPlayTime)
  }).catch((err: any) => {
    if (requestSeq !== gettingUrlRequestSeq) return
    console.log(err)
    setStatusText(err.message as string)
    global.app_event.error()
    if (playerState.playMusicInfo.musicInfo === musicInfo) {
      // 正在换源时不再叠加触发，避免误切下一首
      if (isAutoSourceSwitching()) return
      // 获取歌曲失败时先尝试自动换源，换源也失败后再延迟切换下一首
      void switchSourceForPlayError(musicInfo).then((switched) => {
        if (switched || playerState.playMusicInfo.musicInfo !== musicInfo) return
        addDelayNextTimeout()
      }).catch(() => {
        if (playerState.playMusicInfo.musicInfo === musicInfo) addDelayNextTimeout()
      })
      return
    }
    addDelayNextTimeout()
  }).finally(() => {
    if (requestSeq === gettingUrlRequestSeq && musicInfo === playerState.playMusicInfo.musicInfo) {
      global.lx.gettingUrlId = ''
      clearLoadTimeout()
    }
  })
}

/**
 * 无缝切换当前播放歌曲：先解析新歌曲链接（期间当前歌曲继续播放），
 * 解析成功后不暂停当前播放，直接切到新音轨并保持原播放进度与播放状态
 */
export const switchMusicInPlace = async(nextMusicInfo: LX.Player.PlayMusic, lyricMusicInfo: LX.Player.PlayMusic = nextMusicInfo): Promise<boolean> => {
  const sourceMusicInfo = playerState.playMusicInfo.musicInfo
  if (!sourceMusicInfo) return false
  const sourceId = sourceMusicInfo.id
  let url = ''
  try {
    url = await getMusicUrl({ musicInfo: nextMusicInfo })
  } catch (err) {
    console.log(err)
    return false
  }
  if (!url || playerState.playMusicInfo.musicInfo?.id !== sourceId) return false
  if (!isInitialized()) return false
  let position = playerState.progress.nowPlayTime
  try {
    const currentPosition = await getPosition()
    if (Number.isFinite(currentPosition) && currentPosition >= 0) position = currentPosition
  } catch {}
  if (playerState.playMusicInfo.musicInfo?.id !== sourceId) return false
  const playMusicInfo = playerState.playMusicInfo
  const listId = playMusicInfo.listId ?? null
  const maxTime = playerState.progress.maxPlayTime
  const shouldPlay = playerState.isPlay
  // 伴奏版本名称通常带“伴奏”等关键字，歌词应沿用原曲的歌词信息
  const prevLyric = {
    lrc: playerState.musicInfo.lrc,
    tlrc: playerState.musicInfo.tlrc,
    lxlrc: playerState.musicInfo.lxlrc,
    rlrc: playerState.musicInfo.rlrc,
    rawlrc: playerState.musicInfo.rawlrc,
  }
  setPlayMusicInfo(
    listId,
    nextMusicInfo,
    true,
    playMusicInfo.ktvOwnerId,
    playMusicInfo.ktvOwnerName,
    playMusicInfo.ktvInstrumental,
  )
  setPlayerProgress(position, maxTime)
  void getPicPath({ musicInfo: nextMusicInfo, listId }).then((picUrl) => {
    if (nextMusicInfo.id != playerState.playMusicInfo.musicInfo?.id || playerState.musicInfo.pic == picUrl || playerState.loadErrorPicUrl == picUrl) return
    setMusicInfo({ pic: picUrl })
    global.app_event.picUpdated()
    delayUpdateMusicInfo(playerState.musicInfo)
  }).catch((err) => {
    console.log(err)
  })
  void getLyricInfo({ musicInfo: lyricMusicInfo }).then((lyricInfo) => {
    if (nextMusicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
    setMusicInfo({
      lrc: lyricInfo.lyric,
      tlrc: lyricInfo.tlyric,
      lxlrc: lyricInfo.lxlyric,
      rlrc: lyricInfo.rlyric,
      rawlrc: lyricInfo.rawlrcInfo.lyric,
    })
    global.app_event.lyricUpdated()
  }).catch((err) => {
    console.log(err)
    if (nextMusicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
    if (prevLyric.lrc) {
      setMusicInfo(prevLyric)
      global.app_event.lyricUpdated()
      return
    }
    setStatusText(global.i18n.t('lyric__load_error'))
  })
  await setResourceSeamless(nextMusicInfo, url, position, shouldPlay)
  delayUpdateMusicInfo(playerState.musicInfo)
  if (shouldPlay) global.app_event.play()
  else global.app_event.pause()
  return true
}

// 恢复上次播放的状态
const handleRestorePlay = async(restorePlayInfo: LX.Player.SavedPlayInfo) => {
  const musicInfo = playerState.playMusicInfo.musicInfo
  if (!musicInfo) return

  setTimeout(() => {
    global.app_event.setProgress(settingState.setting['player.isSavePlayTime'] ? restorePlayInfo.time : 0, restorePlayInfo.maxTime)
  })

  const playMusicInfo = playerState.playMusicInfo

  try {
    // 等待恢复用的占位曲目加入并切换完成，避免与启动自动播放时的新曲目加载并发冲突
    await initTrackInfo(musicInfo, playerState.musicInfo)
  } catch (err) {
    console.log(err)
  }

  void getPicPath({ musicInfo, listId: playMusicInfo.listId }).then((url: string) => {
    if (
      musicInfo.id != playMusicInfo.musicInfo?.id ||
      playerState.musicInfo.pic == url ||
      playerState.loadErrorPicUrl == url
    ) return
    setMusicInfo({ pic: url })
    global.app_event.picUpdated()
  }).catch((err) => {
    console.log(err)
  })

  void getLyricInfo({ musicInfo }).then((lyricInfo) => {
    if (musicInfo.id != playMusicInfo.musicInfo?.id) return
    setMusicInfo({
      lrc: lyricInfo.lyric,
      tlrc: lyricInfo.tlyric,
      lxlrc: lyricInfo.lxlyric,
      rlrc: lyricInfo.rlyric,
      rawlrc: lyricInfo.rawlrcInfo.lyric,
    })
    global.app_event.lyricUpdated()
  }).catch((err) => {
    console.log(err)
    if (musicInfo.id != playMusicInfo.musicInfo?.id) return
    setStatusText(global.i18n.t('lyric__load_error'))
  })

  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay) addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)
}


const debouncePlay = debounceBackgroundTimer((musicInfo: LX.Player.PlayMusic, lyricMusicInfo: LX.Player.PlayMusic = musicInfo) => {
  setMusicUrl(musicInfo)

  void getPicPath({ musicInfo, listId: playerState.playMusicInfo.listId }).then((url: string) => {
    if (
      musicInfo.id != playerState.playMusicInfo.musicInfo?.id ||
      playerState.musicInfo.pic == url ||
      playerState.loadErrorPicUrl == url) return
    setMusicInfo({ pic: url })
    global.app_event.picUpdated()
  }).catch((err) => {
    console.log(err)
  })

  void getLyricInfo({ musicInfo: lyricMusicInfo }).then((lyricInfo) => {
    if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
    setMusicInfo({
      lrc: lyricInfo.lyric,
      tlrc: lyricInfo.tlyric,
      lxlrc: lyricInfo.lxlyric,
      rlrc: lyricInfo.rlyric,
      rawlrc: lyricInfo.rawlrcInfo.lyric,
    })
    global.app_event.lyricUpdated()
  }).catch((err) => {
    console.log(err)
    if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
    setStatusText(global.i18n.t('lyric__load_error'))
  })
}, 200)

// 处理音乐播放
const handlePlay = async() => {
  if (!isInitialized()) {
    await checkNotificationPermission()
    void checkIgnoringBatteryOptimization()
    await playerInitial({
      volume: settingState.setting['player.volume'],
      playRate: settingState.setting['player.playbackRate'],
      cacheSize: settingState.setting['player.cacheSize'] ? parseInt(settingState.setting['player.cacheSize']) : 0,
      isHandleAudioFocus: settingState.setting['player.isHandleAudioFocus'],
      isEnableAudioOffload: settingState.setting['player.isEnableAudioOffload'],
    })
  }

  global.lx.isPlayedStop &&= false
  resetRandomNextMusicInfo()

  if (global.lx.restorePlayInfo) {
    const restorePlayInfo = global.lx.restorePlayInfo
    global.lx.restorePlayInfo = null
    await handleRestorePlay(restorePlayInfo)
    return
  }

  const playMusicInfo = playerState.playMusicInfo
  const musicInfo = playMusicInfo.musicInfo

  if (!musicInfo) return
  // 切歌/开始加载时立即进入加载态，避免先短暂显示为“播放”
  setStatusText(global.i18n.t('player__loading'))

  // 手动切到伴奏后固定伴奏模式，切歌时自动把当前歌曲替换为匹配的伴奏版本
  let targetMusicInfo: LX.Player.PlayMusic = musicInfo
  let lyricMusicInfo: LX.Player.PlayMusic = musicInfo
  if (isInstrumentalModeEnabled() && !isAccompanimentName(getMusicName(musicInfo))) {
    const accompaniment = await findAccompanimentFor(musicInfo).catch(() => null)
    if (playerState.playMusicInfo.musicInfo !== musicInfo) return
    if (accompaniment && isInstrumentalModeEnabled()) {
      const listId = playMusicInfo.listId ?? null
      setPlayMusicInfo(listId, accompaniment, true, playMusicInfo.ktvOwnerId, playMusicInfo.ktvOwnerName, playMusicInfo.ktvInstrumental)
      setActiveInstrumentalSwitch({
        original: musicInfo,
        originalListId: listId,
        accompaniment,
        accompanimentListId: listId,
      })
      targetMusicInfo = accompaniment
      lyricMusicInfo = musicInfo
    }
  }

  await setStop()
  global.app_event.pause()

  clearDelayNextTimeout()
  clearLoadTimeout()


  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay) addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)

  debouncePlay(targetMusicInfo, lyricMusicInfo)
}

/**
 * 播放列表内歌曲
 * @param listId 列表id
 * @param id 歌曲id
 */
export const playListById = async(listId: string, id: string) => {
  const prevListId = playerState.playInfo.playerListId
  setPlayListId(listId)
  const musicInfo = getList(listId).find(m => m.id == id)
  if (!musicInfo) return
  setPlayMusicInfo(listId, musicInfo)
  if (settingState.setting['player.isAutoCleanPlayedList'] || prevListId != listId) clearPlayedList()
  clearTempPlayeList()
  await handlePlay()
}

/**
 * 播放列表内歌曲
 * @param listId 列表id
 * @param index 播放的歌曲位置
 */
export const playList = async(listId: string, index: number) => {
  const prevListId = playerState.playInfo.playerListId
  setPlayListId(listId)
  setPlayMusicInfo(listId, getList(listId)[index])
  if (settingState.setting['player.isAutoCleanPlayedList'] || prevListId != listId) clearPlayedList()
  clearTempPlayeList()
  await handlePlay()
}

const handleToggleStop = async() => {
  await stop()
  setTimeout(() => {
    setPlayMusicInfo(null, null)
  })
}


const randomNextMusicInfo = {
  info: null as LX.Player.PlayMusicInfo | null,
  // index: -1,
}

/**
 * 随机播放时排除当前歌曲，避免列表一轮播完后立即随机到同一首歌
 */
const getRandomCandidates = (list: Array<LX.Music.MusicInfo | LX.Download.ListItem>, currentId?: string) => {
  if (list.length <= 1 || !currentId) return list
  const nextList = list.filter(m => m.id != currentId)
  return nextList.length ? nextList : list
}
export const resetRandomNextMusicInfo = () => {
  if (randomNextMusicInfo.info) {
    randomNextMusicInfo.info = null
    // randomNextMusicInfo.index = -1
  }
}

export const getNextPlayMusicInfo = async(): Promise<LX.Player.PlayMusicInfo | null> => {
  if (playerState.tempPlayList.length) { // 如果稍后播放列表存在歌曲则直接播放改列表的歌曲
    const playMusicInfo = playerState.tempPlayList[0]
    return playMusicInfo
  }

  if (playerState.playMusicInfo.musicInfo == null) return null

  if (randomNextMusicInfo.info) return randomNextMusicInfo.info

  const playMusicInfo = playerState.playMusicInfo
  const playInfo = playerState.playInfo
  // console.log(playInfo.playerListId)
  const currentListId = playInfo.playerListId
  if (!currentListId) return null
  const currentList = getList(currentListId)

  const playedList = playerState.playedList
  let currentMusicId: string | undefined
  if (playMusicInfo.isTempPlay) {
    const musicInfo = currentList[playInfo.playerPlayIndex]
    if (musicInfo) currentMusicId = musicInfo.id
  } else {
    currentMusicId = playMusicInfo.musicInfo!.id
  }
  if (playedList.length) { // 移除已播放列表内不存在原列表的歌曲
    const currentPlayedIndex = currentMusicId == null ? -1 : playedList.findIndex(m => m.musicInfo.id === currentMusicId)
    if (currentPlayedIndex > -1) {
      // 从已播放列表移除播放列表已删除的歌曲
      let index
      for (index = currentPlayedIndex + 1; index < playedList.length; index++) {
        const playMusicInfo = playedList[index]
        const currentId = playMusicInfo.musicInfo.id
        if (playMusicInfo.listId == currentListId && !currentList.some(m => m.id === currentId)) {
          removePlayedList(index)
          continue
        }
        break
      }

      if (index < playedList.length) return playedList[index]
    }
  }
  // const isCheckFile = findNum > 2 // 针对下载列表，如果超过两次都碰到无效歌曲，则过滤整个列表内的无效歌曲
  let { filteredList, playerIndex } = await filterList({ // 过滤已播放歌曲
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: true,
  })

  if (!filteredList.length) return null
  // let currentIndex: number = filteredList.indexOf(currentList[playInfo.playerPlayIndex])
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex

  let togglePlayMethod = settingState.setting['player.togglePlayMethod']
  let randomCandidates = filteredList
  if (togglePlayMethod == 'random') {
    randomCandidates = getRandomCandidates(filteredList, playMusicInfo.musicInfo?.id)
  }
  switch (togglePlayMethod) {
    case 'listLoop':
      nextIndex = playerIndex === filteredList.length - 1 ? 0 : playerIndex + 1
      break
    case 'random':
      nextIndex = getRandom(0, randomCandidates.length)
      break
    case 'list':
      nextIndex = playerIndex === filteredList.length - 1 ? -1 : playerIndex + 1
      break
    case 'singleLoop':
      break
    default:
      return null
  }
  if (nextIndex < 0) return null

  const nextPlayMusicInfo = {
    musicInfo: togglePlayMethod == 'random' ? randomCandidates[nextIndex] : filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  }

  if (togglePlayMethod == 'random') {
    randomNextMusicInfo.info = nextPlayMusicInfo
    // randomNextMusicInfo.index = nextIndex
  }
  return nextPlayMusicInfo
}

const handlePlayNext = async(playMusicInfo: LX.Player.PlayMusicInfo) => {
  setPlayMusicInfo(playMusicInfo.listId, playMusicInfo.musicInfo, playMusicInfo.isTempPlay, playMusicInfo.ktvOwnerId, playMusicInfo.ktvOwnerName, playMusicInfo.ktvInstrumental)
  await handlePlay()
}
/**
 * 下一曲
 * @param isAutoToggle 是否自动切换
 * @returns
 */
export const playNext = async(isAutoToggle = false): Promise<void> => {
  if (playerState.tempPlayList.length) { // 如果稍后播放列表存在歌曲则直接播放改列表的歌曲
    const playMusicInfo = playerState.tempPlayList[0]
    removeTempPlayList(0)
    await handlePlayNext(playMusicInfo)
    return
  }

  const playMusicInfo = playerState.playMusicInfo
  const playInfo = playerState.playInfo
  if (playMusicInfo.musicInfo == null) return handleToggleStop()

  // console.log(playInfo.playerListId)
  const currentListId = playInfo.playerListId
  if (!currentListId) return handleToggleStop()
  const currentList = getList(currentListId)

  const playedList = playerState.playedList
  let currentMusicId: string | undefined
  if (playMusicInfo.isTempPlay) {
    const musicInfo = currentList[playInfo.playerPlayIndex]
    if (musicInfo) currentMusicId = musicInfo.id
  } else {
    currentMusicId = playMusicInfo.musicInfo.id
  }

  if (playedList.length) { // 移除已播放列表内不存在原列表的歌曲
    const currentPlayedIndex = currentMusicId == null ? -1 : playedList.findIndex(m => m.musicInfo.id === currentMusicId)
    if (currentPlayedIndex > -1) {
      // 从已播放列表移除播放列表已删除的歌曲
      let index
      for (index = currentPlayedIndex + 1; index < playedList.length; index++) {
        const playMusicInfo = playedList[index]
        const currentId = playMusicInfo.musicInfo.id
        if (playMusicInfo.listId == currentListId && !currentList.some(m => m.id === currentId)) {
          removePlayedList(index)
          continue
        }
        break
      }

      if (index < playedList.length) {
        await handlePlayNext(playedList[index])
        return
      }
    }
  }
  if (randomNextMusicInfo.info) {
    await handlePlayNext(randomNextMusicInfo.info)
    return
  }
  // const isCheckFile = findNum > 2 // 针对下载列表，如果超过两次都碰到无效歌曲，则过滤整个列表内的无效歌曲
  let { filteredList, playerIndex } = await filterList({ // 过滤已播放歌曲
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: true,
  })

  if (!filteredList.length) return handleToggleStop()
  // let currentIndex: number = filteredList.indexOf(currentList[playInfo.playerPlayIndex])
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex

  let togglePlayMethod = settingState.setting['player.togglePlayMethod']
  if (!isAutoToggle) {
    switch (togglePlayMethod) {
      case 'list':
      case 'singleLoop':
      case 'none':
        togglePlayMethod = 'listLoop'
    }
  }
  let randomCandidates = filteredList
  if (togglePlayMethod == 'random') {
    randomCandidates = getRandomCandidates(filteredList, playMusicInfo.musicInfo?.id)
  }
  switch (togglePlayMethod) {
    case 'listLoop':
      nextIndex = playerIndex === filteredList.length - 1 ? 0 : playerIndex + 1
      break
    case 'random':
      nextIndex = getRandom(0, randomCandidates.length)
      break
    case 'list':
      nextIndex = playerIndex === filteredList.length - 1 ? -1 : playerIndex + 1
      break
    case 'singleLoop':
      break
    default:
      nextIndex = -1
      return
  }
  if (nextIndex < 0) return

  await handlePlayNext({
    musicInfo: togglePlayMethod == 'random' ? randomCandidates[nextIndex] : filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  })
}

/**
 * 上一曲
 */
export const playPrev = async(isAutoToggle = false): Promise<void> => {
  const playMusicInfo = playerState.playMusicInfo
  if (playMusicInfo.musicInfo == null) return handleToggleStop()
  const playInfo = playerState.playInfo

  const currentListId = playInfo.playerListId
  if (!currentListId) {
    // KTV 点歌走临时队列时没有播放列表上下文，避免直接停止播放，改为从头重播当前歌曲
    if (playerState.musicInfo.id) {
      global.app_event.setProgress(0)
      if (!playerState.isPlay) play()
      return
    }
    return handleToggleStop()
  }
  const currentList = getList(currentListId)

  const playedList = playerState.playedList
  let currentMusicId: string | undefined
  if (playMusicInfo.isTempPlay) {
    const musicInfo = currentList[playInfo.playerPlayIndex]
    if (musicInfo) currentMusicId = musicInfo.id
  } else {
    currentMusicId = playMusicInfo.musicInfo.id
  }
  if (playedList.length) {
    const currentPlayedIndex = currentMusicId == null ? -1 : playedList.findIndex(m => m.musicInfo.id === currentMusicId)
    if (currentPlayedIndex > -1) {
      // 从已播放列表移除播放列表已删除的歌曲
      let index
      for (index = currentPlayedIndex - 1; index > -1; index--) {
        const playMusicInfo = playedList[index]
        const currentId = playMusicInfo.musicInfo.id
        if (playMusicInfo.listId == currentListId && !currentList.some(m => m.id === currentId)) {
          removePlayedList(index)
          continue
        }
        break
      }

      if (index > -1) {
        await handlePlayNext(playedList[index])
        return
      }
    }
  }

  // const isCheckFile = findNum > 2
  let { filteredList, playerIndex } = await filterList({ // 过滤已播放歌曲
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: false,
  })
  if (!filteredList.length) return handleToggleStop()

  // let currentIndex = filteredList.indexOf(currentList[playInfo.playerPlayIndex])
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex
  let playList = filteredList
  if (!playMusicInfo.isTempPlay) {
    let togglePlayMethod = settingState.setting['player.togglePlayMethod']
    if (!isAutoToggle) {
      switch (togglePlayMethod) {
        case 'list':
        case 'singleLoop':
        case 'none':
          togglePlayMethod = 'listLoop'
      }
    }
    switch (togglePlayMethod) {
      case 'random':
        playList = getRandomCandidates(filteredList, playMusicInfo.musicInfo?.id)
        nextIndex = getRandom(0, playList.length)
        break
      case 'listLoop':
      case 'list':
        nextIndex = playerIndex === 0 ? filteredList.length - 1 : playerIndex - 1
        break
      case 'singleLoop':
        break
      default:
        nextIndex = -1
        return
    }
    if (nextIndex < 0) return
  }


  await handlePlayNext({
    musicInfo: playList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  })
}

/**
 * 恢复播放
 */
export const play = () => {
  if (playerState.playMusicInfo.musicInfo == null) return
  if (isEmpty()) {
    setStatusText(global.i18n.t('player__loading'))
    if (createGettingUrlId(playerState.playMusicInfo.musicInfo) != global.lx.gettingUrlId) setMusicUrl(playerState.playMusicInfo.musicInfo)
    return
  }
  void setPlay()
}

/**
 * 暂停播放
 */
export const pause = async() => {
  const statusText = playerState.statusText
  if (
    statusText === global.i18n.t('player__loading') ||
    statusText === global.i18n.t('player__buffering') ||
    statusText === global.i18n.t('player__getting_url')
  ) {
    setStatusText('')
  }
  await setPause()
}

/**
 * 停止播放
 */
export const stop = async() => {
  await setStop()
  setTimeout(() => {
    global.app_event.stop()
  })
}

/**
 * 播放、暂停播放切换
 */
export const togglePlay = () => {
  global.lx.isPlayedStop &&= false
  if (playerState.isPlay) {
    void pause()
  } else {
    play()
  }
}

/**
 * 收藏当前播放的歌曲
 */
export const collectMusic = () => {
  if (!playerState.playMusicInfo.musicInfo) return
  void addListMusics(LIST_IDS.LOVE, [
    'progress' in playerState.playMusicInfo.musicInfo
      ? playerState.playMusicInfo.musicInfo.metadata.musicInfo
      : playerState.playMusicInfo.musicInfo,
  ], settingState.setting['list.addMusicLocationType'])
}

/**
 * 取消收藏当前播放的歌曲
 */
export const uncollectMusic = () => {
  if (!playerState.playMusicInfo.musicInfo) return
  void removeListMusics(LIST_IDS.LOVE, [
    'progress' in playerState.playMusicInfo.musicInfo
      ? playerState.playMusicInfo.musicInfo.metadata.musicInfo.id
      : playerState.playMusicInfo.musicInfo.id,
  ])
}

/**
 * 不喜欢当前播放的歌曲
 */
export const dislikeMusic = async() => {
  if (!playerState.playMusicInfo.musicInfo) return
  const minfo = 'progress' in playerState.playMusicInfo.musicInfo ? playerState.playMusicInfo.musicInfo.metadata.musicInfo : playerState.playMusicInfo.musicInfo
  await addDislikeInfo([{ name: minfo.name, singer: minfo.singer }])
  await playNext(true)
}

