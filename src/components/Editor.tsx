import { useEffect, useRef, useState } from 'react'
import type { Doc, EditRequest } from '../lib/types'
import { countChars, renderMarkdown } from '../lib/text'
import { Icon } from './Icons'

type Props = {
  doc: Doc | null
  editRequest: EditRequest | null
  saveState: 'saved' | 'saving' | 'error'
  onTitleChange: (title: string) => void
  onContentChange: (content: string) => void
  onSelectionChange: (start: number, end: number) => void
  onExport: () => void
  onCreate: () => void
}

type ViewMode = 'write' | 'split' | 'preview'

export default function Editor({
  doc,
  editRequest,
  saveState,
  onTitleChange,
  onContentChange,
  onSelectionChange,
  onExport,
  onCreate,
}: Props) {
  const [view, setView] = useState<ViewMode>('write')
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const appliedId = useRef<number>(0)

  // 同步真实光标/选区（覆盖鼠标拖选、键盘选择与脚本设置选区）
  useEffect(() => {
    const sync = () => {
      const el = areaRef.current
      if (!el || document.activeElement !== el) return
      onSelectionChange(el.selectionStart, el.selectionEnd)
    }
    document.addEventListener('selectionchange', sync)
    return () => document.removeEventListener('selectionchange', sync)
  }, [onSelectionChange])

  useEffect(() => {
    if (!doc || !editRequest) return
    if (appliedId.current === editRequest.id) return
    appliedId.current = editRequest.id
    const el = areaRef.current
    if (!el) return

    const content = doc.content
    const start = Math.min(el.selectionStart, content.length)
    const end = Math.min(el.selectionEnd, content.length)
    const piece = editRequest.text
    let next = content
    let caret = start

    if (editRequest.mode === 'append') {
      const trimmed = content.replace(/\s+$/, '')
      next = trimmed ? `${trimmed}\n\n${piece}` : piece
      caret = next.length
    } else if (editRequest.mode === 'replace' && end > start) {
      next = content.slice(0, start) + piece + content.slice(end)
      caret = start + piece.length
    } else {
      const before = content.slice(0, start)
      const glue = before && !before.endsWith('\n') && !before.endsWith('\n\n') ? '\n\n' : ''
      const after = content.slice(start)
      next = before + glue + piece + after
      caret = before.length + glue.length + piece.length
    }

    onContentChange(next)
    onSelectionChange(caret, caret)
    requestAnimationFrame(() => {
      areaRef.current?.focus()
      areaRef.current?.setSelectionRange(caret, caret)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequest])

  if (!doc) {
    return (
      <main className="editor-area">
        <div className="hero">
          <div className="hero-mark">
            <Icon name="quill" size={34} />
          </div>
          <h1>开始你的下一篇作品</h1>
          <p>所有文字都保存在这台电脑上。配置一次模型，之后交给 AI 帮你把想法写完。</p>
          <button className="btn btn-primary btn-lg" onClick={onCreate}>
            <Icon name="plus" size={16} />
            新建文档
          </button>
          <div className="hero-hints">
            <span>选中文字再点 AI，只改这一段</span>
            <span>Ctrl + S 保存</span>
            <span>Ctrl + , 设置</span>
          </div>
        </div>
      </main>
    )
  }

  const wrap = (before: string, after = before) => {
    const el = areaRef.current
    if (!el) return
    const start = el.selectionStart
    const end = el.selectionEnd
    const selected = doc.content.slice(start, end) || '文字'
    const next = doc.content.slice(0, start) + before + selected + after + doc.content.slice(end)
    onContentChange(next)
    const caret = start + before.length + selected.length + after.length
    onSelectionChange(caret, caret)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + before.length, start + before.length + selected.length)
    })
  }

  const linePrefix = (prefix: string) => {
    const el = areaRef.current
    if (!el) return
    const start = doc.content.lastIndexOf('\n', el.selectionStart - 1) + 1
    const next = `${doc.content.slice(0, start)}${prefix}${doc.content.slice(start)}`
    onContentChange(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + prefix.length, start + prefix.length)
    })
  }

  const chars = countChars(doc.content)

  return (
    <main className={`editor-area view-${view}`}>
      <div className="editor-head">
        <input
          className="title-input"
          value={doc.title}
          placeholder="未命名文档"
          onChange={(e) => onTitleChange(e.target.value)}
          aria-label="文档标题"
        />
        <div className="editor-meta">
          <span>{chars.toLocaleString()} 字</span>
          <span className="dot" />
          <span
            className={saveState === 'saved' ? '' : saveState === 'saving' ? 'saving' : 'save-error'}
            title={saveState === 'error' ? '本地存储不可用或已写满，建议先导出备份' : undefined}
          >
            {saveState === 'saved' ? '已保存' : saveState === 'saving' ? '保存中…' : '保存失败'}
          </span>
        </div>

        <div className="editor-tools">
          <div className="segmented" role="group" aria-label="视图模式">
            <button
              className={view === 'write' ? 'is-on' : ''}
              onClick={() => setView('write')}
              title="仅编辑"
            >
              <Icon name="pen" size={14} />
            </button>
            <button
              className={view === 'split' ? 'is-on' : ''}
              onClick={() => setView('split')}
              title="分屏预览"
            >
              <Icon name="columns" size={14} />
            </button>
            <button
              className={view === 'preview' ? 'is-on' : ''}
              onClick={() => setView('preview')}
              title="仅预览"
            >
              <Icon name="eye" size={14} />
            </button>
          </div>
          <button className="icon-btn" onClick={onExport} title="导出 Markdown">
            <Icon name="download" size={16} />
          </button>
        </div>
      </div>

      {view !== 'preview' && (
        <div className="format-bar">
          <button onClick={() => wrap('**')} title="加粗">
            B
          </button>
          <button onClick={() => wrap('*')} title="斜体">
            <em>I</em>
          </button>
          <button onClick={() => linePrefix('## ')} title="二级标题">
            H2
          </button>
          <button onClick={() => linePrefix('- ')} title="无序列表">
            •
          </button>
          <button onClick={() => linePrefix('> ')} title="引用">
            ”
          </button>
          <button onClick={() => wrap('\n---\n', '\n')} title="分割线">
            —
          </button>
          <span className="format-hint">支持 Markdown</span>
        </div>
      )}

      <div className="paper">
        <textarea
          ref={areaRef}
          className="writing-area"
          value={doc.content}
          spellCheck={false}
          placeholder="从这里开始写。或者写一句话，让右边的 AI 接着往下写。"
          onChange={(e) => onContentChange(e.target.value)}
          onSelect={(e) => {
            const el = e.currentTarget
            onSelectionChange(el.selectionStart, el.selectionEnd)
          }}
          onKeyUp={(e) => onSelectionChange(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)}
          onClick={(e) => onSelectionChange(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)}
        />
        {view === 'split' && (
          <div
            className="preview-area"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(doc.content) }}
          />
        )}
      </div>

      <div className="editor-foot">
        <span>{doc.content.length.toLocaleString()} 字符</span>
        <span className="dot" />
        <span>{doc.content.split(/\n/).length} 行</span>
      </div>
    </main>
  )
}
