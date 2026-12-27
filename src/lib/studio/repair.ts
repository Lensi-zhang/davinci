import { notifyStudioChange } from './bus'
import { countWords, type Chapter } from './models'
import { repo } from './repo'

/** 只有整段重复且每份内容足够长时才认定为「整节重复」，避免误伤正常的重复短句 */
const MIN_REPEAT_UNIT_CHARS = 200
const MAX_REPEAT_TIMES = 4

function nonEmptyLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function findRepeated(lines: string[], joiner: string): { content: string; times: number } | null {
  for (let times = 2; times <= MAX_REPEAT_TIMES; times += 1) {
    if (lines.length % times !== 0) continue
    const unit = lines.length / times
    if (unit < 1) continue
    const base = lines.slice(0, unit).join(joiner)
    if (base.length < MIN_REPEAT_UNIT_CHARS) continue
    let repeated = true
    for (let copy = 1; copy < times && repeated; copy += 1) {
      if (lines.slice(copy * unit, (copy + 1) * unit).join(joiner) !== base) repeated = false
    }
    if (repeated) return { content: base, times }
  }
  return null
}

/**
 * 检测「同一节正文原样重复 N 遍」：按非空行或空行分块做严格相等比对。
 * 只在整块完全重复、且单份不少于 200 字时命中，不做相似度猜测。
 */
export function collapseRepeatedSection(text: string): { content: string; times: number } | null {
  const trimmed = text.replace(/\r\n/g, '\n').trim()
  if (trimmed.length < MIN_REPEAT_UNIT_CHARS * 2) return null

  const byLine = findRepeated(nonEmptyLines(trimmed), '\n')
  if (byLine) return byLine

  const blocks = trimmed
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
  if (blocks.length >= 2) return findRepeated(blocks, '\n\n')
  return null
}

export type DuplicateRecordGroup = {
  index: number
  /** 保留的那条（正文最多，其次更新时间最新） */
  keep: Chapter
  /** 可安全删除的重复记录：空记录，或与保留记录正文完全相同 */
  removable: Chapter[]
  /** 正文不同、需要人工判断的记录，不自动删 */
  manual: Chapter[]
}

export type DuplicatedBodyIssue = {
  chapter: Chapter
  times: number
  charsAfter: number
}

export type ChapterIssues = {
  duplicateRecords: DuplicateRecordGroup[]
  duplicatedBodies: DuplicatedBodyIssue[]
}

function keepChapter(a: Chapter, b: Chapter): Chapter {
  const diff = countWords(b.content) - countWords(a.content)
  if (diff !== 0) return diff > 0 ? b : a
  return b.updatedAt > a.updatedAt ? b : a
}

/** 只读体检：重复章节记录 + 整节正文重复 */
export function inspectChapterIssues(chapters: Chapter[]): ChapterIssues {
  const groups = new Map<number, Chapter[]>()
  for (const chapter of chapters) {
    const list = groups.get(chapter.index) ?? []
    list.push(chapter)
    groups.set(chapter.index, list)
  }

  const duplicateRecords: DuplicateRecordGroup[] = []
  for (const [index, list] of groups) {
    if (list.length < 2) continue
    const keep = list.reduce(keepChapter)
    const others = list.filter((chapter) => chapter.id !== keep.id)
    const removable = others.filter(
      (chapter) =>
        !chapter.content.trim() || chapter.content.trim() === keep.content.trim(),
    )
    const manual = others.filter(
      (chapter) =>
        Boolean(chapter.content.trim()) && chapter.content.trim() !== keep.content.trim(),
    )
    duplicateRecords.push({ index, keep, removable, manual })
  }
  duplicateRecords.sort((a, b) => a.index - b.index)

  const duplicatedBodies: DuplicatedBodyIssue[] = []
  const seen = new Set<string>()
  for (const chapter of chapters) {
    if (!chapter.content.trim() || seen.has(chapter.id)) continue
    const repeated = collapseRepeatedSection(chapter.content)
    if (!repeated) continue
    seen.add(chapter.id)
    duplicatedBodies.push({
      chapter,
      times: repeated.times,
      charsAfter: countWords(repeated.content),
    })
  }

  return { duplicateRecords, duplicatedBodies }
}

export type RepairResult = {
  removedRecords: number
  collapsedBodies: number
  skipped: number
}

/**
 * 一次性修复已有重复数据：
 * - 同一节的多条记录只保留正文最多的一条；空记录/完全相同记录删除，正文不同的记录保留并计入 skipped
 * - 整节正文原样重复的，只保留一份，并在章节上留下 repairNote 供界面提示
 * 不静默截断正常内容：不同内容的重复记录不会被动。
 */
export async function repairChapterData(workId: string): Promise<RepairResult> {
  const chapters = await repo.listChapters(workId)
  const issues = inspectChapterIssues(chapters)
  const result: RepairResult = { removedRecords: 0, collapsedBodies: 0, skipped: 0 }

  const deleteIds: string[] = []
  for (const group of issues.duplicateRecords) {
    deleteIds.push(...group.removable.map((chapter) => chapter.id))
    result.skipped += group.manual.length
  }
  if (deleteIds.length) {
    await repo.deleteChapters(deleteIds)
    result.removedRecords = deleteIds.length
  }

  const remaining = chapters.filter((chapter) => !deleteIds.includes(chapter.id))
  for (const chapter of remaining) {
    const repeated = collapseRepeatedSection(chapter.content)
    if (!repeated) continue
    await repo.putChapter({
      ...chapter,
      content: repeated.content,
      repairNote: `已合并模型重复输出的 ${repeated.times} 份内容`,
    })
    result.collapsedBodies += 1
  }

  await repo.recalcWorkWords(workId)
  notifyStudioChange()
  return result
}
