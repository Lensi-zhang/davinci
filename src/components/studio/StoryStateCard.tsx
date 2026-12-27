import { useMemo, useState } from 'react'
import type { StoryState, Work } from '../../lib/studio/models'
import {
  applyStoryStateDraft,
  openThreads,
  toStoryStateDraft,
  type StoryStateDraft,
} from '../../lib/studio/story'
import Modal from '../Modal'

type Props = {
  work: Work
  state: StoryState
  activeIndex: number
  onSave: (state: StoryState) => Promise<void> | void
}

const DRAFT_FIELDS: { key: keyof StoryStateDraft; label: string; rows: number; hint?: string }[] = [
  { key: 'pov', label: '视角', rows: 1 },
  { key: 'timeline', label: '时间线', rows: 1 },
  { key: 'style', label: '文风约束', rows: 1 },
  { key: 'mustKeep', label: '必须保持（每行一条）', rows: 2 },
  { key: 'taboo', label: '禁止（每行一条）', rows: 2 },
  {
    key: 'threads',
    label: '伏笔账本（每行：[未回收] 埋3→收12 内容）',
    rows: 4,
  },
  { key: 'promises', label: '下一章承诺（每行：第3节：内容）', rows: 4 },
  { key: 'truths', label: '作者真相与读者已知（每行：[已知] 或 [隐藏]@揭示节）', rows: 4 },
]

export default function StoryStateCard({ work, state, activeIndex, onSave }: Props) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<StoryStateDraft>(() => toStoryStateDraft(state))
  const [saving, setSaving] = useState(false)

  const open = useMemo(() => openThreads(state), [state])
  const promise =
    state.promises.find((item) => item.chapterIndex === activeIndex) ??
    state.promises[Math.min(state.promises.length - 1, Math.max(0, activeIndex - 1))]

  const startEdit = () => {
    setDraft(toStoryStateDraft(state))
    setEditing(true)
  }

  const save = async () => {
    setSaving(true)
    try {
      await onSave(applyStoryStateDraft(state, draft))
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="studio-card" data-testid="story-status-card">
      <div className="studio-card-head">
        <h2>故事状态</h2>
        <span className="card-note">
          v{state.version} · {new Date(state.updatedAt).toLocaleString()}
          <button className="btn btn-outline btn-sm" style={{ marginLeft: 10 }} onClick={startEdit}>
            编辑状态
          </button>
        </span>
      </div>

      <div className="status-grid">
        <div className="status-block">
          <span className="status-label">位置</span>
          <b>
            第 {state.position.chapterIndex} 节 · {state.position.chapterTitle || '未命名'}
          </b>
          <p>已写 {state.position.wordsDone} 字</p>
          <p className="status-line">
            {state.position.lastScene
              ? `上一节结尾：${state.position.lastScene.slice(-80)}`
              : '尚未开始正文'}
          </p>
        </div>
        <div className="status-block">
          <span className="status-label">约束</span>
          <p>{state.constraints.pov}</p>
          <p>{state.constraints.timeline}</p>
          {state.constraints.mustKeep.slice(0, 3).map((item) => (
            <p className="status-line" key={item}>
              必须保持：{item}
            </p>
          ))}
        </div>
        <div className="status-block">
          <span className="status-label">伏笔账本</span>
          <b>
            {open.length} 条未回收 / {state.threads.length} 条
          </b>
          {state.threads.slice(0, 4).map((thread) => (
            <p className="status-line" key={thread.id}>
              [{thread.status === 'paid' ? '已回收' : '未回收'}] 埋{thread.plantedAt}→收
              {thread.payoffAt} {thread.label.slice(0, 24)}
            </p>
          ))}
        </div>
        <div className="status-block">
          <span className="status-label">下一章承诺</span>
          <b>第 {promise?.chapterIndex ?? activeIndex} 节</b>
          <p className="status-line">{promise?.text || '（无显式承诺）'}</p>
        </div>
        <div className="status-block">
          <span className="status-label">作者真相与读者已知</span>
          {state.truths.length ? (
            state.truths.slice(0, 4).map((truth) => (
              <p className="status-line" key={truth.id}>
                [{truth.readerKnown ? '读者已知' : '仅作者知道'}] {truth.text}
              </p>
            ))
          ) : (
            <p className="status-line">（暂无额外设定）</p>
          )}
        </div>
      </div>

      <Modal
        open={editing}
        title="编辑故事状态"
        desc="状态会在每次生成后自动推进；手工修改只影响后续章节的上下文切片"
        size="wide"
        onClose={() => setEditing(false)}
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setEditing(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              data-testid="story-state-save"
              onClick={save}
              disabled={saving}
            >
              {saving ? '保存中…' : '保存状态'}
            </button>
          </>
        }
      >
        <div className="modal-body story-state-form">
          {DRAFT_FIELDS.map((field) => (
            <label className="field" key={field.key}>
              <span>{field.label}</span>
              {field.rows === 1 ? (
                <input
                  data-testid={`story-${field.key}`}
                  value={draft[field.key]}
                  onChange={(e) => setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  spellCheck={false}
                />
              ) : (
                <textarea
                  data-testid={`story-${field.key}`}
                  rows={field.rows}
                  value={draft[field.key]}
                  onChange={(e) => setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  spellCheck={false}
                />
              )}
            </label>
          ))}
          <p className="studio-hint">
            当前作品：{work.title} · 目标 {work.targetWords} 字
          </p>
        </div>
      </Modal>
    </section>
  )
}
