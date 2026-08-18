import { useEffect, useState, useCallback } from 'react'
import { RefreshCw } from 'lucide-react'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { AddonButton } from '@/components/ui/addon-button'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'

interface CourtesyRow {
  dcourtesy_dateupdate: string
  courtesy_keterangan: string
  event_name: string
  dcourtesy_status_akhir: string
  courtesy_cabang: string
}

interface ApiResponse {
  success: boolean
  total: number
  results: CourtesyRow[]
  message?: string
}

interface Props {
  custNo: string
  loadToken: number
}

const PAGE_LIMIT = 10

export default function CourtesyTab({ custNo, loadToken }: Props) {
  const [rows, setRows] = useState<CourtesyRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')

  const fetchData = useCallback(async (pg: number, q: string) => {
    if (!custNo) return
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch<ApiResponse>(API.getPatientCourtesy, {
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
            placeholder="Keterangan, event, status, cabang..."
            className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[220px]"
          />
        </label>
        <AddonButton onClick={handleReset} icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}>
          Reset
        </AddonButton>
      </div>

      <DataTable<CourtesyRow>
        stickyHeader={false}
        rowHeight={TABLE_ROW_HEIGHT}
        fontSize={TABLE_FONT_SIZE}
        loading={loading}
        error={error}
        data={rows}
        rowKey={(r, i) => `${r.dcourtesy_dateupdate}-${i}`}
        emptyMessage="Belum ada courtesy call"
        columns={[
          { key: 'dcourtesy_dateupdate', header: 'Tanggal', sortable: true, cell: (r) => formatDate(r.dcourtesy_dateupdate) },
          { key: 'event_name', header: 'Event', sortable: true, cell: (r) => r.event_name || '-' },
          { key: 'courtesy_keterangan', header: 'Keterangan', sortable: true, cell: (r) => r.courtesy_keterangan || '-' },
          { key: 'dcourtesy_status_akhir', header: 'Status', sortable: true, cell: (r) => r.dcourtesy_status_akhir || '-' },
          { key: 'courtesy_cabang', header: 'Cabang', sortable: true, cell: (r) => r.courtesy_cabang || '-' },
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
