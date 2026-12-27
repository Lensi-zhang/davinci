import { useEffect, useState } from 'react'
import type { Settings } from '../lib/types'
import { testConnection } from '../lib/ai'
import { getDataDir, isTauri, openTextFile, saveTextFile } from '../lib/platform'
import {
  backupCounts,
  backupFileName,
  buildBackup,
  describeBackup,
  importBackup,
  parseBackup,
  type ImportMode,
} from '../lib/backup'
import { Icon } from './Icons'
import Modal from './Modal'

type Props = {
  open: boolean
  settings: Settings
  onClose: () => void
  onSave: (settings: Settings) => void
  onToast: (message: string) => void
}

const PRESETS: Array<Pick<Settings, 'baseUrl' | 'model' | 'tokenParam'> & { name: string }> = [
  {
    name: 'MiMo 官方',
    baseUrl: 'https://api.xiaomimimo.com/v1',
    model: 'mimo-v2.5-pro',
    tokenParam: 'max_completion_tokens',
  },
  {
    name: 'MiMo TP·中国',
    baseUrl: 'https://token-plan-cn.xiaomimimo.com/v1',
    model: 'mimo-v2.6-pro',
    tokenParam: 'max_completion_tokens',
  },
  {
    name: 'MiMo TP·新加坡',
    baseUrl: 'https://token-plan-sgp.xiaomimimo.com/v1',
    model: 'mimo-v2.6-pro',
    tokenParam: 'max_completion_tokens',
  },
  {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    tokenParam: 'max_tokens',
  },
  {
    name: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    tokenParam: 'max_tokens',
  },
  {
    name: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'kimi-latest',
    tokenParam: 'max_tokens',
  },
  {
    name: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-plus',
    tokenParam: 'max_tokens',
  },
  {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    tokenParam: 'max_tokens',
  },
  {
    name: '本地 Ollama',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    tokenParam: 'max_tokens',
  },
]

type TestState = { status: 'idle' | 'testing' | 'ok' | 'fail'; message: string }

export default function SettingsDialog({
  open,
  settings,
  onClose,
  onSave,
  onToast,
}: Props) {
  const [draft, setDraft] = useState<Settings>(settings)
  const [showKey, setShowKey] = useState(false)
  const [test, setTest] = useState<TestState>({ status: 'idle', message: '' })
  const [restoreMode, setRestoreMode] = useState<ImportMode>('merge')
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null)
  const [dataDir, setDataDir] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setDraft(settings)
      setTest({ status: 'idle', message: '' })
      setShowKey(false)
      setBusy(null)
    }
  }, [open, settings])

  useEffect(() => {
    if (!open || !isTauri) return
    let alive = true
    getDataDir()
      .then((dir) => {
        if (alive) setDataDir(dir)
      })
      .catch(() => {
        if (alive) setDataDir(null)
      })
    return () => {
      alive = false
    }
  }, [open])

  const patch = (part: Partial<Settings>) => setDraft((prev) => ({ ...prev, ...part }))

  const runTest = async () => {
    setTest({ status: 'testing', message: '正在连接…' })
    try {
      const reply = await testConnection(draft)
      setTest({ status: 'ok', message: `连接成功：${reply.slice(0, 40)}` })
    } catch (err) {
      setTest({ status: 'fail', message: (err as Error).message })
    }
  }

  const runBackup = async () => {
    setBusy('backup')
    try {
      const file = await buildBackup(draft)
      const result = await saveTextFile({
        name: backupFileName(),
        text: JSON.stringify(file, null, 2),
        extensions: ['json'],
      })
      if (result.canceled) return
      onToast(`备份完成：${describeBackup(backupCounts(file))}（不含 API Key）`)
    } catch (err) {
      onToast(`备份失败：${(err as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  const runRestore = async () => {
    setBusy('restore')
    try {
      const picked = await openTextFile({ extensions: ['json'] })
      if (picked.canceled) return
      if (!picked.ok || !picked.text) {
        onToast('恢复失败：没有读到文件内容')
        return
      }
      const parsed = parseBackup(picked.text)
      if (!parsed.ok) {
        onToast(`恢复失败：${parsed.error}`)
        return
      }
      const label = restoreMode === 'replace' ? '覆盖' : '合并'
      const detail =
        restoreMode === 'replace'
          ? '会先清空当前的作品、章节、选题、榜单、报告与批次，无法撤销。'
          : '同一 id 保留较新的一份，其余追加，不删除现有数据。'
      const confirmed = window.confirm(
        `将按「${label}」导入 ${describeBackup(parsed.counts)}\n${detail}\n\n建议先停止正在运行的任务。继续吗？`,
      )
      if (!confirmed) return
      const result = await importBackup(parsed.backup, restoreMode)
      const next: Settings = { ...draft, ...result.settings, apiKey: draft.apiKey }
      setDraft(next)
      onSave(next)
      const keptTotal = Object.values(result.kept).reduce((sum, value) => sum + value, 0)
      onToast(
        `已恢复：写入 ${describeBackup(result.added)}${
          keptTotal ? `，保留现有 ${keptTotal} 条较新记录` : ''
        }`,
      )
    } catch (err) {
      onToast(`恢复失败：${(err as Error).message}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal
      open={open}
      title="设置"
      desc="模型与本地数据都在你自己的机器上"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-outline" onClick={onClose}>
            取消
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              onSave(draft)
              onToast('设置已保存')
              onClose()
            }}
          >
            保存设置
          </button>
        </>
      }
    >
      <div className="modal-body">
        <section className="setting-block">
          <div className="block-title">
            <Icon name="key" size={14} />
            模型服务
          </div>

          <div className="preset-row">
            {PRESETS.map((preset) => (
              <button
                key={preset.name}
                className={`preset-chip${
                  draft.baseUrl === preset.baseUrl ? ' is-on' : ''
                }`}
                onClick={() => patch({ baseUrl: preset.baseUrl, model: preset.model, tokenParam: preset.tokenParam })}
              >
                {preset.name}
              </button>
            ))}
          </div>

          <label className="field">
            <span>Base URL</span>
            <input
              value={draft.baseUrl}
              onChange={(e) => patch({ baseUrl: e.target.value })}
              placeholder="https://api.deepseek.com/v1"
              spellCheck={false}
            />
          </label>

          <label className="field">
            <span>API Key</span>
            <div className="key-input">
              <input
                type={showKey ? 'text' : 'password'}
                value={draft.apiKey}
                onChange={(e) => patch({ apiKey: e.target.value })}
                placeholder="sk-..."
                spellCheck={false}
                autoComplete="off"
              />
              <button className="key-eye" onClick={() => setShowKey((v) => !v)} title="显示 / 隐藏">
                <Icon name="eye" size={14} />
              </button>
            </div>
          </label>

          {isTauri && (
            <p className="backup-hint">
              桌面端的 API Key 只保存在本次运行的内存里，不写入磁盘、日志或备份文件；每次启动都需要重新输入（系统凭据记忆留到后续版本）。
            </p>
          )}

          <label className="field">
            <span>模型名称</span>
            <input
              value={draft.model}
              onChange={(e) => patch({ model: e.target.value })}
              placeholder="mimo-v2.5-pro"
              spellCheck={false}
            />
          </label>

          {draft.baseUrl.includes('token-plan') && (
            <p className="field-warn">
              Token Plan 套餐按平台条款仅限在编程工具中使用，用于写作工具可能被视为超出许可范围，存在被暂停服务的风险。正式使用建议切换到 MiMo 官方 API（按量计费）。
            </p>
          )}

          <div className="field-pair">
            <label className="field">
              <span>温度 · {draft.temperature}</span>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={draft.temperature}
                onChange={(e) => patch({ temperature: Number(e.target.value) })}
              />
            </label>
            <label className="field narrow">
              <span>单次上限</span>
              <input
                type="number"
                min={256}
                max={16000}
                step={256}
                value={draft.maxTokens}
                onChange={(e) => patch({ maxTokens: Number(e.target.value) })}
              />
            </label>
            <label className="field narrow">
              <span>上限字段</span>
              <select
                value={draft.tokenParam}
                onChange={(e) =>
                  patch({ tokenParam: e.target.value as Settings['tokenParam'] })
                }
              >
                <option value="max_completion_tokens">max_completion_tokens</option>
                <option value="max_tokens">max_tokens</option>
              </select>
            </label>
          </div>

          <label className="field">
            <span>系统提示词</span>
            <textarea
              rows={3}
              value={draft.systemPrompt}
              onChange={(e) => patch({ systemPrompt: e.target.value })}
            />
          </label>

          {!isTauri && (
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.useProxy}
                onChange={(e) => patch({ useProxy: e.target.checked })}
              />
              <span>
                通过本地服务转发请求
                <em>推荐开启，可避开浏览器跨域限制；关闭后浏览器直连模型服务。</em>
              </span>
            </label>
          )}

          <div className="test-row">
            <button className="btn btn-outline btn-sm" onClick={runTest} disabled={test.status === 'testing'}>
              {test.status === 'testing' ? '正在测试…' : '测试连接'}
            </button>
            {test.message && (
              <span className={`test-msg is-${test.status}`}>{test.message}</span>
            )}
          </div>
        </section>

        <section className="setting-block">
          <div className="block-title">
            <Icon name="sun" size={14} />
            外观
          </div>

          <label className="field">
            <span>界面主题</span>
            <select
              value={draft.theme}
              onChange={(e) => patch({ theme: e.target.value as Settings['theme'] })}
            >
              <option value="light">手稿白天</option>
              <option value="dark">墨夜</option>
            </select>
          </label>

          <div className="about-row">
            <span>达芬奇 · AI 写作工作室 v{__APP_VERSION__}</span>
            <span className="about-keys">Ctrl+, 设置</span>
          </div>
        </section>

        <section className="setting-block">
          <div className="block-title">
            <Icon name="download" size={14} />
            数据与备份
          </div>

          <p className="backup-hint">
            备份包含作品、章节、选题、榜单、合规报告、批次与偏好设置，永久剔除 API Key。恢复前请先停止正在运行的任务。
          </p>

          <div className="backup-actions">
            <button className="btn btn-outline btn-sm" onClick={runBackup} disabled={busy !== null}>
              {busy === 'backup' ? '正在备份…' : '备份为 JSON'}
            </button>

            <label className="backup-mode">
              恢复策略
              <select
                value={restoreMode}
                onChange={(e) => setRestoreMode(e.target.value as ImportMode)}
                disabled={busy !== null}
              >
                <option value="merge">合并（同 id 保留较新）</option>
                <option value="replace">覆盖（先清空现有数据）</option>
              </select>
            </label>

            <button className="btn btn-outline btn-sm" onClick={runRestore} disabled={busy !== null}>
              {busy === 'restore' ? '正在恢复…' : '从备份恢复'}
            </button>
          </div>

          {isTauri && dataDir && (
            <div className="data-dir">
              数据目录
              <code>{dataDir}</code>
            </div>
          )}

          {!isTauri && (
            <div className="data-dir">
              Web 模式数据保存在浏览器 IndexedDB，清理站点数据会一并删除，建议定期备份。
            </div>
          )}
        </section>
      </div>
    </Modal>
  )
}
