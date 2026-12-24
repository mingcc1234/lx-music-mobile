import { useEffect, useState } from 'react'
import { toNewMusicInfo } from '@/utils'
import { similar } from '@/utils/common'
import musicSdk from '@/utils/musicSdk'
import { getLocalIpAddress } from '@/utils/nativeModules/car'
import { getWIFIIPV4Address } from '@/utils/nativeModules/utils'
import {
  onKtvRequest,
  respondKtvRequest,
  startKtvServer,
  stopKtvServer,
  type KtvRequestPayload,
} from '@/utils/nativeModules/tv'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import themeState from '@/store/theme/state'
import { updateSetting } from '@/core/common'
import { play, pause, playNext, playList, playPrev, togglePlay } from '@/core/player/player'
import { seekBy } from '@/core/player/progress'
import { addListMusics, createList, getListMusics, removeListMusics, removeUserList, setTempList, updateUserList } from '@/core/list'
import listState from '@/store/list/state'
import songlistState from '@/store/songlist/state'
import { getList as getSonglistList, getListDetail as getSonglistDetail, getSortList as getSonglistSortList, getTags as getSonglistTags } from '@/core/songlist'
import { importSongNamesToList, parseClipboardSongNames, searchSongByName, type PreferVersion } from '@/core/importSongNames'
import { getListMusicSync } from '@/utils/listManage'
import { setTheme } from '@/core/theme'
import { getAllThemes } from '@/theme/themes'
import { readFile } from '@/utils/fs'
import { setPlaybackRate as setLyricPlaybackRate } from '@/core/lyric'
import {
  addTempPlayList,
  applyKtvQueueOrder,
  clearTempPlayeList,
  removeTempPlayList,
  shuffleTempPlayList,
  topTempPlayList,
} from '@/core/player/tempPlayList'
import {
  isAccompanimentName,
  isInstrumentalSwitching,
  switchInstrumentalVersion,
} from '@/core/instrumentalSwitch'
import { switchCurrentMusicSource } from '@/core/carSourceSwitch'
import { getBoardsList, getListDetail } from '@/core/leaderboard'
import { setPlaybackRate as setPlayerPlaybackRate, setVolume, updateMetaData } from '@/plugins/player'
import { LIST_IDS } from '@/config/constant'

export const KTV_SERVER_PORT = 8767
const SEARCH_LIMIT_PER_SOURCE = 8
const SEARCH_MAX_RESULTS = 60
const SEARCH_TIMEOUT = 7000
const SEARCH_CACHE_MAX = 400
const BOARD_CACHE_TTL = 5 * 60 * 1000
const BOARD_MAX_BOARDS = 10
const BOARD_MAX_SONGS = 30
const KTV_EVENTS_HOLD_MS = 10000

const searchCache = new Map<string, LX.Music.MusicInfoOnline>()

const sourceNameMap: Record<string, string> = {}
for (const source of musicSdk.sources ?? []) {
  sourceNameMap[source.id] = source.name
}

const ktvBoardSources: LX.OnlineSource[] = []
for (const source of musicSdk.sources ?? []) {
  const leaderboard = (musicSdk as unknown as Record<string, {
    leaderboard?: { getBoards?: unknown, getList?: unknown }
  }>)[source.id]?.leaderboard
  if (typeof leaderboard?.getBoards == 'function' && typeof leaderboard?.getList == 'function') {
    ktvBoardSources.push(source.id as LX.OnlineSource)
  }
}

const sleep = async(ms: number) => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })
}

const sanitizeNickname = (value: unknown): string => {
  if (typeof value != 'string') return ''
  return value.replace(/[\r\n\t]/g, ' ').trim().slice(0, 16)
}

const cacheSearchResult = (musicInfo: LX.Music.MusicInfoOnline) => {
  if (searchCache.has(musicInfo.id)) searchCache.delete(musicInfo.id)
  searchCache.set(musicInfo.id, musicInfo)
  while (searchCache.size > SEARCH_CACHE_MAX) {
    const firstKey = searchCache.keys().next().value
    if (firstKey == null) break
    searchCache.delete(firstKey)
  }
}

const withTimeout = async<T>(promise: Promise<T>, ms: number): Promise<T | null> => {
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

export interface KtvSongItem {
  id: string
  name: string
  singer: string
  album: string
  sourceName: string
  interval: string
  instrumental: boolean
}

const toSongItem = (info: LX.Music.MusicInfoOnline): KtvSongItem => ({
  id: info.id,
  name: info.name,
  singer: info.singer ?? '',
  album: info.meta?.albumName ?? '',
  sourceName: sourceNameMap[info.source] ?? info.source,
  interval: info.interval ?? '',
  instrumental: isAccompanimentName(info.name),
})

const searchKtvMusic = async(query: string): Promise<KtvSongItem[]> => {
  const keyword = query.trim()
  if (!keyword) return []
  const sources = (musicSdk.sources ?? []).map(item => item.id as LX.OnlineSource)
  const lists = await Promise.all(sources.map(async(source) => {
    const searchApi = (musicSdk as unknown as Record<string, {
      musicSearch?: { search: (str: string, page: number, limit: number) => Promise<{ list?: any[] } | null> }
    }>)[source]?.musicSearch
    if (!searchApi?.search) return []
    try {
      const result = await withTimeout(searchApi.search(keyword, 1, SEARCH_LIMIT_PER_SOURCE), SEARCH_TIMEOUT)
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

  const merged: LX.Music.MusicInfoOnline[] = []
  const seen = new Set<string>()
  for (const list of lists) {
    for (const info of list) {
      if (seen.has(info.id)) continue
      seen.add(info.id)
      merged.push(info)
    }
  }
  merged.sort((a, b) => {
    const scoreA = similar(keyword, `${a.name} ${a.singer ?? ''}`)
    const scoreB = similar(keyword, `${b.name} ${b.singer ?? ''}`)
    return scoreB - scoreA
  })
  const result = merged.slice(0, SEARCH_MAX_RESULTS)
  for (const info of result) cacheSearchResult(info)
  return result.map(toSongItem)
}

const BOARD_NAME_RXP = /热歌|新歌|飙升|KTV|华语|流行|原创|粤语|抖音|经典|民谣|摇滚|情歌/

interface KtvBoardGroup {
  source: LX.OnlineSource
  sourceName: string
  boards: Array<{ id: string, name: string }>
}

let boardGroupsCache: { time: number, groups: KtvBoardGroup[] } | null = null

export const getKtvBoards = async(): Promise<KtvBoardGroup[]> => {
  if (boardGroupsCache && Date.now() - boardGroupsCache.time < BOARD_CACHE_TTL) return boardGroupsCache.groups
  const tasks = ktvBoardSources.map(async(source) => {
    try {
      const list = await withTimeout(Promise.resolve(getBoardsList(source)), 8000)
      if (!list?.length) return null
      const matched = list.filter(board => BOARD_NAME_RXP.test(board.name))
      const picked = (matched.length ? matched : list).slice(0, BOARD_MAX_BOARDS)
      return {
        source,
        sourceName: sourceNameMap[source] ?? source,
        boards: picked.map(board => ({ id: board.id, name: board.name })),
      }
    } catch {
      return null
    }
  })
  const results = await Promise.all(tasks)
  const groups = results.filter((item): item is KtvBoardGroup => item != null)
  if (groups.length) boardGroupsCache = { time: Date.now(), groups }
  return groups
}

const songlistPlayCache = new Map<string, LX.Music.MusicInfoOnline[]>()
const getSonglistCacheKey = (source: string, id: string) => `${source}:${id}`

const toListSongItem = (musicInfo: LX.Player.PlayMusic) => {
  if ('progress' in musicInfo) {
    const info = musicInfo.metadata.musicInfo
    return {
      id: info.id,
      name: info.name,
      singer: info.singer ?? '',
      album: info.meta?.albumName ?? '',
      sourceName: '下载',
      interval: info.interval ?? '',
      instrumental: isAccompanimentName(info.name),
    }
  }
  return {
    id: musicInfo.id,
    name: musicInfo.name,
    singer: musicInfo.singer ?? '',
    album: musicInfo.meta?.albumName ?? '',
    sourceName: musicInfo.source === 'local' ? '本地' : (sourceNameMap[musicInfo.source] ?? musicInfo.source),
    interval: musicInfo.interval ?? '',
    instrumental: isAccompanimentName(musicInfo.name),
  }
}

const findRemoteMusicInfo = async(id: string, listId?: string): Promise<LX.Music.MusicInfoOnline | null> => {
  const cached = searchCache.get(id)
  if (cached) return cached
  if (!listId) return null
  const list = await getListMusics(listId)
  const found = list.find(item => item.id === id)
  if (!found || 'progress' in found || found.source === 'local') return null
  return found
}

const REMOTE_BOOLEAN_SETTINGS = [
  'player.volumeFade',
  'player.bassBoost',
  'player.surroundSound',
  'player.vocalClarity',
  'player.autoSourceSwitch',
  'player.offlineMode',
  'player.isSavePlayTime',
  'player.startupAutoPlay',
  'player.startupPushPlayDetailScreen',
  'list.isShowSource',
  'list.isShowAlbumName',
  'list.isShowInterval',
  'common.allowProgressBarSeek',
  'common.autoHidePlayBar',
  'tv.ktvSoundEffect',
] as const

const REMOTE_SELECT_SETTINGS: Record<string, string[]> = {
  'player.togglePlayMethod': ['listLoop', 'random', 'list', 'singleLoop', 'none'],
  'player.playQuality': ['128k', '320k', 'flac', 'flac24bit'],
  'list.addMusicLocationType': ['top', 'bottom'],
  'tv.ktvLyricMode': ['single-line', 'full'],
}

const getRemoteSettingsValues = () => {
  const values: Record<string, unknown> = {}
  for (const key of REMOTE_BOOLEAN_SETTINGS) values[key] = !!settingState.setting[key]
  for (const key of Object.keys(REMOTE_SELECT_SETTINGS)) values[key] = settingState.setting[key as keyof LX.AppSetting]
  values['player.playbackRate'] = settingState.setting['player.playbackRate']
  values['theme.id'] = settingState.setting['theme.id']
  return values
}

const boardCache = new Map<string, { time: number, list: KtvSongItem[] }>()

export const getKtvBoardSongs = async(id: string): Promise<KtvSongItem[]> => {
  if (!id) return []
  const cached = boardCache.get(id)
  if (cached && Date.now() - cached.time < BOARD_CACHE_TTL) return cached.list
  try {
    const detail = await withTimeout(Promise.resolve(getListDetail(id, 1)), 9000)
    if (!detail?.list?.length) return []
    const list = detail.list.slice(0, BOARD_MAX_SONGS)
    for (const info of list) cacheSearchResult(info)
    const items = list.map(toSongItem)
    boardCache.set(id, { time: Date.now(), list: items })
    while (boardCache.size > 20) {
      const firstKey = boardCache.keys().next().value
      if (firstKey == null) break
      boardCache.delete(firstKey)
    }
    return items
  } catch {
    return []
  }
}

/**
 * 本机电视端直接点歌（用于待机页热门推荐）
 */
export const orderKtvSongById = (id: string, top = false): LX.Music.MusicInfoOnline | null => {
  const musicInfo = searchCache.get(id)
  if (!musicInfo) return null
  addTempPlayList([{
    listId: LIST_IDS.PLAY_LATER,
    musicInfo,
    isTop: top,
  }])
  return musicInfo
}

export interface KtvCheer {
  id: number
  emoji: string
  nickname: string
}

const cheerListeners = new Set<(cheer: KtvCheer) => void>()
let cheerId = 0

export const subscribeKtvCheers = (listener: (cheer: KtvCheer) => void) => {
  cheerListeners.add(listener)
  return () => {
    cheerListeners.delete(listener)
  }
}

const emitKtvCheer = (emoji: string, nickname: string): KtvCheer => {
  const cheer: KtvCheer = {
    id: ++cheerId,
    emoji: (emoji || '👏').slice(0, 8),
    nickname: sanitizeNickname(nickname) || '观众',
  }
  for (const listener of cheerListeners) listener(cheer)
  return cheer
}

interface KtvHistoryItem {
  name: string
  singer: string
  ownerName: string
}

const ktvHistory: KtvHistoryItem[] = []
let lastHistoryId = ''

const recordHistory = () => {
  if (!settingState.setting['tv.ktvMode'] && !playerState.playMusicInfo.isTempPlay) return
  const playMusicInfo = playerState.playMusicInfo
  const musicInfo = playMusicInfo.musicInfo
  if (!musicInfo?.id || musicInfo.id === lastHistoryId) return
  lastHistoryId = musicInfo.id
  const base = 'progress' in musicInfo
    ? { name: musicInfo.metadata.musicInfo.name, singer: musicInfo.metadata.musicInfo.singer ?? '' }
    : { name: musicInfo.name, singer: musicInfo.singer ?? '' }
  ktvHistory.unshift({
    ...base,
    ownerName: playMusicInfo.ktvOwnerName ?? '',
  })
  if (ktvHistory.length > 30) ktvHistory.length = 30
}

const getTempPlayItemName = (item: LX.Player.PlayMusicInfo) => {
  const info = item.musicInfo
  return 'progress' in info ? info.metadata.musicInfo.name : info.name
}

const getMusicName = (info: LX.Player.PlayMusic) => {
  return 'progress' in info ? info.metadata.musicInfo.name : info.name
}

const parseColorLuminance = (color: string): number => {
  let r = 0
  let g = 0
  let b = 0
  const rgb = color.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i)
  if (rgb) {
    r = Number(rgb[1])
    g = Number(rgb[2])
    b = Number(rgb[3])
  } else if (color.startsWith('#')) {
    const hex = color.slice(1)
    const full = hex.length == 3
      ? hex.split('').map(char => char + char).join('')
      : hex.slice(0, 6)
    r = parseInt(full.slice(0, 2), 16) || 0
    g = parseInt(full.slice(2, 4), 16) || 0
    b = parseInt(full.slice(4, 6), 16) || 0
  }
  const toLinear = (value: number) => {
    const channel = value / 255
    return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

const getOnPrimaryColor = (primary: string): string => {
  const luminance = parseColorLuminance(primary)
  const contrastWithDark = (luminance + 0.05) / 0.07
  const contrastWithLight = 1.05 / (luminance + 0.05)
  return contrastWithDark >= contrastWithLight ? 'rgb(16, 22, 18)' : 'rgb(255, 255, 255)'
}

const withColorAlpha = (color: string, alpha: number): string => {
  const rgb = color.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i)
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`
  if (color.startsWith('#')) {
    const hex = color.slice(1)
    const full = hex.length == 3
      ? hex.split('').map(char => char + char).join('')
      : hex.slice(0, 6)
    const r = parseInt(full.slice(0, 2), 16) || 0
    const g = parseInt(full.slice(2, 4), 16) || 0
    const b = parseInt(full.slice(4, 6), 16) || 0
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  return color
}

/**
 * 将大屏当前主题色转换为手机点歌页使用的配色
 */
const buildKtvTheme = () => {
  const theme = themeState.theme
  const isDark = !!theme.isDark
  const primary = theme['c-primary']
  const customBg = settingState.setting['theme.customBgImage'] || ''
  return {
    id: theme.id,
    isDark,
    primary,
    primaryDark: theme['c-primary-dark-100'],
    onPrimary: getOnPrimaryColor(primary),
    bg: theme['c-primary-light-1000'],
    bgOverlay: withColorAlpha(theme['c-content-background'], 0.76),
    bgKey: `${theme.id}|${isDark ? 1 : 0}|${primary}|${customBg}`,
    card: theme['c-primary-light-900'],
    card2: theme['c-primary-light-800'],
    card3: theme['c-primary-light-700'],
    text: theme['c-font'],
    sub: theme['c-font-label'],
    border: theme['c-primary-alpha-700'],
    line: theme['c-primary-alpha-800'],
    primarySoft: theme['c-primary-alpha-800'],
    primaryFaint: theme['c-primary-alpha-900'],
    danger: isDark ? '#ff8a80' : '#d64541',
    dangerSoft: isDark ? 'rgba(255, 138, 128, 0.16)' : 'rgba(214, 69, 65, 0.10)',
    info: isDark ? '#8cc4ff' : '#3f76ad',
    infoSoft: isDark ? 'rgba(140, 196, 255, 0.16)' : 'rgba(63, 118, 173, 0.10)',
    warn: isDark ? '#ffd27a' : '#a9761d',
    warnSoft: isDark ? 'rgba(255, 210, 122, 0.16)' : 'rgba(231, 170, 54, 0.14)',
    favorite: isDark ? '#ffd166' : '#cf9318',
    favoriteOff: isDark ? '#8a8f95' : '#b9c0c7',
    cardShadow: isDark ? 'rgba(0, 0, 0, 0.40)' : 'rgba(31, 61, 45, 0.10)',
  }
}

let themeBgCacheKey = ''
let themeBgCachePromise: Promise<string> | null = null
const resolveThemeBgImage = async(): Promise<string> => {
  const custom = settingState.setting['theme.customBgImage'] || ''
  if (!custom) return ''
  if (/^(https?:|data:)/i.test(custom)) return custom
  const path = custom.startsWith('file://') ? custom.slice(7) : custom
  if (themeBgCacheKey === path && themeBgCachePromise) return await themeBgCachePromise
  themeBgCacheKey = path
  themeBgCachePromise = readFile(path, 'base64').then((data) => {
    const ext = path.split('.').pop()?.toLowerCase() ?? ''
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg'
    return `data:${mime};base64,${data}`
  }).catch(() => '')
  return await themeBgCachePromise
}

const buildState = (clientId?: string) => {
  const musicInfo = playerState.musicInfo
  const progress = playerState.progress
  const statusText = playerState.statusText
  const loading = !!statusText && (
    statusText === global.i18n.t('player__loading') ||
    statusText === global.i18n.t('player__buffering') ||
    statusText === global.i18n.t('player__getting_url') ||
    statusText === global.i18n.t('player__refresh_url') ||
    statusText === global.i18n.t('toggle_source_try') ||
    statusText === global.i18n.t('car_switch_source_doing') ||
    statusText === global.i18n.t('instrumental_switch_switching') ||
    statusText === global.i18n.t('instrumental_switch_original_switching') ||
    statusText === global.i18n.t('player__preview_source_switching')
  )
  const current = musicInfo.id
    ? {
        name: musicInfo.name || '-',
        singer: musicInfo.singer || '',
        ownerName: playerState.playMusicInfo.ktvOwnerName ?? '',
        isPlay: playerState.isPlay,
        loading,
        progress: progress.progress || 0,
        nowStr: progress.nowPlayTimeStr,
        maxStr: progress.maxPlayTimeStr,
      }
    : null
  const queue = playerState.tempPlayList.map(item => {
    const info = item.musicInfo
    const base = 'progress' in info
      ? {
          name: info.metadata.musicInfo.name,
          singer: info.metadata.musicInfo.singer ?? '',
        }
      : {
          name: info.name,
          singer: info.singer ?? '',
        }
    return {
      ...base,
      mine: !!clientId && item.ktvOwnerId === clientId,
      ownerName: item.ktvOwnerName ?? '',
      instrumental: !!item.ktvInstrumental,
    }
  })
  const oneSong = !!settingState.setting['tv.ktvOneSong']
  const lyricMode = settingState.setting['tv.ktvLyricMode']
  const soundEffect = !!settingState.setting['tv.ktvSoundEffect']
  const instrumental = isAccompanimentName(musicInfo.name)
  const volume = Math.max(0, Math.min(100, Math.round((settingState.setting['player.volume'] ?? 1) * 100)))
  const ktvTheme = buildKtvTheme()
  const version = JSON.stringify({
    current: current
      ? [current.name, current.singer, current.ownerName, current.isPlay, current.loading, instrumental]
      : null,
    queue: queue.map(item => [item.name, item.singer, item.ownerName, item.instrumental]),
    oneSong,
    lyricMode,
    soundEffect,
    history: ktvHistory.length,
    volume,
    theme: [ktvTheme.id, ktvTheme.isDark, ktvTheme.primary, ktvTheme.bgKey],
  })
  return {
    ok: true,
    current,
    queue,
    oneSong,
    lyricMode,
    soundEffect,
    instrumental,
    history: ktvHistory.slice(0, 12),
    volume,
    theme: ktvTheme,
    version,
  }
}

const parseBody = (body?: string): Record<string, any> => {
  if (!body) return {}
  try {
    const data = JSON.parse(body)
    return data && typeof data == 'object' ? data : {}
  } catch {
    return {}
  }
}

const changeVolume = (delta: number) => {
  const volume = Math.min(Math.max(Math.round((settingState.setting['player.volume'] + delta) * 100) / 100, 0), 1)
  updateSetting({ 'player.volume': volume })
  void setVolume(volume)
}

const handleCommand = (command: string) => {
  switch (command) {
    case 'play':
      play()
      break
    case 'pause':
      void pause()
      break
    case 'toggle':
      togglePlay()
      break
    case 'next':
      void playNext()
      break
    case 'prev':
      void playPrev()
      break
    case 'restart':
      if (playerState.musicInfo.id) {
        global.app_event.setProgress(0)
        if (!playerState.isPlay) play()
      }
      break
    case 'forward':
      seekBy(10)
      break
    case 'rewind':
      seekBy(-10)
      break
    case 'volumeUp':
      changeVolume(0.1)
      break
    case 'volumeDown':
      changeVolume(-0.1)
      break
    default:
      return false
  }
  return true
}

interface RemoteImportJob {
  id: string
  targetListId: string
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
  total: number
  done: number
  createdAt: number
  cancelled: boolean
  result?: {
    added: number
    existed: number
    notFound: number
    notFoundList: string[]
  }
  message?: string
}

const importJobs = new Map<string, RemoteImportJob>()
let importJobSeq = 0
let importJobQueue: Promise<void> = Promise.resolve()
const IMPORT_JOB_TTL = 10 * 60 * 1000

const getPreferVersion = (value: unknown): PreferVersion => {
  return value === 'instrumental' || value === 'any' ? value : 'original'
}

const pruneImportJobs = () => {
  const now = Date.now()
  for (const [jobId, job] of importJobs) {
    if (now - job.createdAt < IMPORT_JOB_TTL) continue
    if (job.status === 'queued' || job.status === 'running') continue
    importJobs.delete(jobId)
  }
}

const startRemoteImportJob = (targetListId: string, parsed: ReturnType<typeof parseClipboardSongNames>, preferVersion: PreferVersion): string => {
  pruneImportJobs()
  const jobId = `import_${Date.now()}_${++importJobSeq}`
  const job: RemoteImportJob = {
    id: jobId,
    targetListId,
    status: 'queued',
    total: parsed.length,
    done: 0,
    createdAt: Date.now(),
    cancelled: false,
  }
  importJobs.set(jobId, job)
  importJobQueue = importJobQueue.then(async() => {
    if (job.cancelled) {
      job.status = 'cancelled'
      job.message = '已取消导入'
      return
    }
    job.status = 'running'
    try {
      const result = await importSongNamesToList(targetListId, parsed, {
        preferVersion,
        onProgress: (done) => { job.done = done },
        isCancelled: () => job.cancelled,
      })
      if (result.cancelled || job.cancelled) {
        job.status = 'cancelled'
        job.message = '已取消导入'
        return
      }
      job.done = result.total
      job.result = {
        added: result.added,
        existed: result.existed,
        notFound: result.notFound,
        notFoundList: result.notFoundList,
      }
      job.status = 'done'
      job.message = `导入完成：成功 ${result.added} 首，已存在 ${result.existed} 首，未找到 ${result.notFound} 首`
    } catch (err) {
      console.log('remote import job error:', err)
      job.status = 'failed'
      job.message = '导入失败'
    }
  }).catch((err) => {
    console.log('remote import queue error:', err)
    job.status = 'failed'
    job.message = '导入失败'
  })
  return jobId
}

const handleKtvRequest = async(payload: KtvRequestPayload): Promise<string> => {
  const { action, params } = payload
  try {
    switch (action) {
      case 'state':
        return JSON.stringify(buildState(params.clientId ?? ''))
      case 'events': {
        const clientId = params.clientId ?? ''
        const version = params.version ?? ''
        let state = buildState(clientId)
        if (version && state.version === version) {
          const deadline = Date.now() + KTV_EVENTS_HOLD_MS
          while (Date.now() < deadline) {
            await sleep(350)
            state = buildState(clientId)
            if (state.version !== version) break
          }
        }
        return JSON.stringify(state)
      }
      case 'search': {
        const list = await searchKtvMusic(params.q ?? '')
        return JSON.stringify({ ok: true, list })
      }
      case 'boards': {
        const boards = await getKtvBoards()
        return JSON.stringify({ ok: true, sources: boards })
      }
      case 'board': {
        const list = await getKtvBoardSongs(params.id ?? '')
        return JSON.stringify({ ok: true, list })
      }
      case 'order': {
        const data = parseBody(params.body)
        const id = typeof data.id == 'string' ? data.id : ''
        const listId = typeof data.listId == 'string' ? data.listId : ''
        const itemId = typeof data.itemId == 'string' ? data.itemId : ''
        let musicInfo: LX.Player.PlayMusic | null = null
        if (listId) {
          const list = await getListMusics(listId)
          const matched = list.find(item => item.id === id || (itemId && item.id === itemId))
          const fallback = matched ?? list.find(item => 'progress' in item && (item as unknown as LX.Download.ListItem).metadata.musicInfo.id === id)
          musicInfo = fallback ?? null
        } else if (id) {
          musicInfo = searchCache.get(id) ?? null
        }
        if (!musicInfo && typeof data.name == 'string' && data.name) {
          musicInfo = await searchSongByName(data.name, typeof data.singer == 'string' ? data.singer : undefined)
        }
        if (!musicInfo) return JSON.stringify({ ok: false, message: '歌曲信息已过期，请重新搜索' })
        const clientId = typeof data.clientId == 'string' ? data.clientId.trim().slice(0, 64) : ''
        const nickname = sanitizeNickname(data.nickname)
        const isOnline = !('progress' in musicInfo) && musicInfo.source != 'local'
        const name = getMusicName(musicInfo)
        const instrumental = isOnline && !!data.instrumental && !isAccompanimentName(name)
        const isTop = !!data.top
        addTempPlayList([{
          listId: LIST_IDS.PLAY_LATER,
          musicInfo,
          isTop,
          ...(clientId ? { ktvOwnerId: clientId } : {}),
          ...(nickname ? { ktvOwnerName: nickname } : {}),
          ...(instrumental ? { ktvInstrumental: true } : {}),
        }])
        return JSON.stringify({ ok: true, message: `${isTop ? '已置顶' : '已点歌'}：${name}${instrumental ? '（伴奏）' : ''}` })
      }
      case 'top': {
        const data = parseBody(params.body)
        const index = Number(data.index)
        if (!Number.isInteger(index) || index <= 0 || index >= playerState.tempPlayList.length) {
          return JSON.stringify({ ok: false, message: '歌曲不存在或已在队首' })
        }
        const name = getTempPlayItemName(playerState.tempPlayList[index])
        topTempPlayList(index)
        return JSON.stringify({ ok: true, message: `已置顶：${name}` })
      }
      case 'remove': {
        const data = parseBody(params.body)
        const index = Number(data.index)
        if (!Number.isInteger(index) || index < 0 || index >= playerState.tempPlayList.length) {
          return JSON.stringify({ ok: false, message: '歌曲不存在' })
        }
        removeTempPlayList(index)
        return JSON.stringify({ ok: true })
      }
      case 'clear':
        clearTempPlayeList()
        return JSON.stringify({ ok: true })
      case 'shuffle': {
        if (playerState.tempPlayList.length < 2) return JSON.stringify({ ok: false, message: '待播歌曲不足2首' })
        shuffleTempPlayList()
        return JSON.stringify({ ok: true, message: '已随机打乱待播队列' })
      }
      case 'onesong': {
        const data = parseBody(params.body)
        const enabled = typeof data.enabled == 'boolean' ? data.enabled : !settingState.setting['tv.ktvOneSong']
        updateSetting({ 'tv.ktvOneSong': enabled })
        applyKtvQueueOrder(true)
        return JSON.stringify({ ok: true, message: enabled ? '已开启轮流演唱（一人一首）' : '已关闭轮流演唱', enabled })
      }
      case 'instrumental': {
        if (isInstrumentalSwitching()) return JSON.stringify({ ok: false, message: '正在切换中，请稍后' })
        const switched = await switchInstrumentalVersion()
        if (!switched) return JSON.stringify({ ok: false, message: '切换失败，未找到匹配版本' })
        const instrumental = isAccompanimentName(playerState.musicInfo.name)
        return JSON.stringify({ ok: true, message: instrumental ? '已切换至伴奏' : '已切换原声', instrumental })
      }
      case 'cheer': {
        const data = parseBody(params.body)
        const cheer = emitKtvCheer(
          typeof data.emoji == 'string' ? data.emoji : '👏',
          typeof data.nickname == 'string' ? data.nickname : '',
        )
        return JSON.stringify({ ok: true, message: `已发送${cheer.emoji}`, cheer })
      }
      case 'volume': {
        const data = parseBody(params.body)
        const rawValue = Number(data.value)
        if (!Number.isFinite(rawValue)) return JSON.stringify({ ok: false, message: '音量参数无效' })
        const value = Math.max(0, Math.min(100, Math.round(rawValue)))
        const volume = value / 100
        updateSetting({ 'player.volume': volume })
        void setVolume(volume)
        return JSON.stringify({ ok: true, volume: value })
      }
      case 'command': {
        const data = parseBody(params.body)
        const command = typeof data.command == 'string' && data.command
          ? data.command
          : (params.command ?? '')
        if (command === 'switchSource') {
          const switched = await switchCurrentMusicSource()
          if (!switched) return JSON.stringify({ ok: false, message: '换源失败，请检查网络或音源' })
          return JSON.stringify({ ok: true, message: '已换源' })
        }
        if (!handleCommand(command)) return JSON.stringify({ ok: false, error: 'unknown_command' })
        return JSON.stringify({ ok: true })
      }
      case 'remotePlaySong': {
        const data = parseBody(params.body)
        const id = typeof data.id == 'string' ? data.id : ''
        const musicInfo = id ? searchCache.get(id) : null
        if (!musicInfo) return JSON.stringify({ ok: false, message: '歌曲信息已过期，请重新搜索' })
        await addListMusics(LIST_IDS.DEFAULT, [musicInfo], settingState.setting['list.addMusicLocationType'])
        const index = getListMusicSync(LIST_IDS.DEFAULT).findIndex(item => item.id == musicInfo.id)
        if (index < 0) return JSON.stringify({ ok: false, message: '播放失败' })
        void playList(LIST_IDS.DEFAULT, index)
        return JSON.stringify({ ok: true, message: `正在播放：${musicInfo.name}` })
      }
      case 'remotePlayListSong': {
        const data = parseBody(params.body)
        const listId = typeof data.listId == 'string' ? data.listId : ''
        const id = typeof data.id == 'string' ? data.id : ''
        const list = listId ? await getListMusics(listId) : []
        const index = list.findIndex(item => item.id === id)
        if (index < 0) return JSON.stringify({ ok: false, message: '歌曲不存在' })
        void playList(listId, index)
        return JSON.stringify({ ok: true, message: `正在播放：${toListSongItem(list[index]).name}` })
      }
      case 'remoteSonglistPlay': {
        const data = parseBody(params.body)
        const source = typeof data.source == 'string' ? data.source : ''
        const id = typeof data.id == 'string' ? data.id : ''
        const songId = typeof data.songId == 'string' ? data.songId : ''
        if (!source || !id) return JSON.stringify({ ok: false, message: '歌单信息无效' })
        const key = getSonglistCacheKey(source, id)
        let list = songlistPlayCache.get(key)
        if (!list?.length) {
          const detail = await withTimeout(Promise.resolve(getSonglistDetail(id, source as LX.OnlineSource, 1)), 10000)
          if (!detail?.list?.length) return JSON.stringify({ ok: false, message: '歌单加载失败' })
          list = [...detail.list]
          for (const info of list) cacheSearchResult(info)
          songlistPlayCache.set(key, list)
        }
        let index = -1
        if (songId) {
          index = list.findIndex(item => item.id === songId)
          let page = 2
          while (index < 0) {
            const detail = await withTimeout(Promise.resolve(getSonglistDetail(id, source as LX.OnlineSource, page)), 10000)
            if (!detail?.list?.length) break
            for (const info of detail.list) {
              cacheSearchResult(info)
              if (!list.some(item => item.id === info.id)) list.push(info)
            }
            songlistPlayCache.set(key, list)
            index = list.findIndex(item => item.id === songId)
            if (index >= 0) break
            const maxPage = Math.min(detail.maxPage ?? page, 20)
            if (page >= maxPage) break
            page++
          }
        } else {
          index = Math.max(0, Math.min(Number(data.index) || 0, list.length - 1))
        }
        if (index < 0) return JSON.stringify({ ok: false, message: '歌曲不存在或已下架' })
        await setTempList(`songlist__${source}__${id}`, [...list])
        void playList(LIST_IDS.TEMP, index)
        return JSON.stringify({ ok: true, message: `正在播放：${toSongItem(list[index]).name}` })
      }
      case 'remoteFavorites': {
        const loveList = await getListMusics(LIST_IDS.LOVE)
        return JSON.stringify({ ok: true, ids: loveList.map(item => item.id) })
      }
      case 'remoteFavorite': {
        const data = parseBody(params.body)
        const id = typeof data.id == 'string' ? data.id : ''
        const listId = typeof data.listId == 'string' ? data.listId : ''
        const musicInfo = id ? await findRemoteMusicInfo(id, listId) : null
        if (!musicInfo) return JSON.stringify({ ok: false, message: '该歌曲暂不支持收藏' })
        const loveList = await getListMusics(LIST_IDS.LOVE)
        const isLoved = loveList.some(item => item.id === id)
        const favorite = typeof data.value == 'boolean' ? data.value : !isLoved
        if (favorite && !isLoved) await addListMusics(LIST_IDS.LOVE, [musicInfo], 'top')
        else if (!favorite && isLoved) await removeListMusics(LIST_IDS.LOVE, [id])
        return JSON.stringify({ ok: true, favorite, message: favorite ? '已收藏' : '已取消收藏' })
      }
      case 'remoteFavFolders': {
        const songId = typeof params.id == 'string' ? params.id : ''
        const folderInfos = [
          { id: LIST_IDS.LOVE, name: '我的收藏' },
          ...listState.userList.map(list => ({ id: list.id, name: list.name })),
        ]
        const folders: Array<{ id: string, name: string, count: number, has: boolean }> = []
        const ids = new Set<string>()
        for (const info of folderInfos) {
          let list: LX.Music.MusicInfo[] = []
          try {
            list = await getListMusics(info.id)
          } catch {}
          let has = false
          for (const item of list) {
            const musicId = 'progress' in item ? (item as unknown as LX.Download.ListItem).metadata.musicInfo.id : item.id
            ids.add(musicId)
            ids.add(item.id)
            if (songId && (item.id === songId || musicId === songId)) has = true
          }
          folders.push({ id: info.id, name: info.name, count: list.length, has })
        }
        return JSON.stringify({ ok: true, folders, ids: [...ids] })
      }
      case 'remoteListAdd': {
        const data = parseBody(params.body)
        const id = typeof data.id == 'string' ? data.id : ''
        const sourceListId = typeof data.listId == 'string' ? data.listId : ''
        const itemId = typeof data.itemId == 'string' ? data.itemId : ''
        const targetListId = typeof data.targetListId == 'string' ? data.targetListId : ''
        const targetInfo = targetListId === LIST_IDS.LOVE
          ? { id: LIST_IDS.LOVE, name: '我的收藏' }
          : listState.userList.find(list => list.id === targetListId)
        if (!targetInfo) return JSON.stringify({ ok: false, message: '收藏夹不存在' })
        if (!id && !itemId) return JSON.stringify({ ok: false, message: '歌曲信息无效' })
        let musicInfo: LX.Music.MusicInfo | null = null
        if (sourceListId && sourceListId !== targetListId) {
          try {
            const list = await getListMusics(sourceListId)
            const found = list.find(item => (itemId && item.id === itemId) || item.id === id) ??
              list.find(item => 'progress' in item && (item as unknown as LX.Download.ListItem).metadata.musicInfo.id === id)
            if (found) {
              musicInfo = 'progress' in found
                ? (found as unknown as LX.Download.ListItem).metadata.musicInfo
                : found
            }
          } catch {}
        }
        if (!musicInfo) musicInfo = id ? searchCache.get(id) ?? null : null
        if (!musicInfo && typeof data.name == 'string' && data.name) {
          musicInfo = await searchSongByName(data.name, typeof data.singer == 'string' ? data.singer : undefined)
        }
        if (!musicInfo) return JSON.stringify({ ok: false, message: '该歌曲暂不支持收藏' })
        const targetMusic = musicInfo
        const targetList = await getListMusics(targetListId)
        const exists = targetList.some(item => {
          const musicId = 'progress' in item ? (item as unknown as LX.Download.ListItem).metadata.musicInfo.id : item.id
          return musicId === targetMusic.id || item.id === targetMusic.id
        })
        if (exists) return JSON.stringify({ ok: true, existed: true, message: `已在「${targetInfo.name}」中` })
        await addListMusics(targetListId, [targetMusic], settingState.setting['list.addMusicLocationType'])
        return JSON.stringify({ ok: true, message: `已收藏到「${targetInfo.name}」` })
      }
      case 'remoteListCreate': {
        const data = parseBody(params.body)
        const rawName = typeof data.name == 'string' ? data.name.replace(/[\r\n\t]/g, ' ').trim().slice(0, 20) : ''
        if (!rawName) return JSON.stringify({ ok: false, message: '请输入收藏夹名称' })
        if (listState.userList.some(list => list.name === rawName) || rawName === '我的收藏') {
          return JSON.stringify({ ok: false, message: '已存在同名收藏夹' })
        }
        const newId = `userlist_${Date.now()}`
        await createList({ id: newId, name: rawName })
        return JSON.stringify({ ok: true, id: newId, name: rawName, message: `已创建收藏夹「${rawName}」` })
      }
      case 'remoteListRename': {
        const data = parseBody(params.body)
        const listId = typeof data.listId == 'string' ? data.listId : ''
        const rawName = typeof data.name == 'string' ? data.name.replace(/[\r\n\t]/g, ' ').trim().slice(0, 20) : ''
        if (!rawName) return JSON.stringify({ ok: false, message: '请输入收藏夹名称' })
        const target = listState.userList.find(list => list.id === listId)
        if (!target) return JSON.stringify({ ok: false, message: '只能重命名自建收藏夹' })
        if (rawName !== target.name && (rawName === '我的收藏' || listState.userList.some(list => list.id !== listId && list.name === rawName))) {
          return JSON.stringify({ ok: false, message: '已存在同名收藏夹' })
        }
        await updateUserList([{ ...target, name: rawName }])
        return JSON.stringify({ ok: true, name: rawName, message: '已重命名' })
      }
      case 'remoteListDelete': {
        const data = parseBody(params.body)
        const listId = typeof data.listId == 'string' ? data.listId : ''
        const target = listState.userList.find(list => list.id === listId)
        if (!target) return JSON.stringify({ ok: false, message: '只能删除自建收藏夹' })
        await removeUserList([listId])
        return JSON.stringify({ ok: true, message: '已删除收藏夹' })
      }
      case 'remoteListImportNames': {
        const data = parseBody(params.body)
        const targetListId = typeof data.targetListId == 'string' ? data.targetListId : ''
        const text = typeof data.text == 'string' ? data.text : ''
        const targetInfo = targetListId === LIST_IDS.LOVE
          ? { id: LIST_IDS.LOVE, name: '我的收藏' }
          : listState.userList.find(list => list.id === targetListId)
        if (!targetInfo) return JSON.stringify({ ok: false, message: '收藏夹不存在' })
        const parsed = parseClipboardSongNames(text)
        if (!parsed.length) return JSON.stringify({ ok: false, message: '请粘贴需要导入的歌名' })
        const result = await importSongNamesToList(targetListId, parsed, { preferVersion: getPreferVersion(data.prefer) })
        return JSON.stringify({
          ok: true,
          ...result,
          message: `导入完成：成功 ${result.added} 首，已存在 ${result.existed} 首，未找到 ${result.notFound} 首`,
        })
      }
      case 'remoteImportNamesStart': {
        const data = parseBody(params.body)
        const targetListId = typeof data.targetListId == 'string' ? data.targetListId : ''
        const text = typeof data.text == 'string' ? data.text : ''
        const targetInfo = targetListId === LIST_IDS.LOVE
          ? { id: LIST_IDS.LOVE, name: '我的收藏' }
          : listState.userList.find(list => list.id === targetListId)
        if (!targetInfo) return JSON.stringify({ ok: false, message: '收藏夹不存在' })
        const parsed = parseClipboardSongNames(text)
        if (!parsed.length) return JSON.stringify({ ok: false, message: '请粘贴需要导入的歌名' })
        const jobId = startRemoteImportJob(targetListId, parsed, getPreferVersion(data.prefer))
        return JSON.stringify({ ok: true, jobId, total: parsed.length })
      }
      case 'remoteImportNamesStatus': {
        const jobId = typeof params.jobId == 'string' ? params.jobId : ''
        const job = importJobs.get(jobId)
        if (!job) return JSON.stringify({ ok: false, message: '导入任务不存在或已过期' })
        const status = job.cancelled && (job.status === 'queued' || job.status === 'running') ? 'cancelled' : job.status
        return JSON.stringify({
          ok: true,
          jobId,
          status,
          total: job.total,
          done: job.done,
          added: job.result?.added ?? 0,
          existed: job.result?.existed ?? 0,
          notFound: job.result?.notFound ?? 0,
          notFoundList: job.result?.notFoundList ?? [],
          message: job.message ?? '',
        })
      }
      case 'remoteImportNamesCancel': {
        const data = parseBody(params.body)
        const jobId = typeof data.jobId == 'string' ? data.jobId : ''
        const job = importJobs.get(jobId)
        if (!job) return JSON.stringify({ ok: false, message: '导入任务不存在或已过期' })
        job.cancelled = true
        if (job.status === 'queued') job.status = 'cancelled'
        return JSON.stringify({ ok: true })
      }
      case 'remoteLists': {
        const lists: Array<{ id: string, name: string, count: number }> = []
        for (const info of listState.allList) {
          let count = 0
          try {
            count = (await getListMusics(info.id)).length
          } catch {}
          lists.push({ id: info.id, name: info.name, count })
        }
        return JSON.stringify({ ok: true, lists })
      }
      case 'remoteListSongs': {
        const body = parseBody(params.body)
        const listId = String(params.listId ?? body.listId ?? '')
        if (!listId) return JSON.stringify({ ok: false, message: '列表信息无效' })
        const list = await getListMusics(listId)
        return JSON.stringify({
          ok: true,
          listId,
          list: list.map((item, index) => ({
            ...toListSongItem(item),
            itemId: item.id,
            index,
          })),
        })
      }
      case 'remoteListRemove': {
        const data = parseBody(params.body)
        const listId = typeof data.listId == 'string' ? data.listId : ''
        const id = typeof data.id == 'string' ? data.id : ''
        const itemId = typeof data.itemId == 'string' ? data.itemId : ''
        const targetId = itemId || id
        if (!listId || !targetId) return JSON.stringify({ ok: false, message: '参数无效' })
        await removeListMusics(listId, [targetId])
        return JSON.stringify({ ok: true, message: '已移除' })
      }
      case 'remoteSonglistSources': {
        return JSON.stringify({
          ok: true,
          sources: songlistState.sources.map(id => ({
            id,
            name: sourceNameMap[id] ?? id,
          })),
        })
      }
      case 'remoteSonglistMeta': {
        const source = String(params.source ?? '') as LX.OnlineSource
        if (!songlistState.sources.includes(source)) return JSON.stringify({ ok: false, message: '音源不支持歌单' })
        const sorts = (getSonglistSortList(source) ?? []).map(sort => ({ id: sort.id, name: sort.name || sort.tid }))
        let tags: unknown = null
        try {
          tags = await withTimeout(Promise.resolve(getSonglistTags(source)), 8000)
        } catch {}
        return JSON.stringify({
          ok: true,
          source,
          sourceName: sourceNameMap[source] ?? source,
          sorts,
          tags,
        })
      }
      case 'remoteSonglistList': {
        const source = String(params.source ?? '') as LX.OnlineSource
        const sortId = String(params.sortId ?? '')
        const tagId = String(params.tagId ?? '')
        const page = Math.max(1, Number(params.page) || 1)
        if (!songlistState.sources.includes(source)) return JSON.stringify({ ok: false, message: '音源不支持歌单' })
        const info = await withTimeout(Promise.resolve(getSonglistList(source, tagId, sortId, page)), 10000)
        if (!info) return JSON.stringify({ ok: true, failed: true, list: [], total: 0, page, maxPage: 1 })
        return JSON.stringify({
          ok: true,
          total: info.total ?? info.list?.length ?? 0,
          page,
          maxPage: info.maxPage ?? 1,
          list: (info.list ?? []).map(item => ({
            id: item.id,
            name: item.name,
            author: item.author ?? '',
            img: item.img ?? '',
            playCount: item.play_count ?? item.total ?? '',
            source: item.source ?? source,
          })),
        })
      }
      case 'remoteSonglistDetail': {
        const source = String(params.source ?? '') as LX.OnlineSource
        const id = String(params.id ?? '')
        const page = Math.max(1, Number(params.page) || 1)
        if (!id || !songlistState.sources.includes(source)) return JSON.stringify({ ok: false, message: '歌单信息无效' })
        const detail = await withTimeout(Promise.resolve(getSonglistDetail(id, source, page)), 10000)
        if (!detail) return JSON.stringify({ ok: false, message: '歌单加载失败' })
        const key = getSonglistCacheKey(source, id)
        let cached = page <= 1 ? [] : (songlistPlayCache.get(key) ?? [])
        for (const info of detail.list) {
          cacheSearchResult(info)
          if (!cached.some(item => item.id === info.id)) cached.push(info)
        }
        songlistPlayCache.set(key, cached)
        while (songlistPlayCache.size > 20) {
          const firstKey = songlistPlayCache.keys().next().value
          if (firstKey == null) break
          songlistPlayCache.delete(firstKey)
        }
        return JSON.stringify({
          ok: true,
          source,
          id,
          page,
          total: detail.total ?? cached.length,
          maxPage: detail.maxPage ?? 1,
          info: detail.info ?? {},
          list: detail.list.map(toSongItem),
        })
      }
      case 'themeBg': {
        return JSON.stringify({ ok: true, url: await resolveThemeBgImage() })
      }
      case 'remoteSettings': {
        const themeInfo = await getAllThemes()
        const themeList = [
          ...themeInfo.themes.map(item => ({ id: item.id, name: item.name })),
          ...themeInfo.userThemes.map(item => ({ id: item.id, name: item.name })),
        ]
        return JSON.stringify({
          ok: true,
          values: getRemoteSettingsValues(),
          themes: themeList,
        })
      }
      case 'remoteSettingSet': {
        const data = parseBody(params.body)
        const key = typeof data.key == 'string' ? data.key : ''
        const value = data.value
        if (key === 'player.playbackRate') {
          const rate = Number(value)
          if (!Number.isFinite(rate)) return JSON.stringify({ ok: false, message: '参数无效' })
          const clamped = Math.min(2, Math.max(0.6, Math.round(rate * 100) / 100))
          updateSetting({ 'player.playbackRate': clamped })
          void setPlayerPlaybackRate(clamped)
          void setLyricPlaybackRate(clamped)
          void updateMetaData(playerState.musicInfo, playerState.isPlay, true)
          return JSON.stringify({ ok: true, value: clamped })
        }
        if (key === 'theme.id') {
          if (typeof value != 'string') return JSON.stringify({ ok: false, message: '主题不存在' })
          const themeInfo = await getAllThemes()
          const exists = themeInfo.themes.some(theme => theme.id === value) || themeInfo.userThemes.some(theme => theme.id === value)
          if (!exists) return JSON.stringify({ ok: false, message: '主题不存在' })
          setTheme(value)
          return JSON.stringify({ ok: true, value })
        }
        if ((REMOTE_BOOLEAN_SETTINGS as readonly string[]).includes(key)) {
          const patch: Record<string, unknown> = {}
          patch[key] = !!value
          updateSetting(patch as Partial<LX.AppSetting>)
          return JSON.stringify({ ok: true, value: !!value })
        }
        const options = REMOTE_SELECT_SETTINGS[key]
        if (options) {
          const str = String(value)
          if (!options.includes(str)) return JSON.stringify({ ok: false, message: '参数无效' })
          const patch: Record<string, unknown> = {}
          patch[key] = str
          updateSetting(patch as Partial<LX.AppSetting>)
          return JSON.stringify({ ok: true, value: str })
        }
        return JSON.stringify({ ok: false, message: '不支持的设置项' })
      }
      default:
        return JSON.stringify({ ok: false, error: 'unknown_action' })
    }
  } catch (err) {
    console.log('handleKtvRequest error:', err)
    return JSON.stringify({ ok: false, error: 'internal_error' })
  }
}

let ktvInited = false

export const initKtv = () => {
  if (ktvInited) return
  ktvInited = true
  onKtvRequest((payload) => {
    void handleKtvRequest(payload).then((json) => {
      respondKtvRequest(payload.requestId, json)
    }).catch((err) => {
      console.log(err)
      respondKtvRequest(payload.requestId, JSON.stringify({ ok: false, error: 'internal_error' }))
    })
  })

  global.state_event.on('playMusicInfoChanged', () => {
    recordHistory()
  })
  global.state_event.on('configUpdated', (keys) => {
    if (keys.includes('tv.ktvOneSong') && settingState.setting['tv.ktvOneSong']) {
      applyKtvQueueOrder(true)
    }
  })
}

let serverRunning = false
let serverUrl: string | null = null
let syncQueue: Promise<void> = Promise.resolve()
const urlListeners = new Set<() => void>()

const setServerUrl = (url: string | null) => {
  if (url === serverUrl) return
  serverUrl = url
  for (const listener of urlListeners) listener()
}

const resolveLocalUrl = async(): Promise<string | null> => {
  let ip = await getLocalIpAddress()
  if (!ip) {
    ip = await getWIFIIPV4Address().catch(() => null)
    if (ip == '0.0.0.0') ip = null
  }
  return ip ? `http://${ip}:${KTV_SERVER_PORT}` : null
}

const syncKtvServerInner = async(shouldRun: boolean) => {
  if (shouldRun) {
    if (!serverRunning) {
      const started = await startKtvServer(KTV_SERVER_PORT)
      // eslint-disable-next-line require-atomic-updates
      serverRunning = started
    }
    if (serverRunning) {
      setServerUrl(await resolveLocalUrl())
    } else {
      setServerUrl(null)
    }
    return
  }
  if (serverRunning) {
    await stopKtvServer()
    // eslint-disable-next-line require-atomic-updates
    serverRunning = false
  }
  setServerUrl(null)
}

export const syncKtvServer = async(shouldRun: boolean): Promise<void> => {
  syncQueue = syncQueue.then(async() => {
    await syncKtvServerInner(shouldRun)
  }).catch((err) => {
    console.log('syncKtvServer error:', err)
  })
  await syncQueue
}

export const refreshKtvServerUrl = async() => {
  if (!serverRunning) return
  const url = await resolveLocalUrl()
  setServerUrl(url)
}

export const getKtvServerUrl = () => serverUrl

export const useKtvServerUrl = () => {
  const [url, setUrl] = useState(serverUrl)
  useEffect(() => {
    const listener = () => { setUrl(serverUrl) }
    urlListeners.add(listener)
    listener()
    return () => {
      urlListeners.delete(listener)
    }
  }, [])
  return url
}
