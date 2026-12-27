/**
 * 跨节句级重复检测：只做本地确定性比较，不调用模型。
 * 把正文归一化为汉字/数字/字母序列，统计新章节的 8-gram 有多少比例在前文出现过。
 */

export const REPEAT_NGRAM_SIZE = 8

/** 超过该重合率视为复用前文句子；真实中文原创通常远低于此值 */
export const CROSS_CHAPTER_REPEAT_LIMIT = 0.2

export function normalizeForRepeat(text: string): string {
  return text.replace(/[^\u4e00-\u9fff0-9a-zA-Z]/g, '')
}

export function buildNgrams(text: string, size = REPEAT_NGRAM_SIZE): Set<string> {
  const normalized = normalizeForRepeat(text)
  const grams = new Set<string>()
  for (let i = 0; i <= normalized.length - size; i += 1) {
    grams.add(normalized.slice(i, i + size))
  }
  return grams
}

/** 新章节与前面全部章节的 8-gram 重合率（0–1） */
export function crossChapterRepeatRate(content: string, previousTexts: string[]): number {
  const own = buildNgrams(content)
  if (!own.size) return 0
  const previous = new Set<string>()
  for (const text of previousTexts) {
    for (const gram of buildNgrams(text)) previous.add(gram)
  }
  if (!previous.size) return 0
  let hit = 0
  for (const gram of own) if (previous.has(gram)) hit += 1
  return hit / own.size
}

export function isRepeatFlagged(rate: number | undefined): boolean {
  return (rate ?? 0) > CROSS_CHAPTER_REPEAT_LIMIT
}

export function formatRepeatRate(rate: number | undefined): string {
  return `${Math.round((rate ?? 0) * 100)}%`
}
