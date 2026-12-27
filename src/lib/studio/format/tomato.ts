import { TARGET_TOLERANCE, countWords, type Chapter, type ComplianceReport, type Work } from '../models'

export type TomatoExportOptions = {
  includeAiDisclosure?: boolean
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

export function collectExportWarnings(
  work: Work,
  chapters: Chapter[],
  options: TomatoExportOptions = {},
): string[] {
  const warnings: string[] = []
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const total = sorted.reduce((sum, chapter) => sum + chapter.words, 0)

  if (!sorted.length) warnings.push('作品还没有任何章节')
  if (!work.synopsis.trim()) warnings.push('简介为空，番茄后台通常需要填写')
  if (work.synopsis.length > 500) warnings.push(`简介 ${work.synopsis.length} 字，可能超出平台限制`)
  if (work.title.length > 30) warnings.push('书名超过 30 字，建议压缩')

  sorted.forEach((chapter) => {
    if (!chapter.words) warnings.push(`第 ${chapter.index} 节没有正文`)
    if (chapter.title.length > 30) warnings.push(`第 ${chapter.index} 节标题超过 30 字`)
  })

  if (work.targetWords > 0) {
    const ratio = total / work.targetWords
    if (Math.abs(ratio - 1) > TARGET_TOLERANCE) {
      warnings.push(
        `总字数 ${total} 与目标 ${work.targetWords} 相差超过 ${Math.round(TARGET_TOLERANCE * 100)}%`,
      )
    }
  }
  if (work.aiDisclosure !== 'declared') {
    warnings.push('AI 生成标识尚未声明，导出文本会保留提示')
  }
  if (options.includeAiDisclosure === false) {
    warnings.push('已关闭 AI 生成说明段落，请自行确认平台要求')
  }
  return warnings
}

/** 番茄后台的粘贴骨架：标题 → 简介 → 标签 → 分节正文 → 字数 → AI 声明 */
export function buildTomatoText(
  work: Work,
  chapters: Chapter[],
  options: TomatoExportOptions = {},
): TomatoBuildResult {
  const includeAiDisclosure = options.includeAiDisclosure ?? true
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const lines: string[] = []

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
    lines.push(chapter.content.trim())
    lines.push('')
  })

  const total = sorted.reduce((sum, chapter) => sum + countWords(chapter.content), 0)
  lines.push(`（全文 ${total.toLocaleString()} 字）`)

  if (includeAiDisclosure) {
    lines.push('')
    lines.push('【AI 生成说明】本文由 AI 辅助生成并经人工审校。')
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
