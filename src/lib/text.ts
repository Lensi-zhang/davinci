export function uid(prefix = 'doc'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

/** 中文字符按字计，英文/数字按词计 */
export function countChars(text: string): number {
  if (!text) return 0
  const cjk = text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3000-\u303f]/g)
  const latin = text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)
  return (cjk ? cjk.length : 0) + (latin ? latin.length : 0)
}

export function tail(text: string, limit: number): string {
  if (text.length <= limit) return text
  return text.slice(text.length - limit)
}

export function clip(text: string, limit: number): string {
  if (text.length <= limit) return text
  return `${text.slice(0, limit)}\n\n（以上为节选，原文已超出单次处理长度）`
}

/** 番茄短篇常见的「一句一行」排版：按句末标点断行，保留对话引号 */
export function toOneSentencePerLine(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\n{2,}/g, '\n').trim()
  if (!normalized) return ''
  const lines = normalized
    .split('\n')
    .flatMap((line) => {
      const clean = line.trim()
      if (!clean) return []
      return clean
        .replace(/([。！？!?…]+[」』”"']?)/g, '$1\n')
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean)
    })
  return lines.join('\n')
}
