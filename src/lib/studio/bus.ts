/** 工作室数据变更广播：领域层与队列都能通知 UI 重新读库，避免循环依赖 */
let version = 0
const listeners = new Set<() => void>()

export function notifyStudioChange(): void {
  version += 1
  for (const listener of listeners) listener()
}

export function subscribeStudioChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getStudioVersion(): number {
  return version
}
