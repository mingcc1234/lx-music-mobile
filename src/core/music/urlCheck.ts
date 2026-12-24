import { probeMusicUrl } from '@/utils/nativeModules/tv'

const DEFAULT_TIMEOUT = 4000
// 与播放器加载音轨时使用的 User-Agent 保持一致，避免误判防盗链
const DEFAULT_UA = 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36'

export interface MusicUrlInspectResult {
  playable: boolean
  contentLength?: number
  contentType?: string
}

/**
 * 快速校验播放链接是否可用，并尽量获取音频总大小用于匹配置信度判断：
 * 通过原生层只获取响应头（Range 0-1 字节探测后立即断开，不读取响应体），
 * 避免 RN fetch 把整个音频文件缓冲到内存导致 OOM；
 * 超时、不可达或返回网页/JSON 视为不可播放
 */
export const inspectMusicUrl = async(url: string, timeout = DEFAULT_TIMEOUT): Promise<MusicUrlInspectResult> => {
  if (!/^https?:\/\//i.test(url)) return { playable: false }
  const result = await probeMusicUrl(url, DEFAULT_UA, timeout)
  if (!result) return { playable: false }
  const status = result.status
  const contentType = (result.contentType ?? '').toLowerCase()
  const contentLength = result.contentLength > 0 ? result.contentLength : undefined
  if (status < 200 || status >= 400) return { playable: false, contentLength, contentType }
  if (contentType.includes('text/html') || contentType.includes('application/json') || contentType.includes('text/plain')) {
    return { playable: false, contentLength, contentType }
  }
  return { playable: true, contentLength, contentType }
}

export const checkMusicUrlPlayable = async(url: string, timeout = DEFAULT_TIMEOUT): Promise<boolean> => {
  return (await inspectMusicUrl(url, timeout)).playable
}

const PREVIEW_MIN_BITRATE: Partial<Record<LX.Quality, number>> = {
  '128k': 128_000,
  '320k': 320_000,
  flac: 320_000,
  flac24bit: 480_000,
}

/**
 * 根据音频文件总大小与歌曲标注时长，粗略判断是否大概率为试听片段
 */
export const isLikelyPreviewByLength = (durationSeconds: number, quality: LX.Quality, contentLength?: number): boolean => {
  if (!contentLength || !Number.isFinite(contentLength) || contentLength <= 0) return false
  if (!Number.isFinite(durationSeconds) || durationSeconds < 90) return false
  const bitrate = PREVIEW_MIN_BITRATE[quality]
  if (!bitrate) return false
  const minExpectedBytes = bitrate * durationSeconds / 8
  return contentLength < minExpectedBytes * 0.5
}
