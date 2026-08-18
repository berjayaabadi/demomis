import { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── SelectSearch ─────────────────────────────────────────────────────────────
// Searchable select with an in-panel filter box. Generalized from the Treatment
// picker in AddAppointmentModal. Props-based API (value / options / onChange).
// The panel is portaled to <body> at viewport-fixed coords so it never gets
// clipped by modal overflow/zoom/scale, and it renders at the trigger's measured
// font size so the list never looks bigger than the picked value.
//
// Each option may carry an optional `code` shown as a muted monospace prefix
// (e.g. a treatment code) and arbitrary `keywords` to widen the filter match.

const FONT_SIZE = 15

export interface SelectSearchOption {
  value: string
  label: string
  code?: string
  keywords?: string
  /** Optional secondary line shown under the label in the option panel (e.g. date, description). */
  sublabel?: string
}

export interface SelectSearchProps {
  value: string
  options: SelectSearchOption[]
  onChange: (value: string) => void
  disabled?: boolean
  error?: boolean | string
  placeholder?: string
  searchPlaceholder?: string
  className?: string
  /** Allow clearing back to empty via a leading "— placeholder —" row. Default true. */
  clearable?: boolean
  /** When provided, called with the current search query (debounced 300ms).
   *  The parent is responsible for updating `options` based on the query. */
  onSearch?: (query: string) => void
  /** Widen the dropdown panel beyond the trigger width (px). The panel stays
   *  aligned to the trigger's left edge but expands to `panelWidth` if larger. */
  panelWidth?: number
  /** Trigger label content: 'full' (default) shows "code - label"; 'code' shows
   *  just the code (falls back to label if the option has none) — for use when
   *  the name is displayed in its own separate column next to this trigger. */
  triggerLabel?: 'full' | 'code'
}

const triggerCls =
  'h-9 w-full rounded border border-gray-300 bg-white px-3 text-gray-800 outline-none ' +
  'transition-colors focus:border-brand-500 focus:ring-2 focus:ring-brand-100 ' +
  'flex items-center justify-between gap-2 text-left cursor-pointer ' +
  'disabled:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-500'

export function SelectSearch({
  value, options, onChange, disabled, error,
  placeholder = '— Pilih —', searchPlaceholder = 'Cari...',
  className, clearable = true, onSearch, panelWidth, triggerLabel = 'full',
}: SelectSearchProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const onSearchRef = useRef(onSearch)
  useEffect(() => { onSearchRef.current = onSearch }, [onSearch])

  // Debounce onSearch calls by 300ms so we don't fire on every keystroke.
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleQueryChange = useCallback((q: string) => {
    setQuery(q)
    if (!onSearchRef.current) return
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => onSearchRef.current!(q), 300)
  }, [])
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // Trigger's measured font size, applied to the portaled panel so the list font
  // matches the value font even when the trigger lives inside a `zoom` wrapper.
  const [fontPx, setFontPx] = useState(FONT_SIZE)
  const [rect, setRect] = useState<{ left: number; top: number; width: number; openUp: boolean; maxH: number } | null>(null)

  // When onSearch is provided the parent controls filtering via `options`,
  // so we skip client-side filtering to avoid double-filtering.
  const filtered = useMemo(() => {
    const seen = new Set<string>()
    const base = (() => {
      if (onSearch) return options
      const q = query.trim().toLowerCase()
      if (!q) return options
      return options.filter((o) =>
        o.label.toLowerCase().includes(q) ||
        o.code?.toLowerCase().includes(q) ||
        o.keywords?.toLowerCase().includes(q),
      )
    })()
    return base.filter((o) => {
      if (seen.has(o.value)) return false
      seen.add(o.value)
      return true
    })
  }, [options, query, onSearch])

  // Remember the resolved option so the trigger label survives async `options`
  // swaps (e.g. onSearch replacing/resetting the list after a pick) *and*
  // server-side searches that only return a page of results — an edited row's
  // saved value is often outside that page, which would otherwise render the
  // trigger as blank and read as "the value was not saved".
  const [sticky, setSticky] = useState<SelectSearchOption | null>(null)
  const inList = options.find((o) => o.value === value)
  const selected = inList ?? (sticky?.value === value ? sticky : undefined)

  // Latch whenever the current value resolves in `options`, so a later options
  // swap that drops it keeps the label instead of falling back to placeholder.
  useEffect(() => {
    if (inList && sticky?.value !== inList.value) setSticky(inList)
  }, [inList, sticky])
  const selectedLabel = selected
    ? triggerLabel === 'code'
      ? (selected.code || selected.label)
      : selected.code ? `${selected.code} - ${selected.label}` : selected.label
    : ''

  // Position panel + capture the trigger's rendered font size.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const r = triggerRef.current.getBoundingClientRect()
    // Mirror the trigger's *visual* font size onto the portaled panel. An
    // ancestor `zoom` scales rendering but not getComputedStyle().fontSize, so we
    // derive the zoom ratio from rect height vs layout height.
    const layoutH = triggerRef.current.offsetHeight || r.height
    const zoomRatio = layoutH ? r.height / layoutH : 1
    const fs = parseFloat(getComputedStyle(triggerRef.current).fontSize)
    if (fs) setFontPx(fs * zoomRatio)
    // Open whichever side has more room and clamp maxHeight to it, so the list
    // scrolls instead of overflowing the viewport/modal anywhere.
    const MARGIN = 8
    const PREFERRED = 280 * zoomRatio
    const spaceBelow = window.innerHeight - r.bottom - MARGIN
    const spaceAbove = r.top - MARGIN
    const openUp = spaceBelow < PREFERRED && spaceAbove > spaceBelow
    const room = openUp ? spaceAbove : spaceBelow
    const maxH = Math.max(140, Math.min(PREFERRED, room))
    // Widen the panel if requested, but keep it inside the viewport by shifting
    // its left edge back when it would overflow the right margin.
    const wantW = panelWidth && panelWidth > r.width ? panelWidth : r.width
    const w = Math.min(wantW, window.innerWidth - 2 * MARGIN)
    const left = Math.min(r.left, window.innerWidth - MARGIN - w)
    setRect({ left, top: openUp ? r.top : r.bottom, width: w, openUp, maxH })
  }, [open, panelWidth])

  // Reset search + focus input on open.
  useEffect(() => {
    if (open) {
      setQuery('')
      // Cancel any pending debounce so the reset doesn't trigger onSearch.
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
      setTimeout(() => inputRef.current?.focus(), 40)
    }
  }, [open])

  // Dismiss on outside click / scroll / resize.
  useEffect(() => {
    if (!open) return
    function onMouseDown(e: MouseEvent) {
      const t = e.target as Node
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return
      setOpen(false)
    }
    function onReflow(e: Event) {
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

  function pick(v: string) {
    // Snapshot the picked option so its label survives an async options reset.
    setSticky(v ? (options.find((o) => o.value === v) ?? null) : null)
    onChange(v)
    setOpen(false)
    // Restore full list so re-opening the dropdown shows all options.
    if (onSearchRef.current) {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
      onSearchRef.current('')
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={cn(
          triggerCls,
          error && 'border-red-400 bg-red-50/30 focus:border-red-500 focus:ring-red-100',
          className,
        )}
        style={{ fontSize: FONT_SIZE }}
      >
        <span className={cn('truncate min-w-0', value ? 'text-gray-800' : 'text-gray-400')}>
          {selectedLabel || placeholder}
        </span>
        <ChevronDown className={cn('w-4 h-4 flex-shrink-0 text-gray-400 transition-transform', open && 'rotate-180')} />
      </button>

      {open && rect && createPortal(
        <div
          ref={panelRef}
          className="fixed z-[100001] bg-white border border-gray-300 rounded-lg shadow-xl flex flex-col"
          style={{
            left: rect.left,
            width: rect.width,
            maxHeight: rect.maxH,
            fontSize: fontPx,
            ...(rect.openUp ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.top + 4 }),
          }}
        >
          <div className="p-2 border-b border-gray-100 flex-shrink-0">
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full h-8 px-2.5 rounded border border-gray-300 outline-none focus:border-brand-400"
              style={{ fontSize: Math.max(12, fontPx - 1) }}
            />
          </div>
          <div className="overflow-y-auto flex-1 scrollbar-thin">
            {clearable && (
              <button
                type="button"
                onMouseDown={() => pick('')}
                className="w-full text-left px-3 py-2 text-gray-400 hover:bg-gray-50 border-b border-gray-100"
              >
                {placeholder}
              </button>
            )}
            {filtered.map((o) => (
              <button
                key={o.value}
                type="button"
                onMouseDown={() => pick(o.value)}
                className={cn(
                  'w-full text-left px-3 py-2 transition-colors border-b border-gray-100 last:border-0',
                  value === o.value ? 'bg-brand-50 text-brand-700 font-medium' : 'text-gray-800 hover:bg-brand-50',
                )}
              >
                <span className="block truncate">
                  {o.code && <span className="font-mono text-gray-500 mr-2" style={{ fontSize: Math.max(11, fontPx - 3) }}>{o.code}</span>}
                  {o.label}
                </span>
                {o.sublabel && (
                  <span className="block truncate text-gray-400 mt-0.5" style={{ fontSize: Math.max(11, fontPx - 3) }}>
                    {o.sublabel}
                  </span>
                )}
              </button>
            ))}
            {filtered.length === 0 && (
              <p className="px-3 py-3 text-gray-400 text-center">Tidak ditemukan</p>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

export default SelectSearch
