import { useEffect, useRef, useState } from 'react'
import { jobs } from '../../lib/studio/jobs/queue'
import { errorMessage, useJobsSnapshot, useWorks } from '../../lib/studio/store'
import { WORK_STATUS_LABEL, countWords } from '../../lib/studio/models'
import { navigate, type Route } from '../../lib/useHashRoute'
import type { Settings } from '../../lib/types'
import { useToast } from '../ToastProvider'
import JobBar from './JobBar'
import TopicBoard from './TopicBoard'
import WorkSpace from './WorkSpace'
import ReportPage from './ReportPage'
import PreviewPage from './PreviewPage'
import BatchBoard from './BatchBoard'
import BatchDetail from './BatchDetail'
import ReferencePage from './ReferencePage'
import { migratePrefReferences } from '../../lib/studio/references'
import { startBatchRunner } from '../../lib/studio/batch/orchestrator'

type Props = {
  route: Route
  settings: Settings
  onOpenSettings: () => void
}

export default function StudioShell({ route, settings, onOpenSettings }: Props) {
  const { showToast } = useToast()
  const works = useWorks()
  const snapshot = useJobsSnapshot()
  const [booting, setBooting] = useState(true)
  const booted = useRef(false)

  useEffect(() => {
    jobs.configure(settings)
  }, [settings])

  useEffect(() => {
    startBatchRunner()
  }, [])

  useEffect(() => {
    if (booted.current) return
    booted.current = true
    jobs
      .init()
      .then(() => jobs.resumeInterrupted())
      .then(async (count) => {
        if (count) showToast(`已恢复 ${count} 个中断任务，可继续生成`)
        const migrated = await migratePrefReferences()
        if (migrated) showToast(`已迁移 ${migrated} 份参考文本到参考库`)
        startBatchRunner()
      })
      .catch((err) => showToast(errorMessage(err)))
      .finally(() => setBooting(false))
  }, [showToast])

  const section = route.segments[0] ?? 'home'
  const configured = Boolean(settings.apiKey.trim())

  let page = (
    <div className="studio-page">
      <div className="studio-card">
        <div className="studio-card-head">
          <h2>作品</h2>
          <span className="card-note">{works.data.length} 篇 · 数据保存在本地 IndexedDB</span>
        </div>
        {works.error && <div className="error-box">{works.error}</div>}
        {works.data.length === 0 ? (
          <div className="studio-empty">
            还没有作品。先去「选题池」粘贴一份榜单，生成选题卡与大纲。
            <div style={{ marginTop: 12 }}>
              <button className="btn btn-primary btn-sm" onClick={() => navigate('/studio/topics')}>
                去选题池
              </button>
            </div>
          </div>
        ) : (
          <div className="topic-grid">
            {works.data.map((work) => (
              <button
                key={work.id}
                className="topic-card"
                onClick={() => navigate(`/studio/work/${work.id}`)}
              >
                <h3>{work.title}</h3>
                <div className="topic-tags">
                  <span>{work.category}</span>
                  <span>{WORK_STATUS_LABEL[work.status]}</span>
                </div>
                <div className="topic-foot">
                  <span>
                    {countWords(work.synopsis) ? work.synopsis.slice(0, 30) : '暂无简介'}
                  </span>
                  <span>
                    {work.actualWords}/{work.targetWords} 字
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="studio-hint">
        当前任务：运行 {snapshot.running} · 排队 {snapshot.queued}
        {snapshot.leader ? '' : ` · ${snapshot.leaderHint || '未取得执行权'}`}
      </p>
    </div>
  )

  if (section === 'topics') page = <TopicBoard settings={settings} onOpenSettings={onOpenSettings} />
  else if (section === 'batches') page = <BatchBoard settings={settings} onOpenSettings={onOpenSettings} />
  else if (section === 'batch' && route.segments[1]) page = <BatchDetail batchId={route.segments[1]} />
  else if (section === 'references') page = <ReferencePage />
  else if (section === 'work' && route.segments[1]) page = <WorkSpace workId={route.segments[1]} settings={settings} />
  else if (section === 'preview' && route.segments[1]) page = <PreviewPage workId={route.segments[1]} />
  else if (section === 'report' && route.segments[1]) page = <ReportPage reportId={route.segments[1]} />

  return (
    <div className="studio">
      <aside className="studio-side">
        <div className="studio-side-title">工作室</div>
        <nav className="studio-nav">
          <button className={section === 'home' ? 'is-on' : ''} onClick={() => navigate('/studio')}>
            概览
          </button>
          <button
            className={section === 'topics' ? 'is-on' : ''}
            onClick={() => navigate('/studio/topics')}
          >
            选题池
          </button>
          <button
            className={section === 'batches' || section === 'batch' ? 'is-on' : ''}
            onClick={() => navigate('/studio/batches')}
          >
            批量生产
          </button>
          <button
            className={section === 'references' ? 'is-on' : ''}
            onClick={() => navigate('/studio/references')}
          >
            参考库
          </button>
        </nav>
        <div className="studio-side-sub">作品</div>
        <div className="studio-work-list">
          {works.data.map((work) => (
            <button
              key={work.id}
              className={`studio-work-item${section === 'work' && route.segments[1] === work.id ? ' is-on' : ''}`}
              onClick={() => navigate(`/studio/work/${work.id}`)}
            >
              <span className="work-name">{work.title || '未命名作品'}</span>
              <span className="work-meta">
                {WORK_STATUS_LABEL[work.status]} · {work.actualWords} 字
              </span>
            </button>
          ))}
          {!works.loading && works.data.length === 0 && (
            <span className="studio-hint" style={{ padding: '4px 10px' }}>
              暂无作品
            </span>
          )}
        </div>
        <div className="studio-side-foot">
          {configured ? (
            <span className="studio-model">{settings.model || '已配置模型'}</span>
          ) : (
            <button className="btn btn-outline btn-sm" onClick={onOpenSettings}>
              配置模型
            </button>
          )}
        </div>
      </aside>

      <main className="studio-main">
        {booting ? <div className="studio-empty">正在打开本地数据库…</div> : page}
      </main>
      <JobBar />
    </div>
  )
}
