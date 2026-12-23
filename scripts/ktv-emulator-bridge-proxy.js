const net = require('net')

const listenPort = Number(process.argv[2]) || 8767
const targetPort = Number(process.argv[3]) || 18767
const listenHost = process.argv[4] || '0.0.0.0'
const targetHost = '127.0.0.1'

const server = net.createServer((client) => {
  const upstream = net.connect(targetPort, targetHost, () => {
    client.pipe(upstream)
    upstream.pipe(client)
  })
  upstream.on('error', () => client.destroy())
  client.on('error', () => upstream.destroy())
})

server.on('error', (err) => {
  console.error('KTV bridge proxy error:', err.message)
  process.exit(1)
})

server.listen(listenPort, listenHost, () => {
  console.log(`KTV bridge listening on http://${listenHost}:${listenPort} -> ${targetHost}:${targetPort}`)
})
