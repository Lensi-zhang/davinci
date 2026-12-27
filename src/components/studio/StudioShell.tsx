import { navigate, type Route } from '../../lib/useHashRoute'
import type { Settings } from '../../lib/types'

type Props = {
  route: Route
  settings: Settings
  onOpenSettings: () => void
}

/** 工作室外壳（P0）：独立容器 + 分组导航，主体先放占位页 */
export default function StudioShell({ route, settings, onOpenSettings }: Props) {
  const section = route.segments[0] ?? 'home'
  const configured = Boolean(settings.apiKey.trim())

  return (
    <div className="studio">
      <aside className="studio-side">
        <div className="studio-side-title">工作室</div>
        <nav className="studio-nav">
          <button
            className={section === 'home' ? 'is-on' : ''}
            onClick={() => navigate('/studio')}
          >
            概览
          </button>
          <button
            className={section === 'topics' ? 'is-on' : ''}
            onClick={() => navigate('/studio/topics')}
          >
            选题池
          </button>
        </nav>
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
        <div className="studio-placeholder">
          <h2>{section === 'topics' ? '选题池' : '工作室'}</h2>
          <p>短篇生成与合规校对正在装配中：作品、章节与任务都会保存在本地 IndexedDB。</p>
        </div>
      </main>
    </div>
  )
}
