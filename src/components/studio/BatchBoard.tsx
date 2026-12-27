import { useMemo, useState } from 'react'
import { CATEGORIES } from '../../lib/categories'
import type { Settings } from '../../lib/types'
import { navigate } from '../../lib/useHashRoute'
import { notifyStudioChange } from '../../lib/studio/bus'
import { BATCH_STATUS_LABEL, LENGTH_TIERS, planLength, type Batch } from '../../lib/studio/models'
import { formatCost, formatUsage } from '../../lib/studio/cost'
import { createBatch, cancelBatch, pauseBatch, resumeBatch } from '../../lib/studio/batch/orchestrator'
import { STYLE_PRESETS } from '../../lib/studio/styles'
import { errorMessage, useBatches, useHotSources, useTopics } from '../../lib/studio/store'
import { useToast } from '../ToastProvider'

type Props = {
  settings: Settings
  onOpenSettings: () => void
}

function defaultName(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `批量短篇-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
}

function batchWords(batch: Batch): number {
  return batch.items.reduce((sum, item) => sum + item.words, 0)
}

function batchProgress(batch: Batch): string {
  const done = batch.items.filter((item) => item.status === 'reviewing' || item.status === 'done')
  const failed = batch.items.filter((item) => item.status === 'failed')
  return `${done.length}/${batch.items.length} 篇完成${failed.length ? ` · ${failed.length} 篇失败` : ''}`
}

export default function BatchBoard({ settings, onOpenSettings }: Props) {
  const { showToast } = useToast()
  const batches = useBatches()
  const sources = useHotSources()
  const topics = useTopics()

  const [name, setName] = useState(defaultName)
  const [hotSourceId, setHotSourceId] = useState('')
  const [category, setCategory] = useState(CATEGORIES[0])
  const [lengthTarget, setLengthTarget] = useState<number>(3000)
  const [workCount, setWorkCount] = useState(3)
  const [styleId, setStyleId] = useState(STYLE_PRESETS[0].id)
  const [autoTopics, setAutoTopics] = useState(true)
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([])
  const [priceIn, setPriceIn] = useState('1')
  const [priceOut, setPriceOut] = useState('1')
  const [costLimit, setCostLimit] = useState('')
  const [busy, setBusy] = useState(false)

  const configured = Boolean(settings.apiKey.trim())
  const plan = planLength(lengthTarget)
  const usableTopics = useMemo(
    () => topics.data.filter((topic) => topic.status !== 'used'),
    [topics.data],
  )

  const toggleTopic = (id: string) => {
    setSelectedTopicIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const submit = async () => {
    if (!configured) {
      showToast('批量生产需要先配置模型')
      onOpenSettings()
      return
    }
    if (!autoTopics && selectedTopicIds.length === 0) {
      showToast('指定选题模式至少要选一个已有选题')
      return
    }
    const inPrice = Number(priceIn) || 0
    const outPrice = Number(priceOut) || 0
    const limit = Number(costLimit) || 0
    if (limit > 0 && (inPrice <= 0 || outPrice <= 0)) {
      showToast('要按成本自动暂停，请先填写输入/输出单价')
      return
    }
    setBusy(true)
    try {
      const batch = await createBatch({
        name: name.trim(),
        hotSourceId: hotSourceId || undefined,
        category,
        autoTopics,
        topicIds: autoTopics ? [] : selectedTopicIds,
        workCount,
        styleId,
        lengthTarget,
        price: inPrice > 0 && outPrice > 0 ? { inPerMillion: inPrice, outPerMillion: outPrice, currency: 'CNY' } : undefined,
        costLimitYuan: limit > 0 ? limit : undefined,
      })
      setName(defaultName())
      showToast(`批次已创建：${batch.workCount} 篇，并发 2 开始执行`)
      navigate(`/studio/batch/${batch.id}`)
    } catch (err) {
      showToast(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const toggleStatus = async (batch: Batch) => {
    try {
      if (batch.status === 'paused') {
        await resumeBatch(batch.id)
        showToast('批次已继续')
      } else if (batch.status === 'running') {
        await pauseBatch(batch.id)
        showToast('批次已暂停，未开始的任务不再执行')
      }
      notifyStudioChange()
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  return (
    <div className="studio-page">
      <div className="studio-page-head">
        <div>
          <h1>批量生产</h1>
          <p>
            一次排产多篇短篇：可选榜单自动生成选题与大纲，也可指定已有选题；并发 2，失败只重跑对应范围。
          </p>
        </div>
        <div className="studio-actions">
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/studio/topics')}>
            选题池
          </button>
        </div>
      </div>

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>① 新建批次</h2>
          <span className="card-note">
            {plan.segments} 节 × 约 {plan.wordsPerSegment} 字 · 并发 2
          </span>
        </div>
        <div className="studio-row">
          <label className="field">
            <span>批次名称</span>
            <input
              data-testid="batch-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              spellCheck={false}
            />
          </label>
          <label className="field">
            <span>热点来源（可选）</span>
            <select
              data-testid="batch-source"
              value={hotSourceId}
              onChange={(e) => setHotSourceId(e.target.value)}
            >
              <option value="">不使用榜单（直接生成）</option>
              {sources.data.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.name}（{source.entries.length} 条）
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="studio-row">
          <label className="field">
            <span>题材</span>
            <select
              data-testid="batch-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>篇幅档位</span>
            <select
              data-testid="batch-length"
              value={lengthTarget}
              onChange={(e) => setLengthTarget(Number(e.target.value))}
            >
              {LENGTH_TIERS.map((tier) => (
                <option key={tier.id} value={tier.id}>
                  {tier.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>篇数 N（1–10）</span>
            <input
              data-testid="batch-work-count"
              type="number"
              min={1}
              max={10}
              value={workCount}
              onChange={(e) => setWorkCount(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>风格</span>
            <select
              data-testid="batch-style"
              value={styleId}
              onChange={(e) => setStyleId(e.target.value)}
            >
              {STYLE_PRESETS.map((style) => (
                <option key={style.id} value={style.id}>
                  {style.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="studio-chips">
          <button
            className={`studio-chip${autoTopics ? ' is-on' : ''}`}
            data-testid="batch-mode-auto"
            onClick={() => setAutoTopics(true)}
          >
            自动生成选题与大纲
          </button>
          <button
            className={`studio-chip${!autoTopics ? ' is-on' : ''}`}
            data-testid="batch-mode-topics"
            onClick={() => setAutoTopics(false)}
          >
            指定已有选题
          </button>
        </div>

        {!autoTopics && (
          <>
            {usableTopics.length === 0 ? (
              <div className="studio-empty">还没有可用选题卡，先去选题池生成，或切回自动生成。</div>
            ) : (
              <div className="topic-grid">
                {usableTopics.map((topic, index) => (
                  <button
                    key={topic.id}
                    className={`topic-card${selectedTopicIds.includes(topic.id) ? ' is-on' : ''}`}
                    data-testid={`batch-topic-${index}`}
                    onClick={() => toggleTopic(topic.id)}
                  >
                    <h3>{topic.title}</h3>
                    <div className="topic-tags">
                      <span>{topic.category}</span>
                      {topic.tags.slice(0, 2).map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </div>
                    <div className="topic-foot">
                      <span>{selectedTopicIds.includes(topic.id) ? '已选中' : '点击选中'}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
            <p className="studio-hint">
              选定 {selectedTopicIds.length} 个选题；{workCount} 篇会按顺序循环使用这些选题，每篇独立建作品与大纲。
            </p>
          </>
        )}

        <div className="studio-row">
          <label className="field">
            <span>输入单价（元/百万 tokens）</span>
            <input
              data-testid="batch-price-in"
              type="number"
              min={0}
              step={0.1}
              value={priceIn}
              onChange={(e) => setPriceIn(e.target.value)}
            />
          </label>
          <label className="field">
            <span>输出单价（元/百万 tokens）</span>
            <input
              data-testid="batch-price-out"
              type="number"
              min={0}
              step={0.1}
              value={priceOut}
              onChange={(e) => setPriceOut(e.target.value)}
            />
          </label>
          <label className="field">
            <span>成本上限（元，留空不限制）</span>
            <input
              data-testid="batch-cost-limit"
              type="number"
              min={0}
              step={0.01}
              value={costLimit}
              onChange={(e) => setCostLimit(e.target.value)}
            />
          </label>
        </div>
        <p className="studio-hint">
          单价由你填写，工具不替你猜价格；达到成本上限会自动暂停并提示，恢复后本次不再自动暂停。未填单价时只统计 tokens。
        </p>

        <div className="studio-actions">
          <button
            className="btn btn-primary btn-sm"
            data-testid="batch-create"
            onClick={submit}
            disabled={busy || !configured}
          >
            {busy ? '创建中…' : `创建批次（${workCount} 篇）`}
          </button>
          {!configured && (
            <button className="btn btn-outline btn-sm" onClick={onOpenSettings}>
              先配置模型
            </button>
          )}
        </div>
      </section>

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>② 批次列表</h2>
          <span className="card-note">{batches.data.length} 个批次</span>
        </div>
        {batches.error && <div className="error-box">{batches.error}</div>}
        {batches.data.length === 0 ? (
          <div className="studio-empty">还没有批次。上面填好配置后创建第一个批次。</div>
        ) : (
          <table className="studio-table">
            <thead>
              <tr>
                <th>批次</th>
                <th>状态</th>
                <th>进度</th>
                <th>字数</th>
                <th>用量 / 成本</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {batches.data.map((batch, index) => (
                <tr key={batch.id} data-testid="batch-row" data-status={batch.status}>
                  <td>{batch.name}</td>
                  <td>
                    <span className={`batch-status is-${batch.status}`}>
                      {BATCH_STATUS_LABEL[batch.status]}
                      {batch.pausedReason === 'cost_limit' ? ' · 成本上限' : ''}
                    </span>
                  </td>
                  <td>{batchProgress(batch)}</td>
                  <td>{batchWords(batch).toLocaleString()}</td>
                  <td>
                    {formatUsage(batch.usage)} · {formatCost(batch.usage, batch.price)}
                  </td>
                  <td>
                    <div className="studio-actions">
                      <button
                        className="btn btn-outline btn-sm"
                        data-testid={`batch-detail-${index}`}
                        onClick={() => navigate(`/studio/batch/${batch.id}`)}
                      >
                        详情
                      </button>
                      {(batch.status === 'running' || batch.status === 'paused') && (
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => toggleStatus(batch)}
                        >
                          {batch.status === 'running' ? '暂停' : '继续'}
                        </button>
                      )}
                      {batch.status !== 'canceled' && batch.status !== 'done' && (
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => cancelBatch(batch.id).then(() => notifyStudioChange())}
                        >
                          取消
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
