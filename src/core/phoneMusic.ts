import Lyric, { type Line } from 'lrc-file-parser'
import musicSdk, { searchMusic } from '@/utils/musicSdk'
import { toNewMusicInfo, toOldMusicInfo } from '@/utils'
import {
  sendPhoneMusicCommand as nativeSendPhoneMusicCommand,
  type BluetoothMusicState,
  type PhoneMusicCommand,
} from '@/utils/nativeModules/car'
import phoneMusicState from '@/store/phoneMusic/state'

interface PhoneLyricResult {
  lrc: string
  tlrc: string
}

const lyricCache = new Map<string, PhoneLyricResult | null>()
let lyricRequestId = 0

const parseLyric = (lrc: string, tlrc?: string): Line[] => {
  let lines: Line[] = []
  const parser = new Lyric({
    onSetLyric: (parsedLines) => {
      lines = parsedLines
    },
  })
  parser.setLyric(lrc, tlrc ? [tlrc] : [])
  return lines
}

const normalizeKey = (value: unknown) => typeof value == 'string' ? value.toLowerCase().replace(/[\s'.,，&"、()（）`~<>|[\]!！-]/g, '') : ''

const fetchPhoneMusicLyric = async(title: string, artist: string, album: string): Promise<PhoneLyricResult | null> => {
  let candidates: any[] = []
  try {
    const resultList = await searchMusic({ name: title, singer: artist, source: '', limit: 10 })
    candidates = resultList.flatMap((item: any) => item?.list ?? [])
  } catch {}
  const titleKey = normalizeKey(title)
  const artistKey = normalizeKey(artist)
  const albumKey = normalizeKey(album)
  const seen = new Set<string>()
  const ranked: Array<{ candidate: any, score: number }> = []
  for (const candidate of candidates) {
    if (!candidate) continue
    const source = typeof candidate.source == 'string' ? candidate.source : ''
    if (!source) continue
    const id = `${source}_${candidate.songmid ?? candidate.songId ?? candidate.name ?? ''}`
    if (seen.has(id)) continue
    seen.add(id)
    const nameKey = normalizeKey(candidate.name)
    const singerKey = normalizeKey(candidate.singer)
    let score = 0
    if (nameKey && titleKey) {
      if (nameKey === titleKey) score += 5
      else if (nameKey.includes(titleKey) || titleKey.includes(nameKey)) score += 3
    }
    if (singerKey && artistKey) {
      if (singerKey === artistKey) score += 2
      else if (singerKey.includes(artistKey) || artistKey.includes(singerKey)) score += 1
    }
    if (albumKey && normalizeKey(candidate.albumName) === albumKey) score += 1
    ranked.push({ candidate, score })
  }
  ranked.sort((first, second) => second.score - first.score)
  const sdkMap = musicSdk as unknown as Record<string, {
    getLyric?: (musicInfo: any) => { promise: Promise<{ lyric?: unknown, tlyric?: unknown }> }
  }>
  for (const { candidate } of ranked.slice(0, 12)) {
    const source = typeof candidate?.source == 'string' ? candidate.source : ''
    const sdkItem = sdkMap[source]
    if (!source || !sdkItem?.getLyric) continue
    try {
      const musicInfo = toNewMusicInfo(candidate)
      const lyricInfo = await sdkItem.getLyric(toOldMusicInfo(musicInfo)).promise
      const lyric = typeof lyricInfo?.lyric == 'string' ? lyricInfo.lyric : ''
      const tlrc = typeof lyricInfo?.tlyric == 'string' ? lyricInfo.tlyric : ''
      if (lyric && /\[\d{1,3}:\d{1,2}/.test(lyric)) {
        return { lrc: lyric, tlrc }
      }
    } catch {}
  }
  return null
}

const emitPhoneMusicChanged = () => {
  global.state_event.phoneMusicChanged()
}

const loadLyric = async(key: string, title: string, artist: string, album: string) => {
  const requestId = ++lyricRequestId
  phoneMusicState.lyricKey = key
  phoneMusicState.lyricLines = []
  phoneMusicState.lyricLoading = true
  phoneMusicState.lyricLoaded = false
  emitPhoneMusicChanged()

  let result = lyricCache.get(key)
  if (result === undefined) {
    result = await Promise.race<PhoneLyricResult | null>([
      fetchPhoneMusicLyric(title, artist, album).catch(() => null),
      new Promise<null>((resolve) => {
        setTimeout(() => { resolve(null) }, 15000)
      }),
    ])
    lyricCache.set(key, result)
  }
  if (requestId !== lyricRequestId) return
  const lines = result ? parseLyric(result.lrc, result.tlrc) : []
  phoneMusicState.lyricLines = lines
  phoneMusicState.lyricLoading = false
  phoneMusicState.lyricLoaded = true
  emitPhoneMusicChanged()
}

/**
 * 将原生层上报的手机音乐状态同步到全局状态，并在歌名变化时获取歌词
 */
export const updatePhoneMusicFromNative = (nativeState: BluetoothMusicState) => {
  const active = nativeState.connected && nativeState.phonePlaying
  const title = nativeState.title
  const artist = nativeState.artist
  const key = active && title ? `${title}\u0000${artist}` : ''
  const previous = phoneMusicState

  let position = Math.max(nativeState.position, 0)
  let updatedAt = Date.now()
  const keyChanged = key !== previous.lyricKey
  // 部分车机不提供播放进度（恒为 0），此时按本地时间累计推进歌词进度
  if (active && position <= 0 && previous.active && previous.playing && !keyChanged) {
    position = previous.position + Math.max(updatedAt - previous.updatedAt, 0)
    if (nativeState.duration > 0) position = Math.min(position, nativeState.duration)
  }

  phoneMusicState.connected = nativeState.connected
  phoneMusicState.active = active
  phoneMusicState.playing = active
  phoneMusicState.title = title
  phoneMusicState.artist = artist
  phoneMusicState.album = nativeState.album
  phoneMusicState.duration = Math.max(nativeState.duration, 0)
  phoneMusicState.position = position
  phoneMusicState.updatedAt = updatedAt
  phoneMusicState.listenerEnabled = nativeState.listenerEnabled
  phoneMusicState.source = nativeState.source
  phoneMusicState.packageName = nativeState.packageName

  if (active) {
    if (key && key !== previous.lyricKey) {
      void loadLyric(key, title, artist, phoneMusicState.album)
      return
    }
    if (!key && previous.lyricKey) {
      lyricRequestId += 1
      phoneMusicState.lyricKey = ''
      phoneMusicState.lyricLines = []
      phoneMusicState.lyricLoading = false
      phoneMusicState.lyricLoaded = false
    }
  }
  emitPhoneMusicChanged()
}

export const resetPhoneMusicState = () => {
  lyricRequestId += 1
  phoneMusicState.connected = false
  phoneMusicState.active = false
  phoneMusicState.playing = false
  phoneMusicState.title = ''
  phoneMusicState.artist = ''
  phoneMusicState.album = ''
  phoneMusicState.duration = 0
  phoneMusicState.position = 0
  phoneMusicState.updatedAt = 0
  phoneMusicState.listenerEnabled = false
  phoneMusicState.source = ''
  phoneMusicState.packageName = ''
  phoneMusicState.lyricLines = []
  phoneMusicState.lyricLoading = false
  phoneMusicState.lyricLoaded = false
  phoneMusicState.lyricKey = ''
  emitPhoneMusicChanged()
}

export const isPhoneMusicActive = () => phoneMusicState.active

export const sendPhoneMusicCommand = async(command: PhoneMusicCommand) => {
  if (!phoneMusicState.active) return false
  return nativeSendPhoneMusicCommand(command)
}
