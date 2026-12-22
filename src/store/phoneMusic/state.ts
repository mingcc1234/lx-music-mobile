import type { Line } from '@/plugins/lyric'

export interface InitState {
  connected: boolean
  /**
   * 是否处于手机蓝牙音乐播放模式（手机正在播放音乐，车机音乐暂停）
   */
  active: boolean
  playing: boolean
  title: string
  artist: string
  album: string
  duration: number
  position: number
  updatedAt: number
  listenerEnabled: boolean
  source: string
  packageName: string
  lyricLines: Line[]
  lyricLoading: boolean
  lyricLoaded: boolean
  lyricKey: string
}

const state: InitState = {
  connected: false,
  active: false,
  playing: false,
  title: '',
  artist: '',
  album: '',
  duration: 0,
  position: 0,
  updatedAt: 0,
  listenerEnabled: false,
  source: '',
  packageName: '',
  lyricLines: [],
  lyricLoading: false,
  lyricLoaded: false,
  lyricKey: '',
}

export default state
