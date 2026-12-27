import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Sidebar from './components/Sidebar'
import Editor from './components/Editor'
import AIPanel from './components/AIPanel'
import SettingsDialog from './components/SettingsDialog'
import TemplatePicker from './components/TemplatePicker'
import MaterialLibrary from './components/MaterialLibrary'
import StudioShell from './components/studio/StudioShell'
import { Icon } from './components/Icons'
import { useToast } from './components/ToastProvider'
import { navigate, useHashRoute } from './lib/useHashRoute'
import type { Doc, EditMode, EditRequest, Settings } from './lib/types'
import type { DocTemplate } from './lib/templates'
import {
  loadMaterials,
  materialToInstruction,
  materialToMarkdown,
  saveMaterials,
  type Material,
} from './lib/materials'
import { uid } from './lib/text'
import {
  clearAll,
  defaultSettings,
  exportData,
  importData,
  loadActiveId,
  loadDocs,
  loadSettings,
  saveActiveId,
  saveDocs,
  saveSettings,
} from './lib/storage'

type SaveState = 'saved' | 'saving' | 'error'

export default function App() {
  const { showToast } = useToast()
  const route = useHashRoute()
  const isStudio = route.view === 'studio'
  const [docs, setDocs] = useState<Doc[]>(() => loadDocs())
  const [activeId, setActiveId] = useState<string | null>(() => loadActiveId(loadDocs()))
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const [selection, setSelection] = useState({ start: 0, end: 0 })
  const [editRequest, setEditRequest] = useState<EditRequest | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [materials, setMaterials] = useState<Material[]>(() => loadMaterials())
  const [aiSeed, setAiSeed] = useState<{ id: number; text: string } | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const editSeq = useRef(0)
  const docsRef = useRef(docs)
  const savedDocsRef = useRef<Doc[] | null>(docs)
  /** 清空数据后跳过一轮持久化，避免刚删掉的键被立刻写回 */
  const skipPersist = useRef(false)

  const activeDoc = useMemo(
    () => docs.find((doc) => doc.id === activeId) ?? null,
    [docs, activeId],
  )

  const pushEdit = useCallback((text: string, mode: EditMode) => {
    editSeq.current += 1
    setEditRequest({ id: editSeq.current, text, mode })
  }, [])

  const handleSelection = useCallback((start: number, end: number) => {
    setSelection((prev) =>
      prev.start === start && prev.end === end ? prev : { start, end },
    )
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
  }, [settings.theme])

  useEffect(() => {
    docsRef.current = docs
    if (skipPersist.current) return
    setSaveState('saving')
    const timer = window.setTimeout(() => {
      const ok = saveDocs(docs)
      if (ok) savedDocsRef.current = docs
      setSaveState(ok ? 'saved' : 'error')
    }, 500)
    return () => window.clearTimeout(timer)
  }, [docs])

  // 关窗前把还没落盘的正文补写一次
  useEffect(() => {
    const flush = () => {
      if (docsRef.current === savedDocsRef.current) return
      if (saveDocs(docsRef.current)) savedDocsRef.current = docsRef.current
    }
    window.addEventListener('beforeunload', flush)
    return () => window.removeEventListener('beforeunload', flush)
  }, [])

  useEffect(() => {
    if (skipPersist.current) return
    saveSettings(settings)
  }, [settings])

  useEffect(() => {
    if (skipPersist.current) return
    saveActiveId(activeId)
  }, [activeId])

  useEffect(() => {
    if (skipPersist.current) return
    saveMaterials(materials)
  }, [materials])

  // 声明在持久化 effect 之后：本轮渲染跳过写入，下一轮恢复
  useEffect(() => {
    skipPersist.current = false
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const meta = e.ctrlKey || e.metaKey
      if (!meta) return
      if (e.key === 's') {
        e.preventDefault()
        const ok = saveDocs(docs)
        if (ok) savedDocsRef.current = docs
        setSaveState(ok ? 'saved' : 'error')
        showToast(ok ? '已保存到本地' : '保存失败：本地存储不可用或已满')
      } else if (e.key === ',') {
        e.preventDefault()
        setSettingsOpen(true)
      } else if (e.key.toLowerCase() === 'b' && activeDoc) {
        const { start, end } = selection
        if (end > start) {
          e.preventDefault()
          pushEdit(`**${activeDoc.content.slice(start, end)}**`, 'replace')
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [docs, activeDoc, selection, showToast, pushEdit])

  const updateDoc = (id: string, patch: Partial<Doc>) => {
    setDocs((prev) =>
      prev.map((doc) => (doc.id === id ? { ...doc, ...patch, updatedAt: Date.now() } : doc)),
    )
  }

  const createDoc = (template?: DocTemplate) => {
    const now = Date.now()
    const doc: Doc = {
      id: uid(),
      title: template?.title || '未命名文档',
      content: template?.content || '',
      createdAt: now,
      updatedAt: now,
      template: template?.id,
    }
    setDocs((prev) => [doc, ...prev])
    setActiveId(doc.id)
    setSelection({ start: 0, end: 0 })
    setEditRequest(null)
    setTemplateOpen(false)
    showToast(template && !['blank', 'essay'].includes(template.id) ? `已套用「${template.name}」模板` : '新建文档')
  }

  const deleteDoc = (id: string) => {
    const target = docs.find((doc) => doc.id === id)
    if (!target) return
    if (!confirm(`删除「${target.title || '未命名文档'}」？删除后无法恢复。`)) return
    const next = docs.filter((doc) => doc.id !== id)
    setDocs(next)
    if (activeId === id) setActiveId(next[0]?.id ?? null)
    showToast('文档已删除')
  }

  const exportDoc = () => {
    if (!activeDoc) return
    const blob = new Blob([`# ${activeDoc.title}\n\n${activeDoc.content}`], {
      type: 'text/markdown;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(activeDoc.title || '未命名文档').replace(/[\\/:*?"<>|]/g, '_')}.md`
    a.click()
    URL.revokeObjectURL(url)
    showToast('已导出 Markdown')
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          {!isStudio && (
            <button
              className="icon-btn nav-toggle"
              onClick={() => setNavOpen((v) => !v)}
              title="文档库"
            >
              <Icon name="menu" size={17} />
            </button>
          )}
          <span className="brand-mark">
            <Icon name="quill" size={18} />
          </span>
          <span className="brand-name">达芬奇</span>
          <span className="brand-tag">AI WRITING STUDIO</span>
          <nav className="view-tabs" aria-label="顶层视图">
            <button className={!isStudio ? 'is-on' : ''} onClick={() => navigate('/write')}>
              写作
            </button>
            <button className={isStudio ? 'is-on' : ''} onClick={() => navigate('/studio')}>
              工作室
            </button>
          </nav>
        </div>

        <div className="topbar-actions">
          {!isStudio && (
            <>
              <button
                className="icon-btn ai-toggle"
                onClick={() => setAiOpen((v) => !v)}
                title="AI 助手"
              >
                <Icon name="wand" size={17} />
              </button>
              <button className="btn btn-outline btn-sm" onClick={() => setLibraryOpen(true)}>
                <Icon name="library" size={14} />
                选材
              </button>
              <button className="btn btn-outline btn-sm" onClick={() => setTemplateOpen(true)}>
                <Icon name="plus" size={14} />
                新建
              </button>
            </>
          )}
          <button
            className="icon-btn"
            onClick={() =>
              setSettings((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }))
            }
            title="切换主题"
          >
            <Icon name={settings.theme === 'dark' ? 'sun' : 'moon'} size={17} />
          </button>
          <button className="icon-btn" onClick={() => setSettingsOpen(true)} title="设置">
            <Icon name="settings" size={17} />
          </button>
        </div>
      </header>

      {isStudio ? (
        <StudioShell
          route={route}
          settings={settings}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : (
        <div className="workspace">
          <Sidebar
            docs={docs}
            activeId={activeId}
            open={navOpen}
            onSelect={(id) => {
              setActiveId(id)
              setSelection({ start: 0, end: 0 })
              setEditRequest(null)
              setNavOpen(false)
            }}
            onCreate={() => setTemplateOpen(true)}
            onDelete={deleteDoc}
            onRename={(id, title) => updateDoc(id, { title })}
          />

          <Editor
            doc={activeDoc}
            editRequest={editRequest}
            saveState={saveState}
            onTitleChange={(title) => activeDoc && updateDoc(activeDoc.id, { title })}
            onContentChange={(content) => activeDoc && updateDoc(activeDoc.id, { content })}
            onSelectionChange={handleSelection}
            onExport={exportDoc}
            onCreate={() => setTemplateOpen(true)}
          />

          <div
            className={aiOpen || navOpen ? 'ai-backdrop is-open' : 'ai-backdrop'}
            onClick={() => {
              setAiOpen(false)
              setNavOpen(false)
            }}
          />
          <div className={aiOpen ? 'ai-drawer is-open' : 'ai-drawer'}>
            <AIPanel
              settings={settings}
              doc={activeDoc}
              selection={selection}
              seed={aiSeed}
              onApply={(text, mode) => {
                pushEdit(text, mode)
                setAiOpen(false)
                showToast(mode === 'append' ? '已追加到文末' : '已写入正文')
              }}
              onOpenSettings={() => setSettingsOpen(true)}
              onToast={showToast}
            />
          </div>
        </div>
      )}

      <MaterialLibrary
        open={libraryOpen}
        materials={materials}
        settings={settings}
        onClose={() => setLibraryOpen(false)}
        onInsert={(material) => {
          pushEdit(materialToMarkdown(material), 'append')
          setLibraryOpen(false)
          showToast(`已把「${material.title}」写入文末`)
        }}
        onUse={(material) => {
          setAiSeed({ id: Date.now(), text: materialToInstruction(material) })
          setAiOpen(true)
          setLibraryOpen(false)
          showToast('选材已填入 AI 指令，可直接点「按指令写」')
        }}
        onAdd={(items) => setMaterials((prev) => [...items, ...prev])}
        onDelete={(id) => setMaterials((prev) => prev.filter((item) => item.id !== id))}
        onOpenSettings={() => setSettingsOpen(true)}
        onToast={showToast}
      />

      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        docCount={docs.length}
        onClose={() => setSettingsOpen(false)}
        onSave={setSettings}
        onExport={() => exportData(docs)}
        onImport={(text) => {
          const imported = importData(text)
          setDocs(imported)
          setActiveId(imported[0]?.id ?? null)
        }}
        onClearAll={() => {
          const empty: Doc[] = []
          skipPersist.current = true
          clearAll()
          setDocs(empty)
          setActiveId(null)
          setSettings(defaultSettings)
          setMaterials(loadMaterials())
          setSelection({ start: 0, end: 0 })
          setEditRequest(null)
          savedDocsRef.current = empty
        }}
        onToast={showToast}
      />

      <TemplatePicker
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
        onPick={createDoc}
      />
    </div>
  )
}
