import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.PORT || 5178)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > 8 * 1024 * 1024) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function handleChat(req, res) {
  let payload
  try {
    payload = JSON.parse(await readBody(req))
  } catch {
    sendJson(res, 400, { error: '请求体不是合法的 JSON' })
    return
  }

  const {
    baseUrl = 'https://api.xiaomimimo.com/v1',
    apiKey = '',
    model = 'mimo-v2.5-pro',
    messages = [],
    temperature = 0.8,
    maxTokens = 2048,
    tokenParam = 'max_completion_tokens',
    stream = true,
  } = payload

  if (!apiKey || !String(apiKey).trim()) {
    sendJson(res, 401, { error: '未配置 API Key，请先在「设置」中填写后再使用 AI 功能。' })
    return
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    sendJson(res, 400, { error: '缺少对话内容' })
    return
  }

  const endpoint = String(baseUrl).replace(/\/+$/, '') + '/chat/completions'
  const controller = new AbortController()
  res.on('close', () => controller.abort())

  const upstreamBody = { model, messages, temperature, stream }
  if (tokenParam === 'max_completion_tokens') upstreamBody.max_completion_tokens = maxTokens
  else upstreamBody.max_tokens = maxTokens

  let upstream
  try {
    upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        Accept: stream ? 'text/event-stream' : 'application/json',
      },
      body: JSON.stringify(upstreamBody),
      signal: controller.signal,
    })
  } catch (err) {
    sendJson(res, 502, {
      error: `无法连接到模型服务（${endpoint}）：${err?.message || err}。请检查 Base URL 与网络。`,
    })
    return
  }

  if (!upstream.ok) {
    let detail = ''
    try {
      detail = await upstream.text()
    } catch {
      detail = ''
    }
    sendJson(res, upstream.status, {
      error: `模型服务返回 ${upstream.status}：${detail.slice(0, 800) || upstream.statusText}`,
    })
    return
  }

  if (!stream || !upstream.body) {
    const text = await upstream.text()
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(text)
    return
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })

  const reader = upstream.body.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      res.write(Buffer.from(value))
    }
  } catch (err) {
    if (!res.writableEnded) {
      res.write(
        `data: ${JSON.stringify({ error: `流式传输中断：${err?.message || err}` })}\n\n`,
      )
    }
  } finally {
    res.end()
  }
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
  let filePath = path.join(DIST, urlPath === '/' ? 'index.html' : urlPath)

  if (!filePath.startsWith(DIST)) {
    res.writeHead(403)
    res.end('Forbidden')
    return
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST, 'index.html')
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      '<h1>尚未构建前端</h1><p>请先执行 <code>npm install</code> 与 <code>npm run build</code>，或直接运行 start.cmd。</p>',
    )
    return
  }

  const ext = path.extname(filePath).toLowerCase()
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
  fs.createReadStream(filePath).pipe(res)
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url?.startsWith('/api/chat')) {
    handleChat(req, res)
    return
  }
  if (req.url?.startsWith('/api/health')) {
    sendJson(res, 200, { ok: true, service: 'davinci', version: '1.0.0' })
    return
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStatic(req, res)
    return
  }
  res.writeHead(405)
  res.end('Method Not Allowed')
})

server.listen(PORT, () => {
  console.log('')
  console.log('  达芬奇 · AI 写作工作室')
  console.log(`  本地地址： http://localhost:${PORT}`)
  console.log('  数据保存在浏览器本地，API Key 仅保存在本机。')
  console.log('  按 Ctrl + C 退出。')
  console.log('')
})
