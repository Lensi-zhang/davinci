import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { getStudioVersion, subscribeStudioChange } from './bus'
import { StorageError } from './db'
import { jobs } from './jobs/queue'
import type { JobSnapshot } from './jobs/types'
import type {
  Batch,
  BatchReport,
  Chapter,
  ComplianceReport,
  HotSource,
  ReferenceDoc,
  Topic,
  Work,
} from './models'
import { repo } from './repo'

/** 数据变更计数：任何一次写库或任务完成都会 +1，驱动下面的 hook 重读 */
export function useStudioVersion(): number {
  return useSyncExternalStore(subscribeStudioChange, getStudioVersion, getStudioVersion)
}

export function errorMessage(err: unknown): string {
  if (err instanceof StorageError) return err.message
  return (err as Error)?.message || '未知错误'
}

type AsyncState<T> = { data: T; loading: boolean; error: string | null }

/** 极简数据加载 hook：卸载安全 + 全局版本变化时自动重读 */
export function useAsyncData<T>(
  loader: () => Promise<T>,
  initial: T,
  deps: unknown[] = [],
): AsyncState<T> & { reload: () => void } {
  const version = useStudioVersion()
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState<AsyncState<T>>({ data: initial, loading: true, error: null })

  useEffect(() => {
    let alive = true
    setState((prev) => ({ ...prev, loading: true }))
    loader()
      .then((data) => {
        if (alive) setState({ data, loading: false, error: null })
      })
      .catch((err) => {
        if (alive) setState((prev) => ({ ...prev, loading: false, error: errorMessage(err) }))
      })
    return () => {
      alive = false
    }
    // loader 的依赖由调用方通过 deps 显式声明
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, nonce, ...deps])

  const reload = useCallback(() => setNonce((value) => value + 1), [])
  return { ...state, reload }
}

export function useWorks() {
  return useAsyncData<Work[]>(() => repo.listWorks(), [])
}

export function useWork(workId?: string) {
  return useAsyncData<Work | null>(
    () => (workId ? repo.getWork(workId) : Promise.resolve(null)),
    null,
    [workId],
  )
}

export function useChapters(workId?: string) {
  return useAsyncData<Chapter[]>(
    () => (workId ? repo.listChapters(workId) : Promise.resolve([])),
    [],
    [workId],
  )
}

export function useTopics() {
  return useAsyncData<Topic[]>(() => repo.listTopics(), [])
}

export function useHotSources() {
  return useAsyncData<HotSource[]>(() => repo.listHotSources(), [])
}

export function useBatches() {
  return useAsyncData<Batch[]>(() => repo.listBatches(), [])
}

export function useBatch(batchId?: string) {
  return useAsyncData<Batch | null>(
    () => (batchId ? repo.getBatch(batchId) : Promise.resolve(null)),
    null,
    [batchId],
  )
}

export function useBatchReports(batchId?: string) {
  return useAsyncData<BatchReport[]>(
    () => (batchId ? repo.listBatchReports(batchId) : Promise.resolve([])),
    [],
    [batchId],
  )
}

export function useReferences() {
  return useAsyncData<ReferenceDoc[]>(() => repo.listReferences(), [])
}

export function useLatestReport(workId?: string) {
  return useAsyncData<ComplianceReport | null>(
    () => (workId ? repo.latestReport(workId) : Promise.resolve(null)),
    null,
    [workId],
  )
}

export function useReport(reportId?: string) {
  return useAsyncData<ComplianceReport | null>(
    () => (reportId ? repo.getReport(reportId) : Promise.resolve(null)),
    null,
    [reportId],
  )
}

/** 任务队列快照：模块级单例，组件卸载不影响执行 */
export function useJobsSnapshot(): JobSnapshot {
  return useSyncExternalStore(jobs.subscribe, jobs.getSnapshot, jobs.getSnapshot)
}
