import { useEffect, useState } from 'react'

export type Route = {
  /** studio 下的子路径，例如 ['work', 'work_xxx'] */
  segments: string[]
  hash: string
}

const DEFAULT_PATH = '/studio'

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '') || DEFAULT_PATH
  const segments = path.split('/').filter(Boolean)
  const isStudio = segments[0] === 'studio'
  return {
    segments: isStudio ? segments.slice(1) : [],
    hash: path,
  }
}

/** 只保留工作室的 hash 路由，不引入路由库 */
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
