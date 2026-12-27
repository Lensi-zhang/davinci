import { TEMPLATES, type DocTemplate } from '../lib/templates'
import { Icon } from './Icons'
import Modal from './Modal'

type Props = {
  open: boolean
  onClose: () => void
  onPick: (template: DocTemplate) => void
}

export default function TemplatePicker({ open, onClose, onPick }: Props) {
  return (
    <Modal
      open={open}
      title="新建文档"
      desc="从一个结构开始，比从空白页开始容易得多"
      size="wide"
      onClose={onClose}
    >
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
    </Modal>
  )
}
