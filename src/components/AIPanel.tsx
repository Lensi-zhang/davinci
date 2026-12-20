import { useEffect, useMemo, useRef, useState } from 'react'
import type { Doc, EditMode, Settings } from '../lib/types'
import { ACTIONS, TONES, buildMessages, type ActionKey } from '../lib/prompts'
import { clip, countChars, tail } from '../lib/text'
import { streamChat } from '../lib/ai'
import { Icon } from './Icons'

type Props = {
  settings: Settings
  doc: Doc | null
  selection: { start: number; end: number }
  seed: { id: number; text: string } | null
  onApply: (text: string, mode: EditMode) => void
  onOpenSettings: () => void
  onToast: (message: string) => void
}

export default function AIPanel({
  settings,
  doc,
  selection,
  seed,
  onApply,
  onOpenSettings,
  onToast,
}: Props) {
  const [tone, setTone] = useState(TONES[0])
  const [instruction, setInstruction] = useState('')
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [thinking, setThinking] = useState(false)
  const [runningKey, setRunningKey] = useState<ActionKey | null>(null)
  const [lastAction, setLastAction] = useState<ActionKey>('polish')
  const controllerRef = useRef<AbortController | null>(null)

  const hasSelection = selection.end > selection.start
  const hasKey = Boolean(settings.apiKey.trim())

  useEffect(() => {
    if (seed) setInstruction(seed.text)
  }, [seed])

  const scopeLabel = useMemo(() => {
    if (!doc) return '没有打开的文档'
    if (hasSelection) return `选中 ${countChars(doc.content.slice(selection.start, selection.end))} 字`
    return `全文 ${countChars(doc.content).toLocaleString()} 字`
  }, [doc, hasSelection, selection])

  const stop = () => {
    controllerRef.current?.abort()
    controllerRef.current = null
    setLoading(false)
    setRunningKey(null)
  }

  const run = async (action: ActionKey) => {
    if (!doc) {
      onToast('先新建一篇文档，再让 AI 出手')
      return
    }
    if (!hasKey) {
      onToast('还没有配置模型，先去设置里填 API Key')
      onOpenSettings()
      return
    }

    const full = doc.content
    let scoped = hasSelection
    let source = hasSelection ? full.slice(selection.start, selection.end) : full

    if (action === 'continue') {
      source = tail(source, 4000)
    } else {
      source = clip(source, 8000)
    }
    if (!source.trim() && action !== 'outline' && action !== 'custom') {
      onToast('这段还没有内容，先写几句，或者用「大纲」起个头')
      return
    }

    setError('')
    setResult('')
    setLoading(true)
    setRunningKey(action)
    setLastAction(action)

    const controller = new AbortController()
    controllerRef.current = controller

    try {
      const messages = buildMessages(action, {
        title: doc.title,
        text: source,
        hasSelection: scoped,
        tone,
        instruction: instruction.trim(),
        systemPrompt: settings.systemPrompt,
      })
      const output = await streamChat({
        settings,
        messages,
        signal: controller.signal,
        onReasoning: () => setThinking(true),
        onDelta: (chunk) => {
          setThinking(false)
          setResult((prev) => prev + chunk)
        },
      })
      setResult(output.trim())
    } catch (err) {
      const raw = err as Error
      if (raw.name === 'AbortError') {
        setResult((prev) => (prev ? `${prev}\n\n（已停止）` : prev))
      } else {
        setError(raw.message || '生成失败，请稍后再试')
      }
    } finally {
      setLoading(false)
      setThinking(false)
      setRunningKey(null)
      controllerRef.current = null
    }
  }

  const copyResult = async () => {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result)
      onToast('已复制到剪贴板')
    } catch {
      onToast('复制失败，请手动选中文本')
    }
  }

  return (
    <aside className="ai-panel">
      <div className="ai-head">
        <div className="ai-title">
          <Icon name="wand" size={15} />
          <span>AI 助手</span>
        </div>
        <button className="model-chip" onClick={onOpenSettings} title="模型设置">
          <span className={`dot-status${hasKey ? ' is-ok' : ''}`} />
          {settings.model || '未配置模型'}
        </button>
      </div>

      <div className="ai-body">
        {!hasKey && (
          <div className="key-banner">
            <div>
              <strong>还没有连接模型</strong>
              <p>填入 OpenAI 兼容服务的地址与 Key，即可开始写作。数据不会离开本机。</p>
            </div>
            <button className="btn btn-primary btn-sm" onClick={onOpenSettings}>
              去设置
            </button>
          </div>
        )}

        <div className="scope-line">
          <span className="scope-pill">
            <Icon name={hasSelection ? 'list' : 'file'} size={12} />
            {scopeLabel}
          </span>
          <span className="scope-tip">
            {hasSelection ? '只处理选中片段' : '直接点动作＝处理全文'}
          </span>
        </div>

        <div className="action-grid">
          {ACTIONS.map((action) => (
            <button
              key={action.key}
              className={`action-btn${runningKey === action.key ? ' is-running' : ''}`}
              onClick={() => run(action.key)}
              disabled={loading}
              title={action.desc}
            >
              <Icon name={action.icon} size={15} />
              <span>{action.label}</span>
            </button>
          ))}
        </div>

        <div className="ai-divider">
          <span>语气与自由度</span>
        </div>

        <div className="ai-controls">
          <label className="field-row">
            <span>改写语气</span>
            <select value={tone} onChange={(e) => setTone(e.target.value)}>
              {TONES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <div className="custom-box">
            <textarea
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="也可以直接下指令，例如：把这段改成给客户看的产品说明；或者：为「时间管理」写一篇 800 字文章。"
              rows={3}
            />
            <button
              className="btn btn-outline btn-sm"
              onClick={() => run('custom')}
              disabled={loading}
            >
              <Icon name="sparkle" size={14} />
              按指令写
            </button>
          </div>
        </div>

        <div className={`result-card${result || error || loading ? ' has-content' : ''}`}>
          <div className="result-head">
            <span>生成结果</span>
            <div className="result-head-right">
              {result && <span className="result-count">{countChars(result)} 字</span>}
              {loading && (
                <button className="icon-btn" onClick={stop} title="停止生成">
                  <Icon name="stop" size={13} />
                </button>
              )}
              {result && !loading && (
                <button className="icon-btn" onClick={copyResult} title="复制">
                  <Icon name="copy" size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="result-body">
            {error ? (
              <div className="result-error">
                <Icon name="close" size={14} />
                <span>{error}</span>
              </div>
            ) : result ? (
              <div className="result-text">
                {result}
                {loading && <span className="caret" />}
              </div>
            ) : loading ? (
              <div className="result-loading">
                <span className="pulse" />
                {thinking ? '模型正在深度思考…' : runningKey ? '正在写作…' : '处理中…'}
              </div>
            ) : (
              <div className="result-placeholder">
                选一个动作，或者写下你的指令。结果会显示在这里，确认后才写入正文。
              </div>
            )}
          </div>

          {result && !loading && !error && (
            <div className="result-actions">
              {hasSelection && (
                <button className="btn btn-primary btn-sm" onClick={() => onApply(result, 'replace')}>
                  替换选中
                </button>
              )}
              <button
                className={hasSelection ? 'btn btn-outline btn-sm' : 'btn btn-primary btn-sm'}
                onClick={() => onApply(result, 'insert')}
              >
                插入光标
              </button>
              <button className="btn btn-outline btn-sm" onClick={() => onApply(result, 'append')}>
                追加末尾
              </button>
              <button className="icon-btn" onClick={() => run(lastAction)} title="重新生成">
                <Icon name="refresh" size={14} />
              </button>
            </div>
          )}
        </div>

        <div className="ai-foot-note">
          模型：{settings.model || '未设置'} · 温度 {settings.temperature} · 单次 {settings.maxTokens} tokens
        </div>
      </div>
    </aside>
  )
}
