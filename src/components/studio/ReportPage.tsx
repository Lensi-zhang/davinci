import { navigate } from '../../lib/useHashRoute'
import { useChapters, useReport, useWork } from '../../lib/studio/store'
import ReportPanel from './ReportPanel'

type Props = { reportId: string }

export default function ReportPage({ reportId }: Props) {
  const reportState = useReport(reportId)
  const chapters = useChapters(reportState.data?.workId)
  const work = useWork(reportState.data?.workId)

  const report = reportState.data
  return (
    <div className="studio-page">
      <div className="studio-page-head">
        <div>
          <h1>校对报告</h1>
          <p>报告留档在同一作品下，可对比改稿前后的结论变化。</p>
        </div>
        <div className="studio-actions">
          {report && (
            <button
              className="btn btn-outline btn-sm"
              onClick={() => navigate(`/studio/work/${report.workId}`)}
            >
              返回作品
            </button>
          )}
        </div>
      </div>
      {reportState.error && <div className="error-box">{reportState.error}</div>}
      {!report && !reportState.loading ? (
        <div className="studio-empty">没有找到这份报告。</div>
      ) : report ? (
        <ReportPanel report={report} chapters={chapters.data} work={work.data} />
      ) : null}
    </div>
  )
}
