import { countChars, uid } from '../text'
import { notifyStudioChange } from './bus'
import type { ReferenceDoc } from './models'
import { loadPref, savePref } from './pref'
import { repo } from './repo'

/** 单篇参考文本上限：相似度是 O(n*m)，过大文本会让本地比对卡死 */
export const MAX_REFERENCE_CHARS = 200_000

/** 供合规与复检使用的参考文本；只读 IndexedDB，不再读 localStorage */
export async function loadReferenceTexts(): Promise<{ name: string; text: string }[]> {
  const docs = await repo.listReferences()
  return docs.map((doc) => ({ name: doc.name, text: doc.text }))
}

export async function importReferenceText(
  name: string,
  raw: string,
): Promise<ReferenceDoc | null> {
  const text = raw.replace(/\r\n/g, '\n').trim()
  if (!text) return null
  const clipped = text.slice(0, MAX_REFERENCE_CHARS)
  const doc: ReferenceDoc = {
    id: uid('ref'),
    name: name.trim() || '未命名参考文本',
    text: clipped,
    chars: countChars(clipped),
    addedAt: Date.now(),
  }
  await repo.putReference(doc)
  notifyStudioChange()
  return doc
}

export async function importReferenceFile(file: File): Promise<ReferenceDoc | null> {
  const text = await file.text()
  return importReferenceText(file.name.replace(/\.[^.]+$/, ''), text)
}

export async function removeReference(id: string): Promise<void> {
  await repo.deleteReference(id)
  notifyStudioChange()
}

/** 一次性把旧版 localStorage pref.referenceTexts 迁到 IndexedDB，迁移后清空 pref */
export async function migratePrefReferences(): Promise<number> {
  const migrated = await repo.getMeta<boolean>('references.migrated')
  if (migrated) return 0
  const pref = loadPref()
  let count = 0
  for (const item of pref.referenceTexts) {
    if (!item?.text?.trim()) continue
    await repo.putReference({
      id: uid('ref'),
      name: item.name?.trim() || '旧版参考文本',
      text: item.text,
      chars: countChars(item.text),
      addedAt: item.addedAt ?? Date.now(),
    })
    count += 1
  }
  if (pref.referenceTexts.length) {
    savePref({ ...pref, referenceTexts: [] })
  }
  await repo.setMeta('references.migrated', true)
  if (count) notifyStudioChange()
  return count
}
