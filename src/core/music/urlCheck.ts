import BackgroundTimer from 'react-native-background-timer'

const DEFAULT_TIMEOUT = 4000
// 与播放器加载音轨时使用的 User-Agent 保持一致，避免误判防盗链
const DEFAULT_UA = 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36'

export interface MusicUrlInspectResult {
  playable: boolean
  contentLength?: number
  contentType?: string
}

const parseContentLength = (headers: { get?: (name: string) => string | null } | undefined, status: number): number | undefined => {
  if (!headers?.get) return undefined
  const contentRange = headers.get('content-range')
  if (contentRange) {
    const match = /\/(\d+)\s*$/.exec(contentRange)
    if (match) {
      const num = Number(match[1])
      if (Number.isFinite(num) && num > 0) return num
    }
  }
  // 仅 200 全量响应的 content-length 才代表文件总大小，206 分片响应的 length 只是分片大小
  if (status === 200) {
    const length = Number(headers.get('content-length'))
    if (Number.isFinite(length) && length > 0) return length
  }
  return undefined
}

/**
 * 快速校验播放链接是否可用，并尽量获取音频总大小用于匹配置信度判断：
 * 只发起 Range 0-1 字节请求，检查状态码与 Content-Type，超时、不可达或返回网页/JSON 视为不可播放
 */
export const inspectMusicUrl = async(url: string, timeout = DEFAULT_TIMEOUT): Promise<MusicUrlInspectResult> => {
  if (!/^https?:\/\//i.test(url)) return { playable: false }
  const controller = new AbortController()
  let timer: number | null = BackgroundTimer.setTimeout(() => {
    timer = null
    controller.abort()
  }, timeout)
  try {
    const resp = await global.fetch(url, {
      method: 'GET',
      headers: {
        Range: 'bytes=0-1',
        'User-Agent': DEFAULT_UA,
      },
      signal: controller.signal,
    })
    const status = resp.status
    const contentType = (resp.headers?.get?.('content-type') ?? '').toLowerCase()
    const contentLength = parseContentLength(resp.headers as unknown as { get?: (name: string) => string | null }, status)
    // 收到响应头后立即中止，无需下载响应体
    try {
      controller.abort()
    } catch {}
    if (status < 200 || status >= 400) return { playable: false, contentLength, contentType }
    if (contentType.includes('text/html') || contentType.includes('application/json') || contentType.includes('text/plain')) {
      return { playable: false, contentLength, contentType }
    }
    return { playable: true, contentLength, contentType }
  } catch {
    return { playable: false }
  } finally {
    if (timer != null) BackgroundTimer.clearTimeout(timer)
  }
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
