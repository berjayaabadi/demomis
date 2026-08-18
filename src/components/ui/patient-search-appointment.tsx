import { useState, useEffect, useRef } from 'react'
import { Search, ChevronDown } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'

interface CboCustomer {
  cust_no: string; cust_nama: string; cust_hp: string
  cust_tgllahir: string; cust_alamat: string; bur_custaccount: string
}

export interface PatientAppValue {
  cust_no: string
  cust_nama: string
  bur_custaccount?: string
}

const inputCls =
  'h-9 w-full rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none ' +
  'focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors ' +
  'disabled:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-500'

const PAGE_SIZE = 5

export function PatientSearchAppointment({
  value, onChange, disabled, cabangkode,
}: {
  value: PatientAppValue | null
  onChange: (v: PatientAppValue | null) => void
  disabled?: boolean
  cabangkode?: string
}) {
  const [open,     setOpen]     = useState(false)
  const [query,    setQuery]    = useState('')
  const [results,  setResults]  = useState<CboCustomer[]>([])
  const [loading,  setLoading]  = useState(false)
  const [page,     setPage]     = useState(1)
  const [total,    setTotal]    = useState(0)
  const [searched, setSearched] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const wrapRef  = useRef<HTMLDivElement>(null)

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  useEffect(() => {
    if (!open) return
    function onMd(e: MouseEvent) {
      if (wrapRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [open])

  async function doSearch(q: string, pg: number) {
    if (!q.trim()) { setResults([]); setTotal(0); return }
    setSearched(true); setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; total: number; results: CboCustomer[] }>(
        API.cboCustomerNoLead, {
          method: 'POST',
          body: toFormBody({ query: q.trim(), start: String((pg - 1) * PAGE_SIZE), limit: String(PAGE_SIZE), resource_cabang: cabangkode || '' }),
        }
      )
      setResults(res.results ?? []); setTotal(res.total ?? 0)
    } catch { setResults([]) } finally { setLoading(false) }
  }

  function toggle() {
    if (open) { setOpen(false); return }
    setOpen(true)
    setQuery(''); setResults([]); setTotal(0); setPage(1); setSearched(false)
    setTimeout(() => inputRef.current?.focus(), 60)
  }

  const displayLabel = value
    ? value.bur_custaccount
      ? `${value.bur_custaccount} - ${value.cust_nama}`
      : `${value.cust_no} - ${value.cust_nama}`
    : ''

  return (
    <div ref={wrapRef} className="relative">
      <button type="button" onClick={toggle} disabled={disabled}
        className={`${inputCls} flex items-center justify-between gap-2 text-left`}>
        <span className={`truncate text-sm ${value ? 'text-gray-800' : 'text-gray-400'}`}>
          {displayLabel || 'Pilih atau cari pasien...'}
        </span>
        <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-[9999] bg-white border border-gray-200 rounded-md shadow-xl flex flex-col overflow-hidden"
          style={{ maxHeight: 340, zoom: '105%' }}>
          <div className="flex gap-1.5 p-2 border-b border-gray-100 flex-shrink-0">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
              <input ref={inputRef} type="text" value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setPage(1); doSearch(query, 1) } }}
                placeholder="Ketik nama / no pasien lalu Enter..."
                className="w-full h-8 pl-8 pr-2 border border-gray-200 rounded-md text-[12px] outline-none focus:border-brand-400" />
            </div>
            <button type="button" onClick={() => { setPage(1); doSearch(query, 1) }}
              className="h-8 px-3 bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-medium rounded-md transition-colors">
              Cari
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-[12px] text-gray-400">
                <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
                Mencari...
              </div>
            ) : results.length === 0 && searched ? (
              <p className="py-8 text-center text-[12px] text-gray-400">Tidak ada hasil untuk "{query}"</p>
            ) : results.length === 0 ? (
              <p className="py-8 text-center text-[12px] text-gray-400">Ketik kata kunci lalu tekan Enter</p>
            ) : results.map((r) => (
              <button key={r.cust_no} type="button"
                onClick={() => { onChange({ cust_no: r.cust_no, cust_nama: r.cust_nama, bur_custaccount: r.bur_custaccount }); setOpen(false) }}
                className="w-full text-left px-3 py-2.5 hover:bg-blue-50 border-b border-gray-50 last:border-b-0 transition-colors">
                <p className="text-[12px] font-bold text-gray-800">{r.bur_custaccount} : {r.cust_nama}</p>
                <p className="text-[11px] text-gray-500 mt-0.5">Tgl Lahir: {formatDate(r.cust_tgllahir)}</p>
                <p className="text-[11px] text-gray-500">Alamat: {r.cust_alamat || '-'}</p>
                <p className="text-[11px] text-gray-500">[Phone: {r.cust_hp || '-'}]</p>
              </button>
            ))}
          </div>

          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between px-2.5 py-1.5 border-t border-gray-100 bg-gray-50 flex-shrink-0">
              <div className="flex items-center gap-0.5">
                {[
                  { lbl: '|◀', fn: () => { setPage(1); doSearch(query, 1) }, dis: page <= 1 },
                  { lbl: '◀',  fn: () => { const p = page-1; setPage(p); doSearch(query, p) }, dis: page <= 1 },
                  { lbl: '▶',  fn: () => { const p = page+1; setPage(p); doSearch(query, p) }, dis: page >= totalPages },
                  { lbl: '▶|', fn: () => { setPage(totalPages); doSearch(query, totalPages) }, dis: page >= totalPages },
                ].map((b) => (
                  <button key={b.lbl} type="button" onClick={b.fn} disabled={b.dis}
                    className="h-5 w-5 flex items-center justify-center text-[9px] border border-gray-300 bg-white rounded disabled:opacity-40 hover:bg-gray-100 transition-colors text-gray-600">
                    {b.lbl}
                  </button>
                ))}
                <span className="ml-1 text-[10px] text-gray-600">Hal {page}/{totalPages}</span>
              </div>
              <span className="text-[10px] text-gray-500">{total} hasil</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
