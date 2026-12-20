import { useEffect } from 'react'
import { TEMPLATES, type DocTemplate } from '../lib/templates'
import { Icon } from './Icons'

type Props = {
  open: boolean
  onClose: () => void
  onPick: (template: DocTemplate) => void
}

export default function TemplatePicker({ open, onClose, onPick }: Props) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-wide" role="dialog" aria-modal="true" aria-label="选择模板">
        <header className="modal-head">
          <div>
            <h2>新建文档</h2>
            <p>从一个结构开始，比从空白页开始容易得多</p>
          </div>
          <button className="icon-btn" onClick={onClose} title="关闭">
            <Icon name="close" size={16} />
          </button>
        </header>

        <div className="template-grid">
          {TEMPLATES.map((template) => (
            <button key={template.id} className="template-card" onClick={() => onPick(template)}>
              <div className="template-top">
                <span className="template-cat">{template.category}</span>
                <Icon name={template.id === 'blank' ? 'plus' : 'file'} size={14} />
              </div>
              <div className="template-name">{template.name}</div>
              <div className="template-desc">{template.desc}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
