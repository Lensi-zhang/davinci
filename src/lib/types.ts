export type Doc = {
  id: string
  title: string
  content: string
  createdAt: number
  updatedAt: number
  template?: string
}

/** 图标名放在 lib 层，避免 lib 反向依赖 components */
export type IconName =
  | 'quill'
  | 'plus'
  | 'settings'
  | 'sun'
  | 'moon'
  | 'search'
  | 'trash'
  | 'pencil'
  | 'copy'
  | 'check'
  | 'close'
  | 'stop'
  | 'arrow'
  | 'sparkle'
  | 'refresh'
  | 'expand'
  | 'shrink'
  | 'list'
  | 'outline'
  | 'download'
  | 'upload'
  | 'eye'
  | 'columns'
  | 'pen'
  | 'wand'
  | 'key'
  | 'file'
  | 'menu'
  | 'library'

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
