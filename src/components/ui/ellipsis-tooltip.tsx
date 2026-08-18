import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'

/**
 * Single-line cell text: clipped with an ellipsis, and on hover shows a
 * floating balloon with the full value.
 *
 * Why a portal instead of an absolutely-positioned child: table cells clip
 * (`overflow-hidden` on the truncating span) and the scroll container clips
 * again, so an in-flow balloon would be cut off on the first/last rows and on
 * the rightmost columns. Rendering to `document.body` at fixed coordinates
 * escapes both.
 *
 * The balloon only appears when the text is actually overflowing, so short
 * values don't get a pointless tooltip.
 */
export default function EllipsisTooltip({
  children,
  text,
  className,
}: {
  /** Rendered cell content. Defaults to `text` when omitted. */
  children?: ReactNode
  /** Full value shown in the balloon (and used as the overflow probe). */
  text: string
  className?: string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number; above: boolean } | null>(null)

  function handleEnter() {
    const el = ref.current
    if (!el) return
    // +1 px slack: sub-pixel widths report a 1px "overflow" on non-clipped text.
    if (el.scrollWidth <= el.clientWidth + 1) return
    const r = el.getBoundingClientRect()
    const above = r.top > 60
    setPos({ x: r.left, y: above ? r.top - 6 : r.bottom + 6, above })
  }

  return (
    <>
      <span
        ref={ref}
        onMouseEnter={handleEnter}
        onMouseLeave={() => setPos(null)}
        className={cn('block truncate', className)}
      >
        {children ?? text}
      </span>
      {pos && createPortal(
        <div
          className="fixed z-[9999] pointer-events-none max-w-[420px] px-2 py-1 rounded-md bg-gray-900 text-white text-[12px] leading-snug shadow-lg break-words"
          style={{
            left: Math.min(pos.x, window.innerWidth - 430),
            top: pos.y,
            transform: pos.above ? 'translateY(-100%)' : undefined,
          }}
        >
          {text}
        </div>,
        document.body,
      )}
    </>
  )
}
