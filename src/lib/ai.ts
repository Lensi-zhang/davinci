import type { ChatMessage, Settings } from './types'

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
  signal?: AbortSignal
}

type StreamOptions = {
  settings: Settings
  messages: ChatMessage[]
  signal?: AbortSignal
  onReasoning?: (chunk: string) => void
}

function buildRequest({ settings, messages, stream }: RequestOptions) {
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
  } else {
    url = joinUrl(baseUrl, '/chat/completions')
    headers.Authorization = `Bearer ${apiKey}`
  }
  return { url, headers, body }
}

export async function streamChat(
  options: StreamOptions & { onDelta: (chunk: string) => void },
): Promise<string> {
  const { settings, signal, onDelta, onReasoning } = options
  if (!settings.apiKey.trim()) {
    throw new Error('尚未配置 API Key，请打开右上角「设置」填写模型信息。')
  }

  const { url, headers, body } = buildRequest({ ...options, stream: true })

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

  if (!res.ok) throw new Error(await readError(res))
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

export async function testConnection(settings: Settings): Promise<string> {
  if (!settings.apiKey.trim()) throw new Error('请先填写 API Key')
  const messages: ChatMessage[] = [
    { role: 'user', content: '请只回复四个字：连接成功' },
  ]
  const { url, headers, body } = buildRequest({ settings, messages, stream: false })

  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
  } catch (err) {
    throw new Error(`无法连接：${(err as Error).message}`)
  }
  if (!res.ok) throw new Error(await readError(res))

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const text = data.choices?.[0]?.message?.content
  return text?.trim() || '连接成功'
}
