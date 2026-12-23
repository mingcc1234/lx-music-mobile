import BackgroundTimer from 'react-native-background-timer'
import { searchMusic } from '@/utils/musicSdk'
import { toNewMusicInfo } from '@/utils'

const ACCOMPANIMENT_TEST_RXP = /伴奏|伴唱|纯音乐|无人声|去人声|消音|卡拉\s*ok|オフボーカル|インスト|반주|노래방|\binstrumental\b|\binst\b\.?|\bkaraoke\b|\bbacking\s+track\b|\bminus\s+(?:one|vocal)\b|\bno\s+vocal\b|\boff\s+vocal\b|\bvocal\s+removed\b/i
const ACCOMPANIMENT_REMOVE_RXP = /(?:伴奏|伴唱|纯音乐|无人声|去人声|消音|卡拉\s*ok|オフボーカル|インスト|반주|노래방)(?:版|版本)?|\b(?:instrumental|inst\.?|karaoke|backing\s+track|minus\s+(?:one|vocal)|no\s+vocal|off\s+vocal|vocal\s+removed)\b(?:\s*version)?/gi
const BRACKET_RXP = /[（([【][^（()）[\]【】]*[）)\]】]/g
const VERSION_HINT_RXP = /伴奏|伴唱|纯音乐|无人声|去人声|消音|卡拉\s*ok|instrumental|inst\.?|karaoke|backing\s+track|minus|live|现场|翻唱|cover|remix|dj|demo|版|version|オフボーカル|インスト|반주|노래방/i
const VERSION_MARKER_RXP = /\b(?:live|remix|cover|dj|demo|nightcore|sped\s*up|slowed)\b|现场|演唱会|翻唱|混音|dj/i
// 特殊乐器/改编版本（如蓝调口琴版、钢琴版等），匹配时大幅降权，避免优先选到这类伴奏
const SPECIAL_VERSION_RXP = /\b(?:harmonica|piano|guitar|violin|cello|sax(?:ophone)?|drums?|orchestra(?:l)?|symphon(?:y|ic)|music\s*box|ukulele|bass|keyboard|accordion|flute|acoustic|unplugged)\b|蓝调口琴|布鲁斯口琴|口琴|钢琴|吉他|小提琴|大提琴|二胡|古筝|琵琶|笛子|箫|萨克斯|架子鼓|弦乐|管弦|交响|八音盒|音乐盒|尤克里里|贝斯|电子琴|手风琴|葫芦丝|陶笛|唢呐|乐器/i
const PUNCTUATION_RXP = /[\s'".,，、&()[\]（）【】`~\-_<>|/\\!！:：?？·]+/g
const CJK_RXP = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/
const SEARCH_TIMEOUT = 9000

interface BaseMusicInfo {
  name: string
  singer: string
  albumName: string
  interval: string
  source: LX.Source
}

export interface ActiveInstrumentalSwitch {
  original: LX.Player.PlayMusic
  originalListId: string | null
  accompaniment: LX.Player.PlayMusic
  accompanimentListId: string | null
}

let activeSwitch: ActiveInstrumentalSwitch | null = null
let instrumentalModeEnabled = false

export const isInstrumentalModeEnabled = () => instrumentalModeEnabled
export const setInstrumentalModeEnabled = (enabled: boolean) => {
  instrumentalModeEnabled = enabled
}
export const getActiveInstrumentalSwitch = () => activeSwitch
export const setActiveInstrumentalSwitch = (value: ActiveInstrumentalSwitch | null) => {
  activeSwitch = value
}

export const isAccompanimentName = (name?: string | null): boolean => {
  if (!name) return false
  return ACCOMPANIMENT_TEST_RXP.test(name)
}

export const getMusicName = (musicInfo: LX.Player.PlayMusic): string => {
  if ('progress' in musicInfo) return musicInfo.metadata.musicInfo.name
  return musicInfo.name
}

const normalizeKey = (str?: string | null): string => (str ?? '').toLowerCase().replace(PUNCTUATION_RXP, '')

const cleanBaseName = (name?: string | null): string => {
  let result = (name ?? '').replace(BRACKET_RXP, (match) => {
    return VERSION_HINT_RXP.test(match) || SPECIAL_VERSION_RXP.test(match) ? ' ' : match
  })
  result = result.replace(ACCOMPANIMENT_REMOVE_RXP, ' ')
  return result.replace(/^[-_—–\s]+|[-_—–\s]+$/g, '').trim()
}

const parseIntervalSeconds = (interval?: string | null): number => {
  if (!interval) return 0
  const parts = interval.trim().split(':').map(part => Number(part))
  if (!parts.length || parts.some(part => !Number.isFinite(part))) return 0
  return parts.reduce((total, part) => total * 60 + part, 0)
}

const getKeywordScore = (name: string): number => {
  const match = ACCOMPANIMENT_TEST_RXP.exec(name)
  if (!match) return 0
  const keyword = match[0].toLowerCase()
  if (keyword.includes('伴奏')) return 15
  if (keyword.includes('纯音乐')) return 12
  if (keyword.includes('instrumental')) return 12
  if (keyword.includes('卡拉') || keyword.includes('karaoke')) return 10
  return 8
}

const getBaseInfo = (musicInfo: LX.Player.PlayMusic): BaseMusicInfo => {
  if ('progress' in musicInfo) {
    const info = musicInfo.metadata.musicInfo
    return {
      name: info.name,
      singer: info.singer,
      albumName: info.meta?.albumName ?? '',
      interval: info.interval ?? '',
      source: info.source,
    }
  }
  return {
    name: musicInfo.name,
    singer: musicInfo.singer,
    albumName: musicInfo.meta?.albumName ?? '',
    interval: musicInfo.interval ?? '',
    source: musicInfo.source,
  }
}

const promiseWithTimeout = async<T>(promise: Promise<T>, ms: number, message: string): Promise<T> => {
  let timeoutId: number | null = null
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutId = BackgroundTimer.setTimeout(() => {
      reject(new Error(message))
    }, ms)
  })
  try {
    return await Promise.race([promise, timeoutPromise])
  } finally {
    if (timeoutId != null) BackgroundTimer.clearTimeout(timeoutId)
  }
}

const searchCandidates = async(base: BaseMusicInfo, keywords: string[]): Promise<LX.Music.MusicInfoOnline[]> => {
  const tasks = keywords.map(async keyword => {
    try {
      return await promiseWithTimeout(
        searchMusic({
          name: `${base.name} ${keyword}`.trim(),
          singer: base.singer,
          source: '',
          limit: 15,
        }),
        SEARCH_TIMEOUT,
        'search timeout',
      )
    } catch {
      return []
    }
  })
  const results = await Promise.all(tasks)
  const map = new Map<string, LX.Music.MusicInfoOnline>()
  for (const resultList of results) {
    for (const result of resultList) {
      for (const item of result?.list ?? []) {
        try {
          const info = toNewMusicInfo(item) as LX.Music.MusicInfoOnline
          if (!info?.id || map.has(info.id)) continue
          map.set(info.id, info)
        } catch {}
      }
    }
  }
  return [...map.values()]
}

const scoreCandidate = (candidate: LX.Music.MusicInfoOnline, base: BaseMusicInfo, requireAccompaniment: boolean): number => {
  if (requireAccompaniment && !isAccompanimentName(candidate.name)) return -Infinity
  if (!requireAccompaniment && isAccompanimentName(candidate.name)) return -Infinity
  const baseOrig = normalizeKey(cleanBaseName(base.name))
  const baseCand = normalizeKey(cleanBaseName(candidate.name))
  if (!baseOrig || !baseCand) return -Infinity
  let score: number
  if (baseCand === baseOrig) score = 60
  else if (baseCand.includes(baseOrig) || baseOrig.includes(baseCand)) score = 40
  else return -Infinity
  if (requireAccompaniment) {
    const keywordScore = getKeywordScore(candidate.name)
    if (!keywordScore) return -Infinity
    score += keywordScore
  }
  const fOrigSinger = normalizeKey(base.singer)
  const fCandSinger = normalizeKey(candidate.singer)
  if (fOrigSinger && fCandSinger) {
    if (fCandSinger === fOrigSinger || fCandSinger.includes(fOrigSinger) || fOrigSinger.includes(fCandSinger)) score += 25
    else score -= 10
  } else {
    score += 5
  }
  const origInterval = parseIntervalSeconds(base.interval)
  const candInterval = parseIntervalSeconds(candidate.interval)
  if (origInterval > 0 && candInterval > 0) {
    const diff = Math.abs(origInterval - candInterval)
    if (diff <= 5) score += 12
    else if (diff <= 15) score += 8
    else if (diff <= 30) score += 4
    else if (diff > 60) score -= 15
  }
  if (VERSION_MARKER_RXP.test(candidate.name)) score -= 15
  // 特殊乐器/改编版本大幅降权，优先普通伴奏版本
  if (SPECIAL_VERSION_RXP.test(candidate.name)) score -= 80
  if (candidate.source === base.source) score += 2
  return score - Math.min(candidate.name.length, 60) * 0.05
}

const pickBestCandidate = (candidates: LX.Music.MusicInfoOnline[], base: BaseMusicInfo, requireAccompaniment: boolean, currentId: string): LX.Music.MusicInfoOnline | null => {
  let best: LX.Music.MusicInfoOnline | null = null
  let bestScore = 0
  for (const candidate of candidates) {
    if (!candidate?.id || candidate.id === currentId) continue
    const score = scoreCandidate(candidate, base, requireAccompaniment)
    if (!Number.isFinite(score) || score <= 0) continue
    if (!best || score > bestScore) {
      best = candidate
      bestScore = score
    }
  }
  return best
}

const findAccompaniment = async(base: BaseMusicInfo, currentId: string): Promise<LX.Music.MusicInfoOnline | null> => {
  const cleanName = cleanBaseName(base.name) || base.name
  const searchBase = { ...base, name: cleanName }
  const keywords = CJK_RXP.test(cleanName) ? ['伴奏', '纯音乐'] : ['伴奏', 'instrumental', 'karaoke']
  const candidates = await searchCandidates(searchBase, keywords)
  return pickBestCandidate(candidates, base, true, currentId)
}

const findOriginal = async(base: BaseMusicInfo, currentId: string): Promise<LX.Music.MusicInfoOnline | null> => {
  const candidates = await searchCandidates(base, [''])
  return pickBestCandidate(candidates, base, false, currentId)
}

/**
 * 为指定歌曲搜索匹配的伴奏版本
 */
export const findAccompanimentFor = async(musicInfo: LX.Player.PlayMusic): Promise<LX.Music.MusicInfoOnline | null> => {
  const base = getBaseInfo(musicInfo)
  if (!base.name) return null
  return await findAccompaniment(base, musicInfo.id)
}

/**
 * 为指定伴奏歌曲搜索匹配的原曲版本
 */
export const findOriginalFor = async(musicInfo: LX.Player.PlayMusic): Promise<LX.Music.MusicInfoOnline | null> => {
  const base = getBaseInfo(musicInfo)
  const baseName = cleanBaseName(base.name)
  if (!baseName) return null
  return await findOriginal({ ...base, name: baseName }, musicInfo.id)
}
