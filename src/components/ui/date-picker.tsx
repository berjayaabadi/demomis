import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, ChevronDown, Calendar as CalendarIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── Date pickers ─────────────────────────────────────────────────────────────
// DatePicker      — calendar popup, value/onChange as 'YYYY-MM-DD' strings.
// BirthDatePicker — same grid plus month + year dropdowns for fast navigation
//                   (handy for birth dates far in the past).
//
// Both share the calendar grid and the trigger style of the standard form inputs
// (h-9, rounded, border-gray-300, brand focus). The popup is portaled to <body>
// at viewport-fixed coords so it never gets clipped by modal overflow/zoom/scale.

const FONT_SIZE = 15
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const triggerCls =
  'h-9 w-full rounded border border-gray-300 bg-white px-3 text-gray-800 outline-none ' +
  'transition-colors focus:border-brand-500 focus:ring-2 focus:ring-brand-100 ' +
  'flex items-center justify-between gap-2 text-left ' +
  'disabled:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-500'

// ─── Pure date helpers (string-based, no Date.now in render) ───────────────────
function parseISO(s: string): { y: number; m: number; d: number } | null {
  if (!s) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  return { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) }
}

function toISO(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

// Today as an ISO string (used to mark "today" in the grid + the quick button).
function todayISO(): string {
  const d = new Date()
  return toISO(d.getFullYear(), d.getMonth(), d.getDate())
}

function daysInMonth(y: number, m: number): number {
  return new Date(y, m + 1, 0).getDate()
}

// First weekday (0=Sun) of the given month.
function firstWeekday(y: number, m: number): number {
  return new Date(y, m, 1).getDay()
}

// Display sesuai konvensi app: dd-mm-yyyy (lihat src/lib/date.ts).
function fmtDisplay(iso: string): string {
  const p = parseISO(iso)
  if (!p) return ''
  return `${String(p.d).padStart(2, '0')}-${String(p.m + 1).padStart(2, '0')}-${p.y}`
}

interface CalendarCell { day: number; month: number; year: number; current: boolean }

// Build a 6-row (42-cell) grid including trailing/leading days of adjacent months.
function buildGrid(viewY: number, viewM: number): CalendarCell[] {
  const cells: CalendarCell[] = []
  const lead = firstWeekday(viewY, viewM)
  const prevM = viewM === 0 ? 11 : viewM - 1
  const prevY = viewM === 0 ? viewY - 1 : viewY
  const prevCount = daysInMonth(prevY, prevM)
  for (let i = lead - 1; i >= 0; i--) {
    cells.push({ day: prevCount - i, month: prevM, year: prevY, current: false })
  }
  const count = daysInMonth(viewY, viewM)
  for (let d = 1; d <= count; d++) {
    cells.push({ day: d, month: viewM, year: viewY, current: true })
  }
  const nextM = viewM === 11 ? 0 : viewM + 1
  const nextY = viewM === 11 ? viewY + 1 : viewY
  let nd = 1
  while (cells.length < 42) {
    cells.push({ day: nd++, month: nextM, year: nextY, current: false })
  }
  return cells
}

// ─── Shared popup positioning (portal, escapes clipping) ───────────────────────
function usePopupRect(open: boolean, triggerRef: React.RefObject<HTMLElement | null>, estHeight: number) {
  const [rect, setRect] = useState<{ left: number; top: number; openUp: boolean } | null>(null)
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const r = triggerRef.current.getBoundingClientRect()
    const spaceBelow = window.innerHeight - r.bottom
    const openUp = spaceBelow < estHeight + 8 && r.top > spaceBelow
    setRect({ left: r.left, top: openUp ? r.top : r.bottom, openUp })
  }, [open, triggerRef, estHeight])
  return rect
}

function useDismiss(
  open: boolean,
  setOpen: (v: boolean) => void,
  triggerRef: React.RefObject<HTMLElement | null>,
  panelRef: React.RefObject<HTMLElement | null>,
) {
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
  }, [open, setOpen, triggerRef, panelRef])
}

// ─── Calendar grid (shared between both pickers) ───────────────────────────────
function CalendarGrid({
  viewY, viewM, value, onPick,
}: {
  viewY: number
  viewM: number
  value: string
  onPick: (iso: string) => void
}) {
  const grid = useMemo(() => buildGrid(viewY, viewM), [viewY, viewM])
  const sel = parseISO(value)
  const today = parseISO(todayISO())!
  return (
    <div className="grid grid-cols-7 gap-y-0.5 px-3 pb-3" style={{ fontSize: 13 }}>
      {WEEKDAYS.map((w, i) => (
        <div
          key={w}
          className={cn(
            'h-7 flex items-center justify-center text-[11px] font-semibold uppercase tracking-wide',
            i === 0 || i === 6 ? 'text-brand-400' : 'text-gray-400',
          )}
        >
          {w}
        </div>
      ))}
      {grid.map((c, i) => {
        const isSel = sel && sel.y === c.year && sel.m === c.month && sel.d === c.day
        const isToday = today.y === c.year && today.m === c.month && today.d === c.day
        const isWeekend = i % 7 === 0 || i % 7 === 6
        return (
          <button
            key={i}
            type="button"
            onClick={() => onPick(toISO(c.year, c.month, c.day))}
            className={cn(
              'h-8 w-8 mx-auto flex items-center justify-center rounded-lg text-[13px] transition-all duration-100',
              !c.current && 'text-gray-300',
              c.current && !isSel && (isWeekend ? 'text-brand-500/80' : 'text-gray-700'),
              isSel
                ? 'bg-gradient-to-br from-brand-500 to-brand-600 text-white font-bold shadow-md shadow-brand-500/30 scale-105'
                : 'hover:bg-brand-50 hover:text-brand-700 active:scale-95',
              !isSel && isToday && 'ring-1 ring-inset ring-brand-300 font-semibold text-brand-600',
            )}
          >
            {c.day}
          </button>
        )
      })}
    </div>
  )
}

// ─── DatePicker ────────────────────────────────────────────────────────────────
export interface DatePickerProps {
  value: string                 // 'YYYY-MM-DD'
  onChange: (value: string) => void
  disabled?: boolean
  error?: boolean | string
  placeholder?: string
  className?: string
  /** Year used to center the calendar when value is empty. Defaults to 2026. */
  fallbackYear?: number
  fallbackMonth?: number        // 0-11
  /**
   * Extra classes on the popup calendar panel — mainly for bumping z-index
   * above z-[100001] when this DatePicker sits inside a Modal opened with a
   * raised overlayClassName (nested modal), so the calendar stacks above the
   * parent Modal too instead of landing behind it.
   */
  panelClassName?: string
}

export function DatePicker({
  value, onChange, disabled, error, placeholder = 'Pilih tanggal',
  className, fallbackYear = 2026, fallbackMonth = 0, panelClassName,
}: DatePickerProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const parsed = parseISO(value)
  const [viewY, setViewY] = useState(parsed?.y ?? fallbackYear)
  const [viewM, setViewM] = useState(parsed?.m ?? fallbackMonth)

  // Re-center on the selected date each time the popup opens.
  useEffect(() => {
    if (!open) return
    const p = parseISO(value)
    if (p) { setViewY(p.y); setViewM(p.m) }
  }, [open, value])

  const rect = usePopupRect(open, triggerRef, 330)
  useDismiss(open, setOpen, triggerRef, panelRef)

  function shiftMonth(delta: number) {
    let m = viewM + delta
    let y = viewY
    if (m < 0) { m = 11; y-- }
    if (m > 11) { m = 0; y++ }
    setViewM(m); setViewY(y)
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
        <span className={cn('truncate', value ? 'text-gray-800' : 'text-gray-400')}>
          {value ? fmtDisplay(value) : placeholder}
        </span>
        <CalendarIcon className="w-4 h-4 flex-shrink-0 text-gray-400" />
      </button>

      {open && rect && createPortal(
        <div
          ref={panelRef}
          className={cn(
            'fixed z-[100001] w-[300px] bg-white border border-gray-100 rounded-2xl shadow-2xl shadow-gray-900/10 ring-1 ring-black/5 overflow-hidden animate-in fade-in zoom-in-95 duration-150',
            panelClassName,
          )}
          style={{
            left: rect.left,
            ...(rect.openUp ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.top + 6 }),
          }}
        >
          {/* Header bar */}
          <div className="flex items-center justify-between px-3 py-3 bg-gradient-to-r from-brand-50 to-brand-100/40 border-b border-brand-100/60">
            <button type="button" onClick={() => shiftMonth(-1)}
              className="h-8 w-8 flex items-center justify-center rounded-lg text-gray-500 hover:bg-white hover:text-brand-600 hover:shadow-sm transition-all">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-[14px] font-bold text-gray-800 tracking-tight">{MONTHS[viewM]} {viewY}</span>
            <button type="button" onClick={() => shiftMonth(1)}
              className="h-8 w-8 flex items-center justify-center rounded-lg text-gray-500 hover:bg-white hover:text-brand-600 hover:shadow-sm transition-all">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="pt-2">
            <CalendarGrid viewY={viewY} viewM={viewM} value={value}
              onPick={(iso) => { onChange(iso); setOpen(false) }} />
          </div>

          {/* Footer quick actions */}
          <div className="flex items-center justify-between px-3 py-2 border-t border-gray-100 bg-gray-50/60">
            <button type="button"
              onClick={() => { onChange(todayISO()); setOpen(false) }}
              className="text-[12px] font-semibold text-brand-600 hover:text-brand-700 hover:underline transition-colors">
              Hari Ini
            </button>
            {value && (
              <button type="button"
                onClick={() => { onChange(''); setOpen(false) }}
                className="text-[12px] font-medium text-gray-400 hover:text-red-500 transition-colors">
                Hapus
              </button>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

// ─── BirthDatePicker (month + year dropdowns) ─────────────────────────────────
export interface BirthDatePickerProps extends DatePickerProps {
  /** Earliest selectable year. Default current-ish 1920. */
  minYear?: number
  /** Latest selectable year. Default fallbackYear. */
  maxYear?: number
}

export function BirthDatePicker({
  value, onChange, disabled, error, placeholder = 'Pilih tgl lahir',
  className, fallbackYear = 2026, fallbackMonth = 0,
  minYear = 1920, maxYear,
}: BirthDatePickerProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const parsed = parseISO(value)
  const topYear = maxYear ?? fallbackYear
  const [viewY, setViewY] = useState(parsed?.y ?? topYear)
  const [viewM, setViewM] = useState(parsed?.m ?? fallbackMonth)

  useEffect(() => {
    if (!open) return
    const p = parseISO(value)
    if (p) { setViewY(p.y); setViewM(p.m) }
  }, [open, value])

  const rect = usePopupRect(open, triggerRef, 360)
  useDismiss(open, setOpen, triggerRef, panelRef)

  const years = useMemo(() => {
    const arr: number[] = []
    for (let y = topYear; y >= minYear; y--) arr.push(y)
    return arr
  }, [topYear, minYear])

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
        <span className={cn('truncate', value ? 'text-gray-800' : 'text-gray-400')}>
          {value ? fmtDisplay(value) : placeholder}
        </span>
        <CalendarIcon className="w-4 h-4 flex-shrink-0 text-gray-400" />
      </button>

      {open && rect && createPortal(
        <div
          ref={panelRef}
          className="fixed z-[100001] w-[300px] bg-white border border-gray-100 rounded-2xl shadow-2xl shadow-gray-900/10 ring-1 ring-black/5 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          style={{
            left: rect.left,
            ...(rect.openUp ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.top + 6 }),
          }}
        >
          {/* Month + Year selects for fast jumps */}
          <div className="flex items-center gap-2 px-3 py-3 bg-gradient-to-r from-brand-50 to-brand-100/40 border-b border-brand-100/60">
            <div className="relative flex-1">
              <select
                value={viewM}
                onChange={(e) => setViewM(Number(e.target.value))}
                className="w-full h-8 pl-2.5 pr-7 rounded-lg border border-brand-100 bg-white text-[13px] font-medium text-gray-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 appearance-none cursor-pointer shadow-sm transition-all"
              >
                {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-brand-400" />
            </div>
            <div className="relative w-[92px]">
              <select
                value={viewY}
                onChange={(e) => setViewY(Number(e.target.value))}
                className="w-full h-8 pl-2.5 pr-7 rounded-lg border border-brand-100 bg-white text-[13px] font-medium text-gray-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 appearance-none cursor-pointer shadow-sm transition-all"
              >
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-brand-400" />
            </div>
          </div>

          <div className="pt-2">
            <CalendarGrid viewY={viewY} viewM={viewM} value={value}
              onPick={(iso) => { onChange(iso); setOpen(false) }} />
          </div>

          {value && (
            <div className="flex items-center justify-end px-3 py-2 border-t border-gray-100 bg-gray-50/60">
              <button type="button"
                onClick={() => { onChange(''); setOpen(false) }}
                className="text-[12px] font-medium text-gray-400 hover:text-red-500 transition-colors">
                Hapus
              </button>
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  )
}

export default DatePicker
