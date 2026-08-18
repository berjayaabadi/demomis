import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { RefreshCw } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDateTime } from '@/lib/date'
import DataTable, { calcPageLimit, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch } from '@/components/ui/page-layout'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'

interface ProductRow {
  rp_id: string
  rp_number: string
  rp_name: string
  rp_satuan: string | null
  rp_category: string | null
  rp_salescategory: string | null
  rpp_harga: string | null
  rpp_dateupdate: string | null
  cabang_nama: string | null
}

interface ApiResponse {
  total: string | number
  results: ProductRow[]
}

const ROW_HEIGHT = 32
const TABLE_HEADER_HEIGHT = 33
const PAGE_LIMIT_MIN = 5

export default function ReleasedProductPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const tableContainerRef = useRef<HTMLDivElement>(null)

  const [rows, setRows]       = useState<ProductRow[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [limit, setLimit]     = useState(20)
  const [loading, setLoading] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]   = useState('')

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h, { rowHeight: ROW_HEIGHT, headerHeight: TABLE_HEADER_HEIGHT, minRows: PAGE_LIMIT_MIN })
      setLimit((prev) => {
        if (prev === rows) return prev
        setPage(1)
        return rows
      })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const fetchData = useCallback(async (p: number, q: string, cabang: string, lim: number) => {
    if (!cabang) return
    setLoading(true)
    try {
      const res = await apiFetch<ApiResponse>(API.releasedProductList, {
        method: 'POST',
        body: toFormBody({
          query: q,
          start: String((p - 1) * lim),
          limit: String(lim),
          cabang,
        }),
      })
      setRows(res.results ?? [])
      setTotal(Number(res.total) || 0)
    } catch {
      toast.error('Gagal memuat data produk')
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selectedCabang) fetchData(page, search, selectedCabang, limit)
  }, [page, search, selectedCabang, limit, fetchData])

  function handleSearch() { setPage(1); setSearch(searchInput) }
  function handleReset() { setSearchInput(''); setSearch(''); setPage(1) }

  const columns: DataTableColumn<ProductRow>[] = [
    { key: 'rp_number',      header: 'Product',        sortable: true, cell: (r) => r.rp_number || '-' },
    { key: 'rp_name',        header: 'Name',           sortable: true, cell: (r) => r.rp_name || '-' },
    { key: 'rp_satuan',      header: 'Satuan',         sortable: true, cell: (r) => r.rp_satuan || '-' },
    { key: 'rp_category',    header: 'Category',       sortable: true, cell: (r) => r.rp_category || '-' },
    { key: 'rp_salescategory', header: 'Sales Category', sortable: true, cell: (r) => r.rp_salescategory || '-' },
    { key: 'rpp_harga',      header: 'Price',          sortable: true, align: 'right', cell: (r) => r.rpp_harga ? Number(r.rpp_harga).toLocaleString('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }) : '-' },
    { key: 'rpp_dateupdate', header: 'Date Update',    sortable: true, cell: (r) => formatDateTime(r.rpp_dateupdate) },
    { key: 'cabang_nama',    header: 'Cabang',         sortable: true, cell: (r) => r.cabang_nama || '-' },
  ]

  return (
    <div className="p-4 h-full flex flex-col">

      <PageHeader
        breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Released Product' }]}
        title="Released Product"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => { setSelectedCabang(kode); setPage(1) }}
          />
        }
      />

      <Toolbar className="border-gray-300">
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari data..." />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>Reset</ToolbarGhostButton>
      </Toolbar>

      {/* ── Table ── */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<ProductRow>
          columns={columns}
          data={rows}
          rowKey={(r) => r.rp_id}
          loading={loading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage="Tidak ada data produk ditemukan"
          stickyHeader
          className="border-t-0 rounded-none"
        />
      </div>

      {/* ── Pagination ── */}
      <Pagination
        page={page}
        total={total}
        limit={limit}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, search, selectedCabang, limit)}
      />
    </div>
  )
}
