import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Check } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── Reusable Select ──────────────────────────────────────────────────────────
// Portal-based dropdown that escapes modal overflow/zoom/scale clipping by
// rendering the panel to <body> at viewport-fixed coordinates measured from the
// trigger. API is props-based (value / options / onChange), NOT native
// <select><option>. Originally extracted from AddCustomerModal's CustomSelect.

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  disabled?: boolean
  error?: boolean | string
  placeholder?: string
  className?: string
  /** Max visible rows before the panel scrolls. Default 8. */
  maxVisible?: number
  /** Minimum width of the dropdown panel in px. Useful when the trigger is narrow. */
  panelMinWidth?: number
}

// Shared trigger styling — matches the TailAdmin input tone used across the app.
const triggerBase =
  'h-[42px] w-full rounded-md border bg-transparent px-4 py-2.5 text-sm text-gray-800 outline-none transition-colors flex items-center justify-between gap-2 text-left'

export function Select({
  value,
  options,
  onChange,
  disabled,
  error,
  placeholder = '-- Pilih --',
  className,
  maxVisible = 8,
  panelMinWidth,
}: SelectProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // Viewport-fixed rect of the dropdown panel, recomputed whenever it opens.
  const [rect, setRect] = useState<{ left: number; top: number; width: number; openUp: boolean; maxH: number } | null>(null)
  // The trigger's *rendered* font size. Because the panel is portaled to <body>
  // it escapes any ancestor `zoom`, so without this the list would render larger
  // than the (zoomed-down) trigger value. We mirror the measured size onto the
  // panel so the list font always matches the picked value.
  const [fontPx, setFontPx] = useState(14)

  function toggle(e: React.MouseEvent) {
    if (disabled) return
    e.preventDefault()
    setOpen((o) => !o)
  }

  // Position the panel beneath (or above, if no room) the trigger using
  // viewport coordinates, so it never gets clipped by overflow/zoom/scale.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const r = triggerRef.current.getBoundingClientRect()
    // getComputedStyle returns the *unscaled* font size, but an ancestor `zoom`
    // scales actual rendering (and getBoundingClientRect). Derive the effective
    // zoom from rect height vs layout height, then scale the font to match what
    // the user actually sees on the trigger.
    const layoutH = triggerRef.current.offsetHeight || r.height
    const zoomRatio = layoutH ? r.height / layoutH : 1
    const fs = parseFloat(getComputedStyle(triggerRef.current).fontSize)
    if (fs) setFontPx(fs * zoomRatio)
    // Natural panel height (in visual px, since the portaled panel renders at the
    // trigger's zoom). Open whichever side has more room and clamp maxHeight to
    // it, so the list scrolls instead of overflowing the viewport/modal anywhere.
    const MARGIN = 8
    const preferred = (Math.min(options.length, maxVisible) * 36 + 8) * zoomRatio
    const spaceBelow = window.innerHeight - r.bottom - MARGIN
    const spaceAbove = r.top - MARGIN
    const openUp = spaceBelow < preferred && spaceAbove > spaceBelow
    const room = openUp ? spaceAbove : spaceBelow
    const maxH = Math.max(80, Math.min(preferred, room))
    setRect({
      left: r.left,
      top: openUp ? r.top : r.bottom,
      width: r.width,
      openUp,
      maxH,
    })
  }, [open, options.length, maxVisible])

  // Close on outside click, scroll, or resize. Scroll/resize close (rather than
  // reposition) because the trigger may live inside a scrolling modal body.
  useEffect(() => {
    if (!open) return
    function onMouseDown(e: MouseEvent) {
      const t = e.target as Node
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return
      setOpen(false)
    }
    function onReflow(e: Event) {
      // Ignore scroll inside the panel itself.
      if (panelRef.current && e.target instanceof Node && panelRef.current.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('scroll', onReflow, true)
    window.addEventListener('resize', onReflow)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('scroll', onReflow, true)
      window.removeEventListener('resize', onReflow)
    }
  }, [open])

  const selected = options.find((o) => o.value === value)
  const hasError = !!error

  const triggerCls = cn(
    triggerBase,
    disabled
      ? 'border-[#E2E8F0] bg-gray-50 text-gray-400 cursor-not-allowed'
      : hasError
        ? 'border-red-400 bg-red-50/30 focus:border-red-500'
        : 'border-[#E2E8F0] focus:border-brand-500',
    className,
  )

  return (
    <>
      <button ref={triggerRef} type="button" onMouseDown={toggle} disabled={disabled} className={triggerCls}>
        <span className={cn('truncate', selected ? 'text-gray-800' : 'text-gray-400')}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown
          className={cn('w-4 h-4 flex-shrink-0 text-gray-400 transition-transform', open && 'rotate-180')}
        />
      </button>

      {open && rect && createPortal(
        <div
          ref={panelRef}
          className="fixed z-[100001] bg-white border border-[#E2E8F0] rounded-md shadow-xl overflow-y-auto scrollbar-thin"
          style={{
            left: rect.left,
            width: panelMinWidth && panelMinWidth > rect.width ? panelMinWidth : rect.width,
            maxHeight: rect.maxH,
            fontSize: fontPx,
            ...(rect.openUp
              ? { bottom: window.innerHeight - rect.top + 4 }
              : { top: rect.top + 4 }),
          }}
        >
          {options.length === 0 ? (
            <p className="px-3 py-3 text-center text-gray-400">Tidak ada data</p>
          ) : (
            options.map((o) => (
              <button
                key={o.value || o.label}
                type="button"
                disabled={o.disabled}
                onClick={() => { onChange(o.value); setOpen(false) }}
                className={cn(
                  'w-full text-left px-3 py-2 flex items-center justify-between transition-colors',
                  o.disabled
                    ? 'text-gray-300 cursor-not-allowed'
                    : 'hover:bg-brand-50',
                  o.value === value ? 'bg-brand-50/60 text-brand-700 font-medium' : 'text-gray-700',
                )}
              >
                <span className="truncate">{o.label}</span>
                {o.value === value && <Check className="w-3.5 h-3.5 text-brand-600 flex-shrink-0" />}
              </button>
            ))
          )}
        </div>,
        document.body,
      )}
    </>
  )
}

export default Select
