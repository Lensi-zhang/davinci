import { useEffect, useRef, useState } from 'react'
import type { Settings } from '../lib/types'
import { testConnection } from '../lib/ai'
import { Icon } from './Icons'

type Props = {
  open: boolean
  settings: Settings
  docCount: number
  onClose: () => void
  onSave: (settings: Settings) => void
  onExport: () => void
  onImport: (text: string) => void
  onClearAll: () => void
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
  docCount,
  onClose,
  onSave,
  onExport,
  onImport,
  onClearAll,
  onToast,
}: Props) {
  const [draft, setDraft] = useState<Settings>(settings)
  const [showKey, setShowKey] = useState(false)
  const [test, setTest] = useState<TestState>({ status: 'idle', message: '' })
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setDraft(settings)
      setTest({ status: 'idle', message: '' })
      setShowKey(false)
    }
  }, [open, settings])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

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

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="设置">
        <header className="modal-head">
          <div>
            <h2>设置</h2>
            <p>模型与本地数据都在你自己的机器上</p>
          </div>
          <button className="icon-btn" onClick={onClose} title="关闭">
            <Icon name="close" size={16} />
          </button>
        </header>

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
              <Icon name="download" size={14} />
              外观与数据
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

            <div className="data-row">
              <span className="data-hint">当前 {docCount} 篇文档保存在本机浏览器中</span>
              <div className="data-btns">
                <button className="btn btn-outline btn-sm" onClick={onExport}>
                  <Icon name="download" size={13} />
                  导出备份
                </button>
                <button className="btn btn-outline btn-sm" onClick={() => fileRef.current?.click()}>
                  <Icon name="upload" size={13} />
                  导入备份
                </button>
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    if (confirm('确定清空所有本地文档与设置？此操作不可撤销。')) {
                      onClearAll()
                      onClose()
                    }
                  }}
                >
                  <Icon name="trash" size={13} />
                  清空数据
                </button>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  try {
                    onImport(await file.text())
                    onToast('备份已导入')
                  } catch (err) {
                    onToast(`导入失败：${(err as Error).message}`)
                  }
                  e.target.value = ''
                }}
              />
            </div>

            <div className="about-row">
              <span>达芬奇 · AI 写作工作室 v1.0.0</span>
              <span className="about-keys">Ctrl+S 保存 · Ctrl+, 设置 · Ctrl+B 加粗</span>
            </div>
          </section>
        </div>

        <footer className="modal-foot">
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
        </footer>
      </div>
    </div>
  )
}
