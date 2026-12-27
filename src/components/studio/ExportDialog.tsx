import { useMemo } from 'react'
import type { Chapter, ComplianceReport, Work } from '../../lib/studio/models'
import { buildTomatoText, exportNeedsConfirm } from '../../lib/studio/format/tomato'
import { isTauri, saveTextFile } from '../../lib/platform'
import { useToast } from '../ToastProvider'
import Modal from '../Modal'

type Props = {
  open: boolean
  work: Work
  chapters: Chapter[]
  report: ComplianceReport | null
  includeAiDisclosure: boolean
  includeAiMetadata: boolean
  oneSentencePerLine: boolean
  onToggleDisclosure: (value: boolean) => void
  onToggleMetadata: (value: boolean) => void
  onToggleOneSentence: (value: boolean) => void
  onClose: () => void
}

export default function ExportDialog({
  open,
  work,
  chapters,
  report,
  includeAiDisclosure,
  includeAiMetadata,
  oneSentencePerLine,
  onToggleDisclosure,
  onToggleMetadata,
  onToggleOneSentence,
  onClose,
}: Props) {
  const { showToast } = useToast()
  const { text, warnings } = useMemo(
    () =>
      buildTomatoText(work, chapters, {
        includeAiDisclosure,
        includeAiMetadata,
        oneSentencePerLine,
      }),
    [work, chapters, includeAiDisclosure, includeAiMetadata, oneSentencePerLine],
  )

  const confirmExport = (): boolean => {
    const reason = exportNeedsConfirm(report)
    if (!reason) return true
    return window.confirm(`${reason}。仍要导出吗？（建议先完成校对与终审）`)
  }

  const copy = async () => {
    if (!confirmExport()) return
    try {
      await navigator.clipboard.writeText(text)
      showToast('已复制到剪贴板，可直接粘贴到番茄后台')
    } catch {
      showToast('复制失败，请手动全选复制预览文本')
    }
  }

  const download = async () => {
    if (!confirmExport()) return
    const name = `${(work.title || '未命名作品').replace(/[\\/:*?"<>|]/g, '_')}-番茄.txt`
    try {
      const result = await saveTextFile({ name, text, extensions: ['txt'] })
      if (result.canceled) return
      showToast(isTauri && result.path ? `已保存到 ${result.path}` : '已下载 txt')
    } catch (err) {
      showToast(`保存失败：${(err as Error).message}`)
    }
  }

  return (
    <Modal
      open={open}
      title="导出番茄格式"
      desc="显式 AI 声明、标题、简介、分节正文、字数与隐式生成信息"
      size="wide"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-outline" onClick={onClose}>
            关闭
          </button>
          <button className="btn btn-outline" data-testid="export-copy" onClick={copy}>
            复制全文
          </button>
          <button className="btn btn-primary" data-testid="export-download" onClick={download}>
            下载 txt
          </button>
        </>
      }
    >
      <div className="modal-body">
        <label className="check-row">
          <input
            type="checkbox"
            data-testid="export-ai-disclosure"
            checked={includeAiDisclosure}
            onChange={(e) => onToggleDisclosure(e.target.checked)}
          />
          <span>
            显式 AI 标识
            <em>正文结尾保留「AI 生成声明」，关闭会去掉声明段但仍会提示风险</em>
          </span>
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            data-testid="export-ai-metadata"
            checked={includeAiMetadata}
            onChange={(e) => onToggleMetadata(e.target.checked)}
          />
          <span>
            隐式元数据
            <em>文件末尾内嵌生成工具、模型、提示词版本与内容摘要</em>
          </span>
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            data-testid="export-one-line"
            checked={oneSentencePerLine}
            onChange={(e) => onToggleOneSentence(e.target.checked)}
          />
          <span>
            一句一行排版
            <em>番茄短篇常见格式，按句末标点断行</em>
          </span>
        </label>

        {warnings.length > 0 && (
          <ul className="warn-list">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}

        <pre className="export-pre" data-testid="export-preview">
          {text}
        </pre>
      </div>
    </Modal>
  )
}
