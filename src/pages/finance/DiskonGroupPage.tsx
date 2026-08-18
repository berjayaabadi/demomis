import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, History, Star, X, Loader2, ArrowRightLeft, Copy } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { usePagePerm } from '@/hooks/usePagePerm'

// ─── Diskon Group ("rumah diskon") ───────────────────────────────────────────
// Wadah yang menaungi banyak All Diskon (Simple/Quantity/Mix&Match). Tiap All
// Diskon di-assign ke satu Group (dari halaman All Diskon). Group punya status
// Aktif/Tidak Aktif dan flag Default — HANYA SATU boleh default sekaligus.
// Default = starting point resolver POS; kasir tetap bisa pilih/ganti Group
// lain secara manual di POS.

interface GroupRow {
  dgroup_id:         string
  dgroup_kode:        string
  dgroup_cabang:      string
  cabang_nama:        string | null
  dgroup_nama:        string
  dgroup_keterangan:  string | null
  dgroup_status:      'Aktif' | 'Tidak Aktif'
  dgroup_is_default:  string | number
  diskon_count:       string
}

interface DiskonMember {
  adiskon_id:       string
  adiskon_no:       string
  adiskon_name:     string
  adiskon_type:     string
  adiskon_priority: string
  adiskon_status:   string
  item_count:       string
}

interface DiskonItemDetail {
  adiskonit_id:        string
  adiskonit_produk:    string
  adiskonit_role:      'Produk' | 'Perawatan' | 'Paket'
  adiskonit_qty:       string
  adiskonit_lines:     'Header' | 'Lines'
  adiskonit_discount:  string
  adiskonit_lineheader:string | null
  item_nama:           string | null
}

interface DiskonDetailMaster {
  adiskon_id:   string
  adiskon_no:   string
  adiskon_name: string
  adiskon_type: string
  adiskon_priority: string
  adiskon_status:   string
  event_name:   string | null
  dgroup_kode:  string | null
  dgroup_nama:  string | null
}

interface DiskonSearchRow {
  value:         string  // adiskon_id
  adiskon_no:    string
  adiskon_name:  string
  adiskon_type:  string
  adiskon_status:string
  adiskon_group: string | null
  dgroup_kode:   string | null
  dgroup_nama:   string | null
}

interface ApiResponse { success: boolean; total: number; results: GroupRow[] }

const EMPTY_FORM = { dgroup_id: '', dgroup_cabang: '', dgroup_nama: '', dgroup_keterangan: '', dgroup_status: 'Aktif', dgroup_is_default: false }

const typeBadge: Record<string, string> = {
  'Simple Discount':   'bg-blue-50 text-blue-700',
  'Quantity Discount': 'bg-amber-50 text-amber-700',
  'Mix and Match':     'bg-purple-50 text-purple-700',
}

export default function DiskonGroupPage() {
  // Hak akses halaman ini (RCUDS) — tombol aksi disembunyikan bila tak berhak.
  const { canCreate, canUpdate, canDelete } = usePagePerm()
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [data, setData]   = useState<GroupRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  // Copy Group ke cabang lain — bisa lebih dari satu sekaligus.
  const [copyOpen, setCopyOpen]       = useState(false)
  const [copyRows, setCopyRows]       = useState<GroupRow[]>([])
  const [copyDest, setCopyDest]       = useState('')
  const [copyConfirm, setCopyConfirm] = useState(false)
  const [copying, setCopying]         = useState(false)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: GroupRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [form, setForm]             = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)
  const [members, setMembers]       = useState<DiskonMember[]>([])
  const [membersLoading, setMembersLoading] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null) // adiskon_id sedang di-remove (disable tombolnya)
  // Remove massal anggota group: adiskon_id yang tercentang + status proses.
  const [memberChecked, setMemberChecked]   = useState<Set<string>>(new Set())
  const [memberBulkBusy, setMemberBulkBusy] = useState(false)

  // Detail All Diskon (dibuka dari klik kolom "No" di tabel Anggota)
  const [detailOpen, setDetailOpen]       = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailMaster, setDetailMaster]   = useState<DiskonDetailMaster | null>(null)
  const [detailItems, setDetailItems]     = useState<DiskonItemDetail[]>([])

  // Assign/Tambah All Diskon ke group — modal picker terpisah, dibuka dari dalam modal Edit.
  const [assignOpen, setAssignOpen]         = useState(false)
  const [assignQuery, setAssignQuery]       = useState('')
  const [assignOptions, setAssignOptions]   = useState<DiskonSearchRow[]>([])
  const [assignLoading, setAssignLoading]   = useState(false)
  const [assignSavingId, setAssignSavingId] = useState<string | null>(null)
  // Assign massal: adiskon_id yang tercentang di modal + status proses.
  const [assignChecked, setAssignChecked]   = useState<Set<string>>(new Set())
  const [assignBulkBusy, setAssignBulkBusy] = useState(false)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<GroupRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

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

  const fetchData = useCallback(async (pg: number, q: string, status: string, lim: number, cabang: string, srt: { field: string; dir: SortDir } | null) => {
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (q) body.query = q
      if (status) body.status = status
      if (cabang) body.cabang = cabang
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<ApiResponse>(API.diskonGroupList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { if (selectedCabang) fetchData(page, search, statusFilter, limit, selectedCabang, sort) }, [fetchData, page, search, statusFilter, limit, selectedCabang, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setStatusFilter(''); setPage(1) }

  function openAdd() {
    setForm({ ...EMPTY_FORM, dgroup_cabang: selectedCabang })
    setMembers([])
    setAuditRow(null)
    setFormOpen(true)
  }

  async function openEdit(row: GroupRow) {
    setCtxMenu(null)
    setForm({
      dgroup_id: row.dgroup_id, dgroup_cabang: row.dgroup_cabang, dgroup_nama: row.dgroup_nama, dgroup_keterangan: row.dgroup_keterangan ?? '',
      dgroup_status: row.dgroup_status, dgroup_is_default: Number(row.dgroup_is_default) === 1,
    })
    setAuditRow(row)
    setFormOpen(true)
    loadMembers(row.dgroup_id)
  }

  async function loadMembers(id: string) {
    setMembersLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; diskon_list: DiskonMember[] }>(`${API.diskonGroupDetail}?id=${id}`, { cache: 'no-store' })
      if (r.success) { setMembers(r.diskon_list ?? []); setMemberChecked(new Set()) }
    } catch { /* ignore */ } finally { setMembersLoading(false) }
  }

  // ── Assign / Tambah All Diskon ke group ini ──
  function openAssign() {
    setAssignQuery(''); setAssignOptions([]); setAssignChecked(new Set()); setAssignOpen(true)
    searchAssignable('')
  }
  function searchAssignable(q: string) {
    setAssignLoading(true)
    const params = new URLSearchParams({ query: q, exclude_group: form.dgroup_id || '0' })
    apiFetch<{ success: boolean; results: DiskonSearchRow[] }>(`${API.diskonGroupDiskonSearch}?${params.toString()}`)
      .then((r) => {
        if (!r.success) return
        const rows = r.results ?? []
        setAssignOptions(rows)
        // Buang centang yang diskonnya tidak lagi ada di hasil pencarian —
        // supaya "Assign Terpilih" tidak menghitung baris yang tak terlihat.
        const ids = new Set(rows.map((x) => x.value))
        setAssignChecked((prev) => new Set([...prev].filter((v) => ids.has(v))))
      })
      .catch(() => {})
      .finally(() => setAssignLoading(false))
  }
  async function handleAssign(diskon: DiskonSearchRow) {
    if (!canUpdate) return
    if (!form.dgroup_id) return
    setAssignSavingId(diskon.value)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.diskonGroupAssignDiskon, {
        method: 'POST', body: toFormBody({ adiskon_id: diskon.value, dgroup_id: form.dgroup_id }),
      })
      if (r.success) {
        toast.success(r.message)
        loadMembers(form.dgroup_id)
        fetchData(page, search, statusFilter, limit, selectedCabang, sort)
        searchAssignable(assignQuery) // refresh picker (diskon ini akan hilang dr daftar)
      } else toast.error(r.message)
    } catch { toast.error('Gagal assign diskon.') }
    finally { setAssignSavingId(null) }
  }

  // ── Assign MASSAL: semua diskon yang tercentang sekaligus ──
  // Dikirim satu per satu (endpoint assign menerima 1 diskon per request), tapi
  // hasilnya dirangkum jadi satu notifikasi & satu kali refresh.
  async function handleAssignBulk() {
    if (!canUpdate) return
    if (!form.dgroup_id || assignChecked.size === 0) return
    const targets = assignOptions.filter((d) => assignChecked.has(d.value))
    if (targets.length === 0) return
    setAssignBulkBusy(true)
    let ok = 0
    const gagal: string[] = []
    try {
      for (const d of targets) {
        try {
          const r = await apiFetch<{ success: boolean; message: string }>(API.diskonGroupAssignDiskon, {
            method: 'POST', body: toFormBody({ adiskon_id: d.value, dgroup_id: form.dgroup_id }),
          })
          if (r.success) ok++; else gagal.push(d.adiskon_no)
        } catch { gagal.push(d.adiskon_no) }
      }
      if (ok > 0) toast.success(`${ok} diskon di-assign ke group.`)
      if (gagal.length > 0) toast.error(`Gagal assign: ${gagal.join(', ')}`)
      setAssignChecked(new Set())
      loadMembers(form.dgroup_id)
      fetchData(page, search, statusFilter, limit, selectedCabang, sort)
      searchAssignable(assignQuery)
    } finally { setAssignBulkBusy(false) }
  }

  // ── Remove/lepas anggota dari group ini ──
  async function handleRemove(member: DiskonMember) {
    if (!canUpdate) return
    setRemovingId(member.adiskon_id)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.diskonGroupAssignDiskon, {
        method: 'POST', body: toFormBody({ adiskon_id: member.adiskon_id, dgroup_id: '0' }),
      })
      if (r.success) {
        toast.success(`[${member.adiskon_no}] ${member.adiskon_name} dilepas dari group.`)
        if (form.dgroup_id) loadMembers(form.dgroup_id)
        fetchData(page, search, statusFilter, limit, selectedCabang, sort)
      } else toast.error(r.message)
    } catch { toast.error('Gagal melepas diskon.') }
    finally { setRemovingId(null) }
  }

  // ── Remove MASSAL: lepas semua anggota yang tercentang sekaligus ──
  // Endpoint assign menerima 1 diskon per request (dgroup_id='0' = lepas), jadi
  // dikirim berurutan lalu dirangkum jadi satu notifikasi & satu kali refresh.
  async function handleRemoveBulk() {
    if (!canUpdate) return
    if (!form.dgroup_id || memberChecked.size === 0) return
    const targets = members.filter((m) => memberChecked.has(m.adiskon_id))
    if (targets.length === 0) return
    setMemberBulkBusy(true)
    let ok = 0
    const gagal: string[] = []
    try {
      for (const m of targets) {
        try {
          const r = await apiFetch<{ success: boolean; message: string }>(API.diskonGroupAssignDiskon, {
            method: 'POST', body: toFormBody({ adiskon_id: m.adiskon_id, dgroup_id: '0' }),
          })
          if (r.success) ok++; else gagal.push(m.adiskon_no)
        } catch { gagal.push(m.adiskon_no) }
      }
      if (ok > 0) toast.success(`${ok} diskon dilepas dari group.`)
      if (gagal.length > 0) toast.error(`Gagal melepas: ${gagal.join(', ')}`)
      setMemberChecked(new Set())
      loadMembers(form.dgroup_id)
      fetchData(page, search, statusFilter, limit, selectedCabang, sort)
    } finally { setMemberBulkBusy(false) }
  }

  // ── Detail All Diskon — dibuka dari klik kolom "No" di tabel Anggota ──
  async function openDetail(member: DiskonMember) {
    setDetailOpen(true)
    setDetailLoading(true)
    setDetailMaster(null)
    setDetailItems([])
    try {
      const r = await apiFetch<{ success: boolean; master: DiskonDetailMaster; items: DiskonItemDetail[] }>(
        `${API.allDiskonDetail}?id=${member.adiskon_id}`
      )
      if (r.success) { setDetailMaster(r.master); setDetailItems(r.items ?? []) }
      else toast.error('Gagal memuat detail diskon.')
    } catch { toast.error('Tidak dapat terhubung ke server.') }
    finally { setDetailLoading(false) }
  }

  async function handleSave() {
    if (!form.dgroup_nama.trim()) { toast.error('Nama group diskon wajib diisi.'); return }
    if (!form.dgroup_cabang) { toast.error('Cabang wajib dipilih.'); return }
    if (form.dgroup_is_default && form.dgroup_status !== 'Aktif') {
      toast.error('Group Tidak Aktif tidak bisa dijadikan Default.'); return
    }
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.diskonGroupSave, {
        method: 'POST',
        body: toFormBody({
          dgroup_id: form.dgroup_id, dgroup_cabang: form.dgroup_cabang, dgroup_nama: form.dgroup_nama.trim(), dgroup_keterangan: form.dgroup_keterangan,
          dgroup_status: form.dgroup_status, dgroup_is_default: form.dgroup_is_default ? '1' : '0',
        }),
      })
      if (r.success) { toast.success(r.message); setFormOpen(false); fetchData(page, search, statusFilter, limit, selectedCabang, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menyimpan group diskon.') }
    finally { setFormSaving(false) }
  }

  async function handleSetDefault(row: GroupRow) {
    if (!canUpdate) return
    setCtxMenu(null)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.diskonGroupSetDefault, {
        method: 'POST', body: toFormBody({ dgroup_id: row.dgroup_id }),
      })
      if (r.success) { toast.success(r.message); fetchData(page, search, statusFilter, limit, selectedCabang, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal set default.') }
  }

  // ── Copy Group (+ anggota All Diskon-nya) ke cabang lain — bisa multiple ──
  function openCopy(rows: GroupRow[]) {
    setCtxMenu(null)
    setCopyRows(rows)
    setCopyDest('')
    setCopyOpen(true)
  }
  function promptCopy() {
    if (!copyDest) { toast.error('Cabang tujuan wajib dipilih.'); return }
    setCopyConfirm(true)
  }
  async function handleCopy() {
    if (!canCreate) return
    if (copyRows.length === 0) return
    setCopying(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.diskonGroupCopyToBranch, {
        method: 'POST', body: toFormBody({ dgroup_ids: JSON.stringify(copyRows.map((row) => row.dgroup_id)), dest_cabang: copyDest }),
      })
      if (r.success) {
        toast.success(r.message)
        setCopyConfirm(false); setCopyOpen(false); setSelectedIds(new Set())
        if (copyDest === selectedCabang) fetchData(page, search, statusFilter, limit, selectedCabang, sort)
      } else toast.error(r.message)
    } catch { toast.error('Gagal menyalin price group.') }
    finally { setCopying(false) }
  }

  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }
  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.diskonGroupDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) { toast.success(r.message); setSelectedIds(new Set()); fetchData(page, search, statusFilter, limit, selectedCabang, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menghapus data.') }
    finally { setDeleting(false); setDeleteConfirm(false) }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  function toggleSelectAll() {
    if (selectedIds.size === data.length && data.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(data.map((r) => r.dgroup_id)))
  }
  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length
  // Copy ke Cabang Lain (navbar): aktif bila ada minimal 1 baris dicentang.
  const selectedRows = data.filter((r) => selectedIds.has(r.dgroup_id))

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Price Group' }]}
        title="Price Group"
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
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>New</Button>
        )}
        {canDelete && (
          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }}>
            Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
        )}
        {/* Copy membuat price group BARU di cabang lain, jadi butuh hak Create. */}
        {canCreate && (
          <Button size="sm" variant="outline" icon={<Copy className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedRows.length === 0} onClick={() => openCopy(selectedRows)} style={{ zoom: '90%' }}
            title={selectedRows.length === 0 ? 'Centang minimal 1 price group untuk menyalin ke cabang lain' : undefined}>
            Copy ke Cabang Lain{selectedRows.length > 0 ? ` (${selectedRows.length})` : ''}
          </Button>
        )}
        <ToolbarDivider />
        <div style={{ zoom: '90%' }} className="w-[150px]">
          <SmallSelect value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1) }}
            options={[{ value: '', label: 'Semua Status' }, { value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]} />
        </div>
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari kode / nama price group..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<GroupRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.dgroup_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 200, menuH = 170
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.dgroup_id === r.dgroup_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.dgroup_id) ? 'bg-blue-50' : undefined}
          columns={[
            {
              key: '_check',
              header: (<input type="checkbox" checked={allSelected} ref={(el) => { if (el) el.indeterminate = someSelected }} onChange={toggleSelectAll} className="cursor-pointer" />),
              className: 'w-[36px]', align: 'center',
              cell: (r) => (<input type="checkbox" checked={selectedIds.has(r.dgroup_id)} onChange={() => toggleSelect(r.dgroup_id)} onClick={(e) => e.stopPropagation()} className="cursor-pointer" />),
            },
            {
              key: 'dgroup_kode', header: 'Kode', sortable: true, className: 'w-[130px]',
              cell: (r) => (<button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left" onClick={() => openEdit(r)}>{r.dgroup_kode}</button>),
            },
            {
              key: 'dgroup_cabang', header: 'Cabang', className: 'w-[110px]',
              cell: (r) => <span className="text-gray-600 truncate">{r.cabang_nama ? `${r.cabang_nama} (${r.dgroup_cabang})` : r.dgroup_cabang}</span>,
            },
            {
              key: 'dgroup_nama', header: 'Nama Group', cell: (r) => (
                <span className="flex items-center gap-1.5 text-gray-700 truncate">
                  {Number(r.dgroup_is_default) === 1 && <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 flex-shrink-0" />}
                  {r.dgroup_nama}
                </span>
              ),
            },
            { key: 'dgroup_keterangan', header: 'Keterangan', cell: (r) => <span className="text-gray-500 truncate">{r.dgroup_keterangan || '-'}</span> },
            { key: 'diskon_count', header: 'Jml Diskon', className: 'w-[100px]', align: 'center', cell: (r) => <span className="tabular-nums text-gray-600">{r.diskon_count}</span> },
            {
              key: 'dgroup_is_default', header: 'Default', className: 'w-[90px]', align: 'center',
              cell: (r) => Number(r.dgroup_is_default) === 1
                ? <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700">Default</span>
                : <span className="text-gray-300">—</span>,
            },
            {
              key: 'dgroup_status', header: 'Status', className: 'w-[100px]',
              cell: (r) => (<span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.dgroup_status === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{r.dgroup_status}</span>),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage} onRefresh={() => fetchData(page, search, statusFilter, limit, selectedCabang, sort)} />

      {/* Context menu */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[200px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openEdit(ctxMenu.row)}>
              <Pencil className="w-3.5 h-3.5 text-gray-500" /> {canUpdate ? 'Edit' : 'Lihat Detail'}
            </button>
            {canUpdate && Number(ctxMenu.row.dgroup_is_default) !== 1 && (
              <button
                className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left',
                  ctxMenu.row.dgroup_status === 'Aktif' ? 'hover:bg-amber-50 text-amber-700' : 'text-gray-300 cursor-not-allowed')}
                disabled={ctxMenu.row.dgroup_status !== 'Aktif'}
                onClick={() => handleSetDefault(ctxMenu.row)}
              >
                <Star className="w-3.5 h-3.5" /> Jadikan Default
              </button>
            )}
            {canDelete && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left" onClick={() => promptDelete([ctxMenu.row.dgroup_id])}>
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
        title={form.dgroup_id ? 'Edit Price Group' : 'Tambah Price Group'}
        // 860: cukup lebar agar tabel Anggota All Diskon (checkbox + 6 kolom)
        // muat tanpa scroll horizontal.
        width={860}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            {/* Modal ini dipakai utk TAMBAH (butuh C) & EDIT (butuh U) —
                syaratnya menyesuaikan mode, bukan satu hak saja. */}
            <Button variant="primary" size="sm" onClick={handleSave}
              disabled={formSaving || !(form.dgroup_id ? canUpdate : canCreate)}
              title={(form.dgroup_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${form.dgroup_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}</Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Cabang <span className="text-red-500">*</span></label>
            <SmallSelect
              value={form.dgroup_cabang}
              onChange={(v) => setForm((f) => ({ ...f, dgroup_cabang: v }))}
              options={cabangList.map((c) => ({ value: c.cabang_kode, label: `${c.cabang_nama} - ${c.cabang_kode}` }))}
              disabled={!!form.dgroup_id}
            />
            {form.dgroup_id && (
              <p className="text-[11px] text-gray-400 mt-1">Cabang tidak bisa diubah setelah group dibuat — gunakan "Copy ke Cabang Lain" untuk menyalin ke cabang lain.</p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Nama Price Group <span className="text-red-500">*</span></label>
            <Input value={form.dgroup_nama} onChange={(e) => setForm((f) => ({ ...f, dgroup_nama: e.target.value }))} placeholder="Contoh: Promo Lebaran, Diskon Reguler" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <Input value={form.dgroup_keterangan} onChange={(e) => setForm((f) => ({ ...f, dgroup_keterangan: e.target.value }))} placeholder="Opsional" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
              <SmallSelect
                value={form.dgroup_status}
                onChange={(v) => setForm((f) => ({ ...f, dgroup_status: v, dgroup_is_default: v === 'Aktif' ? f.dgroup_is_default : false }))}
                options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Jadikan Default</label>
              <button
                type="button"
                disabled={form.dgroup_status !== 'Aktif' || !(form.dgroup_id ? canUpdate : canCreate)}
                onClick={() => setForm((f) => ({ ...f, dgroup_is_default: !f.dgroup_is_default }))}
                className={cn(
                  'h-9 w-full px-3 rounded-md border text-[13px] font-medium flex items-center gap-1.5 transition-colors',
                  form.dgroup_status !== 'Aktif' ? 'border-gray-200 text-gray-300 cursor-not-allowed'
                    : form.dgroup_is_default ? 'border-amber-300 bg-amber-50 text-amber-700' : 'border-gray-300 text-gray-500 hover:border-amber-300'
                )}
              >
                <Star className={cn('w-3.5 h-3.5', form.dgroup_is_default && 'fill-amber-500 text-amber-500')} />
                {form.dgroup_is_default ? 'Ya, Default' : 'Bukan Default'}
              </button>
            </div>
          </div>
          <p className="text-[11px] text-gray-400 -mt-2">
            Hanya <strong>satu</strong> group boleh jadi Default. Saat penjualan di POS, skema diskon dari Group Default
            yang pertama kali diterapkan — kasir tetap bisa memilih/mengganti Group lain secara manual.
          </p>

          {/* Anggota All Diskon */}
          {form.dgroup_id && (
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <div className="bg-gray-50/70 px-3 py-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-600">
                  Anggota All Diskon <span className="font-normal text-gray-400">({members.length})</span>
                </span>
                {/* Assign/Remove mengubah isi price group yang SUDAH ada, jadi
                    diikat ke hak Update — bukan Create/Delete. */}
                <div className="flex items-center gap-1.5">
                  {canUpdate && memberChecked.size > 0 && (
                    <button
                      type="button"
                      onClick={handleRemoveBulk}
                      disabled={memberBulkBusy}
                      className="h-7 px-2.5 rounded-md border border-red-200 bg-red-50 text-red-600 text-[11px] font-medium hover:bg-red-100 disabled:opacity-50 inline-flex items-center gap-1"
                    >
                      {memberBulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                      Remove Terpilih ({memberChecked.size})
                    </button>
                  )}
                  {canUpdate && (
                    <button
                      type="button"
                      onClick={openAssign}
                      className="h-7 px-2.5 rounded-md border border-gray-300 bg-white text-[11px] font-medium text-gray-700 shadow-sm hover:bg-gray-50 inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Assign / Tambah
                    </button>
                  )}
                </div>
              </div>
              <div className="max-h-[240px] overflow-auto">
                <table className="w-full text-[12px]">
                  <thead className="bg-gray-50/40">
                    <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide [&>th]:whitespace-nowrap">
                      <th className="px-2 py-1.5 w-8 text-center">
                        <input
                          type="checkbox"
                          className="accent-brand-600 align-middle"
                          checked={members.length > 0 && memberChecked.size === members.length}
                          ref={(el) => { if (el) el.indeterminate = memberChecked.size > 0 && memberChecked.size < members.length }}
                          onChange={(e) => setMemberChecked(e.target.checked ? new Set(members.map((m) => m.adiskon_id)) : new Set())}
                          title="Pilih semua"
                        />
                      </th>
                      <th className="px-3 py-1.5 font-semibold w-[110px]">No</th>
                      {/* Nama Diskon dibiarkan melar (tanpa lebar tetap) supaya
                          menyerap sisa ruang & tidak memaksa kolom lain pecah baris. */}
                      <th className="px-3 py-1.5 font-semibold">Nama Diskon</th>
                      <th className="px-3 py-1.5 font-semibold w-[130px]">Tipe</th>
                      <th className="px-3 py-1.5 font-semibold text-center w-[60px]">Item</th>
                      <th className="px-3 py-1.5 font-semibold w-[90px]">Status</th>
                      <th className="px-3 py-1.5 font-semibold text-center w-[100px]">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {membersLoading && <tr><td colSpan={7} className="py-4 text-center text-gray-400">Memuat...</td></tr>}
                    {!membersLoading && members.length === 0 && <tr><td colSpan={7} className="py-4 text-center text-gray-400">Belum ada All Diskon di group ini.</td></tr>}
                    {members.map((m) => (
                      <tr key={m.adiskon_id} className={memberChecked.has(m.adiskon_id) ? 'bg-brand-50/40' : undefined}>
                        <td className="px-2 py-1.5 text-center">
                          <input
                            type="checkbox"
                            className="accent-brand-600 align-middle"
                            checked={memberChecked.has(m.adiskon_id)}
                            onChange={(e) => setMemberChecked((prev) => {
                              const n = new Set(prev)
                              e.target.checked ? n.add(m.adiskon_id) : n.delete(m.adiskon_id)
                              return n
                            })}
                          />
                        </td>
                        {/* whitespace-nowrap: tanpa ini "GVDISC-00001" & badge tipe
                            pecah 2 baris sehingga kolomnya terlihat tidak rata kiri. */}
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          <button type="button" onClick={() => openDetail(m)}
                            className="font-mono text-brand-600 hover:text-brand-800 hover:underline"
                            title="Lihat detail diskon ini">
                            {m.adiskon_no}
                          </button>
                        </td>
                        <td className="px-3 py-1.5 text-gray-700">{m.adiskon_name}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap"><span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${typeBadge[m.adiskon_type] ?? 'bg-gray-100 text-gray-600'}`}>{m.adiskon_type}</span></td>
                        <td className="px-3 py-1.5 text-center tabular-nums text-gray-600">{m.item_count}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap"><span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${m.adiskon_status === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{m.adiskon_status}</span></td>
                        <td className="px-3 py-1.5 text-center whitespace-nowrap">
                          {canUpdate ? (
                            <button
                              type="button"
                              onClick={() => handleRemove(m)}
                              disabled={removingId === m.adiskon_id}
                              className="h-6 px-2 rounded border border-red-200 text-red-600 text-[10px] font-medium hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1"
                              title="Lepas dari group"
                            >
                              {removingId === m.adiskon_id ? <Loader2 className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
                              Remove
                            </button>
                          ) : <span className="text-gray-300">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* ── Detail All Diskon (klik kolom No di tabel Anggota) ── */}
      <Modal open={detailOpen} onClose={() => setDetailOpen(false)}
        title={detailMaster ? `Detail Diskon — [${detailMaster.adiskon_no}] ${detailMaster.adiskon_name}` : 'Detail Diskon'}
        width={620} centered bodyPadding
        footer={<div className="flex justify-end w-full"><Button variant="ghost" size="sm" onClick={() => setDetailOpen(false)}>Tutup</Button></div>}
      >
        <div className="flex flex-col gap-3">
          {detailLoading && <p className="text-[12px] text-gray-400 text-center py-6">Memuat...</p>}
          {!detailLoading && detailMaster && (
            <>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px]">
                <div><span className="text-gray-400">Tipe</span><br />
                  <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium ${typeBadge[detailMaster.adiskon_type] ?? 'bg-gray-100 text-gray-600'}`}>{detailMaster.adiskon_type}</span>
                </div>
                <div><span className="text-gray-400">Status</span><br /><span className="text-gray-700">{detailMaster.adiskon_status}</span></div>
                <div><span className="text-gray-400">Event</span><br /><span className="text-gray-700">{detailMaster.event_name || '-'}</span></div>
                <div><span className="text-gray-400">Priority</span><br /><span className="text-gray-700">{detailMaster.adiskon_priority}</span></div>
              </div>

              {detailMaster.adiskon_type === 'Mix and Match' ? (
                (() => {
                  const headers = detailItems.filter(it => it.adiskonit_lines === 'Header')
                  const linesOf = (headerId: string) => detailItems.filter(it => it.adiskonit_lines === 'Lines' && it.adiskonit_lineheader === headerId)
                  return (
                    <div className="flex flex-col gap-3">
                      {headers.length === 0 && <p className="text-[12px] text-gray-400 text-center py-4">Belum ada item.</p>}
                      {headers.map(h => (
                        <div key={h.adiskonit_id} className="border border-gray-200 rounded-lg overflow-hidden">
                          <div className="bg-purple-50/60 px-3 py-1.5 flex items-center justify-between text-[12px]">
                            <span className="font-medium text-gray-700">
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-100 text-purple-700 mr-1.5">Header</span>
                              {h.adiskonit_produk} — {h.item_nama || '-'} <span className="text-gray-400">({h.adiskonit_role})</span>
                            </span>
                            <span className="text-gray-600">Qty {h.adiskonit_qty} · Disc {h.adiskonit_discount}%</span>
                          </div>
                          <table className="w-full text-[12px]">
                            <tbody className="divide-y divide-gray-100">
                              {linesOf(h.adiskonit_id).length === 0 && (
                                <tr><td colSpan={4} className="px-3 py-2 text-gray-400 text-center">Belum ada baris Lines.</td></tr>
                              )}
                              {linesOf(h.adiskonit_id).map(l => (
                                <tr key={l.adiskonit_id}>
                                  <td className="px-3 py-1.5 w-14"><span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600">Lines</span></td>
                                  <td className="px-3 py-1.5 text-gray-700">{l.adiskonit_produk} — {l.item_nama || '-'}</td>
                                  <td className="px-3 py-1.5 text-gray-500">{l.adiskonit_role}</td>
                                  <td className="px-3 py-1.5 text-right tabular-nums text-gray-700">{l.adiskonit_discount}%</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  )
                })()
              ) : (
                (() => {
                  // Qty hanya bermakna untuk Quantity Discount (= ambang qty).
                  // Simple Discount tidak punya ambang → kolomnya disembunyikan.
                  const showQty = detailMaster.adiskon_type === 'Quantity Discount'
                  return (
                    <div className="border border-gray-200 rounded-lg overflow-hidden">
                      <table className="w-full text-[12px]">
                        <thead className="bg-gray-50/70">
                          <tr className="text-left text-gray-600">
                            <th className="px-3 py-1.5 font-medium">Item</th>
                            <th className="px-3 py-1.5 font-medium">Role</th>
                            {showQty && <th className="px-3 py-1.5 font-medium text-center">Qty</th>}
                            <th className="px-3 py-1.5 font-medium text-right">Diskon</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {detailItems.length === 0 && (
                            <tr><td colSpan={showQty ? 4 : 3} className="py-4 text-center text-gray-400">Belum ada item.</td></tr>
                          )}
                          {detailItems.map(it => (
                            <tr key={it.adiskonit_id}>
                              <td className="px-3 py-1.5 text-gray-700">{it.adiskonit_produk} — {it.item_nama || '-'}</td>
                              <td className="px-3 py-1.5 text-gray-500">{it.adiskonit_role}</td>
                              {showQty && <td className="px-3 py-1.5 text-center tabular-nums text-gray-600">{it.adiskonit_qty}</td>}
                              <td className="px-3 py-1.5 text-right tabular-nums text-gray-700">{it.adiskonit_discount}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                })()
              )}
            </>
          )}
        </div>
      </Modal>

      {/* ── Assign Diskon ke Group Modal ── */}
      <Modal
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="Assign Diskon ke Group"
        width={520}
        centered
        bodyPadding
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <Input
            autoFocus
            value={assignQuery}
            onChange={(e) => { setAssignQuery(e.target.value); searchAssignable(e.target.value) }}
            placeholder="Cari kode / nama All Diskon..."
          />

          {/* Baris aksi massal: centang beberapa diskon lalu assign sekaligus.
              Tombol "Assign" per baris tetap ada untuk assign satu per satu. */}
          {!assignLoading && assignOptions.length > 0 && (
            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-[12px] text-gray-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="accent-brand-600"
                  checked={assignChecked.size > 0 && assignChecked.size === assignOptions.length}
                  ref={(el) => { if (el) el.indeterminate = assignChecked.size > 0 && assignChecked.size < assignOptions.length }}
                  onChange={(e) => setAssignChecked(e.target.checked ? new Set(assignOptions.map((o) => o.value)) : new Set())}
                />
                Pilih semua ({assignOptions.length})
              </label>
              <Button
                size="sm"
                onClick={handleAssignBulk}
                disabled={assignChecked.size === 0 || assignBulkBusy}
                className="gap-1.5"
              >
                {assignBulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Assign Terpilih{assignChecked.size > 0 ? ` (${assignChecked.size})` : ''}
              </Button>
            </div>
          )}

          <div className="border border-gray-200 rounded-lg overflow-hidden max-h-[360px] overflow-y-auto">
            {assignLoading && <div className="py-6 text-center text-gray-400 text-sm">Memuat...</div>}
            {!assignLoading && assignOptions.length === 0 && (
              <div className="py-6 text-center text-gray-400 text-sm">Tidak ada All Diskon yang cocok.</div>
            )}
            {!assignLoading && assignOptions.map((d) => (
              <div key={d.value} className="flex items-center justify-between gap-3 px-3 py-2 border-b border-gray-100 last:border-b-0 hover:bg-gray-50">
                <input
                  type="checkbox"
                  className="accent-brand-600 flex-shrink-0"
                  checked={assignChecked.has(d.value)}
                  onChange={(e) => setAssignChecked((prev) => {
                    const n = new Set(prev)
                    e.target.checked ? n.add(d.value) : n.delete(d.value)
                    return n
                  })}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-gray-500">{d.adiskon_no}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${typeBadge[d.adiskon_type] ?? 'bg-gray-100 text-gray-600'}`}>{d.adiskon_type}</span>
                  </div>
                  <div className="text-[13px] text-gray-700 truncate">{d.adiskon_name}</div>
                  {d.dgroup_nama && (
                    <div className="flex items-center gap-1 text-[11px] text-amber-600 mt-0.5">
                      <ArrowRightLeft className="w-3 h-3" /> Sudah di group "{d.dgroup_nama}" — akan dipindah
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleAssign(d)}
                  disabled={assignSavingId === d.value}
                  className="h-7 px-2.5 rounded-md border border-brand-300 bg-brand-50 text-brand-700 text-[11px] font-medium hover:bg-brand-100 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1 flex-shrink-0"
                >
                  {assignSavingId === d.value ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                  Assign
                </button>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* ── Copy Group ke Cabang Lain ── */}
      <Modal
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        title="Copy Price Group ke Cabang Lain"
        width={520}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setCopyOpen(false)} disabled={copying}>Batal</Button>
            <Button variant="primary" size="sm" onClick={promptCopy} disabled={copying || !copyDest}>
              {copying ? 'Menyalin...' : 'Copy'}
            </Button>
          </div>
        }
      >
        {copyRows.length > 0 && (
          <div className="px-5 py-4 flex flex-col gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Group Sumber <span className="font-normal text-gray-400">({copyRows.length})</span>
              </label>
              <div className="max-h-[140px] overflow-y-auto rounded-md border border-gray-200 bg-gray-50 divide-y divide-gray-100">
                {copyRows.map((row) => (
                  <div key={row.dgroup_id} className="px-3 py-1.5 text-[13px] text-gray-700 truncate">
                    [{row.dgroup_kode}] {row.dgroup_nama} <span className="text-gray-400">({row.dgroup_cabang})</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Cabang Tujuan <span className="text-red-500">*</span></label>
              <SmallSelect
                value={copyDest}
                onChange={setCopyDest}
                options={cabangList
                  .filter((c) => !copyRows.some((row) => row.dgroup_cabang === c.cabang_kode))
                  .map((c) => ({ value: c.cabang_kode, label: `${c.cabang_nama} - ${c.cabang_kode}` }))}
                placeholder="— Pilih cabang tujuan —"
              />
            </div>
            <p className="text-[11px] text-gray-500">
              Group beserta anggota All Diskon-nya akan disalin sebagai record baru khusus cabang tujuan (nama group
              yang sudah ada di cabang tujuan akan dipakai ulang). Untuk tiap All Diskon anggota, hanya item
              (produk/perawatan/paket) yang <strong>tersedia (Sell)</strong> di cabang tujuan yang ikut disalin — diskon
              yang semua itemnya tidak tersedia di cabang tujuan akan dilewati. Diskon yang namanya sudah ada di group
              tujuan juga dilewati (tidak dobel). Flag Default <strong>tidak</strong> ikut disalin — set manual di cabang tujuan bila perlu.
            </p>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={copyConfirm}
        onClose={() => setCopyConfirm(false)}
        onConfirm={handleCopy}
        title="Copy Price Group"
        message={copyRows.length === 1
          ? `Yakin ingin menyalin price group "${copyRows[0]?.dgroup_nama}" beserta anggota All Diskon-nya ke cabang '${copyDest}'?`
          : `Yakin ingin menyalin ${copyRows.length} price group beserta anggota All Diskon-nya ke cabang '${copyDest}'?`}
        confirmText="Copy"
        loading={copying}
      />

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Price Group"
        message={`Yakin ingin menghapus ${deleteIds.length} price group? Group yang masih punya anggota All Diskon tidak akan terhapus.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Price Group"
          refLabel={auditRow.dgroup_kode}
          endpoint={`${API.diskonGroupAuditTrail}?id=${auditRow.dgroup_id}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="DiskonGroup" />
    </div>
  )
}
