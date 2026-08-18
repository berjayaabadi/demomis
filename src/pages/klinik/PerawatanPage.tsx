import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Search, Plus, History, Pencil, Trash2 } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { calcPageLimit, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { usePagePerm } from '@/hooks/usePagePerm'
import AddPerawatanModal from './AddPerawatanModal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import ConfirmDialog from '@/components/ui/confirm-dialog'

interface PerawatanRow {
  rawat_id: string
  rawat_kode: string
  rawat_nama: string
  group_nama: string | null
  group2_nama: string | null
  harga: number | null
  rawat_kategori: string | null
  rawat_axkategori: string | null
  rawat_ppn: string | null
  rawat_ins_ref: number | null
  rawat_ins_asst: number | null
  rawat_aktif: string
}

interface ApiResponse {
  success: boolean
  total: number
  results: PerawatanRow[]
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

export default function PerawatanPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()
  const { canCreate, canUpdate, canDelete } = usePagePerm()

  const tableContainerRef = useRef<HTMLDivElement>(null)

  const [rows, setRows]       = useState<PerawatanRow[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [limit, setLimit]     = useState(20)
  const [loading, setLoading] = useState(false)

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]           = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [showAdd,         setShowAdd]         = useState(false)
  const [editId,          setEditId]          = useState<string | null>(null)
  const [selectedIds,     setSelectedIds]     = useState<Set<string>>(new Set())
  const [confirmDelete,   setConfirmDelete]   = useState(false)
  const [deleting,        setDeleting]        = useState(false)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      // extra: 2 — samakan dgn Produk. calcPageLimit memakai (fitted - 1) sbg
      // margin aman; tanpa extra, tabel menyisakan ~2 baris kosong di bawah.
      const r = calcPageLimit(h, { rowHeight: ROW_HEIGHT, headerHeight: TABLE_HEADER_HEIGHT, minRows: PAGE_LIMIT_MIN, extra: 2 })
      setLimit((prev) => { if (prev === r) return prev; setPage(1); return r })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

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

      const res = await apiFetch<ApiResponse>(API.perawatanList, {
        method: 'POST',
        body: toFormBody(body),
      })
      setRows(res.results ?? [])
      setTotal(Number(res.total) || 0)
    } catch {
      toast.error('Gagal memuat data perawatan')
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selectedCabang) fetchData(page, search, selectedCabang, limit, filterStatus)
  }, [page, search, selectedCabang, limit, filterStatus, fetchData])

  function handleSearch() { setPage(1); setSearch(searchInput); setSelectedIds(new Set()) }
  function handleReset()  { setSearchInput(''); setSearch(''); setFilterStatus(''); setPage(1); setSelectedIds(new Set()); fetchData(1, '', selectedCabang, limit, '') }

  async function handleDelete() {
    if (selectedIds.size === 0) return
    setDeleting(true)
    let successCount = 0
    const errors: string[] = []
    try {
      for (const id of selectedIds) {
        try {
          const res = await apiFetch<{ success: boolean; message?: string }>(API.perawatanDelete, {
            method: 'POST',
            body: toFormBody({ rawat_id: id }),
          })
          if (!res.success) errors.push(res.message ?? id)
          else successCount++
        } catch (e) {
          errors.push(e instanceof Error ? e.message : id)
        }
      }
      if (successCount > 0) toast.success(`${successCount} perawatan berhasil dihapus`)
      if (errors.length > 0) toast.error(`Gagal: ${errors.join(', ')}`)
      setSelectedIds(new Set())
      setConfirmDelete(false)
      fetchData(page, search, selectedCabang, limit, filterStatus)
    } finally {
      setDeleting(false)
    }
  }

  const allIds      = rows.map((r) => r.rawat_id)
  const allSelected = allIds.length > 0 && allIds.every((id) => selectedIds.has(id))
  const someSelected = !allSelected && allIds.some((id) => selectedIds.has(id))

  function toggleAll() {
    if (allSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(allIds))
    }
  }
  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const columns: DataTableColumn<PerawatanRow>[] = [
    // Checkbox hanya berguna sbg pemilih baris untuk hapus — tanpa hak D
    // kolomnya tidak ditampilkan sama sekali agar tidak memberi harapan aksi.
    ...(canDelete ? [{
      key: 'rawat_id' as keyof PerawatanRow,
      header: (
        <input
          type="checkbox"
          checked={allSelected}
          ref={(el) => { if (el) el.indeterminate = someSelected }}
          onChange={toggleAll}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
      align: 'center' as const,
      className: 'w-[36px]',
      cell: (r: PerawatanRow) => (
        <input
          type="checkbox"
          checked={selectedIds.has(r.rawat_id)}
          onChange={() => toggleOne(r.rawat_id)}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
    }] : []),
    {
      key: 'rawat_kode',
      header: 'Kode Baru',
      sortable: true,
      className: 'w-[120px]',
      // Tanpa hak U kode dirender sbg teks biasa: ikon pensil + tautan
      // menjanjikan aksi edit yang tidak dimiliki user.
      cell: (r) => canUpdate ? (
        <button
          type="button"
          onClick={() => { setEditId(r.rawat_id); setShowAdd(true) }}
          className="flex items-center gap-1 group text-left"
        >
          <Pencil className="w-3 h-3 text-gray-300 group-hover:text-brand-500 flex-shrink-0 transition-colors" />
          <span className="text-brand-600 group-hover:text-brand-800 group-hover:underline font-medium transition-colors">
            {r.rawat_kode || '-'}
          </span>
        </button>
      ) : (
        <span className="text-gray-700">{r.rawat_kode || '-'}</span>
      ),
    },
    {
      key: 'rawat_nama',
      header: 'Nama Perawatan',
      sortable: true,
      cell: (r) => r.rawat_nama || '-',
    },
    {
      key: 'group_nama',
      header: 'Group 1',
      sortable: true,
      className: 'w-[140px]',
      cell: (r) => r.group_nama || '-',
    },
    {
      key: 'group2_nama',
      header: 'Group 2',
      sortable: true,
      className: 'w-[130px]',
      cell: (r) => r.group2_nama || '-',
    },
    {
      key: 'rawat_kategori',
      header: 'Kategori',
      className: 'w-[100px]',
      cell: (r) => r.rawat_kategori || '-',
    },
    {
      key: 'rawat_axkategori',
      header: 'Kategori Lain',
      className: 'w-[110px]',
      cell: (r) => r.rawat_axkategori || '-',
    },
    {
      key: 'rawat_ppn',
      header: 'PPN',
      align: 'center' as const,
      className: 'w-[70px]',
      cell: (r) => r.rawat_ppn || '-',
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
      key: 'rawat_ins_ref',
      header: 'Ins Ref (Rp)',
      align: 'right',
      className: 'w-[120px]',
      cell: (r) => fmtRp(r.rawat_ins_ref),
    },
    {
      key: 'rawat_ins_asst',
      header: 'Ins Asst (Rp)',
      align: 'right',
      className: 'w-[120px]',
      cell: (r) => fmtRp(r.rawat_ins_asst),
    },
    {
      key: 'rawat_aktif',
      header: 'Status',
      sortable: true,
      align: 'center',
      className: 'w-[90px]',
      cell: (r) => {
        const aktif = r.rawat_aktif === 'Aktif'
        return (
          <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${aktif ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>
            {r.rawat_aktif || '-'}
          </span>
        )
      },
    },
  ]

  return (
    <div className="p-4 h-full flex flex-col">

      <PageHeader
        breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Perawatan' }]}
        title="Master Perawatan"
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
        {canCreate && (
          <Button
            style={{ zoom: '90%' }}
            size="sm"
            onClick={() => { setEditId(null); setShowAdd(true) }}
            icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
          >
            Add Data
          </Button>
        )}

        {canDelete && selectedIds.size > 0 && (
          <>
            <ToolbarDivider />
            <Button
              style={{ zoom: '90%' }}
              size="sm"
              variant="danger"
              onClick={() => setConfirmDelete(true)}
              icon={<Trash2 className="w-3.5 h-3.5" />}
            >
              Hapus ({selectedIds.size})
            </Button>
          </>
        )}

        {/* Pemisah sebelum filter hanya perlu bila ada tombol tulis di kirinya */}
        {canCreate && <ToolbarDivider />}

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
          placeholder="Kode / nama / group / jenis..."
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
        <DataTable<PerawatanRow>
          columns={columns}
          data={rows}
          rowKey={(r) => r.rawat_id}
          loading={loading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage="Tidak ada data perawatan ditemukan"
          stickyHeader
          className="border-t-0 rounded-none"
        />
      </div>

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
        title="Hapus Perawatan"
        message={<>Yakin ingin menghapus <strong>{selectedIds.size} perawatan</strong> yang dipilih? Data harga dan konsumsi terkait juga akan dihapus.</>}
        confirmText="Ya, Hapus"
        variant="danger"
        loading={deleting}
      />

      <AddPerawatanModal
        open={showAdd}
        onClose={() => { setShowAdd(false); setEditId(null) }}
        onSaved={() => fetchData(1, search, selectedCabang, limit, filterStatus)}
        editId={editId}
        cabangKode={selectedCabang}
        canSave={editId ? canUpdate : canCreate}
      />

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="Perawatan"
      />
    </div>
  )
}
