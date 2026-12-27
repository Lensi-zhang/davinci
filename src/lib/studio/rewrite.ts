import { notifyStudioChange } from './bus'
import { recheckAfterRewrite } from './compliance/recheck'
import { repo } from './repo'

/** 一键重写的改动前快照：存在 meta 里，不新增 store，也不动 IndexedDB 结构 */
export type RewriteSnapshot = {
  id: string
  workId: string
  chapterId: string
  chapterIndex: number
  findingId?: string
  quote: string
  replacement: string
  reason: string
  /** 改动前的整节正文，撤销时原样写回 */
  before: string
  after: string
  createdAt: number
}

const snapshotsKey = (workId: string) => `rewrite-snapshots:${workId}`
const MAX_SNAPSHOTS = 20

export async function listRewriteSnapshots(workId: string): Promise<RewriteSnapshot[]> {
  const list = (await repo.getMeta<RewriteSnapshot[]>(snapshotsKey(workId))) ?? []
  return [...list].sort((a, b) => b.createdAt - a.createdAt)
}

export async function saveRewriteSnapshot(snapshot: RewriteSnapshot): Promise<void> {
  const list = await listRewriteSnapshots(snapshot.workId)
  await repo.setMeta(snapshotsKey(snapshot.workId), [snapshot, ...list].slice(0, MAX_SNAPSHOTS))
}

/** 撤销：只回写正文，正文在改写后被手改过就不覆盖，避免吞掉用户输入 */
export async function undoRewrite(workId: string, snapshotId: string): Promise<boolean> {
  const list = await listRewriteSnapshots(workId)
  const snapshot = list.find((item) => item.id === snapshotId)
  if (!snapshot) return false

  const chapter = await repo.getChapter(snapshot.chapterId)
  if (!chapter || chapter.content !== snapshot.after) return false

  await repo.putChapter({ ...chapter, content: snapshot.before, status: 'edited' })
  await repo.recalcWorkWords(workId)
  await repo.setMeta(
    snapshotsKey(workId),
    list.filter((item) => item.id !== snapshotId),
  )
  await recheckAfterRewrite({ workId, chapterId: snapshot.chapterId })
  notifyStudioChange()
  return true
}
