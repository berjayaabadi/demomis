import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, ChevronDown, Check, Send, Trash2, History, ShieldCheck, CheckCircle2, AlertCircle, Undo2, Printer, Upload, Download, FileUp, FileDown, Paperclip, FileText } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/context/PermissionContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { DatePicker } from '@/components/ui/date-picker'
import { SelectSearch } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { type Cabang } from '@/components/ui/cabang-select'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { STATUS_BADGE, STATUS_LABEL, STATUS_OPTS } from './inventory-status-shared'
import { fetchAndPrintBomJournal, type Attachment, fmtFileSize } from './bom-journal-shared'

// ─── Types ────────────────────────────────────────────────────────────────────
interface CabangListResponse { success: boolean; results: Cabang[] }
interface JournalName { value: string; label: string; name: string; description: string }
interface SearchOption { value: string; label: string; produk_id?: string; produk_satuan_pakai?: string; produk_satuan_beli?: string; produk_racikan?: number | string }
interface DepartemenOption { value: string; label: string; departemen_tipe?: string }

interface BomHeaderRow {
  bom_id: string; bom_number: string; journal_name: string; journal_name_id?: string | number
  bom_date: string; cabang: string; description: string
  status: 'Not Posted' | 'Waiting Approval' | 'Posted' | 'Reversed'
  total_qty: number | string | null; total_value: number | string | null; master_count: number | string
  created_by: string | null; created_at: string | null; posted_by: string | null; posted_at: string | null
  approval_requested_by?: string | null; approval_requested_at?: string | null
  approved_by?: string | null; approved_at?: string | null
  departemen_id?: string | number | null; departemen_nama?: string | null
}
interface SrvLine { line_id: string; produk_id: string; produk_kode: string; produk_nama: string; gudang_kode: string; satuan_nama: string | null; qty_per_unit: number | string; keterangan: string | null; produk_racikan?: number | string | null }
interface SrvMaster { master_kode: string; master_qty: number | string; master_gudang_kode?: string | null; master_nama: string; lines: SrvLine[] }

interface FormLine { key: number; produk_id: string; produk_kode: string; produk_nama: string; gudang_kode: string; satuan: string; qty_per_unit: string; is_racikan?: boolean }
interface FormMaster { key: number; master_kode: string; master_nama: string; master_qty: string; master_gudang_kode: string; expanded: boolean; lines: FormLine[] }
interface GudangOption { value: string; label: string }

interface ValidatePreviewLine { produk_kode: string; produk_nama: string; gudang: string; qty_change: number | string; stok_before: number | string; stok_after: number | string; master_kode: string }
interface ValidateResult { ok: boolean; message: string; lines: ValidatePreviewLine[] }


function fmtNum(v: number | string | null | undefined) { if (v == null || v === '') return '-'; const n = parseFloat(String(v)); return isNaN(n) ? '-' : n.toLocaleString('id-ID', { maximumFractionDigits: 4 }) }
function today() { return new Date().toISOString().slice(0, 10) }

// Badge kecil "Racikan" — komponen yang dirinya sendiri produk racikan
// (punya resep sendiri, multi-level) harus sudah di-assemble dulu via BOM
// Journal terpisah; badge ini murni informasional di UI (lihat juga pesan
// guard stok di BomJournal::checkPostable()).
function RacikanBadge() {
  return <span className="px-1 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700 flex-shrink-0">Racikan</span>
}

// ─── Produk search input (komponen) ──────────────────────────────────────────
function ProdukSearchInput({ value, onPick, placeholder, isRacikan }: { value: string; onPick: (o: SearchOption) => void; placeholder: string; isRacikan?: boolean }) {
  const [q, setQ] = useState(value)
  const [results, setResults] = useState<SearchOption[]>([])
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => { setQ(value) }, [value])
  useEffect(() => { if (!open) return; function h(e: MouseEvent) { if (wrapRef.current?.contains(e.target as Node)) return; setOpen(false) } document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h) }, [open])
  function search(val: string) {
    setQ(val); clearTimeout(timerRef.current)
    if (!val.trim()) { setResults([]); setOpen(false); return }
    timerRef.current = setTimeout(async () => {
      const r = await apiFetch<{ success: boolean; results: SearchOption[] }>(`${API.bomJournalProdukSearch}?query=${encodeURIComponent(val)}`)
      setResults(r.results ?? []); setOpen((r.results ?? []).length > 0)
    }, 200)
  }
  return (
    <div ref={wrapRef} className="relative flex items-center gap-1">
      <input type="text" value={q} onChange={e => search(e.target.value)} onFocus={() => { if (q && results.length) setOpen(true) }}
        placeholder={placeholder} className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400" />
      {isRacikan && <RacikanBadge />}
      {open && results.length > 0 && createPortal(
        <div style={{ position: 'fixed', zIndex: 300000, top: (wrapRef.current?.getBoundingClientRect().bottom ?? 0) + 2, left: wrapRef.current?.getBoundingClientRect().left ?? 0, width: Math.max(300, wrapRef.current?.getBoundingClientRect().width ?? 300) }}
          className="bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto">
          {results.map(o => (
            <button key={o.value} type="button" onMouseDown={() => { onPick(o); setOpen(false) }}
              className="w-full flex items-center gap-1.5 text-left px-3 py-1.5 text-[12px] border-b border-gray-50 last:border-b-0 hover:bg-brand-50 hover:text-brand-700 transition-colors">
              <span className="text-gray-400 mr-1.5">[{o.value}]</span><span className="font-medium">{o.label}</span>
              {Number(o.produk_racikan) === 1 && <RacikanBadge />}
            </button>
          ))}
        </div>, document.body)}
    </div>
  )
}

// ─── Satuan select (komponen) — dropdown tervalidasi, bukan lagi teks bebas.
// Opsi diambil dari satuan dasar produk + satuan alternatif dari satuan_konversi.
interface SatuanOption { value: string; label: string }
function SatuanSelect({ produkId, value, onChange }: { produkId: string; value: string; onChange: (v: string) => void }) {
  const [options, setOptions] = useState<SatuanOption[]>([])
  useEffect(() => {
    if (!produkId) { setOptions([]); return }
    let cancelled = false
    apiFetch<{ success: boolean; results: SatuanOption[] }>(`${API.bomJournalSatuanList}?produk_id=${encodeURIComponent(produkId)}`)
      .then(r => { if (!cancelled) setOptions(r.results ?? []) }).catch(() => { if (!cancelled) setOptions([]) })
    return () => { cancelled = true }
  }, [produkId])
  // Baris lama/dari resep bisa punya value yang belum ada di opsi (mis. resep
  // lama tersimpan sebelum satuan_konversi diatur) — tetap ditampilkan supaya
  // tidak menghilang diam-diam, meski dianggap "tidak dikenal" oleh backend.
  const hasValue = value !== '' && options.some(o => o.value === value)
  return (
    <select value={value} onChange={e => onChange(e.target.value)} disabled={!produkId}
      className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none bg-white focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-400">
      <option value="">— Satuan —</option>
      {!hasValue && value !== '' && <option value={value}>{value} (?)</option>}
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

// ─── Page ───────────────────────────────────────────────────────────────────────
export default function BomJournalPage() {
  const { user } = useAuth()
  const { canDo } = usePermissions()
  const canPost = canDo('/inventory/bom-journal', 'S')
  const canCreate = canDo('/inventory/bom-journal', 'C')
  const canUpdate = canDo('/inventory/bom-journal', 'U')
  const canDelete = canDo('/inventory/bom-journal', 'D')

  const [data, setData] = useState<BomHeaderRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [limit] = useState(20)
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState(user?.user_cabang ?? '')
  const [cabangOpen, setCabangOpen] = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // Form
  const [formOpen, setFormOpen] = useState(false)
  const [formSaving, setFormSaving] = useState(false)
  const [journalNames, setJournalNames] = useState<JournalName[]>([])
  const [formNameId, setFormNameId] = useState('')
  const [formDate, setFormDate] = useState(today())
  const [formCabang, setFormCabang] = useState('')
  const [formDepartemenId, setFormDepartemenId] = useState('')
  const [departemenOpts, setDepartemenOpts] = useState<DepartemenOption[]>([])
  const [gudangOpts, setGudangOpts] = useState<GudangOption[]>([])
  const [formDesc, setFormDesc] = useState('')
  const [formMasters, setFormMasters] = useState<FormMaster[]>([])
  const [formEditId, setFormEditId] = useState<string | null>(null)
  const keyRef = useRef(0)
  const [savePostConfirm, setSavePostConfirm] = useState(false)
  const [validating, setValidating] = useState(false)
  const [validateResult, setValidateResult] = useState<ValidateResult | null>(null)
  // master picker (untuk tambah master)
  const [addMasterQ, setAddMasterQ] = useState('')
  const [addMasterResults, setAddMasterResults] = useState<SearchOption[]>([])
  const [addMasterOpen, setAddMasterOpen] = useState(false)
  const addMasterRef = useRef<HTMLDivElement>(null)
  const addTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  // Import Lines (mengisi grid komponen 1 master dari Excel) — dipicu per
  // master (bukan seluruh dokumen), krn 1 BOM Journal bisa berisi banyak
  // master independen.
  const [importLinesOpen, setImportLinesOpen] = useState(false)
  const [importLinesMasterIdx, setImportLinesMasterIdx] = useState<number | null>(null)
  const [importLinesFile, setImportLinesFile] = useState<File | null>(null)
  const [importingLines, setImportingLines] = useState(false)
  const [importLinesMode, setImportLinesMode] = useState<'replace' | 'append'>('append')
  const [importLinesResult, setImportLinesResult] = useState<{ message: string; row_errors?: string[]; skipped_empty?: number; imported?: number } | null>(null)
  const [downloadingSample, setDownloadingSample] = useState(false)
  const [exporting, setExporting] = useState(false)

  // Document Attachment — hanya relevan saat mode Edit Draft (bom_id sudah ada).
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [attachmentUploading, setAttachmentUploading] = useState(false)
  const [deleteAttachmentConfirm, setDeleteAttachmentConfirm] = useState<Attachment | null>(null)
  const attachmentInputRef = useRef<HTMLInputElement>(null)

  // Detail / post / audit
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailHeader, setDetailHeader] = useState<BomHeaderRow | null>(null)
  const [detailMasters, setDetailMasters] = useState<SrvMaster[]>([])
  const [postConfirm, setPostConfirm] = useState<BomHeaderRow | null>(null)
  const [auditOpen, setAuditOpen] = useState(false)
  const [auditRow, setAuditRow] = useState<BomHeaderRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // Selection & delete (hanya Draft)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Reverse (hanya Posted)
  const [reverseConfirm, setReverseConfirm] = useState<BomHeaderRow | null>(null)
  const [reversing, setReversing] = useState(false)

  // Approve / Cancel pengajuan (hanya Waiting Approval)
  const [approveConfirm, setApproveConfirm] = useState(false)
  const [approving, setApproving] = useState(false)
  const [cancelApprovalConfirm, setCancelApprovalConfirm] = useState(false)
  const [cancelingApproval, setCancelingApproval] = useState(false)

  // ── Cabang ──
  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang); setFormCabang(user.user_cabang)
    if (user.user_groupid === '1') apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll).then(r => setCabangList((r.results ?? []).filter(c => c.cabang_kode !== 'ALL'))).catch(() => {})
    else apiFetch<CabangListResponse>(API.cabangList).then(r => { if (r.success) setCabangList(r.results ?? []) }).catch(() => {})
  }, [user])
  useEffect(() => { if (!cabangOpen) return; function h(e: MouseEvent) { if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false) } document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h) }, [cabangOpen])
  useEffect(() => { if (!addMasterOpen) return; function h(e: MouseEvent) { if (addMasterRef.current?.contains(e.target as Node)) return; setAddMasterOpen(false) } document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h) }, [addMasterOpen])
  const selectedCabangNama = cabangList.find(c => c.cabang_kode === selectedCabang)?.cabang_nama || user?.user_cabangnama || '—'

  // ── Journal names ──
  useEffect(() => {
    const cab = formCabang || selectedCabang
    if (!cab) return
    apiFetch<{ success: boolean; results: JournalName[] }>(API.bomJournalNames, { method: 'POST', body: toFormBody({ cabang: cab }) })
      .then(r => { if (r.success) setJournalNames(r.results ?? []) }).catch(() => {})
  }, [formCabang, selectedCabang])

  // Departemen (financial dimension opsional) — statis, tidak bergantung cabang.
  useEffect(() => {
    apiFetch<{ success: boolean; results: DepartemenOption[] }>(API.inventoryJournalDepartemenList)
      .then(r => { if (r.success) setDepartemenOpts(r.results ?? []) }).catch(() => {})
  }, [])

  // Gudang (utk selector output master) — per cabang.
  useEffect(() => {
    const cab = formCabang || selectedCabang
    if (!cab) return
    apiFetch<{ success: boolean; results: { gudang_kode: string; gudang_nama: string }[] }>(
      API.gudangList, { method: 'POST', body: toFormBody({ gudang_cabang: cab, limit: '200' }) })
      .then(r => { if (r.success) setGudangOpts((r.results ?? []).map(g => ({ value: g.gudang_kode, label: g.gudang_nama || g.gudang_kode }))) })
      .catch(() => {})
  }, [formCabang, selectedCabang])

  // ── List ──
  const fetchData = useCallback(async (pg: number, cab: string, q: string, lim: number, st: string, dFrom: string, dTo: string, srt: { field: string; dir: SortDir } | null = null) => {
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim), cabang: cab, query: q, status: st, date_from: dFrom, date_to: dTo }
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<{ success: boolean; total: number; results: BomHeaderRow[] }>(API.bomJournalList, { method: 'POST', body: toFormBody(body) })
      if (r.success) { setData(r.results ?? []); setTotal(r.total ?? 0) } else setError('Gagal memuat data.')
    } catch { setError('Gagal memuat data.') } finally { setLoading(false) }
  }, [])
  useEffect(() => { if (selectedCabang) fetchData(page, selectedCabang, search, limit, filterStatus, dateFrom, dateTo, sort) }, [page, selectedCabang, search, limit, filterStatus, dateFrom, dateTo, sort, fetchData])
  useEffect(() => { setPage(1) }, [selectedCabang, search, filterStatus, dateFrom, dateTo])
  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setFilterStatus(''); setDateFrom(''); setDateTo(''); setPage(1) }

  // ── Form ──
  function openCreate() {
    setFormEditId(null); setAuditRow(null)
    setFormNameId(''); setFormDate(today()); setFormCabang(selectedCabang); setFormDepartemenId(''); setFormDesc('')
    setFormMasters([]); setAddMasterQ(''); setValidateResult(null)
    setAttachments([]) // BOM belum tersimpan -> belum bisa attach, list kosong
    setFormOpen(true)
  }

  // ── Attachment ──
  async function fetchAttachments(bomId: string) {
    const r = await apiFetch<{ success: boolean; results: Attachment[] }>(`${API.bomJournalAttachmentList}?bom_id=${bomId}`)
    if (r.success) setAttachments(r.results ?? [])
  }
  async function handleAttachmentUpload(file: File) {
    if (!formEditId) return
    setAttachmentUploading(true)
    try {
      const fd = new FormData()
      fd.append('bom_id', formEditId)
      fd.append('file', file)
      const r = await apiFetch<{ success: boolean; message: string }>(API.bomJournalAttachmentUpload, { method: 'POST', body: fd })
      if (r.success) { toast.success(r.message); fetchAttachments(formEditId) }
      else toast.error(r.message ?? 'Gagal upload file.')
    } catch { toast.error('Gagal upload file.') }
    finally {
      setAttachmentUploading(false)
      if (attachmentInputRef.current) attachmentInputRef.current.value = ''
    }
  }
  async function handleAttachmentDelete(att: Attachment) {
    setDeleteAttachmentConfirm(null)
    const r = await apiFetch<{ success: boolean; message: string }>(API.bomJournalAttachmentDelete, {
      method: 'POST', body: toFormBody({ attachment_id: att.attachment_id }),
    })
    if (r.success) { toast.success(r.message); if (formEditId) fetchAttachments(formEditId) }
    else toast.error(r.message ?? 'Gagal menghapus attachment.')
  }

  // Tambah master → auto-fill komponen dari produk_racikan.
  async function addMaster(o: SearchOption) {
    setAddMasterQ(''); setAddMasterOpen(false)
    if (formMasters.some(m => m.master_kode === o.value)) { toast.error('Master sudah ada di journal ini.'); return }
    let lines: FormLine[] = []
    try {
      const r = await apiFetch<{ success: boolean; results: { produk_id: string; produk_kode: string; produk_nama: string; satuan_nama: string; qty_per_unit: string; gudang_kode: string; produk_racikan?: number | string }[] }>(
        `${API.bomJournalRacikan}?master_kode=${encodeURIComponent(o.value)}&cabang=${encodeURIComponent(formCabang)}`)
      if (r.success) lines = (r.results ?? []).map(x => ({ key: ++keyRef.current, produk_id: String(x.produk_id ?? ''), produk_kode: x.produk_kode, produk_nama: x.produk_nama ?? x.produk_kode, gudang_kode: x.gudang_kode ?? '', satuan: x.satuan_nama ?? '', qty_per_unit: String(Number(x.qty_per_unit) || 0), is_racikan: Number(x.produk_racikan) === 1 }))
    } catch { /* biarkan kosong */ }
    setFormMasters(prev => [...prev, { key: ++keyRef.current, master_kode: o.value, master_nama: o.label, master_qty: '1', master_gudang_kode: '', expanded: false, lines: lines.length ? lines : [newLine()] }])
  }
  function searchAddMaster(val: string) {
    setAddMasterQ(val); clearTimeout(addTimerRef.current)
    if (!val.trim()) { setAddMasterResults([]); setAddMasterOpen(false); return }
    addTimerRef.current = setTimeout(async () => {
      const r = await apiFetch<{ success: boolean; results: SearchOption[] }>(`${API.bomJournalMasterSearch}?query=${encodeURIComponent(val)}&cabang=${encodeURIComponent(formCabang)}`)
      setAddMasterResults(r.results ?? []); setAddMasterOpen((r.results ?? []).length > 0)
    }, 200)
  }

  function newLine(): FormLine { return { key: ++keyRef.current, produk_id: '', produk_kode: '', produk_nama: '', gudang_kode: '', satuan: '', qty_per_unit: '' } }
  function updateMaster(mi: number, patch: Partial<FormMaster>) { setFormMasters(prev => { const n = [...prev]; n[mi] = { ...n[mi], ...patch }; return n }) }
  function removeMaster(mi: number) { setFormMasters(prev => prev.filter((_, i) => i !== mi)) }
  function toggleExpand(mi: number) { setFormMasters(prev => { const n = [...prev]; n[mi] = { ...n[mi], expanded: !n[mi].expanded }; return n }) }
  function updateLine(mi: number, li: number, patch: Partial<FormLine>) { setFormMasters(prev => { const n = [...prev]; const lines = [...n[mi].lines]; lines[li] = { ...lines[li], ...patch }; n[mi] = { ...n[mi], lines }; return n }) }
  function addLine(mi: number) { setFormMasters(prev => { const n = [...prev]; n[mi] = { ...n[mi], lines: [...n[mi].lines, newLine()] }; return n }) }
  function removeLine(mi: number, li: number) { setFormMasters(prev => { const n = [...prev]; n[mi] = { ...n[mi], lines: n[mi].lines.filter((_, i) => i !== li) }; return n }) }

  // ── Import Lines (mengisi grid komponen 1 master dari Excel) ─────────────
  function openImportLines(mi: number) {
    setImportLinesMasterIdx(mi)
    setImportLinesFile(null)
    setImportLinesResult(null)
    const hasFilledLines = formMasters[mi]?.lines.some(l => l.produk_id || l.qty_per_unit) ?? false
    setImportLinesMode(hasFilledLines ? 'append' : 'replace')
    setImportLinesOpen(true)
  }

  async function handleImportLines() {
    if (importLinesMasterIdx == null) return
    if (!formCabang) { toast.error('Cabang belum diketahui.'); return }
    if (!importLinesFile) { toast.error('File Excel wajib dipilih.'); return }

    setImportingLines(true)
    setImportLinesResult(null)
    try {
      const fd = new FormData()
      fd.append('cabang', formCabang)
      fd.append('file', importLinesFile)
      const r = await apiFetch<{
        success: boolean; message: string
        lines?: { produk_id: string; produk_kode?: string; produk_nama?: string; gudang_kode?: string; satuan_nama?: string; qty_per_unit: string }[]
        imported?: number; row_errors?: string[]; skipped_empty?: number
      }>(API.bomJournalImportLines, { method: 'POST', body: fd })

      setImportLinesResult({ message: r.message, row_errors: r.row_errors, skipped_empty: r.skipped_empty, imported: r.imported })
      if (!r.success) { toast.error(r.message ?? 'Gagal import.'); return }

      const imported: FormLine[] = (r.lines ?? []).map(l => ({
        key: ++keyRef.current, produk_id: String(l.produk_id), produk_kode: l.produk_kode ?? '', produk_nama: l.produk_nama ?? '',
        gudang_kode: l.gudang_kode ?? '', satuan: l.satuan_nama ?? '', qty_per_unit: String(Number(l.qty_per_unit) || 0),
      }))
      if (!imported.length) { toast.error('Tidak ada baris yang bisa dipakai.'); return }

      const mi = importLinesMasterIdx
      setFormMasters(prev => {
        const n = [...prev]
        const existing = n[mi]?.lines.filter(l => l.produk_id || l.qty_per_unit) ?? []
        n[mi] = { ...n[mi], lines: importLinesMode === 'replace' ? imported : [...existing, ...imported] }
        return n
      })

      toast.success(r.message)
      if (!r.row_errors?.length) setImportLinesOpen(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal import.')
    } finally {
      setImportingLines(false)
    }
  }

  async function handleDownloadImportLinesSample() {
    setDownloadingSample(true)
    try {
      const res = await fetch(API.bomJournalImportLinesSample, { credentials: 'include' })
      if (!res.ok) { toast.error('Gagal download sample.'); return }
      const blob = await res.blob()
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href; a.download = 'bom_journal_import_lines_sample.xlsx'
      document.body.appendChild(a); a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(href)
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setDownloadingSample(false)
    }
  }

  // ── Export daftar BOM Journal (filter aktif) ──────────────────────────────
  async function handleExport() {
    setExporting(true)
    try {
      const res = await fetch(API.bomJournalExport, {
        method: 'POST', credentials: 'include',
        body: toFormBody({ cabang: selectedCabang, query: search, status: filterStatus, date_from: dateFrom, date_to: dateTo }),
      })
      if (!res.ok) { toast.error('Gagal export.'); return }
      const blob = await res.blob()
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href; a.download = 'bom-journal-export.xlsx'
      document.body.appendChild(a); a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(href)
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setExporting(false)
    }
  }

  async function handleSave(doPost = false) {
    if (!formNameId)      { toast.error('Pilih Journal Name.'); return }
    if (!formDesc.trim()) { toast.error('Deskripsi wajib diisi.'); return }
    if (!formCabang)      { toast.error('Cabang wajib diisi.'); return }
    if (!formMasters.length) { toast.error('Tambahkan minimal satu produk racikan.'); return }
    const mastersPayload: { master_kode: string; master_qty: string; master_gudang_kode: string; lines: { produk_id: string; gudang_kode: string; satuan_nama: string; qty_per_unit: string }[] }[] = []
    for (const m of formMasters) {
      if (Number(m.master_qty) === 0) { toast.error(`Qty master ${m.master_kode} tidak boleh 0.`); return }
      if (!m.master_gudang_kode) { toast.error(`Gudang output untuk master ${m.master_kode} wajib dipilih.`); return }
      const valid = m.lines.filter(l => l.produk_id && l.qty_per_unit !== '' && Number(l.qty_per_unit) > 0)
      if (!valid.length) { toast.error(`Master ${m.master_kode} minimal punya satu komponen valid.`); return }
      for (const l of valid) if (!l.satuan) { toast.error(`Satuan komponen di ${m.master_kode} wajib diisi.`); return }
      mastersPayload.push({ master_kode: m.master_kode, master_qty: m.master_qty, master_gudang_kode: m.master_gudang_kode, lines: valid.map(l => ({ produk_id: l.produk_id, gudang_kode: l.gudang_kode, satuan_nama: l.satuan, qty_per_unit: l.qty_per_unit })) })
    }
    setFormSaving(true)
    try {
      const body = {
        bom_id: formEditId ?? '', journal_name_id: formNameId, bom_date: formDate, cabang: formCabang,
        departemen_id: formDepartemenId, description: formDesc, do_post: doPost ? '1' : '', masters: JSON.stringify(mastersPayload),
      }
      const r = await apiFetch<{ success: boolean; message: string; bom_id?: string | number }>(formEditId ? API.bomJournalUpdate : API.bomJournalCreate, { method: 'POST', body: toFormBody(body) })
      if (r.success) {
        toast.success(r.message)
        setSavePostConfirm(false)
        if (doPost) {
          setFormOpen(false)
        } else {
          // Simpan (Draft) saja: modal tetap terbuka, beralih ke mode Edit
          // supaya attachment langsung aktif tanpa perlu tutup-buka lagi.
          const newId = r.bom_id ? String(r.bom_id) : formEditId
          if (newId) { setFormEditId(newId); fetchAttachments(newId) }
        }
        fetchData(page, selectedCabang, search, limit, filterStatus, dateFrom, dateTo, sort)
      }
      else toast.error(r.message)
    } catch { toast.error('Gagal menyimpan data.') } finally { setFormSaving(false) }
  }

  async function openDetail(row: BomHeaderRow) {
    const r = await apiFetch<{ success: boolean; header: BomHeaderRow; masters: SrvMaster[] }>(`${API.bomJournalDetail}?bom_id=${row.bom_id}`)
    if (!r.success) { toast.error('Gagal memuat detail.'); return }
    setAuditRow(r.header)
    if (r.header.status === 'Not Posted') {
      setFormEditId(String(r.header.bom_id))
      setFormNameId(String(r.header.journal_name_id ?? ''))
      setFormDate(String(r.header.bom_date).slice(0, 10))
      setFormCabang(r.header.cabang); setFormDepartemenId(r.header.departemen_id != null ? String(r.header.departemen_id) : ''); setFormDesc(r.header.description ?? '')
      setFormMasters((r.masters ?? []).map(m => ({
        key: ++keyRef.current, master_kode: m.master_kode, master_nama: m.master_nama, master_qty: String(Number(m.master_qty) || 0), master_gudang_kode: m.master_gudang_kode ?? '', expanded: false,
        lines: m.lines.map(l => ({ key: ++keyRef.current, produk_id: String(l.produk_id), produk_kode: l.produk_kode, produk_nama: l.produk_nama, gudang_kode: l.gudang_kode ?? '', satuan: l.satuan_nama ?? '', qty_per_unit: String(Number(l.qty_per_unit) || 0), is_racikan: Number(l.produk_racikan) === 1 })),
      })))
      setValidateResult(null)
      setAttachments([])
      fetchAttachments(String(r.header.bom_id))
      setFormOpen(true)
      return
    }
    setDetailHeader(r.header); setDetailMasters(r.masters ?? []); setDetailOpen(true)
    fetchAttachments(String(r.header.bom_id))
  }

  async function handlePost(row: BomHeaderRow) {
    setPostConfirm(null)
    const r = await apiFetch<{ success: boolean; message: string; waiting_approval?: boolean }>(API.bomJournalPost, { method: 'POST', body: toFormBody({ bom_id: row.bom_id }) })
    if (r.success) {
      r.waiting_approval ? toast.info(r.message) : toast.success(r.message)
      fetchData(page, selectedCabang, search, limit, filterStatus, dateFrom, dateTo, sort)
    } else toast.error(r.message ?? 'Gagal posting.')
  }

  // ── Selection & Delete (Draft) ──
  const draftIds = data.filter(r => r.status === 'Not Posted').map(r => r.bom_id)
  function toggleSelect(id: string) { setSelectedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n }) }
  function toggleSelectAll() {
    if (selectedIds.size === draftIds.length && draftIds.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(draftIds))
  }
  const allSelected  = draftIds.length > 0 && selectedIds.size === draftIds.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < draftIds.length

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bomJournalDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(Array.from(selectedIds)) }),
      })
      if (r.success) {
        toast.success(r.message)
        setDeleteConfirm(false); setSelectedIds(new Set())
        fetchData(page, selectedCabang, search, limit, filterStatus, dateFrom, dateTo, sort)
      } else toast.error(r.message ?? 'Gagal menghapus.')
    } finally { setDeleting(false) }
  }

  // ── Validate / Post preview ──
  async function handleValidate() {
    if (!formEditId) return
    setValidating(true); setValidateResult(null)
    try {
      const r = await apiFetch<{ success: boolean; message: string; preview?: ValidatePreviewLine[] }>(API.bomJournalValidate, {
        method: 'POST', body: toFormBody({ bom_id: formEditId }),
      })
      setValidateResult({ ok: r.success, message: r.message, lines: r.preview ?? [] })
    } catch {
      setValidateResult({ ok: false, message: 'Gagal menghubungi server untuk validasi.', lines: [] })
    } finally { setValidating(false) }
  }

  // ── Reverse (Posted) ──
  async function handleReverse() {
    if (!reverseConfirm) return
    setReversing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bomJournalReverse, {
        method: 'POST', body: toFormBody({ bom_id: reverseConfirm.bom_id }),
      })
      if (!r.success) { toast.error(r.message ?? 'Gagal reverse.'); return }
      toast.success(r.message)
      setReverseConfirm(null); setDetailOpen(false)
      fetchData(page, selectedCabang, search, limit, filterStatus, dateFrom, dateTo, sort)
    } catch { toast.error('Gagal reverse BOM Journal.') }
    finally { setReversing(false) }
  }

  // ── Approve / Cancel pengajuan (Waiting Approval) ──
  async function handleApprove() {
    if (!detailHeader) return
    setApproving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bomJournalApprove, {
        method: 'POST', body: toFormBody({ bom_id: detailHeader.bom_id }),
      })
      if (!r.success) { toast.error(r.message ?? 'Gagal approve.'); return }
      toast.success(r.message)
      setApproveConfirm(false); setDetailOpen(false)
      fetchData(page, selectedCabang, search, limit, filterStatus, dateFrom, dateTo, sort)
    } catch { toast.error('Gagal approve BOM Journal.') }
    finally { setApproving(false) }
  }

  async function handleCancelApprovalRequest() {
    if (!detailHeader) return
    setCancelingApproval(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bomJournalCancelApprovalRequest, {
        method: 'POST', body: toFormBody({ bom_id: detailHeader.bom_id }),
      })
      if (!r.success) { toast.error(r.message ?? 'Gagal membatalkan pengajuan.'); return }
      toast.success(r.message)
      setCancelApprovalConfirm(false); setDetailOpen(false)
      fetchData(page, selectedCabang, search, limit, filterStatus, dateFrom, dateTo, sort)
    } catch { toast.error('Gagal membatalkan pengajuan.') }
    finally { setCancelingApproval(false) }
  }

  // ─── Render ───
  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'BOM Journal' }]}
        title={<span>BOM Journal (Produksi Racikan)</span>}
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button type="button" onClick={() => setCabangOpen(v => !v)} className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors">
              <span className="truncate">{selectedCabangNama}</span><ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                {cabangList.map(c => { const active = c.cabang_kode === selectedCabang; return (
                  <button key={c.cabang_id} type="button" onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false) }}
                    className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors', active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}>
                    <span className="flex-1 truncate">{c.cabang_nama}<span className="text-gray-400 font-normal"> - {c.cabang_kode}</span></span>{active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                  </button>) })}
              </div>
            )}
          </div>
        }
      />

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openCreate} style={{ zoom: '90%' }}>Baru</Button>
        )}
        {canDelete && (
          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0} onClick={() => setDeleteConfirm(true)} style={{ zoom: '90%' }}>
            Hapus{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
        )}
        <ToolbarDivider />
        <select value={filterStatus} onChange={e => { setFilterStatus(e.target.value); setPage(1) }} style={{ zoom: '90%' }} className="h-8 px-2 border border-gray-300 rounded text-[12px] bg-white text-gray-700 outline-none hover:border-brand-400 focus:border-brand-400">
          {STATUS_OPTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <ToolbarDivider />
        <div className="flex items-center gap-1.5" style={{ zoom: '90%' }}>
          <span className="text-[12px] text-gray-500 whitespace-nowrap">Dari</span>
          <div className="w-[140px]"><DatePicker value={dateFrom} onChange={v => { setDateFrom(v); setPage(1) }} placeholder="dd-mm-yyyy" /></div>
          <span className="text-[12px] text-gray-500 whitespace-nowrap">s/d</span>
          <div className="w-[140px]"><DatePicker value={dateTo} onChange={v => { setDateTo(v); setPage(1) }} placeholder="dd-mm-yyyy" /></div>
        </div>
        <ToolbarDivider />
        <ToolbarSearch value={searchInput} onChange={e => setSearchInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSearch()} placeholder="Cari no. BOM / deskripsi…" />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}><span className="hidden sm:inline">Reset</span></ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<FileDown className="w-3.5 h-3.5 text-emerald-600" />} onClick={handleExport} disabled={exporting}>
          <span className="hidden sm:inline">{exporting ? 'Mengekspor...' : 'Export'}</span>
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}><span className="hidden sm:inline">Audit Trail</span></ToolbarGhostButton>
      </Toolbar>

      <div className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<BomHeaderRow>
          className="border-t-0" rowHeight={TABLE_ROW_HEIGHT} fontSize={TABLE_FONT_SIZE}
          loading={loading} error={error} data={data} rowKey={r => r.bom_id} sort={sort} onSortChange={(s) => { setSort(s); setPage(1) }} externallySorted onRowClick={row => openDetail(row)}
          rowClassName={r => selectedIds.has(r.bom_id) ? 'bg-blue-50' : undefined}
          columns={[
            {
              key: '_check',
              header: (
                <input type="checkbox" checked={allSelected}
                  ref={el => { if (el) el.indeterminate = someSelected }}
                  onChange={toggleSelectAll} className="cursor-pointer" />
              ),
              className: 'w-[36px]', align: 'center',
              cell: r => (
                <input type="checkbox" checked={selectedIds.has(r.bom_id)}
                  disabled={r.status !== 'Not Posted'}
                  title={r.status !== 'Not Posted' ? 'Hanya BOM Draft yang bisa dihapus' : undefined}
                  onChange={() => toggleSelect(r.bom_id)}
                  onClick={e => e.stopPropagation()} className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-30" />
              ),
            },
            { key: 'bom_number', header: 'No. BOM', sortable: true, className: 'w-[150px]', cell: r => <span className="font-medium text-brand-600">{r.bom_number}</span> },
            { key: 'bom_date', header: 'Tanggal', sortable: true, className: 'w-[100px]', cell: r => <span>{formatDate(r.bom_date)}</span> },
            { key: 'journal_name', header: 'Journal', sortable: true, className: 'w-[110px]', cell: r => <span>{r.journal_name}</span> },
            { key: 'description', header: 'Deskripsi', sortable: true, cell: r => <span className="text-gray-600">{r.description || '-'}</span> },
            { key: 'master_count', header: 'Racikan', sortable: true, className: 'w-[90px]', align: 'right', cell: r => <span className="text-gray-500">{r.master_count} master</span> },
            { key: 'total_qty', header: 'Qty', sortable: true, className: 'w-[90px]', align: 'right', cell: r => <span className="tabular-nums">{fmtNum(r.total_qty)}</span> },
            { key: 'total_value', header: 'HPP', sortable: true, className: 'w-[110px]', align: 'right', cell: r => <span className="tabular-nums">{fmtNum(r.total_value)}</span> },
            { key: 'status', header: 'Status', sortable: true, className: 'w-[90px]', align: 'center', cell: r => <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-medium ${STATUS_BADGE[r.status] ?? 'bg-gray-100 text-gray-700'}`}>{STATUS_LABEL[r.status] ?? r.status}</span> },
          ]}
        />
      </div>
      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage} onRefresh={() => fetchData(page, selectedCabang, search, limit, filterStatus, dateFrom, dateTo, sort)} />

      {/* ── Create / Edit Modal ── */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={formEditId ? 'Edit BOM Journal (Draft)' : 'Buat BOM Journal'} width={1080} centered bodyPadding={false}
        headerActions={formEditId && auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            {(formEditId ? canUpdate : canCreate) && (
              <Button variant="outline" size="sm" onClick={() => handleSave(false)} disabled={formSaving}>{formSaving ? 'Menyimpan...' : 'Simpan'}</Button>
            )}
            {formEditId && (
              <Button variant="outline" size="sm" onClick={handleValidate} disabled={formSaving || validating} className="gap-1.5"
                title="Uji coba posting tanpa benar-benar memposting">
                <ShieldCheck size={14} /> {validating ? 'Memvalidasi...' : 'Validate'}
              </Button>
            )}
            {canPost && (
              <Button variant="primary" size="sm" onClick={() => setSavePostConfirm(true)} disabled={formSaving} className="gap-1.5"><Send size={14} /> Post</Button>
            )}
          </div>
        }>
        <div className="flex flex-col">
          <div className="px-5 py-4 grid grid-cols-3 gap-4 border-b border-gray-200">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Journal Name <span className="text-red-500">*</span></label>
              <SelectSearch value={formNameId}
                onChange={v => { setFormNameId(v); const f = journalNames.find(n => n.value === v); if (f?.description && !formDesc) setFormDesc(f.description) }}
                options={journalNames.map(n => ({ value: n.value, label: n.name, sublabel: n.description }))} placeholder="— Pilih Name —" searchPlaceholder="Cari journal name..." clearable={false} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal <span className="text-red-500">*</span></label>
              <input type="date" value={formDate} onChange={e => setFormDate(e.target.value)}
                className="w-full h-8 border border-gray-300 rounded px-2 text-sm text-gray-700 focus:outline-none focus:border-brand-400 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Departemen <span className="text-gray-400 font-normal">(opsional)</span></label>
              <select value={formDepartemenId} onChange={e => setFormDepartemenId(e.target.value)}
                className="w-full h-8 border border-gray-300 rounded px-2 text-sm text-gray-700 bg-white focus:outline-none focus:border-brand-400">
                <option value="">— Tidak ada —</option>
                {departemenOpts.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </div>
            <div className="col-span-3">
              <label className="block text-xs font-medium text-gray-600 mb-1">Deskripsi <span className="text-red-500">*</span></label>
              <Input value={formDesc} onChange={e => setFormDesc(e.target.value)} placeholder="Deskripsi wajib diisi" />
            </div>
          </div>

          {/* ── Daftar Master Racikan ── */}
          <div className="px-5 py-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Produk Racikan</span>
              {/* Tambah master */}
              <div ref={addMasterRef} className="relative w-[280px]">
                <input type="text" value={addMasterQ} onChange={e => searchAddMaster(e.target.value)} onFocus={() => { if (addMasterQ && addMasterResults.length) setAddMasterOpen(true) }}
                  placeholder="+ Tambah produk racikan…" className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400" />
                {addMasterOpen && addMasterResults.length > 0 && createPortal(
                  <div style={{ position: 'fixed', zIndex: 300000, top: (addMasterRef.current?.getBoundingClientRect().bottom ?? 0) + 2, left: addMasterRef.current?.getBoundingClientRect().left ?? 0, width: Math.max(280, addMasterRef.current?.getBoundingClientRect().width ?? 280) }}
                    className="bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto">
                    {addMasterResults.map(o => (
                      <button key={o.value} type="button" onMouseDown={() => addMaster(o)} className="w-full text-left px-3 py-1.5 text-[12px] border-b border-gray-50 last:border-b-0 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                        <span className="text-gray-400 mr-1.5">[{o.value}]</span><span className="font-medium">{o.label}</span>
                      </button>
                    ))}
                  </div>, document.body)}
              </div>
            </div>

            {formMasters.length === 0 ? (
              <p className="py-6 text-center text-[12px] border border-dashed border-gray-200 rounded-lg text-gray-400">Cari & tambahkan produk racikan di atas. Komponen akan terisi otomatis, dan bisa diedit.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {formMasters.map((mst, mi) => {
                  const mQty = Math.abs(parseFloat(mst.master_qty) || 0)
                  return (
                    <div key={mst.key} className="border border-gray-200 rounded-lg overflow-hidden">
                      {/* Master header row */}
                      <div className="flex items-center gap-2 px-3 py-2 bg-blue-50/60">
                        <button type="button" onClick={() => toggleExpand(mi)} className="text-blue-700"><ChevronDown size={14} className={`transition-transform ${mst.expanded ? 'rotate-0' : '-rotate-90'}`} /></button>
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] font-semibold text-gray-800 truncate"><span className="font-mono text-gray-400 text-[11px] mr-1.5">{mst.master_kode}</span>{mst.master_nama}</div>
                          <div className="text-[11px] text-gray-400">{mst.lines.length} komponen{mQty ? ` · total = qty/unit × ${mQty}` : ''}</div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-gray-500">Gudang Output</span>
                          <select value={mst.master_gudang_kode} onChange={e => updateMaster(mi, { master_gudang_kode: e.target.value })}
                            className="h-7 w-[140px] px-2 text-[12px] border border-gray-300 rounded outline-none bg-white focus:border-brand-400">
                            <option value="">— Pilih —</option>
                            {gudangOpts.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
                          </select>
                          <span className="text-[11px] text-gray-500">Qty Master</span>
                          <input type="number" step="any" value={mst.master_qty} onChange={e => updateMaster(mi, { master_qty: e.target.value })}
                            className="h-7 w-[80px] px-2 text-[12px] text-right border border-gray-300 rounded outline-none focus:border-brand-400" />
                          <button type="button" onClick={() => removeMaster(mi)} className="p-1 text-gray-400 hover:text-red-500 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      </div>
                      {/* Komponen (expand) */}
                      {mst.expanded && (
                        <div className="px-2 pb-2">
                          <table className="w-full">
                            <thead>
                              <tr className="border-b border-gray-100 text-[11px] font-medium text-gray-500">
                                <th className="text-center px-2 py-1 w-7">#</th>
                                <th className="text-left px-2 py-1">Komponen (Produk)</th>
                                <th className="text-left px-2 py-1 w-[80px]">Satuan</th>
                                <th className="text-right px-2 py-1 w-[90px]">Qty / Unit</th>
                                <th className="text-right px-2 py-1 w-[100px]">Total</th>
                                <th className="w-8" />
                              </tr>
                            </thead>
                            <tbody>
                              {mst.lines.map((ln, li) => {
                                const per = parseFloat(ln.qty_per_unit) || 0
                                return (
                                  <tr key={ln.key} className="border-b border-gray-50 last:border-b-0">
                                    <td className="px-2 py-1 text-center text-[11px] text-gray-400">{li + 1}</td>
                                    <td className="px-2 py-1">
                                      <ProdukSearchInput value={ln.produk_nama} placeholder="Cari komponen…" isRacikan={ln.is_racikan}
                                        onPick={o => updateLine(mi, li, { produk_id: String(o.produk_id ?? ''), produk_kode: o.value, produk_nama: o.label, satuan: ln.satuan || o.produk_satuan_pakai || o.produk_satuan_beli || '', is_racikan: Number(o.produk_racikan) === 1 })} />
                                    </td>
                                    <td className="px-2 py-1"><SatuanSelect produkId={ln.produk_id} value={ln.satuan} onChange={v => updateLine(mi, li, { satuan: v })} /></td>
                                    <td className="px-2 py-1"><input type="number" min={0} step="any" value={ln.qty_per_unit} onChange={e => { const n = parseFloat(e.target.value); updateLine(mi, li, { qty_per_unit: e.target.value === '' ? '' : (isNaN(n) || n < 0 ? '0' : e.target.value) }) }} placeholder="0" className="h-7 w-full px-2 text-[12px] text-right border border-gray-300 rounded outline-none focus:border-brand-400" /></td>
                                    <td className="px-2 py-1 text-right font-mono text-[12px] text-gray-700 tabular-nums">{fmtNum(per * mQty)}</td>
                                    <td className="px-1 py-1 text-center"><button type="button" onClick={() => removeLine(mi, li)} className="p-1 text-gray-400 hover:text-red-500"><Trash2 className="w-3.5 h-3.5" /></button></td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                          <div className="mt-1 flex items-center gap-1.5">
                            <button type="button" onClick={() => addLine(mi)} className="inline-flex items-center gap-1 h-6 px-2.5 text-[11px] font-medium text-brand-600 border border-brand-200 bg-brand-50 rounded hover:bg-brand-100 transition-colors"><Plus className="w-3 h-3" strokeWidth={2.5} /> Tambah Komponen</button>
                            <button type="button" onClick={() => openImportLines(mi)} className="inline-flex items-center gap-1 h-6 px-2.5 text-[11px] font-medium text-gray-600 border border-gray-200 bg-gray-50 rounded hover:bg-gray-100 transition-colors"><FileUp className="w-3 h-3" strokeWidth={2.5} /> Import Komponen</button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            <p className="px-1 pb-1 pt-2 text-[11px] text-gray-400">Qty master <b>positif</b> = rakit (master +stok, komponen −stok). <b>Negatif</b> = bongkar (master −stok, komponen +stok). Total komponen = qty/unit × qty master.</p>
          </div>

          {/* ── Attachment — hanya bisa dikelola setelah BOM tersimpan (Draft) ── */}
          <div className="px-5 py-3 border-t border-gray-200">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5" /> Attachment
              </span>
              {formEditId && (
                <>
                  <input ref={attachmentInputRef} type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) handleAttachmentUpload(f) }} />
                  <button type="button" disabled={attachmentUploading}
                    onClick={() => attachmentInputRef.current?.click()}
                    className="inline-flex items-center gap-1 h-6 px-2.5 text-[12px] font-medium text-white bg-gray-800 rounded hover:bg-black transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                    <Upload className="w-3 h-3" strokeWidth={2.5} /> {attachmentUploading ? 'Mengupload...' : 'Upload File'}
                  </button>
                </>
              )}
            </div>
            {!formEditId ? (
              <p className="py-3 text-center text-[12px] border border-dashed border-gray-200 rounded-lg text-gray-400">
                Simpan BOM Journal terlebih dahulu untuk melampirkan file.
              </p>
            ) : attachments.length === 0 ? (
              <p className="py-3 text-center text-[12px] border border-dashed border-gray-200 rounded-lg text-gray-400">
                Belum ada attachment. Klik <strong className="text-gray-600">Upload File</strong> untuk melampirkan (JPG/PNG/WEBP/PDF, maks 5MB).
              </p>
            ) : (
              <div className="border border-gray-200 rounded-lg divide-y divide-gray-100 overflow-hidden">
                {attachments.map(att => (
                  <div key={att.attachment_id} className="flex items-center gap-2 px-3 py-1.5 text-[12px]">
                    <FileText className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                    <a href={`${API.bomJournalAttachmentServe}?attachment_id=${att.attachment_id}`}
                      target="_blank" rel="noreferrer"
                      className="flex-1 min-w-0 truncate text-brand-600 hover:underline">
                      {att.file_name}
                    </a>
                    <span className="text-gray-400 flex-shrink-0">{fmtFileSize(att.file_size)}</span>
                    <button type="button" onClick={() => setDeleteAttachmentConfirm(att)}
                      className="p-1 text-gray-400 hover:text-red-500 transition-colors flex-shrink-0">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── Hasil Validate / Post preview (dry-run, tidak mengubah data) ── */}
          {validateResult && (
            <div className="px-5 pb-3">
              <div className={cn('border rounded-lg overflow-hidden',
                validateResult.ok ? 'border-emerald-200 bg-emerald-50/40' : 'border-red-200 bg-red-50/40')}>
                <div className="flex items-start gap-2 px-3 py-2">
                  {validateResult.ok
                    ? <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                    : <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />}
                  <div className="min-w-0">
                    <p className={cn('text-[13px] font-medium', validateResult.ok ? 'text-emerald-800' : 'text-red-700')}>
                      {validateResult.message}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      Uji coba saja — belum ada data yang berubah. Klik <strong>Post</strong> untuk memposting sungguhan.
                    </p>
                  </div>
                </div>

                {validateResult.ok && validateResult.lines.length > 0 && (
                  <div className="border-t border-emerald-200 bg-white/70 overflow-x-auto">
                    <table className="w-full text-[12px]">
                      <thead>
                        <tr className="text-gray-500 text-[11px] uppercase tracking-wide border-b border-gray-200">
                          <th className="text-left px-3 py-1.5 whitespace-nowrap">Master</th>
                          <th className="text-left px-3 py-1.5 whitespace-nowrap">Produk</th>
                          <th className="text-right px-3 py-1.5 whitespace-nowrap">Perubahan</th>
                          <th className="text-left px-3 py-1.5 whitespace-nowrap">Gudang</th>
                          <th className="text-right px-3 py-1.5 whitespace-nowrap">Stok</th>
                        </tr>
                      </thead>
                      <tbody>
                        {validateResult.lines.map((l, i) => {
                          const change = Number(l.qty_change) || 0
                          const after = Number(l.stok_after) || 0
                          return (
                            <tr key={i} className="border-b border-gray-100 last:border-b-0">
                              <td className="px-3 py-1.5 font-mono text-gray-500 text-[11px]">{l.master_kode}</td>
                              <td className="px-3 py-1.5">
                                <span className="text-gray-800">{l.produk_nama}</span>
                                <span className="text-gray-400 ml-1.5 font-mono text-[11px]">{l.produk_kode}</span>
                              </td>
                              <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                                <span className={change < 0 ? 'text-red-600' : 'text-emerald-700'}>{change > 0 ? '+' : ''}{fmtNum(change)}</span>
                              </td>
                              <td className="px-3 py-1.5 font-mono text-gray-600 whitespace-nowrap">{l.gudang}</td>
                              <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                                <span className="text-gray-400">{fmtNum(l.stok_before)}</span>
                                <span className="text-gray-400 mx-1">→</span>
                                <span className={cn('font-medium', after < 0 ? 'text-red-600' : 'text-gray-800')}>{fmtNum(l.stok_after)}</span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* ── Detail Modal ── */}
      <Modal open={detailOpen} onClose={() => setDetailOpen(false)} title={`Detail BOM: ${detailHeader?.bom_number ?? ''}`} width={900} centered bodyPadding={false}
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-between items-center px-5 py-3">
            <div className="flex items-center gap-2">
              {(detailHeader?.status === 'Posted' || detailHeader?.status === 'Reversed') && (
                <Button variant="outline" size="sm" onClick={() => detailHeader && fetchAndPrintBomJournal(detailHeader.bom_id)} className="gap-1.5">
                  <Printer size={14} /> Cetak
                </Button>
              )}
              {detailHeader?.status === 'Posted' && canPost && (
                <Button variant="danger" size="sm" onClick={() => setReverseConfirm(detailHeader)} className="gap-1.5">
                  <Undo2 size={14} /> Reverse
                </Button>
              )}
              {detailHeader?.status === 'Waiting Approval' && (
                <>
                  <Button variant="primary" size="sm" onClick={() => setApproveConfirm(true)}>Approve &amp; Post</Button>
                  <Button variant="outline" size="sm" onClick={() => setCancelApprovalConfirm(true)}>Batalkan Pengajuan</Button>
                </>
              )}
            </div>
            <Button variant="ghost" size="sm" onClick={() => setDetailOpen(false)}>Tutup</Button>
          </div>
        }>
        {detailHeader && (
          <div>
            <div className="px-5 py-4 grid grid-cols-3 gap-4 border-b border-gray-200">
              <div><p className="text-xs text-gray-400 mb-0.5">Tanggal</p><p className="font-medium">{formatDate(detailHeader.bom_date)}</p></div>
              <div><p className="text-xs text-gray-400 mb-0.5">Journal Name</p><p className="font-medium">{detailHeader.journal_name}</p></div>
              <div><p className="text-xs text-gray-400 mb-0.5">Cabang</p><p className="font-medium">{detailHeader.cabang}</p></div>
              <div><p className="text-xs text-gray-400 mb-0.5">Departemen</p><p className="font-medium">{detailHeader.departemen_nama || '-'}</p></div>
              <div className="col-span-2"><p className="text-xs text-gray-400 mb-0.5">Deskripsi</p><p className="text-gray-700">{detailHeader.description || '-'}</p></div>
              <div><p className="text-xs text-gray-400 mb-0.5">Status</p><span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-medium ${STATUS_BADGE[detailHeader.status] ?? 'bg-gray-100 text-gray-700'}`}>{STATUS_LABEL[detailHeader.status] ?? detailHeader.status}</span> <span className="ml-2 text-xs text-gray-400">HPP {fmtNum(detailHeader.total_value)}</span></div>
              {detailHeader.posted_by && <div className="col-span-3"><p className="text-xs text-gray-400 mb-0.5">Posted Oleh</p><p className="text-gray-700">{detailHeader.posted_by} · {formatDateTime(detailHeader.posted_at)}</p></div>}
            </div>
            <div className="px-5 py-4 flex flex-col gap-3">
              {detailMasters.map((m, i) => {
                const mQty = Math.abs(Number(m.master_qty) || 0)
                return (
                  <div key={i} className="border border-gray-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-blue-50/60 flex items-center justify-between">
                      <div className="text-[13px] font-semibold text-gray-800"><span className="font-mono text-gray-400 text-[11px] mr-1.5">{m.master_kode}</span>{m.master_nama}</div>
                      <div className="text-[12px] text-gray-600">Gudang: <b>{m.master_gudang_kode || '-'}</b> · Qty Master: <b className="tabular-nums">{fmtNum(m.master_qty)}</b></div>
                    </div>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-100 text-gray-500 text-xs uppercase tracking-wide">
                          <th className="text-left py-1.5 px-3 w-7">#</th><th className="text-left py-1.5 px-3">Komponen</th>
                          <th className="text-left py-1.5 px-3 w-[80px]">Satuan</th><th className="text-right py-1.5 px-3 w-[90px]">Qty/Unit</th><th className="text-right py-1.5 px-3 w-[100px]">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.lines.map((ln, li) => (
                          <tr key={ln.line_id} className="border-b border-gray-50 last:border-b-0">
                            <td className="py-1.5 px-3 text-gray-400 text-xs">{li + 1}</td>
                            <td className="py-1.5 px-3 flex items-center gap-1.5"><span className="text-gray-800">{ln.produk_nama}</span> <span className="text-gray-400 text-xs">{ln.produk_kode}</span>{Number(ln.produk_racikan) === 1 && <RacikanBadge />}</td>
                            <td className="py-1.5 px-3 text-gray-600">{ln.satuan_nama || '-'}</td>
                            <td className="py-1.5 px-3 text-right font-mono tabular-nums">{fmtNum(ln.qty_per_unit)}</td>
                            <td className="py-1.5 px-3 text-right font-mono font-semibold tabular-nums">{fmtNum((Number(ln.qty_per_unit) || 0) * mQty)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              })}
              {detailMasters.length === 0 && <p className="py-6 text-center text-sm text-gray-400">Tidak ada master.</p>}
            </div>

            {/* Panel "Jurnal" (baris Buku Besar dokumen ini) sengaja TIDAK
                ditampilkan di sini — BOM Detail fokus pada master & bahan.
                Jurnalnya tetap terbentuk saat Post dan bisa dilihat lewat modul
                akuntansi (endpoint bom-journal/accounting masih tersedia). */}

            {/* ── Attachment (read-only — upload/hapus hanya saat Draft di form) ── */}
            <div className="px-5 pb-4">
              <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide flex items-center gap-1.5 mb-2">
                <Paperclip className="w-3.5 h-3.5" /> Attachment
              </span>
              {attachments.length === 0 ? (
                <p className="py-3 text-center text-[12px] border border-dashed border-gray-200 rounded-lg text-gray-400">
                  Tidak ada lampiran.
                </p>
              ) : (
                <div className="border border-gray-200 rounded-lg divide-y divide-gray-100 overflow-hidden">
                  {attachments.map(att => (
                    <div key={att.attachment_id} className="flex items-center gap-2 px-3 py-1.5 text-[12px]">
                      <FileText className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                      <a href={`${API.bomJournalAttachmentServe}?attachment_id=${att.attachment_id}`}
                        target="_blank" rel="noreferrer"
                        className="flex-1 min-w-0 truncate text-brand-600 hover:underline">
                        {att.file_name}
                      </a>
                      <span className="text-gray-400 flex-shrink-0">{fmtFileSize(att.file_size)}</span>
                      <span className="text-gray-400 flex-shrink-0">{att.uploaded_by || '-'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog open={!!postConfirm} onClose={() => setPostConfirm(null)} onConfirm={() => postConfirm && handlePost(postConfirm)}
        title="Post BOM Journal" message={`Post BOM ${postConfirm?.bom_number}? Setiap master dirakit/dibongkar: stok & cost layer diperbarui, jurnal dicatat.`} confirmText="Post" variant="primary" />
      <ConfirmDialog open={savePostConfirm} onClose={() => setSavePostConfirm(false)} onConfirm={() => handleSave(true)}
        title="Simpan & Post BOM" message="BOM akan langsung diposting untuk semua master. Lanjutkan?" confirmText="Post" variant="primary" loading={formSaving} />
      <ConfirmDialog open={deleteConfirm} onClose={() => setDeleteConfirm(false)} onConfirm={handleDelete}
        title="Hapus BOM Journal" message={`Hapus ${selectedIds.size} BOM Draft yang dipilih? Tindakan ini tidak dapat dibatalkan.`} confirmText="Hapus" variant="danger" loading={deleting} />
      <ConfirmDialog open={!!reverseConfirm} onClose={() => setReverseConfirm(null)} onConfirm={handleReverse}
        title="Reverse BOM Journal" message={`Reverse BOM ${reverseConfirm?.bom_number}? Stok, cost layer, dan jurnal akan dibalik ke kondisi sebelum Post.`} confirmText="Reverse" variant="danger" loading={reversing} />
      <ConfirmDialog open={approveConfirm} onClose={() => setApproveConfirm(false)} onConfirm={handleApprove}
        title="Approve & Post BOM" message={`Setujui BOM ${detailHeader?.bom_number}? BOM akan langsung diposting: stok dan cost layer diperbarui.`} confirmText="Approve & Post" variant="primary" loading={approving} />
      <ConfirmDialog open={cancelApprovalConfirm} onClose={() => setCancelApprovalConfirm(false)} onConfirm={handleCancelApprovalRequest}
        title="Batalkan Pengajuan Approval" message={`Batalkan pengajuan approval ${detailHeader?.bom_number}? BOM kembali ke status Draft dan bisa diedit lagi.`} confirmText="Batalkan Pengajuan" variant="danger" loading={cancelingApproval} />
      <ConfirmDialog open={!!deleteAttachmentConfirm} onClose={() => setDeleteAttachmentConfirm(null)}
        onConfirm={() => deleteAttachmentConfirm && handleAttachmentDelete(deleteAttachmentConfirm)}
        title="Hapus Attachment" message={`Hapus file "${deleteAttachmentConfirm?.file_name}"?`} confirmText="Hapus" variant="danger" />

      {auditRow && <AuditTrailModal open={auditOpen} onClose={() => setAuditOpen(false)} title="Riwayat Perubahan BOM Journal" refLabel={auditRow.bom_number} endpoint={`${API.bomJournalAuditTrail}?bom_id=${auditRow.bom_id}`} />}
      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="BomJournal" />

      {/* ── Import Lines (mengisi grid komponen 1 master dari Excel) ── */}
      <Modal
        open={importLinesOpen}
        onClose={importingLines ? () => {} : () => setImportLinesOpen(false)}
        title="Import Komponen — Isi Baris dari Excel"
        width={480}
        centered
        maxHeight="90vh"
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setImportLinesOpen(false)} disabled={importingLines}>Tutup</Button>
            <Button variant="primary" size="sm" icon={<Upload size={14} />} onClick={handleImportLines} disabled={importingLines || !importLinesFile}>
              {importingLines ? 'Membaca...' : 'Import'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div className="text-[12px] text-gray-500 bg-gray-50 border border-gray-200 rounded px-3 py-2 flex items-start justify-between gap-3">
            <p>
              Kolom Excel (baris 1 = header): <strong>Kode Produk, Gudang, Satuan, Qty per Unit, Keterangan</strong>.
              Baris masuk ke grid komponen master ini dan <strong>baru tersimpan saat Anda menekan Simpan/Post</strong>.
            </p>
            <Button
              variant="outline" size="sm"
              icon={<Download size={13} />}
              onClick={handleDownloadImportLinesSample}
              disabled={downloadingSample}
              className="flex-shrink-0 whitespace-nowrap"
            >
              {downloadingSample ? 'Mengunduh...' : 'Download Sample'}
            </Button>
          </div>

          {importLinesMasterIdx != null && (formMasters[importLinesMasterIdx]?.lines.some(l => l.produk_id || l.qty_per_unit) ?? false) && (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Baris yang sudah ada di grid</label>
              <div className="flex gap-3">
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-gray-700 cursor-pointer">
                  <input type="radio" name="bom-import-lines-mode" checked={importLinesMode === 'append'}
                    onChange={() => setImportLinesMode('append')} className="cursor-pointer" />
                  Tambahkan di bawah
                </label>
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-gray-700 cursor-pointer">
                  <input type="radio" name="bom-import-lines-mode" checked={importLinesMode === 'replace'}
                    onChange={() => setImportLinesMode('replace')} className="cursor-pointer" />
                  Ganti semua
                </label>
              </div>
            </div>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-gray-600">File Excel <span className="text-red-500">*</span></span>
            <input
              type="file"
              accept=".xlsx,.xlsm"
              disabled={importingLines}
              onChange={e => setImportLinesFile(e.target.files?.[0] ?? null)}
              className="block w-full text-[13px] text-gray-700 file:mr-3 file:h-8 file:px-3 file:rounded file:border-0 file:text-[12px] file:font-medium file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 transition-colors cursor-pointer"
            />
          </label>
          {importLinesFile && (
            <p className="text-[12px] text-green-700 bg-green-50 border border-green-200 rounded px-3 py-1.5">
              {importLinesFile.name} ({(importLinesFile.size / 1024).toFixed(1)} KB)
            </p>
          )}

          {importLinesResult && (
            <div className="text-[12px] border border-gray-200 rounded px-3 py-2 bg-gray-50">
              <p className="text-gray-700">{importLinesResult.message}</p>
              {!!importLinesResult.skipped_empty && (
                <p className="text-gray-500 mt-1">{importLinesResult.skipped_empty} baris kosong dilewati.</p>
              )}
              {!!importLinesResult.row_errors?.length && (
                <div className="mt-1.5 max-h-32 overflow-y-auto">
                  {importLinesResult.row_errors.map((e, i) => (
                    <p key={i} className="text-red-600">{e}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>
    </div>
  )
}
