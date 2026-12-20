export type Doc = {
  id: string
  title: string
  content: string
  createdAt: number
  updatedAt: number
  template?: string
  pinned?: boolean
}

export type Settings = {
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
  maxTokens: number
  /** 输出上限参数名：部分模型（如 MiMo）只接受 max_completion_tokens */
  tokenParam: 'max_tokens' | 'max_completion_tokens'
  systemPrompt: string
  theme: 'light' | 'dark'
  useProxy: boolean
}

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type EditMode = 'replace' | 'insert' | 'append'

export type EditRequest = {
  id: number
  text: string
  mode: EditMode
}
