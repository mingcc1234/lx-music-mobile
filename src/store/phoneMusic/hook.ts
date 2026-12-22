import { useEffect, useState } from 'react'
import state, { type InitState } from './state'
import { formatPlayTime2 } from '@/utils/common'

export const usePhoneMusic = () => {
  const [value, update] = useState({ ...state })

  useEffect(() => {
    const handleUpdate = () => {
      update({ ...state })
    }
    global.state_event.on('phoneMusicChanged', handleUpdate)
    return () => {
      global.state_event.off('phoneMusicChanged', handleUpdate)
    }
  }, [])

  return value
}

const getActiveLyricLine = (lines: InitState['lyricLines'], position: number) => {
  if (!lines.length) return 0
  let activeLine = 0
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time <= position) activeLine = i
    else break
  }
  return activeLine
}

/**
 * 手机音乐播放进度与当前歌词行，仅在手机音乐播放期间定时刷新
 */
export const usePhoneMusicPlayback = () => {
  const music = usePhoneMusic()
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    setNow(Date.now())
  }, [music.active, music.playing, music.updatedAt])

  useEffect(() => {
    if (!music.active || !music.playing) return
    const timer = setInterval(() => {
      setNow(Date.now())
    }, 500)
    return () => {
      clearInterval(timer)
    }
  }, [music.active, music.playing])

  let position = music.position
  if (music.playing) position += Math.max(now - music.updatedAt, 0)
  if (music.duration > 0) position = Math.min(position, music.duration)
  position = Math.max(position, 0)
  const progress = music.duration > 0 ? Math.min(position / music.duration, 1) : 0

  return {
    ...music,
    currentPosition: position,
    progress,
    nowPlayTimeStr: formatPlayTime2(position / 1000),
    maxPlayTimeStr: formatPlayTime2(music.duration / 1000),
    activeLine: getActiveLyricLine(music.lyricLines, position),
  }
}
