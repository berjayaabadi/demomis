import { useState, useEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'

interface TreatmentItem { rawat_kode: string; rawat_nama: string }

const PAGE_SIZE = 15

const triggerCls =
  'h-9 w-full rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none ' +
  'transition-colors flex items-center justify-between gap-2 text-left cursor-pointer ' +
  'disabled:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-500'

export function TreatmentSelect({
  value, onChange, disabled,
}: {
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const [open,    setOpen]    = useState(false)
  const [query,   setQuery]   = useState('')
  const [results, setResults] = useState<TreatmentItem[]>([])
  const [total,   setTotal]   = useState(0)
  const [page,    setPage]    = useState(1)
  const [loading, setLoading] = useState(false)
  const [label,   setLabel]   = useState('')
  const wrapRef  = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  async function doFetch(q: string, pg: number) {
    setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; total: number; results: TreatmentItem[] }>(
        API.perawatanDropdown, {
          method: 'POST',
          body: toFormBody({ query: q, start: String((pg - 1) * PAGE_SIZE), limit: String(PAGE_SIZE) }),
        }
      )
      setResults(res.results ?? [])
      setTotal(res.total ?? 0)
    } catch { setResults([]) }
    finally { setLoading(false) }
  }

  function openPanel() {
    setOpen(true)
    setQuery(''); setPage(1)
    doFetch('', 1)
    setTimeout(() => {
      inputRef.current?.focus()
      wrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 40)
  }

  function search() { setPage(1); doFetch(query, 1) }

  function pick(t: TreatmentItem) {
    setLabel(`${t.rawat_kode} - ${t.rawat_nama}`)
    onChange(t.rawat_kode)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    function onMd(e: MouseEvent) {
      if (wrapRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [open])

  useEffect(() => { if (!value) setLabel('') }, [value])

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => open ? setOpen(false) : openPanel()}
        className={triggerCls}
      >
        <span className={`truncate ${value ? 'text-gray-800' : 'text-gray-400'}`}>
          {label || value || '— Pilih Treatment —'}
        </span>
        <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-[9999] bg-white border border-gray-200 rounded-md shadow-xl flex flex-col overflow-hidden"
          style={{ height: 320 }}
        >
          <div className="flex gap-1.5 p-2 border-b border-gray-100 flex-shrink-0">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search() } }}
              placeholder="Cari kode / nama treatment..."
              className="flex-1 h-8 px-2.5 border border-gray-200 rounded-md text-[12px] outline-none focus:border-brand-400"
            />
            <button type="button" onClick={search}
              className="h-8 px-3 bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-medium rounded-md transition-colors">
              Cari
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-6 text-[12px] text-gray-400">
                <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
                Memuat...
              </div>
            ) : results.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-gray-400">Tidak ditemukan</p>
            ) : results.map((t) => (
              <button key={t.rawat_kode} type="button" onMouseDown={() => pick(t)}
                className={`w-full text-left px-3 py-2 text-[12px] hover:bg-blue-50 border-b border-gray-50 last:border-b-0 transition-colors ${value === t.rawat_kode ? 'bg-blue-50 text-brand-700 font-medium' : 'text-gray-800'}`}>
                <span className="font-mono text-gray-500 mr-2">{t.rawat_kode}</span>
                {t.rawat_nama}
              </button>
            ))}
          </div>

          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between px-2.5 py-1.5 border-t border-gray-100 bg-gray-50 flex-shrink-0">
              <div className="flex items-center gap-0.5">
                {[
                  { lbl: '|◀', fn: () => { setPage(1); doFetch(query, 1) }, dis: page <= 1 },
                  { lbl: '◀',  fn: () => { const p = page-1; setPage(p); doFetch(query, p) }, dis: page <= 1 },
                  { lbl: '▶',  fn: () => { const p = page+1; setPage(p); doFetch(query, p) }, dis: page >= totalPages },
                  { lbl: '▶|', fn: () => { setPage(totalPages); doFetch(query, totalPages) }, dis: page >= totalPages },
                ].map((b) => (
                  <button key={b.lbl} type="button" onClick={b.fn} disabled={b.dis}
                    className="h-5 w-5 flex items-center justify-center text-[9px] border border-gray-300 bg-white rounded disabled:opacity-40 hover:bg-gray-100 transition-colors text-gray-600"
                  >{b.lbl}</button>
                ))}
                <span className="ml-1 text-[10px] text-gray-600">Hal {page}/{totalPages}</span>
              </div>
              <span className="text-[10px] text-gray-500">{total} treatment</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default TreatmentSelect
