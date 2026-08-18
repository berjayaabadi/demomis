import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { RefreshCw } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDateTime } from '@/lib/date'
import DataTable, { calcPageLimit, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch } from '@/components/ui/page-layout'
import { SmallSelect } from '@/components/ui/small-select'

/**
 * Daftar Harga (view only) — gabungan Produk + Perawatan + Paket yang di-join
 * ke released_product_price (type Sell, harga > 0), digroup per kode + harga.
 * Satu item dengan beberapa harga berbeda tampil sebagai beberapa baris,
 * masing-masing dengan daftar cabang yang memakai harga tersebut.
 */

interface HargaRow {
  jenis: 'Produk' | 'Perawatan' | 'Paket'
  kode: string
  nama: string
  satuan: string | null
  harga: string | number
  cabang_list: string | null
  date_update: string | null
}

interface ApiResponse {
  success: boolean
  total: string | number
  results: HargaRow[]
}

const ROW_HEIGHT = 32
const TABLE_HEADER_HEIGHT = 33
const PAGE_LIMIT_MIN = 5

const JENIS_OPTIONS = [
  { value: '',           label: 'Semua Jenis' },
  { value: 'Produk',     label: 'Produk' },
  { value: 'Perawatan',  label: 'Perawatan' },
  { value: 'Paket',      label: 'Paket' },
]

const JENIS_BADGE: Record<string, string> = {
  Produk:    'bg-blue-50 text-blue-600',
  Perawatan: 'bg-emerald-50 text-emerald-600',
  Paket:     'bg-amber-50 text-amber-600',
}

export default function DaftarHargaPage() {
  const tableContainerRef = useRef<HTMLDivElement>(null)

  const [rows, setRows]       = useState<HargaRow[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [limit, setLimit]     = useState(20)
  const [loading, setLoading] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]   = useState('')
  const [jenis, setJenis]     = useState('')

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

  const fetchData = useCallback(async (p: number, q: string, j: string, lim: number) => {
    setLoading(true)
    try {
      const res = await apiFetch<ApiResponse>(API.daftarHargaList, {
        method: 'POST',
        body: toFormBody({
          query: q,
          jenis: j,
          start: String((p - 1) * lim),
          limit: String(lim),
        }),
      })
      setRows(res.results ?? [])
      setTotal(Number(res.total) || 0)
    } catch {
      toast.error('Gagal memuat daftar harga')
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData(page, search, jenis, limit)
  }, [page, search, jenis, limit, fetchData])

  function handleSearch() { setPage(1); setSearch(searchInput) }
  function handleReset() { setSearchInput(''); setSearch(''); setJenis(''); setPage(1) }

  const columns: DataTableColumn<HargaRow>[] = [
    {
      key: 'jenis', header: 'Jenis', sortable: true,
      cell: (r) => (
        <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${JENIS_BADGE[r.jenis] ?? 'bg-gray-100 text-gray-600'}`}>
          {r.jenis}
        </span>
      ),
    },
    { key: 'kode',        header: 'Kode',        sortable: true, cell: (r) => r.kode || '-' },
    { key: 'nama',        header: 'Nama',        sortable: true, cell: (r) => r.nama || '-' },
    { key: 'satuan',      header: 'Satuan',      sortable: true, cell: (r) => r.satuan || '-' },
    {
      key: 'harga', header: 'Harga', sortable: true, align: 'right',
      cell: (r) => Number(r.harga).toLocaleString('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }),
    },
    { key: 'cabang_list', header: 'Cabang',      sortable: true, cell: (r) => r.cabang_list || '-' },
    { key: 'date_update', header: 'Date Update', sortable: true, cell: (r) => formatDateTime(r.date_update) },
  ]

  return (
    <div className="p-4 h-full flex flex-col">

      <PageHeader
        breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Daftar Harga' }]}
        title="Daftar Harga"
      />

      <Toolbar className="border-gray-300">
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari kode / nama..." />
        <SmallSelect
          value={jenis}
          onChange={(v) => { setJenis(v); setPage(1) }}
          options={JENIS_OPTIONS}
        />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>Reset</ToolbarGhostButton>
      </Toolbar>

      {/* ── Table ── */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<HargaRow>
          columns={columns}
          data={rows}
          rowKey={(r) => `${r.jenis}-${r.kode}-${r.harga}`}
          loading={loading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage="Tidak ada data harga ditemukan"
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
        onRefresh={() => fetchData(page, search, jenis, limit)}
      />
    </div>
  )
}
