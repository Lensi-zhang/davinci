import { countChars } from '../text'
import type { PriceEntry, Usage } from './models'

export type { PriceEntry } from './models'

/**
 * 默认价格表刻意留空：不替用户猜单价。
 * 未命中价格时只显示 tokens，费用显示「未配置价格」。
 */
export const DEFAULT_PRICE_TABLE: Record<string, PriceEntry> = {}

/** 上游不给 usage 时按字数估算（中文约 1 字 ≈ 1.5 token） */
export function estimateUsage(promptText: string, outputText: string): Usage {
  const promptTokens = Math.ceil(countChars(promptText) * 1.5)
  const completionTokens = Math.ceil(countChars(outputText) * 1.5)
  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    estimated: true,
  }
}

export function mergeUsage(a?: Usage, b?: Usage): Usage | undefined {
  if (!a) return b
  if (!b) return a
  return {
    promptTokens: (a.promptTokens ?? 0) + (b.promptTokens ?? 0),
    completionTokens: (a.completionTokens ?? 0) + (b.completionTokens ?? 0),
    totalTokens: (a.totalTokens ?? 0) + (b.totalTokens ?? 0),
    estimated: a.estimated || b.estimated,
  }
}

/** 批次成本：把所有任务的 usage 相加（同一任务重试只保留最后一条记录） */
export function sumUsage(list: (Usage | undefined)[]): Usage {
  const total: Usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimated: false }
  let seen = false
  for (const usage of list) {
    if (!usage) continue
    seen = true
    total.promptTokens = (total.promptTokens ?? 0) + (usage.promptTokens ?? 0)
    total.completionTokens = (total.completionTokens ?? 0) + (usage.completionTokens ?? 0)
    total.totalTokens = (total.totalTokens ?? 0) + (usage.totalTokens ?? 0)
    total.estimated = total.estimated || usage.estimated
  }
  return seen ? total : { ...total, estimated: true }
}

export function estimateCostYuan(usage: Usage, price?: PriceEntry): number | null {
  if (!price) return null
  const prompt = ((usage.promptTokens ?? 0) / 1_000_000) * price.inPerMillion
  const completion = ((usage.completionTokens ?? 0) / 1_000_000) * price.outPerMillion
  return prompt + completion
}

export function formatUsage(usage?: Usage): string {
  if (!usage) return '无用量记录'
  const total = usage.totalTokens ?? (usage.promptTokens ?? 0) + (usage.completionTokens ?? 0)
  if (!total) return '无用量记录'
  return `${total.toLocaleString()} tokens${usage.estimated ? '（估算）' : ''}`
}

export function formatCost(usage: Usage | undefined, price?: PriceEntry): string {
  const cost = usage ? estimateCostYuan(usage, price) : null
  if (cost === null) return '未配置价格'
  return `¥${cost.toFixed(4)}`
}
