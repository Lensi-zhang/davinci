import { useEffect, useMemo, useRef, useState } from 'react'
import type { Settings } from '../lib/types'
import {
  CATEGORIES,
  buildHotTopicMessages,
  parseMaterials,
  type Material,
} from '../lib/materials'
import { streamChat } from '../lib/ai'
import { Icon } from './Icons'

type Props = {
  open: boolean
  materials: Material[]
  settings: Settings
  onClose: () => void
  onInsert: (material: Material) => void
  onUse: (material: Material) => void
  onAdd: (items: Material[]) => void
  onDelete: (id: string) => void
  onOpenSettings: () => void
  onToast: (message: string) => void
}

export default function MaterialLibrary({
  open,
  materials,
  settings,
  onClose,
  onInsert,
  onUse,
  onAdd,
  onDelete,
  onOpenSettings,
  onToast,
}: Props) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('全部')
  const [refreshing, setRefreshing] = useState(false)
  const [streamLen, setStreamLen] = useState(0)
  const bufferRef = useRef('')
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  useEffect(() => {
    if (open) {
      setQuery('')
      setCategory('全部')
    }
  }, [open])

  const list = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return materials.filter((item) => {
      if (category === '我的题材' && item.source !== 'ai') return false
      if (category !== '全部' && category !== '我的题材' && item.category !== category) return false
      if (!keyword) return true
      return (
        item.title.toLowerCase().includes(keyword) ||
        item.tags.join(' ').toLowerCase().includes(keyword) ||
        item.hook.toLowerCase().includes(keyword) ||
        item.conflict.toLowerCase().includes(keyword)
      )
    })
  }, [materials, category, query])

  const refreshHot = async () => {
    if (!settings.apiKey.trim()) {
      onToast('先配置模型才能让 AI 找热点题材')
      onOpenSettings()
      return
    }
    setRefreshing(true)
    setStreamLen(0)
    bufferRef.current = ''
    const controller = new AbortController()
    controllerRef.current = controller

    try {
      await streamChat({
        settings,
        messages: buildHotTopicMessages(
          settings.systemPrompt,
          materials.map((item) => item.title),
        ),
        signal: controller.signal,
        onDelta: (chunk) => {
          bufferRef.current += chunk
          setStreamLen(bufferRef.current.length)
        },
      })
      const items = parseMaterials(bufferRef.current)
      if (!items.length) throw new Error('模型没有给出可用的题材')
      onAdd(items)
      setCategory('我的题材')
      onToast(`已加入 ${items.length} 个选题`)
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        onToast((err as Error).message || '生成失败，请重试')
      }
    } finally {
      setRefreshing(false)
      controllerRef.current = null
    }
  }

  if (!open) return null

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-library" role="dialog" aria-modal="true" aria-label="选材库">
        <header className="modal-head">
          <div>
            <h2>选材库</h2>
            <p>题材、钩子、冲突与人物组合，选一个就能直接开写</p>
          </div>
          <div className="library-head-actions">
            <button className="btn btn-outline btn-sm" onClick={refreshHot} disabled={refreshing}>
              <Icon name={refreshing ? 'refresh' : 'sparkle'} size={14} />
              {refreshing ? `正在找热点 ${streamLen} 字` : 'AI 刷新热点'}
            </button>
            <button className="icon-btn" onClick={onClose} title="关闭">
              <Icon name="close" size={16} />
            </button>
          </div>
        </header>

        <div className="library-body">
          <aside className="library-cats">
            {['全部', ...CATEGORIES, '我的题材'].map((item) => (
              <button
                key={item}
                className={category === item ? 'is-on' : ''}
                onClick={() => setCategory(item)}
              >
                {item}
                <span>
                  {item === '全部'
                    ? materials.length
                    : item === '我的题材'
                      ? materials.filter((m) => m.source === 'ai').length
                      : materials.filter((m) => m.category === item).length}
                </span>
              </button>
            ))}
          </aside>

          <section className="library-main">
            <div className="library-toolbar">
              <div className="search-box">
                <Icon name="search" size={15} className="search-icon" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索题材、标签或钩子"
                  aria-label="搜索素材"
                />
              </div>
              <span className="library-count">{list.length} 个选题</span>
            </div>

            <div className="material-grid">
              {list.length === 0 && (
                <div className="library-empty">
                  <Icon name="library" size={24} />
                  <p>{category === '我的题材' ? '还没有 AI 生成的题材' : '没有匹配的题材'}</p>
                  <span>点右上「AI 刷新热点」，让它结合近期趋势给你出题</span>
                </div>
              )}

              {list.map((item) => (
                <article key={item.id} className="material-card">
                  <div className="material-top">
                    <h3>{item.title}</h3>
                    <span className={`heat heat-${item.heat}`}>{item.heat}</span>
                  </div>
                  <div className="material-tags">
                    <span className="material-cat">{item.category}</span>
                    {item.tags.map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                  <p className="material-hook">{item.hook}</p>
                  <dl className="material-detail">
                    <dt>冲突</dt>
                    <dd>{item.conflict}</dd>
                    <dt>人物</dt>
                    <dd>{item.cast}</dd>
                  </dl>
                  <p className="material-note">{item.note}</p>
                  <div className="material-actions">
                    <button className="btn btn-outline btn-sm" onClick={() => onInsert(item)}>
                      插入文档
                    </button>
                    <button className="btn btn-primary btn-sm" onClick={() => onUse(item)}>
                      用 AI 写
                    </button>
                    {item.source === 'ai' && (
                      <button
                        className="icon-btn"
                        title="删除这个题材"
                        onClick={() => onDelete(item.id)}
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
