import type {
  Chapter,
  ChecklistItem,
  ComplianceReport,
  Finding,
  GenerationParams,
  Work,
} from '../models'
import { countChars, uid } from '../../text'
import { makeFindingId, type Rulepack } from './rulepack'
import { compareWithOwn, compareWithReferences, splitParagraphs } from './similarity'

const DEDUCTION: Record<Finding['level'], number> = { block: 30, warn: 12, info: 3 }
const LEVEL_ORDER: Record<Finding['level'], number> = { info: 0, warn: 1, block: 2 }

/** 在原文中按 occurrence 定位 quote，找不到返回 -1 */
export function locateQuote(text: string, quote: string, occurrence = 1): number {
  if (!text || !quote) return -1
  let from = 0
  for (let i = 0; i < Math.max(occurrence, 1); i += 1) {
    const index = text.indexOf(quote, from)
    if (index < 0) return -1
    if (i === Math.max(occurrence, 1) - 1) return index
    from = index + quote.length
  }
  return -1
}

/** 模型结论防幻觉：quote 在对应章节找不到就丢弃，并统计 droppedQuotes */
export function validateQuoteFindings(
  findings: Finding[],
  chapterText: Map<string, string>,
): { kept: Finding[]; dropped: number } {
  let dropped = 0
  const kept = findings.filter((item) => {
    const text = item.chapterId ? chapterText.get(item.chapterId) : undefined
    if (!text) {
      dropped += 1
      return false
    }
    const start = locateQuote(text, item.quote, item.occurrence)
    if (start < 0) {
      dropped += 1
      return false
    }
    item.start = start
    return true
  })
  return { kept, dropped }
}

/** 同一片段多来源命中时保留最高等级 */
export function mergeFindings(findings: Finding[]): Finding[] {
  const map = new Map<string, Finding>()
  for (const item of findings) {
    const key = `${item.dimension}|${item.chapterId ?? ''}|${item.quote}`
    const existing = map.get(key)
    if (!existing) {
      map.set(key, item)
      continue
    }
    if (LEVEL_ORDER[item.level] > LEVEL_ORDER[existing.level]) {
      map.set(key, { ...item, occurrence: existing.occurrence, start: item.start ?? existing.start })
    }
  }
  return [...map.values()]
}

export function scoreFindings(
  findings: Finding[],
): Pick<ComplianceReport, 'overall' | 'scores'> {
  const scores = { plagiarism: 100, sensitive: 100, aiPolicy: 100 }
  let overall: ComplianceReport['overall'] = 'pass'

  for (const item of findings) {
    const deduction = DEDUCTION[item.level]
    // 格式问题只影响总体结论，不扣三个内容维度的安全分
    if (item.dimension === 'plagiarism') scores.plagiarism -= deduction
    else if (item.dimension === 'sensitive') scores.sensitive -= deduction
    else if (item.dimension === 'aiPolicy') scores.aiPolicy -= deduction
    if (item.level === 'block') overall = 'block'
    else if (item.level === 'warn' && overall !== 'block') overall = 'warn'
  }

  return {
    overall,
    scores: {
      plagiarism: Math.max(0, Math.min(100, scores.plagiarism)),
      sensitive: Math.max(0, Math.min(100, scores.sensitive)),
      aiPolicy: Math.max(0, Math.min(100, scores.aiPolicy)),
    },
  }
}

/** B. 本地相似度：与自有作品库（Jaccard）和用户参考库（Jaccard + 最长公共子串）比对 */
export function buildSimilarityFindings(input: {
  chapters: Chapter[]
  ownTexts: { name: string; text: string }[]
  references: { name: string; text: string }[]
  rulepack: Rulepack
}): Finding[] {
  const { chapters, ownTexts, references, rulepack } = input
  const { thresholds } = rulepack
  const result: Finding[] = []
  let occurrence = 1

  for (const chapter of chapters) {
    if (!chapter.content.trim()) continue
    for (const paragraph of splitParagraphs(chapter.content)) {
      if (paragraph.length < 40) continue

      if (references.length) {
        const hit = compareWithReferences(paragraph, references)
        const level: Finding['level'] | null =
          hit.lcs >= thresholds.lcsBlock || hit.jaccard >= thresholds.jaccardBlock
            ? 'block'
            : hit.lcs >= thresholds.lcsWarn || hit.jaccard >= thresholds.jaccardWarn
              ? 'warn'
              : null
        if (level) {
          result.push({
            id: makeFindingId(),
            dimension: 'plagiarism',
            level,
            chapterId: chapter.id,
            quote: paragraph.slice(0, 60),
            occurrence: occurrence++,
            start: chapter.content.indexOf(paragraph),
            reason: `与参考文本「${hit.refName}」存在相似片段（Jaccard ${hit.jaccard.toFixed(2)}，最长重合 ${hit.lcs} 字）`,
            suggestion: '改写为原创表达，或确认已获得授权',
            source: 'similarity',
            ruleId: 'similarity.reference',
          })
        }
      }

      if (ownTexts.length) {
        const hit = compareWithOwn(paragraph, ownTexts)
        if (hit.jaccard >= thresholds.jaccardWarn) {
          result.push({
            id: makeFindingId(),
            dimension: 'plagiarism',
            level: 'warn',
            chapterId: chapter.id,
            quote: paragraph.slice(0, 60),
            occurrence: occurrence++,
            start: chapter.content.indexOf(paragraph),
            reason: `与自有作品「${hit.refName}」相似度 ${hit.jaccard.toFixed(2)}`,
            suggestion: '确认是否为有意的复用，否则改写这一段',
            source: 'similarity',
            ruleId: 'similarity.own',
          })
        }
      }
    }
  }
  return result
}

export function buildReport(input: {
  work: Work
  chapters: Chapter[]
  findings: Finding[]
  checklist?: ChecklistItem[]
  droppedQuotes: number
  rulepack: Rulepack
  model: string
  promptVersion: string
  jobId?: string
  batchId?: string
  params?: GenerationParams
}): ComplianceReport {
  const merged = mergeFindings(input.findings)
  const { overall, scores } = scoreFindings(merged)
  const chars = input.chapters.reduce((sum, chapter) => sum + countChars(chapter.content), 0)
  return {
    id: uid('report'),
    workId: input.work.id,
    jobId: input.jobId,
    batchId: input.batchId,
    rulepackVersion: input.rulepack.version,
    promptVersion: input.promptVersion,
    model: input.model,
    params: input.params,
    overall,
    scores,
    findings: merged.sort((a, b) => LEVEL_ORDER[b.level] - LEVEL_ORDER[a.level]),
    checklist: input.checklist,
    stats: { chars, segments: input.chapters.length, droppedQuotes: input.droppedQuotes },
    createdAt: Date.now(),
  }
}
