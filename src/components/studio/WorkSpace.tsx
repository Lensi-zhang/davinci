import { useEffect, useMemo, useRef, useState } from 'react'
import {
  errorMessage,
  useAsyncData,
  useChapters,
  useJobsSnapshot,
  useLatestReport,
  useWork,
} from '../../lib/studio/store'
import { notifyStudioChange } from '../../lib/studio/bus'
import { jobs } from '../../lib/studio/jobs/queue'
import type {
  AiLabel,
  Chapter,
  Finding,
  JobKind,
  OutlineBeat,
  StoryState,
  Work,
} from '../../lib/studio/models'
import {
  AI_EXPLICIT_TEXT,
  DEFAULT_STORY_CONTEXT_PLAN,
  WORK_STATUS_LABEL,
  createAiLabel,
  planLength,
} from '../../lib/studio/models'
import { repo } from '../../lib/studio/repo'
import { loadPref, savePref } from '../../lib/studio/pref'
import { formatUsage } from '../../lib/studio/cost'
import { listRewriteSnapshots, undoRewrite, type RewriteSnapshot } from '../../lib/studio/rewrite'
import { inspectChapterIssues, repairChapterData } from '../../lib/studio/repair'
import { navigate } from '../../lib/useHashRoute'
import type { Settings } from '../../lib/types'
import { useToast } from '../ToastProvider'
import Modal from '../Modal'
import ReportPanel from './ReportPanel'
import ExportDialog from './ExportDialog'
import StoryStateCard from './StoryStateCard'

type Props = {
  workId: string
  settings: Settings
}

const STATUS_LABEL: Record<Chapter['status'], string> = {
  empty: '未生成',
  generating: '生成中',
  draft: '已生成',
  edited: '已手改',
  failed: '失败',
}

const JOB_LABEL: Record<JobKind, string> = {
  topic: '选题',
  outline: '大纲',
  segment: '正文',
  compliance: '校对',
  rewrite: '改写',
}

export default function WorkSpace({ workId, settings }: Props) {
  const { showToast } = useToast()
  const workState = useWork(workId)
  const chaptersState = useChapters(workId)
  const reportState = useLatestReport(workId)
  const snapshot = useJobsSnapshot()
  const snapshotsState = useAsyncData<RewriteSnapshot[]>(
    () => listRewriteSnapshots(workId),
    [],
    [workId],
  )

  const work = workState.data
  const chapters = chaptersState.data
  const report = reportState.data

  const [activeId, setActiveId] = useState('')
  const [draft, setDraft] = useState<{ chapterId: string; content: string } | null>(null)
  const [dirty, setDirty] = useState(false)
  const [title, setTitle] = useState('')
  const [synopsis, setSynopsis] = useState('')
  const [tags, setTags] = useState('')
  const [outlineEditing, setOutlineEditing] = useState(false)
  const [outlineDraft, setOutlineDraft] = useState<OutlineBeat[]>([])
  const [exportOpen, setExportOpen] = useState(false)
  const [diffSnapshot, setDiffSnapshot] = useState<RewriteSnapshot | null>(null)
  const [highlight, setHighlight] = useState<{ chapterId: string; start: number; length: number } | null>(
    null,
  )
  const [pref, setPref] = useState(() => loadPref())
  const [aiText, setAiText] = useState(AI_EXPLICIT_TEXT)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!work) return
    setTitle(work.title)
    setSynopsis(work.synopsis)
    setTags(work.tags.join(' '))
    setAiText(work.aiLabel?.explicit.text ?? AI_EXPLICIT_TEXT)
  }, [work?.id, work?.aiLabel?.explicit.text])

  useEffect(() => {
    if (!chapters.length) {
      setDraft(null)
      return
    }
    const current = chapters.find((chapter) => chapter.id === activeId) ?? chapters[0]
    if (current.id !== activeId) {
      setActiveId(current.id)
      setDraft({ chapterId: current.id, content: current.content })
      setDirty(false)
      return
    }
    if (!dirty) {
      setDraft((prev) =>
        prev && prev.chapterId === current.id && prev.content === current.content
          ? prev
          : { chapterId: current.id, content: current.content },
      )
    }
  }, [chapters, activeId, dirty])

  // 停止输入 600ms 后按章节落库（不是全库重写）
  useEffect(() => {
    if (!draft || !dirty) return
    const timer = window.setTimeout(async () => {
      const chapter = chapters.find((item) => item.id === draft.chapterId)
      if (!chapter || chapter.content === draft.content) {
        setDirty(false)
        return
      }
      try {
        await repo.putChapter({
          ...chapter,
          content: draft.content,
          status: 'edited',
          source: 'manual',
        })
        await repo.recalcWorkWords(workId)
        setDirty(false)
        notifyStudioChange()
      } catch (err) {
        showToast(errorMessage(err))
      }
    }, 600)
    return () => window.clearTimeout(timer)
  }, [draft, dirty, chapters, workId, showToast])

  useEffect(() => {
    if (!highlight) return
    const area = areaRef.current
    if (!area) return
    area.focus()
    area.setSelectionRange(highlight.start, highlight.start + highlight.length)
    area.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setHighlight(null)
  }, [highlight, draft])

  const activeChapter = useMemo(
    () => chapters.find((chapter) => chapter.id === activeId) ?? chapters[0] ?? null,
    [chapters, activeId],
  )

  const totalWords = chapters.reduce((sum, chapter) => sum + chapter.words, 0)
  const plan = planLength(work?.targetWords ?? 0)
  const target = plan.total
  const percent = target > 0 ? Math.min(100, Math.round((totalWords / target) * 100)) : 0
  const aiLabel = work?.aiLabel ?? createAiLabel()
  const issues = useMemo(() => inspectChapterIssues(chapters), [chapters])
  const hasIssues =
    issues.duplicateRecords.length > 0 || issues.duplicatedBodies.length > 0

  const jobForChapter = (chapterId: string) =>    snapshot.jobs.find(
      (job) =>
        job.chapterId === chapterId && (job.status === 'running' || job.status === 'queued'),
    )
  const complianceJob = snapshot.jobs.find(
    (job) =>
      job.kind === 'compliance' &&
      job.workId === workId &&
      (job.status === 'running' || job.status === 'queued'),
  )
  const workJobs = snapshot.jobs.filter((job) => job.workId === workId && job.usage)
  const rewritePending = snapshot.jobs
    .filter(
      (job) =>
        job.kind === 'rewrite' && (job.status === 'running' || job.status === 'queued'),
    )
    .map((job) => job.spec.findingId)
    .filter((id): id is string => Boolean(id))

  const persistWork = async (patch: Partial<Work>) => {
    if (!work) return
    try {
      await repo.putWork({ ...work, ...patch })
      notifyStudioChange()
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const persistLabel = (patch: Partial<AiLabel>) => {
    persistWork({ aiLabel: { ...aiLabel, ...patch } })
  }

  const persistStoryState = async (state: StoryState) => {
    if (!work) return
    try {
      await repo.putWork({ ...work, storyState: state })
      notifyStudioChange()
      showToast('故事状态已保存')
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const generateChapter = async (chapter: Chapter) => {
    if (!work) return
    const beat = work.outline.find((item) => item.index === chapter.index)
    try {
      await jobs.enqueue({
        kind: 'segment',
        workId: work.id,
        chapterId: chapter.id,
        spec: {
          beatIndex: chapter.index,
          targetWords: beat?.targetWords,
          styleId: work.styleId,
          contextPlan: DEFAULT_STORY_CONTEXT_PLAN,
          storyStateVersion: work.storyState?.version,
        },
        force: true,
      })
      showToast(`已加入队列：第 ${chapter.index} 节`)
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const generateMissing = async () => {
    if (!work) return
    const missing = chapters.filter((chapter) => !chapter.content.trim())
    if (!missing.length) {
      showToast('所有章节都已有正文')
      return
    }
    try {
      for (const chapter of missing) {
        const beat = work.outline.find((item) => item.index === chapter.index)
        await jobs.enqueue({
          kind: 'segment',
          workId: work.id,
          chapterId: chapter.id,
          spec: {
            beatIndex: chapter.index,
            targetWords: beat?.targetWords,
            styleId: work.styleId,
            contextPlan: DEFAULT_STORY_CONTEXT_PLAN,
            storyStateVersion: work.storyState?.version,
          },
        })
      }
      showToast(`已排队 ${missing.length} 节，按顺序生成`)
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const runCompliance = async () => {
    if (!work) return
    try {
      await jobs.enqueue({ kind: 'compliance', workId: work.id, force: true })
      showToast(settings.apiKey.trim() ? '合规校对已排队' : '未配置模型：只做规则与相似度本地校对')
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const rewriteFinding = async (finding: Finding) => {
    if (!work || !finding.chapterId) return
    const chapter = chapters.find((item) => item.id === finding.chapterId)
    const beat = work.outline.find((item) => item.index === chapter?.index)
    try {
      await jobs.enqueue({
        kind: 'rewrite',
        workId: work.id,
        chapterId: finding.chapterId,
        force: true,
        spec: {
          findingId: finding.id,
          quote: finding.quote,
          occurrence: finding.occurrence,
          start: finding.start,
          reason: finding.reason,
          suggestion: finding.suggestion,
          source: finding.source,
          dimension: finding.dimension,
          ruleId: finding.ruleId,
          targetWords: beat?.targetWords,
        },
      })
      showToast('已加入重写队列：只替换该片段，完成后自动复检')
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const undoSnapshot = async (item: RewriteSnapshot) => {
    try {
      const ok = await undoRewrite(workId, item.id)
      showToast(
        ok
          ? `已撤销第 ${item.chapterIndex} 节的改写，正文恢复原文`
          : '撤销失败：正文已被手改或快照已失效',
      )
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const repairData = async () => {
    if (!work) return
    try {
      const result = await repairChapterData(work.id)
      const skipped = result.skipped ? `；${result.skipped} 条正文不同的重复记录未自动处理` : ''
      showToast(
        `修复完成：删除重复记录 ${result.removedRecords} 条，合并重复正文 ${result.collapsedBodies} 节${skipped}`,
      )
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const saveOutline = async () => {
    if (!work) return
    const outline = outlineDraft.map((beat, i) => ({ ...beat, index: i + 1 }))
    try {
      await repo.putWork({ ...work, outline })
      const patched = chapters.map((chapter) => {
        const beat = outline.find((item) => item.index === chapter.index)
        return beat ? { ...chapter, title: beat.title } : chapter
      })
      if (patched.length) await repo.putChapters(patched)
      notifyStudioChange()
      setOutlineEditing(false)
      showToast('大纲已保存')
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const review = async (decision: 'accepted' | 'waived' | 'need_edit', note: string) => {
    if (!report || !work) return
    if (decision === 'waived' && !note.trim()) {
      showToast('选择「豁免」必须填写理由')
      return
    }
    try {
      await repo.addReport({
        ...report,
        reviewer: { decision, note: note.trim(), at: Date.now() },
      })
      await repo.putWork({
        ...work,
        status: decision === 'need_edit' ? 'review' : 'ready',
      })
      notifyStudioChange()
      showToast(decision === 'accepted' ? '已通过终审，可以导出' : `终审已记录：${decision}`)
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const locate = (chapterId: string, start: number, quote: string) => {
    setActiveId(chapterId)
    setDirty(false)
    setHighlight({ chapterId, start, length: quote.length })
  }

  if (workState.error || chaptersState.error) {
    return (
      <div className="studio-page">
        <div className="error-box">{workState.error || chaptersState.error}</div>
        <div className="studio-actions">
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/studio')}>
            返回概览
          </button>
        </div>
      </div>
    )
  }

  if (!work) {
    return <div className="studio-empty">{workState.loading ? '正在读取作品…' : '作品不存在'}</div>
  }

  const generated = chapters.filter((chapter) => chapter.content.trim()).length
  const failing = chapters.filter((chapter) => chapter.status === 'failed').length

  return (
    <div className="studio-page">
      <div className="studio-page-head">
        <div>
          <h1>
            <input
              className="title-input"
              data-testid="work-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => persistWork({ title: title.trim() || '未命名作品' })}
              aria-label="作品标题"
            />
          </h1>
          <p>
            {WORK_STATUS_LABEL[work.status]} · {work.category} · {generated}/{chapters.length} 节完成
            {failing ? ` · ${failing} 节失败` : ''}
            {draft && dirty ? ' · 正在保存…' : ' · 已保存'}
          </p>
        </div>
        <div className="studio-actions">
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/studio/topics')}>
            选题池
          </button>
          <button className="btn btn-outline btn-sm" data-testid="gen-all" onClick={generateMissing}>
            生成未完成节
          </button>
          <button
            className="btn btn-outline btn-sm"
            data-testid="run-compliance"
            onClick={runCompliance}
            disabled={Boolean(complianceJob)}
          >
            {complianceJob ? '校对中…' : '合规校对'}
          </button>
          <button
            className="btn btn-outline btn-sm"
            data-testid="open-preview"
            onClick={() => navigate(`/studio/preview/${work.id}`)}
          >
            全文预览
          </button>
          <button
            className="btn btn-primary btn-sm"
            data-testid="export-open"
            onClick={() => setExportOpen(true)}
          >
            导出
          </button>
        </div>
      </div>

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>进度</h2>
          <span className="card-note">
            {totalWords.toLocaleString()} / {target.toLocaleString()} 字（{percent}%）· {plan.segments} 节 × 约{' '}
            {plan.wordsPerSegment} 字
          </span>
        </div>
        <div className="studio-progress" style={{ width: '100%' }}>
          <i style={{ width: `${percent}%` }} />
        </div>
        {workJobs.length > 0 && (
          <p className="studio-hint" data-testid="usage-line">
            最近任务用量：
            {workJobs
              .slice(0, 3)
              .map((job) => `${JOB_LABEL[job.kind]} ${formatUsage(job.usage)}`)
              .join(' · ')}
          </p>
        )}
        <div className="studio-row">
          <label className="field" style={{ flex: '1 1 100%' }}>
            <span>简介（导出到番茄后台）</span>
            <textarea
              rows={2}
              data-testid="work-synopsis"
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              onBlur={() => persistWork({ synopsis: synopsis.trim() })}
            />
          </label>
          <label className="field">
            <span>标签（空格分隔）</span>
            <input
              data-testid="work-tags"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              onBlur={() =>
                persistWork({ tags: tags.split(/\s+/).map((tag) => tag.trim()).filter(Boolean) })
              }
              spellCheck={false}
            />
          </label>
        </div>
        <div className="ai-label-panel" data-testid="ai-label-panel">
          <div className="ai-label-head">
            <strong>AI 标识</strong>
            <span className="card-note">显式声明 + 隐式元数据 + 生成记录（对齐 GB 45438-2025）</span>
          </div>
          <label className="check-row">
            <input
              type="checkbox"
              data-testid="ai-explicit"
              checked={aiLabel.explicit.enabled}
              onChange={(e) =>
                persistLabel({
                  explicit: { ...aiLabel.explicit, enabled: e.target.checked },
                })
              }
            />
            <span>
              显式标识
              <em>导出时在正文结尾添加文字声明，默认开启</em>
            </span>
          </label>
          <input
            className="ai-text-input"
            data-testid="ai-explicit-text"
            value={aiText}
            onChange={(e) => setAiText(e.target.value)}
            onBlur={() =>
              persistLabel({
                explicit: {
                  ...aiLabel.explicit,
                  text: aiText.trim() || '本作品由 AI 辅助生成，经人工审校。',
                },
              })
            }
            spellCheck={false}
          />
          <label className="check-row">
            <input
              type="checkbox"
              data-testid="ai-metadata"
              checked={aiLabel.implicit.enabled}
              onChange={(e) =>
                persistLabel({
                  implicit: { ...aiLabel.implicit, enabled: e.target.checked },
                })
              }
            />
            <span>
              隐式元数据
              <em>导出文件末尾内嵌生成工具、模型、提示词版本与内容摘要</em>
            </span>
          </label>
          <p className="studio-hint">
            生成记录 {aiLabel.records.length} 条
            {aiLabel.records.length
              ? ` · 最近：${aiLabel.records[aiLabel.records.length - 1].model} / ${new Date(
                  aiLabel.records[aiLabel.records.length - 1].generatedAt,
                ).toLocaleString()}`
              : ' · 生成正文后自动记录'}
          </p>
        </div>
      </section>

      {work.storyState ? (
        <StoryStateCard
          work={work}
          state={work.storyState}
          activeIndex={activeChapter?.index ?? work.storyState.position.chapterIndex}
          onSave={persistStoryState}
        />
      ) : (
        <section className="studio-card">
          <div className="studio-card-head">
            <h2>故事状态</h2>
            <span className="card-note">大纲生成后初始化</span>
          </div>
          <p className="studio-hint">
            位置 / 约束 / 伏笔账本 / 下一章承诺 / 作者真相与读者已知会在大纲生成后建立，并按 token 预算切片注入后续章节。
          </p>
        </section>
      )}

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>大纲</h2>
          <span className="card-note">
            {work.outline.length} / {plan.segments} 节 · 单节目标约 {plan.wordsPerSegment} 字
            <button
              className="btn btn-outline btn-sm"
              style={{ marginLeft: 10 }}
              onClick={() => {
                if (outlineEditing) {
                  setOutlineEditing(false)
                } else {
                  setOutlineDraft(work.outline)
                  setOutlineEditing(true)
                }
              }}
            >
              {outlineEditing ? '取消编辑' : '编辑大纲'}
            </button>
          </span>
        </div>

        {work.outline.length === 0 ? (
          <div className="studio-empty">大纲还没生成完，稍等片刻（任务条会显示进度）。</div>
        ) : outlineEditing ? (
          <>
            <div className="beat-list">
              {outlineDraft.map((beat, index) => (
                <div className="beat-row" key={beat.index}>
                  <span className="beat-index">{index + 1}</span>
                  <input
                    value={beat.title}
                    onChange={(e) =>
                      setOutlineDraft((prev) =>
                        prev.map((item, i) => (i === index ? { ...item, title: e.target.value } : item)),
                      )
                    }
                  />
                  <input
                    type="number"
                    min={300}
                    step={100}
                    value={beat.targetWords}
                    onChange={(e) =>
                      setOutlineDraft((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, targetWords: Number(e.target.value) } : item,
                        ),
                      )
                    }
                  />
                </div>
              ))}
            </div>
            <div className="studio-actions">
              <button className="btn btn-primary btn-sm" onClick={saveOutline}>
                保存大纲
              </button>
            </div>
          </>
        ) : (
          <table className="studio-table">
            <thead>
              <tr>
                <th>#</th>
                <th>标题</th>
                <th>这一节写什么</th>
                <th>目标</th>
              </tr>
            </thead>
            <tbody>
              {work.outline.map((beat) => (
                <tr key={beat.index}>
                  <td>{beat.index}</td>
                  <td>{beat.title}</td>
                  <td>{beat.summary}</td>
                  <td>{beat.targetWords} 字</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {hasIssues && (
        <section className="batch-banner" data-testid="data-issue-panel">
          <strong>
            检测到重复数据：同一节可能被保存了多条记录，或整节正文被原样写了两遍。
          </strong>
          {issues.duplicateRecords.length > 0 && (
            <span>
              重复章节记录：
              {issues.duplicateRecords
                .slice(0, 5)
                .map(
                  (group) =>
                    `第 ${group.index} 节 ${group.removable.length + group.manual.length + 1} 条`,
                )
                .join('、')}
              {issues.duplicateRecords.length > 5 ? ' 等' : ''}。修复会保留正文最多的一条，删除空记录与完全相同记录。
            </span>
          )}
          {issues.duplicatedBodies.length > 0 && (
            <span>
              整节重复：
              {issues.duplicatedBodies
                .slice(0, 5)
                .map((issue) => `第 ${issue.chapter.index} 节重复 ${issue.times} 遍`)
                .join('、')}
              {issues.duplicatedBodies.length > 5 ? ' 等' : ''}。修复会每节只保留一份。
            </span>
          )}
          {issues.duplicateRecords.some((group) => group.manual.length > 0) && (
            <span>
              有正文不同的重复记录不会自动删除，请人工确认后再处理。
            </span>
          )}
          <div className="studio-actions">
            <button
              className="btn btn-primary btn-sm"
              data-testid="repair-data"
              onClick={repairData}
            >
              修复重复数据
            </button>
          </div>
        </section>
      )}

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>章节</h2>
          <span className="card-note">单节失败只重跑该节，已完成内容不会被覆盖</span>
        </div>
        <div className="chapter-list">
          {chapters.map((chapter) => {
            const job = jobForChapter(chapter.id)
            const isActive = chapter.id === activeChapter?.id
            return (
              <div
                key={chapter.id}
                className={`chapter-row${isActive ? ' is-active' : ''}`}
                data-testid={`chapter-${chapter.index}`}
              >
                <div className="chapter-row-head">
                  <h3>
                    {chapter.index}. {chapter.title || '未命名'}
                  </h3>
                  <span className={`chapter-status is-${chapter.status}`}>
                    {job
                      ? `${job.status === 'running' ? '生成中' : '排队'} ${job.progress?.charsDone ?? 0} 字`
                      : STATUS_LABEL[chapter.status]}
                  </span>
                  <span className="card-note">{chapter.words} 字</span>
                  {chapter.repairNote && (
                    <span className="card-note" data-testid={`chapter-note-${chapter.index}`}>
                      {chapter.repairNote}
                    </span>
                  )}
                  <button
                    className="btn btn-outline btn-sm"
                    data-testid={`gen-chapter-${chapter.index}`}
                    onClick={() => generateChapter(chapter)}
                    disabled={Boolean(job)}
                  >
                    {chapter.content ? '重生成' : '生成'}
                  </button>
                  {job && (
                    <button className="btn btn-outline btn-sm" onClick={() => jobs.cancel(job.id)}>
                      中止
                    </button>
                  )}
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      setActiveId(chapter.id)
                      setDirty(false)
                    }}
                  >
                    {isActive ? '编辑中' : '编辑'}
                  </button>
                </div>
                {isActive ? (
                  <textarea
                    ref={areaRef}
                    className="studio-textarea chapter-editor"
                    data-testid="chapter-editor"
                    value={draft?.chapterId === chapter.id ? draft.content : chapter.content}
                    onChange={(e) => {
                      setDraft({ chapterId: chapter.id, content: e.target.value })
                      setDirty(true)
                    }}
                    spellCheck={false}
                  />
                ) : (
                  <div className="chapter-preview">
                    {chapter.content.slice(0, 90) || '（还没有正文）'}
                  </div>
                )}
              </div>
            )
          })}
          {chapters.length === 0 && <div className="studio-empty">还没有章节，等待大纲生成。</div>}
        </div>
      </section>

      {report ? (
        <ReportPanel
          report={report}
          chapters={chapters}
          work={work}
          onLocate={locate}
          onReview={review}
          onRewrite={rewriteFinding}
          rewritePending={rewritePending}
        />
      ) : (
        <section className="studio-card">
          <div className="studio-card-head">
            <h2>合规报告</h2>
            <span className="card-note">尚未运行</span>
          </div>
          <p className="studio-hint">
            本地规则与相似度会先跑一遍；配置模型后还会按 1500–2000 字分段做模型审校，所有引用都会回原文校验。
          </p>
        </section>
      )}

      {snapshotsState.data.length > 0 && (
        <section className="studio-card" data-testid="rewrite-history">
          <div className="studio-card-head">
            <h2>一键重写记录</h2>
            <span className="card-note">
              {snapshotsState.data.length} 条改动前快照 · 撤销只恢复正文，模型结论需重新校对
            </span>
          </div>
          <div className="rewrite-list">
            {snapshotsState.data.map((item) => (
              <div className="rewrite-row" key={item.id} data-testid="rewrite-row">
                <div>
                  <strong>第 {item.chapterIndex} 节</strong>
                  <span className="card-note"> · {new Date(item.createdAt).toLocaleTimeString()}</span>
                  <div className="rewrite-quote">
                    {item.quote.slice(0, 48)} → {item.replacement.slice(0, 48)}
                  </div>
                </div>
                <div className="studio-actions">
                  <button
                    className="btn btn-outline btn-sm"
                    data-testid="rewrite-compare"
                    onClick={() => setDiffSnapshot(item)}
                  >
                    对比
                  </button>
                  <button
                    className="btn btn-outline btn-sm"
                    data-testid="rewrite-undo"
                    onClick={() => undoSnapshot(item)}
                  >
                    撤销
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <Modal
        open={Boolean(diffSnapshot)}
        title="改稿对比"
        desc={
          diffSnapshot
            ? `第 ${diffSnapshot.chapterIndex} 节 · 快照 ${new Date(diffSnapshot.createdAt).toLocaleString()}`
            : ''
        }
        size="wide"
        onClose={() => setDiffSnapshot(null)}
      >
        <div className="modal-body">
          <div className="diff-grid">
            <div className="diff-col">
              <h3>改动前</h3>
              <pre className="export-pre" data-testid="diff-before">
                {diffSnapshot?.before ?? ''}
              </pre>
            </div>
            <div className="diff-col">
              <h3>改动后</h3>
              <pre className="export-pre" data-testid="diff-after">
                {diffSnapshot?.after ?? ''}
              </pre>
            </div>
          </div>
        </div>
      </Modal>

      <ExportDialog
        open={exportOpen}
        work={work}
        chapters={chapters}
        report={report}
        includeAiDisclosure={pref.exportIncludeAiDisclosure}
        includeAiMetadata={pref.exportIncludeAiMetadata}
        oneSentencePerLine={pref.exportOneSentencePerLine}
        onToggleDisclosure={(value) => {
          const next = { ...pref, exportIncludeAiDisclosure: value }
          setPref(next)
          savePref(next)
        }}
        onToggleMetadata={(value) => {
          const next = { ...pref, exportIncludeAiMetadata: value }
          setPref(next)
          savePref(next)
        }}
        onToggleOneSentence={(value) => {
          const next = { ...pref, exportOneSentencePerLine: value }
          setPref(next)
          savePref(next)
        }}
        onClose={() => setExportOpen(false)}
      />
    </div>
  )
}
