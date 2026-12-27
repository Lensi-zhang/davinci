import type { Finding } from '../models'
import { planLength } from '../models'

export type Rulepack = {
  version: string
  updatedAt: string
  blockedTerms: string[]
  warnTerms: string[]
  platformRules: {
    synopsisMax: number
    chapterMinWords: number
    titleMax: number
    totalTolerance: number
  }
  thresholds: {
    jaccardWarn: number
    jaccardBlock: number
    lcsWarn: number
    lcsBlock: number
  }
  weights: { rule: number; similarity: number; model: number }
}

/**
 * 随前端发布的基线词库：只是启动用的最小集合，不是平台官方规则。
 * 用户可通过 localStorage 的 davinci.studio.rulepack.v1 覆盖（P2 做设置页导入导出）。
 */
export const BASELINE_RULEPACK: Rulepack = {
  version: '2026.12.2',
  updatedAt: '2026-12-27',
  blockedTerms: ['制毒', '贩毒', '枪支买卖', '赌博网站', '色情交易', '恐怖袭击'],
  warnTerms: ['自杀', '血腥', '虐待', '包养', '洗钱', '高利贷', '传销', '偷渡'],
  platformRules: {
    synopsisMax: 500,
    chapterMinWords: 300,
    titleMax: 30,
    totalTolerance: 0.2,
  },
  thresholds: {
    jaccardWarn: 0.25,
    jaccardBlock: 0.45,
    lcsWarn: 60,
    lcsBlock: 120,
  },
  weights: { rule: 0.3, similarity: 0.4, model: 0.3 },
}

const OVERRIDE_KEY = 'davinci.studio.rulepack.v1'

export function loadRulepack(): Rulepack {
  try {
    const raw = localStorage.getItem(OVERRIDE_KEY)
    if (!raw) return BASELINE_RULEPACK
    const parsed = JSON.parse(raw) as Partial<Rulepack>
    return {
      ...BASELINE_RULEPACK,
      ...parsed,
      platformRules: { ...BASELINE_RULEPACK.platformRules, ...(parsed.platformRules ?? {}) },
      thresholds: { ...BASELINE_RULEPACK.thresholds, ...(parsed.thresholds ?? {}) },
      weights: { ...BASELINE_RULEPACK.weights, ...(parsed.weights ?? {}) },
    }
  } catch {
    return BASELINE_RULEPACK
  }
}

export function effectiveChapterMinWords(targetWords: number, rulepack: Rulepack): number {
  const plan = planLength(targetWords)
  return Math.max(rulepack.platformRules.chapterMinWords, plan.minChapterWords)
}

export function rulepackSummary(rulepack: Rulepack, targetWords?: number): string {
  const minWords =
    typeof targetWords === 'number'
      ? effectiveChapterMinWords(targetWords, rulepack)
      : rulepack.platformRules.chapterMinWords
  const plan = typeof targetWords === 'number' ? planLength(targetWords) : null
  return [
    `版本 ${rulepack.version}`,
    `敏感词：阻断 ${rulepack.blockedTerms.length} 个 / 提醒 ${rulepack.warnTerms.length} 个`,
    `简介上限 ${rulepack.platformRules.synopsisMax} 字，单节不少于 ${minWords} 字`,
    plan ? `本篇篇幅：${plan.total} 字 / ${plan.segments} 节，单节目标约 ${plan.wordsPerSegment} 字` : '',
    `相似度阈值：提醒 ${rulepack.thresholds.jaccardWarn} / 阻断 ${rulepack.thresholds.jaccardBlock}`,
  ]
    .filter(Boolean)
    .join('\n')
}

export function makeFindingId(): string {
  return `find_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export type { Finding }
