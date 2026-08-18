import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import {
  Plus, RefreshCw, Search, Trash2, Pencil,
  ChevronDown, Check, History, Eye,
  CheckCircle, XCircle, Send, X, Paperclip
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import {
  PageHeader, Toolbar, ToolbarGhostButton, ToolbarButton,
  ToolbarSearch, ToolbarDivider
} from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { type Cabang } from '@/components/ui/cabang-select'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import ItemGrid, { GridSearchTrigger, cellInputCls, type GridSearchOption } from '@/components/ui/item-grid'

// ─── Types ────────────────────────────────────────────────────────────────────

interface OrderRow {
  omutasi_id:          string
  omutasi_no:          string
  omutasi_tanggal:     string
  omutasi_keterangan:  string | null
  omutasi_status:      string
  omutasi_bu:          string
  omutasi_revised:     string | null
  omutasi_creator:     string | null
  omutasi_date_create: string | null
  omutasi_update:      string | null
  omutasi_date_update: string | null
}

interface DetailItem {
  domutasi_id?:    string
  domutasi_produk: number
  domutasi_satuan: string
  domutasi_jumlah: number
  domutasi_gudang: string
  produk_kode?:    string
  produk_nama?:    string
  satuanOpts?:     { value: string; label: string }[]
}

interface ProdukOption {
  value:                string
  label:                string
  produk_kode:          string
  produk_satuan_pakai:  string
  produk_satuan_beli:   string
}

interface GudangOption { value: string; label: string; gudang_kode: string }

// ─── DetailRowItem sub-component ─────────────────────────────────────────────
// Tabel item mengikuti desain ItemGrid yang sama dipakai Order Beli.

const DETAIL_GRID_COLS = '28px 24px 3fr 1.2fr 100px 1.2fr 28px'

interface DetailRowItemProps {
  idx:          number
  row:          DetailItem
  selected:     boolean
  onSelectRow:  (idx: number) => void
  checked:      boolean
  onToggleCheck: (idx: number) => void
  gudangOpts:   GudangOption[]
  onChange:     (idx: number, patch: Partial<DetailItem>) => void
  onRemove:     (idx: number) => void
  readOnly?:    boolean
}

function DetailRowItem({ idx, row, selected, onSelectRow, checked, onToggleCheck, gudangOpts, onChange, onRemove, readOnly }: DetailRowItemProps) {
  async function searchProduk(q: string): Promise<GridSearchOption<ProdukOption>[]> {
    const res = await apiFetch<{ success: boolean; results: ProdukOption[] }>(
      API.suratPesananProdukSearch, { method: 'POST', body: toFormBody({ query: q, limit: '20' }) }
    )
    return (res.results ?? []).map((p) => ({ value: p.value, label: p.label, code: p.produk_kode, data: p }))
  }

  function selectProduk(picked: GridSearchOption<ProdukOption>) {
    const p = picked.data
    if (!p) return
    const opts: { value: string; label: string }[] = []
    if (p.produk_satuan_beli) opts.push({ value: p.produk_satuan_beli, label: p.produk_satuan_beli })
    if (p.produk_satuan_pakai && p.produk_satuan_pakai !== p.produk_satuan_beli)
      opts.push({ value: p.produk_satuan_pakai, label: p.produk_satuan_pakai })
    const defaultSatuan = p.produk_satuan_beli || p.produk_satuan_pakai || ''
    onChange(idx, {
      domutasi_produk: parseInt(p.value),
      produk_kode:     p.produk_kode,
      produk_nama:     p.label,
      domutasi_satuan: defaultSatuan,
      satuanOpts:      opts,
    })
  }

  return (
    <ItemGrid.Row
      gridCols={DETAIL_GRID_COLS}
      selected={selected} onSelect={() => onSelectRow(idx)}
      checked={checked} onToggleCheck={() => onToggleCheck(idx)}
    >
      <ItemGrid.Cell align="right" className="text-[11px] text-gray-400 justify-center select-none">{idx + 1}</ItemGrid.Cell>

      {/* Produk — klik buka panel search (search box + kartu hasil) */}
      <GridSearchTrigger
        displayValue={row.produk_nama ?? ''}
        placeholder="Ketik atau cari produk..."
        disabled={readOnly}
        searchPlaceholder="Ketik nama / kode produk..."
        onSearch={searchProduk}
        onSelect={selectProduk}
        className="border-r border-gray-300"
      />

      {/* Gudang */}
      <select value={row.domutasi_gudang}
        onChange={(e) => onChange(idx, { domutasi_gudang: e.target.value })}
        disabled={readOnly}
        className={cn(cellInputCls, 'border-r border-gray-300 pl-1.5 pr-5')}>
        <option value="">— Gudang —</option>
        {gudangOpts.map((g) => <option key={g.value} value={g.gudang_kode}>{g.label}</option>)}
      </select>

      {/* Jumlah */}
      <input type="number" min={0} step="0.01" value={row.domutasi_jumlah} disabled={readOnly}
        onChange={(e) => onChange(idx, { domutasi_jumlah: parseFloat(e.target.value) || 0 })}
        className={cn(cellInputCls, 'border-r border-gray-300 text-right')} placeholder="0" />

      {/* Satuan — auto-populated saat produk dipilih */}
      <select
        value={row.domutasi_satuan}
        onChange={(e) => onChange(idx, { domutasi_satuan: e.target.value })}
        disabled={readOnly || !row.satuanOpts?.length}
        className={cn(cellInputCls, 'border-r border-gray-300 pl-1.5 pr-5')}
      >
        <option value="">— Satuan —</option>
        {(row.satuanOpts ?? []).map((s) => (
          <option key={s.value} value={s.value}>{s.label}</option>
        ))}
      </select>

      {/* Remove */}
      {readOnly ? (
        <span />
      ) : (
        <button type="button" onClick={() => onRemove(idx)}
          className="text-gray-400 hover:text-red-500 transition-colors flex items-center justify-center">
          <X className="w-4 h-4" />
        </button>
      )}
    </ItemGrid.Row>
  )
}

interface FormState {
  omutasi_id:         string
  omutasi_tanggal:    string
  omutasi_keterangan: string
}

interface ApprovalLog {
  appr_id:       string
  appr_action:   'Submitted' | 'Approved' | 'Rejected'
  appr_username: string
  appr_catatan:  string | null
  appr_datetime: string
}

interface Attachment {
  attachment_id: string
  file_name:     string
  file_size:     number | string | null
  uploaded_by:   string | null
  uploaded_at:   string | null
}

function fmtFileSize(v: number | string | null | undefined): string {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  if (isNaN(n) || n <= 0) return '-'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

// ─── Constants ───────────────────────────────────────────────────────────────


const STATUS_OPTS = [
  { value: 'Draft',     label: 'Draft' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Approved',  label: 'Approved' },
  { value: 'Rejected',  label: 'Rejected' },
]

const STATUS_COLOR: Record<string, string> = {
  Draft:     'bg-gray-100 text-gray-600',
  Submitted: 'bg-blue-50 text-blue-600',
  Approved:  'bg-green-50 text-green-600',
  Rejected:  'bg-red-50 text-red-600',
}

const EMPTY_FORM: FormState = {
  omutasi_id:         '',
  omutasi_tanggal:    new Date().toISOString().slice(0, 10),
  omutasi_keterangan: '',
}

function emptyDetail(): DetailItem {
  return { domutasi_produk: 0, domutasi_satuan: '', domutasi_jumlah: 1, domutasi_gudang: '', satuanOpts: [] }
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function SuratPesananPage() {
  const { user } = useAuth()

  // ── Table state ───────────────────────────────────────────────────────────
  const [data, setData]       = useState<OrderRow[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [limit, setLimit]     = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [sort, setSort]       = useState<{ field: string; dir: SortDir } | null>(null)

  const [search, setSearch]             = useState('')
  const [searchInput, setSearchInput]   = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterFrom, setFilterFrom]     = useState('')
  const [filterTo, setFilterTo]         = useState('')

  // ── Cabang ────────────────────────────────────────────────────────────────
  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // ── Selection & ctx menu ──────────────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu]         = useState<{ x: number; y: number; row: OrderRow } | null>(null)

  // ── Form ──────────────────────────────────────────────────────────────────
  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState<FormState>(EMPTY_FORM)
  const [formStatus, setFormStatus] = useState('Draft')   // status row yg sedang dibuka
  const [formSaving, setFormSaving] = useState(false)
  const [details, setDetails]       = useState<DetailItem[]>([])
  const [formErrors, setFormErrors] = useState<{ keterangan?: string; items?: string }>({})
  const [selectedRowIdx, setSelectedRowIdx] = useState<number | null>(null)
  const [checkedRows, setCheckedRows]       = useState<Set<number>>(new Set())

  // ── Attachment ────────────────────────────────────────────────────────────
  const [attachments, setAttachments]                 = useState<Attachment[]>([])
  const [attachmentUploading, setAttachmentUploading] = useState(false)
  const [deleteAttachmentConfirm, setDeleteAttachmentConfirm] = useState<Attachment | null>(null)
  const attachmentInputRef = useRef<HTMLInputElement>(null)

  // ── Confirm dialogs ───────────────────────────────────────────────────────
  const [confirmSave, setConfirmSave] = useState(false)
  const [confirmPost, setConfirmPost] = useState(false)

  // ── Approval (Terima/Tolak dari modal) ────────────────────────────────────
  const [approvalAction, setApprovalAction]   = useState<'Approved' | 'Rejected' | null>(null)
  const [approvalCatatan, setApprovalCatatan] = useState('')
  const [approvalLogs, setApprovalLogs]       = useState<ApprovalLog[]>([])
  const [canApprove, setCanApprove]           = useState(false)

  // ── Dropdowns ────────────────────────────────────────────────────────────
  const [gudangOpts, setGudangOpts] = useState<GudangOption[]>([])

  // ── Delete ────────────────────────────────────────────────────────────────
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  // ── Audit trail ───────────────────────────────────────────────────────────
  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<OrderRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // ── View modal ────────────────────────────────────────────────────────────
  const [viewOpen, setViewOpen]       = useState(false)
  const [viewData, setViewData]       = useState<{ master: OrderRow; details: DetailItem[]; approvals: ApprovalLog[] } | null>(null)
  const [viewLoading, setViewLoading] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  // ── Dynamic limit ─────────────────────────────────────────────────────────
  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const obs = new ResizeObserver((entries) => {
      const h    = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h)
      setLimit((prev) => { if (prev === rows) return prev; setPage(1); return rows })
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  // ── Load cabang ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<{ success: boolean; results: Cabang[] }>(API.cabangList)
        .then((res) => { if (res.success) setCabangList(res.results ?? []) })
        .catch(() => {})
    }
  }, [user])

  // ── Outside click handlers ────────────────────────────────────────────────
  useEffect(() => {
    if (!cabangOpen) return
    const h = (e: MouseEvent) => {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [cabangOpen])

  useEffect(() => {
    if (!ctxMenu) return
    const close = () => setCtxMenu(null)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCtxMenu(null) }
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

  // ── Fetch list ────────────────────────────────────────────────────────────
  const fetchData = useCallback(async (
    pg: number, cab: string, q: string, lim: number,
    st: string, from: string, to: string,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    if (!cab) return
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim), cabang: cab }
      if (q)    body.query         = q
      if (st)   body.filter_status = st
      if (from) body.filter_from   = from
      if (to)   body.filter_to     = to
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<{ success: boolean; total: number; results: OrderRow[] }>(
        API.suratPesananList, { method: 'POST', body: toFormBody(body) }
      )
      if (r.success) { setData(r.results ?? []); setTotal(r.total ?? 0) }
      else { setError('Gagal memuat data.'); setData([]); setTotal(0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)
  }, [fetchData, page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort])

  // ── Load gudang saat form terbuka ─────────────────────────────────────────
  useEffect(() => {
    if (!formOpen || !selectedCabang) return
    apiFetch<{ success: boolean; results: any[] }>(API.gudangList, {
      method: 'POST', body: toFormBody({ limit: '100', gudang_cabang: selectedCabang }),
    }).then((r) => {
      if (r.success) setGudangOpts((r.results ?? []).map((g: any) => ({
        value: String(g.gudang_id), label: g.gudang_nama, gudang_kode: g.gudang_kode ?? '',
      })))
    }).catch(() => {})
  }, [formOpen, selectedCabang])

  // ─── Helpers ──────────────────────────────────────────────────────────────
  const selectedCabangNama =
    cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama ||
    user?.user_cabangnama || '—'

  function handleRowContextMenu(e: React.MouseEvent, row: OrderRow) {
    e.preventDefault()
    const menuW = 240, menuH = 200
    const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
    const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
    setCtxMenu({ x, y, row })
  }

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() {
    setSearchInput(''); setSearch('')
    setFilterStatus(''); setFilterFrom(''); setFilterTo('')
    setPage(1)
  }

  // ── Open add ──────────────────────────────────────────────────────────────
  function openAdd() {
    setFormData(EMPTY_FORM)
    setFormStatus('Draft')
    setFormErrors({})
    setCanApprove(false)
    setApprovalLogs([])
    setDetails([emptyDetail()])
    setSelectedRowIdx(null); setCheckedRows(new Set())
    setAttachments([]) // surat pesanan belum tersimpan -> belum bisa attach, list kosong
    setAuditRow(null)
    setFormOpen(true)
  }

  // ── Load/reload isi form dari server (dipakai openEdit & sesudah simpan) ───
  async function loadFormDetail(orderId: string): Promise<boolean> {
    try {
      const r = await apiFetch<{ success: boolean; master: any; details: DetailItem[]; approvals: ApprovalLog[]; canApprove: boolean }>(
        `${API.suratPesananDetail}?order_id=${orderId}`
      )
      if (!r.success) { toast.error('Gagal memuat detail.'); return false }
      setFormData({
        omutasi_id:         orderId,
        omutasi_tanggal:    r.master.omutasi_tanggal?.slice(0, 10) ?? '',
        omutasi_keterangan: r.master.omutasi_keterangan ?? '',
      })
      setFormStatus(r.master.omutasi_status ?? 'Draft')
      setFormErrors({})
      setCanApprove(r.canApprove ?? false)
      setApprovalLogs(r.approvals ?? [])
      setDetails(r.details.length > 0 ? r.details.map((d) => {
        const sat = d.domutasi_satuan ?? ''
        const opts = sat ? [{ value: sat, label: sat }] : []
        return {
          domutasi_id:     d.domutasi_id,
          domutasi_produk: Number(d.domutasi_produk),
          domutasi_satuan: sat,
          domutasi_jumlah: Number(d.domutasi_jumlah),
          domutasi_gudang: d.domutasi_gudang ?? '',
          produk_kode:     d.produk_kode,
          produk_nama:     d.produk_nama,
          satuanOpts:      opts,
        }
      }) : [emptyDetail()])
      setSelectedRowIdx(null); setCheckedRows(new Set())
      return true
    } catch { toast.error('Gagal memuat data.'); return false }
  }

  // ── Open edit ─────────────────────────────────────────────────────────────
  async function openEdit(row: OrderRow) {
    setCtxMenu(null)
    const ok = await loadFormDetail(row.omutasi_id)
    if (!ok) return
    setAuditRow(row)
    setFormOpen(true)
    fetchAttachments(row.omutasi_id)
  }

  // ── Attachment ────────────────────────────────────────────────────────────
  async function fetchAttachments(orderId: string) {
    const r = await apiFetch<{ success: boolean; results: Attachment[] }>(
      API.suratPesananAttachmentList + `?order_id=${orderId}`)
    if (r.success) setAttachments(r.results ?? [])
  }
  async function handleAttachmentUpload(file: File) {
    if (!formData.omutasi_id) return
    setAttachmentUploading(true)
    try {
      const fd = new FormData()
      fd.append('order_id', formData.omutasi_id)
      fd.append('file', file)
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.suratPesananAttachmentUpload, { method: 'POST', body: fd })
      if (r.success) { toast.success(r.message); fetchAttachments(formData.omutasi_id) }
      else toast.error(r.message ?? 'Gagal upload file.')
    } catch { toast.error('Gagal upload file.') }
    finally {
      setAttachmentUploading(false)
      if (attachmentInputRef.current) attachmentInputRef.current.value = ''
    }
  }
  async function handleAttachmentDelete(att: Attachment) {
    setDeleteAttachmentConfirm(null)
    const r = await apiFetch<{ success: boolean; message: string }>(API.suratPesananAttachmentDelete, {
      method: 'POST', body: toFormBody({ attachment_id: att.attachment_id }),
    })
    if (r.success) { toast.success(r.message); if (formData.omutasi_id) fetchAttachments(formData.omutasi_id) }
    else toast.error(r.message ?? 'Gagal menghapus attachment.')
  }

  // ── Open view ─────────────────────────────────────────────────────────────
  async function openView(row: OrderRow) {
    setCtxMenu(null)
    setViewLoading(true); setViewOpen(true)
    try {
      const r = await apiFetch<{ success: boolean; master: OrderRow; details: DetailItem[]; approvals: ApprovalLog[] }>(
        `${API.suratPesananDetail}?order_id=${row.omutasi_id}`
      )
      if (r.success) setViewData({ master: r.master, details: r.details, approvals: r.approvals ?? [] })
      else { toast.error('Gagal memuat detail.'); setViewOpen(false) }
    } catch { toast.error('Gagal memuat data.'); setViewOpen(false) }
    finally { setViewLoading(false) }
  }

  // ── Detail helpers ────────────────────────────────────────────────────────
  function addDetailRow() {
    setDetails((p) => {
      const lastGudang = p.length > 0 ? p[p.length - 1].domutasi_gudang : ''
      return [...p, { ...emptyDetail(), domutasi_gudang: lastGudang }]
    })
  }
  function removeDetailRow(idx: number) {
    setDetails((p) => p.filter((_, i) => i !== idx))
    setCheckedRows(new Set())
    setSelectedRowIdx(null)
  }
  function handleDetailChange(idx: number, patch: Partial<DetailItem>) {
    setDetails((p) => { const n = [...p]; n[idx] = { ...n[idx], ...patch }; return n })
  }
  function toggleCheckedRow(idx: number) {
    setCheckedRows((prev) => { const n = new Set(prev); n.has(idx) ? n.delete(idx) : n.add(idx); return n })
  }
  function removeCheckedRows() {
    setDetails((p) => p.filter((_, i) => !checkedRows.has(i)))
    setCheckedRows(new Set())
    setSelectedRowIdx(null)
  }

  // ── Validasi form ─────────────────────────────────────────────────────────
  function validateForm(): boolean {
    const errs: { keterangan?: string; items?: string } = {}
    if (!formData.omutasi_keterangan.trim()) errs.keterangan = 'Keterangan wajib diisi.'
    const validItems = details.filter((d) => d.domutasi_produk > 0 && d.domutasi_jumlah >= 1)
    if (validItems.length === 0) errs.items = 'Minimal satu item dengan jumlah ≥ 1.'
    setFormErrors(errs)
    return Object.keys(errs).length === 0
  }

  // ── Confirm Simpan / Post ─────────────────────────────────────────────────
  function handleClickSimpan() { if (!validateForm()) return; setConfirmSave(true) }
  function handleClickPost()   { if (!validateForm()) return; setConfirmPost(true) }

  // ── Eksekusi simpan setelah konfirmasi ─────────────────────────────────────
  // Modal TIDAK ditutup — hanya reload konten dari server, supaya tombol
  // Simpan/Post langsung hilang begitu status pindah dari Draft (dikontrol
  // oleh formStatus hasil reload) dan attachment langsung bisa dikelola
  // begitu record baru selesai dibuat.
  async function executeSave(targetStatus: 'Draft' | 'Submitted') {
    setConfirmSave(false); setConfirmPost(false)
    const validDetails = details.filter((d) => d.domutasi_produk > 0 && d.domutasi_jumlah >= 1)
    setFormSaving(true)
    try {
      const isEdit = formData.omutasi_id !== ''
      const r = await apiFetch<{ success: boolean; message: string; omutasi_id?: number; omutasi_no?: string }>(
        isEdit ? API.suratPesananUpdate : API.suratPesananCreate,
        {
          method: 'POST',
          body: toFormBody({
            omutasi_id:         formData.omutasi_id,
            omutasi_tanggal:    formData.omutasi_tanggal,
            omutasi_keterangan: formData.omutasi_keterangan,
            omutasi_status:     targetStatus,
            omutasi_bu:         selectedCabang,
            details:            JSON.stringify(validDetails),
          }),
        }
      )
      if (r.success) {
        toast.success(r.message)
        const orderId = isEdit ? formData.omutasi_id : String(r.omutasi_id)
        await loadFormDetail(orderId)
        if (!isEdit) setAuditRow((prev) => prev ?? ({ omutasi_id: orderId, omutasi_no: r.omutasi_no ?? '' } as OrderRow))
        fetchAttachments(orderId)
        fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)
      } else { toast.error(r.message) }
    } catch { toast.error('Gagal menyimpan data.')
    } finally { setFormSaving(false) }
  }

  // ── Approval (Terima / Tolak) ─────────────────────────────────────────────
  async function executeApproval() {
    if (!approvalAction || !formData.omutasi_id) return
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.suratPesananUpdateStatus, {
        method: 'POST',
        body: toFormBody({ omutasi_id: formData.omutasi_id, omutasi_status: approvalAction, catatan: approvalCatatan }),
      })
      if (r.success) {
        toast.success(r.message); setApprovalAction(null); setApprovalCatatan(''); setFormOpen(false)
        fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)
      } else { toast.error(r.message) }
    } catch { toast.error('Gagal mengubah status.')
    } finally { setFormSaving(false) }
  }

  // ── Delete ────────────────────────────────────────────────────────────────
  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.suratPesananDelete, {
        method: 'POST', body: toFormBody({ omutasi_id: JSON.stringify(deleteIds) }),
      })
      if (r.success) {
        toast.success(r.message); setSelectedIds(new Set())
        fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)
      } else { toast.error(r.message) }
    } catch { toast.error('Gagal menghapus data.')
    } finally { setDeleting(false); setDeleteConfirm(false) }
  }

  // ── Quick status ──────────────────────────────────────────────────────────
  async function quickUpdateStatus(omutasiId: string, status: string) {
    setCtxMenu(null)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.suratPesananUpdateStatus, {
        method: 'POST', body: toFormBody({ omutasi_id: omutasiId, omutasi_status: status }),
      })
      if (r.success) { toast.success(r.message); fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort) }
      else { toast.error(r.message) }
    } catch { toast.error('Gagal mengubah status.') }
  }

  // ── Selection ─────────────────────────────────────────────────────────────
  function toggleSelect(id: string) {
    setSelectedIds((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }
  function toggleSelectAll() {
    if (selectedIds.size === data.length && data.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(data.map((r) => r.omutasi_id)))
  }
  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Surat Pesanan' }]}
        title="Surat Pesanan"
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button
              type="button"
              onClick={() => setCabangOpen((v) => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
            >
              <span className="truncate">{selectedCabangNama}</span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                {cabangList.length === 0 && <p className="px-3 py-3 text-center text-theme-xs text-gray-400">Tidak ada cabang</p>}
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button key={c.cabang_id} type="button"
                      onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false); setPage(1) }}
                      className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                        active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}
                    >
                      <span className="flex-1 truncate">
                        {c.cabang_nama}<span className="text-gray-400 font-normal"> - {c.cabang_kode}</span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        }
      />

      {/* Toolbar */}
      <Toolbar className="border-gray-300">
        <ToolbarButton
          icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
          onClick={openAdd}
          className="bg-gray-900 text-white border-transparent hover:bg-gray-800 hover:border-transparent"
        >
          Tambah
        </ToolbarButton>
        {(() => {
          const selectedRows = data.filter((r) => selectedIds.has(r.omutasi_id))
          const hasLocked = selectedRows.some((r) => ['Submitted', 'Approved'].includes(r.omutasi_status))
          return (
            <ToolbarButton
              icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
              disabled={selectedIds.size === 0 || hasLocked}
              title={hasLocked ? 'Tidak dapat menghapus data dengan status Submitted atau Approved' : undefined}
              onClick={() => promptDelete(Array.from(selectedIds))}
              className="text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300"
            >
              Hapus{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
            </ToolbarButton>
          )
        })()}
        <ToolbarDivider />

        <select value={filterStatus} onChange={(e) => { setFilterStatus(e.target.value); setPage(1) }}
          className="h-7 border border-gray-300 rounded text-[12px] text-gray-700 px-1.5 bg-white focus:outline-none focus:border-brand-400">
          <option value="">Semua Status</option>
          {STATUS_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>

        <input type="date" value={filterFrom} onChange={(e) => { setFilterFrom(e.target.value); setPage(1) }}
          className="h-7 border border-gray-300 rounded text-[12px] text-gray-700 px-1.5 bg-white focus:outline-none focus:border-brand-400" />
        <span className="text-xs text-gray-400">–</span>
        <input type="date" value={filterTo} onChange={(e) => { setFilterTo(e.target.value); setPage(1) }}
          className="h-7 border border-gray-300 rounded text-[12px] text-gray-700 px-1.5 bg-white focus:outline-none focus:border-brand-400" />

        <ToolbarDivider />
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari nomor / keterangan..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      {/* Table */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<OrderRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.omutasi_id}
          sort={sort}
          externallySorted
          onSortChange={(s) => { setSort(s); setPage(1) }}
          onRowContextMenu={handleRowContextMenu}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.omutasi_id === r.omutasi_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.omutasi_id) ? 'bg-blue-50' : undefined
          }
          columns={[
            {
              key: '_check',
              header: (
                <input type="checkbox" checked={allSelected}
                  ref={(el) => { if (el) el.indeterminate = someSelected }}
                  onChange={toggleSelectAll} className="cursor-pointer" />
              ),
              className: 'w-[36px]', align: 'center',
              cell: (r) => (
                <input type="checkbox" checked={selectedIds.has(r.omutasi_id)}
                  onChange={() => toggleSelect(r.omutasi_id)}
                  onClick={(e) => e.stopPropagation()} className="cursor-pointer" />
              ),
            },
            {
              key: 'omutasi_no', header: 'No. Surat', sortable: true, className: 'w-[180px]',
              cell: (r) => (
                <button type="button" className="font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}>
                  {r.omutasi_no}
                </button>
              ),
            },
            {
              key: 'omutasi_tanggal', header: 'Tanggal', sortable: true, className: 'w-[100px]',
              cell: (r) => {
                if (!r.omutasi_tanggal) return '-'
                const [y, m, d] = r.omutasi_tanggal.slice(0, 10).split('-')
                return `${d}-${m}-${y}`
              },
            },
            {
              key: 'omutasi_keterangan', header: 'Keterangan',
              cell: (r) => r.omutasi_keterangan || '-',
            },
            {
              key: 'omutasi_status', header: 'Status', sortable: true, className: 'w-[100px]',
              cell: (r) => (
                <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_COLOR[r.omutasi_status] ?? 'bg-gray-50 text-gray-500'}`}>
                  {r.omutasi_status}
                </span>
              ),
            },
            {
              key: 'omutasi_creator', header: 'Dibuat Oleh', className: 'w-[130px]',
              cell: (r) => r.omutasi_creator || '-',
            },
            {
              key: 'omutasi_date_update', header: 'Tgl Update', className: 'w-[140px]',
              cell: (r) => {
                if (!r.omutasi_date_update) return '-'
                const dt = r.omutasi_date_update.replace('T', ' ')
                const [datePart, timePart] = dt.split(' ')
                const [y, m, d] = datePart.split('-')
                const hm = timePart ? timePart.slice(0, 5) : ''
                return `${d}-${m}-${y} ${hm}`
              },
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage}
        onRefresh={() => fetchData(page, selectedCabang, search, limit, filterStatus, filterFrom, filterTo, sort)} />

      {/* ── Context Menu — ikut style Customers ───────────────────────────── */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[240px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700"
          >
            {/* Header row */}
            <div className="px-3 py-2 border-b border-gray-100 mb-1">
              <p className="text-[12px] font-semibold text-gray-800 truncate">{ctxMenu.row.omutasi_no}</p>
              <p className="text-[11px] text-gray-400 truncate">{ctxMenu.row.omutasi_tanggal} — {ctxMenu.row.omutasi_bu}</p>
            </div>

            <button onClick={() => openView(ctxMenu.row)}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left">
              <Eye className="w-4 h-4 text-blue-500 flex-shrink-0" />
              <span>Lihat Detail</span>
            </button>
            {ctxMenu.row.omutasi_status === 'Draft' && (
              <button onClick={() => openEdit(ctxMenu.row)}
                className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left">
                <Pencil className="w-4 h-4 text-gray-500 flex-shrink-0" />
                <span>Edit</span>
              </button>
            )}
            <button onClick={() => { setAuditRow(ctxMenu.row); setAuditOpen(true); setCtxMenu(null) }}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left">
              <History className="w-4 h-4 text-purple-500 flex-shrink-0" />
              <span>Audit Trail</span>
            </button>

            {ctxMenu.row.omutasi_status === 'Draft' && (
              <>
                <div className="h-px bg-gray-100 my-1" />
                <button onClick={() => quickUpdateStatus(ctxMenu.row.omutasi_id, 'Submitted')}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-blue-50 hover:text-blue-700 transition-colors text-left text-blue-600">
                  <Send className="w-4 h-4 flex-shrink-0" />
                  <span>Submit</span>
                </button>
              </>
            )}
            {ctxMenu.row.omutasi_status === 'Submitted' && (user?.user_groupid === '1' || user?.user_groupid === '8') && (
              <>
                <div className="h-px bg-gray-100 my-1" />
                <button onClick={() => quickUpdateStatus(ctxMenu.row.omutasi_id, 'Approved')}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-green-50 hover:text-green-700 transition-colors text-left text-green-600">
                  <CheckCircle className="w-4 h-4 flex-shrink-0" />
                  <span>Approve</span>
                </button>
                <button onClick={() => quickUpdateStatus(ctxMenu.row.omutasi_id, 'Rejected')}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-red-50 hover:text-red-700 transition-colors text-left text-red-600">
                  <XCircle className="w-4 h-4 flex-shrink-0" />
                  <span>Reject</span>
                </button>
              </>
            )}

            {!['Submitted', 'Approved'].includes(ctxMenu.row.omutasi_status) && (
              <>
                <div className="h-px bg-gray-100 my-1" />
                <button onClick={() => promptDelete([ctxMenu.row.omutasi_id])}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-red-50 hover:text-red-700 transition-colors text-left text-red-600">
                  <Trash2 className="w-4 h-4 flex-shrink-0" />
                  <span>Hapus</span>
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* ── Add / Edit / Approval Modal ────────────────────────────────────── */}
      {(() => {
        const isDraft     = formStatus === 'Draft'
        const isSubmitted = formStatus === 'Submitted'
        const isReadOnly  = !isDraft  // Submitted/Approved/Rejected tidak bisa edit

        const modalFooter = (
          <div className="flex items-center justify-between px-5 py-3 border-t border-gray-200">
            {/* kiri: badge status */}
            <span className={`text-[11px] px-2 py-0.5 rounded font-medium ${STATUS_COLOR[formStatus] ?? 'bg-gray-100 text-gray-500'}`}>
              {formStatus || 'Draft'}
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>
                Tutup
              </Button>
              {isDraft && (
                <>
                  <Button variant="outline" size="sm" onClick={handleClickSimpan} disabled={formSaving}>
                    {formSaving ? 'Menyimpan...' : 'Simpan'}
                  </Button>
                  <Button variant="primary" size="sm" icon={<Send className="w-3.5 h-3.5" />}
                    onClick={handleClickPost} disabled={formSaving}>
                    Post
                  </Button>
                </>
              )}
              {isSubmitted && canApprove && (
                <>
                  <Button variant="danger" size="sm" icon={<XCircle className="w-3.5 h-3.5" />}
                    onClick={() => { setApprovalCatatan(''); setApprovalAction('Rejected') }} disabled={formSaving}>
                    Tolak
                  </Button>
                  <Button size="sm" icon={<CheckCircle className="w-3.5 h-3.5" />}
                    onClick={() => { setApprovalCatatan(''); setApprovalAction('Approved') }} disabled={formSaving}
                    className="bg-green-600 hover:bg-green-700 text-white border-green-600">
                    Terima
                  </Button>
                </>
              )}
            </div>
          </div>
        )

        return (
          <Modal
            open={formOpen}
            onClose={() => setFormOpen(false)}
            title={formData.omutasi_id ? 'Edit Surat Pesanan' : 'Tambah Surat Pesanan'}
            width={900} centered bodyPadding={false}
            headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
            footer={modalFooter}
          >
            <div className="flex flex-col">
              {/* Header fields */}
              <div className="px-5 py-4 grid grid-cols-2 gap-4 border-b border-gray-200">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal <span className="text-red-500">*</span></label>
                  <input type="date" value={formData.omutasi_tanggal} disabled={isReadOnly}
                    onChange={(e) => setFormData((f) => ({ ...f, omutasi_tanggal: e.target.value }))}
                    className="w-full h-8 border border-gray-300 rounded px-2 text-sm text-gray-700 focus:outline-none focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-400" />
                </div>
                <div style={{ zoom: '90%' }}>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Cabang</label>
                  <Input value={selectedCabangNama} readOnly className="bg-gray-50 text-gray-500 cursor-default" />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Keterangan <span className="text-red-500">*</span>
                  </label>
                  <textarea value={formData.omutasi_keterangan} disabled={isReadOnly}
                    onChange={(e) => { setFormData((f) => ({ ...f, omutasi_keterangan: e.target.value })); setFormErrors((e) => ({ ...e, keterangan: undefined })) }}
                    placeholder="Keterangan surat pesanan..." rows={2}
                    className={`w-full border rounded px-2 py-1.5 text-sm text-gray-700 resize-none focus:outline-none focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-400 ${formErrors.keterangan ? 'border-red-400 bg-red-50' : 'border-gray-300'}`} />
                  {formErrors.keterangan && <p className="mt-0.5 text-[11px] text-red-500">{formErrors.keterangan}</p>}
                </div>
              </div>

              {/* Detail items */}
              <div className="px-5 py-3">
                <ItemGrid.Toolbar
                  title="Item Produk"
                  editable={!isReadOnly}
                  onAddLine={addDetailRow}
                  onRemove={removeCheckedRows}
                  removeDisabled={checkedRows.size === 0}
                />
                {formErrors.items && <p className="mb-1.5 text-[11px] text-red-500">{formErrors.items}</p>}

                <ItemGrid.Root>
                  <ItemGrid.Table
                    gridCols={DETAIL_GRID_COLS}
                    allChecked={details.length > 0 && checkedRows.size === details.length}
                    onToggleAll={() => setCheckedRows((prev) =>
                      prev.size === details.length ? new Set() : new Set(details.map((_, i) => i))
                    )}
                    emptyMessage={<>Belum ada item. Klik <span className="font-medium text-brand-600">Add line</span> untuk menambahkan produk.</>}
                    header={
                      <>
                        <ItemGrid.Th />
                        <ItemGrid.Th>Produk</ItemGrid.Th>
                        <ItemGrid.Th>Gudang</ItemGrid.Th>
                        <ItemGrid.Th align="right">Jumlah</ItemGrid.Th>
                        <ItemGrid.Th>Satuan</ItemGrid.Th>
                        <ItemGrid.Th />
                      </>
                    }
                  >
                    {details.map((d, idx) => (
                      <DetailRowItem
                        key={idx} idx={idx} row={d}
                        selected={selectedRowIdx === idx}
                        onSelectRow={setSelectedRowIdx}
                        checked={checkedRows.has(idx)}
                        onToggleCheck={toggleCheckedRow}
                        gudangOpts={gudangOpts}
                        onChange={handleDetailChange} onRemove={removeDetailRow}
                        readOnly={isReadOnly}
                      />
                    ))}
                  </ItemGrid.Table>
                </ItemGrid.Root>
              </div>

              {/* Approval log (jika ada) */}
              {approvalLogs.length > 0 && (
                <div className="px-5 pb-4">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Riwayat Approval</p>
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    {approvalLogs.map((a) => (
                      <div key={a.appr_id} className="flex items-start gap-3 px-3 py-2 border-b border-gray-100 last:border-b-0">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold flex-shrink-0 mt-0.5 ${
                          a.appr_action === 'Approved' ? 'bg-green-100 text-green-700' :
                          a.appr_action === 'Rejected' ? 'bg-red-100 text-red-700' :
                          'bg-blue-100 text-blue-700'}`}>
                          {a.appr_action}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-[12px] font-medium text-gray-700">{a.appr_username}</p>
                          {a.appr_catatan && <p className="text-[11px] text-gray-500 truncate">{a.appr_catatan}</p>}
                        </div>
                        <span className="text-[11px] text-gray-400 flex-shrink-0">{a.appr_datetime}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Attachment — hanya bisa dikelola setelah surat pesanan tersimpan (Draft) */}
              <div className="px-5 py-3 border-t border-gray-200">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Lampiran</span>
                    {formData.omutasi_id && !isReadOnly && (
                      <>
                        <span className="text-gray-300 select-none">|</span>
                        <input ref={attachmentInputRef} type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" className="hidden"
                          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleAttachmentUpload(f) }} />
                        <button type="button" onClick={() => attachmentInputRef.current?.click()} disabled={attachmentUploading}
                          className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-[12.5px] font-medium text-gray-900 hover:bg-gray-100 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed">
                          <Plus className="w-3.5 h-3.5" strokeWidth={2.5} /> {attachmentUploading ? 'Mengupload...' : 'Upload file'}
                        </button>
                      </>
                    )}
                  </div>
                  <span className="text-[11px] text-gray-400">JPG, PNG, WEBP, atau PDF · maks 5 MB</span>
                </div>

                {!formData.omutasi_id ? (
                  <p className="py-3 text-center text-[12px] border border-dashed border-gray-200 rounded-lg text-gray-400">
                    Simpan surat pesanan terlebih dahulu untuk melampirkan file.
                  </p>
                ) : attachments.length === 0 ? (
                  <p className="py-3 text-center text-[12px] border border-dashed border-gray-200 rounded-lg text-gray-400">
                    Belum ada lampiran.
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {attachments.map((att) => (
                      <div key={att.attachment_id}
                        className="flex items-center gap-2.5 px-3 py-2 text-[13px] border border-gray-200 rounded-lg">
                        <Paperclip className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                        <a href={`${API.suratPesananAttachmentServe}?attachment_id=${att.attachment_id}`}
                          target="_blank" rel="noreferrer"
                          className="flex-1 min-w-0 truncate text-brand-600 hover:underline">
                          {att.file_name}
                        </a>
                        <span className="text-gray-400 flex-shrink-0">{fmtFileSize(att.file_size)}</span>
                        {!isReadOnly && (
                          <button type="button" onClick={() => setDeleteAttachmentConfirm(att)}
                            className="text-gray-400 hover:text-red-500 transition-colors flex-shrink-0">
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Modal>
        )
      })()}

      {/* ── View Detail Modal ──────────────────────────────────────────────── */}
      <Modal open={viewOpen} onClose={() => setViewOpen(false)}
        title={`Detail — ${viewData?.master.omutasi_no ?? '...'}`}
        width={740} centered bodyPadding={false}
        footer={<div className="flex justify-end px-5 py-3"><Button variant="ghost" size="sm" onClick={() => setViewOpen(false)}>Tutup</Button></div>}
      >
        {viewLoading && <div className="py-12 text-center text-sm text-gray-400">Memuat data...</div>}
        {!viewLoading && viewData && (
          <div>
            <div className="px-5 py-4 grid grid-cols-2 gap-4 border-b border-gray-200">
              <div>
                <p className="text-xs text-gray-400 mb-0.5">No. Surat</p>
                <p className="font-semibold text-gray-800">{viewData.master.omutasi_no}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 mb-0.5">Tanggal</p>
                <p>{(() => { const t = viewData.master.omutasi_tanggal; if (!t) return '-'; const [y,m,d] = t.slice(0,10).split('-'); return `${d}-${m}-${y}` })()}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 mb-0.5">Status</p>
                <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${STATUS_COLOR[viewData.master.omutasi_status] ?? 'bg-gray-50 text-gray-500'}`}>
                  {viewData.master.omutasi_status}
                </span>
              </div>
              <div>
                <p className="text-xs text-gray-400 mb-0.5">Keterangan</p>
                <p className="text-gray-700">{viewData.master.omutasi_keterangan || '-'}</p>
              </div>
            </div>

            <div className="px-5 py-4">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-gray-500 text-xs uppercase tracking-wide">
                    <th className="text-left py-1.5 pr-3 w-7">#</th>
                    <th className="text-left py-1.5 pr-3">Produk</th>
                    <th className="text-left py-1.5 pr-3 w-28">Satuan</th>
                    <th className="text-left py-1.5 pr-3 w-28">Gudang</th>
                    <th className="text-right py-1.5 w-20">Jumlah</th>
                  </tr>
                </thead>
                <tbody>
                  {viewData.details.map((d, i) => (
                    <tr key={i} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                      <td className="py-2 pr-3 text-gray-400 text-xs">{i + 1}</td>
                      <td className="py-2 pr-3">
                        <div className="font-medium text-gray-800">{d.produk_nama ?? '-'}</div>
                        <div className="text-xs text-gray-400">{d.produk_kode}</div>
                      </td>
                      <td className="py-2 pr-3 text-gray-600">{d.domutasi_satuan || '-'}</td>
                      <td className="py-2 pr-3 text-gray-600">{d.domutasi_gudang || '-'}</td>
                      <td className="py-2 text-right font-semibold tabular-nums">{d.domutasi_jumlah}</td>
                    </tr>
                  ))}
                  {viewData.details.length === 0 && (
                    <tr><td colSpan={5} className="py-6 text-center text-sm text-gray-400">Tidak ada item</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-5 pb-4 text-xs text-gray-400 border-t border-gray-100 pt-3">
              Dibuat oleh: <span className="font-medium text-gray-600">{viewData.master.omutasi_creator || '-'}</span> pada {viewData.master.omutasi_date_create || '-'}
              {viewData.master.omutasi_update && (
                <> &nbsp;· Diupdate: <span className="font-medium text-gray-600">{viewData.master.omutasi_update}</span> pada {viewData.master.omutasi_date_update}</>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* ── Confirm Simpan (Draft) ─────────────────────────────────────────── */}
      <ConfirmDialog open={confirmSave} onClose={() => setConfirmSave(false)}
        onConfirm={() => { setConfirmSave(false); executeSave('Draft') }}
        title="Simpan sebagai Draft"
        message="Surat pesanan akan disimpan sebagai Draft dan masih dapat diedit kembali."
        confirmText="Simpan" loading={formSaving} />

      {/* ── Confirm Post (Submitted) ───────────────────────────────────────── */}
      <ConfirmDialog open={confirmPost} onClose={() => setConfirmPost(false)}
        onConfirm={() => { setConfirmPost(false); executeSave('Submitted') }}
        title="Post Surat Pesanan"
        message="Surat pesanan akan diubah ke status Submitted dan tidak dapat diedit kembali. Lanjutkan?"
        confirmText="Post" variant="primary" loading={formSaving} />

      {/* ── Approval Dialog (Terima / Tolak) ───────────────────────────────── */}
      <Modal
        open={approvalAction !== null}
        onClose={() => setApprovalAction(null)}
        title={approvalAction === 'Approved' ? 'Terima Surat Pesanan' : 'Tolak Surat Pesanan'}
        width={440} centered
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setApprovalAction(null)} disabled={formSaving}>Batal</Button>
            <Button
              size="sm"
              className={approvalAction === 'Approved' ? 'bg-green-600 hover:bg-green-700 text-white border-green-600' : ''}
              variant={approvalAction === 'Rejected' ? 'danger' : 'primary'}
              onClick={executeApproval}
              disabled={formSaving}
            >
              {formSaving ? 'Memproses...' : (approvalAction === 'Approved' ? 'Terima' : 'Tolak')}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4">
          <p className="text-sm text-gray-600 mb-3">
            {approvalAction === 'Approved'
              ? 'Konfirmasi penerimaan surat pesanan ini. Tambahkan catatan jika diperlukan.'
              : 'Berikan alasan penolakan surat pesanan ini (opsional).'}
          </p>
          <label className="block text-xs font-medium text-gray-600 mb-1">Catatan</label>
          <textarea
            value={approvalCatatan}
            onChange={(e) => setApprovalCatatan(e.target.value)}
            placeholder="Catatan (opsional)..."
            rows={3}
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-gray-700 resize-none focus:outline-none focus:border-brand-400"
            autoFocus
          />
        </div>
      </Modal>

      {/* ── Confirm Delete ─────────────────────────────────────────────────── */}
      <ConfirmDialog open={deleteConfirm} onClose={() => setDeleteConfirm(false)} onConfirm={handleDelete}
        title="Hapus Surat Pesanan"
        message={`Yakin ingin menghapus ${deleteIds.length} surat pesanan? Data yang sudah Approved tidak dapat dihapus. Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus" variant="danger" loading={deleting} />

      {/* ── Confirm Delete Attachment ─────────────────────────────────────── */}
      <ConfirmDialog
        open={!!deleteAttachmentConfirm}
        onClose={() => setDeleteAttachmentConfirm(null)}
        onConfirm={() => deleteAttachmentConfirm && handleAttachmentDelete(deleteAttachmentConfirm)}
        title="Hapus Attachment"
        message={`Hapus file "${deleteAttachmentConfirm?.file_name}"?`}
        confirmText="Hapus" variant="danger" />

      {/* ── Audit trail per record ─────────────────────────────────────────── */}
      {auditRow && (
        <AuditTrailModal open={auditOpen} onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Surat Pesanan" refLabel={auditRow.omutasi_no}
          endpoint={`${API.suratPesananAuditTrail}?order_id=${auditRow.omutasi_id}`} />
      )}

      {/* ── Module audit trail ─────────────────────────────────────────────── */}
      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="SuratPesanan" />
    </div>
  )
}
