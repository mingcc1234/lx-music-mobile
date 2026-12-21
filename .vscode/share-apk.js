const http = require('http')
const fs = require('fs')
const os = require('os')
const path = require('path')

const rootDir = path.join(__dirname, '..')
const apkDir = path.join(rootDir, 'android', 'app', 'build', 'outputs', 'apk', 'release')
const DEFAULT_PORT = 8000

const formatSize = (bytes) => {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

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
      const stat = fs.statSync(path.join(apkDir, name))
      return { name, size: stat.size }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

const renderIndex = (files) => {
  const items = files.length
    ? files.map(file => `<li><a href="/${encodeURIComponent(file.name)}">${file.name}</a><span>${formatSize(file.size)}</span></li>`).join('')
    : '<li class="empty">暂未找到 APK，请先运行「Android 一键生成 APK」</li>'
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>LX Music APK 下载</title><style>' +
    'body{margin:0;padding:24px;background:#121212;color:#eee;font-family:sans-serif}' +
    'h1{font-size:20px;margin:0 0 16px}p{color:#aaa;font-size:14px;line-height:1.6}' +
    'ul{list-style:none;padding:0;margin:16px 0 0}li{display:flex;align-items:center;justify-content:space-between;gap:12px;' +
    'padding:14px 12px;margin-bottom:10px;background:#222;border-radius:10px}' +
    'a{color:#39c86a;text-decoration:none;font-size:15px;word-break:break-all}span{color:#888;font-size:12px;flex-shrink:0}' +
    '.empty{color:#888;justify-content:center}</style></head><body>' +
    '<h1>LX Music APK 下载</h1><p>点击下方文件名下载对应的安装包：</p><ul>' + items + '</ul></body></html>'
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
  let pathname
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Bad Request')
    return
  }

  if (pathname === '/' || pathname === '/index.html') {
    const html = renderIndex(getApkFiles())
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
  if (!filePath.startsWith(apkDir) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('APK Not Found')
    return
  }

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
    console.log('\n局域网 APK 分享服务已启动')
    console.log(`APK 目录：${apkDir}`)
    console.log(`当前可下载 APK：${files.length} 个`)
    console.log('\n手机连接与电脑相同的网络后，用浏览器打开以下任一地址：')
    const addresses = getLocalAddresses()
    if (addresses.length) {
      for (const item of addresses) {
        console.log(`  http://${item.address}:${port}/   (${item.name})`)
      }
    } else {
      console.log(`  http://<电脑局域网IP>:${port}/`)
    }
    console.log('\n如手机无法访问，请在 Windows 防火墙中允许 Node.js 通过专用/公用网络。')
    console.log('按 Ctrl+C 停止分享。\n')
  }
  server.once('error', onError)
  server.once('listening', onListening)
  server.listen(port, '0.0.0.0')
}

listen(DEFAULT_PORT)
