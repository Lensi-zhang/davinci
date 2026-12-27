import type { GenerationJob, JobKind, JobSpecData } from '../models'

export type JobSpec = {
  kind: JobKind
  batchId?: string
  workId?: string
  chapterId?: string
  spec?: JobSpecData
  maxAttempts?: number
  /** 显式重生成时跳过幂等复用 */
  force?: boolean
}

export type JobRun = GenerationJob & {
  live?: { text: string; chars: number }
}

export type JobSnapshot = {
  jobs: JobRun[]
  running: number
  queued: number
  leader: boolean
  leaderHint: string
}

export const EMPTY_SNAPSHOT: JobSnapshot = {
  jobs: [],
  running: 0,
  queued: 0,
  leader: false,
  leaderHint: '',
}
