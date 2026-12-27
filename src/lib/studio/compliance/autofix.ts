import type { Finding } from '../models'

/**
 * 是否开放「一键重写」：只有能定位到正文片段、且改这一片段就能解决的问题才自动修。
 * 篇幅/结构类格式问题、AI 标识问题、审校失败等需要人工判断，保持仅提示。
 */
export function isAutoFixable(finding: Finding): boolean {
  if (!finding.chapterId || !finding.quote.trim()) return false
  if (finding.dimension === 'aiPolicy') return false
  if (finding.ruleId?.startsWith('format.') || finding.ruleId?.startsWith('ai.')) return false
  if (finding.ruleId === 'model.chunk.failed') return false
  if (finding.source === 'rule') {
    return finding.ruleId === 'term.blocked' || finding.ruleId === 'term.warn'
  }
  if (finding.source === 'similarity') return true
  // 模型建议里只有具体的敏感表述与雷同表述可自动改，结构性建议仍留给人工
  return finding.dimension === 'sensitive' || finding.dimension === 'plagiarism'
}
