/** 本地相似度：3-gram Jaccard + 最长公共子串（只比自有作品库与用户参考库） */
export type SimilarityHit = {
  jaccard: number
  lcs: number
  refName: string
}

const PUNCT = /[\s\u3000-\u303f\uff00-\uffef!-/:-@[-`{-~]/g

export function normalizeForCompare(text: string): string {
  return text.replace(PUNCT, '').toLowerCase()
}

export function grams(text: string, size = 3): Set<string> {
  const normalized = normalizeForCompare(text)
  const set = new Set<string>()
  if (normalized.length < size) {
    if (normalized) set.add(normalized)
    return set
  }
  for (let i = 0; i <= normalized.length - size; i += 1) {
    set.add(normalized.slice(i, i + size))
  }
  return set
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  let shared = 0
  for (const gram of small) if (large.has(gram)) shared += 1
  const union = a.size + b.size - shared
  return union === 0 ? 0 : shared / union
}

export function jaccardOfText(a: string, b: string): number {
  return jaccard(grams(a), grams(b))
}

/**
 * 最长公共子串（滚动数组，O(n*m) 时间、O(m) 空间）。
 * 返回长度与在 a 中的结束位置，便于把命中片段定位回原文。
 */
export function longestCommonSubstring(a: string, b: string): { length: number; aEnd: number } {
  const left = normalizeForCompare(a)
  const right = normalizeForCompare(b)
  if (!left.length || !right.length) return { length: 0, aEnd: 0 }

  let previous = new Uint32Array(right.length + 1)
  let current = new Uint32Array(right.length + 1)
  let best = 0
  let bestEnd = 0

  for (let i = 1; i <= left.length; i += 1) {
    const ch = left[i - 1]
    for (let j = 1; j <= right.length; j += 1) {
      if (ch === right[j - 1]) {
        const value = previous[j - 1] + 1
        current[j] = value
        if (value > best) {
          best = value
          bestEnd = i
        }
      } else {
        current[j] = 0
      }
    }
    const swap = previous
    previous = current
    current = swap
    current.fill(0)
  }

  return { length: best, aEnd: bestEnd }
}

const LCS_GUARD = 0.03

/** 参考库对比：先算 Jaccard，命中下限才做最长公共子串，避免无谓的重计算 */
export function compareWithReferences(
  paragraph: string,
  references: { name: string; text: string }[],
): SimilarityHit {
  let best: SimilarityHit = { jaccard: 0, lcs: 0, refName: '' }
  if (normalizeForCompare(paragraph).length < 20) return best

  for (const reference of references) {
    const score = jaccardOfText(paragraph, reference.text)
    const lcs = score >= LCS_GUARD ? longestCommonSubstring(paragraph, reference.text).length : 0
    if (score > best.jaccard || lcs > best.lcs) {
      best = { jaccard: score, lcs, refName: reference.name }
    }
  }
  return best
}

/** 自有作品库对比：只用 Jaccard（设计约定） */
export function compareWithOwn(paragraph: string, ownTexts: { name: string; text: string }[]): SimilarityHit {
  let best: SimilarityHit = { jaccard: 0, lcs: 0, refName: '' }
  if (normalizeForCompare(paragraph).length < 20) return best
  for (const own of ownTexts) {
    const score = jaccardOfText(paragraph, own.text)
    if (score > best.jaccard) best = { jaccard: score, lcs: 0, refName: own.name }
  }
  return best
}

export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean)
}
