import BackgroundTimer from 'react-native-background-timer'

const DEFAULT_TIMEOUT = 4000
// 与播放器加载音轨时使用的 User-Agent 保持一致，避免误判防盗链
const DEFAULT_UA = 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36'

/**
 * 快速校验播放链接是否可用：
 * 只发起 Range 0-1 字节请求，检查状态码与 Content-Type，超时、不可达或返回网页/JSON 视为不可播放
 */
export const checkMusicUrlPlayable = async(url: string, timeout = DEFAULT_TIMEOUT): Promise<boolean> => {
  if (!/^https?:\/\//i.test(url)) return false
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
    // 收到响应头后立即中止，无需下载响应体
    try {
      controller.abort()
    } catch {}
    if (status < 200 || status >= 400) return false
    if (contentType.includes('text/html') || contentType.includes('application/json') || contentType.includes('text/plain')) return false
    return true
  } catch {
    return false
  } finally {
    if (timer != null) BackgroundTimer.clearTimeout(timer)
  }
}
