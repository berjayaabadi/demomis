import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'

// ─── PatientSearch ────────────────────────────────────────────────────────────
// Paginated, search-on-Enter customer/patient picker. Extracted from
// AddAppointmentModal. UI-only: the caller supplies an async `search(query,
// start, limit)` that hits whatever endpoint it needs and returns { results,
// total }. The panel is portaled to <body> at viewport-fixed coords so it never
// gets clipped by modal overflow/zoom/scale.

export interface PatientRow {
  cust_no: string
  cust_nama: string
  cust_hp?: string
  cust_tgllahir?: string
  cust_alamat?: string
  bur_custaccount?: string
}

export interface PatientValue {
  cust_no: string
  cust_nama: string
  bur_custaccount?: string
}

export interface PatientSearchProps {
  value: PatientValue | null
  onChange: (v: PatientValue | null) => void
  /** Runs the actual lookup. start/limit are 0-based offset + page size. */
  search: (query: string, start: number, limit: number) => Promise<{ results: PatientRow[]; total: number }>
  disabled?: boolean
  error?: boolean | string
  placeholder?: string
  className?: string
  pageSize?: number
}

const triggerCls =
  'h-9 w-full rounded border border-gray-300 bg-white px-3 text-gray-800 outline-none ' +
  'transition-colors focus:border-brand-500 focus:ring-2 focus:ring-brand-100 ' +
  'flex items-center justify-between gap-2 text-left ' +
  'disabled:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-500'

export function PatientSearch({
  value, onChange, search,
  disabled, error, placeholder = 'Pilih atau cari pasien...',
  className, pageSize = 5,
}: PatientSearchProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PatientRow[]>([])
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [searched, setSearched] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // Mirror the trigger's *visual* font size onto the portaled panel (it escapes
  // any ancestor `zoom`). zoomRatio = rect height / layout height.
  const [fontPx, setFontPx] = useState(14)
  const [rect, setRect] = useState<{ left: number; top: number; width: number; openUp: boolean; maxH: number } | null>(null)

  // Position panel + capture effective font size on open.
  useEffect(() => {
    if (!open || !triggerRef.current) return
    const r = triggerRef.current.getBoundingClientRect()
    const layoutH = triggerRef.current.offsetHeight || r.height
    const zoomRatio = layoutH ? r.height / layoutH : 1
    const fs = parseFloat(getComputedStyle(triggerRef.current).fontSize)
    if (fs) setFontPx(fs * zoomRatio)
    // Available space on each side of the trigger, leaving an 8px viewport gap.
    const MARGIN = 8
    const spaceBelow = window.innerHeight - r.bottom - MARGIN
    const spaceAbove = r.top - MARGIN
    // The panel's natural height (in zoomed pixels). Open in whichever direction
    // has more room, and clamp maxHeight to that room so the list scrolls instead
    // of overflowing the viewport/modal — no matter where the trigger sits.
    const PREFERRED = 340 * zoomRatio
    const openUp = spaceBelow < PREFERRED && spaceAbove > spaceBelow
    const room = openUp ? spaceAbove : spaceBelow
    const maxH = Math.max(160, Math.min(PREFERRED, room))
    setRect({ left: r.left, top: openUp ? r.top : r.bottom, width: r.width, openUp, maxH })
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

  async function doSearch(q: string, pg: number) {
    if (!q.trim()) { setResults([]); setTotal(0); return }
    setSearched(true)
    setLoading(true)
    try {
      const start = (pg - 1) * pageSize
      const res = await search(q.trim(), start, pageSize)
      setResults(res.results ?? [])
      setTotal(res.total ?? 0)
    } catch {
      setResults([])
    } finally {
      setLoading(false)
    }
  }

  function toggle() {
    if (disabled) return
    if (open) { setOpen(false); return }
    setOpen(true)
    setQuery(''); setResults([]); setTotal(0); setPage(1); setSearched(false)
    setTimeout(() => inputRef.current?.focus(), 60)
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const displayLabel = value
    ? value.bur_custaccount
      ? `${value.bur_custaccount} - ${value.cust_nama}`
      : `${value.cust_no} - ${value.cust_nama}`
    : ''

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        disabled={disabled}
        className={cn(
          triggerCls,
          error && 'border-red-400 bg-red-50/30 focus:border-red-500 focus:ring-red-100',
          className,
        )}
        style={{ fontSize: 15 }}
      >
        <span className={cn('truncate', value ? 'text-gray-800' : 'text-gray-400')}>
          {displayLabel || placeholder}
        </span>
        <ChevronDown className={cn('w-4 h-4 text-gray-400 flex-shrink-0 transition-transform', open && 'rotate-180')} />
      </button>

      {open && rect && createPortal(
        <div
          ref={panelRef}
          className="fixed z-[100001] bg-white border border-gray-200 rounded-md shadow-xl flex flex-col overflow-hidden"
          style={{
            left: rect.left,
            width: rect.width,
            maxHeight: rect.maxH,
            fontSize: fontPx,
            ...(rect.openUp ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.top + 4 }),
          }}
        >
          {/* Search bar */}
          <div className="flex gap-1.5 p-2 border-b border-gray-100 flex-shrink-0">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setPage(1); doSearch(query, 1) } }}
                placeholder="Ketik nama / no pasien lalu Enter..."
                className="w-full h-8 pl-8 pr-2 border border-gray-200 rounded-md text-[13px] outline-none focus:border-brand-400"
              />
            </div>
            <button
              type="button"
              onClick={() => { setPage(1); doSearch(query, 1) }}
              className="h-8 px-3 bg-brand-600 hover:bg-brand-700 text-white text-[12px] font-medium rounded-md transition-colors"
            >
              Cari
            </button>
          </div>

          {/* Results */}
          <div className="flex-1 overflow-y-auto scrollbar-thin">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-[13px] text-gray-400">
                <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
                Mencari...
              </div>
            ) : results.length === 0 && searched ? (
              <p className="py-8 text-center text-[13px] text-gray-400">Tidak ada hasil untuk "{query}"</p>
            ) : results.length === 0 ? (
              <p className="py-8 text-center text-[13px] text-gray-400">Ketik kata kunci lalu tekan Enter</p>
            ) : results.map((r) => (
              <button
                key={r.cust_no}
                type="button"
                onClick={() => { onChange({ cust_no: r.cust_no, cust_nama: r.cust_nama, bur_custaccount: r.bur_custaccount }); setOpen(false) }}
                className="w-full text-left px-3 py-2.5 hover:bg-blue-50 border-b border-gray-50 last:border-b-0 transition-colors"
              >
                <p className="text-[13px] font-bold text-gray-800">{r.bur_custaccount || r.cust_no} : {r.cust_nama}</p>
                <p className="text-[12px] text-gray-500 mt-0.5">Tgl Lahir: {formatDate(r.cust_tgllahir)}</p>
                <p className="text-[12px] text-gray-500">Alamat: {r.cust_alamat || '-'}</p>
                <p className="text-[12px] text-gray-500">[Phone: {r.cust_hp || '-'}]</p>
              </button>
            ))}
          </div>

          {/* Pagination */}
          {total > pageSize && (
            <div className="flex items-center justify-between px-2.5 py-1.5 border-t border-gray-100 bg-gray-50 flex-shrink-0">
              <div className="flex items-center gap-0.5">
                {[
                  { lbl: '|◀', fn: () => { setPage(1); doSearch(query, 1) }, dis: page <= 1 },
                  { lbl: '◀',  fn: () => { const p = page - 1; setPage(p); doSearch(query, p) }, dis: page <= 1 },
                  { lbl: '▶',  fn: () => { const p = page + 1; setPage(p); doSearch(query, p) }, dis: page >= totalPages },
                  { lbl: '▶|', fn: () => { setPage(totalPages); doSearch(query, totalPages) }, dis: page >= totalPages },
                ].map((b) => (
                  <button key={b.lbl} type="button" onClick={b.fn} disabled={b.dis}
                    className="h-5 w-5 flex items-center justify-center text-[9px] border border-gray-300 bg-white rounded disabled:opacity-40 hover:bg-gray-100 transition-colors text-gray-600"
                  >{b.lbl}</button>
                ))}
                <span className="ml-1 text-[10px] text-gray-600">Hal {page}/{totalPages}</span>
              </div>
              <span className="text-[10px] text-gray-500">{total} hasil</span>
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  )
}

export default PatientSearch
