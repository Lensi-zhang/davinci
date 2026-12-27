/** 番茄短篇生成与合规校对的领域模型（P0 地基，无 React / DOM 依赖） */
import { countChars, uid } from '../text'

export const SCHEMA_VERSION = 1

/** 单段正文的目标字数区间：受 maxTokens=2048 与中文单次输出量约束 */
export const SEGMENT_MIN_WORDS = 900
export const SEGMENT_MAX_WORDS = 1200

/** 章节过短阈值（合规本地规则） */
export const CHAPTER_MIN_WORDS = 300

/** 总字数相对目标值的允许偏差 */
export const TARGET_TOLERANCE = 0.2

/** 任务默认尝试次数：首次 + 1 次重试 */
export const DEFAULT_MAX_ATTEMPTS = 2

export type WorkStatus = 'idea' | 'drafting' | 'review' | 'ready'

export type OutlineBeat = {
  index: number
  title: string
  summary: string
  targetWords: number
}

export type Work = {
  id: string
  title: string
  penName?: string
  category: string
  tags: string[]
  synopsis: string
  targetWords: number
  actualWords: number
  status: WorkStatus
  topicId?: string
  outline: OutlineBeat[]
  styleId?: string
  aiDisclosure: 'declared' | 'undeclared' | 'partial'
  publish?: null
  createdAt: number
  updatedAt: number
}

export type Chapter = {
  id: string
  workId: string
  index: number
  title: string
  content: string
  words: number
  status: 'empty' | 'generating' | 'draft' | 'edited' | 'failed'
  source: 'manual' | 'job'
  jobId?: string
  aiAssisted: boolean
  aiMeta?: { model: string; promptVersion: string; generatedAt: number }
  updatedAt: number
}

export type Topic = {
  id: string
  title: string
  titleCandidates: string[]
  category: string
  tags: string[]
  hook: string
  conflict: string
  cast: string
  payoff: string
  heatSourceId?: string
  origin: 'manual' | 'ai' | 'material'
  status: 'idea' | 'selected' | 'used'
  createdAt: number
}

export type HotSource = {
  id: string
  kind: 'manual-ranking'
  name: string
  capturedAt: number
  note: string
  entries: { title: string; heat?: string; extra?: string }[]
}

export type Batch = {
  id: string
  name: string
  topicIds: string[]
  countPerTopic: number
  styleId: string
  lengthTarget: number
  concurrency: 1 | 2
  status: 'queued' | 'running' | 'paused' | 'done' | 'canceled'
  costLimitYuan?: number
  createdAt: number
}

export type JobKind = 'topic' | 'outline' | 'segment' | 'compliance' | 'rewrite'
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled' | 'interrupted'

export type ErrorCode =
  | 'auth'
  | 'rate_limit'
  | 'upstream_5xx'
  | 'timeout'
  | 'aborted'
  | 'content_filtered'
  | 'parse_failed'
  | 'network'
  | 'unknown'

export type Usage = {
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
  estimated: boolean
}

export type JobSpecData = {
  topicId?: string
  hotSourceId?: string
  category?: string
  count?: number
  beatIndex?: number
  targetWords?: number
  styleId?: string
  segmentIndex?: number
  totalSegments?: number
  instruction?: string
}

export type GenerationJob = {
  id: string
  kind: JobKind
  batchId?: string
  workId?: string
  chapterId?: string
  spec: JobSpecData
  status: JobStatus
  attempts: number
  maxAttempts: number
  error?: { code: ErrorCode; message: string; retriable: boolean }
  usage?: Usage
  progress?: { charsDone: number; charsTarget: number; stage: string }
  createdAt: number
  startedAt?: number
  finishedAt?: number
}

export type Finding = {
  id: string
  dimension: 'plagiarism' | 'sensitive' | 'aiPolicy' | 'format'
  level: 'info' | 'warn' | 'block'
  chapterId?: string
  quote: string
  occurrence: number
  start?: number
  reason: string
  suggestion: string
  source: 'rule' | 'similarity' | 'model'
  ruleId?: string
}

export type ComplianceReport = {
  id: string
  workId: string
  jobId?: string
  rulepackVersion: string
  promptVersion: string
  model: string
  overall: 'pass' | 'warn' | 'block'
  scores: { plagiarism: number; sensitive: number; aiPolicy: number }
  findings: Finding[]
  stats: { chars: number; segments: number; droppedQuotes: number }
  reviewer?: { decision: 'accepted' | 'waived' | 'need_edit'; note: string; at: number }
  createdAt: number
}

export const WORK_STATUS_LABEL: Record<WorkStatus, string> = {
  idea: '构思',
  drafting: '写作中',
  review: '待校对',
  ready: '可导出',
}

export function createWork(input: {
  title: string
  category: string
  targetWords: number
  styleId?: string
  topicId?: string
  tags?: string[]
  synopsis?: string
  penName?: string
}): Work {
  const now = Date.now()
  return {
    id: uid('work'),
    title: input.title,
    penName: input.penName,
    category: input.category,
    tags: input.tags ?? [],
    synopsis: input.synopsis ?? '',
    targetWords: input.targetWords,
    actualWords: 0,
    status: 'idea',
    topicId: input.topicId,
    outline: [],
    styleId: input.styleId,
    aiDisclosure: 'undeclared',
    publish: null,
    createdAt: now,
    updatedAt: now,
  }
}

export function createChapter(workId: string, index: number, title = ''): Chapter {
  return {
    id: uid('ch'),
    workId,
    index,
    title,
    content: '',
    words: 0,
    status: 'empty',
    source: 'manual',
    aiAssisted: false,
    updatedAt: Date.now(),
  }
}

export function countWords(text: string): number {
  return countChars(text)
}

export function sumWords(chapters: Chapter[]): number {
  return chapters.reduce((sum, chapter) => sum + chapter.words, 0)
}

/** 按目标总字数把篇幅均分到各节，保证合计与目标一致 */
export function distributeTargets(total: number, beats: number): number[] {
  if (beats <= 0) return []
  const base = Math.round(total / beats)
  const result = Array.from({ length: beats }, () => base)
  result[beats - 1] = total - base * (beats - 1)
  return result
}
