import {
  assertSchema,
  deleteRecord,
  deleteRecords,
  getAll,
  getAllByIndex,
  getRecord,
  putRecord,
  putRecords,
} from './db'
import type {
  Batch,
  BatchReport,
  Chapter,
  ComplianceReport,
  GenerationJob,
  HotSource,
  JobStatus,
  ReferenceDoc,
  Topic,
  Work,
  WorkStatus,
} from './models'
import { AI_EXPLICIT_TEXT, countWords, createAiLabel } from './models'

export type WorkQuery = { keyword?: string; status?: WorkStatus; limit?: number }

/** 旧数据只有三态 aiDisclosure，读取时补成显式 + 隐式 + 记录的新结构 */
function normalizeWork(work: Work): Work {
  if (work.aiLabel) return work
  const legacy = work.aiDisclosure ?? 'undeclared'
  const label = createAiLabel()
  if (legacy !== 'undeclared') {
    label.explicit = {
      enabled: true,
      text: legacy === 'partial' ? '本文部分内容由 AI 生成，经人工审校。' : AI_EXPLICIT_TEXT,
      position: 'end',
    }
  }
  return { ...work, aiLabel: label }
}

let ready: Promise<void> | null = null

/** 首次访问前校验 schema；失败会抛 StorageError */
export function readyRepo(): Promise<void> {
  if (!ready) {
    ready = assertSchema().catch((err) => {
      ready = null
      throw err
    })
  }
  return ready
}

async function withReady<T>(fn: () => Promise<T>): Promise<T> {
  await readyRepo()
  return fn()
}

function sortByIndex(chapters: Chapter[]): Chapter[] {
  return [...chapters].sort((a, b) => a.index - b.index)
}

export const repo = {
  // ---------- 作品 ----------
  listWorks(query: WorkQuery = {}): Promise<Work[]> {
    return withReady(async () => {
      const all = (await getAll<Work>('works')).map(normalizeWork)
      const keyword = query.keyword?.trim().toLowerCase() ?? ''
      const list = all.filter((work) => {
        if (query.status && work.status !== query.status) return false
        if (!keyword) return true
        return (
          work.title.toLowerCase().includes(keyword) ||
          work.synopsis.toLowerCase().includes(keyword) ||
          work.category.toLowerCase().includes(keyword)
        )
      })
      list.sort((a, b) => b.updatedAt - a.updatedAt)
      return typeof query.limit === 'number' ? list.slice(0, query.limit) : list
    })
  },

  getWork(id: string): Promise<Work | null> {
    return withReady(async () => {
      const work = await getRecord<Work>('works', id)
      return work ? normalizeWork(work) : null
    })
  },

  putWork(work: Work): Promise<void> {
    const normalized = { ...work, aiLabel: work.aiLabel ?? createAiLabel() }
    return withReady(() => putRecord('works', { ...normalized, updatedAt: Date.now() }))
  },

  async deleteWork(id: string): Promise<void> {
    await readyRepo()
    const [chapters, reports] = await Promise.all([
      getAllByIndex<Chapter>('chapters', 'workId', id),
      getAllByIndex<ComplianceReport>('reports', 'workId', id),
    ])
    await deleteRecords(
      'chapters',
      chapters.map((chapter) => chapter.id),
    )
    await deleteRecords(
      'reports',
      reports.map((report) => report.id),
    )
    await deleteRecord('works', id)
  },

  // ---------- 章节 ----------
  async listChapters(workId: string): Promise<Chapter[]> {
    await readyRepo()
    return sortByIndex(await getAllByIndex<Chapter>('chapters', 'workId', workId))
  },

  async getChapter(id: string): Promise<Chapter | null> {
    await readyRepo()
    return getRecord<Chapter>('chapters', id)
  },

  putChapter(chapter: Chapter): Promise<void> {
    const normalized = { ...chapter, words: countWords(chapter.content), updatedAt: Date.now() }
    return withReady(() => putRecord('chapters', normalized))
  },

  putChapters(chapters: Chapter[]): Promise<void> {
    const normalized = chapters.map((chapter) => ({
      ...chapter,
      words: countWords(chapter.content),
      updatedAt: Date.now(),
    }))
    return withReady(() => putRecords('chapters', normalized))
  },

  async deleteChapters(ids: string[]): Promise<void> {
    await readyRepo()
    await deleteRecords('chapters', ids)
  },

  /** 重算作品冗余字数缓存 */
  async recalcWorkWords(workId: string): Promise<Work | null> {
    const work = await repo.getWork(workId)
    if (!work) return null
    const chapters = await repo.listChapters(workId)
    const actualWords = chapters.reduce((sum, chapter) => sum + chapter.words, 0)
    const next: Work = {
      ...work,
      actualWords,
      status: work.status === 'idea' && actualWords > 0 ? 'drafting' : work.status,
    }
    await repo.putWork(next)
    return next
  },

  // ---------- 选题与热点 ----------
  listTopics(filter: { status?: Topic['status'] } = {}): Promise<Topic[]> {
    return withReady(async () => {
      const all = await getAll<Topic>('topics')
      const list = filter.status ? all.filter((topic) => topic.status === filter.status) : all
      return list.sort((a, b) => b.createdAt - a.createdAt)
    })
  },

  getTopic(id: string): Promise<Topic | null> {
    return withReady(() => getRecord<Topic>('topics', id))
  },

  putTopic(topic: Topic): Promise<void> {
    return withReady(() => putRecord('topics', topic))
  },

  listHotSources(): Promise<HotSource[]> {
    return withReady(async () => {
      const all = await getAll<HotSource>('hotSources')
      return all.sort((a, b) => b.capturedAt - a.capturedAt)
    })
  },

  getHotSource(id: string): Promise<HotSource | null> {
    return withReady(() => getRecord<HotSource>('hotSources', id))
  },

  putHotSource(source: HotSource): Promise<void> {
    return withReady(() => putRecord('hotSources', source))
  },

  // ---------- 任务与批次 ----------
  putJob(job: GenerationJob): Promise<void> {
    return withReady(() => putRecord('jobs', job))
  },

  async listJobs(filter: { batchId?: string; status?: JobStatus; limit?: number } = {}): Promise<
    GenerationJob[]
  > {
    await readyRepo()
    const all = filter.batchId
      ? await getAllByIndex<GenerationJob>('jobs', 'batchId', filter.batchId)
      : await getAll<GenerationJob>('jobs')
    const list = filter.status ? all.filter((job) => job.status === filter.status) : all
    list.sort((a, b) => a.createdAt - b.createdAt)
    return typeof filter.limit === 'number' ? list.slice(-filter.limit) : list
  },

  putBatch(batch: Batch): Promise<void> {
    return withReady(() =>
      putRecord('batches', { ...batch, items: batch.items ?? [], updatedAt: Date.now() }),
    )
  },

  /** 写回批次时保留调用方给的 updatedAt，避免每次 tick 都被刷新 */
  saveBatch(batch: Batch): Promise<void> {
    return withReady(() => putRecord('batches', batch))
  },

  getBatch(id: string): Promise<Batch | null> {
    return withReady(async () => {
      const batch = await getRecord<Batch>('batches', id)
      return batch ? { ...batch, items: batch.items ?? [] } : null
    })
  },

  listBatches(): Promise<Batch[]> {
    return withReady(async () => {
      const all = await getAll<Batch>('batches')
      return all
        .map((batch) => ({ ...batch, items: batch.items ?? [] }))
        .sort((a, b) => b.createdAt - a.createdAt)
    })
  },

  // ---------- 批次报告留档 ----------
  putBatchReport(report: BatchReport): Promise<void> {
    return withReady(() => putRecord('batchReports', report))
  },

  async listBatchReports(batchId?: string): Promise<BatchReport[]> {
    await readyRepo()
    const all = batchId
      ? await getAllByIndex<BatchReport>('batchReports', 'batchId', batchId)
      : await getAll<BatchReport>('batchReports')
    return all.sort((a, b) => b.createdAt - a.createdAt)
  },

  // ---------- 相似度参考库 ----------
  async listReferences(): Promise<ReferenceDoc[]> {
    await readyRepo()
    const all = await getAll<ReferenceDoc>('refTexts')
    return all.sort((a, b) => b.addedAt - a.addedAt)
  },

  putReference(doc: ReferenceDoc): Promise<void> {
    return withReady(() => putRecord('refTexts', doc))
  },

  deleteReference(id: string): Promise<void> {
    return withReady(() => deleteRecord('refTexts', id))
  },

  // ---------- 报告 ----------
  addReport(report: ComplianceReport): Promise<void> {
    return withReady(() => putRecord('reports', report))
  },

  getReport(id: string): Promise<ComplianceReport | null> {
    return withReady(() => getRecord<ComplianceReport>('reports', id))
  },

  async latestReport(workId: string): Promise<ComplianceReport | null> {
    await readyRepo()
    const reports = await getAllByIndex<ComplianceReport>('reports', 'workId', workId)
    reports.sort((a, b) => b.createdAt - a.createdAt)
    return reports[0] ?? null
  },

  async listReports(workId: string): Promise<ComplianceReport[]> {
    await readyRepo()
    const reports = await getAllByIndex<ComplianceReport>('reports', 'workId', workId)
    return reports.sort((a, b) => b.createdAt - a.createdAt)
  },

  async pruneReports(workId: string, keep: number): Promise<void> {
    await readyRepo()
    const reports = await getAllByIndex<ComplianceReport>('reports', 'workId', workId)
    reports.sort((a, b) => b.createdAt - a.createdAt)
    const stale = reports.slice(Math.max(keep, 1))
    await deleteRecords(
      'reports',
      stale.map((report) => report.id),
    )
  },

  // ---------- 元数据 ----------
  getMeta<T>(key: string): Promise<T | null> {
    return withReady(async () => {
      const record = await getRecord<{ key: string; value: T }>('meta', key)
      return record ? record.value : null
    })
  },

  setMeta<T>(key: string, value: T): Promise<void> {
    return withReady(() => putRecord('meta', { key, value, updatedAt: Date.now() }))
  },
}
