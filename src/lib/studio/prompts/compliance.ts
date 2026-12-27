import type { ChatMessage } from '../../types'
import type { Finding } from '../models'
import { asRecord, asText, extractJsonArray } from './json'

export const COMPLIANCE_PROMPT_VERSION = 'compliance-v2'

export type ParsedFinding = {
  dimension: Finding['dimension']
  level: Finding['level']
  quote: string
  reason: string
  suggestion: string
}

export function buildComplianceMessages(input: {
  systemPrompt: string
  chunkLabel: string
  text: string
  ruleSummary: string
}): ChatMessage[] {
  const { systemPrompt, chunkLabel, text, ruleSummary } = input
  return [
    {
      role: 'system',
      content: `${systemPrompt}

你是中文网络短篇的合规审校员。你的结论只是风险提示，不是平台审核结果。你只输出 JSON。`,
    },
    {
      role: 'user',
      content: `任务：合规审校（${chunkLabel}）

审校维度：
- sensitive：敏感内容（违法、暴力、色情、赌博、涉政等风险表述）
- aiPolicy：AI 生成内容标识与平台规则相关风险
- plagiarism：明显的套作、洗稿、大段雷同（仅凭你已有的文本判断）
- format：会影响读者体验或平台发布的结构问题

当前规则包摘要：
${ruleSummary}

待审文本：
${text}

要求：
- 只指出确实存在的问题，没有问题时输出空数组 []
- quote 必须是上面文本中【原样出现】的片段（8–80 字），用于定位
- 不要编造原文中不存在的句子
- level：block（必须修改）/ warn（建议修改）/ info（提示）
- 只做风险提示，不做「降 AI 率 / 过检测」类建议

只输出 JSON 数组，不要 Markdown 代码块：
[{"dimension": "sensitive", "level": "warn", "quote": "原文片段", "reason": "为什么有风险", "suggestion": "怎么改"}]`,
    },
  ]
}

const DIMENSIONS: Finding['dimension'][] = ['plagiarism', 'sensitive', 'aiPolicy', 'format']
const LEVELS: Finding['level'][] = ['info', 'warn', 'block']

export function parseFindings(raw: string): ParsedFinding[] {
  const list = extractJsonArray(raw)
  return list
    .map((item) => {
      const record = asRecord(item)
      const dimension = asText(record.dimension) as Finding['dimension']
      const level = asText(record.level) as Finding['level']
      const quote = asText(record.quote)
      if (!quote) return null
      if (!DIMENSIONS.includes(dimension) || !LEVELS.includes(level)) return null
      return {
        dimension,
        level,
        quote: quote.slice(0, 200),
        reason: asText(record.reason).slice(0, 300),
        suggestion: asText(record.suggestion).slice(0, 300),
      }
    })
    .filter((item): item is ParsedFinding => Boolean(item))
}
