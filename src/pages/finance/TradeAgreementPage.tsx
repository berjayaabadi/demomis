import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, History, CalendarPlus, X, ChevronDown, CalendarClock, Check, Cake } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import { DatePicker } from '@/components/ui/date-picker'
import { type Cabang } from '@/components/ui/cabang-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePagePerm } from '@/hooks/usePagePerm'

type TaType = 'Birthday Discount'
type Role = 'Produk' | 'Perawatan' | 'Paket'
type ValueType = 'Percentage' | 'Nominal'

interface TaRow {
  ta_id:         string
  ta_no:         string
  ta_name:       string
  ta_type:       TaType
  ta_value_type: ValueType
  ta_value:      string
  ta_used_once:  string   // 'Y' | 'N'
  ta_all_cabang_forever: string   // 'Y' | 'N'
  ta_status:     string
  ta_alldiskon_ref?: string | number | null
  alldiskon_nama?:   string | null
  item_count:    string
  cabang_count:  string
}

// Item preview (read-only) — dari Simple Discount yang di-reference.
interface RefItem {
  tait_produk:        string
  tait_role:          Role
  item_nama:          string | null
  adiskonit_discount: string | number
  adiskonit_disc_mode: string
}

// Opsi Simple Discount utk dropdown pemilih.
interface SimpleDiscOpt { adiskon_id: string; adiskon_no: string; adiskon_name: string; item_count: string | number }

interface ApiResponse { success: boolean; total: number; results: TaRow[] }
interface CabangDetailRow { tac_id: string; tac_cabang: string; cabang_nama: string | null; tac_datefrom: string | null; tac_dateto: string | null; lama_hari: string | null }
interface ClaimRow {
  tacl_id: string; ta_no: string; ta_name: string; tacl_cust_no: string; tacl_cust_nama: string | null
  tacl_tahun: string; tacl_cabang: string | null; cabang_nama: string | null; tacl_pos_no: string | null; tacl_datecreated: string | null
}

const TYPE_OPTS = [{ value: 'Birthday Discount', label: 'Birthday Discount' }]

const EMPTY_MASTER = { ta_id: '', ta_name: '', ta_type: 'Birthday Discount' as TaType, ta_value_type: 'Percentage' as ValueType, ta_value: '0', ta_used_once: 'Y', ta_all_cabang_forever: 'Y', ta_status: 'Aktif', ta_alldiskon_ref: '' }

export default function TradeAgreementPage() {
  // Hak akses halaman ini (RCUDS) — tombol aksi disembunyikan bila tak berhak.
  const { canCreate, canUpdate, canDelete } = usePagePerm()
  const [data, setData]   = useState<TaRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: TaRow } | null>(null)

  // Master form
  const [formOpen, setFormOpen]     = useState(false)
  const [master, setMaster]         = useState(EMPTY_MASTER)
  const [formSaving, setFormSaving] = useState(false)
  // Simple Discount yang di-reference: daftar opsi + preview item terpilih.
  const [simpleDiscOpts, setSimpleDiscOpts] = useState<SimpleDiscOpt[]>([])
  const [refItems, setRefItems]     = useState<RefItem[]>([])
  const [refItemsLoading, setRefItemsLoading] = useState(false)

  const [cabOpen, setCabOpen] = useState(false)
  const [fCabang, setFCabang] = useState('ALL')
  const [fFrom, setFFrom]     = useState('')
  const [fTo, setFTo]         = useState('')
  const [fPubSaving, setFPubSaving] = useState(false)
  const [fCabRows, setFCabRows]     = useState<CabangDetailRow[]>([])
  const [fCabLoading, setFCabLoading] = useState(false)
  const [editCabId, setEditCabId] = useState<string | null>(null)
  const [editFrom, setEditFrom]   = useState('')
  const [editTo, setEditTo]       = useState('')
  const [editSaving, setEditSaving] = useState(false)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [pubOpen, setPubOpen]       = useState(false)
  const [pubRow, setPubRow]         = useState<TaRow | null>(null)
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [pubCabang, setPubCabang]   = useState('ALL')
  const [pubFrom, setPubFrom]       = useState('')
  const [pubTo, setPubTo]           = useState('')
  const [pubSaving, setPubSaving]   = useState(false)
  const [cabangRows, setCabangRows] = useState<CabangDetailRow[]>([])
  const [cabangLoading, setCabangLoading] = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<TaRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // Log Klaim (monitoring — customer mana yang sudah pakai Birthday Discount)
  const [claimOpen, setClaimOpen] = useState(false)
  const [claimRows, setClaimRows] = useState<ClaimRow[]>([])
  const [claimLoading, setClaimLoading] = useState(false)
  const [claimSearch, setClaimSearch] = useState('')

  const tableContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h)
      setLimit((prev) => { if (prev === rows) return prev; setPage(1); return rows })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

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

  useEffect(() => {
    apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
      .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL'))).catch(() => {})
  }, [])

  const fetchData = useCallback(async (pg: number, q: string, lim: number, srt: { field: string; dir: SortDir } | null = null) => {
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (q) body.query = q
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<ApiResponse>(API.tradeAgreementList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchData(page, search, limit, sort) }, [fetchData, page, search, limit, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setPage(1) }

  function resetFormGroups() {
    setCabOpen(false)
    setFCabang('ALL'); setFFrom(''); setFTo(''); setFCabRows([])
    setEditCabId(null); setEditFrom(''); setEditTo('')
  }
  // Simple Discount yang sedang di-edit (bisa saja sudah nonaktif/di luar filter) —
  // dipertahankan di dropdown supaya labelnya tetap tampil, bukan raw id.
  const [editingSimpleDiscOpt, setEditingSimpleDiscOpt] = useState<SimpleDiscOpt | null>(null)
  const simpleDiscOptsForForm = useMemo(() => {
    if (!editingSimpleDiscOpt) return simpleDiscOpts
    if (simpleDiscOpts.some((s) => s.adiskon_id === editingSimpleDiscOpt.adiskon_id)) return simpleDiscOpts
    return [...simpleDiscOpts, editingSimpleDiscOpt]
  }, [simpleDiscOpts, editingSimpleDiscOpt])

  // Muat daftar Simple Discount aktif (sumber item & diskon) — dipanggil ulang
  // setiap modal Add/Edit dibuka supaya tidak stale (mis. Simple Discount baru
  // dibuat/diaktifkan setelah halaman ini pertama kali dimuat).
  const loadSimpleDiscOpts = useCallback(() => {
    apiFetch<{ success: boolean; results: SimpleDiscOpt[] }>(API.allDiskonList, {
      method: 'POST', body: toFormBody({ start: '0', limit: '500', type: 'Simple Discount', status: 'Aktif' }),
    })
      .then((r) => { if (r.success) setSimpleDiscOpts(r.results ?? []) })
      .catch(() => {})
  }, [])

  useEffect(() => { loadSimpleDiscOpts() }, [loadSimpleDiscOpts])

  // Muat preview item (read-only) dari Simple Discount yang di-reference.
  const loadRefItems = useCallback((refId: string) => {
    if (!refId || refId === '0') { setRefItems([]); return }
    setRefItemsLoading(true)
    apiFetch<{ success: boolean; items: RefItem[] }>(`${API.allDiskonDetail}?id=${refId}`, { cache: 'no-store' })
      .then((r) => { setRefItems(r.success ? (r.items ?? []) : []) })
      .catch(() => setRefItems([]))
      .finally(() => setRefItemsLoading(false))
  }, [])

  function openAdd() {
    setMaster(EMPTY_MASTER)
    setRefItems([])
    setEditingSimpleDiscOpt(null)
    setAuditRow(null)
    resetFormGroups()
    setFormOpen(true)
    loadSimpleDiscOpts()
  }

  async function openEdit(row: TaRow) {
    setCtxMenu(null)
    const refId = String(row.ta_alldiskon_ref ?? '')
    setMaster({
      ta_id: row.ta_id, ta_name: row.ta_name, ta_type: row.ta_type,
      ta_value_type: row.ta_value_type || 'Percentage', ta_value: row.ta_value || '0',
      ta_used_once: row.ta_used_once || 'Y',
      ta_all_cabang_forever: row.ta_all_cabang_forever || 'N',
      ta_status: row.ta_status || 'Aktif',
      ta_alldiskon_ref: refId,
    })
    setEditingSimpleDiscOpt(
      refId && refId !== '0' ? { adiskon_id: refId, adiskon_no: '', adiskon_name: row.alldiskon_nama ?? refId, item_count: row.item_count ?? '' } : null,
    )
    setAuditRow(row)
    resetFormGroups()
    loadFormCabRows(row.ta_id)
    setFormOpen(true)
    loadSimpleDiscOpts()
    loadRefItems(refId)
  }

  // Ganti pilihan Simple Discount → muat preview item-nya.
  function changeAlldiskonRef(refId: string) {
    setMaster((m) => ({ ...m, ta_alldiskon_ref: refId }))
    loadRefItems(refId)
  }

  async function handleSave(opts?: { keepOpen?: boolean }): Promise<string | null> {
    if (!master.ta_name.trim()) { toast.error('Nama Trade Agreement wajib diisi.'); return null }
    // Pengecekan "All Diskon belum dipilih" tidak diblokir di frontend — backend
    // menangani: TA baru tanpa ref ditolak, saat edit ref lama dipertahankan.
    // Jadi edit (ubah status/deskripsi) tidak terhalang sama sekali.

    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; ta_id?: number | string }>(API.tradeAgreementSave, {
        method: 'POST',
        body: toFormBody({
          ta_id: master.ta_id, ta_name: master.ta_name.trim(), ta_type: master.ta_type,
          ta_alldiskon_ref: master.ta_alldiskon_ref,
          ta_used_once: master.ta_used_once,
          ta_all_cabang_forever: master.ta_all_cabang_forever, ta_status: master.ta_status,
        }),
      })
      if (r.success) {
        const newId = String(r.ta_id ?? master.ta_id)
        if (!master.ta_id && newId) setMaster((m) => ({ ...m, ta_id: newId }))
        fetchData(page, search, limit, sort)
        if (opts?.keepOpen) { toast.success(r.message); return newId }
        toast.success(r.message); setFormOpen(false)
        return newId
      }
      toast.error(r.message)
      return null
    } catch { toast.error('Gagal menyimpan Trade Agreement.'); return null }
    finally { setFormSaving(false) }
  }

  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }
  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.tradeAgreementDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) { toast.success(r.message); setSelectedIds(new Set()); fetchData(page, search, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menghapus data.') }
    finally { setDeleting(false); setDeleteConfirm(false) }
  }

  function openPublish(row: TaRow) {
    setPubRow(row); setPubCabang('ALL'); setPubFrom(''); setPubTo(''); setPubOpen(true); setCtxMenu(null)
    loadCabangRows(row.ta_id)
  }
  async function loadCabangRows(id: string) {
    setCabangLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; cabang: CabangDetailRow[] }>(`${API.tradeAgreementDetail}?id=${id}`, { cache: 'no-store' })
      if (r.success) setCabangRows(r.cabang ?? [])
    } catch { /* ignore */ } finally { setCabangLoading(false) }
  }
  async function handlePublish() {
    if (!canCreate) return
    if (!pubRow) return
    if (!pubFrom || !pubTo) { toast.error('Periode (dari & sampai) wajib diisi.'); return }
    if (pubFrom > pubTo) { toast.error('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    setPubSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.tradeAgreementPublish, {
        method: 'POST', body: toFormBody({ ta_id: pubRow.ta_id, cabang: pubCabang, date_from: pubFrom, date_to: pubTo }),
      })
      if (r.success) { toast.success(r.message); loadCabangRows(pubRow.ta_id); fetchData(page, search, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal publish.') }
    finally { setPubSaving(false) }
  }
  async function deleteCabangRow(id: string) {
    if (!canCreate) return
    if (!pubRow) return
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.tradeAgreementDeleteCabang, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify([id]) }),
      })
      if (r.success) { toast.success(r.message); loadCabangRows(pubRow.ta_id); fetchData(page, search, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menghapus periode cabang.') }
  }

  async function loadFormCabRows(id: string) {
    setFCabLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; cabang: CabangDetailRow[] }>(`${API.tradeAgreementDetail}?id=${id}`, { cache: 'no-store' })
      if (r.success) setFCabRows(r.cabang ?? [])
    } catch { /* ignore */ } finally { setFCabLoading(false) }
  }
  async function handleFormPublish() {
    if (!canUpdate) return
    if (!fFrom || !fTo) { toast.error('Periode (dari & sampai) wajib diisi.'); return }
    if (fFrom > fTo) { toast.error('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    let id = master.ta_id
    if (!id) {
      const savedId = await handleSave({ keepOpen: true })
      if (!savedId) return
      id = savedId
    }
    setFPubSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.tradeAgreementPublish, {
        method: 'POST', body: toFormBody({ ta_id: id, cabang: fCabang, date_from: fFrom, date_to: fTo }),
      })
      if (r.success) { toast.success(r.message); setFFrom(''); setFTo(''); loadFormCabRows(id); fetchData(page, search, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal publish.') }
    finally { setFPubSaving(false) }
  }
  async function handleFormDeleteCab(id: string) {
    if (!canUpdate) return
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.tradeAgreementDeleteCabang, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify([id]) }),
      })
      if (r.success) { toast.success(r.message); if (master.ta_id) loadFormCabRows(master.ta_id); fetchData(page, search, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menghapus periode cabang.') }
  }
  function startEditCab(c: CabangDetailRow) {
    setEditCabId(c.tac_id)
    setEditFrom((c.tac_datefrom ?? '').slice(0, 10))
    setEditTo((c.tac_dateto ?? '').slice(0, 10))
  }
  function cancelEditCab() { setEditCabId(null); setEditFrom(''); setEditTo('') }
  async function saveEditCab() {
    if (!canUpdate) return
    if (!editCabId) return
    if (!editFrom || !editTo) { toast.error('Periode (dari & sampai) wajib diisi.'); return }
    if (editFrom > editTo) { toast.error('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    setEditSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.tradeAgreementUpdateCabangDates, {
        method: 'POST', body: toFormBody({ tac_id: editCabId, date_from: editFrom, date_to: editTo }),
      })
      if (r.success) { toast.success(r.message); cancelEditCab(); if (master.ta_id) loadFormCabRows(master.ta_id); fetchData(page, search, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal memperbarui periode.') }
    finally { setEditSaving(false) }
  }

  async function openClaimLog() {
    setClaimOpen(true)
    setClaimLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: ClaimRow[] }>(`${API.tradeAgreementClaimLog}?limit=100${claimSearch ? `&query=${encodeURIComponent(claimSearch)}` : ''}`)
      if (r.success) setClaimRows(r.results ?? [])
    } catch { toast.error('Gagal memuat log klaim.') }
    finally { setClaimLoading(false) }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  function toggleSelectAll() {
    if (selectedIds.size === data.length && data.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(data.map((r) => r.ta_id)))
  }
  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Trade Agreement' }]} title="Trade Agreement" />

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>New</Button>
        )}
        {canDelete && (
          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }}>
            Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
        )}
        <ToolbarDivider />
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari no / nama..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<Cake className="w-3.5 h-3.5 text-pink-500" />} onClick={openClaimLog}>
          <span className="hidden sm:inline">Log Klaim</span>
        </ToolbarGhostButton>
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      <p className="text-[11px] text-gray-400 my-1.5">
        Trade Agreement <strong>selalu otomatis ter-apply</strong> di POS di atas semua diskon lain (All Diskon, Price Group) — tidak perlu dipilih manual oleh kasir. Berlaku bila bulan lahir customer = bulan transaksi, dan hanya bisa diklaim <strong>1x per tahun</strong> per customer.
      </p>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<TaRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.ta_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            // Semua isi menu ini butuh hak tulis — tanpa satu pun, menu akan kosong,
            // jadi lebih baik tidak dimunculkan sama sekali.
            if (!canUpdate && !canCreate && !canDelete) return
            const menuW = 200, menuH = 130
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.ta_id === r.ta_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.ta_id) ? 'bg-blue-50' : undefined}
          columns={[
            {
              key: '_check',
              header: (<input type="checkbox" checked={allSelected} ref={(el) => { if (el) el.indeterminate = someSelected }} onChange={toggleSelectAll} className="cursor-pointer" />),
              className: 'w-[36px]', align: 'center',
              cell: (r) => (<input type="checkbox" checked={selectedIds.has(r.ta_id)} onChange={() => toggleSelect(r.ta_id)} onClick={(e) => e.stopPropagation()} className="cursor-pointer" />),
            },
            {
              key: 'ta_no', header: 'No', sortable: true, className: 'w-[120px]',
              cell: (r) => (<button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left" onClick={() => openEdit(r)}>{r.ta_no}</button>),
            },
            { key: 'ta_name', header: 'Nama', cell: (r) => <span className="text-gray-700 truncate">{r.ta_name}</span> },
            {
              key: 'ta_type', header: 'Tipe', className: 'w-[150px]',
              cell: (r) => <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-pink-50 text-pink-700 inline-flex items-center gap-1"><Cake className="w-3 h-3" />{r.ta_type}</span>,
            },
            {
              key: 'alldiskon_nama', header: 'Simple Discount', className: 'w-[180px]',
              cell: (r) => r.alldiskon_nama
                ? <span className="text-gray-600 truncate">{r.alldiskon_nama}</span>
                : <span className="text-gray-300">—</span>,
            },
            {
              key: 'ta_used_once', header: 'Used Once', className: 'w-[100px]', align: 'center',
              cell: (r) => r.ta_used_once === 'N'
                ? <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-500">Berkali-kali</span>
                : <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-700">1x/tahun</span>,
            },
            { key: 'item_count', header: 'Item', className: 'w-[70px]', align: 'center', cell: (r) => <span className="tabular-nums text-gray-600">{r.item_count}</span> },
            {
              key: 'cabang_count', header: 'Cabang', className: 'w-[110px]', align: 'center',
              cell: (r) => r.ta_all_cabang_forever === 'Y'
                ? <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700">Semua · Selamanya</span>
                : Number(r.cabang_count) > 0
                  ? <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-teal-50 text-teal-700 tabular-nums">{r.cabang_count}</span>
                  : <span className="text-gray-300">—</span>,
            },
            {
              key: 'ta_status', header: 'Status', className: 'w-[100px]',
              cell: (r) => (<span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.ta_status === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{r.ta_status}</span>),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage} onRefresh={() => fetchData(page, search, limit, sort)} />

      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[200px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            {canUpdate && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openEdit(ctxMenu.row)}>
                <Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit
              </button>
            )}
            {/* Publish = menambah baris cabang/periode baru, jadi diikat ke hak Create. */}
            {canCreate && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openPublish(ctxMenu.row)}>
                <CalendarPlus className="w-3.5 h-3.5 text-teal-600" /> Publish Cabang &amp; Periode
              </button>
            )}
            {canDelete && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left" onClick={() => promptDelete([ctxMenu.row.ta_id])}>
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            )}
          </div>
        </>
      )}

      {/* ── Add / Edit Modal ── */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={master.ta_id ? 'Edit Trade Agreement' : 'Tambah Trade Agreement'}
        width={820}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            {/* Modal ini dipakai utk TAMBAH (butuh C) & EDIT (butuh U) —
                syaratnya menyesuaikan mode, bukan satu hak saja. */}
            <Button variant="primary" size="sm" onClick={() => handleSave()}
              disabled={formSaving || !(master.ta_id ? canUpdate : canCreate)}
              title={(master.ta_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${master.ta_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}</Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nama <span className="text-red-500">*</span></label>
              <Input value={master.ta_name} onChange={(e) => setMaster((m) => ({ ...m, ta_name: e.target.value }))} placeholder="Contoh: Birthday Discount 2026" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tipe</label>
              <SmallSelect value={master.ta_type} onChange={(v) => setMaster((m) => ({ ...m, ta_type: v as TaType }))} options={TYPE_OPTS} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">All Diskon (Simple Discount) — sumber item &amp; diskon <span className="text-red-500">*</span></label>
            <SmallSelect value={master.ta_alldiskon_ref}
              onChange={changeAlldiskonRef}
              options={[{ value: '', label: '— Pilih Simple Discount —' },
                ...simpleDiscOptsForForm.map((s) => ({ value: String(s.adiskon_id), label: s.adiskon_no ? `[${s.adiskon_no}] ${s.adiskon_name} (${s.item_count} item)` : s.adiskon_name }))]} />
            <p className="text-[11px] text-gray-400 mt-1">Item yang didiskon &amp; besar diskon per item diambil dari Simple Discount ini — tidak diinput satu per satu lagi.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
              <SmallSelect value={master.ta_status} onChange={(v) => setMaster((m) => ({ ...m, ta_status: v }))}
                options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Used Once</label>
              <label className="h-9 flex items-center gap-2 px-3 border border-gray-300 rounded text-sm cursor-pointer hover:border-brand-400 transition-colors">
                <input type="checkbox" checked={master.ta_used_once === 'Y'}
                  onChange={(e) => setMaster((m) => ({ ...m, ta_used_once: e.target.checked ? 'Y' : 'N' }))}
                  className="cursor-pointer" />
                <span className="text-gray-600 text-[12px]">{master.ta_used_once === 'Y' ? '1x per tahun' : 'Berkali-kali'}</span>
              </label>
            </div>
          </div>

          <label className="flex items-center gap-2 px-3 py-2 border border-gray-200 rounded-lg cursor-pointer hover:border-brand-400 transition-colors bg-teal-50/40">
            <input type="checkbox" checked={master.ta_all_cabang_forever === 'Y'}
              onChange={(e) => setMaster((m) => ({ ...m, ta_all_cabang_forever: e.target.checked ? 'Y' : 'N' }))}
              className="cursor-pointer" />
            <span className="text-[12px] text-gray-700">
              <strong>Berlaku Selamanya di Semua Cabang</strong>
              <span className="block text-[11px] text-gray-500 font-normal">
                {master.ta_all_cabang_forever === 'Y'
                  ? 'Aktif otomatis di semua cabang, tanpa perlu di-publish dan tidak pernah expire.'
                  : 'Perlu di-publish manual ke cabang & periode tertentu (lihat bagian di bawah), seperti All Diskon.'}
              </span>
            </span>
          </label>

          <p className="text-[11px] text-gray-400 -mb-2 bg-pink-50/60 rounded px-2 py-1.5">
            Berlaku otomatis untuk customer yang <strong>bulan lahirnya</strong> sama dengan bulan transaksi, hanya untuk item di bawah.{' '}
            {master.ta_used_once === 'Y'
              ? <>Customer yang sudah pernah pakai diskon ini tahun berjalan (<strong>di cabang manapun</strong>) tidak bisa kena diskon ini lagi.</>
              : <>Tidak ada batasan — customer yang sama boleh kena diskon ini <strong>berkali-kali</strong> sepanjang tahun berjalan.</>}
          </p>

          {/* Preview item dari Simple Discount yang di-reference (read-only) */}
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <div className="w-full bg-gray-50/70 px-3 py-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-600">
                Item &amp; Diskon (dari Simple Discount)
                <span className="ml-1 text-[10px] font-normal text-gray-400">({refItems.length})</span>
              </span>
            </div>
            {refItems.length > 0 && (
              <div className="px-3 py-1.5 flex items-center gap-2 bg-gray-50/40 border-t border-gray-100 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                <span className="w-[110px] shrink-0">Kategori</span>
                <span className="flex-1 min-w-0">Item</span>
                <span className="w-[110px] shrink-0 text-right">Diskon</span>
              </div>
            )}
            <div className="max-h-[320px] overflow-auto divide-y divide-gray-100">
              {refItemsLoading && <div className="py-6 text-center text-[12px] text-gray-400">Memuat item...</div>}
              {!refItemsLoading && refItems.length === 0 && (
                <div className="py-6 text-center text-[12px] text-gray-400">
                  {master.ta_alldiskon_ref ? 'Simple Discount ini tidak punya item.' : 'Pilih Simple Discount di atas untuk melihat item & diskonnya.'}
                </div>
              )}
              {!refItemsLoading && refItems.map((it, i) => (
                <div key={i} className="px-3 py-2 flex items-center gap-2 text-[13px]">
                  <span className="w-[110px] shrink-0">
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600">{it.tait_role}</span>
                  </span>
                  <span className="flex-1 min-w-0 text-gray-700 truncate">
                    <span className="font-mono text-gray-400 text-[11px]">{it.tait_produk}</span> {it.item_nama ?? ''}
                  </span>
                  <span className="w-[110px] shrink-0 text-right tabular-nums font-medium text-pink-600">
                    {it.adiskonit_disc_mode === 'Rupiah'
                      ? `Rp ${new Intl.NumberFormat('id-ID').format(Number(it.adiskonit_discount) || 0)}`
                      : `${Number(it.adiskonit_discount) || 0}%`}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Periode & Cabang Aktif — hanya relevan bila TIDAK "Berlaku Selamanya di Semua Cabang" */}
          {master.ta_all_cabang_forever === 'N' && (
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <button type="button" onClick={() => setCabOpen((v) => !v)}
              className="w-full bg-gray-50/70 px-3 py-2 flex items-center justify-between hover:bg-gray-100/70 transition-colors">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                <ChevronDown className={cn('w-3.5 h-3.5 text-gray-400 transition-transform', !cabOpen && '-rotate-90')} />
                <CalendarClock className="w-3.5 h-3.5 text-teal-600" />
                Periode &amp; Cabang Aktif
                <span className="ml-1 text-[10px] font-normal text-gray-400">({fCabRows.length})</span>
              </span>
              <span className="text-[10px] font-normal text-gray-400">Berlaku di POS hanya pada cabang &amp; periode ini</span>
            </button>

            {cabOpen && (
              <div className="px-3 py-3 flex flex-col gap-3 border-t border-gray-100">
                {!master.ta_id && (
                  <p className="text-[11px] text-amber-600 bg-amber-50 rounded px-2 py-1.5">
                    Trade Agreement akan otomatis disimpan lebih dulu saat Anda menambah periode.
                  </p>
                )}
                <div className="grid grid-cols-4 gap-2 items-end">
                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">Cabang</label>
                    <SmallSelect value={fCabang} onChange={setFCabang}
                      options={[{ value: 'ALL', label: 'Semua Cabang' }, ...cabangList.map((c) => ({ value: c.cabang_kode, label: `${c.cabang_kode} — ${c.cabang_nama}` }))]} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">Dari <span className="text-red-500">*</span></label>
                    <DatePicker value={fFrom} onChange={setFFrom} placeholder="dd-mm-yyyy" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">Sampai <span className="text-red-500">*</span></label>
                    <DatePicker value={fTo} onChange={setFTo} placeholder="dd-mm-yyyy" />
                  </div>
                  {canUpdate && (
                    <Button variant="primary" size="sm" onClick={handleFormPublish} disabled={fPubSaving || formSaving}>
                      {fPubSaving ? '...' : 'Tambah'}
                    </Button>
                  )}
                </div>

                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="w-full text-[12px]">
                    <thead className="bg-gray-50/70">
                      <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                        <th className="px-3 py-1.5 font-semibold">Cabang</th>
                        <th className="px-3 py-1.5 font-semibold w-[150px]">Dari</th>
                        <th className="px-3 py-1.5 font-semibold w-[150px]">Sampai</th>
                        <th className="px-3 py-1.5 font-semibold w-[55px] text-center">Hari</th>
                        <th className="px-3 py-1.5 font-semibold w-[70px] text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {fCabLoading && <tr><td colSpan={5} className="py-4 text-center text-gray-400">Memuat...</td></tr>}
                      {!fCabLoading && fCabRows.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-gray-400">Belum ada periode/cabang aktif.</td></tr>}
                      {fCabRows.map((c) => {
                        const editing = editCabId === c.tac_id
                        return (
                          <tr key={c.tac_id} className={editing ? 'bg-brand-50/40' : undefined}>
                            <td className="px-3 py-1.5 text-gray-700"><span className="font-mono">{c.tac_cabang}</span>{c.cabang_nama && <span className="text-gray-400"> · {c.cabang_nama}</span>}</td>
                            {editing ? (
                              <>
                                <td className="px-2 py-1.5"><DatePicker value={editFrom} onChange={setEditFrom} placeholder="dd-mm-yyyy" /></td>
                                <td className="px-2 py-1.5"><DatePicker value={editTo} onChange={setEditTo} placeholder="dd-mm-yyyy" /></td>
                                <td className="px-3 py-1.5 text-center tabular-nums text-gray-400">—</td>
                                <td className="px-2 py-1.5">
                                  <div className="flex items-center justify-center gap-1">
                                    {canUpdate && (
                                      <button type="button" disabled={editSaving} className="p-1 text-emerald-600 hover:text-emerald-700 disabled:opacity-50" onClick={saveEditCab} title="Simpan"><Check className="w-3.5 h-3.5" /></button>
                                    )}
                                    {/* Batal tidak mengubah data, jadi tidak perlu hak akses. */}
                                    <button type="button" disabled={editSaving} className="p-1 text-gray-400 hover:text-gray-600 disabled:opacity-50" onClick={cancelEditCab} title="Batal"><X className="w-3.5 h-3.5" /></button>
                                  </div>
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(c.tac_datefrom)}</td>
                                <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(c.tac_dateto)}</td>
                                <td className="px-3 py-1.5 text-center tabular-nums text-gray-600">{c.lama_hari || '-'}</td>
                                <td className="px-2 py-1.5">
                                  <div className="flex items-center justify-center gap-1">
                                    {/* Baris ini bagian dari data lama yang sedang diubah,
                                        jadi tambah/hapus periodenya ikut hak Update. */}
                                    {canUpdate && (
                                      <>
                                        <button type="button" className="p-1 text-gray-400 hover:text-brand-600" onClick={() => startEditCab(c)} title="Edit periode"><Pencil className="w-3.5 h-3.5" /></button>
                                        <button type="button" className="p-1 text-gray-400 hover:text-red-500" onClick={() => handleFormDeleteCab(c.tac_id)} title="Hapus"><Trash2 className="w-3.5 h-3.5" /></button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          )}
        </div>
      </Modal>

      {/* ── Publish Cabang & Periode ── */}
      <Modal
        open={pubOpen}
        onClose={() => setPubOpen(false)}
        title={pubRow ? `Publish — [${pubRow.ta_no}] ${pubRow.ta_name}` : 'Publish'}
        width={620}
        centered
        bodyPadding
        footer={<div className="flex justify-end gap-2 px-5 py-3"><Button variant="ghost" size="sm" onClick={() => setPubOpen(false)}>Tutup</Button></div>}
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div className="grid grid-cols-4 gap-2 items-end">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Cabang</label>
              <SmallSelect value={pubCabang} onChange={setPubCabang}
                options={[{ value: 'ALL', label: 'Semua Cabang' }, ...cabangList.map((c) => ({ value: c.cabang_kode, label: `${c.cabang_kode} — ${c.cabang_nama}` }))]} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Dari <span className="text-red-500">*</span></label>
              <DatePicker value={pubFrom} onChange={setPubFrom} placeholder="dd-mm-yyyy" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Sampai <span className="text-red-500">*</span></label>
              <DatePicker value={pubTo} onChange={setPubTo} placeholder="dd-mm-yyyy" />
            </div>
            {canCreate && (
              <Button variant="primary" size="sm" onClick={handlePublish} disabled={pubSaving}>{pubSaving ? '...' : 'Publish'}</Button>
            )}
          </div>

          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <table className="w-full text-[12px]">
              <thead className="bg-gray-50/70">
                <tr className="text-left text-gray-600">
                  <th className="px-3 py-1.5 font-medium">Cabang</th>
                  <th className="px-3 py-1.5 font-medium w-[110px]">Dari</th>
                  <th className="px-3 py-1.5 font-medium w-[110px]">Sampai</th>
                  <th className="px-3 py-1.5 font-medium w-[70px] text-center">Hari</th>
                  <th className="px-3 py-1.5 font-medium w-[50px]" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {cabangLoading && <tr><td colSpan={5} className="py-4 text-center text-gray-400">Memuat...</td></tr>}
                {!cabangLoading && cabangRows.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-gray-400">Belum dipublish ke cabang manapun.</td></tr>}
                {cabangRows.map((c) => (
                  <tr key={c.tac_id}>
                    <td className="px-3 py-1.5 text-gray-700"><span className="font-mono">{c.tac_cabang}</span>{c.cabang_nama && <span className="text-gray-400"> · {c.cabang_nama}</span>}</td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(c.tac_datefrom)}</td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(c.tac_dateto)}</td>
                    <td className="px-3 py-1.5 text-center tabular-nums text-gray-600">{c.lama_hari || '-'}</td>
                    <td className="px-3 py-1.5 text-center">
                      {/* Batal-publish adalah kebalikan dari aksi Publish di modal ini,
                          jadi mengikuti hak Create yang sama, bukan Delete master. */}
                      {canCreate && (
                        <button type="button" className="p-1 text-gray-400 hover:text-red-500" onClick={() => deleteCabangRow(c.tac_id)} title="Hapus"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      {/* ── Log Klaim ── */}
      <Modal
        open={claimOpen}
        onClose={() => setClaimOpen(false)}
        title="Log Klaim Birthday Discount"
        width={800}
        centered
        bodyPadding
        footer={<div className="flex justify-end gap-2 px-5 py-3"><Button variant="ghost" size="sm" onClick={() => setClaimOpen(false)}>Tutup</Button></div>}
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <div className="flex gap-2">
            <Input value={claimSearch} onChange={(e) => setClaimSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && openClaimLog()} placeholder="Cari nama / no customer / no transaksi..." />
            <Button variant="outline" size="sm" onClick={openClaimLog}>Cari</Button>
          </div>
          <div className="border border-gray-200 rounded-lg overflow-hidden max-h-[440px] overflow-y-auto">
            <table className="w-full text-[12px]">
              <thead className="bg-gray-50/70 sticky top-0">
                <tr className="text-left text-gray-600">
                  <th className="px-3 py-1.5 font-medium">Customer</th>
                  <th className="px-3 py-1.5 font-medium">Trade Agreement</th>
                  <th className="px-3 py-1.5 font-medium w-[70px] text-center">Tahun</th>
                  <th className="px-3 py-1.5 font-medium w-[100px]">Cabang</th>
                  <th className="px-3 py-1.5 font-medium w-[110px]">No Transaksi</th>
                  <th className="px-3 py-1.5 font-medium w-[140px]">Tanggal Klaim</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {claimLoading && <tr><td colSpan={6} className="py-6 text-center text-gray-400">Memuat...</td></tr>}
                {!claimLoading && claimRows.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-400">Belum ada klaim.</td></tr>}
                {claimRows.map((c) => (
                  <tr key={c.tacl_id}>
                    <td className="px-3 py-1.5 text-gray-700">{c.tacl_cust_nama || '-'}<span className="text-gray-400 text-[10px] block">{c.tacl_cust_no}</span></td>
                    <td className="px-3 py-1.5 text-gray-600"><span className="font-mono text-[11px]">{c.ta_no}</span> {c.ta_name}</td>
                    <td className="px-3 py-1.5 text-center tabular-nums text-gray-600">{c.tacl_tahun}</td>
                    <td className="px-3 py-1.5 text-gray-600">{c.tacl_cabang || '-'}{c.cabang_nama && <span className="text-gray-400"> · {c.cabang_nama}</span>}</td>
                    <td className="px-3 py-1.5 font-mono text-gray-600">{c.tacl_pos_no || '-'}</td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600">{c.tacl_datecreated ? formatDate(c.tacl_datecreated) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Trade Agreement"
        message={`Yakin ingin menghapus ${deleteIds.length} Trade Agreement? Item & periode cabangnya ikut terhapus.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Trade Agreement"
          refLabel={auditRow.ta_no}
          endpoint={`${API.tradeAgreementAuditTrail}?id=${auditRow.ta_id}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="TradeAgreement" />
    </div>
  )
}
