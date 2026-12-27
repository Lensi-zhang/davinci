import { useState } from 'react'
import { navigate } from '../../lib/useHashRoute'
import {
  BATCH_ITEM_STATUS_LABEL,
  BATCH_STATUS_LABEL,
  planLength,
} from '../../lib/studio/models'
import { formatCost, formatUsage } from '../../lib/studio/cost'
import {
  cancelBatch,
  pauseBatch,
  resumeBatch,
  retryBatchItem,
} from '../../lib/studio/batch/orchestrator'
import { errorMessage, useBatch, useBatchReports } from '../../lib/studio/store'
import { useToast } from '../ToastProvider'

type Props = {
  batchId: string
}

const PAUSED_REASON_LABEL = {
  manual: '手动暂停',
  cost_limit: '达到成本上限自动暂停',
}

export default function BatchDetail({ batchId }: Props) {
  const { showToast } = useToast()
  const batchState = useBatch(batchId)
  const archiveState = useBatchReports(batchId)
  const [busyId, setBusyId] = useState('')

  const batch = batchState.data
  const archive = archiveState.data[0] ?? null

  if (batchState.error) {
    return (
      <div className="studio-page">
        <div className="error-box">{batchState.error}</div>
        <div className="studio-actions">
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/studio/batches')}>
            返回批量列表
          </button>
        </div>
      </div>
    )
  }

  if (!batch) {
    return (
      <div className="studio-empty">
        {batchState.loading ? '正在读取批次…' : '批次不存在'}
      </div>
    )
  }

  const plan = planLength(batch.lengthTarget)
  const totalWords = batch.items.reduce((sum, item) => sum + item.words, 0)
  const finishedCount = batch.items.filter(
    (item) => item.status === 'reviewing' || item.status === 'done',
  ).length
  const failedCount = batch.items.filter((item) => item.status === 'failed').length

  const run = async (label: string, action: () => Promise<void>) => {
    setBusyId(label)
    try {
      await action()
      showToast(label)
    } catch (err) {
      showToast(errorMessage(err))
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="studio-page">
      <div className="studio-page-head">
        <div>
          <h1>{batch.name}</h1>
          <p>
            {BATCH_STATUS_LABEL[batch.status]}
            {batch.pausedReason ? ` · ${PAUSED_REASON_LABEL[batch.pausedReason]}` : ''} ·{' '}
            {batch.autoTopics ? '自动生成选题' : '指定已有选题'} · {plan.total} 字档 · 并发{' '}
            {batch.concurrency}
          </p>
        </div>
        <div className="studio-actions">
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/studio/batches')}>
            返回批量列表
          </button>
          {batch.status === 'running' && (
            <button
              className="btn btn-outline btn-sm"
              data-testid="batch-pause"
              disabled={Boolean(busyId)}
              onClick={() => run('批次已暂停', () => pauseBatch(batch.id))}
            >
              暂停
            </button>
          )}
          {(batch.status === 'paused') && (
            <button
              className="btn btn-primary btn-sm"
              data-testid="batch-resume"
              disabled={Boolean(busyId)}
              onClick={() => run('批次已继续', () => resumeBatch(batch.id))}
            >
              继续
            </button>
          )}
          {batch.status !== 'canceled' && batch.status !== 'done' && (
            <button
              className="btn btn-danger btn-sm"
              data-testid="batch-cancel"
              disabled={Boolean(busyId)}
              onClick={() => run('批次已取消', () => cancelBatch(batch.id))}
            >
              取消
            </button>
          )}
        </div>
      </div>

      {batch.status === 'paused' && batch.pausedReason === 'cost_limit' && (
        <div className="batch-banner" data-testid="batch-cost-alert">
          <strong>已达到成本上限 {formatCost(batch.usage, batch.price)}，批次自动暂停。</strong>
          <span>
            上限 ¥{(batch.costLimitYuan ?? 0).toFixed(4)} · 已用 {formatUsage(batch.usage)}。
            点「继续」会接着跑，本次不再自动暂停；若要重新限制，请新建批次或调低上限。
          </span>
        </div>
      )}

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>批次概览</h2>
          <span className="card-note" data-testid="batch-status">
            {BATCH_STATUS_LABEL[batch.status]}
            {batch.pausedReason === 'cost_limit' ? '（成本上限）' : ''}
          </span>
        </div>
        <div className="report-grid">
          <div className="report-metric">
            <b data-testid="batch-progress">
              {finishedCount}/{batch.items.length}
            </b>
            <span>完成篇数{failedCount ? ` · 失败 ${failedCount}` : ''}</span>
          </div>
          <div className="report-metric">
            <b>{totalWords.toLocaleString()}</b>
            <span>总字数</span>
          </div>
          <div className="report-metric">
            <b data-testid="batch-tokens">{formatUsage(batch.usage)}</b>
            <span>tokens 用量</span>
          </div>
          <div className="report-metric">
            <b data-testid="batch-cost">{formatCost(batch.usage, batch.price)}</b>
            <span>
              批次成本{batch.costLimitYuan ? ` · 上限 ¥${batch.costLimitYuan.toFixed(4)}` : ''}
            </span>
          </div>
        </div>
        {batch.costLimitBypassed && (
          <p className="studio-hint">
            成本上限已被手动越过：当前 {formatCost(batch.usage, batch.price)}，后续任务不会再自动暂停。
          </p>
        )}
        <p className="studio-hint">
          单价 ¥{batch.price?.inPerMillion ?? 0}/百万输入 · ¥{batch.price?.outPerMillion ?? 0}
          /百万输出（由创建批次时填写）· 每篇按 大纲 → 逐节正文 → 合规校对 流水推进；失败只重跑该篇缺失范围。
        </p>
      </section>

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>逐篇状态</h2>
          <span className="card-note">排队 / 生成中 / 待校对 / 已完成 / 失败</span>
        </div>
        <table className="studio-table">
          <thead>
            <tr>
              <th>#</th>
              <th>作品</th>
              <th>状态</th>
              <th>当前阶段</th>
              <th>正文</th>
              <th>用量</th>
              <th>报告</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {batch.items.map((item, index) => (
              <tr key={item.id} data-testid="batch-item" data-status={item.status}>
                <td>{index + 1}</td>
                <td>
                  {item.workId ? (
                    <button
                      className="link-btn"
                      data-testid={`batch-work-${index}`}
                      onClick={() => navigate(`/studio/work/${item.workId}`)}
                    >
                      {item.title}
                    </button>
                  ) : (
                    item.title
                  )}
                </td>
                <td>
                  <span className={`batch-status is-${item.status}`}>
                    {BATCH_ITEM_STATUS_LABEL[item.status]}
                  </span>
                </td>
                <td>{item.error ? <span className="studio-warn">{item.error}</span> : item.stage}</td>
                <td>
                  {item.chaptersDone}/{item.chaptersTotal} 节 · {item.words} 字
                </td>
                <td>{formatUsage(item.usage)}</td>
                <td>
                  {item.reportId ? (
                    <button
                      className="link-btn"
                      data-testid={`batch-report-${index}`}
                      onClick={() => navigate(`/studio/report/${item.reportId}`)}
                    >
                      查看
                    </button>
                  ) : (
                    '—'
                  )}
                </td>
                <td>
                  {item.status === 'failed' ? (
                    <button
                      className="btn btn-outline btn-sm"
                      data-testid={`batch-item-retry-${index}`}
                      disabled={Boolean(busyId)}
                      onClick={() =>
                        run(`已重新排队第 ${index + 1} 篇`, () => retryBatchItem(batch.id, item.id))
                      }
                    >
                      重跑该篇
                    </button>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="studio-card" data-testid="batch-archive">
        <div className="studio-card-head">
          <h2>批次报告留档</h2>
          <span className="card-note">
            {archive
              ? `规则包 ${archive.rulepackVersion} · ${new Date(archive.createdAt).toLocaleString()}`
              : '批次完成后自动存档'}
          </span>
        </div>
        {archive ? (
          <>
            <p className="studio-hint">
              生成参数：{archive.params.lengthTarget} 字 / {archive.params.workCount} 篇 · 风格{' '}
              {archive.params.styleId} · 模型 {archive.params.model || '未记录'} · 并发{' '}
              {archive.params.concurrency} · 成本 {formatCost(archive.usage, archive.params.price)}
            </p>
            <table className="studio-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>作品</th>
                  <th>字数</th>
                  <th>结论</th>
                  <th>安全分（相似/敏感/AI）</th>
                  <th>人工终审</th>
                </tr>
              </thead>
              <tbody>
                {archive.items.map((item, index) => (
                  <tr key={item.itemId}>
                    <td>{index + 1}</td>
                    <td>{item.title}</td>
                    <td>{item.words.toLocaleString()}</td>
                    <td>{item.overall ?? '—'}</td>
                    <td>
                      {item.scores
                        ? `${item.scores.plagiarism}/${item.scores.sensitive}/${item.scores.aiPolicy}`
                        : '—'}
                    </td>
                    <td>{item.reviewer?.decision ?? '待终审'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="studio-hint">
            批次跑完（每篇进入待校对或已完成）后，这里会固化规则包版本、生成参数与逐篇结论。
          </p>
        )}
      </section>
    </div>
  )
}
