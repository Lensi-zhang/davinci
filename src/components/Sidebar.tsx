import { useMemo, useState } from 'react'
import type { Doc } from '../lib/types'
import { countChars, firstLine, formatTime } from '../lib/text'
import { Icon } from './Icons'

type Props = {
  docs: Doc[]
  activeId: string | null
  open?: boolean
  onSelect: (id: string) => void
  onCreate: () => void
  onDelete: (id: string) => void
  onRename: (id: string, title: string) => void
}

export default function Sidebar({
  docs,
  activeId,
  open,
  onSelect,
  onCreate,
  onDelete,
  onRename,
}: Props) {
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const list = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return docs
      .filter((doc) => {
        if (!keyword) return true
        return (
          doc.title.toLowerCase().includes(keyword) ||
          doc.content.toLowerCase().includes(keyword)
        )
      })
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
        return b.updatedAt - a.updatedAt
      })
  }, [docs, query])

  const totalChars = useMemo(
    () => docs.reduce((sum, doc) => sum + countChars(doc.content), 0),
    [docs],
  )

  const commitRename = () => {
    if (editingId) {
      const title = draft.trim()
      if (title) onRename(editingId, title)
    }
    setEditingId(null)
  }

  return (
    <aside className={`sidebar${open ? ' is-open' : ''}`}>
      <div className="sidebar-head">
        <div className="search-box">
          <Icon name="search" size={15} className="search-icon" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索标题或正文"
            aria-label="搜索文档"
          />
          {query && (
            <button className="search-clear" onClick={() => setQuery('')} title="清空">
              <Icon name="close" size={13} />
            </button>
          )}
        </div>
        <button className="btn btn-primary new-doc" onClick={onCreate}>
          <Icon name="plus" size={15} />
          新建
        </button>
      </div>

      <div className="doc-list">
        {list.length === 0 && (
          <div className="doc-empty">
            <Icon name="file" size={22} />
            <p>{query ? '没有匹配的文档' : '还没有任何文档'}</p>
            {!query && <span>点上方「新建」开始</span>}
          </div>
        )}

        {list.map((doc) => {
          const active = doc.id === activeId
          return (
            <div
              key={doc.id}
              className={`doc-item${active ? ' is-active' : ''}`}
              onClick={() => onSelect(doc.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSelect(doc.id)
              }}
            >
              <div className="doc-item-top">
                {editingId === doc.id ? (
                  <input
                    className="rename-input"
                    value={draft}
                    autoFocus
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename()
                      if (e.key === 'Escape') setEditingId(null)
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  <span
                    className="doc-title"
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      setEditingId(doc.id)
                      setDraft(doc.title)
                    }}
                    title="双击重命名"
                  >
                    {doc.title || '未命名文档'}
                  </span>
                )}
                <button
                  className="doc-del"
                  title="删除文档"
                  onClick={(e) => {
                    e.stopPropagation()
                    onDelete(doc.id)
                  }}
                >
                  <Icon name="trash" size={13} />
                </button>
              </div>
              <div className="doc-snippet">{firstLine(doc.content) || '空白文档'}</div>
              <div className="doc-meta">
                <span>{countChars(doc.content)} 字</span>
                <span className="dot" />
                <span>{formatTime(doc.updatedAt)}</span>
              </div>
            </div>
          )
        })}
      </div>

      <div className="sidebar-foot">
        <span>{docs.length} 篇</span>
        <span className="dot" />
        <span>共 {totalChars.toLocaleString()} 字</span>
      </div>
    </aside>
  )
}
