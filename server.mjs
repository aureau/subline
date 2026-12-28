import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { providers, translate, TranslationError } from './translation.mjs'

const directory = resolve(fileURLToPath(new URL('public/', import.meta.url)))
const port = Number(process.env.PORT || 3000)
const lan = process.argv.includes('--lan')
const host = lan ? '0.0.0.0' : '127.0.0.1'
const addresses = Object.entries(networkInterfaces()).flatMap(([name, items]) =>
  items.filter((item) => item.family === 'IPv4' && !item.internal).map(({ address }) => ({ name, address }))
)
const allowedHosts = new Set(['localhost', '127.0.0.1', ...addresses.map(({ address }) => address)])
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.srt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
}
let localBusy = false
let deeplBusy = false

function json(response, status, body) {
  if (response.destroyed) return
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}

async function readJson(request) {
  let size = 0
  const parts = []
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > 160 * 1024) {
      request.resume()
      throw new TranslationError('The request is too large.', 413)
    }
    parts.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  } catch {
    throw new TranslationError('Invalid translation request.')
  }
}

async function handleTranslation(request, response) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    return json(response, 415, { error: 'Send a JSON translation request.' })
  }
  const data = await readJson(request)
  const local = data?.provider === 'local'
  if (local ? localBusy : deeplBusy) {
    return json(response, 429, { error: 'A translation is already running on the host. Try again shortly.' })
  }
  if (local) localBusy = true
  else deeplBusy = true
  const controller = new AbortController()
  response.on('close', () => controller.abort())
  try {
    const translations = await translate(data, controller.signal)
    json(response, 200, { translations })
  } finally {
    if (local) localBusy = false
    else deeplBusy = false
  }
}

function byteRange(range, size) {
  const match = range.match(/^bytes=(\d*)-(\d*)$/)
  if (!match || !size || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return start <= end && start < size ? { start, end } : null
}

async function serveFile(request, response, pathname) {
  const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1))
  const file = resolve(directory, relative)
  const type = contentTypes[extname(file)]
  if (!type || !file.startsWith(directory + sep)) return json(response, 404, { error: 'Not found.' })
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) return json(response, 404, { error: 'Not found.' })
  response.setHeader('Content-Type', type)
  response.setHeader('Accept-Ranges', 'bytes')
  const range = request.headers.range ? byteRange(request.headers.range, info.size) : undefined
  if (range === null) {
    response.writeHead(416, { 'Content-Range': `bytes */${info.size}` })
    return response.end()
  }
  if (range) {
    response.writeHead(206, {
      'Content-Range': `bytes ${range.start}-${range.end}/${info.size}`,
      'Content-Length': range.end - range.start + 1,
    })
  } else {
    response.writeHead(200, { 'Content-Length': info.size })
  }
  if (request.method === 'HEAD') return response.end()
  const stream = createReadStream(file, range)
  response.on('close', () => stream.destroy())
  stream.on('error', () => response.destroy())
  stream.pipe(response)
}

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://www.youtube.com; frame-src https://www.youtube.com; media-src 'self' blob:; img-src 'self' data:; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  try {
    const requestOrigin = new URL(`http://${request.headers.host}`)
    if (!allowedHosts.has(requestOrigin.hostname) ||
        (request.headers.origin && request.headers.origin !== requestOrigin.origin)) {
      return json(response, 403, { error: 'Open Subline from an address printed by the server.' })
    }
    const { pathname } = new URL(request.url, requestOrigin)
    if (pathname === '/api/providers' && request.method === 'GET') return json(response, 200, providers)
    if (pathname === '/api/translate' && request.method === 'POST') return await handleTranslation(request, response)
    if (request.method !== 'GET' && request.method !== 'HEAD') return json(response, 405, { error: 'Method not allowed.' })
    return await serveFile(request, response, pathname)
  } catch (error) {
    if (response.destroyed) return
    if (error instanceof TranslationError) return json(response, error.status, { error: error.message })
    if (error instanceof URIError || (error instanceof TypeError && error.code === 'ERR_INVALID_URL')) {
      return json(response, 400, { error: 'Invalid request URL.' })
    }
    console.error('Request failed:', error.message)
    if (response.headersSent) return response.destroy()
    json(response, 500, { error: 'The host could not finish the request. Try again.' })
  }
})

server.listen(port, host, () => {
  const listeningPort = server.address().port
  console.log(`Subline is ready at http://localhost:${listeningPort}`)
  if (lan) {
    for (const { name, address } of addresses) console.log(`Phone address (${name}): http://${address}:${listeningPort}`)
  }
})
