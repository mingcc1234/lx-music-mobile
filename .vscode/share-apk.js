const { spawnSync } = require('child_process')
const http = require('http')
const fs = require('fs')
const os = require('os')
const path = require('path')

const rootDir = path.join(__dirname, '..')
const apkDir = path.join(rootDir, 'android', 'app', 'build', 'outputs', 'apk', 'release')
const shizukuDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'assets', 'shizuku')
const packageJsonPath = path.join(rootDir, 'package.json')
const DEFAULT_PORT = 8000

const exists = (target) => {
  try {
    return fs.existsSync(target)
  } catch {
    return false
  }
}

const readPackageJson = () => {
  try {
    return JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'))
  } catch {
    return { version: '', versionCode: 0 }
  }
}
const pkg = readPackageJson()

const formatSize = (bytes) => {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

const getLocalAddresses = () => {
  const list = []
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const info of addresses || []) {
      if (info.family !== 'IPv4' || info.internal) continue
      if (info.address.startsWith('169.254.')) continue
      list.push({ name, address: info.address })
    }
  }
  return list
}

const getApkFiles = () => {
  if (!fs.existsSync(apkDir)) return []
  return fs.readdirSync(apkDir)
    .filter(name => name.toLowerCase().endsWith('.apk'))
    .map(name => {
      const filePath = path.join(apkDir, name)
      const stat = fs.statSync(filePath)
      return { name, size: stat.size, mtimeMs: stat.mtimeMs, path: filePath }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
}

const getExtraApkFiles = () => {
  if (!fs.existsSync(shizukuDir)) return []
  return fs.readdirSync(shizukuDir)
    .filter(name => name.toLowerCase().endsWith('.apk'))
    .map(name => {
      const filePath = path.join(shizukuDir, name)
      const stat = fs.statSync(filePath)
      return { name, size: stat.size, mtimeMs: stat.mtimeMs, path: filePath }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
}

const getAbiFromName = (name) => {
  const matched = /-(arm64-v8a|armeabi-v7a|x86_64|x86|universal)\.apk$/i.exec(name)
  return matched ? matched[1].toLowerCase() : ''
}

const selectApk = (files, abi) => {
  if (!files.length) return null
  const targetAbi = String(abi || '').trim().toLowerCase()
  if (targetAbi) {
    const exact = files.find(file => getAbiFromName(file.name) === targetAbi)
    if (exact) return exact
  }
  const universal = files.find(file => getAbiFromName(file.name) === 'universal')
  if (universal) return universal
  return files[0]
}

const getSdkDirs = () => {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'),
  ]
  const localProperties = path.join(rootDir, 'android', 'local.properties')
  if (exists(localProperties)) {
    try {
      const matched = /^sdk\.dir=(.+)$/m.exec(fs.readFileSync(localProperties, 'utf8'))
      if (matched) candidates.push(matched[1].trim().replace(/\\\\/g, '\\').replace(/\\:/g, ':'))
    } catch {}
  }
  return candidates.filter(dir => dir && exists(dir))
}

let aaptCandidates = null
const getAaptCandidates = () => {
  if (aaptCandidates) return aaptCandidates
  const list = []
  for (const sdkDir of getSdkDirs()) {
    const buildToolsDir = path.join(sdkDir, 'build-tools')
    if (!exists(buildToolsDir)) continue
    let names = []
    try {
      names = fs.readdirSync(buildToolsDir)
    } catch {}
    names.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    for (const name of names) {
      const dir = path.join(buildToolsDir, name)
      for (const exe of ['aapt2.exe', 'aapt.exe', 'aapt2', 'aapt']) {
        const file = path.join(dir, exe)
        if (exists(file)) list.push(file)
      }
    }
  }
  aaptCandidates = list
  return list
}

const apkMetaCache = new Map()
const readApkMeta = (apkPath) => {
  let mtimeMs = 0
  try {
    mtimeMs = fs.statSync(apkPath).mtimeMs
  } catch {}
  const cacheKey = `${apkPath}:${mtimeMs}`
  if (apkMetaCache.has(cacheKey)) return apkMetaCache.get(cacheKey)
  const fallback = {
    versionName: pkg.version || '',
    versionCode: Number(pkg.versionCode) || 0,
  }
  let meta = fallback
  for (const bin of getAaptCandidates()) {
    try {
      const result = spawnSync(bin, ['dump', 'badging', apkPath], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 8000,
      })
      const output = result.stdout || ''
      const matched = /package:\s+name='([^']*)'[^\n]*?versionCode='(\d+)'[^\n]*?versionName='([^']*)'/.exec(output)
      if (matched) {
        meta = {
          versionCode: Number(matched[2]) || 0,
          versionName: matched[3] || '',
        }
        break
      }
    } catch {}
  }
  apkMetaCache.set(cacheKey, meta)
  return meta
}

const buildVersionInfo = (files, abi) => {
  const apk = selectApk(files, abi)
  if (!apk) return null
  const meta = readApkMeta(apk.path)
  return {
    version: meta.versionName || pkg.version || '0.0.0',
    versionCode: meta.versionCode || Number(pkg.versionCode) || 0,
    desc: `局域网分享更新\n- 安装包：${apk.name}\n- 大小：${formatSize(apk.size)}`,
    history: [],
    apkUrl: `/${encodeURIComponent(apk.name)}`,
    apkName: apk.name,
    apkSize: apk.size,
  }
}

const renderIndex = (files, updateUrl, extraFiles = []) => {
  const items = files.length
    ? files.map(file => `<li><a href="/${encodeURIComponent(file.name)}">${file.name}</a><span>${formatSize(file.size)}</span></li>`).join('')
    : '<li class="empty">暂未找到 APK，请先运行「Android 一键生成 APK」</li>'
  const extraItems = extraFiles
    .map(file => `<li><a href="/${encodeURIComponent(file.name)}">${file.name}</a><span>${formatSize(file.size)}</span></li>`)
    .join('')
  const extraSection = extraItems
    ? '<h2>附加安装包</h2><p>Shizuku 用于车机自动开启热点（内置版本 v13.6.0）：</p><ul>' + extraItems + '</ul>'
    : ''
  const updateTip = updateUrl
    ? `<p>APP「设置 → 软件更新 → 自定义更新地址」填入：<code>${escapeHtml(updateUrl)}</code>，启动 APP 时会自动检查并从本服务更新。</p>`
    : ''
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>LX Music APK 下载</title><style>' +
    'body{margin:0;padding:24px;background:#121212;color:#eee;font-family:sans-serif}' +
    'h1{font-size:20px;margin:0 0 16px}h2{font-size:16px;margin:24px 0 8px}p{color:#aaa;font-size:14px;line-height:1.6}' +
    'code{color:#39c86a;word-break:break-all}' +
    'ul{list-style:none;padding:0;margin:16px 0 0}li{display:flex;align-items:center;justify-content:space-between;gap:12px;' +
    'padding:14px 12px;margin-bottom:10px;background:#222;border-radius:10px}' +
    'a{color:#39c86a;text-decoration:none;font-size:15px;word-break:break-all}span{color:#888;font-size:12px;flex-shrink:0}' +
    '.empty{color:#888;justify-content:center}</style></head><body>' +
    '<h1>LX Music APK 下载</h1>' + updateTip +
    '<p>点击下方文件名下载对应的安装包：</p><ul>' + items + '</ul>' + extraSection + '</body></html>'
}

const sendJson = (res, statusCode, data) => {
  const body = Buffer.from(JSON.stringify(data), 'utf8')
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

const sendApk = (req, res, filePath, fileName) => {
  const stat = fs.statSync(filePath)
  const headers = {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Length': stat.size,
    'Content-Disposition': `attachment; filename="${fileName}"`,
    'Cache-Control': 'no-store',
  }

  const range = req.headers.range
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` })
      res.end()
      return
    }
    let start = match[1] ? parseInt(match[1], 10) : 0
    let end = match[2] ? parseInt(match[2], 10) : stat.size - 1
    if (!match[1] && match[2]) {
      start = Math.max(stat.size - parseInt(match[2], 10), 0)
      end = stat.size - 1
    }
    if (isNaN(start) || isNaN(end) || start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` })
      res.end()
      return
    }
    end = Math.min(end, stat.size - 1)
    res.writeHead(206, {
      ...headers,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    fs.createReadStream(filePath, { start, end }).pipe(res)
    return
  }

  res.writeHead(200, { ...headers, 'Accept-Ranges': 'bytes' })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  fs.createReadStream(filePath).pipe(res)
}

if (!fs.existsSync(apkDir)) {
  console.error('未找到 APK 输出目录：', apkDir)
  console.error('请先运行「Android 一键生成 APK」生成安装包。')
  process.exit(1)
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Method Not Allowed')
    return
  }
  let parsedUrl
  let pathname
  try {
    parsedUrl = new URL(req.url, 'http://localhost')
    pathname = decodeURIComponent(parsedUrl.pathname)
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Bad Request')
    return
  }

  if (pathname === '/version.json') {
    const files = getApkFiles()
    const info = buildVersionInfo(files, parsedUrl.searchParams.get('abi') || '')
    if (!info) {
      sendJson(res, 404, { error: 'no apk found' })
      return
    }
    sendJson(res, 200, info)
    return
  }

  if (pathname === '/app.apk') {
    const files = getApkFiles()
    const apk = selectApk(files, parsedUrl.searchParams.get('abi') || '')
    if (!apk) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('APK Not Found')
      return
    }
    sendApk(req, res, apk.path, apk.name)
    return
  }

  if (pathname === '/' || pathname === '/index.html') {
    const host = req.headers.host || 'localhost'
    const html = renderIndex(getApkFiles(), `http://${host}/`, getExtraApkFiles())
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': Buffer.byteLength(html),
      'Cache-Control': 'no-store',
    })
    res.end(req.method === 'HEAD' ? undefined : html)
    return
  }

  if (pathname === '/favicon.ico') {
    res.writeHead(204)
    res.end()
    return
  }

  const fileName = path.basename(pathname)
  if (!fileName.toLowerCase().endsWith('.apk')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Not Found')
    return
  }
  const filePath = path.join(apkDir, fileName)
  if (filePath.startsWith(apkDir) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    sendApk(req, res, filePath, fileName)
    return
  }
  const extraFile = getExtraApkFiles().find(file => file.name.toLowerCase() === fileName.toLowerCase())
  if (extraFile) {
    sendApk(req, res, extraFile.path, extraFile.name)
    return
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end('APK Not Found')
})

const listen = (port, attempt = 0) => {
  const onError = (err) => {
    server.removeListener('listening', onListening)
    if (err.code === 'EADDRINUSE' && attempt < 10) {
      listen(port + 1, attempt + 1)
      return
    }
    console.error(`启动服务失败：${err.message}`)
    process.exit(1)
  }
  const onListening = () => {
    server.removeListener('error', onError)
    const files = getApkFiles()
    const info = buildVersionInfo(files, '')
    console.log('\n局域网 APK 分享服务已启动')
    console.log(`APK 目录：${apkDir}`)
    console.log(`当前可下载 APK：${files.length} 个`)
    if (info) {
      console.log(`当前分享版本：v${info.version} (versionCode ${info.versionCode})，安装包：${info.apkName}`)
    }
    console.log('\n手机连接与电脑相同的网络后，用浏览器打开以下任一地址下载：')
    const addresses = getLocalAddresses()
    if (addresses.length) {
      for (const item of addresses) {
        console.log(`  http://${item.address}:${port}/   (${item.name})`)
      }
    } else {
      console.log(`  http://<电脑局域网IP>:${port}/`)
    }
    console.log('\n在 APP「设置 → 软件更新 → 自定义更新地址」填入以上任一地址，启动 APP 即可自动检查并从本服务更新：')
    console.log(`  例如：http://${addresses.length ? addresses[0].address : '<电脑局域网IP>'}:${port}/`)
    console.log('\n如手机无法访问，请在 Windows 防火墙中允许 Node.js 通过专用/公用网络。')
    console.log('按 Ctrl+C 停止分享。\n')
  }
  server.once('error', onError)
  server.once('listening', onListening)
  server.listen(port, '0.0.0.0')
}

listen(DEFAULT_PORT)
