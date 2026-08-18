import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import {
  Plus, RefreshCw, Search, ChevronDown, ChevronUp, Check,
  Send, History, Tag, Trash2, Upload, Download,
  ShieldCheck, CheckCircle2, AlertCircle, Lock,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/context/PermissionContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { SelectSearch } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import ItemGrid, { GridSearchTrigger, cellInputCls, type GridSearchOption } from '@/components/ui/item-grid'
import MarkingModal, { type MarkingTarget, type MarkEntry } from '@/pages/inventory/MarkingModal'
import { type Cabang } from '@/components/ui/cabang-select'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import {
  type JournalHeader as SharedJournalHeader, type JournalLine as SharedJournalLine,
  STATUS_BADGE, STATUS_LABEL, STATUS_OPTS, fmtNum,
} from './movement-shared'

// ─── Types ────────────────────────────────────────────────────────────────────

interface CabangListResponse { success: boolean; results: Cabang[] }

interface JournalName {
  value: string; label: string; name: string; description: string; offset_account: string
  // Nama COA offset (dari join ke tabel akun). Null bila kode tidak dikenali.
  offset_account_nama?: string | null
}

// JournalHeader & JournalLine ada di movement-shared.ts (dipakai bersama dgn
// MovementDetailPage) — di-reexport sbg tipe lokal supaya sisa file ini tidak
// perlu diubah.
type JournalHeader = SharedJournalHeader
type JournalLine   = SharedJournalLine

interface DepartemenOption { value: string; label: string; departemen_tipe?: string }

interface ProdukOption {
  value:               string
  label:               string
  produk_kode:         string
  produk_satuan_pakai: string
  produk_satuan_beli:  string
}

interface GudangOption { value: string; label: string }

// Hasil "Validate / Post preview" — dry-run dari API.inventoryJournalValidate.
interface ValidatePreviewLine {
  produk_kode:  string
  produk_nama:  string
  satuan_input: string
  qty_input:    number
  satuan_dasar: string
  qty_base:     number
  gudang:       string
  stok_before:  number
  stok_after:   number
}
interface ValidatePreview {
  ok:      boolean
  message: string
  lines:   ValidatePreviewLine[]
  /** Snapshot baris form saat validasi dijalankan — dipakai mendeteksi hasil
   *  yang sudah kedaluwarsa (user mengedit qty/gudang setelah validate). */
  snapshot: string
}

/** Sidik jari baris form: berubah begitu produk/gudang/qty/satuan diubah. */
function linesFingerprint(lines: FormLine[]): string {
  return JSON.stringify(lines.map(l => [l.produk_id, l.gudang_kode, l.satuan, l.qty]))
}

interface FormLine {
  key:         number
  produk_id:   string; produk_kode: string; produk_nama: string
  gudang_kode: string
  satuan:      string
  satuanOpts:  { value: string; label: string }[]
  qty:         string; cost_price: string; keterangan: string
  batch_number: string; exp_date: string  // hanya berlaku utk baris IN (qty > 0)
  markings?:   MarkEntry[]  // marking in-memory (OUT→movement IN, IN→movement OUT) — anchor ke movement_id
}

// ─── LineRowItem sub-component (ItemGrid, pola Order Beli) ────────────────────

const LINE_GRID_COLS = '28px 56px 2.5fr 1fr 1.2fr 90px 110px 100px 100px 120px 1fr'

interface LineRowItemProps {
  idx:        number
  total:      number
  row:        FormLine
  selected:   boolean
  onSelectRow: (idx: number) => void
  checked:    boolean
  onToggleCheck: (idx: number) => void
  cabang:     string
  gudangOpts: GudangOption[]
  onChange:   (idx: number, patch: Partial<FormLine>) => void
  onMoveLine: (idx: number, dir: -1 | 1) => void
}

function LineRowItem({ idx, total, row, selected, onSelectRow, checked, onToggleCheck, cabang, gudangOpts, onChange, onMoveLine }: LineRowItemProps) {
  const [hargaFocus, setHargaFocus] = useState(false)

  async function searchProduk(q: string): Promise<GridSearchOption<ProdukOption>[]> {
    const res = await apiFetch<{ success: boolean; results: ProdukOption[] }>(
      API.stokProdukSearch, { method: 'POST', body: toFormBody({ query: q, limit: '20' }) }
    )
    return (res.results ?? []).map(p => ({
      value: p.value, label: p.label, code: p.produk_kode, data: p,
    }))
  }

  async function selectProduk(picked: GridSearchOption<ProdukOption>) {
    const p = picked.data
    if (!p) return

    // Satuan: pakai dulu, beli sebagai opsi kedua
    const opts: { value: string; label: string }[] = []
    if (p.produk_satuan_pakai)
      opts.push({ value: p.produk_satuan_pakai, label: p.produk_satuan_pakai + ' (Pakai)' })
    if (p.produk_satuan_beli && p.produk_satuan_beli !== p.produk_satuan_pakai)
      opts.push({ value: p.produk_satuan_beli, label: p.produk_satuan_beli + ' (Beli)' })
    const defaultSatuan = p.produk_satuan_pakai || p.produk_satuan_beli || ''

    // FIFO: ambil harga_per_kecil dari new_pembelian_bahan
    let harga: string
    try {
      const r = await apiFetch<{ success: boolean; harga: number }>(
        `${API.inventoryJournalFifoPrice}?produk_id=${p.value}&cabang=${encodeURIComponent(cabang)}`
      )
      harga = r.success ? String(r.harga) : '0'
    } catch { harga = '0' }

    onChange(idx, {
      produk_id:   p.value,
      produk_kode: p.produk_kode,
      produk_nama: p.label,
      satuan:      defaultSatuan,
      satuanOpts:  opts,
      cost_price:  harga,
      markings:    [], // reset marking bila produk berganti
    })
  }

  return (
    <ItemGrid.Row
      gridCols={LINE_GRID_COLS}
      selected={selected} onSelect={() => onSelectRow(idx)}
      checked={checked} onToggleCheck={() => onToggleCheck(idx)}
    >
      {/* No. + reorder — urutan array formLines = urutan tersimpan (lihat
          moveLine()). Naik/turun dinonaktifkan di ujung list. */}
      <ItemGrid.Cell align="right" className="gap-0.5 pr-1" onMouseDown={e => e.stopPropagation()}>
        <span className="text-[11px] text-gray-400 tabular-nums flex-1 text-right pr-1">{idx + 1}</span>
        <span className="flex flex-col">
          <button type="button" onClick={() => onMoveLine(idx, -1)} disabled={idx === 0}
            title="Pindah ke atas"
            className="text-gray-400 hover:text-brand-600 disabled:text-gray-200 disabled:cursor-not-allowed leading-none">
            <ChevronUp className="w-3 h-3" />
          </button>
          <button type="button" onClick={() => onMoveLine(idx, 1)} disabled={idx === total - 1}
            title="Pindah ke bawah"
            className="text-gray-400 hover:text-brand-600 disabled:text-gray-200 disabled:cursor-not-allowed leading-none">
            <ChevronDown className="w-3 h-3" />
          </button>
        </span>
      </ItemGrid.Cell>

      {/* Produk — klik buka panel search (search box + kartu hasil). Icon Tag
          muncul di pojok kanan bila baris ini sudah punya marking (in-memory),
          supaya kelihatan tanpa harus lihat kolom LOT ID. */}
      <div className="relative min-w-0">
        <GridSearchTrigger
          displayValue={row.produk_nama ?? ''}
          placeholder="Ketik atau cari produk..."
          searchPlaceholder="Ketik kode / nama produk..."
          onSearch={searchProduk}
          onSelect={selectProduk}
          className="border-r border-gray-300"
        />
        {!!row.markings?.length && (
          <span
            className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none"
            title={`Marking: ${row.markings.map(m => m.lot_id).filter(Boolean).join(', ') || row.markings.length + ' baris'}`}
          >
            <Tag className="w-3 h-3 text-brand-600" strokeWidth={2.5} />
          </span>
        )}
      </div>

      {/* Satuan — pakai dulu, di sebelah produk */}
      <select value={row.satuan}
        onChange={e => onChange(idx, { satuan: e.target.value })}
        disabled={!row.satuanOpts?.length}
        className={cn(cellInputCls, 'border-r border-gray-300 pl-1.5 pr-5')}>
        <option value="">— Satuan —</option>
        {(row.satuanOpts ?? []).map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>

      {/* Gudang */}
      <select value={row.gudang_kode} onChange={e => onChange(idx, { gudang_kode: e.target.value })}
        className={cn(cellInputCls, 'border-r border-gray-300 pl-1.5 pr-5')}>
        <option value="">— Gudang —</option>
        {gudangOpts.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
      </select>

      {/* Qty */}
      <input type="number" value={row.qty} onChange={e => onChange(idx, { qty: e.target.value })}
        placeholder="0"
        className={cn(cellInputCls, 'border-r border-gray-300 text-right')} />

      {/* Harga/unit — FIFO auto-filled, editable. Format ribuan saat tidak fokus.
          DIKUNCI saat baris punya marking: harga pokoknya ditentukan lot yang
          di-mark (backend menghitung ulang weighted average saat Post dan
          mengabaikan input di sini), jadi membiarkannya bisa diketik hanya
          memunculkan angka yang berbeda dari yang benar-benar dibukukan. */}
      <input
        type={hargaFocus ? 'number' : 'text'}
        value={hargaFocus
          ? row.cost_price
          : (row.cost_price === '' ? '' : Number(row.cost_price).toLocaleString('id-ID', { maximumFractionDigits: 2 }))}
        onFocus={() => setHargaFocus(true)}
        onBlur={() => setHargaFocus(false)}
        onChange={e => onChange(idx, { cost_price: e.target.value })}
        disabled={!!row.markings?.length}
        title={row.markings?.length ? 'Harga mengikuti LOT yang di-marking' : undefined}
        className={cn(cellInputCls, 'border-r border-gray-300 text-right font-google-sans',
          row.markings?.length && 'bg-gray-50 text-gray-500 cursor-not-allowed')} />

      {/* Batch — hanya berlaku baris IN (qty > 0). Kalau di-marking, otomatis
          ikut lot asal (diisi backend saat simpan), jadi dikunci di sini. */}
      <input type="text" value={row.batch_number}
        onChange={e => onChange(idx, { batch_number: e.target.value })}
        disabled={!(Number(row.qty) > 0) || !!row.markings?.length}
        placeholder={row.markings?.length ? 'Otomatis' : (Number(row.qty) > 0 ? 'Opsional' : '—')}
        className={cn(cellInputCls, 'border-r border-gray-300')} />

      {/* Expiry — sama aturan dgn Batch */}
      <input type="date" value={row.exp_date}
        onChange={e => onChange(idx, { exp_date: e.target.value })}
        disabled={!(Number(row.qty) > 0) || !!row.markings?.length}
        className={cn(cellInputCls, 'border-r border-gray-300')} />

      {/* LOT ID (hasil marking in-memory) */}
      <ItemGrid.Cell className="font-mono text-[11px] text-brand-600">
        <span className="truncate" title={row.markings?.map(m => m.lot_id).filter(Boolean).join(', ')}>
          {row.markings?.length
            ? (row.markings.map(m => m.lot_id).filter(Boolean).join(', ') || '-')
            : '-'}
        </span>
      </ItemGrid.Cell>

      {/* Keterangan */}
      <input type="text" value={row.keterangan} onChange={e => onChange(idx, { keterangan: e.target.value })}
        placeholder="Opsional"
        className={cn(cellInputCls, 'border-r border-gray-300')} />
    </ItemGrid.Row>
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
// fmtNum, STATUS_BADGE/LABEL/OPTS & builder cetak ada di movement-shared.ts —
// dipakai bersama dgn MovementDetailPage supaya tidak menyimpang satu sama lain.

function today() { return new Date().toISOString().slice(0, 10) }

// ─── Component ────────────────────────────────────────────────────────────────

export default function MovementPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { canDo } = usePermissions()
  // Hak Post/Reverse ('S') terpisah dari hak Create/Update — user boleh
  // menyusun Draft tanpa otomatis boleh memposting. Backend menegakkan hal
  // yang sama; ini hanya menyembunyikan aksi yang pasti ditolak.
  const canPost = canDo('/inventory/movement', 'S')

  // List
  const [data, setData]     = useState<JournalHeader[]>([])
  const [total, setTotal]   = useState(0)
  const [page, setPage]     = useState(1)
  const [limit, setLimit]   = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  // Cabang
  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // Form modal
  const [formOpen, setFormOpen]     = useState(false)
  const [formSaving, setFormSaving] = useState(false)
  const [journalNames, setJournalNames] = useState<JournalName[]>([])
  const [departemenOpts, setDepartemenOpts] = useState<DepartemenOption[]>([])
  const [formNameId, setFormNameId]   = useState('')
  const [formNameObj, setFormNameObj] = useState<JournalName | null>(null)
  const [formDate, setFormDate]       = useState(today())
  const [formCabang, setFormCabang]   = useState('')
  // Financial dimension opsional, level journal (bukan per baris) — lihat gap #17.
  const [formDepartemenId, setFormDepartemenId] = useState('')
  const [formDesc, setFormDesc]       = useState('')
  const [formLines, setFormLines]     = useState<FormLine[]>([])
  // null = mode Create; ada nilai = mode Edit journal Draft (Nama/Tanggal/Cabang dikunci)
  const [formEditId, setFormEditId]   = useState<string | null>(null)
  // updated_at journal saat form dibuka (optimistic-lock token) — dikirim balik
  // saat update() supaya server bisa deteksi kalau user/tab lain sudah nyimpen
  // duluan sejak form ini dibuka. '' = draft belum pernah diedit / mode Create.
  const [formExpectedUpdatedAt, setFormExpectedUpdatedAt] = useState('')
  // Presence: user LAIN yang memegang dokumen ini saat form dibuka. Hanya
  // peringatan — form tetap bisa diisi & disimpan; yang benar-benar menolak
  // tabrakan adalah optimistic lock di server (expected_updated_at).
  const [formEditingBy, setFormEditingBy] = useState<string | null>(null)
  const lineKeyRef = useRef(0)
  const [selectedLineIdx, setSelectedLineIdx] = useState<number | null>(null)
  const [checkedLines, setCheckedLines]       = useState<Set<number>>(new Set())

  // Detail dokumen non-Draft (Posted/Reversed/Waiting Approval) TIDAK lagi
  // ditampilkan sbg modal di sini — sudah pindah ke halaman tersendiri
  // (MovementDetailPage, /inventory/movement/detail?journal_id=X).

  // Confirm
  const [postConfirm, setPostConfirm]       = useState<JournalHeader | null>(null)
  const [savePostConfirm, setSavePostConfirm] = useState(false) // konfirmasi "Post" dari form create
  const [pendingPostId, setPendingPostId]   = useState<string | null>(null) // journal_id tersimpan, siap di-Post (lolos validate)

  // Validate / Post preview — uji coba posting TANPA benar-benar memposting.
  // Hanya relevan saat dokumen sudah tersimpan & masih Draft (butuh formEditId).
  const [validating, setValidating]         = useState(false)
  const [validateResult, setValidateResult] = useState<ValidatePreview | null>(null)
  const [deleteConfirm, setDeleteConfirm]   = useState(false)
  const [deleting, setDeleting]             = useState(false)

  // Marking (D365-style) — untuk baris OUT. Di halaman ini SELALU mode
  // in-memory dari form Draft (dokumen non-Draft ada di MovementDetailPage).
  const [markingTarget, setMarkingTarget] = useState<MarkingTarget | null>(null)
  const [formMarkingIdx, setFormMarkingIdx] = useState<number | null>(null)

  // Audit
  const [auditOpen, setAuditOpen]           = useState(false)
  const [auditRow, setAuditRow]             = useState<JournalHeader | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // Import Lines — mengisi grid Lines form Create/Edit yang SEDANG terbuka.
  // Baris hasil import hanya masuk ke state form (formLines); tersimpan saat
  // user menekan Simpan, lewat create()/update() yang sama dgn input manual.
  const [importLinesOpen, setImportLinesOpen]     = useState(false)
  const [importLinesFile, setImportLinesFile]     = useState<File | null>(null)
  const [importingLines, setImportingLines]       = useState(false)
  const [importLinesMode, setImportLinesMode]     = useState<'replace' | 'append'>('append')
  const [importLinesResult, setImportLinesResult] = useState<{ message: string; row_errors?: string[]; skipped_empty?: number; imported?: number } | null>(null)
  const [downloadingSample, setDownloadingSample] = useState(false)

  // Gudang opts
  const [gudangOpts, setGudangOpts] = useState<GudangOption[]>([])

  const tableContainerRef = useRef<HTMLDivElement>(null)

  // ── Dynamic page limit ───────────────────────────────────────────────────

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const obs = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h)
      setLimit(prev => { if (prev === rows) return prev; setPage(1); return rows })
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  // ── Cabang ───────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!user) return
    const cab = user.user_cabang
    setSelectedCabang(cab)
    setFormCabang(cab)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then(r => setCabangList((r.results ?? []).filter(c => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<CabangListResponse>(API.cabangList)
        .then(r => { if (r.success) setCabangList(r.results ?? []) })
        .catch(() => {})
    }
  }, [user])

  useEffect(() => {
    if (!cabangOpen) return
    function h(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [cabangOpen])

  // ── Presence heartbeat ───────────────────────────────────────────────────
  // Selama form Edit Draft terbuka, kabari server berkala bahwa dokumen ini
  // sedang dibuka — supaya daftar milik user lain menampilkan penandanya.
  // Interval < TTL server (90 dtk) supaya presence tidak sempat basi sendiri
  // sementara formnya masih benar-benar terbuka.
  useEffect(() => {
    if (!formOpen || !formEditId) return
    const id = formEditId
    let cancelled = false

    const ping = () => {
      apiFetch<{ success: boolean; holder: { user_name: string } | null }>(
        API.inventoryJournalPresence, { method: 'POST', body: toFormBody({ journal_id: id, action: 'touch' }) })
        .then(r => { if (!cancelled && r.success) setFormEditingBy(r.holder?.user_name ?? null) })
        .catch(() => {})
    }
    ping()
    const timer = window.setInterval(ping, 30_000)

    return () => {
      cancelled = true
      window.clearInterval(timer)
      // Form ditutup / pindah dokumen → lepaskan penanda. Best-effort: kalau
      // gagal (tab keburu ditutup), baris presence-nya basi sendiri.
      apiFetch(API.inventoryJournalPresence, { method: 'POST', body: toFormBody({ journal_id: id, action: 'release' }) }).catch(() => {})
    }
  }, [formOpen, formEditId])

  const selectedCabangNama = cabangList.find(c => c.cabang_kode === selectedCabang)?.cabang_nama
    || user?.user_cabangnama || '—'

  // ── Ctx menu close ────────────────────────────────────────────────────────


  // ── Load journal names & gudang ───────────────────────────────────────────

  useEffect(() => {
    const cab = formCabang || selectedCabang
    if (!cab) return
    const fd = new FormData()
    fd.append('journal_type', 'Movement')
    fd.append('cabang', cab)
    apiFetch<{ success: boolean; results: JournalName[] }>(API.inventoryJournalNames, { method: 'POST', body: fd })
      .then(r => { if (r.success) setJournalNames(r.results ?? []) })
      .catch(() => {})
  }, [formCabang, selectedCabang])

  // Departemen (financial dimension opsional) — statis, tidak bergantung cabang.
  useEffect(() => {
    apiFetch<{ success: boolean; results: DepartemenOption[] }>(API.inventoryJournalDepartemenList)
      .then(r => { if (r.success) setDepartemenOpts(r.results ?? []) })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const cab = formCabang || selectedCabang
    if (!cab) return
    apiFetch<{ success: boolean; results: { gudang_kode: string; gudang_nama: string }[] }>(
      API.gudangList, { method: 'POST', body: toFormBody({ gudang_cabang: cab, limit: '200' }) })
      .then(r => {
        if (r.success)
          setGudangOpts(r.results.map(g => ({ value: g.gudang_kode, label: g.gudang_nama || g.gudang_kode })))
      })
      .catch(() => {})
  }, [formCabang, selectedCabang])

  // ── Fetch list ────────────────────────────────────────────────────────────

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = {
        start: String((page - 1) * limit), limit: String(limit),
        journal_type: 'Movement',
      }
      if (selectedCabang)        body.cabang           = selectedCabang
      if (search)                body.query            = search
      if (filterStatus)          body.status           = filterStatus
      if (sort)                  { body.sort_field = sort.field; body.sort_dir = sort.dir }
      const r = await apiFetch<{ success: boolean; total: number; results: JournalHeader[] }>(
        API.inventoryJournalList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [page, selectedCabang, search, limit, filterStatus, sort])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // ── Search/reset ──────────────────────────────────────────────────────────

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() {
    setSearchInput(''); setSearch(''); setFilterStatus('')
    setPage(1)
  }

  // ── Selection ─────────────────────────────────────────────────────────────

  // Hanya journal Draft (Not Posted) yang bisa dipilih — satu-satunya aksi massal
  // yang tersedia (Hapus) hanya berlaku untuk Draft.
  const draftIds = data.filter(r => r.status === 'Not Posted').map(r => r.journal_id)

  function toggleSelect(id: string) {
    setSelectedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }
  function toggleSelectAll() {
    if (selectedIds.size === draftIds.length && draftIds.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(draftIds))
  }
  const allSelected  = draftIds.length > 0 && selectedIds.size === draftIds.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < draftIds.length

  // ── Form helpers ──────────────────────────────────────────────────────────

  function newLine(): FormLine {
    return {
      key: ++lineKeyRef.current,
      produk_id: '', produk_kode: '', produk_nama: '',
      gudang_kode: '', satuan: '', satuanOpts: [],
      qty: '', cost_price: '', keterangan: '',
      batch_number: '', exp_date: '',
    }
  }

  // Total live di form — dihitung client-side dari formLines saat ini, sama
  // rumus dgn writeLines() di backend (SUM abs(qty), SUM abs(qty)*cost_price).
  // Sebelumnya total baru terlihat setelah tersimpan (server yang menghitung);
  // sekarang user langsung lihat sambil mengetik, sebelum klik Simpan/Post.
  const formTotalQty   = formLines.reduce((s, l) => s + Math.abs(Number(l.qty) || 0), 0)
  const formTotalValue = formLines.reduce((s, l) => s + Math.abs(Number(l.qty) || 0) * (Number(l.cost_price) || 0), 0)

  function openCreate() {
    setFormEditId(null)
    setFormExpectedUpdatedAt('')
    setAuditRow(null)
    setFormNameId('')
    setFormNameObj(null)
    setFormDate(today())
    setFormCabang(selectedCabang)
    setFormDepartemenId('')
    setFormDesc('')
    setFormLines([newLine()])
    setSelectedLineIdx(null)
    setCheckedLines(new Set())
    setFormOpen(true)
  }

  function handleLineChange(idx: number, patch: Partial<FormLine>) {
    setFormLines(prev => {
      const next = [...prev]
      next[idx] = { ...next[idx], ...patch }
      return next
    })
  }
  // Urutan baris = urutan array formLines. Server menyimpannya ke kolom
  // line_number (1,2,3... per journal) mengikuti urutan array ini, dan
  // detail/print membacanya kembali dgn ORDER BY line_number — jadi menukar
  // urutan di sini sudah cukup utk menata ulang urutan tersimpan secara permanen.
  function moveLine(idx: number, dir: -1 | 1) {
    setFormLines(prev => {
      const target = idx + dir
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      ;[next[idx], next[target]] = [next[target], next[idx]]
      return next
    })
    setSelectedLineIdx(idx + dir)
  }
  function toggleCheckedLine(idx: number) {
    setCheckedLines(prev => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx); else next.add(idx)
      return next
    })
  }
  function removeCheckedLines() {
    setFormLines(prev => prev.filter((_, i) => !checkedLines.has(i)))
    setCheckedLines(new Set())
  }

  // ── Marking (in-memory, dari form Create) ──────────────────────────────────

  function openFormMarking(idx: number) {
    const ln = formLines[idx]
    if (!ln.produk_id) { toast.error('Pilih produk terlebih dahulu.'); return }
    if (Number(ln.qty) === 0) { toast.error('Isi qty baris terlebih dahulu.'); return }
    if (!formCabang) { toast.error('Pilih cabang terlebih dahulu.'); return }
    setFormMarkingIdx(idx)
    setMarkingTarget({
      produk_id:    ln.produk_id,
      produk_kode:  ln.produk_kode,
      produk_nama:  ln.produk_nama,
      cabang:       formCabang,
      issueQty:     Math.abs(Number(ln.qty)),
      direction:    Number(ln.qty) < 0 ? 'out' : 'in',
      initialMarks: ln.markings ?? [],
    })
  }

  // ── Save ──────────────────────────────────────────────────────────────────

  // Validasi field umum + lines. Return null (dan tampilkan toast) bila tidak valid,
  // atau array lines siap-kirim (sudah difilter & di-shape sesuai payload backend).
  function validateFormLines(): { produk_id: string; gudang_kode: string; gudang_cabang: string; satuan_nama: string; qty: string; cost_price: string; keterangan: string; batch_number: string; exp_date: string; markings: MarkEntry[] }[] | null {
    if (!formNameId)          { toast.error('Pilih Journal Name.'); return null }
    if (!formDesc.trim())     { toast.error('Deskripsi wajib diisi.'); return null }
    if (!formCabang)          { toast.error('Cabang wajib diisi.'); return null }
    const filledLines = formLines.filter(l => l.produk_id && l.qty !== '' && Number(l.qty) !== 0)
    if (!filledLines.length) { toast.error('Minimal satu baris item dengan qty valid.'); return null }
    const validLines = filledLines.filter(l => l.gudang_kode.trim() !== '')
    if (validLines.length !== filledLines.length) { toast.error('Gudang wajib dipilih untuk setiap baris item.'); return null }

    return validLines.map(l => ({
      produk_id:     l.produk_id,
      gudang_kode:   l.gudang_kode,
      gudang_cabang: formCabang,
      satuan_nama:   l.satuan,
      qty:           l.qty,
      cost_price:    l.cost_price || '0',
      keterangan:    l.keterangan,
      batch_number:  Number(l.qty) > 0 ? l.batch_number : '',
      exp_date:      Number(l.qty) > 0 ? l.exp_date : '',
      markings:      Number(l.qty) !== 0 ? (l.markings ?? []) : [],
    }))
  }

  // Simpan sebagai Draft (create atau update, TIDAK memposting). Return journal_id
  // tersimpan bila berhasil, null bila gagal (toast sudah ditampilkan).
  async function saveDraft(): Promise<string | null> {
    const lines = validateFormLines()
    if (!lines) return null

    const body: Record<string, string> = {
      journal_id: formEditId ?? '', journal_name_id: formNameId, journal_date: formDate, cabang: formCabang,
      departemen_id: formDepartemenId, description: formDesc, do_post: '', lines: JSON.stringify(lines),
    }
    // Optimistic-lock token — hanya relevan utk update() journal Draft yang sudah ada.
    if (formEditId) body.expected_updated_at = formExpectedUpdatedAt
    const r = await apiFetch<{ success: boolean; message: string; journal_id?: string; conflict?: boolean }>(
      formEditId ? API.inventoryJournalUpdate : API.inventoryJournalCreate,
      { method: 'POST', body: toFormBody(body) },
    )
    if (!r.success) {
      toast.error(r.message)
      // Konflik edit bersamaan: muat ulang detail journal supaya form menampilkan
      // state terbaru (termasuk updated_at baru), user bisa lihat & ulang input.
      if (r.conflict && formEditId) await openDetailById(formEditId)
      return null
    }
    return r.journal_id ? String(r.journal_id) : formEditId
  }

  // Tombol "Simpan" — simpan sebagai Draft, form TETAP terbuka (reload konten
  // dari server supaya journal_id/updated_at baru terisi & siap disimpan lagi).
  async function handleSave() {
    setFormSaving(true)
    try {
      const savedId = await saveDraft()
      if (!savedId) return
      toast.success(formEditId ? 'Journal berhasil diperbarui.' : 'Journal berhasil disimpan (Draft).')
      await openDetailById(savedId)
      fetchData()
    } catch { toast.error('Gagal menyimpan data.') }
    finally { setFormSaving(false) }
  }

  // Tombol "Post" di form Create/Edit: simpan dulu (Draft) lalu validasi ke
  // server (oversell/periode closing) SEBELUM buka dialog konfirmasi — supaya
  // error stok ketahuan lebih awal & mencerminkan lines yang BENAR-BENAR akan
  // diposting (bukan validasi thd data lama di server sementara form punya
  // perubahan belum tersimpan). Confirm dialog memanggil /post biasa terhadap
  // journal_id yang sudah tersimpan+valid ini — bukan create/update lagi.
  async function handlePostClick() {
    setFormSaving(true)
    try {
      const savedId = await saveDraft()
      if (!savedId) return
      const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryJournalValidate, {
        method: 'POST', body: toFormBody({ journal_id: savedId }),
      })
      if (!r.success) { toast.error(r.message ?? 'Journal tidak siap diposting.'); return }
      setPendingPostId(savedId)
      setSavePostConfirm(true)
    } finally {
      setFormSaving(false)
    }
  }

  // ── Validate / Post preview — uji coba posting tanpa benar-benar memposting ──
  // Menjalankan seluruh guard Post di server (stok cukup, status, item blocking,
  // periode closing, dst) lalu menampilkan preview dampak ke stok per baris.
  // TIDAK mengubah data apa pun. Butuh formEditId (journal sudah tersimpan).
  async function handleValidate() {
    if (!formEditId) return
    setValidating(true)
    setValidateResult(null)
    try {
      const r = await apiFetch<{ success: boolean; message: string; preview?: ValidatePreviewLine[] }>(
        API.inventoryJournalValidate, {
          method: 'POST', body: toFormBody({ journal_id: formEditId }),
        })
      setValidateResult({ ok: r.success, message: r.message, lines: r.preview ?? [], snapshot: linesFingerprint(formLines) })
    } catch {
      setValidateResult({ ok: false, message: 'Gagal menghubungi server untuk validasi.', lines: [], snapshot: linesFingerprint(formLines) })
    } finally { setValidating(false) }
  }

  // Confirm dialog "Simpan & Post" → journal sudah tersimpan+tervalidasi
  // (handlePostClick), tinggal Post langsung (tanpa simpan ulang). Kalau cabang
  // journal ini punya approval workflow aktif, backend TIDAK langsung memposting
  // — status jadi 'Waiting Approval' (r.waiting_approval=true) & baris/layer
  // belum disentuh sama sekali. Begitu approver klik Approve, movement diproses
  // otomatis tanpa perlu Post manual lagi.
  async function handleConfirmPost() {
    if (!pendingPostId) return
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; waiting_approval?: boolean }>(API.inventoryJournalPost, {
        method: 'POST', body: toFormBody({ journal_id: pendingPostId }),
      })
      if (r.success) {
        if (r.waiting_approval) toast.info(r.message)
        else toast.success(r.message)
        setFormOpen(false)
        setSavePostConfirm(false)
        setPendingPostId(null)
        fetchData()
      } else {
        toast.error(r.message)
      }
    } finally {
      setFormSaving(false)
    }
  }

  // ── Detail ────────────────────────────────────────────────────────────────

  async function openDetail(row: JournalHeader) {
    await openDetailById(row.journal_id)
  }

  // Variant ringan — cuma butuh journal_id (dipakai jg oleh restore-from-URL,
  // saat baris JournalHeader lengkapnya belum tentu ada di `data`).
  async function openDetailById(journalId: string) {
    const r = await apiFetch<{ success: boolean; header: JournalHeader; lines: (JournalLine & { markings?: MarkEntry[] })[] }>(
      API.inventoryJournalDetail + `?journal_id=${journalId}`)
    if (!r.success) { toast.error('Gagal memuat detail.'); return }

    setAuditRow(r.header) // untuk ikon Audit Trail di header modal

    // Draft → buka form editable (bisa tambah/edit baris). Nama/Tanggal/Cabang dikunci.
    if (r.header.status === 'Not Posted') {
      setFormEditId(String(r.header.journal_id))
      setFormExpectedUpdatedAt(r.header.updated_at ?? '')
      // Diisi ulang oleh heartbeat begitu form terbuka; dikosongkan dulu supaya
      // peringatan dokumen sebelumnya tidak ikut terbawa.
      setFormEditingBy(null)
      setFormNameId(String(r.header.journal_name_id ?? ''))
      setFormNameObj(journalNames.find(n => String(n.value) === String(r.header.journal_name_id)) ?? null)
      setFormDate(String(r.header.journal_date).slice(0, 10))
      setFormCabang(r.header.cabang)
      setFormDepartemenId(r.header.departemen_id != null ? String(r.header.departemen_id) : '')
      setFormDesc(r.header.description ?? '')
      setFormLines(r.lines.length ? r.lines.map(l => ({
        key:         ++lineKeyRef.current,
        produk_id:   String(l.produk_id),
        produk_kode: l.produk_kode ?? '',
        produk_nama: l.produk_nama ?? '',
        gudang_kode: l.gudang_kode ?? '',
        satuan:      l.satuan_nama ?? '',
        satuanOpts:  l.satuan_nama ? [{ value: l.satuan_nama, label: l.satuan_nama }] : [],
        qty:         String(Number(l.qty)),
        cost_price:  l.cost_price == null || l.cost_price === '' ? '' : String(Number(l.cost_price)),
        keterangan:  l.keterangan ?? '',
        batch_number: l.batch_number ?? '',
        exp_date:    l.exp_date ? String(l.exp_date).slice(0, 10) : '',
        markings:    (l.markings ?? []).map(mk => ({ movement_id: String(mk.movement_id), qty: Number(mk.qty) || 0, lot_id: mk.lot_id })),
      })) : [newLine()])
      setSelectedLineIdx(null)
      setCheckedLines(new Set())
      setFormOpen(true)
      return
    }

    // Posted / Reversed / Waiting Approval → halaman detail tersendiri
    // (/inventory/movement/detail), bukan modal. Halaman itu memuat sendiri
    // header + lines dari journal_id, jadi di sini cukup navigasi.
    navigate(`/inventory/movement/detail?journal_id=${r.header.journal_id}`)
  }

  // ── Post ──────────────────────────────────────────────────────────────────

  async function handlePost(row: JournalHeader) {
    setPostConfirm(null)
    const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryJournalPost, {
      method: 'POST', body: toFormBody({ journal_id: row.journal_id }),
    })
    if (r.success) { toast.success(r.message); fetchData() }
    else toast.error(r.message ?? 'Gagal posting.')
  }

  // ── Delete (Draft saja) ─────────────────────────────────────────────────────

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryJournalDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(Array.from(selectedIds)) }),
      })
      if (r.success) {
        toast.success(r.message)
        setDeleteConfirm(false)
        setSelectedIds(new Set())
        fetchData()
      } else {
        toast.error(r.message ?? 'Gagal menghapus.')
      }
    } finally {
      setDeleting(false)
    }
  }

  // ── Import Lines (mengisi grid Lines form Create/Edit yang sedang terbuka) ─

  function openImportLines() {
    setImportLinesFile(null)
    setImportLinesResult(null)
    // Grid yang masih kosong (1 baris hampa dari newLine) tidak perlu
    // dipertahankan — default "ganti". Kalau sudah ada isi, default "tambah"
    // supaya pekerjaan yang sudah diketik tidak hilang tanpa sengaja.
    const hasFilledLines = formLines.some(l => l.produk_id || l.qty)
    setImportLinesMode(hasFilledLines ? 'append' : 'replace')
    setImportLinesOpen(true)
  }

  async function handleImportLines() {
    const cab = formCabang || selectedCabang
    if (!cab)              { toast.error('Cabang belum diketahui.'); return }
    if (!importLinesFile)  { toast.error('File Excel wajib dipilih.'); return }

    setImportingLines(true)
    setImportLinesResult(null)
    try {
      const fd = new FormData()
      fd.append('cabang', cab)
      fd.append('file', importLinesFile)
      const r = await apiFetch<{
        success: boolean; message: string; lines?: (FormLine & { produk_kode?: string; produk_nama?: string; satuan_nama?: string })[]
        imported?: number; row_errors?: string[]; skipped_empty?: number
      }>(API.inventoryJournalImportLines, { method: 'POST', body: fd })

      setImportLinesResult({ message: r.message, row_errors: r.row_errors, skipped_empty: r.skipped_empty, imported: r.imported })
      if (!r.success) { toast.error(r.message ?? 'Gagal import.'); return }

      const imported: FormLine[] = (r.lines ?? []).map(l => ({
        key: ++lineKeyRef.current,
        produk_id: String(l.produk_id), produk_kode: l.produk_kode ?? '', produk_nama: l.produk_nama ?? '',
        gudang_kode: l.gudang_kode ?? '',
        satuan: l.satuan_nama ?? '',
        satuanOpts: l.satuan_nama ? [{ value: l.satuan_nama, label: l.satuan_nama }] : [],
        qty: String(Number(l.qty)), cost_price: l.cost_price == null || l.cost_price === '' ? '' : String(Number(l.cost_price)),
        keterangan: l.keterangan ?? '',
        batch_number: l.batch_number ?? '', exp_date: l.exp_date ?? '',
        markings: [],
      }))
      if (!imported.length) { toast.error('Tidak ada baris yang bisa dipakai.'); return }

      setFormLines(prev => importLinesMode === 'replace'
        ? imported
        // Buang baris hampa di ekor grid supaya tidak terselip di tengah.
        : [...prev.filter(l => l.produk_id || l.qty), ...imported])
      setCheckedLines(new Set()); setSelectedLineIdx(null)

      toast.success(r.message)
      // Ada baris dilewati → modal tetap terbuka supaya daftarnya sempat dibaca.
      if (!r.row_errors?.length) setImportLinesOpen(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal import.')
    } finally {
      setImportingLines(false)
    }
  }

  // Download file .xlsx contoh (header + 1 baris placeholder) supaya format
  // kolom yang wajib jelas sebelum user menyusun file import sendiri.
  async function handleDownloadImportLinesSample() {
    setDownloadingSample(true)
    try {
      const res = await fetch(API.inventoryJournalImportLinesSample, { credentials: 'include' })
      if (!res.ok) { toast.error('Gagal download sample.'); return }
      const blob = await res.blob()
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href; a.download = 'movement_import_lines_sample.xlsx'
      document.body.appendChild(a); a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(href)
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setDownloadingSample(false)
    }
  }

  // Hasil Validate hanya ditampilkan selama baris form belum diubah sejak
  // validasi dijalankan — diturunkan saat render (bukan disimpan/di-reset lewat
  // effect), jadi tidak ada jalur perubahan yang bisa terlewat.
  const validateShown = validateResult && validateResult.snapshot === linesFingerprint(formLines)
    ? validateResult : null

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Movement Journal' }]}
        title="Movement Journal"
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button
              type="button"
              onClick={() => setCabangOpen(v => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
            >
              <span className="truncate">{selectedCabangNama}</span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                {cabangList.length === 0 && (
                  <p className="px-3 py-3 text-center text-theme-xs text-gray-400">Tidak ada cabang</p>
                )}
                {cabangList.map(c => {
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

      <Toolbar className="border-gray-300">
        <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openCreate} style={{ zoom: '90%' }}>
          Baru
        </Button>

        <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
          disabled={selectedIds.size === 0} onClick={() => setDeleteConfirm(true)} style={{ zoom: '90%' }}>
          Hapus{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
        </Button>

        <ToolbarDivider />

        {/* Status filter */}
        <select
          value={filterStatus}
          onChange={e => { setFilterStatus(e.target.value); setPage(1) }}
          style={{ zoom: '90%' }}
          className="h-8 px-2 border border-gray-300 rounded text-[12px] bg-white text-gray-700 outline-none hover:border-brand-400 focus:border-brand-400"
        >
          {STATUS_OPTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>

        <ToolbarDivider />

        <ToolbarSearch
          value={searchInput}
          onChange={e => setSearchInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleSearch()}
          placeholder="Cari no. journal / deskripsi…"
        />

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
        <DataTable<JournalHeader>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={r => r.journal_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowClick={row => openDetail(row)}
          rowClassName={r => selectedIds.has(r.journal_id) ? 'bg-blue-50' : undefined}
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
                <input type="checkbox" checked={selectedIds.has(r.journal_id)}
                  disabled={r.status !== 'Not Posted'}
                  title={r.status !== 'Not Posted' ? 'Hanya journal Draft yang bisa dihapus' : undefined}
                  onChange={() => toggleSelect(r.journal_id)}
                  onClick={e => e.stopPropagation()} className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-30" />
              ),
            },
            {
              key: 'journal_number', header: 'No. Journal', sortable: true, className: 'w-[180px]',
              cell: r => (
                <span className="inline-flex items-center gap-1.5">
                  <button type="button" className="text-brand-600 hover:underline text-left"
                    onClick={() => openDetail(r)}>
                    {r.journal_number}
                  </button>
                  {/* Penanda dokumen Draft yang sedang dibuka user lain. Advisory
                      saja — dokumen tetap boleh dibuka; guard sesungguhnya ada di
                      optimistic lock saat Simpan. */}
                  {r.editing_by && (
                    <span
                      className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-medium text-amber-700"
                      title={`Sedang dibuka oleh ${r.editing_by}${r.editing_since ? ` sejak ${formatDateTime(r.editing_since)}` : ''}. Perubahan Anda bisa ditolak saat menyimpan.`}
                    >
                      <Lock className="h-2.5 w-2.5" />
                      {r.editing_by}
                    </span>
                  )}
                </span>
              ),
            },
            {
              key: 'journal_date', header: 'Tanggal', sortable: true, className: 'w-[95px]',
              cell: r => <span>{formatDate(r.journal_date)}</span>,
            },
            { key: 'journal_name', header: 'Name', className: 'w-[90px]' },
            { key: 'cabang', header: 'Cabang', className: 'w-[80px]' },
            {
              key: 'departemen_nama', header: 'Departemen', className: 'w-[100px]',
              cell: r => <span className="text-gray-500">{r.departemen_nama || '-'}</span>,
            },
            {
              key: 'description', header: 'Deskripsi',
              cell: r => <span className="text-gray-500">{r.description || '-'}</span>,
            },
            {
              key: 'offset_account', header: 'Offset Account', className: 'w-[120px]',
              cell: r => <span>{r.offset_account || '-'}</span>,
            },
            {
              key: 'status', header: 'Status', className: 'w-[85px]', align: 'center',
              cell: r => (
                <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${STATUS_BADGE[r.status] ?? 'bg-gray-100 text-gray-700'}`}>
                  {STATUS_LABEL[r.status] ?? r.status}
                </span>
              ),
            },
            {
              key: 'total_qty', header: 'Total Qty', className: 'w-[80px]', align: 'right',
              cell: r => <span className="font-medium">{fmtNum(r.total_qty)}</span>,
            },
            {
              key: 'total_value', header: 'Total Value', className: 'w-[110px]', align: 'right',
              cell: r => <span className="font-medium">{fmtNum(r.total_value)}</span>,
            },
            {
              key: 'created_by', header: 'Dibuat Oleh', className: 'w-[120px]',
              cell: r => <span className="text-gray-400 text-xs">{r.created_by || '-'}</span>,
            },
          ]}
        />
      </div>

      <Pagination
        page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData()}
      />

      {/* ── Create / Edit Modal ───────────────────────────────────────────── */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formEditId ? 'Edit Movement Journal (Draft)' : 'Buat Movement Journal'}
        width={1120}
        centered
        bodyPadding={false}
        headerActions={formEditId && auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Tutup</Button>
            {/* Validate — butuh formEditId, jadi hanya muncul setelah dokumen
                tersimpan (mode Edit Draft). Dry-run: tidak mengubah data. */}
            {formEditId && (
              <Button variant="outline" size="sm" onClick={handleValidate}
                disabled={formSaving || validating} className="gap-1.5"
                title="Uji coba posting tanpa benar-benar memposting">
                <ShieldCheck size={14} /> {validating ? 'Memvalidasi...' : 'Validate'}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => handleSave()} disabled={formSaving}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
            {canPost && (
              <Button variant="primary" size="sm" onClick={handlePostClick} disabled={formSaving} className="gap-1.5">
                <Send size={14} /> Post
              </Button>
            )}
          </div>
        }
      >
        <div className="flex flex-col">
          {/* Peringatan dokumen sedang dibuka user lain. Sengaja TIDAK mengunci
              form: presence bersifat advisory (heartbeat bisa basi/salah), dan
              penolakan yang benar-benar mengikat sudah dilakukan server saat
              Simpan lewat optimistic lock. */}
          {formEditId && formEditingBy && (
            <div className="flex items-start gap-2 px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-[12.5px] text-amber-800">
              <Lock className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" strokeWidth={2.5} />
              <span>
                Dokumen ini sedang dibuka oleh <b>{formEditingBy}</b>. Anda tetap bisa mengubah,
                tetapi bila dia menyimpan lebih dulu, perubahan Anda akan ditolak saat Simpan.
              </span>
            </div>
          )}

          {/* Header fields */}
          <div className="px-5 py-4 grid grid-cols-2 gap-4 border-b border-gray-200">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Journal Name <span className="text-red-500">*</span></label>
              <SelectSearch
                value={formNameId}
                disabled={!!formEditId}
                onChange={v => {
                  setFormNameId(v)
                  const found = journalNames.find(n => n.value === v) ?? null
                  setFormNameObj(found)
                  setFormDesc(found?.description ?? '')
                }}
                options={journalNames.map(n => ({ value: n.value, label: n.name, sublabel: n.description, keywords: n.description }))}
                placeholder="— Pilih Name —"
                searchPlaceholder="Cari journal name..."
                clearable={false}
              />
              {formNameObj && !formNameObj.offset_account && (
                <p className="text-[11px] text-red-500 mt-0.5">⚠ Offset Account belum diset.</p>
              )}
            </div>

            {/* Offset Account (COA) — info saja, tidak bisa diubah di sini.
                Sumbernya Journal Name; ubah lewat menu Journal Names. */}
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Offset Account (COA)</label>
              <div className="w-full h-8 px-2 border border-gray-200 rounded bg-gray-50 flex items-center gap-2 text-sm">
                {formNameObj?.offset_account ? (
                  <>
                    <span className="font-mono text-gray-700 flex-shrink-0">{formNameObj.offset_account}</span>
                    <span className="text-gray-300 flex-shrink-0">|</span>
                    <span className="text-gray-600 truncate" title={formNameObj.offset_account_nama ?? ''}>
                      {formNameObj.offset_account_nama || '(nama akun tidak ditemukan)'}
                    </span>
                  </>
                ) : (
                  <span className="text-gray-400">— Pilih Journal Name dulu —</span>
                )}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal <span className="text-red-500">*</span></label>
              <input type="date" value={formDate} onChange={e => setFormDate(e.target.value)}
                disabled={!!formEditId}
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
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-600 mb-1">Deskripsi <span className="text-red-500">*</span></label>
              <Input value={formDesc} onChange={e => setFormDesc(e.target.value)} placeholder="Deskripsi wajib diisi" />
            </div>
          </div>

          {/* Lines */}
          <div className="px-5 py-3">
            <ItemGrid.Toolbar
              title="Lines"
              onAddLine={() => setFormLines(p => [...p, newLine()])}
              onRemove={removeCheckedLines}
              removeDisabled={checkedLines.size === 0}
              extraActions={
                <>
                  <button type="button"
                    onClick={() => {
                      if (checkedLines.size !== 1) return
                      openFormMarking([...checkedLines][0])
                    }}
                    disabled={checkedLines.size !== 1}
                    title={checkedLines.size !== 1 ? 'Centang tepat 1 baris terlebih dahulu' : 'Marking (pilih movement sumber)'}
                    className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-[12.5px] font-medium text-gray-900 hover:bg-gray-100 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed">
                    <Tag className="w-3.5 h-3.5" strokeWidth={2.5} /> Marking
                  </button>
                  <button type="button"
                    onClick={openImportLines}
                    title="Import baris dari Excel ke grid ini"
                    className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-[12.5px] font-medium text-gray-900 hover:bg-gray-100 transition-colors">
                    <Upload className="w-3.5 h-3.5" strokeWidth={2.5} /> Import Lines
                  </button>
                </>
              }
            />

            <ItemGrid.Root>
              <ItemGrid.Table
                gridCols={LINE_GRID_COLS}
                allChecked={formLines.length > 0 && checkedLines.size === formLines.length}
                onToggleAll={() => setCheckedLines(prev =>
                  prev.size === formLines.length ? new Set() : new Set(formLines.map((_, i) => i))
                )}
                emptyMessage={<>Belum ada item. Klik <span className="font-medium text-brand-600">Add line</span> untuk menambahkan produk.</>}
                header={
                  <>
                    <ItemGrid.Th align="right">No.</ItemGrid.Th>
                    <ItemGrid.Th>Produk</ItemGrid.Th>
                    <ItemGrid.Th>Satuan</ItemGrid.Th>
                    <ItemGrid.Th>Gudang</ItemGrid.Th>
                    <ItemGrid.Th align="right">Qty</ItemGrid.Th>
                    <ItemGrid.Th align="right">Harga/unit</ItemGrid.Th>
                    <ItemGrid.Th>Batch</ItemGrid.Th>
                    <ItemGrid.Th>Expiry</ItemGrid.Th>
                    <ItemGrid.Th>LOT ID</ItemGrid.Th>
                    <ItemGrid.Th>Keterangan</ItemGrid.Th>
                  </>
                }
              >
                {formLines.map((ln, idx) => (
                  <LineRowItem
                    key={ln.key}
                    idx={idx}
                    total={formLines.length}
                    row={ln}
                    selected={selectedLineIdx === idx}
                    onSelectRow={setSelectedLineIdx}
                    checked={checkedLines.has(idx)}
                    onToggleCheck={toggleCheckedLine}
                    cabang={formCabang}
                    gudangOpts={gudangOpts}
                    onChange={handleLineChange}
                    onMoveLine={moveLine}
                  />
                ))}
              </ItemGrid.Table>
            </ItemGrid.Root>

            {formLines.length > 0 && (
              <div className="flex justify-end gap-6 mt-2 pt-2 border-t border-gray-200">
                <div className="text-sm text-gray-500">
                  Total Qty: <span className="tabular-nums font-google-sans font-bold text-gray-800 ml-1">{fmtNum(formTotalQty)}</span>
                </div>
                <div className="text-sm text-gray-500">
                  Total Value: <span className="tabular-nums font-google-sans font-bold text-gray-800 ml-1">{fmtNum(formTotalValue)}</span>
                </div>
              </div>
            )}

            <p className="px-1 pt-2 text-[11px] text-gray-400">
              Qty <strong>positif</strong> = menambah stok (IN), qty <strong>negatif</strong> = mengurangi stok (OUT).
              Saat Post: IN membuat cost layer baru, OUT mengonsumsi cost layer FIFO untuk harga pokok.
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
                          <th className="text-left px-3 py-1.5 whitespace-nowrap">Gudang</th>
                          <th className="text-right px-3 py-1.5 whitespace-nowrap">Stok</th>
                        </tr>
                      </thead>
                      <tbody>
                        {validateShown.lines.map((l, i) => (
                          <tr key={i} className="border-b border-gray-100 last:border-b-0">
                            <td className="px-3 py-1.5">
                              <span className="text-gray-800">{l.produk_nama}</span>
                              <span className="text-gray-400 ml-1.5 font-mono text-[11px]">{l.produk_kode}</span>
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                              <span className={l.qty_base < 0 ? 'text-red-600' : 'text-emerald-700'}>
                                {l.qty_base > 0 ? '+' : ''}{fmtNum(l.qty_base)}
                              </span>
                              <span className="text-gray-400 ml-1">{l.satuan_dasar}</span>
                            </td>
                            <td className="px-3 py-1.5 font-mono text-gray-600 whitespace-nowrap">{l.gudang}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                              <span className="text-gray-400">{fmtNum(l.stok_before)}</span>
                              <span className="text-gray-400 mx-1">→</span>
                              <span className={cn('font-medium', l.stok_after < 0 ? 'text-red-600' : 'text-gray-800')}>{fmtNum(l.stok_after)}</span>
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
        </div>
      </Modal>




      {/* ── Post confirm ─────────────────────────────────────────────────── */}
      <ConfirmDialog
        open={!!postConfirm}
        onClose={() => setPostConfirm(null)}
        onConfirm={() => postConfirm && handlePost(postConfirm)}
        title="Post Journal"
        message={`Post journal ${postConfirm?.journal_number}? Stok dan ledger akan diperbarui.`}
        confirmText="Post"
        variant="primary"
      />

      {/* ── Save & Post confirm (dari form create) ────────────────────────── */}
      <ConfirmDialog
        open={savePostConfirm}
        onClose={() => { setSavePostConfirm(false); setPendingPostId(null) }}
        onConfirm={handleConfirmPost}
        title="Simpan & Post Movement"
        message="Movement akan diposting (atau diajukan untuk approval bila cabang ini mengaktifkan approval workflow). Setelah Posted, pembatalan hanya lewat Reverse. Lanjutkan?"
        confirmText="Post"
        variant="primary"
        loading={formSaving}
      />

      {/* Reverse / Approve / Batalkan Pengajuan sudah pindah ke
          MovementDetailPage — aksi itu hanya berlaku untuk dokumen non-Draft,
          dan halaman ini kini cuma menangani daftar + form Draft. */}

      {/* ── Delete confirm (Draft saja) ────────────────────────────────────── */}
      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Journal Draft"
        message={`Hapus ${selectedIds.size} journal Draft yang dipilih? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {/* ── Import Lines (mengisi grid Lines form Create/Edit) ─────────────── */}
      <Modal
        open={importLinesOpen}
        onClose={importingLines ? () => {} : () => setImportLinesOpen(false)}
        title="Import Lines — Isi Baris dari Excel"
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
              Kolom Excel (baris 1 = header): <strong>Kode Produk, Gudang, Qty, Harga, Batch, Expiry, Keterangan</strong>.
              Qty positif = IN, negatif = OUT. Satuan otomatis satuan dasar produk.
              Baris masuk ke grid Lines dan <strong>baru tersimpan saat Anda menekan Simpan/Post</strong>.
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

          {formLines.some(l => l.produk_id || l.qty) && (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Baris yang sudah ada di grid</label>
              <div className="flex gap-3">
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-gray-700 cursor-pointer">
                  <input type="radio" name="import-lines-mode" checked={importLinesMode === 'append'}
                    onChange={() => setImportLinesMode('append')} className="cursor-pointer" />
                  Tambahkan di bawah
                </label>
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-gray-700 cursor-pointer">
                  <input type="radio" name="import-lines-mode" checked={importLinesMode === 'replace'}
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

      {/* ── Per-row audit trail ──────────────────────────────────────────── */}
      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Journal"
          refLabel={auditRow.journal_number}
          endpoint={`${API.inventoryJournalAuditTrail}?journal_id=${auditRow.journal_id}`}
        />
      )}

      {/* ── Module-level audit trail ─────────────────────────────────────── */}
      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="InventoryJournal"
      />

      {/* ── Marking Modal (D365-style) ────────────────────────────────────── */}
      <MarkingModal
        open={!!markingTarget}
        target={markingTarget}
        onClose={() => { setMarkingTarget(null); setFormMarkingIdx(null) }}
        // Marking di halaman ini SELALU mode in-memory (dari form Draft) — hasilnya
        // ditulis ke baris form lewat onCommit, bukan langsung ke server. Dokumen
        // non-Draft sudah pindah ke MovementDetailPage & tidak bisa di-mark lagi.
        onCommit={(marks) => {
          if (formMarkingIdx === null) return
          const patch: Partial<FormLine> = { markings: marks }

          // Harga/unit MENGIKUTI marking. Saat Post, backend memakai weighted
          // average dari lot yang di-mark (cost_marked / qty_marked) dan
          // MENGABAIKAN harga input — jadi kalau form tetap menampilkan harga
          // FIFO hasil auto-fill, angka yang dilihat user berbeda dari yang
          // benar-benar dibukukan. Dihitung ulang di sini dgn rumus yang sama.
          //
          // Nilai 0 sengaja TIDAK diperlakukan sbg "kosong": lot sumber yang
          // memang tanpa rupiah harus membuat harga baris jadi 0 juga — itu
          // inti dari marking ke lot ber-rupiah nol.
          const totalQty = marks.reduce((s, m) => s + (Number(m.qty) || 0), 0)
          if (marks.length > 0 && marks.every(m => m.unit_cost != null)) {
            if (totalQty > 0.0001) {
              const totalCost = marks.reduce((s, m) => s + (Number(m.qty) || 0) * (Number(m.unit_cost) || 0), 0)
              patch.cost_price = String(totalCost / totalQty)
            } else if (marks.length === 1) {
              // Qty dikosongkan (0/blank = "auto"): backend mengalokasikan
              // min(sisa lot, sisa qty baris). Untuk SATU lot hasilnya pasti
              // memakai harga lot itu, jadi bisa dipastikan di sini.
              patch.cost_price = String(Number(marks[0].unit_cost) || 0)
            }
            // >1 lot tanpa qty: pembagiannya baru diketahui backend saat Post,
            // jadi harga tidak ditebak di sini — biarkan nilai yang ada.
          }

          handleLineChange(formMarkingIdx, patch)
        }}
      />

    </div>
  )
}
