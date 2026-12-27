import { useMemo, useState } from 'react'
import type { Chapter, ComplianceReport, Finding, Work } from '../../lib/studio/models'
import { buildMechanicalChecklist } from '../../lib/studio/compliance/checklist'
import { isAutoFixable } from '../../lib/studio/compliance/autofix'
import { loadRulepack } from '../../lib/studio/compliance/rulepack'

const LEVEL_LABEL: Record<Finding['level'], string> = {
  block: '阻断',
  warn: '提醒',
  info: '提示',
}

const DIMENSION_LABEL: Record<Finding['dimension'], string> = {
  plagiarism: '相似度',
  sensitive: '敏感内容',
  aiPolicy: 'AI 标识',
  format: '格式',
}

const DECISION_LABEL: Record<NonNullable<ComplianceReport['reviewer']>['decision'], string> = {
  accepted: '通过',
  waived: '已豁免',
  need_edit: '需修改',
}

type Props = {
  report: ComplianceReport
  chapters: Chapter[]
  work?: Work | null
  onLocate?: (chapterId: string, start: number, quote: string) => void
  onReview?: (decision: 'accepted' | 'waived' | 'need_edit', note: string) => void
  /** 一键重写：只对可自动修复的问题开放，由上层入队 rewrite 任务 */
  onRewrite?: (finding: Finding) => void
  /** 正在重写的问题条目 id，用于禁用按钮 */
  rewritePending?: string[]
}

const CHECK_LABEL: Record<NonNullable<ComplianceReport['checklist']>[number]['status'], string> = {
  pass: '通过',
  warn: '提醒',
  fail: '不通过',
}

export default function ReportPanel({
  report,
  chapters,
  work,
  onLocate,
  onReview,
  onRewrite,
  rewritePending = [],
}: Props) {
  const [filter, setFilter] = useState<'all' | Finding['level']>('all')
  const [note, setNote] = useState(report.reviewer?.note ?? '')

  const checklist = useMemo(() => {
    if (report.checklist?.length) return report.checklist
    if (!work) return []
    return buildMechanicalChecklist({
      work,
      chapters,
      rulepack: loadRulepack(),
      findings: report.findings,
    })
  }, [report, work, chapters])

  const chapterIndex = new Map(chapters.map((chapter) => [chapter.id, chapter.index]))
  const findings =
    filter === 'all' ? report.findings : report.findings.filter((item) => item.level === filter)

  const locate = (finding: Finding) => {
    if (!finding.chapterId || !onLocate) return
    const chapter = chapters.find((item) => item.id === finding.chapterId)
    const start = finding.start ?? chapter?.content.indexOf(finding.quote) ?? -1
    if (start < 0) return
    onLocate(finding.chapterId, start, finding.quote)
  }

  const submit = (decision: 'accepted' | 'waived' | 'need_edit') => {
    if (!onReview) return
    onReview(decision, note)
  }

  return (
    <section className="studio-card" data-testid="report-panel">
      <div className="studio-card-head">
        <h2>合规报告</h2>
        <span className="card-note">
          规则包 {report.rulepackVersion} · {report.model || '未配置模型'}
        </span>
      </div>

      <div className="report-grid">
        <div className="report-metric">
          <b className={report.overall === 'block' ? 'studio-warn' : ''}>
            {report.overall === 'pass' ? '通过' : report.overall === 'warn' ? '提醒' : '阻断'}
          </b>
          <span>总体结论</span>
        </div>
        <div className="report-metric">
          <b>{report.scores.plagiarism}</b>
          <span>相似度安全分</span>
        </div>
        <div className="report-metric">
          <b>{report.scores.sensitive}</b>
          <span>敏感内容安全分</span>
        </div>
        <div className="report-metric">
          <b>{report.scores.aiPolicy}</b>
          <span>AI 标识安全分</span>
        </div>
        <div className="report-metric">
          <b>{report.stats.chars.toLocaleString()}</b>
          <span>审校字数</span>
        </div>
        <div className="report-metric">
          <b>{report.stats.droppedQuotes}</b>
          <span>丢弃的无效引用</span>
        </div>
      </div>

      <p className="studio-hint">
        报告只是风险提示，不等同于平台审核结果。模型给出的引用若在原文中找不到会被丢弃（见「丢弃的无效引用」）。
        能定位到正文片段的问题可「一键重写」：只替换该片段，并自动重跑这一节的规则与相似度复检；结构性、AI 标识类问题需人工判断。
      </p>

      {report.params && (
        <p className="studio-hint" data-testid="report-params">
          生成参数：{report.params.lengthTarget} 字 / {report.params.segments} 节 × 约{' '}
          {report.params.wordsPerSegment} 字 · 风格 {report.params.styleId || '默认'} · 模型{' '}
          {report.params.model || '未配置'} · 温度 {report.params.temperature ?? '—'} · 提示词{' '}
          {report.params.promptVersion}
          {report.batchId ? ` · 批次 ${report.batchId}` : ''}
        </p>
      )}

      {checklist.length > 0 && (
        <div className="checklist" data-testid="mechanical-checklist">
          <div className="studio-card-head">
            <h2>机械化审读清单</h2>
            <span className="card-note">
              本地确定性检查 ·{' '}
              {checklist.filter((item) => item.status === 'fail').length} 项不通过
            </span>
          </div>
          <ul className="checklist-list">
            {checklist.map((item) => (
              <li
                key={item.id}
                className={`checklist-item is-${item.status}`}
                data-testid="checklist-item"
              >
                <span className="checklist-badge">{CHECK_LABEL[item.status]}</span>
                <span className="checklist-label">{item.label}</span>
                <span className="checklist-detail">{item.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="studio-chips">
        {(['all', 'block', 'warn', 'info'] as const).map((level) => (
          <button
            key={level}
            className={`studio-chip${filter === level ? ' is-on' : ''}`}
            onClick={() => setFilter(level)}
          >
            {level === 'all' ? `全部 ${report.findings.length}` : `${LEVEL_LABEL[level]} ${report.findings.filter((item) => item.level === level).length}`}
          </button>
        ))}
      </div>

      {findings.length === 0 ? (
        <div className="studio-empty">这个筛选下没有问题条目。</div>
      ) : (
        <div className="finding-list">
          {findings.map((finding) => {
            const autoFixable = Boolean(onRewrite) && isAutoFixable(finding)
            const pending = rewritePending.includes(finding.id)
            return (
              <article
                key={finding.id}
                className="finding-item"
                data-testid="finding-item"
                data-source={finding.source}
                data-rule={finding.ruleId ?? ''}
              >
                <div className="finding-head">
                  <span className={`level-badge level-${finding.level}`}>{LEVEL_LABEL[finding.level]}</span>
                  <span>{DIMENSION_LABEL[finding.dimension]}</span>
                  {finding.chapterId && <span>第 {chapterIndex.get(finding.chapterId) ?? '?'} 节</span>}
                  <span>
                    {finding.source === 'rule' ? '规则' : finding.source === 'similarity' ? '相似度' : '模型'}
                  </span>
                </div>
                {finding.quote && <div className="finding-quote">{finding.quote}</div>}
                <div className="finding-suggestion">{finding.reason}</div>
                {finding.suggestion && (
                  <div className="finding-suggestion">建议：{finding.suggestion}</div>
                )}
                <div className="finding-actions">
                  {finding.chapterId && onLocate && (
                    <button className="btn btn-outline btn-sm" onClick={() => locate(finding)}>
                      定位原文
                    </button>
                  )}
                  {autoFixable ? (
                    <button
                      className="btn btn-primary btn-sm"
                      data-testid="finding-rewrite"
                      disabled={pending}
                      onClick={() => onRewrite?.(finding)}
                    >
                      {pending ? '重写中…' : '一键重写'}
                    </button>
                  ) : onRewrite ? (
                    <span className="card-note" data-testid="finding-manual">
                      需人工判断
                    </span>
                  ) : null}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {onReview && (
        <div className="studio-card">
          <div className="studio-card-head">
            <h2>人工终审</h2>
            <span className="card-note">
              {report.reviewer
                ? `${DECISION_LABEL[report.reviewer.decision]} · ${new Date(report.reviewer.at).toLocaleString()}`
                : '尚未签署'}
            </span>
          </div>
          <label className="field">
            <span>终审备注（选择「豁免」时必填）</span>
            <textarea
              data-testid="review-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：已核对原文，仅个别敏感词，属剧情必要且已弱化处理"
            />
          </label>
          <div className="studio-actions">
            <button
              className="btn btn-primary btn-sm"
              data-testid="review-accept"
              onClick={() => submit('accepted')}
            >
              终审通过
            </button>
            <button
              className="btn btn-outline btn-sm"
              data-testid="review-waive"
              onClick={() => submit('waived')}
            >
              标记豁免
            </button>
            <button
              className="btn btn-danger btn-sm"
              data-testid="review-need-edit"
              onClick={() => submit('need_edit')}
            >
              需修改
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
