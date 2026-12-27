import { useMemo } from 'react'
import type { Chapter, ComplianceReport, Work } from '../../lib/studio/models'
import { buildTomatoText, exportNeedsConfirm } from '../../lib/studio/format/tomato'
import { useToast } from '../ToastProvider'
import Modal from '../Modal'

type Props = {
  open: boolean
  work: Work
  chapters: Chapter[]
  report: ComplianceReport | null
  includeAiDisclosure: boolean
  onToggleDisclosure: (value: boolean) => void
  onClose: () => void
}

export default function ExportDialog({
  open,
  work,
  chapters,
  report,
  includeAiDisclosure,
  onToggleDisclosure,
  onClose,
}: Props) {
  const { showToast } = useToast()
  const { text, warnings } = useMemo(
    () => buildTomatoText(work, chapters, { includeAiDisclosure }),
    [work, chapters, includeAiDisclosure],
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

  const download = () => {
    if (!confirmExport()) return
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${(work.title || '未命名作品').replace(/[\\/:*?"<>|]/g, '_')}-番茄.txt`
    link.click()
    URL.revokeObjectURL(url)
    showToast('已下载 txt')
  }

  return (
    <Modal
      open={open}
      title="导出番茄格式"
      desc="标题、简介、标签、分节正文、字数与 AI 声明"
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
            checked={includeAiDisclosure}
            onChange={(e) => onToggleDisclosure(e.target.checked)}
          />
          <span>
            附带 AI 生成声明
            <em>关闭会去掉声明段，但导出前仍会提示「未声明」风险</em>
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
