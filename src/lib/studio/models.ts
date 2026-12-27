/** 番茄短篇生成与合规校对的领域模型（P0 地基，无 React / DOM 依赖） */
import { countChars, uid } from '../text'

export const SCHEMA_VERSION = 3

/** 单段正文的目标字数区间：受 maxTokens=3072 与中文单次输出量约束 */
export const SEGMENT_MIN_WORDS = 900
export const SEGMENT_MAX_WORDS = 1200

/** 合规本地规则的保底章节下限；实际阈值会随篇幅档位提高 */
export const CHAPTER_MIN_WORDS = 300

/** 总字数相对目标值的允许偏差 */
export const TARGET_TOLERANCE = 0.2

/** 番茄短篇口径：短篇按 12000 字以上计 */
export const SHORT_STORY_MIN_WORDS = 12000

/** 分段数区间：由公式计算后再夹紧 */
export const MIN_SEGMENTS = 3
export const MAX_SEGMENTS = 20

export type LengthTierId = 3000 | 5000 | 8000 | 12000

export type LengthPlan = {
  total: number
  segments: number
  wordsPerSegment: number
  minChapterWords: number
  tierId?: LengthTierId
  custom: boolean
}

export const LENGTH_TIERS: {
  id: LengthTierId
  label: string
  segments: number
  minChapterWords: number
}[] = [
  { id: 3000, label: '3000 字 · 超短篇', segments: 3, minChapterWords: 300 },
  { id: 5000, label: '5000 字 · 短篇', segments: 5, minChapterWords: 400 },
  { id: 8000, label: '8000 字 · 短篇', segments: 8, minChapterWords: 500 },
  { id: 12000, label: '12000 字 · 番茄短篇', segments: 12, minChapterWords: 600 },
]

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * 篇幅公式：总字数 → 分段数 → 单段目标字数 → 合规下限。
 * 预设档位有固定分段数；自定义字数按每节约 1000 字推导，并夹在 3–20 段。
 */
export function planLength(input: number): LengthPlan {
  const total = Math.max(SEGMENT_MIN_WORDS * MIN_SEGMENTS, Math.round(Number(input) || 0))
  const tier = LENGTH_TIERS.find((item) => item.id === total)
  const segments = tier
    ? tier.segments
    : clamp(Math.round(total / 1000), MIN_SEGMENTS, MAX_SEGMENTS)
  const wordsPerSegment = Math.round(total / segments)
  const minChapterWords = tier
    ? tier.minChapterWords
    : clamp(Math.round(total * 0.05), CHAPTER_MIN_WORDS, 600)
  return {
    total,
    segments,
    wordsPerSegment,
    minChapterWords,
    tierId: tier?.id,
    custom: !tier,
  }
}

/** 任务默认尝试次数：首次 + 1 次重试 */
export const DEFAULT_MAX_ATTEMPTS = 2

export type WorkStatus = 'idea' | 'drafting' | 'review' | 'ready'

export type BeatScene = {
  location: string
  time: string
  cast: string[]
}

export type OutlineBeat = {
  index: number
  title: string
  summary: string
  targetWords: number
  /** V1.2 结构化五要素；旧作品可能缺失，读取方必须容忍 */
  scene?: BeatScene
  goal?: string
  obstacle?: string
  turn?: string
  exitHook?: string
  mustUse?: string[]
}

/** 结构化场景状态：每节结束时更新，供下一节直接接续 */
export type SceneState = BeatScene & {
  openAction: string
  heldItems: string[]
}

export type StoryPosition = {
  chapterIndex: number
  chapterTitle: string
  lastScene: string
  wordsDone: number
}

export type StoryConstraints = {
  pov: string
  timeline: string
  style: string
  mustKeep: string[]
  taboo: string[]
}

export type StoryThread = {
  id: string
  label: string
  plantedAt: number
  payoffAt: number
  status: 'open' | 'paid'
}

export type StoryPromise = {
  chapterIndex: number
  text: string
}

export type StoryTruth = {
  id: string
  text: string
  readerKnown: boolean
  revealAt?: number
}

/** 故事状态：位置 / 约束 / 伏笔账本 / 下一章承诺 / 作者真相与读者已知 */
export type StoryState = {
  version: number
  updatedAt: number
  position: StoryPosition
  constraints: StoryConstraints
  threads: StoryThread[]
  promises: StoryPromise[]
  truths: StoryTruth[]
  /** 结构化场景状态；旧数据缺失时由生成链路按位置兜底 */
  sceneState?: SceneState
}

/** 生成时的上下文装配参数，写进任务 spec，保证重放时使用同一套预算规则 */
export type StoryContextPlan = {
  budgetTokens: number
  positionChars: number
  threadLimit: number
  includeTruths: boolean
}

export const DEFAULT_STORY_CONTEXT_PLAN: StoryContextPlan = {
  budgetTokens: 2400,
  positionChars: 1000,
  threadLimit: 8,
  includeTruths: true,
}

/** 正文生成参数：与风格解耦，避免高温长文进入重复循环 */
export const SEGMENT_TEMPERATURE = 0.8
export const SEGMENT_MAX_TOKENS = 3072

export const AI_EXPLICIT_TEXT = '本作品由 AI 辅助生成，经人工审校。'

export type AiExplicitLabel = {
  enabled: boolean
  text: string
  position: 'start' | 'end'
}

export type AiImplicitMeta = {
  enabled: boolean
  generator: string
}

export type AiGenerationRecord = {
  id: string
  chapterId: string
  chapterIndex: number
  model: string
  promptVersion: string
  generatedAt: number
  jobId?: string
  chars: number
  contentHash: string
  storyStateVersion?: number
  contextHash?: string
}

/** 显式标识 + 隐式元数据 + 生成记录（对齐 GB 45438-2025） */
export type AiLabel = {
  explicit: AiExplicitLabel
  implicit: AiImplicitMeta
  records: AiGenerationRecord[]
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
  aiLabel?: AiLabel
  /** @deprecated 旧数据的三态标识；读取时归一化到 aiLabel */
  aiDisclosure?: 'declared' | 'undeclared' | 'partial'
  storyState?: StoryState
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
  aiMeta?: {
    model: string
    promptVersion: string
    generatedAt: number
    jobId?: string
    contentHash?: string
    storyStateVersion?: number
    contextHash?: string
  }
  /** 重写/自动合并等修复留下的说明，供界面提示，不参与导出 */
  repairNote?: string
  /** 与前面章节的 8-gram 重合率；超过阈值时进入机械审读清单 */
  repeatRate?: number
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

/** 单价：批次创建时显式填写，保证成本可复算（不替用户猜价格） */
export type PriceEntry = {
  inPerMillion: number
  outPerMillion: number
  currency: 'CNY'
}

export type BatchStatus = 'queued' | 'running' | 'paused' | 'done' | 'canceled'
export type BatchPausedReason = 'manual' | 'cost_limit'

/** 每篇的状态：排队 / 生成中 / 待校对 / 已完成 / 失败 */
export type BatchItemStatus = 'queued' | 'generating' | 'reviewing' | 'done' | 'failed'

export type BatchItem = {
  id: string
  topicId?: string
  workId?: string
  title: string
  status: BatchItemStatus
  /** 当前阶段文案，例如「大纲」「撰写第 2/3 节」「合规校对」 */
  stage: string
  chaptersDone: number
  chaptersTotal: number
  words: number
  usage?: Usage
  reportId?: string
  error?: string
  updatedAt: number
}

export type Batch = {
  id: string
  name: string
  /** 选题来源：榜单只作趋势参考 */
  hotSourceId?: string
  category: string
  /** true 表示由批次自动生成选题卡；false 表示使用指定的已有选题 */
  autoTopics: boolean
  topicIds: string[]
  workCount: number
  styleId: string
  lengthTarget: number
  concurrency: 1 | 2
  status: BatchStatus
  pausedReason?: BatchPausedReason
  /** 达到成本上限暂停后，用户手动继续则不再自动暂停 */
  costLimitBypassed?: boolean
  costLimitYuan?: number
  price?: PriceEntry
  items: BatchItem[]
  usage: Usage
  costYuan: number
  /** 自动选题已进行的轮次，防止选题不足时无限调用模型 */
  topicRounds?: number
  createdAt: number
  updatedAt: number
}

export const BATCH_STATUS_LABEL: Record<BatchStatus, string> = {
  queued: '排队',
  running: '生成中',
  paused: '已暂停',
  done: '已完成',
  canceled: '已取消',
}

export const BATCH_ITEM_STATUS_LABEL: Record<BatchItemStatus, string> = {
  queued: '排队',
  generating: '生成中',
  reviewing: '待校对',
  done: '已完成',
  failed: '失败',
}

/** 相似度参考库：存 IndexedDB，替代早期只放在 localStorage pref 的做法 */
export type ReferenceDoc = {
  id: string
  name: string
  text: string
  chars: number
  addedAt: number
}

export type JobKind = 'topic' | 'outline' | 'segment' | 'compliance' | 'rewrite'
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled' | 'interrupted'

export type ErrorCode =
  | 'auth'
  | 'rate_limit'
  | 'upstream_5xx'
  | 'bad_request'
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
  beatCount?: number
  targetWords?: number
  styleId?: string
  segmentIndex?: number
  totalSegments?: number
  instruction?: string
  contextPlan?: StoryContextPlan
  storyStateVersion?: number
  /** 以下字段只用于 rewrite：把报告里的定位信息带进任务，保证可重放 */
  findingId?: string
  quote?: string
  occurrence?: number
  start?: number
  reason?: string
  suggestion?: string
  source?: Finding['source']
  dimension?: Finding['dimension']
  ruleId?: string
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

export type ChecklistStatus = 'pass' | 'warn' | 'fail'

/** 机械化审读清单：全部由本地确定性规则计算，不调用模型 */
export type ChecklistItem = {
  id: string
  label: string
  status: ChecklistStatus
  detail: string
}

/** 报告的生成参数快照：与规则包版本一起留档，便于复现与批次追溯 */
export type GenerationParams = {
  model: string
  promptVersion: string
  temperature?: number
  lengthTarget: number
  segments: number
  wordsPerSegment: number
  styleId?: string
  category: string
  batchId?: string
}

export type ComplianceReport = {
  id: string
  workId: string
  jobId?: string
  batchId?: string
  rulepackVersion: string
  promptVersion: string
  model: string
  params?: GenerationParams
  overall: 'pass' | 'warn' | 'block'
  scores: { plagiarism: number; sensitive: number; aiPolicy: number }
  findings: Finding[]
  checklist?: ChecklistItem[]
  stats: { chars: number; segments: number; droppedQuotes: number }
  reviewer?: { decision: 'accepted' | 'waived' | 'need_edit'; note: string; at: number }
  createdAt: number
}

export type BatchReportItem = {
  itemId: string
  workId?: string
  title: string
  status: BatchItemStatus
  words: number
  reportId?: string
  overall?: ComplianceReport['overall']
  scores?: ComplianceReport['scores']
  reviewer?: ComplianceReport['reviewer']
}

/** 批次报告留档：批次完成时固化规则包版本、生成参数与逐篇结论 */
export type BatchReport = {
  id: string
  batchId: string
  name: string
  rulepackVersion: string
  params: {
    category: string
    styleId: string
    lengthTarget: number
    workCount: number
    concurrency: number
    model?: string
    price?: PriceEntry
    costLimitYuan?: number
  }
  items: BatchReportItem[]
  usage: Usage
  costYuan: number
  createdAt: number
}

export const WORK_STATUS_LABEL: Record<WorkStatus, string> = {
  idea: '构思',
  drafting: '写作中',
  review: '待校对',
  ready: '可导出',
}

export function createAiLabel(): AiLabel {
  return {
    // 默认开启显式标识：只要作品里出现 AI 正文，导出就必须带声明
    explicit: { enabled: true, text: AI_EXPLICIT_TEXT, position: 'end' },
    implicit: { enabled: true, generator: '达芬奇 · AI 写作工作室' },
    records: [],
  }
}

export function createStoryState(): StoryState {
  return {
    version: 1,
    updatedAt: Date.now(),
    position: { chapterIndex: 1, chapterTitle: '', lastScene: '', wordsDone: 0 },
    constraints: {
      pov: '第三人称限知，跟随主角',
      timeline: '顺叙',
      style: '',
      mustKeep: [],
      taboo: [],
    },
    threads: [],
    promises: [],
    truths: [],
    sceneState: { location: '', time: '', cast: [], openAction: '', heldItems: [] },
  }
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
    aiLabel: createAiLabel(),
    publish: null,
    createdAt: now,
    updatedAt: now,
  }
}

/** 章节 id 由「作品 + 节号」确定：重复执行大纲/续跑时覆盖同一记录，而不是再建一条 */
export function chapterId(workId: string, index: number): string {
  return `ch_${workId}_${index}`
}

export function createChapter(workId: string, index: number, title = ''): Chapter {
  return {
    id: chapterId(workId, index),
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
