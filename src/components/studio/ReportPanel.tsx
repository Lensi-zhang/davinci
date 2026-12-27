import { useState } from 'react'
import type { Chapter, ComplianceReport, Finding } from '../../lib/studio/models'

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
  onLocate?: (chapterId: string, start: number, quote: string) => void
  onReview?: (decision: 'accepted' | 'waived' | 'need_edit', note: string) => void
}

export default function ReportPanel({ report, chapters, onLocate, onReview }: Props) {
  const [filter, setFilter] = useState<'all' | Finding['level']>('all')
  const [note, setNote] = useState(report.reviewer?.note ?? '')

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
      </p>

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
          {findings.map((finding) => (
            <article key={finding.id} className="finding-item" data-testid="finding-item">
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
              </div>
            </article>
          ))}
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
