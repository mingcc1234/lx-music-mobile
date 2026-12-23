import initPlayer from './player'
import initPlayedList from './playedList'
import initPlayInfo from './playInfo'
import initPlayStatus from './playStatus'
import initPlayerEvent from './playerEvent'
import initWatchList from './watchList'
import initPlayProgress from './playProgress'
import initPreloadNextMusic from './preloadNextMusic'
import initLyric from './lyric'
import initAudioEffects from './audioEffects'

export default async(setting: LX.AppSetting) => {
  initAudioEffects()
  await initPlayer(setting)
  await initLyric(setting)
  await initPlayInfo(setting)
  await initPlayedList()
  initPlayStatus()
  initPlayerEvent()
  initWatchList()
  initPlayProgress()
  initPreloadNextMusic()
}
