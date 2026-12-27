import { countChars } from '../text'
import type { Usage } from './models'

export type PriceEntry = {
  inPerMillion: number
  outPerMillion: number
  currency: 'CNY'
}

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
