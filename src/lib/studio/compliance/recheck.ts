import type { ComplianceReport, Finding } from '../models'
import { loadReferenceTexts } from '../references'
import { repo } from '../repo'
import { buildMechanicalChecklist } from './checklist'
import { loadRulepack } from './rulepack'
import { scanLocalRules } from './rules'
import { buildReport, buildSimilarityFindings, locateQuote, validateQuoteFindings } from './scoring'

/**
 * 重写后的复检：规则与相似度按最新正文全量重跑，模型结论不重新调用（省一次全篇审校），
 * 只把还能在原文定位到的引用留下；被重写掉的那条会自动消失。
 */
export async function recheckAfterRewrite(input: {
  workId: string
  chapterId: string
  /** 本次被重写掉的那条模型问题：即使同样文字在别处还出现，也视为已处理 */
  resolvedFindingId?: string
}): Promise<ComplianceReport | null> {
  const work = await repo.getWork(input.workId)
  if (!work) return null
  const previous = await repo.latestReport(input.workId)
  if (!previous) return null

  const chapters = await repo.listChapters(input.workId)
  const rulepack = loadRulepack()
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
  const references = await loadReferenceTexts()
  findings.push(...buildSimilarityFindings({ chapters, ownTexts, references, rulepack }))

  const chapterText = new Map<string, string>(chapters.map((chapter) => [chapter.id, chapter.content]))
  const modelFindings = previous.findings
    .filter((item) => item.source === 'model' && item.id !== input.resolvedFindingId)
    .map((item) => {
      const text = item.chapterId ? chapterText.get(item.chapterId) : undefined
      const start = text ? locateQuote(text, item.quote, item.occurrence) : -1
      return { ...item, start: start >= 0 ? start : undefined }
    })
  const validatedModel = validateQuoteFindings(modelFindings, chapterText)

  const merged = [...findings, ...validatedModel.kept]
  const checklist = buildMechanicalChecklist({ work, chapters, rulepack, findings: merged })
  const next = buildReport({
    work,
    chapters,
    findings: merged,
    checklist,
    droppedQuotes: previous.stats.droppedQuotes,
    rulepack,
    model: previous.model,
    promptVersion: previous.promptVersion,
    jobId: previous.jobId,
    batchId: previous.batchId,
    params: previous.params,
  })

  // 覆盖同一份报告：id / 创建时间 / 人工终审记录保持不变，界面不会因为重写多出一份报告
  const updated: ComplianceReport = {
    ...next,
    id: previous.id,
    createdAt: previous.createdAt,
    reviewer: previous.reviewer,
  }
  await repo.addReport(updated)
  return updated
}
