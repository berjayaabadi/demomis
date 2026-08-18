import { useEffect, useState, useCallback } from 'react'
import { RefreshCw } from 'lucide-react'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { AddonButton } from '@/components/ui/addon-button'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDateTime } from '@/lib/date'

interface JourneyRow {
  cj_datecreated: string
  cj_note: string
  cj_cabang: string
  cj_users: string
}

interface ApiResponse {
  success: boolean
  total: number
  results: JourneyRow[]
  message?: string
}

interface Props {
  custNo: string
  loadToken: number
}

const PAGE_LIMIT = 10

export default function JourneyTab({ custNo, loadToken }: Props) {
  const [rows, setRows]       = useState<JourneyRow[]>([])
  const [total, setTotal]     = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [page, setPage]       = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]   = useState('')

  const fetchData = useCallback(async (pg: number, q: string) => {
    if (!custNo) return
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch<ApiResponse>(API.getPatientJourney, {
        method: 'POST',
        body: toFormBody({ cust_no: custNo, start: String((pg - 1) * PAGE_LIMIT), limit: String(PAGE_LIMIT), search: q }),
      })
      if (res.success) { setRows(res.results ?? []); setTotal(res.total ?? 0) }
      else { setError(res.message ?? 'Gagal memuat data'); setRows([]); setTotal(0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [custNo])

  useEffect(() => { setPage(1); setSearch(''); setSearchInput('') }, [loadToken])
  useEffect(() => { fetchData(page, search) }, [fetchData, page, search, loadToken])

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
            placeholder="Notes, cabang, user..."
            className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[220px]"
          />
        </label>
        <AddonButton onClick={handleReset} icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}>
          Reset
        </AddonButton>
      </div>

      <DataTable<JourneyRow>
        stickyHeader={false}
        rowHeight={TABLE_ROW_HEIGHT}
        fontSize={TABLE_FONT_SIZE}
        loading={loading}
        error={error}
        data={rows}
        rowKey={(r, i) => `${r.cj_datecreated}-${i}`}
        emptyMessage="Belum ada customer journey"
        columns={[
          { key: 'cj_datecreated', header: 'Tanggal', sortable: true, className: 'w-[140px]', cell: (r) => formatDateTime(r.cj_datecreated) },
          { key: 'cj_note', header: 'Catatan', sortable: false, nowrap: true, cell: (r) => (
            <span className="group relative inline-block max-w-[320px]">
              <span className="block truncate max-w-[320px] cursor-default">{r.cj_note || '-'}</span>
              {r.cj_note && (
                <span className="pointer-events-none absolute left-0 top-full z-[9999] mt-1 hidden group-hover:block w-max max-w-[420px] rounded-lg bg-gray-900 px-3 py-2 text-[12px] text-white shadow-xl whitespace-pre-wrap break-words leading-relaxed">
                  {r.cj_note}
                </span>
              )}
            </span>
          )},
          { key: 'cj_cabang', header: 'Cabang', sortable: true, className: 'w-[90px]', cell: (r) => r.cj_cabang || '-' },
          { key: 'cj_users', header: 'User', sortable: true, className: 'w-[120px]', cell: (r) => r.cj_users || '-' },
        ]}
      />

      <Pagination
        page={page}
        total={total}
        limit={PAGE_LIMIT}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, search)}
      />
    </div>
  )
}
