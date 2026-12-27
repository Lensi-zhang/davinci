import { uid } from '../../text'
import { notifyStudioChange, subscribeStudioChange } from '../bus'
import { loadRulepack } from '../compliance/rulepack'
import { estimateCostYuan, sumUsage } from '../cost'
import { jobs } from '../jobs/queue'
import {
  BATCH_ITEM_STATUS_LABEL,
  DEFAULT_STORY_CONTEXT_PLAN,
  createWork,
  planLength,
  type Batch,
  type BatchItem,
  type BatchReport,
  type BatchReportItem,
  type GenerationJob,
  type PriceEntry,
  type Topic,
  type Usage,
} from '../models'
import { repo } from '../repo'

/** 自动选题最多补几轮，避免选题池不足时无限调用模型 */
const MAX_TOPIC_ROUNDS = 5
const TICK_MS = 900

export type CreateBatchInput = {
  name: string
  hotSourceId?: string
  category: string
  autoTopics: boolean
  topicIds: string[]
  workCount: number
  styleId: string
  lengthTarget: number
  price?: PriceEntry
  costLimitYuan?: number
}

function clampCount(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(Number(value) || min)))
}

function isActive(job: GenerationJob): boolean {
  return job.status === 'queued' || job.status === 'running' || job.status === 'interrupted'
}

function jobStage(job: GenerationJob): string {
  if (job.kind === 'topic') return '生成选题卡'
  if (job.kind === 'outline') return '生成大纲'
  if (job.kind === 'compliance') return job.progress?.stage || '合规校对'
  if (job.kind === 'segment') return job.progress?.stage || `撰写第 ${job.spec.beatIndex ?? '?'} 节`
  return job.progress?.stage || '处理中'
}

function emptyUsage(): Usage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimated: true }
}

/** 创建批次：立即固化条目与配置，执行由编排循环推进 */
export async function createBatch(input: CreateBatchInput): Promise<Batch> {
  const workCount = clampCount(input.workCount, 1, 10)
  const plan = planLength(input.lengthTarget)
  const topics: Topic[] = []
  if (!input.autoTopics) {
    for (const id of input.topicIds) {
      const topic = await repo.getTopic(id)
      if (topic) topics.push(topic)
    }
    if (!topics.length) throw new Error('请至少选择一个已有选题')
  }

  const now = Date.now()
  const items: BatchItem[] = Array.from({ length: workCount }, (_, index) => {
    const topic = topics.length ? topics[index % topics.length] : null
    return {
      id: uid('bitem'),
      topicId: topic?.id,
      title: topic ? topic.titleCandidates[0] || topic.title : `待生成选题 ${index + 1}`,
      status: 'queued',
      stage: input.autoTopics ? '等待选题卡' : '排队',
      chaptersDone: 0,
      chaptersTotal: plan.segments,
      words: 0,
      updatedAt: now,
    }
  })

  const price =
    input.price && input.price.inPerMillion > 0 && input.price.outPerMillion > 0
      ? { ...input.price, currency: 'CNY' as const }
      : undefined
  const costLimit =
    typeof input.costLimitYuan === 'number' && input.costLimitYuan > 0 && price
      ? input.costLimitYuan
      : undefined

  const batch: Batch = {
    id: uid('batch'),
    name: input.name.trim() || `批量短篇-${new Date(now).toLocaleString()}`,
    hotSourceId: input.hotSourceId,
    category: input.category,
    autoTopics: input.autoTopics,
    topicIds: topics.map((topic) => topic.id),
    workCount,
    styleId: input.styleId,
    lengthTarget: plan.total,
    concurrency: 2,
    status: 'running',
    costLimitYuan: costLimit,
    price,
    items,
    usage: emptyUsage(),
    costYuan: 0,
    topicRounds: 0,
    createdAt: now,
    updatedAt: now,
  }
  await repo.putBatch(batch)
  notifyStudioChange()
  scheduleTick(60)
  return batch
}

export async function pauseBatch(batchId: string, reason: Batch['pausedReason'] = 'manual'): Promise<void> {
  const batch = await repo.getBatch(batchId)
  if (!batch || batch.status !== 'running') return
  const batchJobs = await repo.listJobs({ batchId })
  for (const job of batchJobs) {
    if (job.status === 'queued') jobs.cancel(job.id)
  }
  await repo.saveBatch({ ...batch, status: 'paused', pausedReason: reason, updatedAt: Date.now() })
  notifyStudioChange()
}

export async function resumeBatch(batchId: string): Promise<void> {
  const batch = await repo.getBatch(batchId)
  if (!batch || batch.status !== 'paused') return
  await repo.saveBatch({
    ...batch,
    status: 'running',
    pausedReason: undefined,
    // 成本上限触发后用户选择继续：本次不再自动暂停，避免立刻反复暂停
    costLimitBypassed: batch.pausedReason === 'cost_limit' ? true : batch.costLimitBypassed,
    updatedAt: Date.now(),
  })
  notifyStudioChange()
  scheduleTick(60)
}

export async function cancelBatch(batchId: string): Promise<void> {
  const batch = await repo.getBatch(batchId)
  if (!batch || batch.status === 'canceled' || batch.status === 'done') return
  const batchJobs = await repo.listJobs({ batchId })
  for (const job of batchJobs) {
    if (isActive(job)) jobs.cancel(job.id)
  }
  await repo.saveBatch({ ...batch, status: 'canceled', pausedReason: undefined, updatedAt: Date.now() })
  notifyStudioChange()
}

/**
 * 单篇局部重跑：优先复用该篇已失败的任务（不新建任务），
 * 编排循环随后只补缺失范围（大纲 / 空章节 / 合规报告），已完成内容不动。
 */
export async function retryBatchItem(batchId: string, itemId: string): Promise<void> {
  const batch = await repo.getBatch(batchId)
  const item = batch?.items.find((entry) => entry.id === itemId)
  if (!batch || !item) return

  let retried = false
  if (item.workId) {
    const workJobs = await repo.listJobs({ batchId })
    const failed = workJobs.filter((job) => job.workId === item.workId && job.status === 'failed')
    for (const job of failed) {
      await jobs.retry(job.id)
      retried = true
    }
  }

  const items = batch.items.map((entry) =>
    entry.id === itemId
      ? {
          ...entry,
          status: 'generating' as const,
          stage: retried ? '重试中' : '重新排队',
          error: undefined,
          updatedAt: Date.now(),
        }
      : entry,
  )
  await repo.saveBatch({
    ...batch,
    items,
    status: 'running',
    pausedReason: undefined,
    updatedAt: Date.now(),
  })
  notifyStudioChange()
  scheduleTick(60)
}

// ---------------- 编排循环 ----------------

let started = false
let timer: number | null = null
let ticking = false
let lastTickAt = 0

export function startBatchRunner(): void {
  if (started || typeof window === 'undefined') return
  started = true
  subscribeStudioChange(() => scheduleTick(200))
  scheduleTick(400)
}

function scheduleTick(delay: number): void {
  if (typeof window === 'undefined') return
  if (timer !== null) return
  const since = Date.now() - lastTickAt
  const wait = Math.max(delay, TICK_MS - since, 0)
  timer = window.setTimeout(() => {
    timer = null
    void tick()
  }, wait)
}

async function tick(): Promise<void> {
  if (ticking) return
  ticking = true
  lastTickAt = Date.now()
  let keepTicking = false
  try {
    const batches = await repo.listBatches()
    keepTicking = batches.some((batch) => batch.status === 'running')
    if (!jobs.isLeader()) return
    for (const batch of batches) {
      if (batch.status !== 'running' && batch.status !== 'paused') continue
      await advanceBatch(batch)
    }
  } catch (err) {
    console.warn('批量编排执行失败', err)
    keepTicking = true
  } finally {
    ticking = false
    if (keepTicking) scheduleTick(TICK_MS)
  }
}

function sameBatch(a: Batch, b: Batch): boolean {
  return (
    a.status === b.status &&
    a.pausedReason === b.pausedReason &&
    a.topicRounds === b.topicRounds &&
    JSON.stringify(a.items) === JSON.stringify(b.items) &&
    (a.usage.totalTokens ?? 0) === (b.usage.totalTokens ?? 0) &&
    a.costYuan === b.costYuan
  )
}

async function persist(original: Batch, next: Batch): Promise<void> {
  if (sameBatch(original, next)) return
  await repo.saveBatch({ ...next, updatedAt: Date.now() })
  notifyStudioChange()
}

async function advanceBatch(original: Batch): Promise<void> {
  const batchJobs = await repo.listJobs({ batchId: original.id })
  const usage = sumUsage(batchJobs.map((job) => job.usage))
  const costYuan = estimateCostYuan(usage, original.price) ?? 0
  let batch: Batch = { ...original, usage, costYuan }

  // 暂停中只刷新成本与用量，不排新任务
  if (batch.status === 'paused') {
    await persist(original, batch)
    return
  }

  // 成本阈值：达到上限自动暂停，并取消尚未开始的任务
  if (
    typeof batch.costLimitYuan === 'number' &&
    batch.price &&
    !batch.costLimitBypassed &&
    costYuan >= batch.costLimitYuan
  ) {
    for (const job of batchJobs) {
      if (job.status === 'queued') jobs.cancel(job.id)
    }
    batch = { ...batch, status: 'paused', pausedReason: 'cost_limit' }
    await persist(original, batch)
    notifyStudioChange()
    return
  }

  const active = batchJobs.filter(isActive)
  let slots = Math.max(0, batch.concurrency - active.length)
  let enqueued = 0

  // 先把已生成的选题卡分配给还没有选题的条目（避免重复再叫一次选题任务）
  if (batch.autoTopics) {
    const pending = batch.items.filter(
      (item) => !item.workId && !item.topicId && item.status !== 'failed' && item.status !== 'done',
    )
    if (pending.length) {
      const assigned = new Set(batch.items.map((item) => item.topicId).filter(Boolean))
      const pool = (await repo.listTopics())
        .filter((topic) => topic.origin === 'ai' && topic.status !== 'used')
        .filter((topic) => topic.createdAt >= batch.createdAt - 2000)
        .filter((topic) => (batch.hotSourceId ? topic.heatSourceId === batch.hotSourceId : true))
        .filter((topic) => !assigned.has(topic.id))
        .sort((a, b) => a.createdAt - b.createdAt)
      const take = new Map<string, Topic>()
      pending.forEach((item, index) => {
        const topic = pool[index]
        if (topic) take.set(item.id, topic)
      })
      if (take.size) {
        batch = {
          ...batch,
          items: batch.items.map((item) => {
            const topic = take.get(item.id)
            if (!topic) return item
            return {
              ...item,
              topicId: topic.id,
              title: topic.titleCandidates[0] || topic.title,
              stage: '创建作品',
              updatedAt: Date.now(),
            }
          }),
        }
      }
    }
  }

  // 分配后仍有条目没有选题时，才补一轮选题卡；轮次上限防止无限调用模型
  const unassigned = batch.items.filter(
    (item) => !item.workId && !item.topicId && item.status !== 'failed' && item.status !== 'done',
  )
  if (batch.autoTopics && unassigned.length && slots > 0) {
    const topicBusy = active.some((job) => job.kind === 'topic')
    if (!topicBusy) {
      const rounds = batch.topicRounds ?? 0
      if (rounds >= MAX_TOPIC_ROUNDS) {
        batch = {
          ...batch,
          items: batch.items.map((item) =>
            unassigned.some((entry) => entry.id === item.id)
              ? {
                  ...item,
                  status: 'failed',
                  stage: '失败',
                  error: '选题卡生成不足，请手动指定已有选题',
                  updatedAt: Date.now(),
                }
              : item,
          ),
        }
      } else {
        await jobs.enqueue({
          kind: 'topic',
          batchId: batch.id,
          spec: {
            hotSourceId: batch.hotSourceId,
            category: batch.category,
            count: clampCount(unassigned.length, 3, 5),
            styleId: batch.styleId,
          },
        })
        batch = { ...batch, topicRounds: rounds + 1 }
        enqueued += 1
        slots -= 1
      }
    }
  }

  const items: BatchItem[] = []
  for (const item of batch.items) {
    if (item.status === 'done' || item.status === 'failed') {
      items.push(item)
      continue
    }

    const workJobs = item.workId ? batchJobs.filter((job) => job.workId === item.workId) : []
    const activeJob = workJobs.find(isActive)
    if (activeJob) {
      items.push({
        ...item,
        status: 'generating',
        stage: jobStage(activeJob),
        updatedAt: item.updatedAt,
      })
      continue
    }

    if (!item.workId) {
      if (!item.topicId) {
        items.push({ ...item, stage: '等待选题卡' })
        continue
      }
      const topic = await repo.getTopic(item.topicId)
      if (!topic) {
        items.push({
          ...item,
          status: 'failed',
          stage: '失败',
          error: '选题不存在或已被删除',
          updatedAt: Date.now(),
        })
        continue
      }
      const work = createWork({
        title: topic.titleCandidates[0] || topic.title,
        category: topic.category || batch.category,
        targetWords: batch.lengthTarget,
        styleId: batch.styleId,
        topicId: topic.id,
        tags: topic.tags,
        synopsis: topic.hook.slice(0, 300),
      })
      await repo.putWork(work)
      await repo.putTopic({ ...topic, status: 'used' })
      items.push({
        ...item,
        workId: work.id,
        title: work.title,
        status: 'generating',
        stage: '生成大纲',
        updatedAt: Date.now(),
      })
      continue
    }

    const work = await repo.getWork(item.workId)
    if (!work) {
      items.push({
        ...item,
        status: 'failed',
        stage: '失败',
        error: '作品不存在或已被删除',
        updatedAt: Date.now(),
      })
      continue
    }
    const chapters = await repo.listChapters(work.id)
    const doneChapters = chapters.filter((chapter) => chapter.content.trim()).length
    const words = chapters.reduce((sum, chapter) => sum + chapter.words, 0)
    const itemUsage = sumUsage(workJobs.map((job) => job.usage))
    const base = {
      ...item,
      chaptersDone: doneChapters,
      chaptersTotal: chapters.length || planLength(work.targetWords).segments,
      words,
      usage: itemUsage,
    }

    // 1) 大纲
    if (!work.outline.length || chapters.length === 0) {
      const failed = workJobs.find((job) => job.kind === 'outline' && job.status === 'failed')
      if (failed) {
        items.push({ ...base, status: 'failed', stage: '失败', error: failed.error?.message || '大纲生成失败', updatedAt: Date.now() })
        continue
      }
      if (slots <= 0) {
        items.push({ ...base, status: 'generating', stage: '排队：等待大纲' })
        continue
      }
      await jobs.enqueue({ kind: 'outline', batchId: batch.id, workId: work.id })
      slots -= 1
      enqueued += 1
      items.push({ ...base, status: 'generating', stage: '生成大纲' })
      continue
    }

    // 2) 正文：只补第一个空章节，同一篇串行
    const nextChapter = chapters.find((chapter) => !chapter.content.trim())
    if (nextChapter) {
      const failed = workJobs.find(
        (job) => job.kind === 'segment' && job.chapterId === nextChapter.id && job.status === 'failed',
      )
      if (failed) {
        items.push({ ...base, status: 'failed', stage: '失败', error: failed.error?.message || '正文生成失败', updatedAt: Date.now() })
        continue
      }
      if (slots <= 0) {
        items.push({ ...base, status: 'generating', stage: `排队：第 ${nextChapter.index} 节` })
        continue
      }
      const beat = work.outline.find((entry) => entry.index === nextChapter.index)
      await jobs.enqueue({
        kind: 'segment',
        batchId: batch.id,
        workId: work.id,
        chapterId: nextChapter.id,
        spec: {
          beatIndex: nextChapter.index,
          targetWords: beat?.targetWords,
          styleId: work.styleId,
          contextPlan: DEFAULT_STORY_CONTEXT_PLAN,
          storyStateVersion: work.storyState?.version,
        },
      })
      slots -= 1
      enqueued += 1
      items.push({
        ...base,
        status: 'generating',
        stage: `撰写第 ${nextChapter.index}/${chapters.length} 节`,
      })
      continue
    }

    // 3) 合规校对：批次内报告按 batchId 归属
    const report = await repo.latestReport(work.id)
    if (report && report.batchId === batch.id) {
      const reviewed = report.reviewer?.decision === 'accepted' || report.reviewer?.decision === 'waived'
      items.push({
        ...base,
        status: reviewed ? 'done' : 'reviewing',
        stage: reviewed ? BATCH_ITEM_STATUS_LABEL.done : BATCH_ITEM_STATUS_LABEL.reviewing,
        reportId: report.id,
        chaptersDone: chapters.length,
        chaptersTotal: chapters.length,
      })
      continue
    }
    const failed = workJobs.find((job) => job.kind === 'compliance' && job.status === 'failed')
    if (failed) {
      items.push({ ...base, status: 'failed', stage: '失败', error: failed.error?.message || '合规校对失败', updatedAt: Date.now() })
      continue
    }
    if (slots <= 0) {
      items.push({ ...base, status: 'generating', stage: '排队：合规校对' })
      continue
    }
    await jobs.enqueue({ kind: 'compliance', batchId: batch.id, workId: work.id, force: true })
    slots -= 1
    enqueued += 1
    items.push({ ...base, status: 'generating', stage: '合规校对' })
  }

  batch = { ...batch, items }

  const finished = batch.items.every(
    (item) => item.status === 'reviewing' || item.status === 'done' || item.status === 'failed',
  )
  if (finished && enqueued === 0) {
    batch = { ...batch, status: 'done' }
    await persist(original, batch)
    await archiveBatch(batch)
    return
  }

  await persist(original, batch)
}

/** 批次报告留档：规则包版本 + 生成参数 + 逐篇结论（同一批次覆盖更新） */
async function archiveBatch(batch: Batch): Promise<void> {
  const rulepack = loadRulepack()
  const items: BatchReportItem[] = []
  let model = ''
  for (const item of batch.items) {
    const report = item.workId ? await repo.latestReport(item.workId) : null
    if (!model && report?.model) model = report.model
    items.push({
      itemId: item.id,
      workId: item.workId,
      title: item.title,
      status: item.status,
      words: item.words,
      reportId: report?.id,
      overall: report?.overall,
      scores: report?.scores,
      reviewer: report?.reviewer,
    })
  }
  const archive: BatchReport = {
    id: `batchreport_${batch.id}`,
    batchId: batch.id,
    name: batch.name,
    rulepackVersion: rulepack.version,
    params: {
      category: batch.category,
      styleId: batch.styleId,
      lengthTarget: batch.lengthTarget,
      workCount: batch.workCount,
      concurrency: batch.concurrency,
      model,
      price: batch.price,
      costLimitYuan: batch.costLimitYuan,
    },
    items,
    usage: batch.usage,
    costYuan: batch.costYuan,
    createdAt: Date.now(),
  }
  await repo.putBatchReport(archive)
  notifyStudioChange()
}
