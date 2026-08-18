import { useEffect, useState, useCallback } from 'react'
import { RefreshCw, ChevronDown, Check } from 'lucide-react'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { AddonButton } from '@/components/ui/addon-button'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import { type Cabang } from '@/components/ui/cabang-select'

interface PaketRow {
  dpaket_date_update: string
  kpaket_salesorder: string
  paket_kode: string
  paket_nama: string
  kpaket_sisa: string
  kadaluarsa: string
  kpaket_tglbeli: string
}

interface PaketApiResponse {
  total: number
  results: PaketRow[]
}

interface Props {
  custNo: string
  loadToken: number
}

const PAGE_LIMIT = 10

export default function PaketTab({ custNo, loadToken }: Props) {
  const { user } = useAuth()
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [cabangkode, setCabangkode] = useState('')
  const [cabangOpen, setCabangOpen] = useState(false)
  const [rows, setRows] = useState<PaketRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')

  // Load cabang list — same logic as CustomersPage
  useEffect(() => {
    if (!user) return
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => {
          const list = (r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')
          setCabangList(list)
          if (!cabangkode && list.length) setCabangkode(list[0].cabang_kode)
        })
        .catch(() => {})
    } else {
      apiFetch<{ success: boolean; results: Cabang[] }>(API.cabangList)
        .then((res) => {
          if (res.success) {
            setCabangList(res.results ?? [])
            if (!cabangkode && res.results?.length) setCabangkode(res.results[0].cabang_kode)
          }
        })
        .catch(() => {})
    }
  }, [user])

  // Close dropdown on outside click
  useEffect(() => {
    if (!cabangOpen) return
    function handler(e: MouseEvent) {
      const el = document.getElementById('paket-cabang-dropdown')
      if (el && !el.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  const fetchData = useCallback(async (pg: number, q: string, cab: string) => {
    if (!custNo || !cab) return
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch<PaketApiResponse>(API.getKepemilikanPaket, {
        method: 'POST',
        body: toFormBody({ cust_no: custNo, cabangkode: cab, start: String((pg - 1) * PAGE_LIMIT), limit: String(PAGE_LIMIT), search: q }),
      })
      setRows(res.results ?? [])
      setTotal(res.total ?? 0)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [custNo])

  useEffect(() => { setPage(1); setSearch(''); setSearchInput('') }, [loadToken])
  useEffect(() => { if (cabangkode) fetchData(page, search, cabangkode) }, [fetchData, page, search, cabangkode, loadToken])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setPage(1) }

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="flex items-center gap-2 px-3 py-2 bg-gray-50 border-x border-t border-gray-300 rounded-t-lg flex-shrink-0">
        <label className="text-theme-sm text-gray-600 flex items-center gap-2">
          <span>Cari:</span>
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            placeholder="Kode, nama paket, sales order..."
            className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[200px]"
          />
        </label>
        <span className="text-theme-sm text-gray-600">Cabang:</span>
        <div id="paket-cabang-dropdown" className="relative">
          <button
            type="button"
            onClick={() => setCabangOpen((v) => !v)}
            className="h-7 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[200px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
          >
            <span className="truncate">
              {cabangList.find((c) => c.cabang_kode === cabangkode)?.cabang_nama ?? cabangkode ?? '—'}
            </span>
            <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
          </button>
          {cabangOpen && (
            <div className="absolute left-0 top-full mt-1 w-[240px] max-h-[280px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
              {cabangList.length === 0 && (
                <p className="px-3 py-3 text-center text-theme-xs text-gray-400">Tidak ada cabang</p>
              )}
              {cabangList.map((c) => {
                const active = c.cabang_kode === cabangkode
                return (
                  <button
                    key={c.cabang_id}
                    type="button"
                    onClick={() => { setCabangkode(c.cabang_kode); setCabangOpen(false); setPage(1) }}
                    className={cn(
                      'w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                      active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                    )}
                  >
                    <span className="flex-1 truncate">
                      {c.cabang_nama}
                      <span className="text-gray-400 font-normal"> - {c.cabang_kode}</span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <AddonButton onClick={handleReset} icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}>
          Reset
        </AddonButton>
      </div>

      <DataTable<PaketRow>
        stickyHeader={false}
        rowHeight={TABLE_ROW_HEIGHT}
        fontSize={TABLE_FONT_SIZE}
        loading={loading}
        error={error}
        data={rows}
        rowKey={(r, i) => `${r.kpaket_salesorder}-${r.paket_kode}-${i}`}
        emptyMessage="Tidak ada data"
        columns={[
          { key: 'kpaket_tglbeli', header: 'Tgl Beli', sortable: true, cell: (r) => formatDate(r.kpaket_tglbeli) },
          { key: 'kadaluarsa', header: 'Kadaluarsa', sortable: true, cell: (r) => formatDate(r.kadaluarsa) },
          { key: 'kpaket_salesorder', header: 'Sales Order', sortable: true, cell: (r) => r.kpaket_salesorder || '-' },
          { key: 'paket_kode', header: 'Kode', sortable: true, cell: (r) => r.paket_kode || '-' },
          { key: 'paket_nama', header: 'Paket', sortable: true, cell: (r) => r.paket_nama || '-' },
          { key: 'kpaket_sisa', header: 'Sisa', sortable: true, align: 'right', cell: (r) => r.kpaket_sisa ?? '-' },
        ]}
      />

      <Pagination
        page={page}
        total={total}
        limit={PAGE_LIMIT}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, search, cabangkode)}
      />
    </div>
  )
}
