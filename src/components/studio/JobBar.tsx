import { jobs } from '../../lib/studio/jobs/queue'
import { useJobsSnapshot } from '../../lib/studio/store'
import type { JobKind } from '../../lib/studio/models'

const KIND_LABEL: Record<JobKind, string> = {
  topic: '选题卡',
  outline: '大纲',
  segment: '正文',
  compliance: '合规校对',
  rewrite: '改写',
}

/** 全局任务条：跨路由展示当前任务与流式进度 */
export default function JobBar() {
  const snapshot = useJobsSnapshot()
  const running = snapshot.jobs.find((job) => job.status === 'running')
  if (!running && !snapshot.queued) return null

  const progress = running?.progress
  const target = progress?.charsTarget ?? 0
  const done = progress?.charsDone ?? running?.live?.chars ?? 0
  const percent = target > 0 ? Math.min(100, Math.round((done / target) * 100)) : 0

  return (
    <div className="job-bar">
      <div className="job-bar-inner">
        {running ? (
          <>
            <span>{KIND_LABEL[running.kind]} · 运行中</span>
            <span className="job-stage">
              {progress?.stage ?? '准备中'}
              {target > 0 ? ` · ${done}/${target} 字` : ''}
            </span>
            <span className="job-progress" aria-hidden="true">
              <i style={{ width: `${percent}%` }} />
            </span>
            <span className="job-text">{running.live?.text.slice(-40) || ''}</span>
            <button className="btn btn-outline btn-sm" onClick={() => jobs.cancel(running.id)}>
              中止
            </button>
          </>
        ) : (
          <span className="job-stage">排队中：{snapshot.queued} 个任务</span>
        )}
        {snapshot.queued > 0 && running && (
          <span className="job-text">另有 {snapshot.queued} 个任务排队</span>
        )}
        {!snapshot.leader && <span className="job-text">{snapshot.leaderHint || '未取得执行权'}</span>}
      </div>
    </div>
  )
}
