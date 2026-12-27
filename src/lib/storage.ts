import type { Doc, Settings } from './types'
import { uid } from './text'

const DOCS_KEY = 'davinci.docs.v1'
const SETTINGS_KEY = 'davinci.settings.v1'
const ACTIVE_KEY = 'davinci.active.v1'
/** 本应用在 localStorage 中的统一前缀，清空数据时按前缀全量清理 */
const KEY_PREFIX = 'davinci.'

export const defaultSettings: Settings = {
  baseUrl: 'https://api.xiaomimimo.com/v1',
  apiKey: '',
  model: 'mimo-v2.5-pro',
  temperature: 0.85,
  maxTokens: 2048,
  tokenParam: 'max_completion_tokens',
  systemPrompt:
    '你是一位资深中文写作助手，擅长把零散的想法写成结构清晰、语言自然的文字。你的输出始终是可以直接使用的正文。',
  theme: 'light',
  useProxy: true,
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** 写入本地存储，返回是否成功，供界面显示真实的保存状态 */
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch (err) {
    console.warn('本地存储写入失败', err)
    return false
  }
}

function welcomeDoc(): Doc {
  const now = Date.now()
  return {
    id: uid(),
    title: '欢迎来到达芬奇',
    content: `## 关于这里

达芬奇是一个本地运行的 AI 写作工作室：文档保存在你自己的浏览器里，模型由你自己配置，没有任何中间服务器留存你的内容。

## 三步开始

1. 打开右上角「设置」，填入模型服务的 Base URL、API Key 与模型名，点击「测试连接」。
2. 回到左侧文档库，点击「新建」，从模板开始，或直接写下一个标题。
3. 在右侧 AI 助手里选中文字，或对全文下达指令：润色、扩写、精简、续写、提炼要点。

## 一些建议

- 选中一段文字再点操作，AI 只会改动这一段；不选中则针对全文。
- AI 的结果不会自动写进正文，只有你点击「替换 / 插入」才会生效。
- 常用快捷键：Ctrl + S 保存，Ctrl + , 打开设置，Ctrl + B 加粗选中文字。

> 写作是缓慢的手艺，工具只是让它顺一点。
`,
    createdAt: now,
    updatedAt: now,
    template: 'welcome',
  }
}

export function loadDocs(): Doc[] {
  const docs = read<Doc[]>(DOCS_KEY, [])
  if (!Array.isArray(docs) || docs.length === 0) {
    const seed = [welcomeDoc()]
    write(DOCS_KEY, seed)
    return seed
  }
  return docs
    .filter((d) => d && typeof d.id === 'string')
    .map((d) => ({ ...d, content: d.content ?? '', title: d.title || '未命名文档' }))
}

export function saveDocs(docs: Doc[]): boolean {
  return write(DOCS_KEY, docs)
}

export function loadSettings(): Settings {
  const stored = read<Partial<Settings>>(SETTINGS_KEY, {})
  return { ...defaultSettings, ...stored }
}

export function saveSettings(settings: Settings): boolean {
  return write(SETTINGS_KEY, settings)
}

export function loadActiveId(docs: Doc[]): string | null {
  const id = read<string | null>(ACTIVE_KEY, null)
  if (id && docs.some((d) => d.id === id)) return id
  return docs[0]?.id ?? null
}

export function saveActiveId(id: string | null): boolean {
  return write(ACTIVE_KEY, id)
}

export function exportData(docs: Doc[]) {
  const payload = {
    app: 'davinci',
    version: 1,
    exportedAt: new Date().toISOString(),
    docs,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `达芬奇备份-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}

export function importData(fileText: string): Doc[] {
  const parsed = JSON.parse(fileText) as { docs?: Doc[] }
  const docs = Array.isArray(parsed.docs) ? parsed.docs : Array.isArray(parsed) ? (parsed as Doc[]) : []
  if (!docs.length) throw new Error('备份文件中没有找到文档')
  return docs.map((d) => ({
    id: typeof d.id === 'string' ? d.id : uid(),
    title: d.title || '未命名文档',
    content: d.content ?? '',
    createdAt: d.createdAt ?? Date.now(),
    updatedAt: d.updatedAt ?? Date.now(),
    template: d.template,
  }))
}

/** 清空本应用写入的所有本地数据（文档、设置、当前文档、选材等） */
export function clearAll() {
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key && key.startsWith(KEY_PREFIX)) keys.push(key)
    }
    for (const key of keys) localStorage.removeItem(key)
  } catch (err) {
    console.warn('清空本地存储失败', err)
  }
}
