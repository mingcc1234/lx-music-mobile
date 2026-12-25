import { httpGet } from '@/utils/request'
import { author, name } from '../../package.json'
import { downloadFile, stopDownload, temporaryDirectoryPath } from '@/utils/fs'
import { getSupportedAbis, installApk } from '@/utils/nativeModules/utils'
import { APP_PROVIDER_NAME } from '@/config/constant'

const abis = [
  'arm64-v8a',
  'armeabi-v7a',
  'x86_64',
  'x86',
  'universal',
]

const address = [
  [`https://raw.githubusercontent.com/${author.name}/${name}/master/publish/version.json`, 'direct'],
  ['https://registry.npmjs.org/lx-music-mobile-version-info/latest', 'npm'],
  [`https://cdn.jsdelivr.net/gh/${author.name}/${name}/publish/version.json`, 'direct'],
  [`https://fastly.jsdelivr.net/gh/${author.name}/${name}/publish/version.json`, 'direct'],
  [`https://gcore.jsdelivr.net/gh/${author.name}/${name}/publish/version.json`, 'direct'],
  ['https://registry.npmmirror.com/lx-music-mobile-version-info/latest', 'npm'],
  ['https://gitee.com/lyswhut/lx-music-mobile-versions/raw/master/version.json', 'direct'],
  ['http://cdn.stsky.cn/lx-music/mobile/version.json', 'direct'],
]


const request = async(url, retryNum = 0) => {
  return new Promise((resolve, reject) => {
    httpGet(url, {
      timeout: 10000,
    }, (err, resp, body) => {
      if (err || resp.statusCode != 200) {
        ++retryNum >= 3
          ? reject(err || new Error(resp.statusMessage || resp.statusCode))
          : request(url, retryNum).then(resolve).catch(reject)
      } else resolve(body)
    })
  })
}

const normalizeVersionInfo = (info) => {
  if (info == null || typeof info != 'object' || info.version == null) throw new Error('failed')
  return {
    version: String(info.version),
    desc: typeof info.desc == 'string' ? info.desc : '',
    history: Array.isArray(info.history) ? info.history : [],
    versionCode: typeof info.versionCode == 'number' ? info.versionCode : 0,
    apkUrl: typeof info.apkUrl == 'string' ? info.apkUrl : '',
    apkSize: typeof info.apkSize == 'number' ? info.apkSize : 0,
  }
}

const getDirectInfo = async(url) => {
  return request(url).then(normalizeVersionInfo)
}

const getNpmPkgInfo = async(url) => {
  return request(url).then(json => {
    if (!json.versionInfo) throw new Error('failed')
    return normalizeVersionInfo(JSON.parse(json.versionInfo))
  })
}

const getDefaultVersionInfo = async(index = 0) => {
  const [url, source] = address[index]
  let promise
  switch (source) {
    case 'direct':
      promise = getDirectInfo(url)
      break
    case 'npm':
      promise = getNpmPkgInfo(url)
      break
  }

  return promise.catch(async(err) => {
    index++
    if (index >= address.length) throw err
    return getDefaultVersionInfo(index)
  })
}

const normalizeCustomUrl = (url) => {
  let value = String(url || '').trim()
  if (!value) return ''
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`
  return value
}

const getCustomVersionEndpoint = (url) => {
  const normalized = normalizeCustomUrl(url)
  if (!normalized) return ''
  const clean = normalized.replace(/[?#].*$/, '').replace(/\/+$/, '')
  if (/\.json$/i.test(clean)) return clean
  // 用户可能直接粘贴了某个 APK 下载链接，此时取其所在目录的 version.json
  if (/\.apk$/i.test(clean)) return clean.replace(/\/[^/]*$/i, '') + '/version.json'
  return clean + '/version.json'
}

const appendQuery = (url, params) => {
  const query = Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&')
  return url + (url.includes('?') ? '&' : '?') + query
}

const resolveApkUrl = (endpoint, apkUrl) => {
  if (!apkUrl) return ''
  if (/^https?:\/\//i.test(apkUrl)) return apkUrl
  const originMatch = /^(https?:\/\/[^/]+)/i.exec(endpoint)
  const origin = originMatch ? originMatch[1] : ''
  if (apkUrl.startsWith('/')) return origin + apkUrl
  return endpoint.replace(/\/[^/]*$/, '') + '/' + apkUrl
}

const getTargetAbi = async() => {
  const supportedAbis = await getSupportedAbis()
  for (const abi of abis) {
    if (supportedAbis.includes(abi)) return abi
  }
  return abis[abis.length - 1]
}

const getCustomVersionInfo = async(customUrl) => {
  const endpoint = getCustomVersionEndpoint(customUrl)
  if (!endpoint) throw new Error('invalid update url')
  let abi = ''
  try {
    abi = await getTargetAbi()
  } catch {}
  const url = abi ? appendQuery(endpoint, { abi }) : endpoint
  const info = await request(url)
  const normalized = normalizeVersionInfo(info)
  normalized.apkUrl = resolveApkUrl(endpoint, normalized.apkUrl)
  return normalized
}

export const getVersionInfo = async(customUrl = '') => {
  if (normalizeCustomUrl(customUrl)) return getCustomVersionInfo(customUrl)
  return getDefaultVersionInfo()
}

let downloadJobId = null
const noop = (total, download) => {}
let apkSavePath

export const downloadNewVersion = async(version, onDownload = noop, apkUrl = '') => {
  let url = apkUrl
  if (!/^https?:\/\//i.test(url)) {
    const abi = await getTargetAbi()
    url = `https://github.com/${author.name}/${name}/releases/download/v${version}/${name}-v${version}-${abi}.apk`
  }
  let savePath = temporaryDirectoryPath + '/lx-music-mobile.apk'

  if (downloadJobId) stopDownload(downloadJobId)

  const { jobId, promise } = downloadFile(url, savePath, {
    progressInterval: 500,
    connectionTimeout: 20000,
    readTimeout: 30000,
    begin({ statusCode, contentLength }) {
      onDownload(contentLength, 0)
      // switch (statusCode) {
      //   case 200:
      //   case 206:
      //     break
      //   default:
      //     onDownload(null, contentLength, 0)
      //     break
      // }
    },
    progress({ contentLength, bytesWritten }) {
      onDownload(contentLength, bytesWritten)
    },
  })
  downloadJobId = jobId
  return promise.then(() => {
    apkSavePath = savePath
    return updateApp()
  })
}

export const updateApp = async() => {
  if (!apkSavePath) throw new Error('apk Save Path is null')
  await installApk(apkSavePath, APP_PROVIDER_NAME)
}
