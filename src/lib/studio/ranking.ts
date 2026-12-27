/** 手动录入榜单的解析：只处理用户粘贴的文本，不做任何抓取 */
export type RankingEntry = { title: string; heat?: string; extra?: string }

export type RankingParseResult = {
  entries: RankingEntry[]
  errors: { line: number; message: string }[]
}

const INDEX_PREFIX = /^\s*\d+\s*[.、)．]\s*/
const SEPARATOR = /[\t,，|｜]/

function cleanCell(cell: string): string {
  return cell.trim().replace(/^["'“”]+|["'“”]+$/g, '').trim()
}

/**
 * 支持的行格式：
 *   1. 标题
 *   2、标题，热度
 *   标题<TAB>热度
 *   标题,热度,备注
 * 空行与 # 开头视为注释；首行若为「标题/热度」表头则跳过。
 */
export function parseRanking(input: string): RankingParseResult {
  const entries: RankingEntry[] = []
  const errors: { line: number; message: string }[] = []
  const lines = input.replace(/\r\n/g, '\n').split('\n')

  lines.forEach((raw, i) => {
    const lineNo = i + 1
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) return

    const withoutIndex = trimmed.replace(INDEX_PREFIX, '')
    const cells = withoutIndex.split(SEPARATOR).map(cleanCell)
    const title = cells[0] ?? ''
    if (!title) {
      errors.push({ line: lineNo, message: '标题为空' })
      return
    }
    if (title.length > 60) {
      errors.push({ line: lineNo, message: '标题超过 60 字，已忽略' })
      return
    }
    if (title === '标题' && /热度|排名/.test(cells[1] ?? '')) return

    const heat = cells[1] || undefined
    const extra = cells.slice(2).filter(Boolean).join(' ')
    entries.push({ title, heat, extra: extra || undefined })
  })

  return { entries, errors }
}

/** 榜单转成模型可读的紧凑文本，控制 token 占用 */
export function rankingToPrompt(entries: RankingEntry[], limit = 60): string {
  return entries
    .slice(0, limit)
    .map((entry, i) => {
      const heat = entry.heat ? `（热度 ${entry.heat}）` : ''
      return `${i + 1}. ${entry.title}${heat}`
    })
    .join('\n')
}
