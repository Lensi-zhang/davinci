import { SCHEMA_VERSION } from './models'

/** IndexedDB 薄封装：建库/迁移、统一 StorageError、按记录读写 */
const DB_NAME = 'davinci-studio'
const DB_VERSION = 2

export type StoreName =
  | 'works'
  | 'chapters'
  | 'topics'
  | 'hotSources'
  | 'jobs'
  | 'batches'
  | 'batchReports'
  | 'refTexts'
  | 'reports'
  | 'meta'

export type StorageErrorCode = 'quota' | 'blocked' | 'version' | 'unknown'

export class StorageError extends Error {
  code: StorageErrorCode

  constructor(code: StorageErrorCode, message: string) {
    super(message)
    this.name = 'StorageError'
    this.code = code
  }
}

type StoreConfig = {
  keyPath: string
  indexes?: { name: string; keyPath: string | string[]; unique?: boolean }[]
}

const STORE_CONFIG: Record<StoreName, StoreConfig> = {
  works: {
    keyPath: 'id',
    indexes: [
      { name: 'updatedAt', keyPath: 'updatedAt' },
      { name: 'status', keyPath: 'status' },
    ],
  },
  chapters: {
    keyPath: 'id',
    indexes: [
      { name: 'workId', keyPath: 'workId' },
      { name: 'workIndex', keyPath: ['workId', 'index'] },
    ],
  },
  topics: {
    keyPath: 'id',
    indexes: [
      { name: 'status', keyPath: 'status' },
      { name: 'createdAt', keyPath: 'createdAt' },
    ],
  },
  hotSources: {
    keyPath: 'id',
    indexes: [{ name: 'capturedAt', keyPath: 'capturedAt' }],
  },
  jobs: {
    keyPath: 'id',
    indexes: [
      { name: 'batchId', keyPath: 'batchId' },
      { name: 'status', keyPath: 'status' },
      { name: 'createdAt', keyPath: 'createdAt' },
    ],
  },
  batches: { keyPath: 'id' },
  batchReports: {
    keyPath: 'id',
    indexes: [
      { name: 'batchId', keyPath: 'batchId' },
      { name: 'createdAt', keyPath: 'createdAt' },
    ],
  },
  refTexts: {
    keyPath: 'id',
    indexes: [{ name: 'addedAt', keyPath: 'addedAt' }],
  },
  reports: {
    keyPath: 'id',
    indexes: [
      { name: 'workId', keyPath: 'workId' },
      { name: 'createdAt', keyPath: 'createdAt' },
    ],
  },
  meta: { keyPath: 'key' },
}

export const STUDIO_STORES = Object.keys(STORE_CONFIG) as StoreName[]

export function isIndexedDBAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null
  } catch {
    return false
  }
}

export function toStorageError(err: unknown): StorageError {
  if (err instanceof StorageError) return err
  const name = (err as { name?: string } | null)?.name ?? ''
  const message = (err as { message?: string } | null)?.message
  if (name === 'QuotaExceededError') {
    return new StorageError('quota', '浏览器本地存储空间不足，请先导出备份并清理旧作品')
  }
  if (name === 'VersionError') {
    return new StorageError('version', '本地数据库版本与当前页面不一致，请刷新页面')
  }
  if (name === 'SecurityError' || name === 'InvalidStateError' || name === 'UnknownError') {
    return new StorageError('blocked', '浏览器禁止了本地数据库（隐私模式或站点设置），作品无法保存')
  }
  return new StorageError('unknown', message || '本地数据库操作失败')
}

let dbPromise: Promise<IDBDatabase> | null = null

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (!isIndexedDBAvailable()) {
      dbPromise = null
      reject(new StorageError('blocked', '当前浏览器不支持 IndexedDB，无法使用工作室'))
      return
    }

    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch (err) {
      dbPromise = null
      reject(toStorageError(err))
      return
    }

    request.onupgradeneeded = () => {
      const db = request.result
      for (const name of STUDIO_STORES) {
        if (db.objectStoreNames.contains(name)) continue
        const config = STORE_CONFIG[name]
        const store = db.createObjectStore(name, { keyPath: config.keyPath })
        for (const index of config.indexes ?? []) {
          store.createIndex(index.name, index.keyPath, { unique: Boolean(index.unique) })
        }
      }
    }

    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      resolve(db)
    }

    request.onerror = () => {
      dbPromise = null
      reject(toStorageError(request.error))
    }

    request.onblocked = () => {
      dbPromise = null
      reject(new StorageError('blocked', '其他标签页正在升级本地数据库，请关闭多余标签页后刷新'))
    }
  })
  return dbPromise
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(toStorageError(request.error))
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(toStorageError(tx.error))
    tx.onabort = () => reject(toStorageError(tx.error))
  })
}

/** 校验 meta 中的 schemaVersion，防止代码回退后误用高版本库 */
export async function assertSchema(): Promise<void> {
  const record = await getRecord<{ key: string; value: number }>('meta', 'schemaVersion')
  if (!record) {
    await putRecord('meta', { key: 'schemaVersion', value: SCHEMA_VERSION, updatedAt: Date.now() })
    return
  }
  if (Number(record.value) > SCHEMA_VERSION) {
    throw new StorageError(
      'version',
      `本地数据库版本（${record.value}）高于当前页面（${SCHEMA_VERSION}），请使用最新版本打开`,
    )
  }
  if (Number(record.value) < SCHEMA_VERSION) {
    await putRecord('meta', { key: 'schemaVersion', value: SCHEMA_VERSION, updatedAt: Date.now() })
  }
}

export async function getRecord<T>(store: StoreName, key: IDBValidKey): Promise<T | null> {
  const db = await openDb()
  const tx = db.transaction(store, 'readonly')
  const result = await requestToPromise<T | undefined>(tx.objectStore(store).get(key))
  return result ?? null
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb()
  const tx = db.transaction(store, 'readonly')
  return requestToPromise<T[]>(tx.objectStore(store).getAll())
}

export async function getAllByIndex<T>(
  store: StoreName,
  indexName: string,
  key: IDBValidKey,
): Promise<T[]> {
  const db = await openDb()
  const tx = db.transaction(store, 'readonly')
  return requestToPromise<T[]>(tx.objectStore(store).index(indexName).getAll(key))
}

export async function putRecord<T>(store: StoreName, value: T): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).put(value)
  await txDone(tx)
}

export async function putRecords<T>(store: StoreName, values: T[]): Promise<void> {
  if (!values.length) return
  const db = await openDb()
  const tx = db.transaction(store, 'readwrite')
  const objectStore = tx.objectStore(store)
  for (const value of values) objectStore.put(value)
  await txDone(tx)
}

export async function deleteRecord(store: StoreName, key: IDBValidKey): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).delete(key)
  await txDone(tx)
}

export async function deleteRecords(store: StoreName, keys: IDBValidKey[]): Promise<void> {
  if (!keys.length) return
  const db = await openDb()
  const tx = db.transaction(store, 'readwrite')
  const objectStore = tx.objectStore(store)
  for (const key of keys) objectStore.delete(key)
  await txDone(tx)
}

export async function clearStore(store: StoreName): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).clear()
  await txDone(tx)
}

/** 主要给自动化验收用：关闭连接并重置单例 */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return
  try {
    const db = await dbPromise
    db.close()
  } catch {
    /* 打不开就无需关闭 */
  }
  dbPromise = null
}
