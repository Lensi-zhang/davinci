import { useMemo, useState } from 'react'
import { navigate } from '../../lib/useHashRoute'
import { useChapters, useLatestReport, useWork } from '../../lib/studio/store'
import { countWords, planLength } from '../../lib/studio/models'
import { explicitLabelText } from '../../lib/studio/format/tomato'
import { loadPref, savePref } from '../../lib/studio/pref'
import { inspectChapterIssues } from '../../lib/studio/repair'
import { toOneSentencePerLine } from '../../lib/text'
import ExportDialog from './ExportDialog'

type Props = { workId: string }

const CN_DIGITS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

function chapterLabel(index: number): string {
  if (index >= 1 && index <= CN_DIGITS.length) return `${CN_DIGITS[index - 1]}、`
  return `${index}、`
}

/** 整篇阅读页：按番茄导出版式把标题、简介、分节正文串起来通读 */
export default function PreviewPage({ workId }: Props) {
  const workState = useWork(workId)
  const chaptersState = useChapters(workId)
  const reportState = useLatestReport(workId)
  const [exportOpen, setExportOpen] = useState(false)
  const [pref, setPref] = useState(() => loadPref())

  const work = workState.data
  const chapters = useMemo(
    () => [...chaptersState.data].sort((a, b) => a.index - b.index),
    [chaptersState.data],
  )
  const totalWords = chapters.reduce((sum, chapter) => sum + countWords(chapter.content), 0)
  const plan = planLength(work?.targetWords ?? 0)
  const failed = chapters.filter((chapter) => chapter.status === 'failed').length
  const missing = chapters.filter(
    (chapter) => !chapter.content.trim() && chapter.status !== 'failed',
  ).length
  const label = work?.aiLabel
  const explicitOn = label?.explicit.enabled !== false
  const issues = useMemo(() => inspectChapterIssues(chaptersState.data), [chaptersState.data])
  const hasIssues =
    issues.duplicateRecords.length > 0 || issues.duplicatedBodies.length > 0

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

  return (
    <div className="studio-page preview-page" data-testid="preview-page">
      <div className="studio-page-head">
        <div>
          <h1>{work.title || '未命名作品'}</h1>
          <p data-testid="preview-stats">
            全文预览 · {chapters.length} 节 · 共 {totalWords.toLocaleString()} 字（目标{' '}
            {plan.total.toLocaleString()} 字）
            {missing ? ` · ${missing} 节未生成` : ''}
            {failed ? ` · ${failed} 节生成失败` : ''}
          </p>
        </div>
        <div className="studio-actions">
          <button
            className="btn btn-outline btn-sm"
            data-testid="preview-back"
            onClick={() => navigate(`/studio/work/${work.id}`)}
          >
            返回作品
          </button>
          <button
            className="btn btn-primary btn-sm"
            data-testid="preview-export"
            onClick={() => setExportOpen(true)}
          >
            去导出
          </button>
        </div>
      </div>

      {hasIssues && (
        <div className="batch-banner" data-testid="preview-issue">
          <strong>本作品有重复数据，预览里同一节会出现两次。</strong>
          <span>
            检测到 {issues.duplicateRecords.length} 组重复章节记录、
            {issues.duplicatedBodies.length} 节整节重复；请回作品页点「修复重复数据」后再导出。
          </span>
          <div className="studio-actions">
            <button
              className="btn btn-outline btn-sm"
              data-testid="preview-go-repair"
              onClick={() => navigate(`/studio/work/${work.id}`)}
            >
              去作品页修复
            </button>
          </div>
        </div>
      )}

      <section className="studio-card preview-label" data-testid="preview-ai-label">
        <div className="studio-card-head">
          <h2>AI 声明</h2>
          <span className="card-note">
            显式标识{explicitOn ? '已开启' : '未开启'} · 隐式元数据
            {label?.implicit.enabled === false ? '未开启' : '已开启'} · 生成记录{' '}
            {label?.records.length ?? 0} 条
          </span>
        </div>
        <p className="preview-label-text">
          {explicitOn ? explicitLabelText(work) : '未开启显式标识：导出与发布时不会附带 AI 生成声明。'}
        </p>
        <p className="studio-hint">
          声明与元数据在导出时写入文本；这里只读展示，修改请回作品页的「AI 标识」面板。
        </p>
      </section>

      <article className="studio-card preview-sheet">
        <div className="studio-card-head">
          <h2>{work.title || '未命名作品'}</h2>
          <span className="card-note">
            {work.category}
            {work.tags.length ? ` · ${work.tags.join(' ')}` : ''}
            {work.penName ? ` · ${work.penName}` : ''}
          </span>
        </div>
        <p className="preview-synopsis" data-testid="preview-synopsis">
          【简介】{work.synopsis.trim() || '（未填写简介）'}
        </p>

        <div className="preview-body">
          {chapters.map((chapter) => {
            const empty = !chapter.content.trim()
            const isFailed = chapter.status === 'failed'
            return (
              <section
                key={chapter.id}
                className={`preview-chapter${empty ? ' is-empty' : ''}${isFailed ? ' is-failed' : ''}`}
                data-testid={`preview-chapter-${chapter.index}`}
                data-status={empty ? (isFailed ? 'failed' : 'empty') : chapter.status}
              >
                <div className="preview-chapter-head">
                  <h3>
                    {chapterLabel(chapter.index)}
                    {chapter.title.trim() || '未命名'}
                  </h3>
                  <span className="card-note">{countWords(chapter.content)} 字</span>
                  {(empty || isFailed) && (
                    <span className="preview-badge" data-testid="preview-badge">
                      {isFailed ? '生成失败' : '未生成'}
                    </span>
                  )}
                </div>
                {empty ? (
                  <p className="preview-missing">
                    {isFailed
                      ? '本节生成失败：可回作品页单独重试这一节，或手动补写。'
                      : '本节还没有正文：可回作品页生成这一节。'}
                  </p>
                ) : (
                  <div className="preview-text">{toOneSentencePerLine(chapter.content)}</div>
                )}
              </section>
            )
          })}
          {!chapters.length && <div className="studio-empty">还没有章节，等待大纲生成。</div>}
        </div>

        <p className="preview-total">（全文 {totalWords.toLocaleString()} 字）</p>
      </article>

      <ExportDialog
        open={exportOpen}
        work={work}
        chapters={chapters}
        report={reportState.data}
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
