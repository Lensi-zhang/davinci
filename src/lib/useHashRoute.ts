import { useEffect, useState } from 'react'

export type Route = {
  view: 'write' | 'studio'
  /** studio 下的子路径，例如 ['work', 'work_xxx'] */
  segments: string[]
  hash: string
}

const DEFAULT_PATH = '/write'

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '') || DEFAULT_PATH
  const segments = path.split('/').filter(Boolean)
  const isStudio = segments[0] === 'studio'
  return {
    view: isStudio ? 'studio' : 'write',
    segments: isStudio ? segments.slice(1) : [],
    hash: path,
  }
}

/** 约 30 行的 hash 路由：只区分写作 / 工作室，不引入路由库 */
export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash))

  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  return route
}

export function navigate(path: string): void {
  const next = path.startsWith('/') ? path : `/${path}`
  if (parseHash(window.location.hash).hash === next) return
  window.location.hash = next
}
