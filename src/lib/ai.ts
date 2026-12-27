import { Channel, invoke } from '@tauri-apps/api/core'
import type { ChatMessage, Settings } from './types'
import type { ErrorCode, Usage } from './studio/models'
import { isTauri } from './platform'

/** 带状态码的接口错误：队列据此判断是否重试 */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** 统一错误分类：auth / rate_limit / 5xx 可区分，供任务队列决定是否退避重试 */
export function classifyError(err: unknown): { code: ErrorCode; retriable: boolean } {
  const name = (err as { name?: string } | null)?.name ?? ''
  if (name === 'AbortError') return { code: 'aborted', retriable: false }

  // Tauri 传输层的结构化错误：{ code, message }
  const transportCode = (err as { code?: string } | null)?.code
  if (transportCode) {
    const code = transportCode as ErrorCode
    const retriable =
      code === 'rate_limit' ||
      code === 'upstream_5xx' ||
      code === 'timeout' ||
      code === 'network'
    return { code, retriable }
  }

  if (err instanceof ApiError) {
    if (err.status === 401 || err.status === 403) return { code: 'auth', retriable: false }
    if (err.status === 429) return { code: 'rate_limit', retriable: true }
    if (err.status === 408 || err.status === 504) return { code: 'timeout', retriable: true }
    if (err.status >= 500) return { code: 'upstream_5xx', retriable: true }
    if (/content_filter|content_policy|safety/i.test(err.message)) {
      return { code: 'content_filtered', retriable: false }
    }
    return { code: 'unknown', retriable: false }
  }

  const message = (err as Error | null)?.message ?? ''
  if (err instanceof TypeError && /fetch/i.test(message)) return { code: 'network', retriable: true }
  if (/Failed to fetch|NetworkError|网络|无法访问本地服务/i.test(message)) {
    return { code: 'network', retriable: true }
  }
  if (/超时|timeout/i.test(message)) return { code: 'timeout', retriable: true }
  if (/content_filter|content_policy/i.test(message)) {
    return { code: 'content_filtered', retriable: false }
  }
  if (/JSON|格式|解析/i.test(message)) return { code: 'parse_failed', retriable: false }
  return { code: 'unknown', retriable: false }
}

function normalizeUsage(raw: {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}): Usage {
  return {
    promptTokens: raw.prompt_tokens,
    completionTokens: raw.completion_tokens,
    totalTokens: raw.total_tokens,
    estimated: false,
  }
}

function joinUrl(base: string, suffix: string): string {
  return base.replace(/\/+$/, '') + suffix
}

async function readError(res: Response): Promise<string> {
  let detail = ''
  try {
    const text = await res.text()
    try {
      const json = JSON.parse(text) as { error?: string | { message?: string } }
      if (typeof json.error === 'string') detail = json.error
      else if (json.error?.message) detail = json.error.message
      else detail = text
    } catch {
      detail = text
    }
  } catch {
    detail = res.statusText
  }
  if (res.status === 401 || res.status === 403) {
    return `鉴权失败（${res.status}）：请检查 API Key 是否有效。${detail ? ` ${detail.slice(0, 300)}` : ''}`
  }
  return `请求失败（${res.status}）：${detail.slice(0, 500) || '模型服务无响应'}`
}

type RequestOptions = {
  settings: Settings
  messages: ChatMessage[]
  stream: boolean
  includeUsage?: boolean
}

type StreamOptions = {
  settings: Settings
  messages: ChatMessage[]
  signal?: AbortSignal
  includeUsage?: boolean
  onReasoning?: (chunk: string) => void
  onUsage?: (usage: Usage) => void
}

function buildRequest({ settings, messages, stream, includeUsage }: RequestOptions) {
  const { baseUrl, apiKey, model, temperature, maxTokens, useProxy } = settings
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const tokenParam = settings.tokenParam === 'max_completion_tokens' ? 'max_completion_tokens' : 'max_tokens'
  const body: Record<string, unknown> = {
    model,
    messages,
    temperature,
    [tokenParam]: maxTokens,
    stream,
  }

  let url: string
  if (useProxy) {
    url = '/api/chat'
    body.baseUrl = baseUrl
    body.apiKey = apiKey
    // 由本地服务翻译成上游的 stream_options.include_usage，并对不支持的模型自动降级
    if (includeUsage) body.includeUsage = true
  } else {
    url = joinUrl(baseUrl, '/chat/completions')
    headers.Authorization = `Bearer ${apiKey}`
    if (includeUsage && stream) body.stream_options = { include_usage: true }
  }
  return { url, headers, body }
}

export async function streamChat(
  options: StreamOptions & { onDelta: (chunk: string) => void },
): Promise<string> {
  return isTauri ? tauriStream(options) : webStream(options)
}

async function webStream(
  options: StreamOptions & { onDelta: (chunk: string) => void },
): Promise<string> {
  const { settings, signal, onDelta, onReasoning, onUsage, includeUsage } = options
  if (!settings.apiKey.trim()) {
    throw new Error('尚未配置 API Key，请打开右上角「设置」填写模型信息。')
  }

  const { url, headers, body } = buildRequest({ ...options, stream: true, includeUsage })

  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new Error(
      settings.useProxy
        ? '无法访问本地服务，请通过 start.cmd 启动（不要直接双击 index.html），或在设置中关闭「本地转发」。'
        : `无法连接模型服务：${(err as Error).message}。浏览器直连可能被跨域策略拦截，建议开启本地转发。`,
    )
  }

  if (!res.ok) throw new ApiError(res.status, await readError(res))
  if (!res.body) throw new Error('当前浏览器不支持流式响应')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let newline = buffer.indexOf('\n')
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      newline = buffer.indexOf('\n')
      if (!line || line.startsWith(':') || !line.startsWith('data:')) continue

      const payload = line.slice(5).trim()
      if (!payload) continue
      if (payload === '[DONE]') return full

      let parsed: any
      try {
        parsed = JSON.parse(payload)
      } catch {
        continue
      }
      if (parsed?.error) {
        throw new Error(typeof parsed.error === 'string' ? parsed.error : '模型返回错误')
      }
      if (parsed?.usage && onUsage) onUsage(normalizeUsage(parsed.usage))
      const deltaObj = parsed?.choices?.[0]?.delta
      const reasoning: string = deltaObj?.reasoning_content ?? deltaObj?.reasoning ?? ''
      if (reasoning && onReasoning) onReasoning(reasoning)
      const delta: string = deltaObj?.content ?? ''
      if (delta) {
        full += delta
        onDelta(delta)
      }
    }
  }

  return full
}

type TauriChatEvent =
  | { type: 'delta'; content: string }
  | { type: 'reasoning'; content: string }
  | { type: 'usage'; usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number } }
  | { type: 'done'; finishReason?: string | null }

class TauriError extends Error {
  code: ErrorCode

  constructor(code: ErrorCode, message: string) {
    super(message)
    this.name = 'TauriError'
    this.code = code
  }
}

async function tauriStream(
  options: StreamOptions & { onDelta: (chunk: string) => void },
): Promise<string> {
  const { settings, signal, onDelta, onReasoning, onUsage, includeUsage } = options
  if (!settings.apiKey.trim()) {
    throw new Error('尚未配置 API Key，请打开右上角「设置」填写模型信息。')
  }
  if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError')

  const requestId = `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  let full = ''
  const channel = new Channel<TauriChatEvent>()
  channel.onmessage = (event) => {
    if (event.type === 'delta') {
      if (!event.content) return
      full += event.content
      onDelta(event.content)
    } else if (event.type === 'reasoning') {
      if (event.content) onReasoning?.(event.content)
    } else if (event.type === 'usage') {
      onUsage?.({
        promptTokens: event.usage.promptTokens,
        completionTokens: event.usage.completionTokens,
        totalTokens: event.usage.totalTokens,
        estimated: false,
      })
    }
  }

  const abort = () => {
    void invoke('chat_abort', { requestId }).catch(() => {})
  }
  signal?.addEventListener('abort', abort, { once: true })

  try {
    await invoke('chat_stream', {
      requestId,
      request: {
        settings: {
          baseUrl: settings.baseUrl,
          apiKey: settings.apiKey,
          model: settings.model,
          temperature: settings.temperature,
          maxTokens: settings.maxTokens,
          tokenParam: settings.tokenParam,
        },
        messages: options.messages,
        includeUsage: Boolean(includeUsage),
      },
      onEvent: channel,
    })
  } catch (err) {
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError')
    const code = (err as { code?: string } | null)?.code
    const message = (err as { message?: string } | null)?.message || String(err)
    if (code) throw new TauriError(code as ErrorCode, message)
    throw new Error(message)
  } finally {
    signal?.removeEventListener('abort', abort)
  }

  if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError')
  return full
}

export async function testConnection(settings: Settings): Promise<string> {
  if (!settings.apiKey.trim()) throw new Error('请先填写 API Key')
  const messages: ChatMessage[] = [
    { role: 'user', content: '请只回复四个字：连接成功' },
  ]

  if (isTauri) {
    const text = await streamChat({ settings, messages, onDelta: () => {} })
    return text.trim() || '连接成功'
  }

  const { url, headers, body } = buildRequest({ settings, messages, stream: false })

  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
  } catch (err) {
    throw new Error(`无法连接：${(err as Error).message}`)
  }
  if (!res.ok) throw new ApiError(res.status, await readError(res))

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const text = data.choices?.[0]?.message?.content
  return text?.trim() || '连接成功'
}
