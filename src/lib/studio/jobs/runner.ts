import { streamChat } from '../../ai'
import type { ChatMessage, Settings } from '../../types'
import { countChars, uid } from '../../text'
import { estimateUsage, mergeUsage } from '../cost'
import { loadReferenceTexts } from '../references'
import { repo } from '../repo'
import { buildMechanicalChecklist } from '../compliance/checklist'
import { loadRulepack, makeFindingId, rulepackSummary } from '../compliance/rulepack'
import { scanLocalRules } from '../compliance/rules'
import { buildReport, buildSimilarityFindings, locateQuote, validateQuoteFindings } from '../compliance/scoring'
import {
  COMPLIANCE_PROMPT_VERSION,
  buildComplianceMessages,
  parseFindings,
} from '../prompts/compliance'
import { buildOutlineMessages, findDuplicateSummary, parseBeats } from '../prompts/outline'
import { SEGMENT_PROMPT_VERSION, buildSegmentMessages, sanitizeSegment } from '../prompts/segment'
import {
  CROSS_CHAPTER_REPEAT_LIMIT,
  crossChapterRepeatRate,
  formatRepeatRate,
  isRepeatFlagged,
} from '../quality/repeat'
import {
  REWRITE_PROMPT_VERSION,
  buildRewriteMessages,
  sanitizeReplacement,
} from '../prompts/rewrite'
import { recheckAfterRewrite } from '../compliance/recheck'
import { collapseRepeatedSection } from '../repair'
import { saveRewriteSnapshot, type RewriteSnapshot } from '../rewrite'
import { buildTopicMessages, parseTopics } from '../prompts/topic'
import { rankingToPrompt } from '../ranking'
import { getStyle } from '../styles'
import {
  advanceStoryState,
  assembleStoryContext,
  buildInitialStoryState,
  hashText,
} from '../story'
import {
  DEFAULT_STORY_CONTEXT_PLAN,
  SEGMENT_MAX_TOKENS,
  SEGMENT_TEMPERATURE,
  createAiLabel,
  createChapter,
  distributeTargets,
  planLength,
  type AiGenerationRecord,
  type Chapter,
  type Finding,
  type GenerationJob,
  type OutlineBeat,
  type Topic,
  type Usage,
} from '../models'

export type JobContext = {
  settings: Settings
  signal: AbortSignal
  onProgress: (progress: { charsDone: number; charsTarget: number; stage: string }) => void
  onDelta: (fullText: string, chars: number) => void
}

export type JobOutcome = { usage?: Usage }

/** JSON 解析失败时的有界修复次数：只在原任务内再请求一次，不无限重试 */
const MAX_REPAIR_ATTEMPTS = 1

async function streamText(input: {
  settings: Settings
  messages: ChatMessage[]
  signal: AbortSignal
  temperature: number
  onProgress: (chars: number) => void
  onDelta?: (text: string, chars: number) => void
}): Promise<{ text: string; usage: Usage }> {
  const promptText = input.messages.map((message) => message.content).join('\n')
  const maxTokens = Math.max(512, Math.min(input.settings.maxTokens || 2048, 4096))
  let full = ''
  let usage: Usage | undefined

  await streamChat({
    settings: { ...input.settings, temperature: input.temperature, maxTokens },
    messages: input.messages,
    signal: input.signal,
    includeUsage: true,
    onUsage: (next) => {
      usage = next
    },
    onDelta: (chunk) => {
      full += chunk
      const chars = countChars(full)
      input.onProgress(chars)
      input.onDelta?.(full, chars)
    },
  })

  const text = full.trim()
  return { text, usage: usage ?? estimateUsage(promptText, text) }
}

/**
 * 生成 JSON 类结果：解析失败时做一次有界修复（把原输出回给模型并只要求修复格式），
 * 修复仍失败就抛错让队列重试；任何情况下都不写入占位内容。
 */
async function streamJson<T>(input: {
  settings: Settings
  messages: ChatMessage[]
  signal: AbortSignal
  temperature: number
  parse: (text: string) => T
  onProgress?: (chars: number) => void
  onDelta?: (text: string, chars: number) => void
}): Promise<{ data: T; usage?: Usage }> {
  let usage: Usage | undefined
  let messages = input.messages

  for (let attempt = 0; attempt <= MAX_REPAIR_ATTEMPTS; attempt += 1) {
    if (input.signal.aborted) throw new DOMException('请求已取消', 'AbortError')
    const { text, usage: chunkUsage } = await streamText({
      settings: input.settings,
      messages,
      signal: input.signal,
      temperature: attempt === 0 ? input.temperature : 0.2,
      onProgress: input.onProgress ?? (() => {}),
      onDelta: input.onDelta,
    })
    usage = mergeUsage(usage, chunkUsage)
    try {
      return { data: input.parse(text), usage }
    } catch (err) {
      if (attempt >= MAX_REPAIR_ATTEMPTS) throw err
      messages = [
        ...input.messages,
        { role: 'assistant', content: text.slice(0, 4000) },
        {
          role: 'user',
          content: `上面的输出无法解析（${(err as Error).message}）。请只输出符合要求的合法 JSON，不要解释、不要 Markdown 代码块、不要省略字段。`,
        },
      ]
    }
  }

  throw new Error('模型输出无法解析，请重试')
}

async function runTopic(job: GenerationJob, ctx: JobContext): Promise<JobOutcome> {
  const source = job.spec.hotSourceId ? await repo.getHotSource(job.spec.hotSourceId) : null
  const category = job.spec.category || '都市'
  const count = Math.min(5, Math.max(3, job.spec.count ?? 4))
  const style = getStyle(job.spec.styleId)

  const messages = buildTopicMessages({
    systemPrompt: ctx.settings.systemPrompt,
    rankingText: source ? rankingToPrompt(source.entries) : '',
    category,
    count,
    styleHint: style.promptHint,
  })

  const stage = '生成选题卡'
  ctx.onProgress({ charsDone: 0, charsTarget: 600, stage })
  const { data: parsed, usage } = await streamJson({
    settings: ctx.settings,
    messages,
    signal: ctx.signal,
    temperature: 0.9,
    parse: parseTopics,
    onProgress: (chars) => ctx.onProgress({ charsDone: chars, charsTarget: 600, stage }),
    onDelta: ctx.onDelta,
  })

  const now = Date.now()
  for (const item of parsed) {
    const topic: Topic = {
      id: uid('topic'),
      title: item.title,
      titleCandidates: item.titleCandidates,
      category,
      tags: item.tags,
      hook: item.hook,
      conflict: item.conflict,
      cast: item.cast,
      payoff: item.payoff,
      heatSourceId: source?.id,
      origin: 'ai',
      status: 'idea',
      createdAt: now,
    }
    await repo.putTopic(topic)
  }
  return { usage }
}

async function runOutline(job: GenerationJob, ctx: JobContext): Promise<JobOutcome> {
  if (!job.workId) throw new Error('任务缺少作品信息')
  const work = await repo.getWork(job.workId)
  if (!work) throw new Error('作品不存在或已被删除')

  const topic = work.topicId ? await repo.getTopic(work.topicId) : null
  const style = getStyle(work.styleId)
  const plan = planLength(work.targetWords)
  const seedTopic: Topic =
    topic ?? {
      id: '',
      title: work.title,
      titleCandidates: [],
      category: work.category,
      tags: work.tags,
      hook: work.synopsis,
      conflict: '',
      cast: '',
      payoff: '',
      origin: 'manual',
      status: 'idea',
      createdAt: work.createdAt,
    }

  const messages = buildOutlineMessages({
    systemPrompt: ctx.settings.systemPrompt,
    topic: seedTopic,
    plan,
    styleHint: style.promptHint,
  })

  const stage = '生成大纲'
  const target = Math.max(800, plan.segments * 120)
  ctx.onProgress({ charsDone: 0, charsTarget: target, stage })
  const parse = (text: string) => parseBeats(text, plan.segments)
  const first = await streamJson({
    settings: ctx.settings,
    messages,
    signal: ctx.signal,
    temperature: 0.7,
    parse,
    onProgress: (chars) => ctx.onProgress({ charsDone: chars, charsTarget: target, stage }),
    onDelta: ctx.onDelta,
  })
  let parsed = first.data
  let usage = first.usage

  // 语义校验：各节 summary 不得近似重复；不合格只重试一次
  const duplicate = findDuplicateSummary(parsed)
  if (duplicate) {
    ctx.onProgress({ charsDone: 0, charsTarget: target, stage: '大纲重复，重试' })
    const retry = await streamJson({
      settings: ctx.settings,
      messages: [
        ...messages,
        { role: 'assistant', content: JSON.stringify(parsed).slice(0, 4000) },
        {
          role: 'user',
          content: `第 ${duplicate.first} 节与第 ${duplicate.second} 节的 summary 近似重复（相似度 ${Math.round(duplicate.score * 100)}%）。请整套重写大纲：保留选题、节数与五要素，但每节必须有独立的场景、目标、阻碍、转折和结尾钩子，不能把同一场景换个说法再写一遍。只输出 JSON 数组。`,
        },
      ],
      signal: ctx.signal,
      temperature: 0.5,
      parse,
      onProgress: (chars) => ctx.onProgress({ charsDone: chars, charsTarget: target, stage }),
      onDelta: ctx.onDelta,
    })
    parsed = retry.data
    usage = mergeUsage(usage, retry.usage)
  }

  const even = distributeTargets(work.targetWords, parsed.length)
  const modelTotal = parsed.reduce((sum, beat) => sum + (beat.targetWords ?? 0), 0)
  const trustModel = modelTotal >= work.targetWords * 0.6 && modelTotal <= work.targetWords * 1.4

  const outline: OutlineBeat[] = parsed.map((beat, i) => ({
    index: i + 1,
    title: beat.title || `第 ${i + 1} 节`,
    summary: beat.summary,
    targetWords: trustModel && beat.targetWords ? beat.targetWords : even[i],
    scene: beat.scene,
    goal: beat.goal,
    obstacle: beat.obstacle,
    turn: beat.turn,
    exitHook: beat.exitHook,
    mustUse: beat.mustUse,
  }))

  const existing = await repo.listChapters(work.id)
  const hasContent = existing.some((chapter) => chapter.content.trim())
  // 章节 id 由「作品 + 节号」确定，重复执行大纲时覆盖同一记录而不是再建一份
  const nextChapters = outline.map((beat) => createChapter(work.id, beat.index, beat.title))

  if (!existing.length) {
    await repo.putChapters(nextChapters)
  } else if (hasContent) {
    const patched = existing.map((chapter) => {
      const beat = outline.find((item) => item.index === chapter.index)
      return beat && !chapter.title ? { ...chapter, title: beat.title } : chapter
    })
    // 大纲变长时补缺失的节；已有正文一律不动
    const missing = nextChapters.filter(
      (chapter) => !existing.some((item) => item.index === chapter.index),
    )
    await repo.putChapters([...patched, ...missing])
  } else {
    // 还没有正文：按稳定 id 覆盖，并清掉不在新大纲里的空章节
    const keepIds = new Set(nextChapters.map((chapter) => chapter.id))
    const stale = existing.filter(
      (chapter) => !keepIds.has(chapter.id) && !chapter.content.trim(),
    )
    if (stale.length) await repo.deleteChapters(stale.map((chapter) => chapter.id))
    await repo.putChapters(nextChapters)
  }

  const storyState = buildInitialStoryState({
    work,
    topic,
    outline,
    styleHint: style.promptHint,
  })

  await repo.putWork({
    ...work,
    outline,
    storyState,
    synopsis: work.synopsis.trim() || seedTopic.hook.slice(0, 300),
    updatedAt: Date.now(),
  })
  return { usage }
}

async function runSegment(job: GenerationJob, ctx: JobContext): Promise<JobOutcome> {
  if (!job.workId || !job.chapterId) throw new Error('任务缺少章节信息')
  const work = await repo.getWork(job.workId)
  const chapters = await repo.listChapters(job.workId)
  const chapter = chapters.find((item) => item.id === job.chapterId)
  if (!work || !chapter) throw new Error('章节不存在或已被删除')

  const beat: OutlineBeat =
    work.outline.find((item) => item.index === chapter.index) ?? {
      index: chapter.index,
      title: chapter.title,
      summary: '',
      targetWords: 1000,
    }
  const previous = chapters
    .filter((item) => item.index < chapter.index && item.content.trim())
    .sort((a, b) => a.index - b.index)
  const previousTail = previous.length
    ? previous[previous.length - 1].content.trim().slice(-1500)
    : ''
  const previousBeat = work.outline.find((item) => item.index === chapter.index - 1)
  const nextBeat = work.outline.find((item) => item.index === chapter.index + 1)
  const style = getStyle(work.styleId)
  const targetWords = job.spec.targetWords ?? beat.targetWords ?? 1000
  const contextPlan = {
    ...(job.spec.contextPlan ?? DEFAULT_STORY_CONTEXT_PLAN),
  }
  // 上一节尾部上下文固定在 800–1200 字，既保留连续性又不挤占五要素
  contextPlan.positionChars = Math.min(1200, Math.max(800, contextPlan.positionChars || 1000))

  const topic = work.topicId ? await repo.getTopic(work.topicId) : null
  const storyState =
    work.storyState ??
    buildInitialStoryState({
      work,
      topic,
      outline: work.outline,
      styleHint: style.promptHint,
    })
  const storyContext = assembleStoryContext(storyState, chapter.index, contextPlan, {
    previousTail,
  })

  await repo.putChapter({ ...chapter, status: 'generating', jobId: job.id })

  const messages = buildSegmentMessages({
    systemPrompt: ctx.settings.systemPrompt,
    workTitle: work.title,
    category: work.category,
    synopsis: work.synopsis,
    styleHint: style.promptHint,
    beat,
    nextBeatTitle: nextBeat?.title,
    storyContext: storyContext.text,
    previousExitHook: previousBeat?.exitHook,
    sceneState: storyState.sceneState,
    topicHook: topic?.hook,
    topicConflict: topic?.conflict,
    topicPayoff: topic?.payoff,
    targetWords,
  })

  const stage = `撰写第 ${chapter.index} 节`
  ctx.onProgress({ charsDone: 0, charsTarget: targetWords, stage })

  try {
    let content = ''
    let usage: Usage | undefined
    let repeatRate = 0
    const notes: string[] = []

    // 句级重复超阈值时在同一任务内重写一次；仍超则保留正文并打标，交给机械审读清单
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (ctx.signal.aborted) throw new DOMException('请求已取消', 'AbortError')
      const attemptMessages: ChatMessage[] =
        attempt === 0
          ? messages
          : [
              ...messages,
              { role: 'assistant', content: content.slice(0, 1200) },
              {
                role: 'user',
                content: `上一版有 ${formatRepeatRate(repeatRate)} 的 8 字片段与前面章节重合，超过 ${Math.round(CROSS_CHAPTER_REPEAT_LIMIT * 100)}% 的上限。请重写本节：保留本节五要素与情节结果，但更换场景细节、动作、对白和句式，不得复用前面章节已经出现的句子。只输出正文。`,
              },
            ]
      const generated = await streamText({
        settings: { ...ctx.settings, temperature: SEGMENT_TEMPERATURE, maxTokens: SEGMENT_MAX_TOKENS },
        messages: attemptMessages,
        signal: ctx.signal,
        temperature: SEGMENT_TEMPERATURE,
        onProgress: (chars) => ctx.onProgress({ charsDone: chars, charsTarget: targetWords, stage }),
        onDelta: ctx.onDelta,
      })
      usage = mergeUsage(usage, generated.usage)
      const sanitized = sanitizeSegment(generated.text)
      // 上游偶尔会把同一节整段输出两遍：严格重复时只保留一份，整节写入仍是替换语义
      const repeated = collapseRepeatedSection(sanitized)
      if (repeated) notes.push(`已合并模型重复输出的 ${repeated.times} 份内容`)
      content = repeated ? sanitizeSegment(repeated.content) : sanitized
      if (countChars(content) < 200) throw new Error('模型输出为空或过短，本节需要重试')
      repeatRate = crossChapterRepeatRate(
        content,
        previous.map((item) => item.content),
      )
      if (!isRepeatFlagged(repeatRate)) break
    }

    if (isRepeatFlagged(repeatRate)) {
      notes.push(
        `跨节 8-gram 重合 ${formatRepeatRate(repeatRate)}，超过 ${Math.round(CROSS_CHAPTER_REPEAT_LIMIT * 100)}%`,
      )
    }

    const nextState = advanceStoryState({ work: { ...work, storyState }, chapters, chapter, content })
    const aiLabel = work.aiLabel ?? createAiLabel()
    const record: AiGenerationRecord = {
      id: uid('gen'),
      chapterId: chapter.id,
      chapterIndex: chapter.index,
      model: ctx.settings.model,
      promptVersion: SEGMENT_PROMPT_VERSION,
      generatedAt: Date.now(),
      jobId: job.id,
      chars: countChars(content),
      contentHash: hashText(content),
      storyStateVersion: nextState.version,
      contextHash: storyContext.hash,
    }
    const nextLabel = { ...aiLabel, records: [...aiLabel.records, record].slice(-200) }

    await repo.putChapter({
      ...chapter,
      content,
      status: 'draft',
      source: 'job',
      jobId: job.id,
      aiAssisted: true,
      repairNote: notes.length ? notes.join('；') : undefined,
      repeatRate: Math.round(repeatRate * 1000) / 1000,
      aiMeta: {
        model: ctx.settings.model,
        promptVersion: SEGMENT_PROMPT_VERSION,
        generatedAt: record.generatedAt,
        jobId: job.id,
        contentHash: record.contentHash,
        storyStateVersion: nextState.version,
        contextHash: storyContext.hash,
      },
    })
    await repo.putWork({ ...work, storyState: nextState, aiLabel: nextLabel })
    await repo.recalcWorkWords(work.id)
    return { usage }
  } catch (err) {
    await repo.putChapter({ ...chapter, status: 'failed', jobId: job.id })
    throw err
  }
}

type ComplianceChunk = {
  chapterId: string
  chapterIndex: number
  text: string
  offset: number
}

function buildComplianceChunks(chapters: Chapter[], size = 1800): ComplianceChunk[] {
  const chunks: ComplianceChunk[] = []
  for (const chapter of [...chapters].sort((a, b) => a.index - b.index)) {
    const content = chapter.content.trim()
    if (!content) continue
    let start = 0
    while (start < content.length) {
      let end = Math.min(start + size, content.length)
      if (end < content.length) {
        const breakAt = content.lastIndexOf('\n', end)
        if (breakAt > start + 200) end = breakAt
      }
      chunks.push({
        chapterId: chapter.id,
        chapterIndex: chapter.index,
        text: content.slice(start, end),
        offset: start,
      })
      start = end
    }
  }
  return chunks
}

async function runCompliance(job: GenerationJob, ctx: JobContext): Promise<JobOutcome> {
  if (!job.workId) throw new Error('任务缺少作品信息')
  const work = await repo.getWork(job.workId)
  if (!work) throw new Error('作品不存在或已被删除')
  const chapters = await repo.listChapters(job.workId)
  const rulepack = loadRulepack()
  const chapterText = new Map(chapters.map((chapter) => [chapter.id, chapter.content]))

  ctx.onProgress({ charsDone: 0, charsTarget: 1, stage: '本地规则扫描' })
  const findings: Finding[] = scanLocalRules(work, chapters, rulepack)

  const others = (await repo.listWorks()).filter((item) => item.id !== work.id).slice(0, 12)
  const ownTexts: { name: string; text: string }[] = []
  for (const other of others) {
    const list = await repo.listChapters(other.id)
    const text = list
      .map((chapter) => chapter.content)
      .filter(Boolean)
      .join('\n')
    if (text.trim()) ownTexts.push({ name: other.title, text })
  }
  const references = (await loadReferenceTexts()).map((item) => ({
    name: item.name,
    text: item.text,
  }))

  ctx.onProgress({ charsDone: 0, charsTarget: 1, stage: '本地相似度比对' })
  findings.push(...buildSimilarityFindings({ chapters, ownTexts, references, rulepack }))

  let usage: Usage | undefined
  let droppedQuotes = 0
  const totalChars = chapters.reduce((sum, chapter) => sum + chapter.content.length, 0)
  const hasKey = Boolean(ctx.settings.apiKey.trim())

  if (hasKey) {
    const chunks = buildComplianceChunks(chapters)
    for (let i = 0; i < chunks.length; i += 1) {
      if (ctx.signal.aborted) throw new DOMException('请求已取消', 'AbortError')
      const chunk = chunks[i]
      ctx.onProgress({
        charsDone: chunk.offset,
        charsTarget: totalChars,
        stage: `模型审校 ${i + 1}/${chunks.length}`,
      })
      const messages = buildComplianceMessages({
        systemPrompt: ctx.settings.systemPrompt,
        chunkLabel: `第 ${chunk.chapterIndex} 节 · 第 ${i + 1}/${chunks.length} 段`,
        text: chunk.text,
        ruleSummary: rulepackSummary(rulepack, work.targetWords),
      })
      try {
        const { data: parsed, usage: chunkUsage } = await streamJson({
          settings: ctx.settings,
          messages,
          signal: ctx.signal,
          temperature: 0.2,
          parse: parseFindings,
        })
        usage = mergeUsage(usage, chunkUsage)
        const mapped = parsed.map((item) => ({
          id: makeFindingId(),
          dimension: item.dimension,
          level: item.level,
          chapterId: chunk.chapterId,
          quote: item.quote,
          occurrence: 1,
          reason: item.reason,
          suggestion: item.suggestion,
          source: 'model' as const,
        }))
        const validated = validateQuoteFindings(mapped, chapterText)
        droppedQuotes += validated.dropped
        findings.push(...validated.kept)
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err
        // 单段审校失败只记录诊断，不伪造问题条目，也不影响其他分段
        findings.push({
          id: makeFindingId(),
          dimension: 'format',
          level: 'info',
          chapterId: chunk.chapterId,
          quote: chunk.text.slice(0, 40),
          occurrence: 1,
          start: 0,
          reason: `第 ${i + 1}/${chunks.length} 段模型审校失败：${(err as Error).message}`,
          suggestion: '可稍后重新运行合规校对',
          source: 'model',
          ruleId: 'model.chunk.failed',
        })
      }
    }
  }

  const checklist = buildMechanicalChecklist({ work, chapters, rulepack, findings })
  const plan = planLength(work.targetWords)
  const report = buildReport({
    work,
    chapters,
    findings,
    checklist,
    droppedQuotes,
    rulepack,
    model: ctx.settings.model,
    promptVersion: COMPLIANCE_PROMPT_VERSION,
    jobId: job.id,
    batchId: job.batchId,
    params: {
      model: ctx.settings.model,
      promptVersion: COMPLIANCE_PROMPT_VERSION,
      temperature: 0.2,
      lengthTarget: work.targetWords,
      segments: plan.segments,
      wordsPerSegment: plan.wordsPerSegment,
      styleId: work.styleId,
      category: work.category,
      batchId: job.batchId,
    },
  })
  await repo.addReport(report)
  await repo.pruneReports(work.id, 5)
  await repo.putWork({ ...work, status: 'review', updatedAt: Date.now() })
  return { usage }
}

/**
 * 一键重写：按 finding 的 quote 精确定位，只替换这一段，其余正文由代码拼接。
 * 定位失败或改写无效时直接抛错，不写占位、不改原章节。
 */
async function runRewrite(job: GenerationJob, ctx: JobContext): Promise<JobOutcome> {
  if (!job.workId || !job.chapterId) throw new Error('任务缺少章节信息')
  const work = await repo.getWork(job.workId)
  if (!work) throw new Error('作品不存在或已被删除')
  const chapters = await repo.listChapters(job.workId)
  const chapter = chapters.find((item) => item.id === job.chapterId)
  if (!chapter) throw new Error('章节不存在或已被删除')

  const quote = (job.spec.quote ?? '').trim()
  if (!quote) throw new Error('重写任务缺少待改写片段')
  const content = chapter.content
  const hintedStart = job.spec.start
  const start =
    typeof hintedStart === 'number' && content.slice(hintedStart, hintedStart + quote.length) === quote
      ? hintedStart
      : locateQuote(content, quote, job.spec.occurrence ?? 1)
  if (start < 0) throw new Error('原文中已找不到该片段，请重新运行合规校对')

  const style = getStyle(work.styleId)
  const rulepack = loadRulepack()
  const messages = buildRewriteMessages({
    systemPrompt: ctx.settings.systemPrompt,
    workTitle: work.title,
    category: work.category,
    synopsis: work.synopsis,
    styleHint: style.promptHint,
    chapterIndex: chapter.index,
    chapterTitle: chapter.title,
    quote,
    prefix: content.slice(Math.max(0, start - 320), start),
    suffix: content.slice(start + quote.length, start + quote.length + 200),
    reason: job.spec.reason ?? '',
    suggestion: job.spec.suggestion ?? '',
    ruleSummary: rulepackSummary(rulepack, work.targetWords),
  })

  const stage = `重写第 ${chapter.index} 节片段`
  ctx.onProgress({ charsDone: 0, charsTarget: quote.length, stage })
  const { text, usage } = await streamText({
    settings: ctx.settings,
    messages,
    signal: ctx.signal,
    temperature: 0.5,
    onProgress: (chars) => ctx.onProgress({ charsDone: chars, charsTarget: quote.length, stage }),
    onDelta: ctx.onDelta,
  })

  const replacement = sanitizeReplacement(text, quote)
  if (!replacement) throw new Error('模型没有给出有效改写，本节保持原状')
  if (countChars(replacement) > countChars(quote) * 6 + 120) {
    throw new Error('改写结果篇幅异常，本节保持原状')
  }

  const nextContent = `${content.slice(0, start)}${replacement}${content.slice(start + quote.length)}`
  const snapshot: RewriteSnapshot = {
    id: uid('rw'),
    workId: work.id,
    chapterId: chapter.id,
    chapterIndex: chapter.index,
    findingId: job.spec.findingId,
    quote,
    replacement,
    reason: job.spec.reason ?? '',
    before: content,
    after: nextContent,
    createdAt: Date.now(),
  }
  await saveRewriteSnapshot(snapshot)

  const repeatRate = crossChapterRepeatRate(
    nextContent,
    chapters
      .filter((item) => item.index < chapter.index && item.content.trim())
      .map((item) => item.content),
  )
  await repo.putChapter({
    ...chapter,
    content: nextContent,
    status: 'edited',
    repeatRate: Math.round(repeatRate * 1000) / 1000,
  })
  const aiLabel = work.aiLabel ?? createAiLabel()
  const record: AiGenerationRecord = {
    id: uid('gen'),
    chapterId: chapter.id,
    chapterIndex: chapter.index,
    model: ctx.settings.model,
    promptVersion: REWRITE_PROMPT_VERSION,
    generatedAt: Date.now(),
    jobId: job.id,
    chars: countChars(replacement),
    contentHash: hashText(nextContent),
    storyStateVersion: work.storyState?.version,
  }
  await repo.putWork({
    ...work,
    aiLabel: { ...aiLabel, records: [...aiLabel.records, record].slice(-200) },
  })
  await repo.recalcWorkWords(work.id)
  await recheckAfterRewrite({
    workId: work.id,
    chapterId: chapter.id,
    resolvedFindingId: job.spec.findingId,
  })
  return { usage }
}

/** 按 kind 分派；队列只负责状态与重试，执行细节都在这里 */
export async function executeJob(job: GenerationJob, ctx: JobContext): Promise<JobOutcome> {
  switch (job.kind) {
    case 'topic':
      return runTopic(job, ctx)
    case 'outline':
      return runOutline(job, ctx)
    case 'segment':
      return runSegment(job, ctx)
    case 'compliance':
      return runCompliance(job, ctx)
    case 'rewrite':
      return runRewrite(job, ctx)
    default:
      throw new Error(`未知任务类型：${String(job.kind)}`)
  }
}
