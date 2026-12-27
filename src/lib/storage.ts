import type { Settings } from './types'
import { isTauri } from './platform'

const SETTINGS_KEY = 'davinci.settings.v1'
const CLEANUP_KEY = 'davinci.cleanup.write-removed.v1'

/** 写作界面已移除，启动时一次性清理这些只属于旧长文功能的本地键 */
const LEGACY_WRITING_KEYS = [
  'davinci.docs.v1',
  'davinci.active.v1',
  'davinci.materials.v1',
  'davinci.templates.v1',
  'davinci.template.v1',
  'davinci.library.v1',
]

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

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch (err) {
    console.warn('本地存储写入失败', err)
    return false
  }
}

export function loadSettings(): Settings {
  const stored = read<Partial<Settings>>(SETTINGS_KEY, {})
  const merged = { ...defaultSettings, ...stored }
  // 桌面端 API Key 只存在于内存与 IPC，不读取也不写回本地磁盘
  return isTauri ? { ...merged, apiKey: '' } : merged
}

export function saveSettings(settings: Settings): boolean {
  const next = isTauri ? { ...settings, apiKey: '' } : settings
  return write(SETTINGS_KEY, next)
}

/**
 * 启动时执行一次：删除旧写作页留下的文档、当前文档、选材与模板数据。
 * 只清明确属于长文写作的键，保留设置、主题与工作室 IndexedDB 数据。
 */
export function purgeLegacyWritingData(): string[] {
  const removed: string[] = []
  try {
    if (localStorage.getItem(CLEANUP_KEY) === 'done') return removed
    for (const key of LEGACY_WRITING_KEYS) {
      if (localStorage.getItem(key) === null) continue
      localStorage.removeItem(key)
      removed.push(key)
    }
    localStorage.setItem(CLEANUP_KEY, 'done')
  } catch (err) {
    console.warn('清理旧写作数据失败', err)
  }
  return removed
}
