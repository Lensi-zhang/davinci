import { classifyError } from '../../ai'
import type { Settings } from '../../types'
import { uid } from '../../text'
import { notifyStudioChange } from '../bus'
import { DEFAULT_MAX_ATTEMPTS, type GenerationJob, type Usage } from '../models'
import { repo } from '../repo'
import { executeJob } from './runner'
import { EMPTY_SNAPSHOT, type JobRun, type JobSnapshot, type JobSpec } from './types'

const MAX_SNAPSHOT_JOBS = 40
const BACKOFF_MS = [1000, 3000, 9000]
/** 全局并发 2，满足批量生产「并发 2」；同一作品的章节仍串行（见 drain） */
const CONCURRENCY = 2
const LOCK_NAME = 'davinci-jobs'

type Progress = { charsDone: number; charsTarget: number; stage: string }

/**
 * 模块级任务队列单例：
 * - 用 useSyncExternalStore 暴露快照，组件卸载不影响执行
 * - navigator.locks 选主，多标签页只有一个在执行
 * - 任务持久化在 IndexedDB，刷新后 running → interrupted，可续跑
 */
class JobQueue {
  private all = new Map<string, GenerationJob>()
  private live = new Map<string, { text: string; chars: number }>()
  private controllers = new Map<string, AbortController>()
  private retryAt = new Map<string, number>()
  private listeners = new Set<() => void>()

  private settings: Settings | null = null
  private leader = false
  private leaderHint = ''
  private lockRequested = false
  private leadershipTimer: number | null = null

  private snapshot: JobSnapshot = EMPTY_SNAPSHOT
  private emitScheduled = false
  private pumpScheduled = false
  private initPromise: Promise<void> | null = null

  configure(settings: Settings): void {
    this.settings = settings
    if (this.leader) this.pump()
  }

  getSettings(): Settings | null {
    return this.settings
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): JobSnapshot => this.snapshot

  init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.bootstrap().catch((err) => {
        this.initPromise = null
        throw err
      })
    }
    return this.initPromise
  }

  private async bootstrap(): Promise<void> {
    const stored = await repo.listJobs({ limit: 200 })
    for (const job of stored) {
      if (job.status === 'running') {
        const interrupted: GenerationJob = { ...job, status: 'interrupted' }
        await repo.putJob(interrupted)
        this.all.set(interrupted.id, interrupted)
      } else {
        this.all.set(job.id, job)
      }
    }
    this.emit()
    this.acquireLeadership()
  }

  /** 多标签页选主：抢到锁的标签页负责执行任务 */
  private acquireLeadership(): void {
    if (this.leader || this.lockRequested) return
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
    if (!locks?.request) {
      this.leader = true
      this.leaderHint = ''
      this.emit()
      this.pump()
      return
    }

    this.lockRequested = true
    locks
      .request(LOCK_NAME, { ifAvailable: true }, (lock) => {
        this.lockRequested = false
        if (!lock) {
          this.leader = false
          this.leaderHint = '任务由其他标签页执行'
          this.emit()
          this.scheduleLeadershipRetry()
          return
        }
        this.leader = true
        this.leaderHint = ''
        this.emit()
        this.pump()
        // 持有锁直到页面关闭
        return new Promise<void>(() => {})
      })
      .catch(() => {
        this.lockRequested = false
        this.leader = true
        this.emit()
        this.pump()
      })
  }

  private scheduleLeadershipRetry(): void {
    if (this.leadershipTimer !== null) return
    this.leadershipTimer = setInterval(() => {
      if (this.leader) {
        clearInterval(this.leadershipTimer ?? undefined)
        this.leadershipTimer = null
        return
      }
      if (this.queuedList().length) this.acquireLeadership()
    }, 4000)
  }

  private queuedList(): GenerationJob[] {
    return [...this.all.values()]
      .filter((job) => job.status === 'queued')
      .sort((a, b) => a.createdAt - b.createdAt)
  }

  private runningCount(): number {
    return [...this.all.values()].filter((job) => job.status === 'running').length
  }

  private emit(): void {
    if (this.emitScheduled) return
    this.emitScheduled = true
    queueMicrotask(() => {
      this.emitScheduled = false
      const jobs: JobRun[] = [...this.all.values()]
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, MAX_SNAPSHOT_JOBS)
        .map((job) => ({ ...job, live: this.live.get(job.id) }))
      this.snapshot = {
        jobs,
        running: this.runningCount(),
        queued: this.queuedList().length,
        leader: this.leader,
        leaderHint: this.leaderHint,
      }
      for (const listener of this.listeners) listener()
    })
  }

  private pump(): void {
    if (!this.leader || this.pumpScheduled) return
    this.pumpScheduled = true
    setTimeout(() => {
      this.pumpScheduled = false
      void this.drain()
    }, 0)
  }

  private async drain(): Promise<void> {
    while (this.leader) {
      if (this.runningCount() >= CONCURRENCY) return
      const now = Date.now()
      const busyWorks = new Set(
        [...this.all.values()]
          .filter((job) => job.status === 'running' && job.workId)
          .map((job) => job.workId as string),
      )
      // 同一作品的多个章节必须串行，避免故事状态并发写回互相覆盖
      const next = this.queuedList().find(
        (job) =>
          (this.retryAt.get(job.id) ?? 0) <= now && (!job.workId || !busyWorks.has(job.workId)),
      )
      if (!next) return
      await this.execute(next)
    }
  }

  private async execute(job: GenerationJob): Promise<void> {
    const attempt = job.attempts + 1
    const running: GenerationJob = {
      ...job,
      status: 'running',
      attempts: attempt,
      startedAt: job.startedAt ?? Date.now(),
      finishedAt: undefined,
      error: undefined,
    }
    this.all.set(running.id, running)
    this.live.set(running.id, { text: '', chars: 0 })
    this.emit()
    await repo.putJob(running)

    const controller = new AbortController()
    this.controllers.set(running.id, controller)

    try {
      const settings = this.settings
      if (!settings?.apiKey?.trim()) throw new Error('未配置 API Key，请先在设置里填写模型信息。')

      const outcome = await executeJob(running, {
        settings,
        signal: controller.signal,
        onProgress: (progress: Progress) => this.updateProgress(running.id, progress),
        onDelta: (text, chars) => {
          this.live.set(running.id, { text, chars })
          this.emit()
        },
      })

      const succeeded: GenerationJob = {
        ...running,
        status: 'succeeded',
        finishedAt: Date.now(),
        usage: outcome.usage,
        progress: undefined,
      }
      this.all.set(succeeded.id, succeeded)
      this.live.delete(succeeded.id)
      this.retryAt.delete(succeeded.id)
      await repo.putJob(succeeded)
      notifyStudioChange()
    } catch (err) {
      const classified = classifyError(err)
      const aborted = controller.signal.aborted
      const retriable = !aborted && classified.retriable && attempt < running.maxAttempts
      const message = (err as Error)?.message || '任务执行失败'

      if (retriable) {
        const delay = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]
        const queued: GenerationJob = {
          ...running,
          status: 'queued',
          error: { code: classified.code, message, retriable: true },
        }
        this.all.set(queued.id, queued)
        this.retryAt.set(queued.id, Date.now() + delay)
        await repo.putJob(queued)
        setTimeout(() => this.pump(), delay + 50)
      } else {
        const finished: GenerationJob = {
          ...running,
          status: aborted ? 'canceled' : 'failed',
          finishedAt: Date.now(),
          error: aborted ? undefined : { code: classified.code, message, retriable: classified.retriable },
        }
        this.all.set(finished.id, finished)
        await repo.putJob(finished)
        notifyStudioChange()
      }
    } finally {
      this.controllers.delete(running.id)
      this.live.delete(running.id)
      this.emit()
      this.pump()
    }
  }

  private updateProgress(jobId: string, progress: Progress): void {
    const job = this.all.get(jobId)
    if (!job) return
    this.all.set(jobId, { ...job, progress })
    this.emit()
  }

  /** 入队；相同 work/chapter 已成功且非 force 时直接复用，避免重复计费 */
  async enqueue(spec: JobSpec): Promise<string> {
    await this.init()

    if (!spec.force) {
      const existing = [...this.all.values()].find(
        (job) =>
          job.status === 'succeeded' &&
          job.kind === spec.kind &&
          job.workId === spec.workId &&
          job.chapterId === spec.chapterId &&
          (job.spec.beatIndex ?? 0) === (spec.spec?.beatIndex ?? 0) &&
          // 批次任务只在同一批次内复用，避免把其他批次（或手动流程）的任务当成已完成
          (job.batchId ?? '') === (spec.batchId ?? ''),
      )
      if (existing) return existing.id
    }

    const job: GenerationJob = {
      id: uid('job'),
      kind: spec.kind,
      batchId: spec.batchId,
      workId: spec.workId,
      chapterId: spec.chapterId,
      spec: spec.spec ?? {},
      status: 'queued',
      attempts: 0,
      maxAttempts: spec.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
      createdAt: Date.now(),
    }
    this.all.set(job.id, job)
    await repo.putJob(job)
    this.emit()
    this.acquireLeadership()
    this.pump()
    return job.id
  }

  cancel(jobId: string): void {
    this.controllers.get(jobId)?.abort()
    const job = this.all.get(jobId)
    if (!job) return
    if (job.status === 'queued' || job.status === 'running' || job.status === 'interrupted') {
      const canceled: GenerationJob = { ...job, status: 'canceled', finishedAt: Date.now() }
      this.all.set(jobId, canceled)
      this.live.delete(jobId)
      void repo.putJob(canceled)
      this.emit()
      notifyStudioChange()
    }
  }

  cancelBatch(batchId: string): void {
    for (const job of [...this.all.values()]) {
      if (job.batchId === batchId) this.cancel(job.id)
    }
  }

  async retry(jobId: string): Promise<void> {
    await this.init()
    const job = this.all.get(jobId)
    if (!job) return
    const queued: GenerationJob = {
      ...job,
      status: 'queued',
      attempts: 0,
      error: undefined,
      finishedAt: undefined,
      startedAt: undefined,
    }
    this.retryAt.delete(jobId)
    this.all.set(jobId, queued)
    await repo.putJob(queued)
    this.emit()
    this.acquireLeadership()
    this.pump()
  }

  /** 刷新后把 interrupted 的任务重新排队（不重复已完成的段落） */
  async resumeInterrupted(): Promise<number> {
    await this.init()
    const interrupted = [...this.all.values()].filter((job) => job.status === 'interrupted')
    for (const job of interrupted) {
      const queued: GenerationJob = { ...job, status: 'queued', attempts: 0, error: undefined }
      this.all.set(job.id, queued)
      await repo.putJob(queued)
    }
    if (interrupted.length) {
      this.emit()
      this.pump()
    }
    return interrupted.length
  }

  /** 任务结果里拿 usage（导出/成本展示用） */
  usageOf(jobId: string): Usage | undefined {
    return this.all.get(jobId)?.usage
  }

  /** 批量编排只在取得执行权的标签页里排程，避免多标签页重复建任务 */
  isLeader(): boolean {
    return this.leader
  }
}

export const jobs = new JobQueue()
