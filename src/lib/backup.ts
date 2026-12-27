/**
 * 工作室备份：全量导出 JSON（v2），导入时校验结构并明确覆盖/合并策略。
 * 备份里永远不含 apiKey —— 桌面端 Key 只活在内存里。
 */
import type { Settings } from './types'
import { defaultSettings } from './storage'
import { clearStore, getAll, getRecord, putRecords } from './studio/db'
import type { StoreName } from './studio/db'
import { notifyStudioChange } from './studio/bus'
import type {
  Batch,
  Chapter,
  ComplianceReport,
  HotSource,
  Topic,
  Work,
} from './studio/models'
import { SCHEMA_VERSION } from './studio/models'
import { defaultPref, loadPref, savePref } from './studio/pref'
import type { StudioPref } from './studio/pref'
import { readyRepo } from './studio/repo'

/** 备份文件格式版本：结构不兼容时才递增 */
export const BACKUP_SCHEMA_VERSION = 2

export type BackupData = {
  works: Work[]
  chapters: Chapter[]
  topics: Topic[]
  hotSources: HotSource[]
  reports: ComplianceReport[]
  batches: Batch[]
}

export const BACKUP_STORES: Array<Exclude<StoreName, 'jobs' | 'batchReports' | 'refTexts' | 'meta'>> = [
  'works',
  'chapters',
  'topics',
  'hotSources',
  'reports',
  'batches',
]

export type BackupSettings = Omit<Settings, 'apiKey'>

export type BackupFile = {
  app: 'davinci'
  schema: number
  dataVersion: number
  createdAt: string
  settings: BackupSettings
  pref: StudioPref
  data: BackupData
}

export type BackupCounts = Record<keyof BackupData, number>

export type ParseResult =
  | { ok: true; backup: BackupFile; counts: BackupCounts }
  | { ok: false; error: string }

function countData(data: BackupData): BackupCounts {
  return {
    works: data.works.length,
    chapters: data.chapters.length,
    topics: data.topics.length,
    hotSources: data.hotSources.length,
    reports: data.reports.length,
    batches: data.batches.length,
  }
}

/** 导出：显式剔除 apiKey，避免备份文件泄露密钥 */
export async function buildBackup(settings: Settings): Promise<BackupFile> {
  await readyRepo()
  const { apiKey: _ignored, ...safeSettings } = settings
  const [works, chapters, topics, hotSources, reports, batches] = await Promise.all([
    getAll<Work>('works'),
    getAll<Chapter>('chapters'),
    getAll<Topic>('topics'),
    getAll<HotSource>('hotSources'),
    getAll<ComplianceReport>('reports'),
    getAll<Batch>('batches'),
  ])
  return {
    app: 'davinci',
    schema: BACKUP_SCHEMA_VERSION,
    dataVersion: SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    settings: safeSettings,
    pref: loadPref(),
    data: { works, chapters, topics, hotSources, reports, batches },
  }
}

/** 备份默认文件名：达芬奇-备份-20261228-1030.json */
export function backupFileName(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `达芬奇-备份-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}.json`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeSettings(raw: unknown): BackupSettings {
  const source = isRecord(raw) ? raw : {}
  const pickString = (key: keyof BackupSettings, fallback: string) =>
    typeof source[key] === 'string' ? (source[key] as string) : fallback
  const pickNumber = (key: keyof BackupSettings, fallback: number) =>
    typeof source[key] === 'number' && Number.isFinite(source[key] as number)
      ? (source[key] as number)
      : fallback
  return {
    baseUrl: pickString('baseUrl', defaultSettings.baseUrl),
    model: pickString('model', defaultSettings.model),
    temperature: pickNumber('temperature', defaultSettings.temperature),
    maxTokens: pickNumber('maxTokens', defaultSettings.maxTokens),
    tokenParam: source.tokenParam === 'max_tokens' ? 'max_tokens' : 'max_completion_tokens',
    systemPrompt: pickString('systemPrompt', defaultSettings.systemPrompt),
    theme: source.theme === 'dark' ? 'dark' : 'light',
    useProxy: typeof source.useProxy === 'boolean' ? source.useProxy : defaultSettings.useProxy,
  }
}

function normalizePref(raw: unknown): StudioPref {
  if (!isRecord(raw)) return { ...defaultPref }
  return {
    exportIncludeAiDisclosure:
      typeof raw.exportIncludeAiDisclosure === 'boolean'
        ? raw.exportIncludeAiDisclosure
        : defaultPref.exportIncludeAiDisclosure,
    exportIncludeAiMetadata:
      typeof raw.exportIncludeAiMetadata === 'boolean'
        ? raw.exportIncludeAiMetadata
        : defaultPref.exportIncludeAiMetadata,
    exportOneSentencePerLine:
      typeof raw.exportOneSentencePerLine === 'boolean'
        ? raw.exportOneSentencePerLine
        : defaultPref.exportOneSentencePerLine,
    referenceTexts: Array.isArray(raw.referenceTexts)
      ? raw.referenceTexts.filter(
          (item): item is StudioPref['referenceTexts'][number] =>
            isRecord(item) && typeof item.text === 'string' && typeof item.id === 'string',
        )
      : [],
  }
}

function readStore<T>(data: Record<string, unknown>, store: keyof BackupData): T[] {
  const value = data[store]
  if (!Array.isArray(value)) throw new Error(`备份缺少 ${store} 列表`)
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id) {
      throw new Error(`备份的 ${store} 存在缺少 id 的记录`)
    }
  }
  return value as T[]
}

/** 解析并校验备份文本；结构不对就给出可读原因，绝不半途写入 */
export function parseBackup(text: string): ParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: '不是有效的 JSON 文件' }
  }
  if (!isRecord(raw)) return { ok: false, error: '备份内容不是对象' }
  if (raw.app !== 'davinci') return { ok: false, error: '不是达芬奇的备份文件' }
  if (typeof raw.schema !== 'number') return { ok: false, error: '备份缺少 schema 版本' }
  if (raw.schema > BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: `备份格式版本 ${raw.schema} 高于当前支持的 ${BACKUP_SCHEMA_VERSION}` }
  }
  if (raw.schema < BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: `备份格式版本 ${raw.schema} 过旧，请用旧版本打开或重新导出` }
  }
  const dataVersion = typeof raw.dataVersion === 'number' ? raw.dataVersion : 0
  if (dataVersion > SCHEMA_VERSION) {
    return {
      ok: false,
      error: `备份来自更新版本（数据版本 ${dataVersion} > 当前 ${SCHEMA_VERSION}）`,
    }
  }
  if (!isRecord(raw.data)) return { ok: false, error: '备份缺少 data 字段' }

  try {
    const data: BackupData = {
      works: readStore<Work>(raw.data, 'works'),
      chapters: readStore<Chapter>(raw.data, 'chapters'),
      topics: readStore<Topic>(raw.data, 'topics'),
      hotSources: readStore<HotSource>(raw.data, 'hotSources'),
      reports: readStore<ComplianceReport>(raw.data, 'reports'),
      batches: readStore<Batch>(raw.data, 'batches'),
    }
    return {
      ok: true,
      backup: {
        app: 'davinci',
        schema: BACKUP_SCHEMA_VERSION,
        dataVersion: Math.max(dataVersion, 1),
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
        settings: normalizeSettings(raw.settings),
        pref: normalizePref(raw.pref),
        data,
      },
      counts: countData(data),
    }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

function recordTime(record: unknown): number {
  if (!isRecord(record)) return 0
  for (const key of ['updatedAt', 'createdAt', 'capturedAt']) {
    const value = record[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return 0
}

export type ImportMode = 'replace' | 'merge'
export type ImportResult = {
  mode: ImportMode
  added: BackupCounts
  kept: BackupCounts
  settings: BackupSettings
  pref: StudioPref
}

/**
 * 写入备份数据：
 * - replace：清空现有作品/章节/选题/榜单/报告/批次后写入备份；
 * - merge：同 id 保留较新的一份（按 updatedAt/createdAt），其余追加。
 * apiKey 不从备份读取，恢复后仍沿用当前会话内的 Key。
 */
export async function importBackup(backup: BackupFile, mode: ImportMode): Promise<ImportResult> {
  await readyRepo()
  const added = { works: 0, chapters: 0, topics: 0, hotSources: 0, reports: 0, batches: 0 }
  const kept = { works: 0, chapters: 0, topics: 0, hotSources: 0, reports: 0, batches: 0 }

  for (const store of BACKUP_STORES) {
    const incoming = backup.data[store] as Array<{ id: string }>
    if (mode === 'replace') {
      await clearStore(store)
      await putRecords(store, incoming)
      added[store] = incoming.length
      continue
    }
    const fresh: Array<{ id: string }> = []
    for (const record of incoming) {
      const existing = await getRecord<Record<string, unknown>>(store, record.id)
      if (!existing) {
        fresh.push(record)
        continue
      }
      if (recordTime(record) > recordTime(existing)) {
        fresh.push(record)
      } else {
        kept[store] += 1
      }
    }
    await putRecords(store, fresh)
    added[store] = fresh.length
  }

  savePref(backup.pref)
  notifyStudioChange()
  return { mode, added, kept, settings: backup.settings, pref: backup.pref }
}

/** 统计备份内各表条数 */
export function backupCounts(backup: BackupFile): BackupCounts {
  return countData(backup.data)
}

/** 供 UI 描述备份内容 */
export function describeBackup(counts: BackupCounts): string {
  return [
    `${counts.works} 部作品`,
    `${counts.chapters} 节正文`,
    `${counts.topics} 张选题`,
    `${counts.hotSources} 份榜单`,
    `${counts.reports} 份报告`,
    `${counts.batches} 个批次`,
  ].join(' · ')
}
