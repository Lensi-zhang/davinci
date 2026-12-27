import { useMemo, useState } from 'react'
import { CATEGORIES } from '../../lib/categories'
import type { Settings } from '../../lib/types'
import { uid } from '../../lib/text'
import { navigate } from '../../lib/useHashRoute'
import { notifyStudioChange } from '../../lib/studio/bus'
import { jobs } from '../../lib/studio/jobs/queue'
import {
  LENGTH_TIERS,
  SHORT_STORY_MIN_WORDS,
  createWork,
  planLength,
  type HotSource,
  type Topic,
} from '../../lib/studio/models'
import { parseRanking, type RankingParseResult } from '../../lib/studio/ranking'
import { repo } from '../../lib/studio/repo'
import { STYLE_PRESETS } from '../../lib/studio/styles'
import {
  errorMessage,
  useHotSources,
  useJobsSnapshot,
  useTopics,
} from '../../lib/studio/store'
import { useToast } from '../ToastProvider'

type Props = {
  settings: Settings
  onOpenSettings: () => void
}

const LENGTH_OPTIONS = LENGTH_TIERS

function todayLabel(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export default function TopicBoard({ settings, onOpenSettings }: Props) {
  const { showToast } = useToast()
  const topics = useTopics()
  const sources = useHotSources()
  const snapshot = useJobsSnapshot()

  const [sourceName, setSourceName] = useState(`番茄短篇热榜-${todayLabel()} 手动录入`)
  const [sourceNote, setSourceNote] = useState('用户手动粘贴录入，非平台实时数据')
  const [rawText, setRawText] = useState('')
  const [parsed, setParsed] = useState<RankingParseResult | null>(null)
  const [activeSourceId, setActiveSourceId] = useState('')
  const [category, setCategory] = useState(CATEGORIES[0])
  const [styleId, setStyleId] = useState(STYLE_PRESETS[0].id)
  const [count, setCount] = useState(4)
  const [lengthTarget, setLengthTarget] = useState<number>(12000)
  const [customMode, setCustomMode] = useState(false)
  const [customLength, setCustomLength] = useState('15000')
  const [selectedTopicId, setSelectedTopicId] = useState('')
  const [busy, setBusy] = useState(false)

  const effectiveLength = customMode
    ? Math.max(3000, Math.round(Number(customLength) || 12000))
    : lengthTarget
  const plan = planLength(effectiveLength)

  const topicJob = snapshot.jobs.find(
    (job) => job.kind === 'topic' && (job.status === 'queued' || job.status === 'running'),
  )
  const outlineJob = snapshot.jobs.find(
    (job) => job.kind === 'outline' && (job.status === 'queued' || job.status === 'running'),
  )

  const activeSource = useMemo(
    () => sources.data.find((item) => item.id === activeSourceId) ?? sources.data[0] ?? null,
    [sources.data, activeSourceId],
  )
  const selectedTopic = topics.data.find((item) => item.id === selectedTopicId) ?? null
  const usableTopics = topics.data.filter((topic) => topic.status !== 'used')

  const configured = Boolean(settings.apiKey.trim())

  const doParse = () => {
    const result = parseRanking(rawText)
    setParsed(result)
    if (!result.entries.length) {
      showToast('没有解析出条目，请检查格式（每行一个标题，可用逗号分隔热度）')
    } else {
      showToast(`解析出 ${result.entries.length} 条${result.errors.length ? `，${result.errors.length} 行有问题` : ''}`)
    }
  }

  const saveSource = async () => {
    const result = parsed ?? parseRanking(rawText)
    if (!result.entries.length) {
      showToast('先粘贴并解析出至少一条榜单')
      return
    }
    if (!sourceName.trim()) {
      showToast('来源名称不能为空（用于追溯选题出处）')
      return
    }
    const source: HotSource = {
      id: uid('hot'),
      kind: 'manual-ranking',
      name: sourceName.trim(),
      capturedAt: Date.now(),
      note: sourceNote.trim() || '手动录入',
      entries: result.entries,
    }
    try {
      await repo.putHotSource(source)
      setActiveSourceId(source.id)
      notifyStudioChange()
      showToast(`热点来源已保存（${result.entries.length} 条）`)
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  const generateTopics = async () => {
    if (!configured) {
      showToast('先配置模型才能生成选题卡')
      onOpenSettings()
      return
    }
    setBusy(true)
    try {
      await jobs.enqueue({
        kind: 'topic',
        spec: {
          hotSourceId: activeSource?.id,
          category,
          count,
          styleId,
        },
      })
      showToast('已加入队列：生成选题卡')
    } catch (err) {
      showToast(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const createOutline = async () => {
    if (!selectedTopic) {
      showToast('先选中一张选题卡')
      return
    }
    if (!configured) {
      showToast('先配置模型才能生成大纲')
      onOpenSettings()
      return
    }
    setBusy(true)
    try {
      const title = selectedTopic.titleCandidates[0] || selectedTopic.title
      const work = createWork({
        title,
        category: selectedTopic.category,
        targetWords: plan.total,
        styleId,
        topicId: selectedTopic.id,
        tags: selectedTopic.tags,
        synopsis: selectedTopic.hook.slice(0, 300),
      })
      await repo.putWork(work)
      await repo.putTopic({ ...selectedTopic, status: 'used' })
      notifyStudioChange()
      await jobs.enqueue({ kind: 'outline', workId: work.id, force: true })
      showToast('已创建作品并开始生成大纲')
      navigate(`/studio/work/${work.id}`)
    } catch (err) {
      showToast(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="studio-page">
      <div className="studio-page-head">
        <div>
          <h1>选题池</h1>
          <p>手动录入榜单 → 生成选题卡 → 采纳并生成大纲。榜单只作为趋势参考，不做任何抓取。</p>
        </div>
        <div className="studio-actions">
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/studio')}>
            返回概览
          </button>
        </div>
      </div>

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>① 热点榜单（手动录入）</h2>
          <span className="card-note">来源与时间会一起入库，便于追溯</span>
        </div>
        <div className="studio-row">
          <label className="field">
            <span>来源名称</span>
            <input
              data-testid="hot-name"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              spellCheck={false}
            />
          </label>
          <label className="field">
            <span>备注</span>
            <input
              data-testid="hot-note"
              value={sourceNote}
              onChange={(e) => setSourceNote(e.target.value)}
              spellCheck={false}
            />
          </label>
        </div>
        <textarea
          className="studio-textarea"
          data-testid="hot-input"
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={`每行一条，支持这些格式：\n1. 我在殡仪馆上夜班\n2、退婚那天，我继承了祖宅，9234\n标题<TAB>热度`}
          spellCheck={false}
        />
        <div className="studio-actions">
          <button className="btn btn-outline btn-sm" data-testid="parse-ranking" onClick={doParse}>
            解析预览
          </button>
          <button className="btn btn-primary btn-sm" data-testid="save-source" onClick={saveSource}>
            保存热点来源
          </button>
          {parsed && (
            <span className="studio-hint">
              解析 {parsed.entries.length} 条，问题 {parsed.errors.length} 行
            </span>
          )}
        </div>
        {parsed && (
          <>
            {parsed.entries.length > 0 && (
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>标题</th>
                    <th>热度</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.entries.slice(0, 8).map((entry, i) => (
                    <tr key={`${entry.title}-${i}`}>
                      <td>{i + 1}</td>
                      <td>{entry.title}</td>
                      <td>{entry.heat ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {parsed.errors.length > 0 && (
              <ul className="warn-list">
                {parsed.errors.map((error) => (
                  <li key={error.line}>
                    第 {error.line} 行：{error.message}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {sources.data.length > 0 && (
          <div className="studio-row">
            <label className="field">
              <span>已保存的热点来源</span>
              <select
                data-testid="hot-source-select"
                value={activeSource?.id ?? ''}
                onChange={(e) => setActiveSourceId(e.target.value)}
              >
                {sources.data.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.name}（{new Date(source.capturedAt).toLocaleString()}，{source.entries.length} 条）
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </section>

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>② 选题卡</h2>
          <span className="card-note">{usableTopics.length} 张可用</span>
        </div>
        <div className="studio-chips">
          {CATEGORIES.map((item) => (
            <button
              key={item}
              className={`studio-chip${category === item ? ' is-on' : ''}`}
              onClick={() => setCategory(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="studio-row">
          <label className="field">
            <span>风格</span>
            <select value={styleId} onChange={(e) => setStyleId(e.target.value)}>
              {STYLE_PRESETS.map((style) => (
                <option key={style.id} value={style.id}>
                  {style.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>生成数量</span>
            <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {[3, 4, 5].map((value) => (
                <option key={value} value={value}>
                  {value} 张
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn btn-primary btn-sm"
            data-testid="gen-topics"
            onClick={generateTopics}
            disabled={busy || Boolean(topicJob)}
          >
            {topicJob ? `生成中：${topicJob.progress?.charsDone ?? 0} 字` : '生成选题卡'}
          </button>
        </div>
        {topics.error && <div className="error-box">{topics.error}</div>}
        {usableTopics.length === 0 ? (
          <div className="studio-empty">还没有选题卡。先保存热点来源，再点「生成选题卡」。</div>
        ) : (
          <div className="topic-grid">
            {usableTopics.map((topic: Topic, index) => (
              <button
                key={topic.id}
                className={`topic-card${selectedTopicId === topic.id ? ' is-on' : ''}`}
                data-testid={`topic-card-${index}`}
                onClick={() => setSelectedTopicId(topic.id)}
              >
                <h3>{topic.title}</h3>
                <div className="topic-tags">
                  <span>{topic.category}</span>
                  {topic.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
                <dl>
                  <dt>钩子</dt>
                  <dd>{topic.hook || '—'}</dd>
                  <dt>冲突</dt>
                  <dd>{topic.conflict || '—'}</dd>
                  <dt>人物</dt>
                  <dd>{topic.cast || '—'}</dd>
                  <dt>落点</dt>
                  <dd>{topic.payoff || '—'}</dd>
                </dl>
                <div className="topic-foot">
                  <span>{topic.titleCandidates.slice(0, 2).join(' / ')}</span>
                  <span>{selectedTopicId === topic.id ? '已选中' : '点击选中'}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>③ 大纲与作品</h2>
          <span className="card-note">分段数与单节字数按档位公式计算</span>
        </div>
        <div className="studio-row">
          <label className="field">
            <span>篇幅档位</span>
            <select
              data-testid="length-select"
              value={customMode ? 'custom' : String(lengthTarget)}
              onChange={(e) => {
                if (e.target.value === 'custom') {
                  setCustomMode(true)
                  return
                }
                setCustomMode(false)
                setLengthTarget(Number(e.target.value))
              }}
            >
              {LENGTH_OPTIONS.map((tier) => (
                <option key={tier.id} value={tier.id}>
                  {tier.label}
                </option>
              ))}
              <option value="custom">自定义字数…</option>
            </select>
          </label>
          {customMode && (
            <label className="field">
              <span>自定义总字数（≥3000）</span>
              <input
                data-testid="length-custom"
                type="number"
                min={3000}
                step={500}
                value={customLength}
                onChange={(e) => setCustomLength(e.target.value)}
              />
            </label>
          )}
          <button
            className="btn btn-primary btn-sm"
            data-testid="gen-outline"
            onClick={createOutline}
            disabled={busy || !selectedTopic || Boolean(outlineJob)}
          >
            {outlineJob ? '大纲生成中…' : '生成大纲并创建作品'}
          </button>
          <span className="studio-hint">
            {selectedTopic ? `已选中「${selectedTopic.title}」` : '先在②中选中一张选题卡'}
          </span>
        </div>
        <p className="studio-hint" data-testid="length-plan">
          预计 {plan.segments} 节 × 约 {plan.wordsPerSegment} 字，单节合规下限 {plan.minChapterWords} 字
          {plan.total < SHORT_STORY_MIN_WORDS
            ? `（番茄短篇口径为 ${SHORT_STORY_MIN_WORDS} 字以上，发布前请确认平台分类）`
            : '（符合番茄短篇口径）'}
        </p>
        <p className="studio-hint">
          大纲生成后进入作品工作台，逐节生成正文；中途失败只重跑那一节，关掉标签页后重开可续跑。
        </p>
      </section>
    </div>
  )
}
