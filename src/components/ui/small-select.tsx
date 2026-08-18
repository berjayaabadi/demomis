import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Check } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── SmallSelect ──────────────────────────────────────────────────────────────
// Compact portal-based dropdown — trigger matches Input sizing (h-9, text-sm),
// option panel renders smaller (text-xs) and escapes modal overflow/clipping via
// createPortal + getBoundingClientRect (same escape-hatch pattern as Select).
// Use this instead of the full `Select` component when a field needs to sit at
// Input height inside a dense form (Select's trigger is taller, h-[42px]).

export interface SmallSelectOption {
  value: string
  label: string
  /** Optional secondary line shown under the label in the option panel only (trigger keeps showing just `label`). */
  sublabel?: string
}

export interface SmallSelectProps {
  value: string
  onChange: (value: string) => void
  options: SmallSelectOption[]
  placeholder?: string
  className?: string
  disabled?: boolean
  /**
   * Extra classes on the portaled option panel — mainly for bumping z-index
   * above the default 100002 when this SmallSelect sits inside a Modal opened
   * with a raised overlayClassName (nested modal), e.g. panelClassName="z-[100011]".
   * Without this the panel can render BEHIND the nested modal's own overlay,
   * making it look like the dropdown "doesn't open" even though it's mounted.
   */
  panelClassName?: string
}

export function SmallSelect({
  value, onChange, options, placeholder = '— Semua —', className, disabled = false, panelClassName,
}: SmallSelectProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [rect, setRect] = useState<{ left: number; top: number; width: number } | null>(null)

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return
    const r = btnRef.current.getBoundingClientRect()
    setRect({ left: r.left, top: r.bottom + 4, width: r.width })
  }, [open])

  useEffect(() => {
    if (!open) return
    function closeOnClick(e: MouseEvent) {
      const t = e.target as Node
      if (ref.current?.contains(t) || panelRef.current?.contains(t)) return
      setOpen(false)
    }
    function closeOnReflow(e: Event) {
      if (panelRef.current && e.target instanceof Node && panelRef.current.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', closeOnClick)
    window.addEventListener('scroll', closeOnReflow, true)
    window.addEventListener('resize', closeOnReflow)
    return () => {
      document.removeEventListener('mousedown', closeOnClick)
      window.removeEventListener('scroll', closeOnReflow, true)
      window.removeEventListener('resize', closeOnReflow)
    }
  }, [open])

  const label = options.find(o => o.value === value)?.label ?? (value || placeholder)

  return (
    <div ref={ref} className={cn('relative', className)}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen(v => !v)}
        className="h-9 w-full px-3 border border-gray-300 rounded text-sm text-left flex items-center justify-between bg-white hover:border-brand-400 transition-colors disabled:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-500 disabled:hover:border-gray-300"
      >
        <span className="truncate text-gray-700">{label}</span>
        <ChevronDown className={cn('w-3.5 h-3.5 text-gray-400 flex-shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {!disabled && open && rect && createPortal(
        <div
          ref={panelRef}
          style={{ position: 'fixed', top: rect.top, left: rect.left, width: Math.max(200, rect.width) }}
          className={cn('z-[100002] bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto', panelClassName)}
        >
          {options.map(o => (
            <button
              key={o.value}
              type="button"
              onMouseDown={() => { onChange(o.value); setOpen(false) }}
              className={cn(
                'w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-gray-50',
                value === o.value && 'text-brand-600',
              )}
            >
              <span className="flex-1 min-w-0">
                <span className={cn('block truncate text-xs', value === o.value && 'font-medium')}>{o.label}</span>
                {o.sublabel && (
                  <span className="block truncate text-[11px] text-gray-400">{o.sublabel}</span>
                )}
              </span>
              {value === o.value && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}

export default SmallSelect
