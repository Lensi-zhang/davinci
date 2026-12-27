import {
  AI_EXPLICIT_TEXT,
  TARGET_TOLERANCE,
  countWords,
  planLength,
  type Chapter,
  type ComplianceReport,
  type Work,
} from '../models'
import { toOneSentencePerLine } from '../../text'
import { collapseRepeatedSection } from '../repair'
import { hashText, openThreads } from '../story'

export type TomatoExportOptions = {
  /** 显式标识：在正文前后加文字声明 */
  includeAiDisclosure?: boolean
  /** 隐式元数据：在导出文件内嵌生成信息 */
  includeAiMetadata?: boolean
  /** 一句一行排版（番茄短篇常见格式） */
  oneSentencePerLine?: boolean
}

export type TomatoBuildResult = {
  text: string
  warnings: string[]
}

const CN_DIGITS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

function chapterLabel(index: number): string {
  if (index >= 1 && index <= CN_DIGITS.length) return `${CN_DIGITS[index - 1]}、`
  return `${index}、`
}

export function explicitLabelText(work: Work): string {
  const explicit = work.aiLabel?.explicit
  const text = explicit?.text?.trim() || AI_EXPLICIT_TEXT
  return `【AI 生成声明】${text}`
}

/** 隐式元数据：txt 没有文件级元数据，用固定信息块承载，便于下游追溯 */
export function buildAiMetadata(work: Work, chapters: Chapter[]): string {
  const label = work.aiLabel
  const records = label?.records ?? []
  const models = [...new Set(records.map((record) => record.model).filter(Boolean))]
  const versions = [...new Set(records.map((record) => record.promptVersion).filter(Boolean))]
  const content = [...chapters]
    .sort((a, b) => a.index - b.index)
    .map((chapter) => chapter.content)
    .join('\n')
  return [
    '【AI 生成信息（隐式标识）】',
    `生成工具：${label?.implicit.generator || '达芬奇 · AI 写作工作室'}`,
    `生成模型：${models.length ? models.join('、') : '未记录'}`,
    `提示词版本：${versions.length ? versions.join('、') : '未记录'}`,
    `生成记录：${records.length} 条`,
    `生成时间：${records.length ? new Date(Math.min(...records.map((r) => r.generatedAt))).toISOString() : '未记录'}`,
    `内容摘要：${hashText(content)}`,
    '说明：本块为隐式标识，用于说明 AI 参与情况，请勿删除。',
  ].join('\n')
}

export function collectExportWarnings(
  work: Work,
  chapters: Chapter[],
  options: TomatoExportOptions = {},
): string[] {
  const warnings: string[] = []
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const total = sorted.reduce((sum, chapter) => sum + chapter.words, 0)
  const plan = planLength(work.targetWords)

  if (!sorted.length) warnings.push('作品还没有任何章节')
  if (sorted.length && sorted.length !== plan.segments) {
    warnings.push(`当前 ${sorted.length} 节，与档位公式的 ${plan.segments} 节不一致`)
  }
  if (!work.synopsis.trim()) warnings.push('简介为空，番茄后台通常需要填写')
  if (work.synopsis.length > 500) warnings.push(`简介 ${work.synopsis.length} 字，可能超出平台限制`)
  if (work.title.length > 30) warnings.push('书名超过 30 字，建议压缩')

  sorted.forEach((chapter) => {
    if (!chapter.words) warnings.push(`第 ${chapter.index} 节没有正文`)
    else if (chapter.words < plan.minChapterWords) {
      warnings.push(`第 ${chapter.index} 节 ${chapter.words} 字，低于档位下限 ${plan.minChapterWords}`)
    }
    if (chapter.title.length > 30) warnings.push(`第 ${chapter.index} 节标题超过 30 字`)
  })

  if (plan.total > 0) {
    const ratio = total / plan.total
    if (Math.abs(ratio - 1) > TARGET_TOLERANCE) {
      warnings.push(
        `总字数 ${total} 与目标 ${plan.total} 相差超过 ${Math.round(TARGET_TOLERANCE * 100)}%`,
      )
    }
  }

  const label = work.aiLabel
  const aiChapters = sorted.filter((chapter) => chapter.aiAssisted)
  if (aiChapters.length && label?.explicit.enabled && options.includeAiDisclosure === false) {
    warnings.push('显式 AI 标识已开启但本次导出被关闭，请自行确认平台要求')
  }
  if (aiChapters.length && !label?.explicit.enabled) {
    warnings.push('显式 AI 标识未开启，导出文本不会附带声明')
  }
  if (label?.implicit.enabled && options.includeAiMetadata === false) {
    warnings.push('隐式元数据已开启但本次导出被关闭')
  }

  const open = openThreads(work.storyState)
  if (open.length) warnings.push(`伏笔账本还有 ${open.length} 条未回收`)

  // 重复数据不静默导出：提示先回作品页修复
  const counts = new Map<number, number>()
  sorted.forEach((chapter) => counts.set(chapter.index, (counts.get(chapter.index) ?? 0) + 1))
  const dupIndexes = [...counts.entries()].filter(([, count]) => count > 1).map(([index]) => index)
  if (dupIndexes.length) {
    warnings.push(`第 ${dupIndexes.join('、')} 节存在重复章节记录，导出前请先修复重复数据`)
  }
  sorted.forEach((chapter) => {
    if (collapseRepeatedSection(chapter.content)) {
      warnings.push(`第 ${chapter.index} 节正文疑似整节重复，导出前请先修复重复数据`)
    }
  })
  return warnings
}

/** 番茄后台的粘贴骨架：显式声明 → 标题 → 简介 → 分节正文 → 字数 → 隐式元数据 */
export function buildTomatoText(
  work: Work,
  chapters: Chapter[],
  options: TomatoExportOptions = {},
): TomatoBuildResult {
  const label = work.aiLabel
  const includeDisclosure = (options.includeAiDisclosure ?? true) && label?.explicit.enabled !== false
  const includeMetadata = (options.includeAiMetadata ?? true) && label?.implicit.enabled !== false
  const oneSentence = options.oneSentencePerLine ?? true
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const lines: string[] = []
  const disclosureAtStart = includeDisclosure && label?.explicit.position === 'start'

  if (disclosureAtStart) {
    lines.push(explicitLabelText(work))
    lines.push('')
  }

  lines.push(work.title || '未命名作品')
  lines.push('')
  lines.push(`【简介】${work.synopsis.trim() || '（未填写简介）'}`)
  if (work.tags.length) lines.push(`【标签】${work.tags.join(' ')}`)
  if (work.penName?.trim()) lines.push(`【作者】${work.penName.trim()}`)
  lines.push('')

  sorted.forEach((chapter) => {
    const title = chapter.title.trim()
    lines.push(title ? `${chapterLabel(chapter.index)}${title}` : chapterLabel(chapter.index).replace('、', ''))
    lines.push('')
    const body = chapter.content.trim()
    lines.push(oneSentence ? toOneSentencePerLine(body) : body)
    lines.push('')
  })

  const total = sorted.reduce((sum, chapter) => sum + countWords(chapter.content), 0)
  lines.push(`（全文 ${total.toLocaleString()} 字）`)

  if (includeDisclosure && !disclosureAtStart) {
    lines.push('')
    lines.push(explicitLabelText(work))
  }
  if (includeMetadata) {
    lines.push('')
    lines.push(buildAiMetadata(work, sorted))
  }

  const warnings = collectExportWarnings(work, chapters, options)
  const text = `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
  return { text, warnings }
}

/** 导出前的二次确认条件：未终审、结论阻断、或被驳回 */
export function exportNeedsConfirm(report: ComplianceReport | null): string | null {
  if (!report) return '这篇作品还没有合规报告'
  if (!report.reviewer) return '合规报告尚未人工终审'
  if (report.overall === 'block') return '合规报告结论为「阻断」'
  if (report.reviewer.decision === 'need_edit') return '人工终审结论为「需修改」'
  return null
}
