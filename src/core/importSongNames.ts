import { toNewMusicInfo } from '@/utils'
import { similar } from '@/utils/common'
import musicSdk from '@/utils/musicSdk'
import { addListMusics, getListMusics } from '@/core/list'
import settingState from '@/store/setting/state'

const SONG_NAME_SEARCH_TIMEOUT = 6000
const SONG_NAME_SEARCH_LIMIT = 5
const SONG_NAME_IMPORT_CONCURRENCY = 3
const SONG_NAME_MAX_COUNT = 1000
const SONG_NAME_MATCH_THRESHOLD = 0.6

const ACCOMPANIMENT_RXP = /(伴奏|伴唱|纯音乐|消音|卡拉ok|karaoke|instrumental|ktv版|ktv伴|去人声)/
const NON_ORIGINAL_RXP = /(live|现场|演唱会|翻唱|cover|remix|\bdj\b|片段|试听|铃声|演奏|钢琴版|吉他版|八音盒|女声版|男声版|加快版|slowed|nightcore)/i

export type PreferVersion = 'original' | 'instrumental' | 'any'

export interface ParsedSongName {
  raw: string
  name: string
  singer: string
  keyword: string
}

export interface ImportSongNamesOptions {
  preferVersion?: PreferVersion
  onProgress?: (done: number, total: number) => void
  isCancelled?: () => boolean
}

export interface ImportSongNamesResult {
  total: number
  added: number
  existed: number
  notFound: number
  notFoundList: string[]
  cancelled: boolean
}

export const parseClipboardSongNames = (text: string): ParsedSongName[] => {
  const seen = new Set<string>()
  const result: ParsedSongName[] = []
  for (const line of text.split(/\r?\n/)) {
    const raw = line.replace(/\u00a0/g, ' ').trim()
    if (!raw) continue
    const key = raw.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    let name = raw
    let singer = ''
    const sepMatch = /^(.+?)\s+[-－—]\s+(.+)$/.exec(raw)
    if (sepMatch) {
      name = sepMatch[1].trim()
      singer = sepMatch[2].trim()
    }
    const keyword = singer ? `${name} ${singer}` : name
    if (!keyword) continue
    result.push({ raw, name, singer, keyword })
    if (result.length >= SONG_NAME_MAX_COUNT) break
  }
  return result
}

const normalizeSongName = (str: string) => str
  .replace(/[(（【[].*?[)）】\]]/g, '')
  .replace(/[\s\u3000·・.,，。!！?？'"“”‘’\-—_/\\]/g, '')
  .toLowerCase()

const scoreSongMatch = (parsed: ParsedSongName, info: LX.Music.MusicInfoOnline, preferVersion: PreferVersion): number => {
  const candName = info.name ?? ''
  const candSinger = info.singer ?? ''
  const fullText = `${candName} ${candSinger}`
  const isAccompaniment = ACCOMPANIMENT_RXP.test(fullText)
  const isOtherVersion = NON_ORIGINAL_RXP.test(fullText) && !isAccompaniment
  if (preferVersion === 'original') {
    if (isAccompaniment || isOtherVersion) return 0
  } else if (preferVersion === 'instrumental') {
    if (isOtherVersion) return 0
  }
  const normCandidateName = normalizeSongName(candName)
  let nameScore = similar(normalizeSongName(parsed.name), normCandidateName)
  // 兼容「歌手 - 歌名」等其他文本顺序
  const rawScore = similar(normalizeSongName(parsed.raw), normalizeSongName(`${candName}${candSinger}`))
  if (rawScore > nameScore) nameScore = rawScore
  let score = parsed.singer
    ? nameScore * 0.7 + similar(normalizeSongName(parsed.singer), normalizeSongName(candSinger)) * 0.3
    : nameScore
  if (preferVersion === 'instrumental' && isAccompaniment) score += 0.05
  if (preferVersion === 'any' && isOtherVersion) score -= 0.08
  return score
}

const withSearchTimeout = async<T>(promise: Promise<T>, ms: number): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise.catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => { resolve(null) }, ms)
      }),
    ])
  } finally {
    if (timer != null) clearTimeout(timer)
  }
}

export const searchBestSongMatch = async(
  parsed: ParsedSongName,
  preferVersion: PreferVersion = 'original',
): Promise<LX.Music.MusicInfoOnline | null> => {
  const sources = (musicSdk.sources ?? []).map(source => source.id as LX.OnlineSource)
  const lists = await Promise.all(sources.map(async(source) => {
    const searchApi = (musicSdk as unknown as Record<string, {
      musicSearch?: { search: (str: string, page: number, limit: number) => Promise<{ list?: any[] } | null> }
    }>)[source]?.musicSearch
    if (!searchApi?.search) return []
    try {
      const result = await withSearchTimeout(searchApi.search(parsed.keyword, 1, SONG_NAME_SEARCH_LIMIT), SONG_NAME_SEARCH_TIMEOUT)
      const rawList = result?.list ?? []
      const list: LX.Music.MusicInfoOnline[] = []
      for (const raw of rawList) {
        try {
          const info = toNewMusicInfo(raw) as LX.Music.MusicInfoOnline
          if (info?.id && info.name) list.push(info)
        } catch {}
      }
      return list
    } catch {
      return []
    }
  }))
  let best: LX.Music.MusicInfoOnline | null = null
  let bestScore = SONG_NAME_MATCH_THRESHOLD
  for (const list of lists) {
    for (const info of list) {
      const score = scoreSongMatch(parsed, info, preferVersion)
      if (score > bestScore) {
        bestScore = score
        best = info
      }
    }
  }
  return best
}

export const searchSongByName = async(
  name: string,
  singer?: string,
  preferVersion: PreferVersion = 'any',
): Promise<LX.Music.MusicInfoOnline | null> => {
  const raw = singer ? `${name} - ${singer}` : name
  const parsed = parseClipboardSongNames(raw)[0]
  if (!parsed) return null
  return await searchBestSongMatch(parsed, preferVersion)
}

export const importSongNamesToList = async(
  listId: string,
  items: ParsedSongName[],
  options: ImportSongNamesOptions = {},
): Promise<ImportSongNamesResult> => {
  const preferVersion = options.preferVersion ?? 'original'
  const isCancelled = options.isCancelled ?? (() => false)
  const existingList = await getListMusics(listId)
  const existingIds = new Set(existingList.map(item => {
    return 'progress' in item ? (item as unknown as LX.Download.ListItem).metadata.musicInfo.id : item.id
  }))
  const total = items.length
  const matches: Array<LX.Music.MusicInfoOnline | null> = new Array(total).fill(null)
  let nextIndex = 0
  let done = 0
  const worker = async() => {
    while (true) {
      if (isCancelled()) return
      const index = nextIndex++
      if (index >= total) return
      try {
        matches[index] = await searchBestSongMatch(items[index], preferVersion)
      } catch {
        matches[index] = null
      }
      done++
      options.onProgress?.(done, total)
    }
  }
  const workers: Array<Promise<void>> = []
  for (let i = 0; i < Math.min(SONG_NAME_IMPORT_CONCURRENCY, total); i++) workers.push(worker())
  await Promise.all(workers)
  if (isCancelled()) {
    return { total, added: 0, existed: 0, notFound: 0, notFoundList: [], cancelled: true }
  }
  let existed = 0
  let notFound = 0
  const notFoundList: string[] = []
  const toAdd: LX.Music.MusicInfoOnline[] = []
  for (let i = 0; i < matches.length; i++) {
    const info = matches[i]
    if (!info) {
      notFound++
      notFoundList.push(items[i].raw)
      continue
    }
    if (existingIds.has(info.id)) {
      existed++
      continue
    }
    existingIds.add(info.id)
    toAdd.push(info)
  }
  if (toAdd.length) {
    await addListMusics(listId, toAdd, settingState.setting['list.addMusicLocationType'])
  }
  return { total, added: toAdd.length, existed, notFound, notFoundList, cancelled: false }
}
