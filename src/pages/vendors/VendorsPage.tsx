import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { RefreshCw, Search, Plus, History, Pencil, Trash2, Wallet } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, {
  calcPageLimit,
  TABLE_ROW_HEIGHT,
  TABLE_HEADER_HEIGHT,
  TABLE_FONT_SIZE,
  TABLE_PAGE_LIMIT_MIN,
} from '@/components/ui/data-table'
import type { DataTableColumn, SortDir } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import AddVendorModal from './AddVendorModal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import ConfirmDialog from '@/components/ui/confirm-dialog'

interface SupplierRow {
  supplier_id:       string
  supplier_kode:     string
  supplier_nama:     string
  supplier_kategori: string | null
  supplier_group_id: string | null
  group_nama:        string | null
  group_kode:        string | null
  supplier_kota:     string | null
  supplier_notelp:   string | null
  supplier_email:    string | null
  supplier_aktif:    string
}

interface ApiResponse {
  success: boolean
  total:   number
  results: SupplierRow[]
}

const STATUS_OPTS = [
  { value: '',            label: 'Semua Status' },
  { value: 'Aktif',      label: 'Aktif' },
  { value: 'Tidak Aktif', label: 'Tidak Aktif' },
]

// Set/hapus param `page` pada URLSearchParams — page=1 dihapus supaya URL
// tetap bersih (default = tidak ada param).
function setPageParam(sp: URLSearchParams, p: number) {
  if (p <= 1) sp.delete('page'); else sp.set('page', String(p))
}

export default function VendorsPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const tableContainerRef = useRef<HTMLDivElement>(null)

  // Search/filter/page disimpan di URL query string (bukan cuma useState) supaya
  // saat navigate(-1) dari Vendor Transactions, browser history mengembalikan URL
  // yang sama persis -> state pencarian/filter/halaman otomatis pulih.
  const page         = Number(searchParams.get('page')) || 1
  const search       = searchParams.get('search') ?? ''
  const filterStatus = searchParams.get('status') ?? ''

  const [rows, setRows]         = useState<SupplierRow[]>([])
  const [total, setTotal]       = useState(0)
  const [limit, setLimit]       = useState(20)
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState<string | null>(null)

  // Sort state — dikirim ke server (server-side sort), bukan cuma di-handle DataTable
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [searchInput, setSearchInput]     = useState(search)
  const [showAdd, setShowAdd]             = useState(false)
  const [editId, setEditId]               = useState<string | null>(null)
  const [selectedIds, setSelectedIds]     = useState<Set<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting]           = useState(false)
  const [auditOpen, setAuditOpen]         = useState(false)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const r = calcPageLimit(h, {
        rowHeight: TABLE_ROW_HEIGHT,
        headerHeight: TABLE_HEADER_HEIGHT,
        minRows: TABLE_PAGE_LIMIT_MIN,
      })
      setLimit((prev) => {
        if (prev === r) return prev
        setSearchParams((sp) => { setPageParam(sp, 1); return sp }, { replace: true })
        return r
      })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [setSearchParams])

  const fetchData = useCallback(async (
    p: number, q: string, lim: number, status: string,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = {
        start: String((p - 1) * lim),
        limit: String(lim),
      }
      if (q)      body.query        = q
      if (status) body.filter_aktif = status
      if (srt) {
        body.sort_field = srt.field
        body.sort_dir   = srt.dir ?? 'asc'
      }
      const res = await apiFetch<ApiResponse>(API.supplierList, { method: 'POST', body: toFormBody(body) })
      setRows(res.results ?? [])
      setTotal(Number(res.total) || 0)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'
      toast.error('Gagal memuat data vendor')
      setError(`Gagal memuat data: ${msg}`)
      setRows([]); setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchData(page, search, limit, filterStatus, sort) }, [page, search, limit, filterStatus, sort, fetchData])

  function handleSearch() {
    setSearchParams((sp) => {
      if (searchInput) sp.set('search', searchInput); else sp.delete('search')
      setPageParam(sp, 1)
      return sp
    })
    setSelectedIds(new Set())
  }
  function handleReset() {
    setSearchInput('')
    setSearchParams({}, { replace: true })
    setSelectedIds(new Set())
  }

  async function handleDelete() {
    if (selectedIds.size === 0) return
    setDeleting(true)
    let ok = 0
    const errs: string[] = []
    try {
      for (const id of selectedIds) {
        try {
          const res = await apiFetch<{ success: boolean; message?: string }>(API.supplierDelete, { method: 'POST', body: toFormBody({ supplier_id: id }) })
          if (!res.success) errs.push(res.message ?? id)
          else ok++
        } catch (e) { errs.push(e instanceof Error ? e.message : id) }
      }
      if (ok > 0)        toast.success(`${ok} vendor berhasil dihapus`)
      if (errs.length > 0) toast.error(`Gagal: ${errs.join(', ')}`)
      setSelectedIds(new Set()); setConfirmDelete(false)
      fetchData(page, search, limit, filterStatus, sort)
    } finally { setDeleting(false) }
  }

  const allIds       = rows.map((r) => r.supplier_id)
  const allSelected  = allIds.length > 0 && allIds.every((id) => selectedIds.has(id))
  const someSelected = !allSelected && allIds.some((id) => selectedIds.has(id))

  function toggleAll() { if (allSelected) setSelectedIds(new Set()); else setSelectedIds(new Set(allIds)) }
  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id); else n.add(id)
      return n
    })
  }

  const columns: DataTableColumn<SupplierRow>[] = [
    {
      key: 'select',
      header: (
        <input type="checkbox" checked={allSelected}
          ref={(el) => { if (el) el.indeterminate = someSelected }}
          onChange={toggleAll} className="w-3.5 h-3.5 accent-brand-600 cursor-pointer" />
      ),
      align: 'center', className: 'w-[36px]',
      cell: (r) => (
        <input type="checkbox" checked={selectedIds.has(r.supplier_id)} onChange={() => toggleOne(r.supplier_id)}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer" />
      ),
    },
    {
      key: 'supplier_kode', header: 'Kode', sortable: true, className: 'w-[80px]',
      cell: (r) => (
        <button type="button" onClick={() => { setEditId(r.supplier_id); setShowAdd(true) }}
          className="flex items-center gap-1 group text-left">
          <Pencil className="w-3 h-3 text-gray-300 group-hover:text-brand-500 flex-shrink-0 transition-colors" />
          <span className="text-brand-600 group-hover:text-brand-800 group-hover:underline font-medium transition-colors">
            {r.supplier_kode || '-'}
          </span>
        </button>
      ),
    },
    {
      key: 'supplier_nama', header: 'Nama Vendor', sortable: true,
      cell: (r) => (
        <button type="button" onClick={() => navigate(`/vendors/transactions?supplier=${r.supplier_id}&kode=${encodeURIComponent(r.supplier_kode)}&nama=${encodeURIComponent(r.supplier_nama)}`)}
          title="Lihat Vendor Transactions"
          className="flex items-center gap-1.5 group text-left">
          <Wallet className="w-3.5 h-3.5 text-emerald-500 group-hover:text-emerald-700 flex-shrink-0 transition-colors" />
          <span className="text-gray-700 group-hover:text-emerald-700 group-hover:underline transition-colors">
            {r.supplier_nama || '-'}
          </span>
        </button>
      ),
    },
    {
      key: 'supplier_kategori', header: 'Kategori', sortable: true, className: 'w-[120px]',
      cell: (r) => r.supplier_kategori || '-',
    },
    {
      key: 'group_nama', header: 'Vendor Group', sortable: true, className: 'w-[130px]',
      cell: (r) => r.group_nama
        ? <span className="text-gray-600">{r.group_kode ? `${r.group_kode} — ${r.group_nama}` : r.group_nama}</span>
        : <span className="text-gray-300">-</span>,
    },
    {
      key: 'supplier_kota', header: 'Kota', sortable: true, className: 'w-[120px]',
      cell: (r) => r.supplier_kota || '-',
    },
    {
      key: 'supplier_notelp', header: 'No. Telp', sortable: true, className: 'w-[120px]',
      cell: (r) => r.supplier_notelp || '-',
    },
    {
      key: 'supplier_email', header: 'Email', sortable: true, className: 'w-[180px]',
      cell: (r) => r.supplier_email || '-',
    },
    {
      key: 'supplier_aktif', header: 'Status', sortable: true, align: 'center', className: 'w-[90px]',
      cell: (r) => {
        const aktif = r.supplier_aktif === 'Aktif'
        return (
          <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${aktif ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>
            {r.supplier_aktif || '-'}
          </span>
        )
      },
    },
  ]

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Vendors' }]}
        title="Master Vendors"
      />

      <Toolbar className="border-gray-300">
        <Button style={{ zoom: '90%' }} size="sm" onClick={() => { setEditId(null); setShowAdd(true) }}
          icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}>
          Add Data
        </Button>

        {selectedIds.size > 0 && (
          <>
            <ToolbarDivider />
            <Button style={{ zoom: '90%' }} size="sm" variant="danger"
              onClick={() => setConfirmDelete(true)} icon={<Trash2 className="w-3.5 h-3.5" />}>
              Hapus ({selectedIds.size})
            </Button>
          </>
        )}

        <ToolbarDivider />

        <label className="text-[13px] text-gray-600 flex items-center gap-2 flex-shrink-0">
          <span>Status :</span>
          <select value={filterStatus} onChange={(e) => {
            const v = e.target.value
            setSearchParams((sp) => {
              if (v) sp.set('status', v); else sp.delete('status')
              setPageParam(sp, 1)
              return sp
            })
          }}
            className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 rounded-sm outline-none focus:border-brand-400">
            {STATUS_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>

        <ToolbarDivider />

        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Kode / nama / kota..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>Reset</ToolbarGhostButton>

        <ToolbarDivider />

        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<SupplierRow>
          columns={columns} data={rows} rowKey={(r) => r.supplier_id}
          loading={loading} error={error} rowHeight={TABLE_ROW_HEIGHT} fontSize={TABLE_FONT_SIZE}
          sort={sort}
          externallySorted
          onSortChange={(s) => { setSort(s); setSearchParams((sp) => { setPageParam(sp, 1); return sp }) }}
          emptyMessage="Tidak ada data vendor ditemukan"
          stickyHeader className="border-t-0"
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={(p) => setSearchParams((sp) => { setPageParam(sp, p); return sp })}
        onRefresh={() => fetchData(page, search, limit, filterStatus, sort)} />

      <ConfirmDialog
        open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={handleDelete}
        title="Hapus Vendor" variant="danger" loading={deleting}
        message={<>Yakin ingin menghapus <strong>{selectedIds.size} vendor</strong> yang dipilih?</>}
        confirmText="Ya, Hapus"
      />

      <AddVendorModal
        open={showAdd}
        onClose={() => { setShowAdd(false); setEditId(null) }}
        onSaved={() => fetchData(1, search, limit, filterStatus, sort)}
        editId={editId}
      />

      <UserAuditTrailModal open={auditOpen} onClose={() => setAuditOpen(false)} modul="Supplier" />
    </div>
  )
}
