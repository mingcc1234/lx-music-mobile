import { arrShuffle } from '@/utils'
import { getListDetailAll } from '@/core/leaderboard'
import { getLyricInfo } from '@/core/music'
import { setMusicSingingMetrics } from './metrics'

const getIntv = (musicInfo: LX.Music.MusicInfo) => {
  if (!musicInfo.interval) return 0
  // if (musicInfo._interval) return musicInfo._interval
  let intvArr = musicInfo.interval.split(':')
  let intv = 0
  let unit = 1
  while (intvArr.length) {
    intv += parseInt(intvArr.pop()!) * unit
    unit *= 60
  }
  return intv
}

/**
 * 排序歌曲
 * @param list 歌曲列表
 * @param sortType 排序类型
 * @param fieldName 排序字段
 * @param localeId 排序语言
 * @returns
 */
export const sortListMusicInfo = (list: LX.Music.MusicInfo[], sortType: 'up' | 'down' | 'random', fieldName: 'name' | 'singer' | 'album' | 'time' | 'source', localeId: string) => {
  // console.log(sortType, fieldName, localeId)
  localeId = localeId.replaceAll('_', '-')
  switch (sortType) {
    case 'random':
      arrShuffle(list)
      break
    case 'up':
      if (fieldName == 'time') {
        list.sort((a, b) => {
          if (a.interval == null) {
            return b.interval == null ? 0 : -1
          } else return b.interval == null ? 1 : getIntv(a) - getIntv(b)
        })
      } else {
        switch (fieldName) {
          case 'name':
          case 'singer':
          case 'source':
            list.sort((a, b) => {
              if (a[fieldName] == null) {
                return b[fieldName] == null ? 0 : -1
              } else return b[fieldName] == null ? 1 : a[fieldName].localeCompare(b[fieldName], localeId)
            })
            break
          case 'album':
            list.sort((a, b) => {
              if (a.meta.albumName == null) {
                return b.meta.albumName == null ? 0 : -1
              } else return b.meta.albumName == null ? 1 : a.meta.albumName.localeCompare(b.meta.albumName, localeId)
            })
            break
        }
      }
      break
    case 'down':
      if (fieldName == 'time') {
        list.sort((a, b) => {
          if (a.interval == null) {
            return b.interval == null ? 0 : 1
          } else return b.interval == null ? -1 : getIntv(b) - getIntv(a)
        })
      } else {
        switch (fieldName) {
          case 'name':
          case 'singer':
          case 'source':
            list.sort((a, b) => {
              if (a[fieldName] == null) {
                return b[fieldName] == null ? 0 : 1
              } else return b[fieldName] == null ? -1 : b[fieldName].localeCompare(a[fieldName], localeId)
            })
            break
          case 'album':
            list.sort((a, b) => {
              if (a.meta.albumName == null) {
                return b.meta.albumName == null ? 0 : 1
              } else return b.meta.albumName == null ? -1 : b.meta.albumName.localeCompare(a.meta.albumName, localeId)
            })
            break
        }
      }
      break
  }
  return list
}


const HOT_BOARD_IDS = ['wy__3778678', 'tx__26', 'kw__16', 'mg__27186466']

const hotNameRxp = /[\s'"`,.。，、()（）[\]【】!！?？·~～-]/g
const hotSingerRxp = /、|&|;|；|\/|,|，|\||\s+(?:feat\.?|ft\.?)\s+/i

const normalizeHotName = (name?: string) => (name ?? '').toLowerCase().replace(hotNameRxp, '')

const normalizeHotSinger = (singer?: string) => {
  if (!singer) return ''
  const names = singer
    .split(hotSingerRxp)
    .map(name => normalizeHotName(name))
    .filter(Boolean)
  names.sort()
  return Array.from(new Set(names)).join('|')
}

export interface HotBoardRanks {
  nameAndSinger: Map<string, number>
  name: Map<string, number>
}

/**
 * 获取各平台热歌榜排名，同一首歌取各榜单中的最高名次
 */
export const getHotBoardRanks = async(): Promise<HotBoardRanks> => {
  const results = await Promise.allSettled(HOT_BOARD_IDS.map(async id => getListDetailAll(id)))
  const nameAndSinger = new Map<string, number>()
  const name = new Map<string, number>()
  const updateRank = (map: Map<string, number>, key: string, rank: number) => {
    if (!key) return
    const oldRank = map.get(key)
    if (oldRank == null || rank < oldRank) map.set(key, rank)
  }
  let hasData = false
  for (const result of results) {
    if (result.status != 'fulfilled' || !result.value.length) continue
    hasData = true
    result.value.forEach((musicInfo, index) => {
      const rank = index + 1
      const nameKey = normalizeHotName(musicInfo.name)
      updateRank(name, nameKey, rank)
      updateRank(nameAndSinger, `${nameKey}|${normalizeHotSinger(musicInfo.singer)}`, rank)
    })
  }
  if (!hasData) throw new Error('get hot board failed')
  return { nameAndSinger, name }
}

/**
 * 按热歌榜排名排序，未上榜的歌曲始终排在最后并保持原有顺序
 * @param isDesc 是否降序（排名靠后的在前）
 */
export const sortListMusicInfoByHot = (list: LX.Music.MusicInfo[], ranks: HotBoardRanks, isDesc = false) => {
  const getRank = (musicInfo: LX.Music.MusicInfo) => {
    const nameKey = normalizeHotName(musicInfo.name)
    if (!nameKey) return Infinity
    return ranks.nameAndSinger.get(`${nameKey}|${normalizeHotSinger(musicInfo.singer)}`) ??
      ranks.name.get(nameKey) ??
      Infinity
  }
  const rankList = list.map((musicInfo, index) => ({ musicInfo, index, rank: getRank(musicInfo) }))
  for (const item of rankList) {
    setMusicSingingMetrics(item.musicInfo, { hotRank: item.rank === Infinity ? undefined : item.rank })
  }
  if (!rankList.some(item => item.rank !== Infinity)) return list
  rankList.sort((a, b) => {
    if (a.rank == b.rank) return a.index - b.index
    if (a.rank === Infinity) return 1
    if (b.rank === Infinity) return -1
    return isDesc ? b.rank - a.rank : a.rank - b.rank
  })
  return rankList.map(item => item.musicInfo)
}


const LYRIC_FETCH_TIMEOUT = 8000
const LYRIC_FETCH_CONCURRENCY = 6

const withTimeout = async<T>(promise: Promise<T>, timeout: number): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise.catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => { resolve(null) }, timeout)
      }),
    ])
  } finally {
    if (timer != null) clearTimeout(timer)
  }
}

const fetchLyricText = async(musicInfo: LX.Music.MusicInfo): Promise<string> => {
  try {
    const lyricInfo = await withTimeout(getLyricInfo({ musicInfo, isRefresh: false, allowToggleSource: false }), LYRIC_FETCH_TIMEOUT)
    return lyricInfo?.lyric ?? ''
  } catch {
    return ''
  }
}

const runWithConcurrency = async<T, R>(items: T[], limit: number, handler: (item: T, index: number) => Promise<R>): Promise<R[]> => {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  const worker = async(): Promise<void> => {
    while (nextIndex < items.length) {
      const index = nextIndex++
      results[index] = await handler(items[index], index)
    }
  }
  const workers: Array<Promise<void>> = []
  for (let i = 0; i < Math.min(limit, items.length); i++) workers.push(worker())
  await Promise.all(workers)
  return results
}

const lyricTimeTagRxp = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const lyricWordTimeTagRxp = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g
const wideCharRxp = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/g
const latinWordRxp = /[a-zA-Z]+/g
const cantoneseRxp = /嘅|咗|唔|係|佢|喺|啲|咁|冇|嚟|噉|哋|啱/g
const instrumentalRxp = /纯音乐|伴奏|消音|卡拉OK|卡拉ok|KTV版|钢琴版|吉他版|八音盒|instrumental|karaoke/i
const hardNameRxp = /高音|戏腔|戏曲|美声|歌剧|海豚音|怒音|嘶吼|说唱|rap\b|R&B/i
const liveNameRxp = /live|现场|演唱会/i

interface TimedLyricLine {
  time: number
  text: string
}

const parseTimedLyrics = (lrc: string): TimedLyricLine[] => {
  const lineMap = new Map<string, TimedLyricLine>()
  for (const rawLine of lrc.split(/\r?\n/)) {
    lyricTimeTagRxp.lastIndex = 0
    const times: number[] = []
    let match: RegExpExecArray | null
    while ((match = lyricTimeTagRxp.exec(rawLine)) != null) {
      const minutes = parseInt(match[1], 10)
      const seconds = parseInt(match[2], 10)
      const fracStr = match[3] ?? ''
      const fraction = fracStr ? parseInt(fracStr, 10) / Math.pow(10, fracStr.length) : 0
      times.push(minutes * 60 + seconds + fraction)
    }
    if (!times.length) continue
    const text = rawLine.replace(lyricTimeTagRxp, '').replace(lyricWordTimeTagRxp, '').trim()
    if (!text) continue
    for (const time of times) {
      const key = `${time.toFixed(2)}|${text}`
      if (!lineMap.has(key)) lineMap.set(key, { time, text })
    }
  }
  return Array.from(lineMap.values()).sort((a, b) => a.time - b.time)
}

const countLyricSyllables = (text: string) => {
  const main = text.replace(/\([^)]*\)|（[^）]*）/g, '')
  const wideCount = (main.match(wideCharRxp) ?? []).length
  let latinSyllables = 0
  for (const word of main.match(latinWordRxp) ?? []) {
    latinSyllables += Math.max(1, Math.ceil(word.length / 2.5))
  }
  return wideCount + latinSyllables
}

const getLyricLanguageBonus = (text: string) => {
  const hanCount = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) ?? []).length
  const kanaCount = (text.match(/[\u3040-\u30ff]/g) ?? []).length
  const hangulCount = (text.match(/[\uac00-\ud7af]/g) ?? []).length
  const latinCount = (text.match(/[a-zA-Z]/g) ?? []).length
  const total = hanCount + kanaCount + hangulCount + latinCount
  if (!total) return 0
  if (kanaCount / total > 0.06) return 0.15
  if (hangulCount / total > 0.12) return 0.15
  if (latinCount / total > 0.5 && latinCount > hanCount * 1.5) return 0.05
  if ((text.match(cantoneseRxp) ?? []).length >= 2) return 0.08
  return 0
}

const clampScore = (value: number) => Math.min(Math.max(value, 0), 1)

const getLyricDifficultyScore = (lrc: string): number | null => {
  const lines = parseTimedLyrics(lrc)
  if (lines.length < 4) return null
  let totalSyllables = 0
  let totalDuration = 0
  let maxSyllables = 0
  let longLineCount = 0
  let validLineCount = 0
  const rates: number[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const syllables = countLyricSyllables(line.text)
    if (syllables <= 0) continue
    const next = lines[i + 1]
    let duration = next ? next.time - line.time : 4
    if (!(duration > 0)) duration = 2
    // 防止间奏导致歌词持续时间过长，从而低估咬字难度
    duration = Math.min(Math.max(duration, 0.4), syllables * 1.2 + 2)
    rates.push(syllables / duration)
    totalSyllables += syllables
    totalDuration += duration
    if (syllables > maxSyllables) maxSyllables = syllables
    if (syllables >= 14) longLineCount++
    validLineCount++
  }
  if (!validLineCount) return null
  const avgRate = totalSyllables / Math.max(totalDuration, 1)
  rates.sort((a, b) => a - b)
  const peakRate = rates[Math.min(rates.length - 1, Math.floor(rates.length * 0.9))]
  const rateScore = clampScore((avgRate - 1.8) / 4.2)
  const peakScore = clampScore((peakRate - 2.5) / 5.5)
  const continuityScore = clampScore((maxSyllables - 10) / 18)
  const longLineScore = clampScore((longLineCount / validLineCount - 0.1) / 0.4)
  const languageBonus = getLyricLanguageBonus(lines.map(line => line.text).join(' '))
  return 0.15 + rateScore * 0.38 + peakScore * 0.2 + continuityScore * 0.15 + longLineScore * 0.12 + languageBonus
}

const getSingingMetadataBonus = (musicInfo: LX.Music.MusicInfo) => {
  let bonus = 0
  const name = musicInfo.name ?? ''
  if (hardNameRxp.test(name)) bonus += 0.12
  if (liveNameRxp.test(name)) bonus += 0.05
  const intv = getIntv(musicInfo)
  if (intv > 300) bonus += 0.04
  else if (intv > 240) bonus += 0.02
  return bonus
}

/**
 * 按演唱简易程度排序
 * 结合带时间轴歌词的咬字速度、长句、语言与歌曲元数据估算，纯音乐/伴奏类歌曲始终排在最后
 * @param isDesc 是否降序（由难到易）
 */
export const sortListMusicInfoBySingDifficulty = async(list: LX.Music.MusicInfo[], isDesc = false): Promise<LX.Music.MusicInfo[]> => {
  const lyricTexts = await runWithConcurrency(list, LYRIC_FETCH_CONCURRENCY, async(musicInfo) => {
    if (instrumentalRxp.test(musicInfo.name ?? '')) return ''
    return fetchLyricText(musicInfo)
  })
  const scored = list.map((musicInfo, index) => {
    if (instrumentalRxp.test(musicInfo.name ?? '')) return { musicInfo, index, score: Infinity }
    const lyricScore = lyricTexts[index] ? getLyricDifficultyScore(lyricTexts[index]) : null
    // 无歌词或歌词无时间轴时使用中间基准分，仅依靠元数据调整
    const score = (lyricScore ?? 0.45) + getSingingMetadataBonus(musicInfo)
    return { musicInfo, index, score }
  })
  for (const item of scored) {
    setMusicSingingMetrics(item.musicInfo, { difficultyScore: item.score === Infinity ? undefined : item.score })
  }
  scored.sort((a, b) => {
    if (a.score == b.score) return a.index - b.index
    if (a.score === Infinity) return 1
    if (b.score === Infinity) return -1
    return isDesc ? b.score - a.score : a.score - b.score
  })
  return scored.map(item => item.musicInfo)
}


const variantRxp = /(\(|（).+(\)|）)/g
const variantRxp2 = /\s|'|\.|,|，|&|"|、|\(|\)|（|）|`|~|-|<|>|\||\/|\]|\[/g
export interface DuplicateMusicItem {
  id: string
  index: number
  group: string
  musicInfo: LX.Music.MusicInfo
}
/**
 * 过滤列表内重复的歌曲
 * @param list 歌曲列表
 * @param isFilterVariant 是否过滤 Live Explicit 等歌曲名
 * @returns
 */
export const filterDuplicateMusic = async(list: LX.Music.MusicInfo[], isFilterVariant: boolean = true) => {
  const listMap = new Map<string, DuplicateMusicItem[]>()
  const duplicateList = new Set<string>()
  const handleFilter = (name: string, index: number, musicInfo: LX.Music.MusicInfo) => {
    if (listMap.has(name)) {
      const targetMusicInfo = listMap.get(name)
      targetMusicInfo!.push({
        id: musicInfo.id,
        index,
        musicInfo,
        group: name,
      })
      duplicateList.add(name)
    } else {
      listMap.set(name, [{
        id: musicInfo.id,
        index,
        musicInfo,
        group: name,
      }])
    }
  }
  if (isFilterVariant) {
    list.forEach((musicInfo, index) => {
      let musicInfoName = musicInfo.name.toLowerCase().replace(variantRxp, '').replace(variantRxp2, '')
      musicInfoName ||= musicInfo.name.toLowerCase().replace(/\s+/g, '')
      handleFilter(musicInfoName, index, musicInfo)
    })
  } else {
    list.forEach((musicInfo, index) => {
      const musicInfoName = musicInfo.name.toLowerCase().trim()
      handleFilter(musicInfoName, index, musicInfo)
    })
  }
  // console.log(duplicateList)
  const duplicateNames = Array.from(duplicateList)
  duplicateNames.sort((a, b) => a.localeCompare(b))
  return duplicateNames.map(name => listMap.get(name)!).flat()
}
