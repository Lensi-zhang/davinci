import { countWords, type Chapter, type Finding, type Work } from '../models'
import { effectiveChapterMinWords, makeFindingId, type Rulepack } from './rulepack'

function finding(input: Omit<Finding, 'id' | 'source'> & { id?: string }): Finding {
  const { id, ...rest } = input
  return { id: id ?? makeFindingId(), source: 'rule', ...rest }
}

function occurrences(text: string, term: string, limit: number): number[] {
  const starts: number[] = []
  if (!term) return starts
  let from = 0
  while (starts.length < limit) {
    const index = text.indexOf(term, from)
    if (index < 0) break
    starts.push(index)
    from = index + term.length
  }
  return starts
}

function termFindings(chapter: Chapter, terms: string[], level: 'block' | 'warn', ruleId: string): Finding[] {
  const result: Finding[] = []
  for (const term of terms) {
    occurrences(chapter.content, term, 3).forEach((start, i) => {
      result.push(
        finding({
          dimension: 'sensitive',
          level,
          chapterId: chapter.id,
          quote: term,
          occurrence: i + 1,
          start,
          reason: `命中${level === 'block' ? '阻断' : '提醒'}词「${term}」`,
          suggestion: '替换为不含风险指向的表达，或删去该情节',
          ruleId,
        }),
      )
    })
  }
  return result
}

function formatFindings(
  work: Work,
  chapters: Chapter[],
  rulepack: Rulepack,
  minChapterWords: number,
): Finding[] {
  const result: Finding[] = []
  const rules = rulepack.platformRules

  if (!work.synopsis.trim()) {
    result.push(
      finding({
        dimension: 'format',
        level: 'warn',
        quote: work.title,
        occurrence: 1,
        reason: '简介为空，导出与平台发布都会受阻',
        suggestion: '用两三句话写清主角、困境与悬念',
        ruleId: 'format.synopsis.empty',
      }),
    )
  } else if (work.synopsis.length > rules.synopsisMax) {
    result.push(
      finding({
        dimension: 'format',
        level: 'warn',
        quote: work.synopsis.slice(0, 40),
        occurrence: 1,
        reason: `简介 ${work.synopsis.length} 字，超过规则包上限 ${rules.synopsisMax}`,
        suggestion: '压缩到两三句，只保留最有钩子的信息',
        ruleId: 'format.synopsis.long',
      }),
    )
  }

  if (work.title.length > rules.titleMax) {
    result.push(
      finding({
        dimension: 'format',
        level: 'info',
        quote: work.title,
        occurrence: 1,
        reason: `书名 ${work.title.length} 字，可能超出平台展示长度`,
        suggestion: `压缩到 ${rules.titleMax} 字以内`,
        ruleId: 'format.title.long',
      }),
    )
  }

  const seen = new Map<string, Chapter>()
  for (const chapter of chapters) {
    if (!chapter.content.trim()) {
      result.push(
        finding({
          dimension: 'format',
          level: 'warn',
          chapterId: chapter.id,
          quote: chapter.title || `第 ${chapter.index} 节`,
          occurrence: 1,
          reason: '这一节还没有正文',
          suggestion: '生成或手写正文后再导出',
          ruleId: 'format.chapter.empty',
        }),
      )
      continue
    }
    const words = countWords(chapter.content)
    if (words < minChapterWords) {
      result.push(
        finding({
          dimension: 'format',
          level: 'warn',
          chapterId: chapter.id,
          quote: chapter.content.trim().slice(0, 40),
          occurrence: 1,
          start: 0,
          reason: `本节 ${words} 字，低于当前篇幅档位下限 ${minChapterWords}`,
          suggestion: '补充细节或合并到相邻章节',
          ruleId: 'format.chapter.short',
        }),
      )
    }

    for (const paragraph of chapter.content.split(/\n+/)) {
      const clean = paragraph.trim()
      if (clean.length < 30) continue
      const previous = seen.get(clean)
      if (previous) {
        result.push(
          finding({
            dimension: 'format',
            level: 'warn',
            chapterId: chapter.id,
            quote: clean.slice(0, 60),
            occurrence: 1,
            start: chapter.content.indexOf(clean),
            reason: `与第 ${previous.index} 节存在完全重复的段落`,
            suggestion: '删去重复段落，或改写为推进情节的新内容',
            ruleId: 'format.paragraph.duplicate',
          }),
        )
      } else {
        seen.set(clean, chapter)
      }
    }
  }
  return result
}

function aiPolicyFindings(work: Work, chapters: Chapter[]): Finding[] {
  const aiChapters = chapters.filter((chapter) => chapter.aiAssisted)
  if (!aiChapters.length) return []

  const label = work.aiLabel
  const first = aiChapters[0]
  const quote = first.content.trim().slice(0, 40) || first.title

  if (!label?.explicit.enabled) {
    return [
      finding({
        dimension: 'aiPolicy',
        level: 'warn',
        chapterId: first.id,
        quote,
        occurrence: 1,
        start: 0,
        reason: `已有 ${aiChapters.length} 节由 AI 生成，但未开启显式标识（GB 45438-2025）`,
        suggestion: '在作品页开启「显式标识」，导出时会保留 AI 生成声明',
        ruleId: 'ai.explicit.missing',
      }),
    ]
  }
  const result: Finding[] = []
  if (!label.implicit.enabled) {
    result.push(
      finding({
        dimension: 'aiPolicy',
        level: 'info',
        chapterId: first.id,
        quote,
        occurrence: 1,
        start: 0,
        reason: '隐式元数据未开启，导出文件不会内嵌生成信息',
        suggestion: '开启「隐式元数据」，便于追溯生成记录',
        ruleId: 'ai.implicit.missing',
      }),
    )
  }
  const recorded = new Set(label.records.map((record) => record.chapterId))
  const missing = aiChapters.filter((chapter) => !recorded.has(chapter.id))
  if (missing.length) {
    result.push(
      finding({
        dimension: 'aiPolicy',
        level: 'info',
        chapterId: missing[0].id,
        quote: missing[0].content.trim().slice(0, 40) || missing[0].title,
        occurrence: 1,
        start: 0,
        reason: `${missing.length} 节 AI 正文缺少生成记录（模型/提示词版本/时间）`,
        suggestion: '重新生成这些章节，或在终审备注中说明来源',
        ruleId: 'ai.record.missing',
      }),
    )
  }
  return result
}

/** A. 本地确定性规则：敏感词 / 格式 / AI 标识 */
export function scanLocalRules(work: Work, chapters: Chapter[], rulepack: Rulepack): Finding[] {
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const minChapterWords = effectiveChapterMinWords(work.targetWords, rulepack)
  const result: Finding[] = [
    ...formatFindings(work, sorted, rulepack, minChapterWords),
    ...aiPolicyFindings(work, sorted),
  ]

  for (const chapter of sorted) {
    if (!chapter.content) continue
    result.push(...termFindings(chapter, rulepack.blockedTerms, 'block', 'term.blocked'))
    result.push(...termFindings(chapter, rulepack.warnTerms, 'warn', 'term.warn'))
  }
  return result
}
