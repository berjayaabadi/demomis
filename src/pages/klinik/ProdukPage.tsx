import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Search, Plus, History, Pencil, Trash2, ArrowLeftRight } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AddProdukModal from './AddProdukModal'
import InvTransactionsModal from '@/components/ui/inv-transactions-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'

interface ProdukRow {
  produk_id: string
  produk_kode: string
  produk_kodelama: string | null
  produk_nama: string
  group_nama: string | null
  produk_kategori: string | null
  jenis_nama: string | null
  produk_satuan_pakai: string | null
  harga: number | null
  produk_aktif: string
}

interface ApiResponse {
  success: boolean
  total: number
  results: ProdukRow[]
}

const ROW_HEIGHT = 32
const TABLE_HEADER_HEIGHT = 33
const PAGE_LIMIT_MIN = 5

const STATUS_OPTS = [
  { value: '', label: 'Semua Status' },
  { value: 'Aktif', label: 'Aktif' },
  { value: 'Tidak Aktif', label: 'Tidak Aktif' },
]

function fmtRp(val: number | string | null | undefined): string {
  const n = Number(val)
  if (!val || isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })
}

export default function ProdukPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const tableContainerRef = useRef<HTMLDivElement>(null)

  const [rows, setRows]       = useState<ProdukRow[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [limit, setLimit]     = useState(20)
  const [loading, setLoading] = useState(false)

  const [searchInput, setSearchInput]   = useState('')
  const [search, setSearch]             = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [showAdd, setShowAdd]           = useState(false)
  const [editId,  setEditId]            = useState<string | null>(null)
  const [selectedIds,   setSelectedIds]   = useState<Set<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting,      setDeleting]      = useState(false)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: ProdukRow } | null>(null)
  const [invTrxProduk, setInvTrxProduk] = useState<{ id: string; nama: string } | null>(null)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      // Produk shows a denser page: +2 rows on top of the shared (fitted − 1) default.
      const r = calcPageLimit(h, { rowHeight: ROW_HEIGHT, headerHeight: TABLE_HEADER_HEIGHT, minRows: PAGE_LIMIT_MIN, extra: 2 })
      setLimit((prev) => { if (prev === r) return prev; setPage(1); return r })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Close context menu on outside click / scroll / resize / escape
  useEffect(() => {
    if (!ctxMenu) return
    function close() { setCtxMenu(null) }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setCtxMenu(null) }
    document.addEventListener('mousedown', close)
    document.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [ctxMenu])

  const fetchData = useCallback(async (p: number, q: string, cabang: string, lim: number, status: string) => {
    if (!cabang) return
    setLoading(true)
    try {
      const body: Record<string, string> = {
        start:       String((p - 1) * lim),
        limit:       String(lim),
        cabang_kode: cabang,
      }
      if (q)      body.query        = q
      if (status) body.filter_aktif = status

      const res = await apiFetch<ApiResponse>(API.produkList, {
        method: 'POST',
        body: toFormBody(body),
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
    if (selectedCabang) fetchData(page, search, selectedCabang, limit, filterStatus)
  }, [page, search, selectedCabang, limit, filterStatus, fetchData])

  function handleSearch() { setPage(1); setSearch(searchInput) }
  function handleReset()  { setSearchInput(''); setSearch(''); setFilterStatus(''); setPage(1) }

  async function handleDelete() {
    setDeleting(true)
    let ok = 0; let fail = 0
    for (const id of selectedIds) {
      try {
        const res = await apiFetch<{ success: boolean; message?: string }>(API.produkDelete, {
          method: 'POST',
          body: toFormBody({ produk_id: id }),
        })
        if (res.success) ok++; else fail++
      } catch { fail++ }
    }
    setDeleting(false)
    setConfirmDelete(false)
    setSelectedIds(new Set())
    if (ok)   toast.success(`${ok} produk berhasil dihapus`)
    if (fail) toast.error(`${fail} produk gagal dihapus`)
    fetchData(1, search, selectedCabang, limit, filterStatus)
  }

  const columns: DataTableColumn<ProdukRow>[] = [
    {
      key: 'produk_id' as keyof ProdukRow,
      header: (
        <input
          type="checkbox"
          className="w-3.5 h-3.5 cursor-pointer accent-brand-600"
          checked={rows.length > 0 && rows.every((r) => selectedIds.has(r.produk_id))}
          onChange={(e) => setSelectedIds(e.target.checked ? new Set(rows.map((r) => r.produk_id)) : new Set())}
        />
      ),
      className: 'w-8 text-center',
      cell: (r) => (
        <input
          type="checkbox"
          className="w-3.5 h-3.5 cursor-pointer accent-brand-600"
          checked={selectedIds.has(r.produk_id)}
          onChange={(e) => setSelectedIds((prev) => {
            const next = new Set(prev)
            e.target.checked ? next.add(r.produk_id) : next.delete(r.produk_id)
            return next
          })}
        />
      ),
    },
    {
      key: 'produk_kode',
      header: 'Kode',
      sortable: true,
      className: 'w-[110px]',
      cell: (r) => (
        <button
          className="flex items-center gap-1 text-brand-600 hover:text-brand-800 font-medium transition-colors"
          onClick={() => { setEditId(r.produk_id); setShowAdd(true) }}
        >
          <Pencil className="w-3 h-3 flex-shrink-0" />
          {r.produk_kode || '-'}
        </button>
      ),
    },
    {
      key: 'produk_kodelama',
      header: 'Kode Lama',
      className: 'w-[100px]',
      cell: (r) => r.produk_kodelama || '-',
    },
    {
      key: 'produk_nama',
      header: 'Nama Produk',
      sortable: true,
      cell: (r) => r.produk_nama || '-',
    },
    {
      key: 'group_nama',
      header: 'Group',
      sortable: true,
      className: 'w-[140px]',
      cell: (r) => r.group_nama || '-',
    },
    {
      key: 'produk_kategori',
      header: 'Kategori',
      className: 'w-[120px]',
      cell: (r) => r.produk_kategori || '-',
    },
    {
      key: 'jenis_nama',
      header: 'Jenis',
      className: 'w-[120px]',
      cell: (r) => r.jenis_nama || '-',
    },
    {
      key: 'produk_satuan_pakai',
      header: 'Satuan',
      className: 'w-[90px]',
      cell: (r) => r.produk_satuan_pakai || '-',
    },
    {
      key: 'harga',
      header: 'Harga (Rp)',
      sortable: true,
      align: 'right',
      className: 'w-[130px]',
      cell: (r) => fmtRp(r.harga),
    },
    {
      key: 'produk_aktif',
      header: 'Status',
      sortable: true,
      align: 'center',
      className: 'w-[90px]',
      cell: (r) => {
        const aktif = r.produk_aktif === 'Aktif'
        return (
          <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${aktif ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>
            {r.produk_aktif || '-'}
          </span>
        )
      },
    },
  ]

  return (
    <div className="p-4 h-full flex flex-col">

      <PageHeader
        breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Produk' }]}
        title="Master Produk"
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
        <Button
          style={{ zoom: '90%' }}
          size="sm"
          onClick={() => { setEditId(null); setShowAdd(true) }}
          icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
        >
          Add Data
        </Button>

        {selectedIds.size > 0 && (
          <Button
            style={{ zoom: '90%' }}
            size="sm"
            variant="danger"
            onClick={() => setConfirmDelete(true)}
            icon={<Trash2 className="w-3.5 h-3.5" />}
          >
            Hapus ({selectedIds.size})
          </Button>
        )}

        <ToolbarDivider />

        <label className="text-[13px] text-gray-600 flex items-center gap-2 flex-shrink-0">
          <span>Status :</span>
          <select
            value={filterStatus}
            onChange={(e) => { setFilterStatus(e.target.value); setPage(1) }}
            className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 rounded-sm outline-none focus:border-brand-400"
          >
            {STATUS_OPTS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>

        <ToolbarDivider />

        <ToolbarSearch
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Kode / nama / group / kategori..."
        />

        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>Reset</ToolbarGhostButton>

        <ToolbarDivider />

        <ToolbarGhostButton
          icon={<History className="w-3.5 h-3.5 text-purple-500" />}
          onClick={() => setModuleAuditOpen(true)}
        >
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<ProdukRow>
          columns={columns}
          data={rows}
          rowKey={(r) => r.produk_id}
          loading={loading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage="Tidak ada data produk ditemukan"
          stickyHeader
          className="border-t-0 rounded-none"
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 190, menuH = 44
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.produk_id === r.produk_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : undefined
          }
        />
      </div>

      {/* Context menu */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[190px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
              onClick={() => {
                setInvTrxProduk({ id: ctxMenu.row.produk_id, nama: ctxMenu.row.produk_nama })
                setCtxMenu(null)
              }}
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-gray-500" /> Inv. Transactions
            </button>
          </div>
        </>
      )}

      <Pagination
        page={page}
        total={total}
        limit={limit}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, search, selectedCabang, limit, filterStatus)}
      />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={handleDelete}
        title="Hapus Produk"
        message={
          <>
            Yakin ingin menghapus <strong>{selectedIds.size} produk</strong>?<br />
            <span className="text-[12px] text-gray-500">Data harga, satuan konversi, dan racikan BOM terkait juga akan dihapus.</span>
          </>
        }
        confirmText="Ya, Hapus"
        variant="danger"
        loading={deleting}
      />

      <AddProdukModal
        open={showAdd}
        onClose={() => { setShowAdd(false); setEditId(null) }}
        onSaved={() => { fetchData(1, search, selectedCabang, limit, filterStatus); setEditId(null) }}
        editId={editId}
      />

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="Produk"
      />

      <InvTransactionsModal
        open={!!invTrxProduk}
        onClose={() => setInvTrxProduk(null)}
        produkId={invTrxProduk?.id ?? ''}
        produkNama={invTrxProduk?.nama ?? ''}
      />
    </div>
  )
}
