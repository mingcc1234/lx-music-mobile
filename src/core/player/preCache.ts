import BackgroundTimer from 'react-native-background-timer'
import {
  downloadFile,
  existsFile,
  mkdir,
  moveFile,
  readDir,
  stat,
  stopDownload,
  temporaryDirectoryPath,
  unlink,
} from '@/utils/fs'

const PRE_CACHE_DIR = `${temporaryDirectoryPath}/preCache`
const AUDIO_EXT_SET = new Set(['mp3', 'flac', 'm4a', 'mp4', 'aac', 'ogg', 'oga', 'wav', 'opus', 'wma', 'ape', 'mka'])
const DEFAULT_USER_AGENT = 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36'
const OLD_ACTIVE_DELETE_DELAY = 10_000

export type PreCacheMusicInfo = Pick<LX.Music.MusicInfoOnline, 'id' | 'source'>

interface PreCacheItem {
  key: string
  path: string
  url: string
}

interface PreCacheJob {
  key: string
  jobId: number
  path: string
  tempPath: string
  cancelled: boolean
  currentKey?: string
  onProgress?: (progress: number) => void
}

const items = new Map<string, PreCacheItem>()
let activeItem: PreCacheItem | null = null
let currentJob: PreCacheJob | null = null
let currentJobPromise: Promise<boolean> | null = null
let creatingDirPromise: Promise<void> | null = null

export const getPreCacheKey = (musicInfo: PreCacheMusicInfo): string => `${musicInfo.source}_${musicInfo.id}`

const getKeyHash = (key: string) => {
  let hash = 5381
  for (let i = 0; i < key.length; i++) hash = (hash * 33) ^ key.charCodeAt(i)
  return (hash >>> 0).toString(36)
}

const getFileExt = (url: string) => {
  const path = url.split(/[?#]/)[0]
  const match = /\.([a-zA-Z0-9]{2,5})$/.exec(path)
  const ext = match?.[1].toLowerCase()
  return ext && AUDIO_EXT_SET.has(ext) ? ext : 'mp3'
}

const removeFile = async(path: string) => {
  await unlink(path).catch(() => {})
}

const ensureDir = async() => {
  if (await existsFile(PRE_CACHE_DIR)) return
  creatingDirPromise ??= mkdir(PRE_CACHE_DIR).then(() => {}).catch(() => {}).finally(() => {
    creatingDirPromise = null
  })
  await creatingDirPromise
}

const pruneItems = (keepKeys: Set<string>, currentKey?: string) => {
  for (const [key, item] of items) {
    if (keepKeys.has(key)) continue
    items.delete(key)
    if (activeItem?.path !== item.path) void removeFile(item.path)
  }
  if (activeItem && activeItem.key !== currentKey && !keepKeys.has(activeItem.key)) {
    const item = activeItem
    activeItem = null
    void removeFile(item.path)
  }
}

export const clearPendingPreCache = () => {
  for (const [key, item] of items) {
    items.delete(key)
    if (activeItem?.path !== item.path) void removeFile(item.path)
  }
}

export const cancelPreCacheJob = async() => {
  const job = currentJob
  if (!job) return
  currentJob = null
  currentJobPromise = null
  job.cancelled = true
  try {
    stopDownload(job.jobId)
  } catch {}
  await Promise.all([removeFile(job.tempPath), removeFile(job.path)])
}

export const initPreCache = async() => {
  await cancelPreCacheJob()
  items.clear()
  activeItem = null
  const files = await readDir(PRE_CACHE_DIR).catch(() => [])
  await Promise.all(files.map(async(file) => {
    if (!file.isDirectory) await removeFile(file.path)
  }))
}

const startDownload = async(job: PreCacheJob, url: string): Promise<boolean> => {
  try {
    let contentLength = -1
    const { jobId, promise } = downloadFile(url, job.tempPath, {
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
      },
      connectionTimeout: 10_000,
      readTimeout: 15_000,
      progressInterval: 500,
      progressDivider: 1,
      begin: (res) => {
        contentLength = res.contentLength
      },
      progress: (res) => {
        if (job.cancelled || currentJob !== job || res.contentLength <= 0) return
        const progress = Math.min(100, Math.max(0, Math.round(res.bytesWritten / res.contentLength * 100)))
        job.onProgress?.(progress)
      },
    })
    job.jobId = jobId
    const result = await promise
    if (job.cancelled || currentJob !== job) {
      await removeFile(job.tempPath)
      return false
    }
    if (
      result.statusCode < 200 ||
      result.statusCode >= 400 ||
      result.bytesWritten <= 0 ||
      (contentLength > 0 && result.bytesWritten < contentLength)
    ) {
      console.log('preCache next music download failed', result.statusCode, result.bytesWritten, contentLength)
      await Promise.all([removeFile(job.tempPath), removeFile(job.path)])
      if (currentJob === job) {
        currentJob = null
        currentJobPromise = null
      }
      return false
    }
    const fileStat = await stat(job.tempPath).catch(() => null)
    if (job.cancelled || currentJob !== job) {
      await removeFile(job.tempPath)
      return false
    }
    if (!fileStat || fileStat.size <= 0) {
      await Promise.all([removeFile(job.tempPath), removeFile(job.path)])
      if (currentJob === job) {
        currentJob = null
        currentJobPromise = null
      }
      return false
    }
    await removeFile(job.path)
    await moveFile(job.tempPath, job.path)
    if (job.cancelled || currentJob !== job) {
      await removeFile(job.path)
      return false
    }
    items.set(job.key, { key: job.key, path: job.path, url })
    currentJob = null
    currentJobPromise = null
    pruneItems(new Set([job.key]), job.currentKey)
    console.log('preCache next music success', job.key, result.bytesWritten)
    return true
  } catch (err) {
    console.log('preCache next music error', err)
    await Promise.all([removeFile(job.tempPath), removeFile(job.path)])
    if (currentJob === job) {
      currentJob = null
      currentJobPromise = null
    }
    return false
  }
}

/**
 * 下载下一首音频到本地预缓存目录
 */
export const preCacheMusicAudio = async(
  musicInfo: PreCacheMusicInfo,
  url: string,
  currentMusicKey?: string,
  onProgress?: (progress: number) => void,
): Promise<boolean> => {
  const key = getPreCacheKey(musicInfo)
  if (activeItem?.key === key) return true
  const existing = items.get(key)
  if (existing) {
    if (await existsFile(existing.path)) return true
    items.delete(key)
    await removeFile(existing.path)
  }
  if (currentJob?.key === key && currentJobPromise) return currentJobPromise
  await cancelPreCacheJob()
  if (!/^https?:\/\//i.test(url)) return false
  await ensureDir()
  pruneItems(new Set([key]), currentMusicKey)
  const ext = getFileExt(url)
  const path = `${PRE_CACHE_DIR}/precache_${getKeyHash(key)}.${ext}`
  const tempPath = `${path}.part`
  await Promise.all([removeFile(path), removeFile(tempPath)])
  const job: PreCacheJob = {
    key,
    jobId: -1,
    path,
    tempPath,
    cancelled: false,
    currentKey: currentMusicKey,
    onProgress,
  }
  // eslint-disable-next-line require-atomic-updates
  currentJob = job
  const jobPromise = startDownload(job, url)
  // eslint-disable-next-line require-atomic-updates
  currentJobPromise = jobPromise
  return await jobPromise
}

/**
 * 若下一首已有完整的预缓存文件则返回本地路径，并标记为当前正在使用
 */
export const takePreCachedMusicPath = async(musicInfo: PreCacheMusicInfo): Promise<string | null> => {
  const key = getPreCacheKey(musicInfo)
  const item = items.get(key)
  if (!item) return null
  const exists = await existsFile(item.path)
  if (items.get(key) !== item) return null
  if (!exists) {
    items.delete(key)
    return null
  }
  const fileStat = await stat(item.path).catch(() => null)
  if (items.get(key) !== item) return null
  if (!fileStat || fileStat.size <= 0) {
    items.delete(key)
    await removeFile(item.path)
    return null
  }
  items.delete(key)
  const oldActive = activeItem
  activeItem = item
  if (oldActive && oldActive.path !== item.path) {
    const oldPath = oldActive.path
    BackgroundTimer.setTimeout(() => {
      if (activeItem?.path === oldPath) return
      void removeFile(oldPath)
    }, OLD_ACTIVE_DELETE_DELAY)
  }
  return item.path
}

/**
 * 丢弃指定歌曲的预缓存，用于播放失败后刷新 URL 时避免重复使用损坏文件
 */
export const discardPreCachedMusic = (musicInfo: PreCacheMusicInfo) => {
  const key = getPreCacheKey(musicInfo)
  const item = items.get(key)
  if (item) {
    items.delete(key)
    void removeFile(item.path)
  }
  if (activeItem?.key === key) {
    const active = activeItem
    activeItem = null
    void removeFile(active.path)
  }
}
