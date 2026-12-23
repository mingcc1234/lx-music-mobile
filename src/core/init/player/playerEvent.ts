import { playNext, setMusicUrl } from '@/core/player/player'
import { setStatusText } from '@/core/player/playStatus'
import { getDuration, getPosition, isEmpty, setStop } from '@/plugins/player'
import { isActive } from '@/utils/tools'
import BackgroundTimer from 'react-native-background-timer'
import playerState from '@/store/player/state'
import { setNowPlayTime } from '@/core/player/progress'
import { isCarModeActive } from '@/core/car'
import {
  isShortPreviewMusic,
  resetPreviewSwitchTracking,
  switchSourceForPlayError,
  switchSourceForShortPreview,
} from '@/core/carSourceSwitch'


export default () => {
  let retryNum = 0
  let timeoutSwitchNum = 0
  let hasRefreshedUrlOnTimeout = false
  let handlingTimeoutSwitch = false

  let loadingTimeout: number | null = null
  let delayNextTimeout: number | null = null
  const getMaxTimeoutSwitch = () => isCarModeActive() ? 3 : 2
  const refreshUrlOnTimeout = (musicInfo: LX.Player.PlayMusic) => {
    if (hasRefreshedUrlOnTimeout) {
      void playNext(true)
      return
    }
    hasRefreshedUrlOnTimeout = true
    setMusicUrl(musicInfo, true)
    setStatusText(global.i18n.t('player__refresh_url'))
  }
  const startLoadingTimeout = () => {
    // console.log('start load timeout')
    clearLoadingTimeout()
    loadingTimeout = BackgroundTimer.setTimeout(() => {
      loadingTimeout = null
      if (global.lx.isPlayedStop) return
      const musicInfo = playerState.playMusicInfo.musicInfo
      if (!musicInfo) return
      if (handlingTimeoutSwitch) return
      if (timeoutSwitchNum < getMaxTimeoutSwitch()) {
        timeoutSwitchNum++
        handlingTimeoutSwitch = true
        setStatusText(global.i18n.t('toggle_source_try'))
        // 加载/缓冲超时说明当前链接大概率不可用，直接尝试换源
        void switchSourceForPlayError(musicInfo).then((switched) => {
          handlingTimeoutSwitch = false
          if (switched || playerState.musicInfo.id !== musicInfo.id) {
            if (switched) hasRefreshedUrlOnTimeout = false
            return
          }
          refreshUrlOnTimeout(musicInfo)
        }).catch(() => {
          handlingTimeoutSwitch = false
          if (playerState.musicInfo.id !== musicInfo.id) return
          refreshUrlOnTimeout(musicInfo)
        })
        return
      }
      void playNext(true)
    }, isCarModeActive() ? 8000 : 20000)
  }
  const clearLoadingTimeout = () => {
    if (!loadingTimeout) return
    BackgroundTimer.clearTimeout(loadingTimeout)
    loadingTimeout = null
  }

  const clearDelayNextTimeout = () => {
    // console.log(this.delayNextTimeout)
    if (!delayNextTimeout) return
    BackgroundTimer.clearTimeout(delayNextTimeout)
    delayNextTimeout = null
  }
  const addDelayNextTimeout = () => {
    clearDelayNextTimeout()
    delayNextTimeout = BackgroundTimer.setTimeout(() => {
      if (global.lx.isPlayedStop) {
        setStatusText('')
        return
      }
      void playNext(true)
    }, 5000)
  }

  const handleLoadstart = () => {
    console.log('handleLoadstart', playerState.isPlay)
    if (global.lx.isPlayedStop || !playerState.isPlay) return
    startLoadingTimeout()
    setStatusText(global.i18n.t('player__loading'))
  }

  // const handleLoadeddata = () => {
  //   setStatusText(global.i18n.t('player__loading'))
  // }

  // const handleCanplay = () => {
  //   setStatusText('')
  // }

  const checkShortPreviewOnPlaying = async() => {
    const musicInfo = playerState.playMusicInfo.musicInfo
    if (!musicInfo || !playerState.isPlay) return
    if ('progress' in musicInfo || musicInfo.source == 'local') return
    let duration = 0
    try {
      duration = await getDuration()
    } catch {
      return
    }
    if (playerState.playMusicInfo.musicInfo !== musicInfo || !playerState.isPlay) return
    if (!isShortPreviewMusic(musicInfo, duration)) return
    void switchSourceForShortPreview(musicInfo)
  }

  const handlePlaying = () => {
    setStatusText('')
    hasRefreshedUrlOnTimeout = false
    clearLoadingTimeout()
    void checkShortPreviewOnPlaying()
  }

  const handleEmpied = () => {
    clearDelayNextTimeout()
    clearLoadingTimeout()
  }

  const handleWating = () => {
    if (global.lx.isPlayedStop || !playerState.isPlay) return
    setStatusText(global.i18n.t('player__buffering'))
    // 缓冲状态同样启动超时计时，避免长时间卡在“缓冲中”
    if (loadingTimeout == null && !handlingTimeoutSwitch) startLoadingTimeout()
  }

  const handleError = () => {
    if (!playerState.musicInfo.id) return
    clearLoadingTimeout()
    if (global.lx.isPlayedStop) return
    if (playerState.playMusicInfo.musicInfo && retryNum < (isCarModeActive() ? 3 : 2)) { // 若音频URL无效则尝试刷新URL（车机模式多一次重试）
      let musicInfo = playerState.playMusicInfo.musicInfo
      void getPosition().then((position) => {
        if (position) setNowPlayTime(position)
      }).finally(() => {
        // console.log(this.retryNum)
        if (playerState.playMusicInfo.musicInfo !== musicInfo) return
        retryNum++
        if (retryNum > 1) {
          // 刷新 URL 后仍无法播放：尝试自动切换音源，换源失败再回退刷新 URL
          void switchSourceForPlayError(musicInfo).then((switched) => {
            if (switched || playerState.playMusicInfo.musicInfo !== musicInfo) return
            setMusicUrl(musicInfo, true)
            setStatusText(global.i18n.t('player__refresh_url'))
          }).catch(() => {
            if (playerState.playMusicInfo.musicInfo !== musicInfo) return
            setMusicUrl(musicInfo, true)
          })
          return
        }
        setMusicUrl(musicInfo, true)
        setStatusText(global.i18n.t('player__refresh_url'))
      })
      return
    }
    if (!isEmpty()) void setStop()

    if (isActive()) {
      setStatusText(global.i18n.t('player__error'))
      setTimeout(addDelayNextTimeout)
    } else {
      console.warn('error skip to next')
      void playNext(true)
    }
  }

  const handleSetPlayInfo = () => {
    resetPreviewSwitchTracking()
    retryNum = 0
    timeoutSwitchNum = 0
    hasRefreshedUrlOnTimeout = false
    handlingTimeoutSwitch = false
    clearDelayNextTimeout()
    clearLoadingTimeout()
  }

  // const handlePlayedStop = () => {
  //   clearDelayNextTimeout()
  //   clearLoadingTimeout()
  // }


  global.app_event.on('playerLoadstart', handleLoadstart)
  // global.app_event.on('playerLoadeddata', handleLoadeddata)
  // global.app_event.on('playerCanplay', handleCanplay)
  global.app_event.on('playerPlaying', handlePlaying)
  global.app_event.on('playerWaiting', handleWating)
  global.app_event.on('playerEmptied', handleEmpied)
  global.app_event.on('playerError', handleError)
  global.app_event.on('musicToggled', handleSetPlayInfo)
}
