/** 模型输出里抠 JSON：容忍代码块围栏与前后解释 */
export function extractJsonValue(raw: string): unknown {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim()
  const arrayStart = cleaned.indexOf('[')
  const objectStart = cleaned.indexOf('{')
  if (arrayStart < 0 && objectStart < 0) throw new Error('模型没有返回可解析的 JSON')

  const useArray = arrayStart >= 0 && (objectStart < 0 || arrayStart < objectStart)
  const start = useArray ? arrayStart : objectStart
  const end = useArray ? cleaned.lastIndexOf(']') : cleaned.lastIndexOf('}')
  if (end <= start) throw new Error('模型返回的 JSON 结构不完整，请重试')

  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as unknown
  } catch {
    throw new Error('模型返回的 JSON 无法解析，请重试')
  }
}

export function extractJsonArray(raw: string): unknown[] {
  const value = extractJsonValue(raw)
  if (!Array.isArray(value)) throw new Error('模型返回的不是数组，请重试')
  return value
}

export function asText(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

export function asTextList(value: unknown, limit = 5): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => asText(item))
    .filter(Boolean)
    .slice(0, limit)
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}
