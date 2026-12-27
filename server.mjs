import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.PORT || 5178)
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version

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

/** index.html 不缓存，其余静态资源允许协商缓存 */
const CACHE_NO_STORE = 'no-cache, no-store, must-revalidate'
/** dist/assets 下由 Vite 生成、文件名带内容 hash，可安全长缓存 */
const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable'

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function sendText(res, status, text, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    ...headers,
  })
  res.end(text)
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
    maxTokens: maxTokensCamel,
    max_tokens: maxTokensSnake,
    max_completion_tokens: maxTokensCompletion,
    tokenParam: tokenParamField,
    stream = true,
    includeUsage = false,
  } = payload
  // 兼容前端直接发送 max_tokens / max_completion_tokens 的两种写法
  const maxTokens = maxTokensCamel ?? maxTokensSnake ?? maxTokensCompletion ?? 2048
  const tokenParam =
    tokenParamField ?? (maxTokensSnake !== undefined ? 'max_tokens' : 'max_completion_tokens')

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

  const timeoutMs = Number(process.env.CHAT_TIMEOUT_MS || 120000)
  let timedOut = false
  const timeoutTimer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 120000)

  const upstreamBody = { model, messages, temperature, stream }
  if (tokenParam === 'max_completion_tokens') upstreamBody.max_completion_tokens = maxTokens
  else upstreamBody.max_tokens = maxTokens
  // 可选：让最后一帧带 usage；不支持该字段的上游会自动去掉后重试一次
  if (includeUsage && stream) upstreamBody.stream_options = { include_usage: true }

  const requestUpstream = () =>
    fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        Accept: stream ? 'text/event-stream' : 'application/json',
      },
      body: JSON.stringify(upstreamBody),
      signal: controller.signal,
    })

  let upstream
  try {
    upstream = await requestUpstream()
    if (includeUsage && upstream.status === 400) {
      let detail = ''
      try {
        detail = await upstream.text()
      } catch {
        detail = ''
      }
      if (/stream_options|include_usage/i.test(detail)) {
        delete upstreamBody.stream_options
        upstream = await requestUpstream()
      } else {
        sendJson(res, 400, {
          error: `模型服务返回 400：${detail.slice(0, 800) || '请求被拒绝'}`,
        })
        return
      }
    }
  } catch (err) {
    if (timedOut) {
      sendJson(res, 504, {
        error: `模型服务响应超时（${timeoutMs}ms），请稍后重试或调小单段目标字数。`,
      })
      return
    }
    sendJson(res, 502, {
      error: `无法连接到模型服务（${endpoint}）：${err?.message || err}。请检查 Base URL 与网络。`,
    })
    return
  } finally {
    clearTimeout(timeoutTimer)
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
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    })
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

/**
 * 把请求地址解析成 dist 内的真实文件路径。
 * 返回 { filePath } 或 { status, message }，畸形转义返回 400，越界路径返回 403。
 */
function resolveStaticPath(rawUrl) {
  const rawPath = String(rawUrl || '/').split('?')[0].split('#')[0]

  let decoded
  try {
    decoded = decodeURIComponent(rawPath)
  } catch {
    return { status: 400, message: '请求地址包含无法解析的转义字符' }
  }

  if (decoded.includes('\0')) {
    return { status: 400, message: '请求地址包含非法字符' }
  }

  const segments = decoded.split(/[\\/]+/).filter((part) => part && part !== '.')
  if (segments.includes('..')) {
    return { status: 403, message: 'Forbidden' }
  }

  const filePath = path.join(DIST, ...segments)
  // 双保险：解析结果必须落在 dist 目录内（含 dist 本身），避免前缀相同的兄弟目录被命中
  if (filePath !== DIST && !filePath.startsWith(DIST + path.sep)) {
    return { status: 403, message: 'Forbidden' }
  }
  return { filePath }
}

function statFile(filePath) {
  try {
    const stat = fs.statSync(filePath)
    return stat.isFile() ? stat : null
  } catch {
    return null
  }
}

function serveStatic(req, res) {
  const resolved = resolveStaticPath(req.url)
  if (!resolved.filePath) {
    const status = resolved.status || 400
    const message = resolved.message || 'Bad Request'
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(message)
    return
  }

  let filePath = resolved.filePath
  let stat = statFile(filePath)
  if (!stat) {
    // 前端路由回退：未知地址交给 index.html
    filePath = path.join(DIST, 'index.html')
    stat = statFile(filePath)
  }

  if (!stat) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(
      '<h1>尚未构建前端</h1><p>请先执行 <code>npm install</code> 与 <code>npm run build</code>，或直接运行 start.cmd。</p>',
    )
    return
  }

  const rel = path.relative(DIST, filePath).split(path.sep).join('/')
  const ext = path.extname(filePath).toLowerCase()
  const cacheControl = rel.startsWith('assets/') ? CACHE_IMMUTABLE : CACHE_NO_STORE

  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
  })

  if (req.method === 'HEAD') {
    res.end()
    return
  }

  const stream = fs.createReadStream(filePath)
  stream.on('error', () => {
    if (!res.writableEnded) res.destroy()
  })
  stream.pipe(res)
}

const server = http.createServer((req, res) => {
  try {
    const method = req.method || 'GET'
    const pathname = String(req.url || '/').split('?')[0].split('#')[0]

    if (pathname === '/api/chat') {
      if (method !== 'POST') {
        res.writeHead(405, { Allow: 'POST', 'Cache-Control': 'no-store' })
        res.end('Method Not Allowed')
        return
      }
      handleChat(req, res).catch((err) => {
        console.error('AI 代理异常：', err)
        if (!res.headersSent) {
          sendJson(res, 500, { error: '本地代理处理请求时出错，请重试。' })
        } else if (!res.writableEnded) {
          res.end()
        }
      })
      return
    }

    if (pathname === '/api/health') {
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' })
        res.end('Method Not Allowed')
        return
      }
      sendJson(res, 200, { ok: true, service: 'davinci', version: VERSION })
      return
    }

    // 未匹配的 /api/* 一律 404，不回退到前端页面
    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: '接口不存在' })
      return
    }

    if (method === 'GET' || method === 'HEAD') {
      serveStatic(req, res)
      return
    }

    res.writeHead(405, { 'Cache-Control': 'no-store' })
    res.end('Method Not Allowed')
  } catch (err) {
    console.error('请求处理异常：', err)
    if (!res.headersSent) {
      sendJson(res, 500, { error: '服务端处理请求时出错。' })
    } else if (!res.writableEnded) {
      res.end()
    }
  }
})

server.listen(PORT, () => {
  console.log('')
  console.log(`  达芬奇 · AI 写作工作室 v${VERSION}`)
  console.log(`  本地地址： http://localhost:${PORT}`)
  console.log('  数据保存在浏览器本地，API Key 仅保存在本机。')
  console.log('  按 Ctrl + C 退出。')
  console.log('')
})
