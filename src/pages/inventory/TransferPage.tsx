import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, ChevronDown, Check, Send, History, X, ArrowRight, Paperclip, Trash2, Upload, FileText, ShieldCheck, CheckCircle2, AlertCircle } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { SelectSearch } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { type Cabang } from '@/components/ui/cabang-select'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { ItemGrid, GridSearchTrigger, cellInputCls, type GridSearchOption } from '@/components/ui/item-grid'
import {
  type TransferHeader, type TransferLine, type Attachment,
  STATUS_OPTS, STATUS_BADGE, STATUS_LABEL, fmtNum, today,
} from './transfer-shared'

// ─── Types ────────────────────────────────────────────────────────────────────

interface CabangListResponse { success: boolean; results: Cabang[] }
interface JournalName { value: string; label: string; name: string; description: string }
interface GudangOption { value: string; label: string }
interface ProdukOption { value: string; label: string; produk_kode: string; produk_satuan_pakai?: string; produk_satuan_beli?: string }

interface FormLine {
  key:           number
  produk_id:     string; produk_kode: string; produk_nama: string
  gudang_asal:   string
  gudang_tujuan: string
  satuan:        string
  satuanOpts:    { value: string; label: string }[]
  qty:           string
  keterangan:    string
}

// Hasil "Validate / Post preview" — dry-run dari API.inventoryTransferValidatePost.
interface ValidatePreviewLine {
  produk_kode:   string
  produk_nama:   string
  satuan_input:  string
  qty_input:     number
  satuan_dasar:  string
  qty_base:      number
  gudang_asal:   string
  asal_before:   number
  asal_after:    number
  gudang_tujuan: string
  tujuan_before: number
  tujuan_after:  number
}
interface ValidatePreview {
  ok:      boolean
  message: string
  lines:   ValidatePreviewLine[]
  /** Snapshot baris form saat validasi dijalankan — dipakai mendeteksi hasil
   *  yang sudah kedaluwarsa (user mengedit qty/gudang setelah validate). */
  snapshot: string
}

/** Ringkasan hasil import Excel — dipakai menampilkan error per baris. */
interface ImportResult {
  message:        string
  imported?:      number
  row_errors?:    string[]
  skipped_empty?: number
}

/** Baris hasil parse file Excel (belum tersimpan — hanya untuk mengisi grid). */
interface ImportedLine {
  produk_id:     string
  produk_kode:   string
  produk_nama:   string
  gudang_asal:   string
  gudang_tujuan: string
  satuan_nama:   string
  qty:           string
  keterangan:    string
}

/** Sidik jari baris form: berubah begitu produk/gudang/qty/satuan diubah. */
function linesFingerprint(lines: FormLine[]): string {
  return JSON.stringify(lines.map(l => [l.produk_id, l.gudang_asal, l.gudang_tujuan, l.satuan, l.qty]))
}


// ─── Baris item form (ItemGrid — sama tampilan dengan Order Pembelian) ────────

const LINE_GRID_COLS = '28px 24px 2.5fr 90px 1.2fr 24px 1.2fr 90px 1.4fr 28px'

interface LineRowProps {
  idx: number
  row: FormLine
  gudangOpts: GudangOption[]
  selected: boolean
  onSelectRow: (idx: number) => void
  checked: boolean
  onToggleCheck: (idx: number) => void
  onChange: (idx: number, patch: Partial<FormLine>) => void
  onRemove: (idx: number) => void
}

function LineRow({ idx, row, gudangOpts, selected, onSelectRow, checked, onToggleCheck, onChange, onRemove }: LineRowProps) {
  async function searchProduk(q: string): Promise<GridSearchOption<ProdukOption>[]> {
    const res = await apiFetch<{ success: boolean; results: ProdukOption[] }>(
      API.stokProdukSearch, { method: 'POST', body: toFormBody({ query: q, limit: '20' }) })
    return (res.results ?? []).map(p => ({ value: p.value, label: p.label, code: p.produk_kode, data: p }))
  }

  function selectProduk(picked: GridSearchOption<ProdukOption>) {
    const p = picked.data
    if (!p) return
    const opts: { value: string; label: string }[] = []
    if (p.produk_satuan_pakai) opts.push({ value: p.produk_satuan_pakai, label: p.produk_satuan_pakai + ' (Pakai)' })
    if (p.produk_satuan_beli && p.produk_satuan_beli !== p.produk_satuan_pakai)
      opts.push({ value: p.produk_satuan_beli, label: p.produk_satuan_beli + ' (Beli)' })
    onChange(idx, {
      produk_id: p.value, produk_kode: p.produk_kode, produk_nama: p.label,
      satuan: p.produk_satuan_pakai || p.produk_satuan_beli || '', satuanOpts: opts,
    })
  }

  return (
    <ItemGrid.Row gridCols={LINE_GRID_COLS} selected={selected} onSelect={() => onSelectRow(idx)}
      checked={checked} onToggleCheck={() => onToggleCheck(idx)}>
      <ItemGrid.Cell align="right" className="text-[11px] text-gray-400 justify-center select-none">{idx + 1}</ItemGrid.Cell>

      {/* Produk — klik buka panel search */}
      <GridSearchTrigger
        displayValue={row.produk_nama ?? ''}
        placeholder="Ketik atau cari produk..."
        searchPlaceholder="Ketik nama / kode produk..."
        onSearch={searchProduk}
        onSelect={selectProduk}
        className="border-r border-gray-300"
      />

      {/* Satuan */}
      <select value={row.satuan} onChange={e => onChange(idx, { satuan: e.target.value })}
        disabled={!row.satuanOpts?.length}
        className={cn(cellInputCls, 'border-r border-gray-300 pl-1.5 pr-5')}>
        <option value="">— Satuan —</option>
        {(row.satuanOpts ?? []).map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>

      {/* Gudang Asal */}
      <select value={row.gudang_asal} onChange={e => onChange(idx, { gudang_asal: e.target.value })}
        className={cn(cellInputCls, 'border-r border-gray-300 pl-1.5 pr-5')}>
        <option value="">— Gudang Asal —</option>
        {gudangOpts.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
      </select>

      <span className="flex items-center justify-center border-r border-gray-300 text-gray-300">
        <ArrowRight className="w-3.5 h-3.5" />
      </span>

      {/* Gudang Tujuan */}
      <select value={row.gudang_tujuan} onChange={e => onChange(idx, { gudang_tujuan: e.target.value })}
        className={cn(cellInputCls, 'border-r pl-1.5 pr-5',
          row.gudang_tujuan && row.gudang_tujuan === row.gudang_asal ? 'border-red-300' : 'border-gray-300')}>
        <option value="">— Gudang Tujuan —</option>
        {gudangOpts.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
      </select>

      {/* Qty — tidak boleh minus */}
      <input type="number" min={0} step="any" value={row.qty}
        onChange={e => {
          const v = e.target.value
          // Tolak nilai negatif: kosongkan tanda minus / clamp ke 0.
          if (v === '') { onChange(idx, { qty: '' }); return }
          const n = parseFloat(v)
          onChange(idx, { qty: isNaN(n) ? '' : (n < 0 ? '0' : v) })
        }}
        placeholder="0"
        className={cn(cellInputCls, 'border-r border-gray-300 text-right')} />

      {/* Keterangan */}
      <input type="text" value={row.keterangan} onChange={e => onChange(idx, { keterangan: e.target.value })}
        placeholder="Opsional"
        className={cn(cellInputCls, 'border-r border-gray-300')} />

      <button type="button" onClick={() => onRemove(idx)}
        className="text-gray-400 hover:text-red-500 transition-colors flex items-center justify-center">
        <X className="w-4 h-4" />
      </button>
    </ItemGrid.Row>
  )
}

// ─── Page ───────────────────────────────────────────────────────────────────────

export default function TransferPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [data, setData]       = useState<TransferHeader[]>([])
  const [total, setTotal]     = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [page, setPage]       = useState(1)
  const [limit]               = useState(20)
  const [sort, setSort]       = useState<{ field: string; dir: SortDir } | null>(null)

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]           = useState('')
  const [filterStatus, setFilterStatus] = useState('')

  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState(user?.user_cabang ?? '')
  const [cabangOpen, setCabangOpen] = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // Form modal
  const [formOpen, setFormOpen]     = useState(false)
  const [formSaving, setFormSaving] = useState(false)
  const [journalNames, setJournalNames] = useState<JournalName[]>([])
  const [formNameId, setFormNameId]   = useState('')
  const [formDate, setFormDate]       = useState(today())
  const [formCabang, setFormCabang]   = useState('')
  const [formDesc, setFormDesc]       = useState('')
  const [formLines, setFormLines]     = useState<FormLine[]>([])
  const [formEditId, setFormEditId]   = useState<string | null>(null)
  const [selectedLineIdx, setSelectedLineIdx] = useState<number | null>(null)
  const [checkedLines, setCheckedLines] = useState<Set<number>>(new Set())
  const lineKeyRef = useRef(0)
  const [gudangOpts, setGudangOpts] = useState<GudangOption[]>([])
  const [savePostConfirm, setSavePostConfirm] = useState(false)

  // Validate / Post preview — uji coba posting TANPA benar-benar memposting.
  // Hanya relevan saat dokumen sudah tersimpan & masih Draft (butuh transfer_id).
  const [validating, setValidating] = useState(false)
  const [validateResult, setValidateResult] = useState<ValidatePreview | null>(null)

  // Attachment (D8) — hanya relevan saat mode Edit Draft (transfer_id sudah ada).
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [attachmentUploading, setAttachmentUploading] = useState(false)
  const [deleteAttachmentConfirm, setDeleteAttachmentConfirm] = useState<Attachment | null>(null)
  const attachmentInputRef = useRef<HTMLInputElement>(null)

  // Detail dokumen Posted/Reversed TIDAK lagi modal di sini — diarahkan ke
  // halaman /inventory/transfer/detail (lihat openDetail). Reverse & Cetak ikut
  // pindah ke sana, jadi state-nya tidak ada lagi di halaman list ini.

  // Post / audit
  const [postConfirm, setPostConfirm]     = useState<TransferHeader | null>(null)
  const [auditOpen, setAuditOpen]         = useState(false)
  const [auditRow, setAuditRow]           = useState<TransferHeader | null>(null)

  // Hapus massal — checklist row-level, hanya utk status Not Posted (Draft/Open).
  const [selectedIds, setSelectedIds]     = useState<Set<string>>(new Set())
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleting, setDeleting]           = useState(false)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // ── Import Excel — mengisi baris grid Lines di dalam form Transfer ──
  const [importOpen, setImportOpen]     = useState(false)
  const [importing, setImporting]       = useState(false)
  const [importFile, setImportFile]     = useState<File | null>(null)
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [importMode, setImportMode]     = useState<'replace' | 'append'>('append')

  // ── Cabang list + set cabang default (sama seperti Movement) ──
  useEffect(() => {
    if (!user) return
    const cab = user.user_cabang
    setSelectedCabang(cab)
    setFormCabang(cab)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then(r => setCabangList((r.results ?? []).filter(c => c.cabang_kode !== 'ALL'))).catch(() => {})
    } else {
      apiFetch<CabangListResponse>(API.cabangList)
        .then(r => { if (r.success) setCabangList(r.results ?? []) }).catch(() => {})
    }
  }, [user])

  useEffect(() => {
    if (!cabangOpen) return
    function h(e: MouseEvent) { if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [cabangOpen])

  const selectedCabangNama = cabangList.find(c => c.cabang_kode === selectedCabang)?.cabang_nama || user?.user_cabangnama || '—'

  // ── Journal names — sama seperti Movement, hanya ganti type ke 'Transfer' ──
  useEffect(() => {
    const cab = formCabang || selectedCabang
    if (!cab) return
    const fd = new FormData()
    fd.append('journal_type', 'Transfer')
    fd.append('cabang', cab)
    apiFetch<{ success: boolean; results: JournalName[] }>(API.inventoryJournalNames, { method: 'POST', body: fd })
      .then(r => { if (r.success) setJournalNames(r.results ?? []) })
      .catch(() => {})
  }, [formCabang, selectedCabang])

  useEffect(() => {
    const cab = formCabang || selectedCabang
    if (!cab) return
    apiFetch<{ success: boolean; results: { gudang_kode: string; gudang_nama: string }[] }>(
      API.gudangList, { method: 'POST', body: toFormBody({ cabang: cab, limit: '200' }) })
      .then(r => { if (r.success) setGudangOpts(r.results.map(g => ({ value: g.gudang_kode, label: g.gudang_nama || g.gudang_kode }))) })
      .catch(() => {})
  }, [formCabang, selectedCabang])

  // ── Fetch list ──
  const fetchData = useCallback(async (pg: number, cab: string, q: string, lim: number, st: string, srt: { field: string; dir: SortDir } | null = null) => {
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim), cabang: cab, query: q, status: st }
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<{ success: boolean; total: number; results: TransferHeader[] }>(
        API.inventoryTransferList, { method: 'POST', body: toFormBody(body) })
      if (r.success) { setData(r.results ?? []); setTotal(r.total ?? 0) }
      else setError('Gagal memuat data.')
    } catch { setError('Gagal memuat data.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { if (selectedCabang) fetchData(page, selectedCabang, search, limit, filterStatus, sort) }, [page, selectedCabang, search, limit, filterStatus, sort, fetchData])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setFilterStatus(''); setPage(1) }

  // ── Form helpers ──
  function newLine(): FormLine {
    return { key: ++lineKeyRef.current, produk_id: '', produk_kode: '', produk_nama: '', gudang_asal: '', gudang_tujuan: '', satuan: '', satuanOpts: [], qty: '', keterangan: '' }
  }
  function openCreate() {
    setFormEditId(null); setAuditRow(null)
    setFormNameId('')
    setFormDate(today()); setFormCabang(selectedCabang)
    setFormDesc(''); setFormLines([newLine()])
    setSelectedLineIdx(null); setCheckedLines(new Set())
    setAttachments([]) // transfer belum tersimpan -> belum bisa attach, list kosong
    setFormOpen(true)
  }

  // ── Attachment (D8) ──
  async function fetchAttachments(transferId: string) {
    const r = await apiFetch<{ success: boolean; results: Attachment[] }>(
      API.inventoryTransferAttachmentList + `?transfer_id=${transferId}`)
    if (r.success) setAttachments(r.results ?? [])
  }
  async function handleAttachmentUpload(file: File) {
    if (!formEditId) return
    setAttachmentUploading(true)
    try {
      const fd = new FormData()
      fd.append('transfer_id', formEditId)
      fd.append('file', file)
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.inventoryTransferAttachmentUpload, { method: 'POST', body: fd })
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
    const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryTransferAttachmentDelete, {
      method: 'POST', body: toFormBody({ attachment_id: att.attachment_id }),
    })
    if (r.success) { toast.success(r.message); if (formEditId) fetchAttachments(formEditId) }
    else toast.error(r.message ?? 'Gagal menghapus attachment.')
  }
  function fmtFileSize(bytes: number | string | null): string {
    const n = Number(bytes)
    if (!n || isNaN(n)) return ''
    if (n < 1024) return `${n} B`
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
    return `${(n / (1024 * 1024)).toFixed(1)} MB`
  }
  function handleLineChange(idx: number, patch: Partial<FormLine>) {
    setFormLines(prev => { const next = [...prev]; next[idx] = { ...next[idx], ...patch }; return next })
  }
  function removeLineByIdx(idx: number) {
    setFormLines(prev => prev.filter((_, i) => i !== idx))
    setCheckedLines(new Set())
  }
  function toggleCheckedLine(idx: number) {
    setCheckedLines(prev => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx); else next.add(idx)
      return next
    })
  }

  // ── Save ──
  async function handleSave(doPost = false) {
    if (!formNameId)      { toast.error('Pilih Journal Name.'); return }
    if (!formDesc.trim()) { toast.error('Deskripsi wajib diisi.'); return }
    if (!formCabang)      { toast.error('Cabang wajib diisi.'); return }
    const validLines = formLines.filter(l => l.produk_id && l.qty !== '' && Number(l.qty) > 0)
    if (!validLines.length) { toast.error('Minimal satu baris dengan qty valid.'); return }
    for (const l of validLines) {
      if (!l.satuan)        { toast.error('Satuan wajib dipilih.'); return }
      if (!l.gudang_asal)   { toast.error('Gudang asal wajib dipilih.'); return }
      if (!l.gudang_tujuan) { toast.error('Gudang tujuan wajib dipilih.'); return }
      if (l.gudang_asal === l.gudang_tujuan) { toast.error('Gudang asal & tujuan tidak boleh sama.'); return }
    }

    const linesPayload = JSON.stringify(validLines.map(l => ({
      produk_id: l.produk_id, gudang_asal: l.gudang_asal, gudang_tujuan: l.gudang_tujuan,
      satuan_nama: l.satuan, qty: l.qty, keterangan: l.keterangan,
    })))

    setFormSaving(true)
    try {
      const body = {
        transfer_id: formEditId ?? '', journal_name_id: formNameId, transfer_date: formDate, cabang: formCabang,
        description: formDesc, do_post: doPost ? '1' : '', lines: linesPayload,
      }
      const r = await apiFetch<{ success: boolean; message: string; transfer_id?: string; transfer_number?: string }>(
        formEditId ? API.inventoryTransferUpdate : API.inventoryTransferCreate,
        { method: 'POST', body: toFormBody(body) })
      if (r.success) {
        toast.success(r.message)
        setSavePostConfirm(false)
        fetchData(page, selectedCabang, search, limit, filterStatus, sort)
        if (doPost) {
          // Post final: dokumen sudah selesai, tidak ada lagi yang bisa diedit di form ini.
          setFormOpen(false)
        } else {
          // Simpan (Draft) saja: modal tetap terbuka, cuma reload datanya —
          // supaya Create baru langsung beralih ke mode Edit (attachment dkk aktif)
          // tanpa user harus tutup lalu buka lagi.
          const newId = r.transfer_id ? String(r.transfer_id) : formEditId
          if (newId) {
            setFormEditId(newId)
            fetchAttachments(newId)
          }
        }
      } else toast.error(r.message)
    } catch { toast.error('Gagal menyimpan data.') }
    finally { setFormSaving(false) }
  }

  // ── Detail / open ──
  async function openDetail(row: TransferHeader) {
    const r = await apiFetch<{ success: boolean; header: TransferHeader; lines: TransferLine[] }>(
      API.inventoryTransferDetail + `?transfer_id=${row.transfer_id}`)
    if (!r.success) { toast.error('Gagal memuat detail.'); return }
    setAuditRow(r.header)

    if (r.header.status === 'Not Posted') {
      setFormEditId(String(r.header.transfer_id))
      setFormNameId(String(r.header.journal_name_id ?? ''))
      setFormDate(String(r.header.transfer_date).slice(0, 10))
      setFormCabang(r.header.cabang)
      setFormDesc(r.header.description ?? '')
      setFormLines(r.lines.length ? r.lines.map(l => ({
        key: ++lineKeyRef.current,
        produk_id: String(l.produk_id), produk_kode: l.produk_kode ?? '', produk_nama: l.produk_nama ?? '',
        gudang_asal: l.gudang_asal ?? '', gudang_tujuan: l.gudang_tujuan ?? '',
        satuan: l.satuan_nama ?? '', satuanOpts: l.satuan_nama ? [{ value: l.satuan_nama, label: l.satuan_nama }] : [],
        qty: String(Number(l.qty)), keterangan: l.keterangan ?? '',
      })) : [newLine()])
      setSelectedLineIdx(null); setCheckedLines(new Set())
      setAttachments([])
      fetchAttachments(String(r.header.transfer_id))
      setFormOpen(true)
      return
    }
    // Posted / Reversed → halaman detail (bukan modal), layout gaya Inventory 360.
    navigate(`/inventory/transfer/detail?transfer_id=${r.header.transfer_id}`)
  }

  // ── Post ──
  async function handlePost(row: TransferHeader) {
    setPostConfirm(null)
    const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryTransferPost, {
      method: 'POST', body: toFormBody({ transfer_id: row.transfer_id }),
    })
    if (r.success) { toast.success(r.message); fetchData(page, selectedCabang, search, limit, filterStatus, sort) }
    else toast.error(r.message ?? 'Gagal posting.')
  }

  // ── Validate / Post preview — uji coba posting tanpa benar-benar memposting ──
  // Menjalankan seluruh guard Post di server (stok cukup, status, dst) lalu
  // menampilkan preview dampak ke stok. TIDAK mengubah data apa pun.
  async function handleValidate() {
    if (!formEditId) return
    setValidating(true)
    setValidateResult(null)
    try {
      const r = await apiFetch<{ success: boolean; message: string; preview?: ValidatePreviewLine[] }>(
        API.inventoryTransferValidatePost, {
          method: 'POST', body: toFormBody({ transfer_id: formEditId }),
        })
      setValidateResult({ ok: r.success, message: r.message, lines: r.preview ?? [], snapshot: linesFingerprint(formLines) })
    } catch {
      setValidateResult({ ok: false, message: 'Gagal menghubungi server untuk validasi.', lines: [], snapshot: linesFingerprint(formLines) })
    } finally { setValidating(false) }
  }

  // ── Hapus massal — hanya transfer Not Posted (Draft/Open) ──
  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }
  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryTransferDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(Array.from(selectedIds).map(Number)) }),
      })
      if (r.success) {
        toast.success(r.message); setSelectedIds(new Set())
        fetchData(page, selectedCabang, search, limit, filterStatus, sort)
      } else toast.error(r.message)
    } catch { toast.error('Gagal menghapus transfer.') }
    finally { setDeleting(false); setDeleteConfirm(false) }
  }

  const canDeleteSelected = selectedIds.size > 0
    && Array.from(selectedIds).every(id => data.find(r => r.transfer_id === id)?.status === 'Not Posted')

  /** Grid sudah berisi baris yang benar-benar diisi (bukan sekadar baris hampa). */
  const hasFilledLines = formLines.some(l => l.produk_id || l.qty)

  // ── Import Excel — mengisi grid Lines form yang sedang terbuka ──
  // Baris hasil import hanya masuk ke state form; tersimpan saat user menekan
  // Simpan, lewat create()/update() yang sama dgn input manual.
  function openImport() {
    setImportFile(null); setImportResult(null)
    // Grid yang masih kosong (1 baris hampa dari newLine) tidak perlu
    // dipertahankan — default "ganti". Kalau sudah ada isi, default "tambah"
    // supaya pekerjaan yang sudah diketik tidak hilang tanpa sengaja.
    setImportMode(hasFilledLines ? 'append' : 'replace')
    setImportOpen(true)
  }

  async function handleImport() {
    const cab = formCabang || selectedCabang
    if (!cab)        { toast.error('Cabang belum diketahui.'); return }
    if (!importFile) { toast.error('File Excel wajib dipilih.'); return }

    setImporting(true)
    setImportResult(null)
    try {
      const fd = new FormData()
      fd.append('cabang', cab)
      fd.append('file', importFile)
      const r = await apiFetch<{
        success: boolean; message: string; lines?: ImportedLine[]
        imported?: number; row_errors?: string[]; skipped_empty?: number
      }>(API.inventoryTransferImportExcel, { method: 'POST', body: fd })

      setImportResult({ message: r.message, imported: r.imported, row_errors: r.row_errors, skipped_empty: r.skipped_empty })
      if (!r.success) { toast.error(r.message ?? 'Gagal import.'); return }

      const imported: FormLine[] = (r.lines ?? []).map(l => ({
        key: ++lineKeyRef.current,
        produk_id: String(l.produk_id), produk_kode: l.produk_kode ?? '', produk_nama: l.produk_nama ?? '',
        gudang_asal: l.gudang_asal ?? '', gudang_tujuan: l.gudang_tujuan ?? '',
        satuan: l.satuan_nama ?? '',
        satuanOpts: l.satuan_nama ? [{ value: l.satuan_nama, label: l.satuan_nama }] : [],
        qty: String(Number(l.qty)), keterangan: l.keterangan ?? '',
      }))
      if (!imported.length) { toast.error('Tidak ada baris yang bisa dipakai.'); return }

      setFormLines(prev => importMode === 'replace'
        ? imported
        // Buang baris hampa di ekor grid supaya tidak terselip di tengah.
        : [...prev.filter(l => l.produk_id || l.qty), ...imported])
      setCheckedLines(new Set()); setSelectedLineIdx(null)

      toast.success(r.message)
      // Ada baris dilewati → modal tetap terbuka supaya daftarnya sempat dibaca.
      if (!r.row_errors?.length) setImportOpen(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal import.')
    } finally {
      setImporting(false)
    }
  }

  // Hasil Validate hanya ditampilkan selama baris form belum diubah sejak
  // validasi dijalankan — diturunkan saat render (bukan disimpan/di-reset lewat
  // effect), jadi tidak ada jalur perubahan yang bisa terlewat.
  const validateShown = validateResult && validateResult.snapshot === linesFingerprint(formLines)
    ? validateResult : null

  // ─── Render ───
  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Transfer' }]}
        title={<div className="flex items-center gap-3 leading-none"><span>Transfer Stok Antar Gudang</span></div>}
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button type="button" onClick={() => setCabangOpen(v => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors">
              <span className="truncate">{selectedCabangNama}</span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                {cabangList.length === 0 && <p className="px-3 py-3 text-center text-theme-xs text-gray-400">Tidak ada cabang</p>}
                {cabangList.map(c => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button key={c.cabang_id} type="button"
                      onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false); setPage(1) }}
                      className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                        active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}>
                      <span className="flex-1 truncate">{c.cabang_nama}<span className="text-gray-400 font-normal"> - {c.cabang_kode}</span></span>
                      {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        }
      />

      <Toolbar className="border-gray-300">
        <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openCreate} style={{ zoom: '90%' }}>Baru</Button>
        <Button size="sm" variant="outline" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
          disabled={!canDeleteSelected}
          title={selectedIds.size > 0 && !canDeleteSelected ? 'Hanya transfer Draft (belum Posted) yang dapat dihapus' : undefined}
          onClick={() => setDeleteConfirm(true)} style={{ zoom: '90%' }}
          className={cn(canDeleteSelected && 'border-red-300 text-red-600 hover:bg-red-50 hover:border-red-400')}>
          Hapus{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
        </Button>
        <ToolbarDivider />
        <select value={filterStatus} onChange={e => { setFilterStatus(e.target.value); setPage(1) }} style={{ zoom: '90%' }}
          className="h-8 px-2 border border-gray-300 rounded text-[12px] bg-white text-gray-700 outline-none hover:border-brand-400 focus:border-brand-400">
          {STATUS_OPTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <ToolbarDivider />
        <ToolbarSearch value={searchInput} onChange={e => setSearchInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleSearch()} placeholder="Cari no. transfer / deskripsi…" />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}><span className="hidden sm:inline">Reset</span></ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}><span className="hidden sm:inline">Audit Trail</span></ToolbarGhostButton>
      </Toolbar>

      <div className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<TransferHeader>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={r => r.transfer_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowClick={row => openDetail(row)}
          columns={[
            {
              key: '_check', header: '', className: 'w-[36px]', align: 'center',
              cell: r => (
                <input type="checkbox" checked={selectedIds.has(r.transfer_id)}
                  onChange={() => toggleSelect(r.transfer_id)}
                  onClick={e => e.stopPropagation()} className="cursor-pointer" />
              ),
            },
            { key: 'transfer_number', header: 'No. Transfer', className: 'w-[150px]', sortable: true, cell: r => <span className="font-medium text-brand-600">{r.transfer_number}</span> },
            { key: 'transfer_date', header: 'Tanggal', className: 'w-[100px]', sortable: true, cell: r => <span>{formatDate(r.transfer_date)}</span> },
            { key: 'journal_name', header: 'Journal', className: 'w-[110px]', sortable: true, cell: r => <span>{r.journal_name}</span> },
            { key: 'description', header: 'Deskripsi', sortable: true, cell: r => <span className="text-gray-600">{r.description || '-'}</span> },
            { key: 'total_qty', header: 'Total Qty', className: 'w-[90px]', align: 'right', sortable: true, cell: r => <span className="font-medium">{fmtNum(r.total_qty)}</span> },
            {
              key: 'status', header: 'Status', className: 'w-[90px]', align: 'center', sortable: true,
              cell: r => <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-medium ${STATUS_BADGE[r.status] ?? 'bg-gray-100 text-gray-700'}`}>{STATUS_LABEL[r.status] ?? r.status}</span>,
            },
            { key: 'created_by', header: 'Dibuat Oleh', className: 'w-[120px]', sortable: true, cell: r => <span className="text-gray-400 text-xs">{r.created_by || '-'}</span> },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage} onRefresh={() => fetchData(page, selectedCabang, search, limit, filterStatus, sort)} />

      {/* ── Create / Edit Modal ── */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formEditId ? 'Edit Transfer (Draft)' : 'Buat Transfer Stok'}
        width={1120}
        centered
        bodyPadding={false}
        headerActions={formEditId && auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Tutup</Button>
            {/* Validate — butuh transfer_id, jadi hanya muncul setelah dokumen
                tersimpan (mode Edit Draft). Dry-run: tidak mengubah data. */}
            {formEditId && (
              <Button variant="outline" size="sm" onClick={handleValidate}
                disabled={formSaving || validating} className="gap-1.5"
                title="Uji coba posting tanpa benar-benar memposting">
                <ShieldCheck size={14} /> {validating ? 'Memvalidasi...' : 'Validate'}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => handleSave(false)} disabled={formSaving}>{formSaving ? 'Menyimpan...' : 'Simpan'}</Button>
            <Button variant="primary" size="sm" onClick={() => setSavePostConfirm(true)} disabled={formSaving} className="gap-1.5"><Send size={14} /> Post</Button>
          </div>
        }
      >
        <div className="flex flex-col">
          <div className="px-5 py-4 grid grid-cols-2 gap-4 border-b border-gray-200">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Journal Name <span className="text-red-500">*</span></label>
              <SelectSearch
                value={formNameId}
                disabled={!!formEditId}
                onChange={v => { setFormNameId(v); const f = journalNames.find(n => n.value === v) ?? null; if (f?.description) setFormDesc(f.description) }}
                options={journalNames.map(n => ({ value: n.value, label: n.name, sublabel: n.description, keywords: n.description }))}
                placeholder="— Pilih Name —" searchPlaceholder="Cari journal name..." clearable={false}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal <span className="text-red-500">*</span></label>
              <input type="date" value={formDate} onChange={e => setFormDate(e.target.value)} disabled={!!formEditId}
                className="w-full h-8 border border-gray-300 rounded px-2 text-sm text-gray-700 focus:outline-none focus:border-brand-400 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed" />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-600 mb-1">Deskripsi <span className="text-red-500">*</span></label>
              <Input value={formDesc} onChange={e => setFormDesc(e.target.value)} placeholder="Deskripsi wajib diisi" />
            </div>
          </div>

          <div className="px-5 py-3">
            <ItemGrid.Toolbar
              title="Lines"
              onAddLine={() => setFormLines(p => [...p, newLine()])}
              addLabel="Tambah Baris"
              onRemove={() => setFormLines(p => p.filter((_, i) => !checkedLines.has(i)))}
              removeDisabled={checkedLines.size === 0}
              removeLabel="Hapus"
              extraActions={
                <button type="button" onClick={openImport}
                  className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-[12.5px] font-medium text-gray-900 hover:bg-gray-100 transition-colors">
                  <Upload className="w-3.5 h-3.5" strokeWidth={2.5} /> Import Excel
                </button>
              }
            />

            <ItemGrid.Root>
              <ItemGrid.Table
                gridCols={LINE_GRID_COLS}
                allChecked={formLines.length > 0 && checkedLines.size === formLines.length}
                onToggleAll={() => setCheckedLines(prev =>
                  prev.size === formLines.length ? new Set() : new Set(formLines.map((_, i) => i)))}
                emptyMessage={<>Belum ada item. Klik <span className="font-medium text-brand-600">Tambah Baris</span> untuk menambahkan produk.</>}
                header={
                  <>
                    <ItemGrid.Th />
                    <ItemGrid.Th>Produk</ItemGrid.Th>
                    <ItemGrid.Th>Satuan</ItemGrid.Th>
                    <ItemGrid.Th>Gudang Asal</ItemGrid.Th>
                    <ItemGrid.Th />
                    <ItemGrid.Th>Gudang Tujuan</ItemGrid.Th>
                    <ItemGrid.Th align="right">Qty</ItemGrid.Th>
                    <ItemGrid.Th>Keterangan</ItemGrid.Th>
                    <ItemGrid.Th />
                  </>
                }
              >
                {formLines.map((ln, idx) => (
                  <LineRow key={ln.key} idx={idx} row={ln} gudangOpts={gudangOpts}
                    selected={selectedLineIdx === idx} onSelectRow={setSelectedLineIdx}
                    checked={checkedLines.has(idx)} onToggleCheck={toggleCheckedLine}
                    onChange={handleLineChange} onRemove={removeLineByIdx} />
                ))}
              </ItemGrid.Table>
            </ItemGrid.Root>
            <p className="px-1 pb-1 pt-2 text-[11px] text-gray-400">
              Transfer memindahkan stok dari <strong>Gudang Asal</strong> ke <strong>Gudang Tujuan</strong>. Saat Post: stok asal berkurang, stok tujuan bertambah (tanpa jurnal / cost layer).
            </p>
          </div>

          {/* ── Hasil Validate / Post preview (dry-run, tidak mengubah data) ── */}
          {validateShown && (
            <div className="px-5 pb-3">
              <div className={cn('border rounded-lg overflow-hidden',
                validateShown.ok ? 'border-emerald-200 bg-emerald-50/40' : 'border-red-200 bg-red-50/40')}>
                <div className="flex items-start gap-2 px-3 py-2">
                  {validateShown.ok
                    ? <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                    : <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />}
                  <div className="min-w-0">
                    <p className={cn('text-[13px] font-medium', validateShown.ok ? 'text-emerald-800' : 'text-red-700')}>
                      {validateShown.message}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      Uji coba saja — belum ada data yang berubah. Klik <strong>Post</strong> untuk memposting sungguhan.
                    </p>
                  </div>
                </div>

                {validateShown.ok && validateShown.lines.length > 0 && (
                  <div className="border-t border-emerald-200 bg-white/70 overflow-x-auto">
                    <table className="w-full text-[12px]">
                      <thead>
                        <tr className="text-gray-500 text-[11px] uppercase tracking-wide border-b border-gray-200">
                          <th className="text-left px-3 py-1.5 whitespace-nowrap">Produk</th>
                          <th className="text-right px-3 py-1.5 whitespace-nowrap">Qty</th>
                          <th className="text-left px-3 py-1.5 whitespace-nowrap">Gudang Asal</th>
                          <th className="text-right px-3 py-1.5 whitespace-nowrap">Stok Asal</th>
                          <th className="text-left px-3 py-1.5 whitespace-nowrap">Gudang Tujuan</th>
                          <th className="text-right px-3 py-1.5 whitespace-nowrap">Stok Tujuan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {validateShown.lines.map((l, i) => (
                          <tr key={i} className="border-b border-gray-100 last:border-b-0">
                            <td className="px-3 py-1.5">
                              <span className="text-gray-800">{l.produk_nama}</span>
                              <span className="text-gray-400 ml-1.5 font-mono text-[11px]">{l.produk_kode}</span>
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap text-gray-700">
                              {fmtNum(l.qty_base)} <span className="text-gray-400">{l.satuan_dasar}</span>
                            </td>
                            <td className="px-3 py-1.5 font-mono text-gray-600 whitespace-nowrap">{l.gudang_asal}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                              <span className="text-gray-400">{fmtNum(l.asal_before)}</span>
                              <span className="text-gray-400 mx-1">→</span>
                              <span className={cn('font-medium', l.asal_after < 0 ? 'text-red-600' : 'text-gray-800')}>{fmtNum(l.asal_after)}</span>
                            </td>
                            <td className="px-3 py-1.5 font-mono text-gray-600 whitespace-nowrap">{l.gudang_tujuan}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                              <span className="text-gray-400">{fmtNum(l.tujuan_before)}</span>
                              <span className="text-gray-400 mx-1">→</span>
                              <span className="font-medium text-emerald-700">{fmtNum(l.tujuan_after)}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Attachment (D8) — hanya bisa dikelola setelah transfer tersimpan (Draft) ── */}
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
                Simpan transfer terlebih dahulu untuk melampirkan file.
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
                    <a href={`${API.inventoryTransferAttachmentServe}?attachment_id=${att.attachment_id}`}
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
        </div>
      </Modal>

      {/* ── Post confirm ── */}
      <ConfirmDialog
        open={!!postConfirm}
        onClose={() => setPostConfirm(null)}
        onConfirm={() => postConfirm && handlePost(postConfirm)}
        title="Post Transfer"
        message={`Post transfer ${postConfirm?.transfer_number}? Stok akan dipindahkan dari gudang asal ke tujuan.`}
        confirmText="Post" variant="primary"
      />

      {/* ── Hapus massal confirm ── */}
      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Transfer"
        message={`Yakin ingin menghapus ${selectedIds.size} transfer Draft yang dipilih? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus" variant="danger" loading={deleting}
      />

      {/* ── Save & Post confirm ── */}
      <ConfirmDialog
        open={savePostConfirm}
        onClose={() => setSavePostConfirm(false)}
        onConfirm={() => handleSave(true)}
        title="Simpan & Post Transfer"
        message="Transfer akan langsung diposting: stok dipindahkan dari gudang asal ke gudang tujuan. Lanjutkan?"
        confirmText="Post" variant="primary" loading={formSaving}
      />

      {/* ── Delete attachment confirm ── */}
      <ConfirmDialog
        open={!!deleteAttachmentConfirm}
        onClose={() => setDeleteAttachmentConfirm(null)}
        onConfirm={() => deleteAttachmentConfirm && handleAttachmentDelete(deleteAttachmentConfirm)}
        title="Hapus Attachment"
        message={`Hapus file "${deleteAttachmentConfirm?.file_name}"?`}
        confirmText="Hapus" variant="danger"
      />

      {/* ── Import Excel — mengisi grid Lines (modal bersarang di atas form) ── */}
      <Modal
        open={importOpen}
        onClose={importing ? () => {} : () => setImportOpen(false)}
        title="Import Excel — Isi Baris Lines"
        width={480}
        centered
        maxHeight="90vh"
        overlayClassName="z-[100010]"
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setImportOpen(false)} disabled={importing}>Tutup</Button>
            <Button variant="primary" size="sm" icon={<Upload size={14} />} onClick={handleImport} disabled={importing || !importFile}>
              {importing ? 'Membaca...' : 'Import'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <p className="text-[12px] text-gray-500 bg-gray-50 border border-gray-200 rounded px-3 py-2">
            Kolom Excel (baris 1 = header): <strong>Kode Produk*, Qty*, Gudang Asal, Gudang Tujuan, Satuan, Keterangan</strong>.
            Hanya Kode Produk &amp; Qty yang wajib — sisanya bisa dilengkapi di grid setelah import.
            Qty harus lebih dari 0. Baris masuk ke Lines dan <strong>baru tersimpan saat Anda menekan Simpan</strong>.
          </p>

          {hasFilledLines && (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Baris yang sudah ada</label>
              <div className="flex gap-3">
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-gray-700 cursor-pointer">
                  <input type="radio" name="import-mode" checked={importMode === 'append'}
                    onChange={() => setImportMode('append')} className="cursor-pointer" />
                  Tambahkan di bawah
                </label>
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-gray-700 cursor-pointer">
                  <input type="radio" name="import-mode" checked={importMode === 'replace'}
                    onChange={() => setImportMode('replace')} className="cursor-pointer" />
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
              disabled={importing}
              onChange={e => setImportFile(e.target.files?.[0] ?? null)}
              className="block w-full text-[13px] text-gray-700 file:mr-3 file:h-8 file:px-3 file:rounded file:border-0 file:text-[12px] file:font-medium file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 transition-colors cursor-pointer"
            />
          </label>
          {importFile && (
            <p className="text-[12px] text-green-700 bg-green-50 border border-green-200 rounded px-3 py-1.5">
              {importFile.name} ({(importFile.size / 1024).toFixed(1)} KB)
            </p>
          )}

          {importResult && (
            <div className="text-[12px] border border-gray-200 rounded px-3 py-2 bg-gray-50">
              <p className="text-gray-700">{importResult.message}</p>
              {!!importResult.skipped_empty && (
                <p className="text-gray-500 mt-1">{importResult.skipped_empty} baris kosong dilewati.</p>
              )}
              {!!importResult.row_errors?.length && (
                <div className="mt-1.5 max-h-32 overflow-y-auto">
                  {importResult.row_errors.map((e, i) => (
                    <p key={i} className="text-red-600">{e}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* ── Per-row audit trail ── */}
      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Transfer"
          refLabel={auditRow.transfer_number}
          endpoint={`${API.inventoryTransferAuditTrail}?transfer_id=${auditRow.transfer_id}`}
        />
      )}

      {/* ── Module-level audit trail ── */}
      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="InventoryTransfer" />

    </div>
  )
}
