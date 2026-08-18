import { useEffect, useState, useCallback } from 'react'
import { RefreshCw } from 'lucide-react'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { AddonButton } from '@/components/ui/addon-button'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'

interface ProdukRow {
  si_date: string
  si_custacc: string
  si_account: string
  cabang_kode: string
  si_kode: string
  si_produkname: string
  si_type: string
  si_jumlah: string
  si_referal: string
}

interface ApiResponse {
  success: boolean
  total: number
  results: ProdukRow[]
  message?: string
}

interface Props {
  custNo: string
  loadToken: number
}

const PAGE_LIMIT = 10

export default function ProdukTab({ custNo, loadToken }: Props) {
  const [rows, setRows] = useState<ProdukRow[]>([])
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
      const res = await apiFetch<ApiResponse>(API.getPatientProduk, {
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
            placeholder="Nama produk, kode, cabang..."
            className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[220px]"
          />
        </label>
        <AddonButton onClick={handleReset} icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}>
          Reset
        </AddonButton>
      </div>

      <DataTable<ProdukRow>
        stickyHeader={false}
        rowHeight={TABLE_ROW_HEIGHT}
        fontSize={TABLE_FONT_SIZE}
        loading={loading}
        error={error}
        data={rows}
        rowKey={(r, i) => `${r.si_date}-${r.si_kode}-${i}`}
        emptyMessage="Belum ada history beli produk"
        columns={[
          { key: 'si_date', header: 'Tanggal', sortable: true, cell: (r) => formatDate(r.si_date) },
          { key: 'si_kode', header: 'Kode', sortable: true, cell: (r) => r.si_kode || '-' },
          { key: 'si_produkname', header: 'Nama Produk', sortable: true, cell: (r) => r.si_produkname || '-' },
          { key: 'si_jumlah', header: 'Qty', sortable: true, cell: (r) => r.si_jumlah || '-' },
          { key: 'si_type', header: 'Tipe', sortable: true, cell: (r) => r.si_type || '-' },
          { key: 'si_referal', header: 'Referal', sortable: true, cell: (r) => r.si_referal || '-' },
          { key: 'cabang_kode', header: 'Cabang', sortable: true, cell: (r) => r.cabang_kode || '-' },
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
