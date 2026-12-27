import { useEffect, type ReactNode } from 'react'
import { Icon } from './Icons'

type Size = 'default' | 'wide' | 'library'

type Props = {
  open: boolean
  title: string
  desc?: string
  ariaLabel?: string
  size?: Size
  /** 标题栏右侧的额外操作，关闭按钮由 Modal 统一渲染 */
  headActions?: ReactNode
  footer?: ReactNode
  onClose: () => void
  children: ReactNode
}

const SIZE_CLASS: Record<Size, string> = {
  default: '',
  wide: ' modal-wide',
  library: ' modal-library',
}

/** 统一的弹窗外壳：遮罩、Esc 关闭、标题栏与关闭按钮 */
export default function Modal({
  open,
  title,
  desc,
  ariaLabel,
  size = 'default',
  headActions,
  footer,
  onClose,
  children,
}: Props) {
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
      <div
        className={`modal${SIZE_CLASS[size]}`}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || title}
      >
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {desc && <p>{desc}</p>}
          </div>
          <div className="modal-head-actions">
            {headActions}
            <button className="icon-btn" onClick={onClose} title="关闭">
              <Icon name="close" size={16} />
            </button>
          </div>
        </header>
        {children}
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  )
}
