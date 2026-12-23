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
import { updateSetting } from '@/core/common'
import { play, pause, playNext, playPrev, togglePlay } from '@/core/player/player'
import { seekBy } from '@/core/player/progress'
import { addTempPlayList, clearTempPlayeList, removeTempPlayList, shuffleTempPlayList } from '@/core/player/tempPlayList'
import { isAccompanimentName, isInstrumentalSwitching, switchInstrumentalVersion } from '@/core/instrumentalSwitch'
import { setVolume } from '@/plugins/player'
import { LIST_IDS } from '@/config/constant'

export const KTV_SERVER_PORT = 8767
const SEARCH_LIMIT_PER_SOURCE = 8
const SEARCH_MAX_RESULTS = 60
const SEARCH_TIMEOUT = 7000
const SEARCH_CACHE_MAX = 400

const searchCache = new Map<string, LX.Music.MusicInfoOnline>()

const sourceNameMap: Record<string, string> = {}
for (const source of musicSdk.sources ?? []) {
  sourceNameMap[source.id] = source.name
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

interface SearchSongItem {
  id: string
  name: string
  singer: string
  album: string
  sourceName: string
  interval: string
}

const searchKtvMusic = async(query: string): Promise<SearchSongItem[]> => {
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
  return result.map(info => ({
    id: info.id,
    name: info.name,
    singer: info.singer ?? '',
    album: info.meta?.albumName ?? '',
    sourceName: sourceNameMap[info.source] ?? info.source,
    interval: info.interval ?? '',
  }))
}

const getTempPlayItemName = (item: LX.Player.PlayMusicInfo) => {
  const info = item.musicInfo
  return 'progress' in info ? info.metadata.musicInfo.name : info.name
}

const buildState = (clientId?: string) => {
  const musicInfo = playerState.musicInfo
  const progress = playerState.progress
  const current = musicInfo.id
    ? {
        name: musicInfo.name || '-',
        singer: musicInfo.singer || '',
        isPlay: playerState.isPlay,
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
    }
  })
  return {
    ok: true,
    current,
    queue,
    oneSong: !!settingState.setting['tv.ktvOneSong'],
    instrumental: isAccompanimentName(musicInfo.name),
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

const handleKtvRequest = async(payload: KtvRequestPayload): Promise<string> => {
  const { action, params } = payload
  try {
    switch (action) {
      case 'state':
        return JSON.stringify(buildState(params.clientId ?? ''))
      case 'search': {
        const list = await searchKtvMusic(params.q ?? '')
        return JSON.stringify({ ok: true, list })
      }
      case 'order': {
        const data = parseBody(params.body)
        const id = typeof data.id == 'string' ? data.id : ''
        const musicInfo = id ? searchCache.get(id) : null
        if (!musicInfo) return JSON.stringify({ ok: false, message: '歌曲信息已过期，请重新搜索' })
        const clientId = typeof data.clientId == 'string' ? data.clientId.trim().slice(0, 64) : ''
        if (settingState.setting['tv.ktvOneSong']) {
          if (!clientId) return JSON.stringify({ ok: false, message: '缺少用户标识，请刷新点歌页面后重试' })
          const queuedItem = playerState.tempPlayList.find(item => item.ktvOwnerId === clientId)
          if (queuedItem) {
            return JSON.stringify({ ok: false, message: `您已点过《${getTempPlayItemName(queuedItem)}》，请先移除或等待播放完成后再点歌` })
          }
          if (playerState.isPlay && playerState.playMusicInfo.ktvOwnerId === clientId && playerState.musicInfo.id) {
            return JSON.stringify({ ok: false, message: `您正在演唱《${playerState.musicInfo.name}》，请唱完后再点歌` })
          }
        }
        const isTop = !!data.top
        addTempPlayList([{
          listId: LIST_IDS.PLAY_LATER,
          musicInfo,
          isTop,
          ...(clientId ? { ktvOwnerId: clientId } : {}),
        }])
        return JSON.stringify({ ok: true, message: `${isTop ? '已置顶' : '已点歌'}：${musicInfo.name}` })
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
        return JSON.stringify({ ok: true, message: enabled ? '已开启一人一首歌' : '已关闭一人一首歌', enabled })
      }
      case 'instrumental': {
        if (isInstrumentalSwitching()) return JSON.stringify({ ok: false, message: '正在切换中，请稍后' })
        const switched = await switchInstrumentalVersion()
        if (!switched) return JSON.stringify({ ok: false, message: '切换失败，未找到匹配版本' })
        const instrumental = isAccompanimentName(playerState.musicInfo.name)
        return JSON.stringify({ ok: true, message: instrumental ? '已切换至伴奏' : '已切换原声', instrumental })
      }
      case 'command': {
        const data = parseBody(params.body)
        const command = typeof data.command == 'string' && data.command
          ? data.command
          : (params.command ?? '')
        if (!handleCommand(command)) return JSON.stringify({ ok: false, error: 'unknown_command' })
        return JSON.stringify({ ok: true })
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
