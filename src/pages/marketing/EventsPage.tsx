import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Trash2, Send, History, Search, X, Tag } from 'lucide-react'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/date'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import { SelectSearch } from '@/components/ui/select-search'
import { useAllCabangList } from '@/components/ui/cabang-select'
import { usePermissions } from '@/context/PermissionContext'
import EventsAdvSearchModal, { type EventAdvParams, EMPTY_EVENT_ADV, hasEventAdv } from './EventsAdvSearchModal'
import RichTextEditor, { RichTextView } from '@/components/ui/rich-text-editor'
import { htmlToText, isHtmlEmpty } from '@/lib/sanitize-html'
import EventDiskonModal from './EventDiskonModal'

interface EventRow {
  event_id: string
  event_kode: string
  event_name: string
  event_keterangan: string | null
  event_status: string
  event_createdby: string
  event_datecreated: string
  event_updateby: string
  event_dateupdate: string
  creator_nama: string
  updater_nama: string
}

interface DetailRow {
  eventc_id: string
  eventc_master: string
  eventc_cabang: string
  eventc_datefrom: string
  eventc_dateto: string
  cabang_nama: string
  lama_event: string | number
}

interface ApiResponse {
  success: boolean
  total: string | number
  results: EventRow[]
}

interface DetailResponse {
  success: boolean
  total: string | number
  results: DetailRow[]
}

const PAGE_PATH = '/marketing/events'
const PAGE_LIMIT = 5
const DETAIL_LIMIT = 15
const STATUS_OPTIONS = ['Aktif', 'Tidak Aktif']

function fmt(v: string | null | undefined) {
  return v || '-'
}

// ── Add/Edit Modal ────────────────────────────────────────────────────────────
function EventModal({ open, onClose, onSaved, editRow, canSave }: {
  open: boolean; onClose: () => void; onSaved: () => void; editRow: EventRow | null
  /** false = mode baca saja; tombol Simpan disembunyikan & field dikunci. */
  canSave: boolean
}) {
  const [name, setName]       = useState('')
  const [kode, setKode]       = useState('')
  const [ket, setKet]         = useState('')
  const [status, setStatus]   = useState('Aktif')
  const [saving, setSaving]   = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [auditOpen, setAuditOpen] = useState(false)

  useEffect(() => {
    if (open) {
      setName(editRow?.event_name ?? '')
      setKode(editRow?.event_kode ?? '')
      setKet(editRow?.event_keterangan ?? '')
      setStatus(editRow?.event_status ?? 'Aktif')
    }
  }, [open, editRow])

  function handleKodeChange(val: string) {
    // Force uppercase, allow only A-Z and 0-9, max 8 chars
    setKode(val.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))
  }

  function handleSubmit() {
    if (!name.trim()) { toast.error('Nama event wajib diisi'); return }
    if (!kode.trim()) { toast.error('Kode event wajib diisi'); return }
    setConfirm(true)
  }

  async function handleConfirm() {
    setSaving(true)
    try {
      const body: Record<string, string> = {
        event_name: name.trim(), event_kode: kode,
        // Editor menyisakan markup hampa seperti "<p><br></p>" saat user
        // menghapus semua isi. Disimpan sebagai string kosong supaya kolom
        // Keterangan menampilkan "-", bukan baris kosong.
        event_keterangan: isHtmlEmpty(ket) ? '' : ket,
        event_status: status,
      }
      if (editRow) body.event_id = editRow.event_id
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.eventSave, {
        method: 'POST', body: toFormBody(body),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal menyimpan'); return }
      toast.success(res.msg ?? 'Data berhasil disimpan')
      setConfirm(false); onSaved()
    } catch { toast.error('Tidak dapat terhubung ke server') }
    finally { setSaving(false) }
  }

  return (
    <>
      <Modal open={open} onClose={onClose} title={editRow ? 'Edit Event' : 'Add Event'}
        width={560} centered zoom={1} maxHeight="90vh"
        headerActions={editRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onClose}>{canSave ? 'Batal' : 'Tutup'}</Button>
            {canSave && <Button variant="primary" onClick={handleSubmit} loading={saving}>Simpan</Button>}
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4" style={{ zoom: '90%' }}>
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-gray-700">Kode Event <span className="text-red-500">*</span></span>
            <input
              type="text"
              value={kode}
              onChange={(e) => handleKodeChange(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
              placeholder="Maks. 8 karakter (A-Z, 0-9)"
              maxLength={8}
              autoFocus
              readOnly={!canSave}
              className="h-9 px-3 border border-gray-300 rounded text-sm text-gray-800 outline-none focus:border-brand-400 bg-white font-mono tracking-widest uppercase read-only:bg-gray-50 read-only:text-gray-500"
            />
            <span className="text-[11px] text-gray-400">{kode.length}/8 karakter</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-gray-700">Nama Event <span className="text-red-500">*</span></span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
              placeholder="Masukkan nama event"
              readOnly={!canSave}
              className="h-9 px-3 border border-gray-300 rounded text-sm text-gray-800 outline-none focus:border-brand-400 bg-white read-only:bg-gray-50 read-only:text-gray-500"
            />
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-gray-700">Keterangan</span>
            <RichTextEditor
              value={ket}
              onChange={setKet}
              readOnly={!canSave}
              minHeight={150}
              placeholder="Catatan tambahan (opsional) — mis. syarat promo atau PIC"
            />
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-gray-700">Status</span>
            <Select
              className="h-9 px-3 border border-gray-300 rounded text-sm text-gray-800"
              value={status}
              options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
              onChange={setStatus}
              disabled={!canSave}
            />
          </label>
        </div>
      </Modal>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={handleConfirm}
        title={editRow ? 'Simpan Perubahan?' : 'Tambah Event Baru?'}
        message={editRow
          ? <>Perubahan pada event <span className="font-semibold">{name}</span> akan disimpan.</>
          : <>Event baru <span className="font-semibold">{name}</span> akan ditambahkan.</>}
        confirmText="Ya, Simpan" cancelText="Batal" variant="primary" loading={saving}
      />
      {editRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          refLabel={`[${editRow.event_kode}] ${editRow.event_name}`}
          endpoint={`${API.eventAuditTrail}?event_id=${encodeURIComponent(editRow.event_id)}`}
        />
      )}
    </>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function EventsPage() {
  const { canDo } = usePermissions()
  const canCreate = canDo(PAGE_PATH, 'C')
  const canUpdate = canDo(PAGE_PATH, 'U')
  const canDelete = canDo(PAGE_PATH, 'D')

  // ── Events table state
  const [rows, setRows]         = useState<EventRow[]>([])
  const [total, setTotal]       = useState(0)
  const [page, setPage]         = useState(1)
  const [loading, setLoading]   = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]     = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editRow, setEditRow]   = useState<EventRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)
  const [ketView, setKetView]     = useState<EventRow | null>(null)
  const [diskonOpen, setDiskonOpen] = useState(false)
  const [advOpen, setAdvOpen]     = useState(false)
  const [advParams, setAdvParams] = useState<EventAdvParams>(EMPTY_EVENT_ADV)
  const advActive = hasEventAdv(advParams)

  // ── Selected event for detail panel
  // Event "terpilih" untuk panel Participant / Publish / View Diskon diturunkan
  // dari CHECKBOX, bukan dari klik baris — satu sumber pemilihan saja supaya
  // tidak ada dua konsep "terpilih" yang bisa berbeda isi.
  //
  // Yang di-state hanya ID-nya (string). Kalau objek EventRow yang dijadikan
  // turunan, identitasnya berubah setiap render dan effect yang bergantung
  // padanya akan memuat ulang detail tanpa henti.
  const activeId    = selected.size === 1 ? [...selected][0] : ''
  const activeEvent = activeId ? rows.find((r) => r.event_id === activeId) ?? null : null

  // ── Detail (participant) table state
  const [detailRows, setDetailRows]   = useState<DetailRow[]>([])
  const [detailTotal, setDetailTotal] = useState(0)
  const [detailPage, setDetailPage]   = useState(1)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailSearchInput, setDetailSearchInput] = useState('')
  const [detailSearch, setDetailSearch]           = useState('')

  // ── Publish toolbar state
  const { allOptions: cabangAllOptions } = useAllCabangList()
  const [publishCabang, setPublishCabang] = useState<string>('ALL')
  const [publishDateFrom, setPublishDateFrom] = useState('')
  const [publishDateTo, setPublishDateTo]     = useState('')
  const [publishing, setPublishing]           = useState(false)
  const [publishConfirm, setPublishConfirm]   = useState(false)

  // ── Delete all detail state
  const [deleteAllDetailConfirm, setDeleteAllDetailConfirm] = useState(false)
  const [deletingAllDetail, setDeletingAllDetail]           = useState(false)

  // ── Detail context menu state
  const [ctxDetail, setCtxDetail] = useState<{ x: number; y: number; row: DetailRow } | null>(null)
  const ctxDetailRef = useRef<HTMLDivElement>(null)

  // ── Edit date modal state
  const [editDetailOpen, setEditDetailOpen]     = useState(false)
  const [editDetailRow, setEditDetailRow]       = useState<DetailRow | null>(null)
  const [editDetailFrom, setEditDetailFrom]     = useState('')
  const [editDetailTo, setEditDetailTo]         = useState('')
  const [savingDetail, setSavingDetail]         = useState(false)
  const [editDetailConfirm, setEditDetailConfirm] = useState(false)

  // ── Delete single/selected detail state
  const [deleteDetailConfirm, setDeleteDetailConfirm] = useState(false)
  const [deletingDetail, setDeletingDetail]           = useState(false)
  const [deleteDetailRow, setDeleteDetailRow]         = useState<DetailRow | null>(null)

  // ── Detail checkbox selection
  const [detailSelected, setDetailSelected] = useState<Set<string>>(new Set())

  // ── Fetch events
  const fetchData = useCallback(async (p: number, q: string, adv: EventAdvParams = EMPTY_EVENT_ADV) => {
    setLoading(true)
    try {
      const body: Record<string, string> = {
        query: q, start: String((p - 1) * PAGE_LIMIT), limit: String(PAGE_LIMIT),
      }
      // Hanya kirim filter yang terisi — field kosong berarti "semua".
      for (const [k, v] of Object.entries(adv)) if (v) body[k] = v

      const res = await apiFetch<ApiResponse>(API.eventGetdata, {
        method: 'POST',
        body: toFormBody(body),
      })
      setRows(res.results ?? [])
      setTotal(Number(res.total) || 0)
      setSelected(new Set())
    } catch { toast.error('Gagal memuat data events'); setRows([]); setTotal(0) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchData(page, search, advParams) }, [page, search, advParams, fetchData])

  // ── Fetch detail
  const fetchDetail = useCallback(async (eventId: string, p: number, q = '') => {
    setDetailLoading(true)
    try {
      const res = await apiFetch<DetailResponse>(API.eventGetDetail, {
        method: 'POST',
        body: toFormBody({ event_id: eventId, start: String((p - 1) * DETAIL_LIMIT), limit: String(DETAIL_LIMIT), query: q }),
      })
      setDetailRows(res.results ?? [])
      setDetailTotal(Number(res.total) || 0)
    } catch { toast.error('Gagal memuat detail event'); setDetailRows([]); setDetailTotal(0) }
    finally { setDetailLoading(false) }
  }, [])

  useEffect(() => {
    if (activeId) { setDetailPage(1); setDetailSearch(''); setDetailSearchInput(''); fetchDetail(activeId, 1, '') }
    else { setDetailRows([]); setDetailTotal(0) }
    setDetailSelected(new Set())
  }, [activeId, fetchDetail])

  useEffect(() => {
    if (activeId) fetchDetail(activeId, detailPage, detailSearch)
  }, [detailPage, detailSearch])

  function handlePublishClick() {
    if (!activeEvent) return
    if (!publishDateFrom || !publishDateTo) {
      toast.error('Date From dan Date To wajib diisi')
      return
    }
    setPublishConfirm(true)
  }

  async function handlePublishConfirm() {
    if (!activeEvent) return
    setPublishing(true)
    try {
      const body: Record<string, string> = {
        event_id: activeEvent.event_id,
        cabang: publishCabang,
        date_from: publishDateFrom,
        date_to: publishDateTo,
      }
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.eventPublish, {
        method: 'POST', body: toFormBody(body),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal publish'); return }
      toast.success(res.msg ?? 'Berhasil dipublish')
      setPublishConfirm(false)
      fetchDetail(activeEvent.event_id, detailPage, detailSearch)
    } catch { toast.error('Tidak dapat terhubung ke server') }
    finally { setPublishing(false) }
  }

  async function handleDeleteAllDetail() {
    if (!activeEvent) return
    setDeletingAllDetail(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.eventDeleteDetail, {
        method: 'POST', body: toFormBody({ event_id: activeEvent.event_id }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal menghapus'); return }
      toast.success(res.msg ?? 'Semua participant berhasil dihapus')
      setDeleteAllDetailConfirm(false)
      fetchDetail(activeEvent.event_id, detailPage, detailSearch)
    } catch { toast.error('Tidak dapat terhubung ke server') }
    finally { setDeletingAllDetail(false) }
  }

  // ── Close detail context menu on outside click
  useEffect(() => {
    if (!ctxDetail) return
    function handler(e: MouseEvent) {
      setTimeout(() => {
        if (ctxDetailRef.current && !ctxDetailRef.current.contains(e.target as Node)) {
          setCtxDetail(null)
        }
      }, 0)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [ctxDetail])

  function openEditDetail(row: DetailRow) {
    setEditDetailRow(row)
    setEditDetailFrom(row.eventc_datefrom?.slice(0, 10) ?? '')
    setEditDetailTo(row.eventc_dateto?.slice(0, 10) ?? '')
    setEditDetailOpen(true)
    setCtxDetail(null)
  }

  function openDeleteDetail(row: DetailRow) {
    setDeleteDetailRow(row)
    setDetailSelected(new Set())
    setDeleteDetailConfirm(true)
    setCtxDetail(null)
  }

  async function handleSaveDetailDates() {
    if (!editDetailRow) return
    if (!editDetailFrom || !editDetailTo) { toast.error('Date From dan Date To wajib diisi'); return }
    setSavingDetail(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.updateEventParticipantDates, {
        method: 'POST',
        body: toFormBody({ eventc_id: editDetailRow.eventc_id, date_from: editDetailFrom, date_to: editDetailTo }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal menyimpan'); return }
      toast.success(res.msg ?? 'Tanggal berhasil diperbarui')
      setEditDetailConfirm(false)
      setEditDetailOpen(false)
      if (activeEvent) fetchDetail(activeEvent.event_id, detailPage, detailSearch)
    } catch { toast.error('Tidak dapat terhubung ke server') }
    finally { setSavingDetail(false) }
  }

  async function handleDeleteDetail() {
    const ids = deleteDetailRow
      ? [deleteDetailRow.eventc_id]
      : [...detailSelected]
    if (ids.length === 0) return
    setDeletingDetail(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.multiDeleteEvent, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify(ids) }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal menghapus'); return }
      toast.success(res.msg ?? 'Data berhasil dihapus')
      setDeleteDetailConfirm(false)
      setDeleteDetailRow(null)
      setDetailSelected(new Set())
      if (activeEvent) fetchDetail(activeEvent.event_id, detailPage, detailSearch)
    } catch { toast.error('Tidak dapat terhubung ke server') }
    finally { setDeletingDetail(false) }
  }

  function handleSearch() { setPage(1); setSearch(searchInput) }
  function handleReset() {
    setSearchInput(''); setSearch(''); setAdvParams(EMPTY_EVENT_ADV); setPage(1)
  }

  // Checkbox helpers
  const allIds = rows.map((r) => r.event_id)
  const allChecked = allIds.length > 0 && allIds.every((id) => selected.has(id))
  const someChecked = allIds.some((id) => selected.has(id))

  function toggleAll() {
    if (allChecked) setSelected((s) => { const n = new Set(s); allIds.forEach((id) => n.delete(id)); return n })
    else setSelected((s) => { const n = new Set(s); allIds.forEach((id) => n.add(id)); return n })
  }
  function toggleOne(id: string) {
    setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.eventDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify([...selected].map(String)) }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal menghapus'); return }
      toast.success(`${selected.size} event berhasil dihapus`)
      setDeleteConfirm(false)
      // activeEvent turunan dari `selected`; fetchData() mengosongkan `selected`,
      // jadi panel Participant ikut bersih tanpa perlu direset manual.
      fetchData(page, search, advParams)
    } catch { toast.error('Tidak dapat terhubung ke server') }
    finally { setDeleting(false) }
  }

  const eventColumns: DataTableColumn<EventRow>[] = [
    // Checkbox selalu ada: ini satu-satunya cara memilih event, bukan hanya
    // untuk Delete. Panel Participant, Publish, dan View Diskon semuanya
    // bersumber dari sini.
    {
      key: '_check', align: 'center' as const,
      header: (
        <input type="checkbox" checked={allChecked}
          ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked }}
          onChange={toggleAll} className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
      cell: (r: EventRow) => (
        <input type="checkbox" checked={selected.has(r.event_id)}
          onChange={() => toggleOne(r.event_id)} onClick={(e) => e.stopPropagation()}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
    },
    {
      key: 'event_kode', header: 'Kode', sortable: true,
      cell: (r) => (
        <span className="font-mono font-semibold tracking-widest text-gray-700">{r.event_kode || '-'}</span>
      ),
    },
    {
      key: 'event_name', header: 'Name', sortable: true,
      cell: (r) => (
        <button onClick={(e) => { e.stopPropagation(); setEditRow(r); setModalOpen(true) }}
          className="text-brand-600 hover:underline font-medium text-left"
        >
          {r.event_name}
        </button>
      ),
    },
    {
      key: 'event_keterangan', header: 'Keterangan', sortable: true,
      // Keterangan berisi HTML dari rich text editor. Di tabel ditampilkan
      // sebagai TEKS POLOS satu baris (tag hanya jadi sampah visual di sel
      // sempit); format aslinya dilihat lewat modal.
      cell: (r) => {
        if (isHtmlEmpty(r.event_keterangan ?? '')) return <span className="text-gray-400">-</span>
        const text = htmlToText(r.event_keterangan ?? '')
        return (
          <button
            onClick={(e) => { e.stopPropagation(); setKetView(r) }}
            title="Klik untuk melihat keterangan lengkap"
            className="block max-w-[260px] truncate text-left text-gray-600 hover:text-brand-600 hover:underline"
          >
            {text}
          </button>
        )
      },
    },
    {
      key: 'event_status', header: 'Status', align: 'center', sortable: true,
      cell: (r) => (
        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
          r.event_status === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
        }`}>{fmt(r.event_status)}</span>
      ),
    },
    { key: 'event_datecreated', header: 'Date Created', sortable: true, cell: (r) => formatDateTime(r.event_datecreated) },
    { key: 'creator_nama',      header: 'Creator',      sortable: true, cell: (r) => fmt(r.creator_nama || r.event_createdby) },
    { key: 'updater_nama',      header: 'Updated By',   sortable: true, cell: (r) => fmt(r.updater_nama || r.event_updateby) },
    { key: 'event_dateupdate',  header: 'Date Updated', sortable: true, cell: (r) => formatDateTime(r.event_dateupdate) },
  ]

  const detailAllIds = detailRows.map((r) => r.eventc_id)
  const detailAllChecked = detailAllIds.length > 0 && detailAllIds.every((id) => detailSelected.has(id))
  const detailSomeChecked = detailAllIds.some((id) => detailSelected.has(id))

  function detailToggleAll() {
    if (detailAllChecked) setDetailSelected((s) => { const n = new Set(s); detailAllIds.forEach((id) => n.delete(id)); return n })
    else setDetailSelected((s) => { const n = new Set(s); detailAllIds.forEach((id) => n.add(id)); return n })
  }
  function detailToggleOne(id: string) {
    setDetailSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  const detailColumns: DataTableColumn<DetailRow>[] = [
    ...(canDelete ? [{
      key: '_check', align: 'center' as const,
      header: (
        <input type="checkbox" checked={detailAllChecked}
          ref={(el) => { if (el) el.indeterminate = detailSomeChecked && !detailAllChecked }}
          onChange={detailToggleAll} className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
      cell: (r: DetailRow) => (
        <input type="checkbox" checked={detailSelected.has(r.eventc_id)}
          onChange={() => detailToggleOne(r.eventc_id)} onClick={(e) => e.stopPropagation()}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
    }] : []),
    { key: 'cabang_nama',    header: 'Cabang',      sortable: true, cell: (r) => fmt(r.cabang_nama) },
    { key: 'eventc_datefrom', header: 'Date From',  sortable: true, cell: (r) => formatDate(r.eventc_datefrom) },
    { key: 'eventc_dateto',   header: 'Date To',    sortable: true, cell: (r) => formatDate(r.eventc_dateto) },
    { key: 'lama_event',      header: 'Lama Event', align: 'center', sortable: true, cell: (r) => r.lama_event ? `${r.lama_event} hari` : '-' },
  ]

  return (
    <div className="p-4 h-full flex flex-col gap-0 overflow-y-auto scrollbar-thin">

      {/* ── Page header ── */}
      <PageHeader
        breadcrumbs={[
          { label: 'Klinik', href: '#' },
          { label: 'Marketing', href: '#' },
          { label: 'Events' },
        ]}
        title="Events"
      />

      {/* ── Toolbar ── */}
      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={() => { setEditRow(null); setModalOpen(true) }} style={{ zoom: '90%' }}>
            Add Event
          </Button>
        )}
        {canDelete && (
          <ToolbarGhostButton icon={<Trash2 className="w-3.5 h-3.5 text-red-500" strokeWidth={2} />} disabled={selected.size === 0} onClick={() => { if (selected.size > 0) setDeleteConfirm(true) }}>Delete{selected.size > 0 ? ` (${selected.size})` : ''}</ToolbarGhostButton>
        )}
        {/* View Diskon — read-only, jadi cukup hak R (halaman ini sudah dijaga
            RequirePerm 'R'). Butuh TEPAT SATU event tercentang. */}
        <ToolbarGhostButton
          icon={<Tag className="w-3.5 h-3.5 text-emerald-600" />}
          onClick={() => { if (activeEvent) setDiskonOpen(true) }}
          disabled={!activeEvent}
          title={activeEvent
            ? `Lihat diskon yang di-assign ke "${activeEvent.event_name}"`
            : selected.size > 1
              ? 'Centang hanya satu event untuk melihat diskonnya.'
              : 'Centang salah satu event di tabel dulu untuk memilihnya.'}
        >
          View Diskon
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarSearch
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Nama / kode / keterangan / cabang..."
          title="Cari juga berdasarkan cabang: mis. ketik Thamrin untuk melihat semua event yang punya participant cabang Thamrin."
        />
        <ToolbarGhostButton
          icon={<Search className="w-3.5 h-3.5 text-gray-500" />}
          onClick={() => setAdvOpen(true)}
        >
          Adv Search
          {advActive && (
            <span className="ml-1 inline-flex items-center rounded-full bg-brand-100 px-1.5 text-[10px] font-semibold text-brand-700">
              aktif
            </span>
          )}
        </ToolbarGhostButton>
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>Reset</ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>Audit Trail</ToolbarGhostButton>
      </Toolbar>

      {/* ── Ringkasan filter aktif ──
          Filter Adv Search tidak terlihat di toolbar, jadi tanpa ringkasan ini
          hasil yang tersaring mudah disalahpahami sebagai "data hilang". */}
      {advActive && (
        <div className="mt-2 mb-1 flex flex-wrap items-center gap-1.5 text-[12px]">
          <span className="text-gray-500">Filter:</span>
          {advParams.cabang && (
            <span className="inline-flex items-center rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-blue-700">
              Cabang: {cabangAllOptions.find((c) => c.cabang_kode === advParams.cabang)?.cabang_nama ?? advParams.cabang}
            </span>
          )}
          {advParams.ongoing === '1' && (
            <span className="inline-flex items-center rounded bg-green-50 border border-green-200 px-1.5 py-0.5 text-green-700">
              Masih berjalan hari ini
            </span>
          )}
          {advParams.status && (
            <span className="inline-flex items-center rounded bg-gray-100 border border-gray-200 px-1.5 py-0.5 text-gray-700">
              Status: {advParams.status}
            </span>
          )}
          {advParams.kode && (
            <span className="inline-flex items-center rounded bg-gray-100 border border-gray-200 px-1.5 py-0.5 text-gray-700">
              Kode: {advParams.kode}
            </span>
          )}
          {advParams.nama && (
            <span className="inline-flex items-center rounded bg-gray-100 border border-gray-200 px-1.5 py-0.5 text-gray-700">
              Nama: {advParams.nama}
            </span>
          )}
          {advParams.keterangan && (
            <span className="inline-flex items-center rounded bg-gray-100 border border-gray-200 px-1.5 py-0.5 text-gray-700">
              Keterangan: {advParams.keterangan}
            </span>
          )}
          {(advParams.tgl_from || advParams.tgl_to) && (
            <span className="inline-flex items-center rounded bg-gray-100 border border-gray-200 px-1.5 py-0.5 text-gray-700">
              Periode: {advParams.tgl_from || '…'} s/d {advParams.tgl_to || '…'}
            </span>
          )}
          <button
            onClick={() => { setAdvParams(EMPTY_EVENT_ADV); setPage(1) }}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors"
          >
            <X className="w-3 h-3" /> Hapus filter
          </button>
        </div>
      )}

      {/* ── Events Table (fixed height) ── */}
      <div className="flex flex-col flex-shrink-0" style={{ height: 236 }}>
        <DataTable<EventRow>
          columns={eventColumns}
          data={rows}
          rowKey={(r) => r.event_id}
          loading={loading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage="Tidak ada data event ditemukan"
          stickyHeader
          className="border-t-0 rounded-none flex-1"
          rowClassName={(r) => selected.has(r.event_id) ? '!bg-brand-50' : undefined}
        />
        <Pagination page={page} total={total} limit={PAGE_LIMIT} loading={loading}
          onPageChange={setPage} onRefresh={() => fetchData(page, search, advParams)}
        />
      </div>

      {/* ── List Participant panel ── */}
      <div className="flex flex-col mt-3 flex-shrink-0 w-fit">
        {/* Panel header */}
        <div className="bg-[#2e3a4e] text-white text-[13px] font-semibold px-3 py-2 rounded-t flex items-center gap-2 flex-shrink-0">
          <span>List Participant</span>
          {activeEvent && (
            <span className="text-blue-200 font-normal">— {activeEvent.event_name}</span>
          )}
        </div>
        {/* Publish toolbar — row 1.
            Seluruh baris hanya dirender bila ada aksi yang bisa dipakai. Tanpa
            C maupun D, isinya kosong dan yang tersisa cuma bilah abu-abu. */}
        {(canCreate || canDelete) && (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-50 border-x border-b border-gray-200 flex-shrink-0" style={{ zoom: '108%' }}>
          {/* Cabang + rentang tanggal HANYA dipakai oleh Publish, jadi ikut
              disembunyikan tanpa hak Create. */}
          {canCreate && (
            <>
              <SelectSearch
                value={publishCabang}
                options={cabangAllOptions.map((c) => ({
                  value: c.cabang_kode,
                  label: c.cabang_nama,
                  code: c.cabang_kode === 'ALL' ? undefined : c.cabang_kode,
                }))}
                onChange={setPublishCabang}
                placeholder="Semua Cabang"
                searchPlaceholder="Cari cabang..."
                clearable={false}
                className="h-7 w-[200px] text-[13px]"
              />

              <div className="h-5 w-px bg-gray-300 mx-1" />

              {/* Date range */}
              <div className="flex items-center gap-1.5">
                <input type="date" value={publishDateFrom} onChange={(e) => setPublishDateFrom(e.target.value)}
                  className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 rounded outline-none focus:border-brand-400"
                />
                <span className="text-gray-500 text-[13px]">–</span>
                <input type="date" value={publishDateTo} onChange={(e) => setPublishDateTo(e.target.value)}
                  className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 rounded outline-none focus:border-brand-400"
                />
              </div>

              <div className="h-5 w-px bg-gray-300 mx-1" />
            </>
          )}

          {/* Delete Selected button */}
          {canDelete && (
            <ToolbarGhostButton
              onClick={() => { if (detailSelected.size > 0) { setDeleteDetailRow(null); setDeleteDetailConfirm(true) } }}
              disabled={detailSelected.size === 0}
              icon={<Trash2 className="w-3.5 h-3.5 text-red-500" />}
            >
              Delete{detailSelected.size > 0 ? ` (${detailSelected.size})` : ''}
            </ToolbarGhostButton>
          )}

          {/* Delete All button */}
          {canDelete && (
            <ToolbarGhostButton
              onClick={() => { if (activeEvent) setDeleteAllDetailConfirm(true) }}
              disabled={!activeEvent || detailTotal === 0}
              icon={<Trash2 className="w-3.5 h-3.5 text-red-500" />}
            >
              Delete All
            </ToolbarGhostButton>
          )}

          {canDelete && <div className="h-5 w-px bg-gray-300 mx-1" />}

          {/* Publish button */}
          {/* Publish butuh TEPAT SATU event tercentang. Tanpa title, tombol yang
              mati terlihat seperti rusak. */}
          {canCreate && (
            <Button
              variant="primary"
              size="sm"
              onClick={handlePublishClick}
              disabled={!activeEvent || publishing}
              loading={publishing}
              icon={<Send className="w-3.5 h-3.5" />}
              style={{ zoom: '90%' }}
              title={activeEvent
                ? `Publish "${activeEvent.event_name}" ke cabang`
                : selected.size > 1
                  ? 'Centang hanya satu event — Publish hanya bisa untuk satu event.'
                  : 'Centang salah satu event di tabel dulu untuk memilihnya.'}
            >
              {publishing ? 'Publishing...' : 'Publish ke Cabang'}
            </Button>
          )}
          {canCreate && !activeEvent && (
            <span className="text-[11px] text-gray-400">
              {selected.size > 1 ? 'Centang hanya 1 event untuk publish.' : 'Centang 1 event di tabel untuk publish.'}
            </span>
          )}
        </div>
        )}

        {/* Search row — row 2 */}
        <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-50 border-x border-b border-gray-200 flex-shrink-0" style={{ zoom: '108%' }}>
          <label className="flex items-center gap-1.5 text-[13px] text-gray-600 flex-shrink-0">
            <span className="whitespace-nowrap">Cari:</span>
            <input
              type="text"
              value={detailSearchInput}
              onChange={(e) => setDetailSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { setDetailPage(1); setDetailSearch(detailSearchInput) }
              }}
              placeholder="Nama cabang..."
              className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[200px]"
            />
          </label>
          <ToolbarGhostButton
            icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}
            onClick={() => { setDetailSearchInput(''); setDetailSearch(''); setDetailPage(1) }}
          >
            Reset
          </ToolbarGhostButton>
        </div>

        <DataTable<DetailRow>
          columns={detailColumns}
          data={detailRows}
          rowKey={(r) => r.eventc_id}
          loading={detailLoading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage={activeEvent
            ? 'Tidak ada data participant'
            : selected.size > 1
              ? 'Pilih hanya SATU event (centang satu saja) untuk melihat participant-nya'
              : 'Centang salah satu event di atas untuk melihat participant'}
          stickyHeader={false}
          className="border-t-0 rounded-none"
          rowClassName={(r) => ctxDetail?.row.eventc_id === r.eventc_id ? '!bg-blue-100' : undefined}
          onRowContextMenu={(e, r) => {
            e.preventDefault()
            if (!canUpdate && !canDelete) return
            setCtxDetail({ x: e.clientX, y: e.clientY, row: r })
          }}
        />
        <Pagination page={detailPage} total={detailTotal} limit={DETAIL_LIMIT} loading={detailLoading}
          onPageChange={setDetailPage} onRefresh={() => activeEvent && fetchDetail(activeEvent.event_id, detailPage, detailSearch)}
        />
      </div>

      {/* ── Add/Edit Modal ── */}
      <EventModal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setEditRow(null) }}
        onSaved={() => { setModalOpen(false); setEditRow(null); setPage(1); fetchData(1, search, advParams) }}
        editRow={editRow}
        canSave={editRow ? canUpdate : canCreate}
      />

      {/* ── Delete Event Confirm ── */}
      <ConfirmDialog
        open={deleteConfirm} onClose={() => setDeleteConfirm(false)} onConfirm={handleDelete}
        title="Hapus Event?"
        message={<>Anda akan menghapus <span className="font-semibold">{selected.size} event</span>. Data tidak dapat dikembalikan.</>}
        confirmText="Ya, Hapus" cancelText="Batal" variant="danger" loading={deleting}
      />

      {/* ── Delete All Participant Confirm ── */}
      <ConfirmDialog
        open={deleteAllDetailConfirm} onClose={() => setDeleteAllDetailConfirm(false)} onConfirm={handleDeleteAllDetail}
        title="Hapus Semua Participant?"
        message={<>Semua data participant event <span className="font-semibold">{activeEvent?.event_name}</span> akan dihapus. Data tidak dapat dikembalikan.</>}
        confirmText="Ya, Hapus Semua" cancelText="Batal" variant="danger" loading={deletingAllDetail}
      />

      {/* ── Publish Confirm ── */}
      <ConfirmDialog
        open={publishConfirm} onClose={() => setPublishConfirm(false)} onConfirm={handlePublishConfirm}
        title="Publish ke Cabang?"
        message={<>Publish event <span className="font-semibold">{activeEvent?.event_name}</span> ke <span className="font-semibold">{cabangAllOptions.find((c) => c.cabang_kode === publishCabang)?.cabang_nama ?? 'Semua Cabang'}</span> periode <span className="font-semibold">{publishDateFrom}</span> s/d <span className="font-semibold">{publishDateTo}</span>?</>}
        confirmText="Ya, Publish" cancelText="Batal" variant="primary" loading={publishing}
      />

      {/* ── Detail Context Menu ── */}
      {ctxDetail && (
        <div
          ref={ctxDetailRef}
          className="fixed z-[9999] bg-white border border-gray-200 rounded shadow-xl py-1 min-w-[160px]"
          style={{ top: ctxDetail.y, left: ctxDetail.x, zoom: '110%' }}
        >
          {canUpdate && (
            <button
              onClick={() => openEditDetail(ctxDetail.row)}
              className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-gray-700 hover:bg-gray-100 transition-colors text-left"
            >
              Edit Tanggal
            </button>
          )}
          {canDelete && (
            <button
              onClick={() => openDeleteDetail(ctxDetail.row)}
              className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-red-600 hover:bg-red-50 transition-colors text-left"
            >
              Delete
            </button>
          )}
        </div>
      )}

      {/* ── Edit Tanggal Modal ── */}
      {editDetailOpen && (
        <>
          <Modal
            open={editDetailOpen}
            onClose={() => { setEditDetailOpen(false); setEditDetailRow(null) }}
            title="Edit Tanggal Participant"
            width={380}
            centered
            zoom={1}
            maxHeight="90vh"
            footer={
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={() => { setEditDetailOpen(false); setEditDetailRow(null) }}>Batal</Button>
                <Button variant="primary" onClick={() => {
                  if (!editDetailFrom || !editDetailTo) { toast.error('Date From dan Date To wajib diisi'); return }
                  setEditDetailConfirm(true)
                }} loading={savingDetail}>Simpan</Button>
              </div>
            }
          >
            <div className="px-5 py-4 flex flex-col gap-4" style={{ zoom: '90%' }}>
              <div className="text-[13px] text-gray-600">
                Cabang: <span className="font-semibold text-gray-800">{editDetailRow?.cabang_nama}</span>
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-[13px] font-medium text-gray-700">Date From <span className="text-red-500">*</span></span>
                <input type="date" value={editDetailFrom} onChange={(e) => setEditDetailFrom(e.target.value)}
                  className="h-9 px-3 border border-gray-300 rounded text-sm text-gray-800 outline-none focus:border-brand-400 bg-white"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[13px] font-medium text-gray-700">Date To <span className="text-red-500">*</span></span>
                <input type="date" value={editDetailTo} onChange={(e) => setEditDetailTo(e.target.value)}
                  className="h-9 px-3 border border-gray-300 rounded text-sm text-gray-800 outline-none focus:border-brand-400 bg-white"
                />
              </label>
            </div>
          </Modal>
          <ConfirmDialog
            open={editDetailConfirm} onClose={() => setEditDetailConfirm(false)} onConfirm={handleSaveDetailDates}
            title="Simpan Perubahan Tanggal?"
            message={<>Tanggal participant cabang <span className="font-semibold">{editDetailRow?.cabang_nama}</span> akan diperbarui.</>}
            confirmText="Ya, Simpan" cancelText="Batal" variant="primary" loading={savingDetail}
          />
        </>
      )}

      {/* ── Delete Detail Confirm ── */}
      <ConfirmDialog
        open={deleteDetailConfirm} onClose={() => { setDeleteDetailConfirm(false); setDeleteDetailRow(null) }} onConfirm={handleDeleteDetail}
        title="Hapus Participant?"
        message={
          deleteDetailRow
            ? <>Data participant cabang <span className="font-semibold">{deleteDetailRow.cabang_nama}</span> akan dihapus. Data tidak dapat dikembalikan.</>
            : <><span className="font-semibold">{detailSelected.size} data participant</span> yang dipilih akan dihapus. Data tidak dapat dikembalikan.</>
        }
        confirmText="Ya, Hapus" cancelText="Batal" variant="danger" loading={deletingDetail}
      />

      {/* ── Lihat Keterangan (read-only, format sama seperti saat diedit) ── */}
      <Modal
        open={!!ketView}
        onClose={() => setKetView(null)}
        title={ketView ? `Keterangan — ${ketView.event_name}` : 'Keterangan'}
        width={620}
        centered
        zoom={1}
        maxHeight="85vh"
        footer={<Button variant="outline" onClick={() => setKetView(null)}>Tutup</Button>}
      >
        <div className="px-5 py-4" style={{ zoom: '90%' }}>
          {ketView && (
            <>
              <div className="mb-3 flex items-center gap-2 text-[12px] text-gray-500">
                <span className="font-mono font-semibold tracking-widest text-gray-700">{ketView.event_kode || '-'}</span>
                <span className="text-gray-300">|</span>
                <span>{ketView.event_name}</span>
              </div>
              <RichTextView
                html={ketView.event_keterangan ?? ''}
                className="rounded border border-gray-200 bg-gray-50/60 px-3 py-2.5 max-h-[60vh] overflow-auto"
              />
            </>
          )}
        </div>
      </Modal>

      {/* ── View Diskon (read-only) ── */}
      {activeEvent && (
        <EventDiskonModal
          open={diskonOpen}
          onClose={() => setDiskonOpen(false)}
          eventId={activeEvent.event_id}
          eventName={activeEvent.event_name}
          eventKode={activeEvent.event_kode}
        />
      )}

      {/* ── Advanced Search ── */}
      <EventsAdvSearchModal
        open={advOpen}
        onClose={() => setAdvOpen(false)}
        initialParams={advParams}
        onSearch={(prm) => { setAdvParams(prm); setPage(1) }}
      />

      {/* ── Module Audit Trail ── */}
      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="Events" />

    </div>
  )
}
