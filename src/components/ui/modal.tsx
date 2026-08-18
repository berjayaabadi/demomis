import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  width?: number | string
  children: React.ReactNode
  footer?: React.ReactNode
  /** Zoom factor (0.9 = 90% scale). Default 0.9 for tighter, info-dense modals. */
  zoom?: number
  /** Add default padding to body. Set false for tables that should sit flush. */
  bodyPadding?: boolean
  /** Center modal vertically instead of near the top. */
  centered?: boolean
  /** Override max-height. Default '110vh'. */
  maxHeight?: string
  /** Hide the title/close header entirely. */
  hideHeader?: boolean
  /** Extra icon buttons rendered just before the X close button. */
  headerActions?: React.ReactNode
  /**
   * Extra classes on the fixed overlay wrapper — mainly for bumping z-index
   * (e.g. 'z-[100010]') when this Modal is opened FROM WITHIN another Modal.
   * Both Modal instances portal to <body> at the same default z-[100000], so a
   * nested modal needs a higher explicit value to reliably stack above its
   * parent (and above the parent's own portaled popups like DatePicker/Select).
   */
  overlayClassName?: string
}

export default function Modal({ open, onClose, title, subtitle, width = 720, children, footer, zoom = 0.9, bodyPadding = false, centered = false, maxHeight = '110vh', hideHeader = false, headerActions, overlayClassName }: ModalProps) {
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (open) {
      setMounted(true)
      requestAnimationFrame(() => setVisible(true))
    } else {
      setVisible(false)
      const t = setTimeout(() => setMounted(false), 220)
      return () => clearTimeout(t)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    // lock body scroll while open
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  if (!mounted) return null

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-[100000] flex justify-center font-outfit',
        centered ? 'items-center' : 'items-start pt-[2vh]',
        'bg-gray-900/50',
        'transition-opacity duration-200 ease-out',
        visible ? 'opacity-100' : 'opacity-0',
        overlayClassName,
      )}
      style={{ paddingLeft: 24, paddingRight: 24 }}
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width,
          maxHeight,
          maxWidth: 'calc(100vw - 48px)',
          transform: centered
            ? `scale(${visible ? zoom : zoom * 0.95})`
            : `translateY(${visible ? '0' : '-4px'}) scale(${visible ? zoom : zoom * 0.98})`,
          transformOrigin: centered ? 'center center' : 'top center',
        }}
        className={cn(
          'bg-white rounded-2xl shadow-theme-xl overflow-hidden flex flex-col',
          'border border-gray-100',
          'transition-all duration-200 ease-out',
          visible ? 'opacity-100' : 'opacity-0'
        )}
      >
        {/* Header */}
        {!hideHeader && (
          <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-gray-100">
            <h3 className="text-theme-sm font-semibold text-gray-800 truncate min-w-0 flex-1">
              {title}
              {subtitle && (
                <span className="ml-1 font-normal text-gray-500"> - {subtitle}</span>
              )}
            </h3>
            {headerActions}
            <button
              onClick={onClose}
              className="h-7 w-7 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors flex-shrink-0"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className={cn('flex-1 overflow-y-auto scrollbar-thin bg-white', bodyPadding && 'px-6 py-5')}>{children}</div>

        {/* Footer */}
        {footer && (
          <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-gray-100 bg-gray-50/60" style={{zoom:"85%"}}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
