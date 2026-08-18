import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import {
  RefreshCw, Search, Trash2, History, ChevronDown, Check, CheckCircle2,
  Send, Undo2, Eye, Pencil, Upload, Download,
} from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input, CurrencyInput } from '@/components/ui/input'
import { DatePicker } from '@/components/ui/date-picker'
import { SelectSearch } from '@/components/ui/select-search'
import { ItemGrid, cellInputCls, type GridSearchOption } from '@/components/ui/item-grid'
import { type Cabang } from '@/components/ui/cabang-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePagePerm } from '@/hooks/usePagePerm'

// ── Types ────────────────────────────────────────────────────────────────────
// Mirror CustomerPaymentPage.tsx, dipangkas: TANPA Settle Transaction & TANPA
// Method of Payment sama sekali — General Journal murni Dr/Cr bebas ke akun
// COA (Ledger) atau rekening bank (Bank). Prefix field: gj_ (header),
// gjl_ (line), gjlr_ (reclass).

interface GeneralJournalRow {
  gj_id:             string
  gj_no:             string
  gj_journal_name_id: string
  gj_journal_name:   string | null
  gj_voucher_no:     string | null
  gj_tanggal:        string
  gj_cabang:         string
  gj_keterangan:     string | null
  gj_total:          string | number
  gj_status:         string
  gj_created_by:     string | null
  gj_created_at:     string | null
  gj_updated_by:     string | null
  gj_updated_at:     string | null
  gj_posted_by:      string | null
  gj_posted_at:      string | null
  gj_reversed_by:    string | null
  gj_reversed_at:    string | null
  gj_reverse_reason: string | null
  journal_name_desc: string | null
  line_count:        string | number
}

interface JournalNameOption {
  value:             string
  jn_name:           string
  jn_description:    string
  jn_account_type:   AccountType | ''
  jn_voucher_series: string | null
  jn_journal_prefix: string | null
  label:             string
}

interface BankAccountOption {
  value:             string
  label:             string
  group_nama:        string | null
  account_kode:      string | null
  account_no_rek:    string | null
  account_akun_kode: string | null
}

interface AkunOption { value: string; akun_kode: string; label: string; akun_nama: string }
interface DepartemenOption { value: string; label: string; departemen_tipe?: string }

type AccountType = 'Ledger' | 'Bank'

const ACCOUNT_TYPE_OPTS: { value: AccountType; label: string }[] = [
  { value: 'Ledger', label: 'Ledger' },
  { value: 'Bank',   label: 'Bank' },
]

/** Transisi Account Type yang diizinkan saat Reclass baris Posted (harus sinkron dgn GeneralJournal::RECLASS_SAME_GROUP). */
const RECLASS_ALLOWED: Record<AccountType, AccountType[]> = {
  Ledger: ['Ledger'], Bank: ['Bank'],
}

/** Riwayat Reclass 1 baris — dari general_journal_line_reclass. */
interface ReclassEntry {
  gjlr_id: string
  gjlr_old_account_type: AccountType
  gjlr_old_account_nama: string | null
  gjlr_new_account_type: AccountType
  gjlr_new_account_nama: string | null
  gjlr_reason: string
  gjlr_reclass_voucher_no: string | null
  gjlr_created_by: string | null
  gjlr_created_at: string | null
}

interface JournalLine {
  /** Kunci lokal React saja. */
  key:                string
  /** gjl_id asli (dokumen sudah tersimpan). */
  gjl_id:             string
  gjl_tanggal:        string
  gjl_account_type:   AccountType
  gjl_account_id:     string
  /** Kode akun/rekening — kolom "Account" ala AX. */
  gjl_account_kode:   string
  /** Nama resolusi akun/rekening — kolom "Account name" ala AX (read-only, terisi otomatis). */
  gjl_account_label:  string
  gjl_debit:          string
  gjl_kredit:         string
  gjl_keterangan:     string
  /**
   * Offset account (OPSIONAL) — ala AX "Offset account". Bila diisi, sisi
   * LAWAN Debit/Kredit baris ini otomatis diposting ke akun ini saat Post,
   * jadi baris ini self-balancing dan tidak perlu baris ke-2 manual.
   * Kosong ('') = baris manual seperti biasa, harus dibalance baris lain.
   */
  gjl_offset_account_type:  AccountType | ''
  gjl_offset_account_id:    string
  gjl_offset_account_kode:  string
  gjl_offset_account_label: string
  /** Financial dimension opsional per baris — dibawa ke buku_besar.buku_departemen saat Post. */
  gjl_departemen_id:  string
  /** Jumlah kali baris ini sudah di-reclass + riwayatnya (dari detail()). */
  gjl_reclassed:      number
  reclass_history:    ReclassEntry[]
}

interface DetailResponse {
  success: boolean
  message?: string
  header: GeneralJournalRow & { jn_name: string | null; jn_voucher_series: string | null }
  lines: Array<{
    gjl_id:               string
    gjl_tanggal:          string
    gjl_account_type:     AccountType
    gjl_account_id:       string
    gjl_account_kode:     string | null
    gjl_account_nama:     string | null
    gjl_offset_account_type: AccountType | null
    gjl_offset_account_id:   string | null
    gjl_offset_account_kode: string | null
    gjl_offset_account_nama: string | null
    gjl_debit:            string | number
    gjl_kredit:           string | number
    gjl_keterangan:       string | null
    gjl_departemen_id:    string | number | null
    gjl_reclassed:        string | number | null
    reclass_history: ReclassEntry[]
  }>
}

/** Baris hasil parse Excel Import (server-side) — siap dipakai langsung jadi JournalLine. */
interface ImportedLine {
  gjl_tanggal:              string
  gjl_account_type:         AccountType
  gjl_account_id:           string
  gjl_account_kode:         string
  gjl_account_nama:         string
  gjl_offset_account_type:  AccountType | null
  gjl_offset_account_id:    string | null
  gjl_offset_account_kode:  string | null
  gjl_offset_account_nama:  string | null
  gjl_debit:                string
  gjl_kredit:               string
  gjl_keterangan:           string
  gjl_departemen_id:        number | null
}

const ALL_CABANG = 'ALL'

const STATUS_BADGE: Record<string, string> = {
  Draft:    'bg-amber-100 text-amber-700',
  Posted:   'bg-green-100 text-green-700',
  Reversed: 'bg-red-100 text-red-600',
}

const STATUS_OPTS = [
  { value: '',         label: 'Semua Status' },
  { value: 'Draft',    label: 'Draft' },
  { value: 'Posted',   label: 'Posted' },
  { value: 'Reversed', label: 'Reversed' },
]

/** Toleransi pembulatan rupiah — harus sama dgn GeneralJournal::EPS di backend. */
const EPS = 0.004

/**
 * Kolom grid Lines — mengikuti urutan AX "General journal" lines:
 * Date | Company | Account type | Account | Account name | Description |
 * Debit | Credit | Offset account type | Offset account | Departemen.
 * Tidak ada kolom Method of payment sama sekali (bukan cuma dinonaktifkan
 * spt Vendor/Customer Payment — memang tidak ada konsepnya di jurnal umum).
 */
const LINE_GRID_COLS = '32px 124px 74px 118px minmax(150px,0.9fr) 130px minmax(180px,1.1fr) 140px 140px 118px minmax(150px,0.9fr) 130px'

function today() { return new Date().toISOString().slice(0, 10) }

function fmtMoney(v: string | number | null | undefined): string {
  return (Number(v) || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

let lineSeq = 0
function newLine(description: string): JournalLine {
  lineSeq += 1
  return {
    key: `L${lineSeq}`, gjl_id: '',
    gjl_tanggal: today(),
    gjl_account_type: 'Ledger', gjl_account_id: '', gjl_account_kode: '', gjl_account_label: '',
    gjl_debit: '', gjl_kredit: '', gjl_keterangan: description,
    gjl_offset_account_type: '', gjl_offset_account_id: '', gjl_offset_account_kode: '', gjl_offset_account_label: '',
    gjl_departemen_id: '',
    gjl_reclassed: 0, reclass_history: [],
  }
}

const EMPTY_HEADER = {
  gj_id:              '',
  gj_journal_name_id: '',
  gj_tanggal:         today(),
  gj_keterangan:      '',
}

export default function GeneralJournalPage() {
  const { canCreate, canUpdate, canDelete, canShow } = usePagePerm()
  const { user } = useAuth()

  const [data, setData]   = useState<GeneralJournalRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]             = useState('')
  const [searchInput, setSearchInput]   = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo]     = useState('')

  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: GeneralJournalRow } | null>(null)

  // ── Journal form ───────────────────────────────────────────────────────────
  const [formOpen, setFormOpen]         = useState(false)
  const [header, setHeader]             = useState(EMPTY_HEADER)
  const [lines, setLines]               = useState<JournalLine[]>([])
  const [formSaving, setFormSaving]     = useState(false)
  const [formValidating, setFormValidating] = useState(false)
  const [formLoading, setFormLoading]   = useState(false)
  const [formReadOnly, setFormReadOnly] = useState(false)
  const [formCabang, setFormCabang]     = useState('')
  const [viewRow, setViewRow]           = useState<GeneralJournalRow | null>(null)
  const [checkedLines, setCheckedLines] = useState<Set<number>>(new Set())
  const [selectedLineIdx, setSelectedLineIdx] = useState<number | null>(null)

  const [journalNameOpts, setJournalNameOpts] = useState<JournalNameOption[]>([])
  const [departemenOpts, setDepartemenOpts]   = useState<DepartemenOption[]>([])
  // Token optimistic-lock: gj_updated_at yang dilihat client saat form dibuka
  // ('' bila draft belum pernah diedit / mode Create). Dikirim balik saat
  // save() supaya server bisa deteksi kalau user/tab lain sudah menyimpan
  // duluan sejak form ini dibuka.
  const [formExpectedUpdatedAt, setFormExpectedUpdatedAt] = useState('')

  // ── Reclass modal ────────────────────────────────────────────────────────
  const [reclassIdx, setReclassIdx]           = useState<number | null>(null)
  const [reclassNewType, setReclassNewType]   = useState<AccountType>('Ledger')
  const [reclassAccount, setReclassAccount]   = useState<{ id: string; kode: string; label: string } | null>(null)
  const [reclassReason, setReclassReason]     = useState('')
  const [reclassing, setReclassing]           = useState(false)

  // ── Import Excel ─────────────────────────────────────────────────────────
  const [importingLines, setImportingLines]     = useState(false)
  const [importLinesResult, setImportLinesResult] = useState<{ message: string; row_errors?: string[]; skipped_empty?: number } | null>(null)
  const importFileRef = useRef<HTMLInputElement>(null)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [postRow, setPostRow] = useState<GeneralJournalRow | null>(null)
  /** Konfirmasi Post yang dipicu dari tombol di dalam modal jurnal. */
  const [postConfirm, setPostConfirm] = useState(false)
  const [posting, setPosting] = useState(false)

  const [reverseRow, setReverseRow]       = useState<GeneralJournalRow | null>(null)
  const [reverseReason, setReverseReason] = useState('')
  const [reversing, setReversing]         = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<GeneralJournalRow | null>(null)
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

  useEffect(() => {
    if (!cabangOpen) return
    function handler(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  useEffect(() => {
    apiFetch<{ success: boolean; results: JournalNameOption[] }>(API.generalJournalJournalNames)
      .then((r) => { if (r.success) setJournalNameOpts(r.results ?? []) })
      .catch(() => {})
  }, [])

  // Departemen (financial dimension opsional per baris) — statis, tidak
  // bergantung cabang. Endpoint reuse dari Inventory Journal — generik,
  // tidak spesifik modul manapun.
  useEffect(() => {
    apiFetch<{ success: boolean; results: DepartemenOption[] }>(API.inventoryJournalDepartemenList)
      .then((r) => { if (r.success) setDepartemenOpts(r.results ?? []) })
      .catch(() => {})
  }, [])

  function accountLabel(o: BankAccountOption) {
    return o.group_nama ? `${o.group_nama} — ${o.label}` : o.label
  }

  // ── Cell search-in-grid lookups (GridSearchTrigger) — di-refresh saat Account Type berganti ──

  const searchBank = useCallback(async (q: string): Promise<GridSearchOption[]> => {
    if (!formCabang) return []
    const r = await apiFetch<{ success: boolean; results: BankAccountOption[] }>(
      `${API.bankAccountDropdown}?cabang=${encodeURIComponent(formCabang)}`)
    const results = r.success ? (r.results ?? []) : []
    const filtered = q.trim()
      ? results.filter((b) =>
          `${b.group_nama ?? ''} ${b.label} ${b.account_kode ?? ''} ${b.account_no_rek ?? ''}`
            .toLowerCase().includes(q.toLowerCase()))
      : results
    return filtered.map((b) => ({
      value: b.value, label: accountLabel(b), code: b.account_kode ?? undefined,
      sublabel: b.account_no_rek ?? undefined, data: b,
    }))
  }, [formCabang])

  const searchAkun = useCallback(async (q: string): Promise<GridSearchOption[]> => {
    const r = await apiFetch<{ success: boolean; results: AkunOption[] }>(
      `${API.generalJournalAkunSearch}?query=${encodeURIComponent(q)}`)
    const results = r.success ? (r.results ?? []) : []
    return results.map((a) => ({ value: a.value, label: a.akun_nama, code: a.akun_kode, data: a }))
  }, [])

  const fetchData = useCallback(async (srt: { field: string; dir: SortDir } | null = sort) => {
    if (!selectedCabang) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = { start: String((page - 1) * limit), limit: String(limit) }
      if (search) body.query = search
      if (filterStatus) body.status = filterStatus
      if (selectedCabang !== ALL_CABANG) body.cabang = selectedCabang
      if (dateFrom) body.date_from = dateFrom
      if (dateTo)   body.date_to   = dateTo
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<{ success: boolean; total: number; results: GeneralJournalRow[] }>(
        API.generalJournalList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [page, limit, search, filterStatus, selectedCabang, dateFrom, dateTo, sort])

  useEffect(() => { fetchData() }, [fetchData])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() {
    setSearchInput(''); setSearch(''); setFilterStatus('')
    setDateFrom(''); setDateTo(''); setPage(1)
  }

  // ── Buka form ──────────────────────────────────────────────────────────────

  function openAdd() {
    if (selectedCabang === ALL_CABANG) {
      toast.error('Pilih satu cabang dulu — jurnal selalu milik satu cabang.')
      return
    }
    setHeader({ ...EMPTY_HEADER, gj_tanggal: today() })
    if (journalNameOpts.length === 1) {
      setHeader((h) => ({ ...h, gj_journal_name_id: journalNameOpts[0].value }))
    }
    setLines([])
    setCheckedLines(new Set())
    setSelectedLineIdx(null)
    setFormCabang(selectedCabang)
    setFormReadOnly(false)
    setViewRow(null)
    setAuditRow(null)
    setFormExpectedUpdatedAt('')
    setFormOpen(true)
  }

  async function openRow(row: GeneralJournalRow) {
    setCtxMenu(null)
    setFormLoading(true)
    setFormOpen(true)
    setFormReadOnly(row.gj_status !== 'Draft')
    setViewRow(row)
    setAuditRow(row)
    setFormCabang(row.gj_cabang)
    setCheckedLines(new Set())
    setSelectedLineIdx(null)
    try {
      const r = await apiFetch<DetailResponse>(`${API.generalJournalDetail}?gj_id=${row.gj_id}`)
      if (!r.success) { toast.error(r.message || 'Gagal memuat dokumen.'); setFormOpen(false); return }
      setHeader({
        gj_id:              row.gj_id,
        gj_journal_name_id: String(r.header.gj_journal_name_id ?? ''),
        gj_tanggal:         String(r.header.gj_tanggal ?? '').slice(0, 10),
        gj_keterangan:      r.header.gj_keterangan ?? '',
      })
      setFormExpectedUpdatedAt(r.header.gj_updated_at ?? '')
      setLines((r.lines ?? []).map((l) => {
        lineSeq += 1
        return {
          key:               `L${lineSeq}`,
          gjl_id:            String(l.gjl_id),
          gjl_tanggal:       String(l.gjl_tanggal ?? '').slice(0, 10),
          gjl_account_type:  l.gjl_account_type,
          gjl_account_id:    String(l.gjl_account_id ?? ''),
          gjl_account_kode:  l.gjl_account_kode ?? '',
          gjl_account_label: l.gjl_account_nama ?? '',
          gjl_debit:         String(Number(l.gjl_debit) || 0),
          gjl_kredit:        String(Number(l.gjl_kredit) || 0),
          gjl_keterangan:    l.gjl_keterangan ?? '',
          gjl_offset_account_type:  l.gjl_offset_account_type ?? '',
          gjl_offset_account_id:    l.gjl_offset_account_id ?? '',
          gjl_offset_account_kode:  l.gjl_offset_account_kode ?? '',
          gjl_offset_account_label: l.gjl_offset_account_nama ?? '',
          gjl_departemen_id: l.gjl_departemen_id ? String(l.gjl_departemen_id) : '',
          gjl_reclassed:   Number(l.gjl_reclassed) || 0,
          reclass_history: l.reclass_history ?? [],
        }
      }))
    } catch {
      toast.error('Gagal memuat dokumen.')
      setFormOpen(false)
    } finally {
      setFormLoading(false)
    }
  }

  // ── Edit baris ─────────────────────────────────────────────────────────────

  function patchLine(idx: number, patch: Partial<JournalLine>) {
    setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, ...patch } : l)))
  }

  function changeAccountType(idx: number, type: AccountType) {
    patchLine(idx, {
      gjl_account_type: type, gjl_account_id: '', gjl_account_kode: '', gjl_account_label: '',
      gjl_debit: '', gjl_kredit: '',
    })
  }

  function pickAccount(idx: number, opt: GridSearchOption) {
    const line = lines[idx]
    if (line.gjl_account_id !== opt.value) {
      patchLine(idx, {
        gjl_account_id: opt.value, gjl_account_kode: opt.code ?? opt.value, gjl_account_label: opt.label,
      })
    }
  }

  function changeOffsetAccountType(idx: number, type: AccountType | '') {
    patchLine(idx, {
      gjl_offset_account_type: type, gjl_offset_account_id: '', gjl_offset_account_kode: '', gjl_offset_account_label: '',
    })
  }

  function pickOffsetAccount(idx: number, opt: GridSearchOption) {
    const line = lines[idx]
    if (line.gjl_offset_account_id !== opt.value) {
      patchLine(idx, {
        gjl_offset_account_id: opt.value, gjl_offset_account_kode: opt.code ?? opt.value, gjl_offset_account_label: opt.label,
      })
    }
  }

  function toggleCheckedLine(idx: number) {
    setCheckedLines((prev) => {
      const n = new Set(prev)
      if (n.has(idx)) n.delete(idx); else n.add(idx)
      return n
    })
  }

  function addLine() {
    const lastDesc = lines.length > 0 ? lines[lines.length - 1].gjl_keterangan : header.gj_keterangan
    setLines((ls) => [...ls, newLine(lastDesc || header.gj_keterangan)])
  }

  // ── Import Excel — file dikirim mentah ke server (FormData), parsing &
  // resolusi Account (termasuk Offset Account) sepenuhnya di server
  // (ZipArchive+XML, tanpa library). Baris valid LANGSUNG masuk grid
  // (append), baris gagal dilaporkan inline sbg row_errors — tidak ada
  // tahap preview terpisah. ──────────────────────────────────────────────

  async function handleImportFile(file: File) {
    if (!formCabang) { toast.error('Cabang belum diketahui.'); return }
    setImportingLines(true)
    setImportLinesResult(null)
    try {
      const fd = new FormData()
      fd.append('cabang', formCabang)
      fd.append('file', file)
      const r = await apiFetch<{
        success: boolean; message: string; lines?: ImportedLine[]
        imported?: number; row_errors?: string[]; skipped_empty?: number
      }>(API.generalJournalImportLines, { method: 'POST', body: fd })

      setImportLinesResult({ message: r.message, row_errors: r.row_errors, skipped_empty: r.skipped_empty })
      if (!r.success) { toast.error(r.message ?? 'Gagal import.'); return }

      const imported: JournalLine[] = (r.lines ?? []).map((l) => {
        lineSeq += 1
        return {
          key: `L${lineSeq}`, gjl_id: '',
          gjl_tanggal: l.gjl_tanggal, gjl_account_type: l.gjl_account_type,
          gjl_account_id: l.gjl_account_id, gjl_account_kode: l.gjl_account_kode, gjl_account_label: l.gjl_account_nama,
          gjl_debit: l.gjl_debit, gjl_kredit: l.gjl_kredit,
          gjl_keterangan: l.gjl_keterangan,
          gjl_offset_account_type:  l.gjl_offset_account_type ?? '',
          gjl_offset_account_id:    l.gjl_offset_account_id   ?? '',
          gjl_offset_account_kode:  l.gjl_offset_account_kode ?? '',
          gjl_offset_account_label: l.gjl_offset_account_nama ?? '',
          gjl_departemen_id: l.gjl_departemen_id ? String(l.gjl_departemen_id) : '',
          gjl_reclassed: 0, reclass_history: [],
        }
      })
      if (!imported.length) { toast.error('Tidak ada baris yang bisa dipakai.'); return }

      setLines((ls) => [...ls, ...imported])
      toast.success(r.message)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal import.')
    } finally {
      setImportingLines(false)
      if (importFileRef.current) importFileRef.current.value = ''
    }
  }

  function downloadImportTemplate() {
    window.location.href = API.generalJournalImportLinesSample
  }

  function removeCheckedLines() {
    if (checkedLines.size === 0) return
    setLines((ls) => ls.filter((_, i) => !checkedLines.has(i)))
    setCheckedLines(new Set())
    setSelectedLineIdx(null)
  }

  // ── Simpan / Post / Reverse ────────────────────────────────────────────────

  /**
   * Validasi ringan sebelum SIMPAN (Draft) — dokumen boleh belum lengkap:
   * baris boleh Debit & Kredit sama-sama 0 (belum diisi), dan total boleh
   * belum balance. Field administratif (tanggal/Description/Account) tetap
   * wajib supaya baris punya identitas jelas. Validasi penuh (wajib isi
   * salah satu Debit/Kredit, balance total) ada di validateBeforePost() —
   * dipakai Validate & Post, BUKAN di sini.
   */
  function validateBeforeSave(): string | null {
    if (!header.gj_journal_name_id) return 'Journal Name wajib dipilih.'
    if (!header.gj_keterangan.trim()) return 'Description header wajib diisi.'
    if (lines.length === 0) return 'Minimal 1 baris.'

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i], no = i + 1
      if (!l.gjl_tanggal) return `Baris ${no}: tanggal wajib diisi.`
      if (!l.gjl_keterangan.trim()) return `Baris ${no}: Description wajib diisi.`
      if (!l.gjl_account_id) return `Baris ${no}: Account wajib dipilih.`
      const debit = Number(l.gjl_debit) || 0
      const kredit = Number(l.gjl_kredit) || 0
      if (debit > 0 && kredit > 0) return `Baris ${no}: hanya boleh diisi salah satu, Debit atau Kredit.`
      if (l.gjl_offset_account_type && !l.gjl_offset_account_id) return `Baris ${no}: Offset Account wajib dipilih bila Offset Account Type diisi.`
      if (l.gjl_offset_account_id && l.gjl_offset_account_type === l.gjl_account_type && l.gjl_offset_account_id === l.gjl_account_id) {
        return `Baris ${no}: Offset Account tidak boleh sama dengan Account.`
      }
    }
    return null
  }

  /**
   * Validasi PENUH sebelum Validate/Post: wajib isi salah satu Debit/Kredit
   * tiap baris, dan total Debit harus balance Kredit. Dokumen yg lolos
   * Simpan (longgar) bisa saja gagal di sini — itu yang diharapkan, Post
   * tidak boleh menerima dokumen tidak lengkap/tidak balance.
   *
   * Baris ber-Offset Account SELF-BALANCING (sisi lawan otomatis diposting
   * ke Offset Account saat Post) — tidak ikut dihitung dalam total Dr/Cr
   * dokumen, mengikuti logika revalidateForPost() di backend.
   */
  function validateBeforePost(): string | null {
    if (!header.gj_journal_name_id) return 'Journal Name wajib dipilih.'
    if (!header.gj_keterangan.trim()) return 'Description header wajib diisi.'
    if (lines.length === 0) return 'Minimal 1 baris.'

    let totalDebit = 0, totalKredit = 0
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i], no = i + 1
      if (!l.gjl_tanggal) return `Baris ${no}: tanggal wajib diisi.`
      if (!l.gjl_keterangan.trim()) return `Baris ${no}: Description wajib diisi.`
      if (!l.gjl_account_id) return `Baris ${no}: Account wajib dipilih.`
      const debit = Number(l.gjl_debit) || 0
      const kredit = Number(l.gjl_kredit) || 0
      if (debit > 0 && kredit > 0) return `Baris ${no}: hanya boleh diisi salah satu, Debit atau Kredit.`
      if (debit <= 0 && kredit <= 0) return `Baris ${no}: Debit atau Kredit harus diisi.`
      if (l.gjl_offset_account_type && !l.gjl_offset_account_id) return `Baris ${no}: Offset Account wajib dipilih bila Offset Account Type diisi.`
      if (l.gjl_offset_account_id && l.gjl_offset_account_type === l.gjl_account_type && l.gjl_offset_account_id === l.gjl_account_id) {
        return `Baris ${no}: Offset Account tidak boleh sama dengan Account.`
      }
      if (l.gjl_offset_account_id) continue
      totalDebit += debit
      totalKredit += kredit
    }

    if (Math.abs(totalDebit - totalKredit) > EPS) {
      return `Jurnal tidak balance: total Debit ${fmtMoney(totalDebit)} tidak sama dengan total Kredit ${fmtMoney(totalKredit)}.`
    }
    return null
  }

  /**
   * Kirim dokumen ke server. Mengembalikan gj_id bila berhasil, atau null bila
   * gagal (pesan error sudah ditampilkan).
   */
  async function saveJournal(): Promise<string | null> {
    const payload = lines.map((l) => ({
      gjl_id:            l.gjl_id,
      gjl_tanggal:       l.gjl_tanggal,
      gjl_account_type:  l.gjl_account_type,
      gjl_account_id:    l.gjl_account_id,
      gjl_debit:         Number(l.gjl_debit) || 0,
      gjl_kredit:        Number(l.gjl_kredit) || 0,
      gjl_keterangan:    l.gjl_keterangan.trim(),
      gjl_offset_account_type: l.gjl_offset_account_type || '',
      gjl_offset_account_id:   l.gjl_offset_account_id   || '',
      gjl_departemen_id: l.gjl_departemen_id,
    }))

    const body: Record<string, string> = {
      gj_id:              header.gj_id,
      gj_journal_name_id: header.gj_journal_name_id,
      gj_tanggal:         header.gj_tanggal,
      gj_cabang:          formCabang,
      gj_keterangan:      header.gj_keterangan.trim(),
      lines:              JSON.stringify(payload),
    }
    // Optimistic-lock token — hanya relevan utk update() dokumen yang sudah ada.
    if (header.gj_id) body.expected_updated_at = formExpectedUpdatedAt

    const r = await apiFetch<{ success: boolean; message: string; gj_id?: number; gj_no?: string; warning?: string; conflict?: boolean }>(
      API.generalJournalSave, { method: 'POST', body: toFormBody(body) })

    if (!r.success) {
      toast.error(r.message, r.conflict ? { duration: 9000 } : undefined)
      if (r.conflict && viewRow) await openRow(viewRow)
      return null
    }
    if (r.warning) toast.warning(r.warning, { duration: 10000 })

    const savedId = String(r.gj_id ?? header.gj_id)
    setHeader((h) => ({ ...h, gj_id: savedId }))
    return savedId
  }

  async function handleSave() {
    const err = validateBeforeSave()
    if (err) { toast.error(err); return }

    setFormSaving(true)
    try {
      const savedId = await saveJournal()
      if (!savedId) return
      toast.success('General Journal berhasil disimpan.')
      setFormOpen(false)
      fetchData()
    } catch {
      toast.error('Gagal menyimpan data.')
    } finally {
      setFormSaving(false)
    }
  }

  /** Tombol Validate ala AX — simpan dulu, lalu periksa kesiapan post di server. */
  async function handleValidate() {
    const err = validateBeforePost()
    if (err) { toast.error(err); return }

    setFormValidating(true)
    try {
      const savedId = await saveJournal()
      if (!savedId) return

      const r = await apiFetch<{ success: boolean; message: string }>(API.generalJournalValidate, {
        method: 'POST', body: toFormBody({ gj_id: savedId }),
      })
      if (r.success) toast.success(r.message, { duration: 6000 })
      else toast.error(r.message, { duration: 9000 })

      fetchData()
    } catch {
      toast.error('Gagal memvalidasi jurnal.')
    } finally {
      setFormValidating(false)
    }
  }

  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.generalJournalDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) { toast.success(r.message); setSelectedIds(new Set()); fetchData() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal menghapus data.')
    } finally {
      setDeleting(false)
      setDeleteConfirm(false)
    }
  }

  /** Post dari daftar (klik kanan → Post) — dokumen sudah tersimpan. */
  async function handlePost() {
    if (!postRow) return
    setPosting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.generalJournalPost, {
        method: 'POST', body: toFormBody({ gj_id: postRow.gj_id }),
      })
      if (r.success) { toast.success(r.message); setPostRow(null); fetchData() }
      else toast.error(r.message, { duration: 8000 })
    } catch {
      toast.error('Gagal posting general journal.')
    } finally {
      setPosting(false)
    }
  }

  /**
   * Post dari DALAM modal jurnal: simpan dulu supaya perubahan yang belum
   * tersimpan ikut terposting, baru panggil endpoint post.
   */
  async function handlePostFromForm() {
    setPosting(true)
    try {
      const savedId = await saveJournal()
      if (!savedId) return

      const r = await apiFetch<{ success: boolean; message: string }>(API.generalJournalPost, {
        method: 'POST', body: toFormBody({ gj_id: savedId }),
      })
      if (r.success) {
        toast.success(r.message, { duration: 7000 })
        setPostConfirm(false)
        setFormOpen(false)
        fetchData()
      } else {
        toast.error(r.message, { duration: 9000 })
        setPostConfirm(false)
      }
    } catch {
      toast.error('Gagal posting general journal.')
      setPostConfirm(false)
    } finally {
      setPosting(false)
    }
  }

  const reclassLine = reclassIdx !== null ? lines[reclassIdx] : null
  const reclassAllowedTypes = reclassLine ? RECLASS_ALLOWED[reclassLine.gjl_account_type] : []
  const reclassAccountSearch = reclassNewType === 'Ledger' ? searchAkun : searchBank

  async function handleReclass() {
    if (reclassIdx === null || !reclassLine) return
    if (!reclassAccount) { toast.error('Account baru wajib dipilih.'); return }
    if (!reclassReason.trim()) { toast.error('Alasan reclass wajib diisi.'); return }

    setReclassing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.generalJournalReclassLine, {
        method: 'POST',
        body: toFormBody({
          gjl_id:            reclassLine.gjl_id,
          new_account_type:  reclassNewType,
          new_account_id:    reclassAccount.id,
          reason:            reclassReason.trim(),
        }),
      })
      if (r.success) {
        toast.success(r.message)
        setReclassIdx(null)
        if (viewRow) await openRow(viewRow)
        fetchData()
      } else {
        toast.error(r.message, { duration: 8000 })
      }
    } catch {
      toast.error('Gagal reclass baris.')
    } finally {
      setReclassing(false)
    }
  }

  async function handleReverse() {
    if (!reverseRow) return
    if (!reverseReason.trim()) { toast.error('Alasan reverse wajib diisi.'); return }
    setReversing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.generalJournalReverse, {
        method: 'POST', body: toFormBody({ gj_id: reverseRow.gj_id, reason: reverseReason.trim() }),
      })
      if (r.success) { toast.success(r.message); setReverseRow(null); setReverseReason(''); fetchData() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal reverse general journal.')
    } finally {
      setReversing(false)
    }
  }

  // ── Derived ────────────────────────────────────────────────────────────────

  const draftIds = data.filter((r) => r.gj_status === 'Draft').map((r) => r.gj_id)

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id); else n.add(id)
      return n
    })
  }
  function toggleSelectAll() {
    if (selectedIds.size === draftIds.length && draftIds.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(draftIds))
  }
  const allSelected  = draftIds.length > 0 && selectedIds.size === draftIds.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < draftIds.length

  const selectedCabangNama = selectedCabang === ALL_CABANG
    ? 'Semua Cabang'
    : (cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama || selectedCabang)

  const totalDebit  = lines.reduce((a, l) => a + (Number(l.gjl_debit) || 0), 0)
  const totalKredit = lines.reduce((a, l) => a + (Number(l.gjl_kredit) || 0), 0)
  const isBalanced  = Math.abs(totalDebit - totalKredit) <= EPS
  const activeJn    = journalNameOpts.find((j) => j.value === header.gj_journal_name_id)

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'General Journal' }]}
        title="General Journal"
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
                <button
                  type="button"
                  onClick={() => { setSelectedCabang(ALL_CABANG); setCabangOpen(false); setPage(1) }}
                  className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                    selectedCabang === ALL_CABANG ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}
                >
                  <span className="flex-1 truncate">Semua Cabang</span>
                  {selectedCabang === ALL_CABANG && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                </button>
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

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Pencil className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>
            Baru
          </Button>
        )}

        {canDelete && (
          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }}>
            Hapus{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
        )}

        <ToolbarDivider />

        <select
          value={filterStatus}
          onChange={(e) => { setFilterStatus(e.target.value); setPage(1) }}
          style={{ zoom: '90%' }}
          className="h-8 px-2 border border-gray-300 rounded text-[12px] bg-white text-gray-700 outline-none hover:border-brand-400 focus:border-brand-400"
        >
          {STATUS_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>

        <ToolbarDivider />

        <div className="flex items-center gap-1.5" style={{ zoom: '90%' }}>
          <span className="text-[12px] text-gray-500 hidden sm:inline">Tanggal</span>
          <DatePicker value={dateFrom} onChange={(v) => { setDateFrom(v); setPage(1) }} placeholder="Dari" className="w-[130px]" />
          <span className="text-[12px] text-gray-400">s/d</span>
          <DatePicker value={dateTo} onChange={(v) => { setDateTo(v); setPage(1) }} placeholder="Sampai" className="w-[130px]" />
        </div>

        <ToolbarDivider />

        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari no. jurnal / voucher / keterangan..." />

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
        <DataTable<GeneralJournalRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.gj_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 190, menuH = 150
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.gj_id === r.gj_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.gj_id) ? 'bg-blue-50' : undefined
          }
          columns={[
            {
              key: '_check',
              header: (
                <input type="checkbox" checked={allSelected}
                  ref={(el) => { if (el) el.indeterminate = someSelected }}
                  onChange={toggleSelectAll} className="cursor-pointer" />
              ),
              className: 'w-[36px]',
              align: 'center',
              cell: (r) => (
                <input type="checkbox" checked={selectedIds.has(r.gj_id)}
                  disabled={r.gj_status !== 'Draft'}
                  title={r.gj_status !== 'Draft' ? 'Hanya dokumen Draft yang bisa dihapus' : undefined}
                  onChange={() => toggleSelect(r.gj_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-30" />
              ),
            },
            {
              key: 'gj_no', header: 'Journal Batch', sortable: true, className: 'w-[140px]',
              cell: (r) => (
                <button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left" onClick={() => openRow(r)}>
                  {r.gj_no}
                </button>
              ),
            },
            {
              key: 'gj_journal_name', header: 'Name', sortable: true, className: 'w-[110px]',
              cell: (r) => (
                <span className="text-gray-700" title={r.journal_name_desc ?? undefined}>
                  <span className="font-mono">{r.gj_journal_name || '-'}</span>
                </span>
              ),
            },
            {
              key: 'journal_name_desc', header: 'Description', className: 'w-[190px]',
              cell: (r) => <span className="text-gray-600 truncate">{r.journal_name_desc || '-'}</span>,
            },
            {
              key: 'gj_voucher_no', header: 'Voucher', sortable: true, className: 'w-[140px]',
              cell: (r) => r.gj_voucher_no
                ? <span className="font-mono text-gray-700">{r.gj_voucher_no}</span>
                : <span className="text-gray-300 text-[11px] italic">belum di-post</span>,
            },
            {
              key: 'gj_tanggal', header: 'Tanggal', sortable: true, className: 'w-[95px]',
              cell: (r) => <span className="text-gray-700">{formatDate(r.gj_tanggal)}</span>,
            },
            {
              key: 'line_count', header: 'Baris', align: 'center', className: 'w-[60px]',
              cell: (r) => <span className="text-gray-500 tabular-nums">{Number(r.line_count) || 0}</span>,
            },
            {
              key: 'gj_total', header: 'Total', align: 'right', className: 'w-[140px]',
              cell: (r) => <span className="font-google-sans tabular-nums text-gray-800">{fmtMoney(r.gj_total)}</span>,
            },
            {
              key: 'gj_status', header: 'Status', align: 'center', className: 'w-[90px]',
              cell: (r) => (
                <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', STATUS_BADGE[r.gj_status] ?? 'bg-gray-100 text-gray-600')}>
                  {r.gj_status}
                </span>
              ),
            },
            {
              key: '_posted', header: 'Diproses Oleh', className: 'w-[180px]',
              cell: (r) => {
                if (r.gj_status === 'Reversed') {
                  return (
                    <span className="text-gray-500 truncate" title={r.gj_reverse_reason ?? undefined}>
                      {r.gj_reversed_by || '-'}
                      {r.gj_reversed_at && <span className="text-gray-400"> · {formatDateTime(r.gj_reversed_at)}</span>}
                    </span>
                  )
                }
                if (r.gj_status === 'Posted') {
                  return (
                    <span className="text-gray-500 truncate">
                      {r.gj_posted_by || '-'}
                      {r.gj_posted_at && <span className="text-gray-400"> · {formatDateTime(r.gj_posted_at)}</span>}
                    </span>
                  )
                }
                return <span className="text-gray-400 truncate">{r.gj_created_by || '-'}</span>
              },
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage} onRefresh={fetchData} />

      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[190px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openRow(ctxMenu.row)}>
              {ctxMenu.row.gj_status === 'Draft'
                ? <><Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit</>
                : <><Eye className="w-3.5 h-3.5 text-gray-500" /> Lihat Detail</>}
            </button>

            {ctxMenu.row.gj_status === 'Draft' && canShow && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-green-50 text-green-700 text-left"
                onClick={() => { setPostRow(ctxMenu.row); setCtxMenu(null) }}>
                <Send className="w-3.5 h-3.5" /> Post
              </button>
            )}

            {ctxMenu.row.gj_status === 'Posted' && canShow && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-amber-50 text-amber-700 text-left"
                onClick={() => { setReverseRow(ctxMenu.row); setReverseReason(''); setCtxMenu(null) }}>
                <Undo2 className="w-3.5 h-3.5" /> Reverse
              </button>
            )}

            {ctxMenu.row.gj_status === 'Draft' && canDelete && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
                onClick={() => promptDelete([ctxMenu.row.gj_id])}>
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            )}
          </div>
        </>
      )}

      {/* ── Journal form: header + lines (ItemGrid multi-line Dr/Cr) ─────────── */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formReadOnly
          ? `General Journal — ${viewRow?.gj_no ?? ''}`
          : header.gj_id ? `Edit General Journal — ${viewRow?.gj_no ?? ''}` : 'General Journal Baru'}
        width="96vw"
        centered
        zoom={0.9}
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex items-center justify-between gap-2 px-5 py-3">
            <div className="text-theme-sm text-gray-600 flex items-center gap-3">
              <span>Debit : <span className="font-google-sans font-semibold tabular-nums text-gray-800">{fmtMoney(totalDebit)}</span></span>
              <span>Kredit : <span className="font-google-sans font-semibold tabular-nums text-gray-800">{fmtMoney(totalKredit)}</span></span>
              {!isBalanced && lines.length > 0 && (
                <span className="text-red-500 font-medium">Tidak balance (selisih {fmtMoney(Math.abs(totalDebit - totalKredit))})</span>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving || formValidating || posting}>
                Tutup
              </Button>
              {!formReadOnly && (
                <Button variant="outline" size="sm" onClick={handleValidate}
                  icon={<CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
                  disabled={formSaving || formValidating || formLoading || !(header.gj_id ? canUpdate : canCreate)}
                  title="Simpan lalu periksa kesiapan jurnal untuk di-post (tanpa memposting)">
                  {formValidating ? 'Memvalidasi...' : 'Validate'}
                </Button>
              )}
              {!formReadOnly && (
                <Button variant="outline" size="sm" onClick={handleSave}
                  disabled={formSaving || formValidating || posting || formLoading || !(header.gj_id ? canUpdate : canCreate)}
                  title={(header.gj_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${header.gj_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
                  {formSaving ? 'Menyimpan...' : 'Simpan'}
                </Button>
              )}
              {!formReadOnly && (
                <Button variant="primary" size="sm"
                  icon={<Send className="w-3.5 h-3.5" strokeWidth={2.5} />}
                  onClick={() => {
                    const err = validateBeforePost()
                    if (err) { toast.error(err); return }
                    setPostConfirm(true)
                  }}
                  disabled={formSaving || formValidating || posting || formLoading || !canShow}
                  title={canShow ? 'Simpan lalu posting jurnal ke buku besar' : 'Butuh hak akses Post (S) pada menu ini.'}>
                  {posting ? 'Memposting...' : 'Post'}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          {formLoading && <div className="text-theme-sm text-gray-400 py-8 text-center">Memuat dokumen...</div>}

          {!formLoading && (
            <>
              {formReadOnly && (
                <div className="rounded-md bg-gray-50 border border-gray-200 px-3 py-2 text-[11px] text-gray-500">
                  Dokumen sudah di-{viewRow?.gj_status === 'Reversed' ? 'reverse' : 'post'} — hanya bisa dilihat.
                  {viewRow?.gj_voucher_no && (
                    <> Voucher GL: <span className="font-mono text-gray-700">{viewRow.gj_voucher_no}</span>.</>
                  )}
                  {viewRow?.gj_reverse_reason && <> Alasan reverse: {viewRow.gj_reverse_reason}.</>}
                </div>
              )}

              <fieldset className="border border-gray-200 rounded-md px-3 pt-2 pb-3" style={{ zoom: '90%' }}>
                <legend className="px-1 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Journal</legend>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      Name <span className="text-red-500">*</span>
                    </label>
                    <SelectSearch
                      value={header.gj_journal_name_id}
                      options={journalNameOpts.map((j) => ({ value: j.value, label: j.jn_name, sublabel: j.jn_description }))}
                      onChange={(v) => setHeader((h) => ({ ...h, gj_journal_name_id: v }))}
                      disabled={formReadOnly}
                      placeholder="— Pilih Name —"
                      searchPlaceholder="Cari journal name..."
                      clearable={false}
                    />
                    {activeJn && (
                      <p className="mt-1 text-[11px] text-gray-400">
                        Voucher series: <span className="font-mono">{activeJn.jn_voucher_series || '—'}</span>
                      </p>
                    )}
                    {!formReadOnly && journalNameOpts.length === 0 && (
                      <p className="mt-1 text-[11px] text-red-500">
                        Belum ada Journal Name bermodul "General Journal" yang lengkap (Voucher Series & Prefix wajib diisi
                        dulu di Accounting → Journal Names).
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      Tanggal <span className="text-red-500">*</span>
                    </label>
                    <DatePicker value={header.gj_tanggal}
                      onChange={(v) => setHeader((h) => ({ ...h, gj_tanggal: v }))} disabled={formReadOnly} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Cabang</label>
                    <Input value={formCabang} disabled className="bg-gray-100 text-gray-500 font-mono" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      Description <span className="text-red-500">*</span>
                    </label>
                    <Input value={header.gj_keterangan} disabled={formReadOnly}
                      onChange={(e) => setHeader((h) => ({ ...h, gj_keterangan: e.target.value }))}
                      placeholder="Wajib — jadi default description tiap baris baru" />
                  </div>
                </div>
              </fieldset>

              <div>
                <ItemGrid.Toolbar
                  title="Lines"
                  editable={!formReadOnly}
                  onAddLine={addLine}
                  onRemove={removeCheckedLines}
                  removeDisabled={checkedLines.size === 0}
                  extraActions={
                    <>
                      <button
                        type="button"
                        onClick={() => importFileRef.current?.click()}
                        disabled={formReadOnly || importingLines}
                        title="Import baris dari Excel (.xlsx)"
                        className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-[12.5px] font-medium text-gray-900 hover:bg-gray-100 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                      >
                        <Upload className="w-3.5 h-3.5" strokeWidth={2.5} /> {importingLines ? 'Membaca...' : 'Import'}
                      </button>
                      <button
                        type="button"
                        onClick={downloadImportTemplate}
                        title="Download template Excel"
                        className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-[12.5px] font-medium text-gray-900 hover:bg-gray-100 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" strokeWidth={2.5} /> Template
                      </button>
                      <input
                        ref={importFileRef} type="file" accept=".xlsx,.xlsm" className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportFile(f) }}
                      />
                    </>
                  }
                />

                {importLinesResult && (
                  <div className="text-[12px] border border-gray-200 rounded px-3 py-2 bg-gray-50 mb-2">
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

                <ItemGrid.Root>
                  <ItemGrid.Table
                    gridCols={LINE_GRID_COLS}
                    allChecked={lines.length > 0 && checkedLines.size === lines.length}
                    onToggleAll={formReadOnly ? undefined : () => setCheckedLines((prev) =>
                      prev.size === lines.length ? new Set() : new Set(lines.map((_, i) => i)))}
                    emptyMessage={<>Belum ada baris. Klik <span className="font-medium text-brand-600">Add line</span> untuk menambahkan.</>}
                    header={
                      <>
                        <ItemGrid.Th>Date</ItemGrid.Th>
                        <ItemGrid.Th>Company</ItemGrid.Th>
                        <ItemGrid.Th>Account type</ItemGrid.Th>
                        <ItemGrid.Th>Account</ItemGrid.Th>
                        <ItemGrid.Th>Account name</ItemGrid.Th>
                        <ItemGrid.Th>Description <span className="text-red-500">*</span></ItemGrid.Th>
                        <ItemGrid.Th align="right">Debit</ItemGrid.Th>
                        <ItemGrid.Th align="right">Credit</ItemGrid.Th>
                        <ItemGrid.Th>Offset account type</ItemGrid.Th>
                        <ItemGrid.Th>Offset account</ItemGrid.Th>
                        <ItemGrid.Th>Departemen</ItemGrid.Th>
                      </>
                    }
                  >
                    {lines.map((l, idx) => {
                      const isSelected = selectedLineIdx === idx
                      const accountSearch = l.gjl_account_type === 'Ledger' ? searchAkun : searchBank
                      const accountPlaceholder = l.gjl_account_type === 'Ledger' ? 'Cari akun COA...' : 'Pilih rekening...'
                      const accountSearchPlaceholder = l.gjl_account_type === 'Ledger' ? 'Ketik kode / nama akun...' : 'Ketik nama / kode rekening...'
                      const offsetSearch = l.gjl_offset_account_type === 'Ledger' ? searchAkun : searchBank
                      const offsetPlaceholder = l.gjl_offset_account_type === 'Ledger' ? 'Cari akun COA...'
                        : l.gjl_offset_account_type === 'Bank' ? 'Pilih rekening...' : '—'
                      const offsetSearchPlaceholder = l.gjl_offset_account_type === 'Ledger' ? 'Ketik kode / nama akun...' : 'Ketik nama / kode rekening...'

                      return (
                        <ItemGrid.Row key={l.key} gridCols={LINE_GRID_COLS}
                          selected={isSelected} onSelect={() => setSelectedLineIdx(idx)}
                          checked={checkedLines.has(idx)}
                          onToggleCheck={formReadOnly ? undefined : () => toggleCheckedLine(idx)}
                        >
                          <ItemGrid.Cell className="!px-0">
                            <input
                              type="date" value={l.gjl_tanggal} disabled={formReadOnly}
                              onChange={(e) => patchLine(idx, { gjl_tanggal: e.target.value })}
                              className={cn(cellInputCls, 'px-2')}
                            />
                          </ItemGrid.Cell>

                          {/* Company berlaku utk SELURUH dokumen (bukan per baris) — read-only. */}
                          <ItemGrid.Cell>
                            <span className="text-gray-600 lowercase">{formCabang}</span>
                          </ItemGrid.Cell>

                          <ItemGrid.Cell className="!px-0">
                            <select
                              value={l.gjl_account_type}
                              disabled={formReadOnly}
                              onChange={(e) => changeAccountType(idx, e.target.value as AccountType)}
                              className={cn(cellInputCls, 'px-2 cursor-pointer')}
                            >
                              {ACCOUNT_TYPE_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </ItemGrid.Cell>

                          {/* Account — picker: cari & pilih akun/rekening. */}
                          <ItemGrid.Cell className="!px-1.5 !py-1">
                            <ItemGrid.GridSearchTrigger
                              displayValue={l.gjl_account_kode}
                              placeholder={accountPlaceholder}
                              disabled={formReadOnly}
                              onSearch={accountSearch}
                              onSelect={(opt) => pickAccount(idx, opt)}
                              searchPlaceholder={accountSearchPlaceholder}
                              browsable
                              className="rounded border border-gray-200 bg-white hover:border-brand-400"
                            />
                          </ItemGrid.Cell>

                          {/* Account name — read-only, otomatis terisi dari Account yang dipilih.
                              Utk dokumen Posted: badge "Reclassed" (riwayat) + tombol Reclass. */}
                          <ItemGrid.Cell>
                            <span className="truncate text-gray-700 flex items-center gap-1.5" title={l.gjl_account_label}>
                              {l.gjl_account_label || <span className="text-gray-300">—</span>}
                              {l.gjl_reclassed > 0 && (
                                <span
                                  className="shrink-0 px-1 py-0.5 rounded bg-purple-100 text-purple-700 text-[9px] font-medium cursor-help"
                                  title={l.reclass_history.map((h) =>
                                    `${h.gjlr_old_account_nama} → ${h.gjlr_new_account_nama} (${h.gjlr_reason})`).join('\n')}
                                >
                                  Reclassed
                                </span>
                              )}
                              {formReadOnly && viewRow?.gj_status === 'Posted' && canShow && (
                                <button
                                  type="button"
                                  title="Reclass — koreksi akun baris ini"
                                  onClick={() => {
                                    setReclassIdx(idx)
                                    setReclassNewType(l.gjl_account_type)
                                    setReclassAccount(null)
                                    setReclassReason('')
                                  }}
                                  className="shrink-0 p-0.5 rounded text-gray-400 hover:text-brand-600 hover:bg-brand-50"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              )}
                            </span>
                          </ItemGrid.Cell>

                          <ItemGrid.Cell className="!px-1.5 !py-1">
                            <input
                              value={l.gjl_keterangan} disabled={formReadOnly}
                              onChange={(e) => patchLine(idx, { gjl_keterangan: e.target.value })}
                              placeholder="Wajib diisi"
                              className={cn(cellInputCls, 'rounded border bg-white px-2',
                                !formReadOnly && !l.gjl_keterangan.trim()
                                  ? 'border-red-300 hover:border-red-400'
                                  : 'border-gray-200 hover:border-brand-400')}
                            />
                          </ItemGrid.Cell>

                          <ItemGrid.Cell align="right" className="!px-0">
                            <CurrencyInput
                              value={Number(l.gjl_debit) || 0}
                              disabled={formReadOnly}
                              onCommit={(n) => patchLine(idx, { gjl_debit: String(n) })}
                              className={cn(cellInputCls, 'text-right px-2')}
                              style={{ fontSize: 13 }}
                              placeholder="0,00"
                            />
                          </ItemGrid.Cell>

                          <ItemGrid.Cell align="right" className="!px-0">
                            <CurrencyInput
                              value={Number(l.gjl_kredit) || 0}
                              disabled={formReadOnly}
                              onCommit={(n) => patchLine(idx, { gjl_kredit: String(n) })}
                              className={cn(cellInputCls, 'text-right px-2')}
                              style={{ fontSize: 13 }}
                              placeholder="0,00"
                            />
                          </ItemGrid.Cell>

                          {/* Offset account (OPSIONAL) — ala AX "Offset account". Bila
                              diisi, sisi lawan Debit/Kredit baris ini otomatis diposting
                              ke akun ini saat Post, baris jadi self-balancing dan tidak
                              ikut dihitung dalam total Dr/Cr dokumen. */}
                          <ItemGrid.Cell className="!px-0">
                            <select
                              value={l.gjl_offset_account_type}
                              disabled={formReadOnly}
                              onChange={(e) => changeOffsetAccountType(idx, e.target.value as AccountType | '')}
                              className={cn(cellInputCls, 'px-2 cursor-pointer')}
                            >
                              <option value="">—</option>
                              {ACCOUNT_TYPE_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </ItemGrid.Cell>

                          <ItemGrid.Cell className="!px-1.5 !py-1">
                            {l.gjl_offset_account_type ? (
                              <ItemGrid.GridSearchTrigger
                                displayValue={l.gjl_offset_account_kode}
                                placeholder={offsetPlaceholder}
                                disabled={formReadOnly}
                                onSearch={offsetSearch}
                                onSelect={(opt) => pickOffsetAccount(idx, opt)}
                                searchPlaceholder={offsetSearchPlaceholder}
                                browsable
                                className="rounded border border-gray-200 bg-white hover:border-brand-400"
                              />
                            ) : (
                              <span className="w-full px-2 text-gray-300 select-none">–</span>
                            )}
                          </ItemGrid.Cell>

                          {/* Departemen (financial dimension, OPSIONAL) — gap #4. */}
                          <ItemGrid.Cell className="!px-0">
                            <select
                              value={l.gjl_departemen_id}
                              disabled={formReadOnly}
                              onChange={(e) => patchLine(idx, { gjl_departemen_id: e.target.value })}
                              className={cn(cellInputCls, 'px-2 cursor-pointer')}
                            >
                              <option value="">—</option>
                              {departemenOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </ItemGrid.Cell>
                        </ItemGrid.Row>
                      )
                    })}
                  </ItemGrid.Table>
                </ItemGrid.Root>

                {lines.length > 0 && (
                  <div className="flex justify-end gap-6 mt-2 pt-2 border-t border-gray-200">
                    <span className="text-theme-sm text-gray-500">Total Debit</span>
                    <span className="font-google-sans font-semibold tabular-nums text-gray-800">{fmtMoney(totalDebit)}</span>
                    <span className="text-theme-sm text-gray-500">Total Kredit</span>
                    <span className="font-google-sans font-semibold tabular-nums text-gray-800">{fmtMoney(totalKredit)}</span>
                  </div>
                )}

                <p className="mt-2 text-[11px] text-gray-400">
                  Total Debit harus sama dengan total Kredit sebelum jurnal bisa di-Post. Nomor voucher diambil dari Journal Name.
                  Isi <span className="font-medium text-gray-500">Offset account</span> pada baris untuk otomatis memposting sisi lawan
                  Debit/Kredit ke akun tsb saat Post — baris itu jadi tidak perlu dibalance manual oleh baris lain.
                </p>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* Konfirmasi Post dari dalam modal jurnal. */}
      <ConfirmDialog
        open={postConfirm}
        onClose={() => setPostConfirm(false)}
        onConfirm={handlePostFromForm}
        title="Post General Journal"
        confirmText="Ya, Post Sekarang"
        loading={posting}
        overlayClassName="z-[100010]"
        message={
          <div className="flex flex-col gap-2">
            <p>Jurnal akan dibukukan ke buku besar dan dokumen tidak bisa diubah lagi. Periksa kembali:</p>
            <div className="rounded border border-gray-200 bg-gray-50 px-3 py-2 text-[12px]">
              <div className="flex justify-between"><span className="text-gray-500">Total Debit</span>
                <span className="font-google-sans tabular-nums font-medium">{fmtMoney(totalDebit)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Total Kredit</span>
                <span className="font-google-sans tabular-nums font-medium">{fmtMoney(totalKredit)}</span></div>
              <div className="flex justify-between mt-1 pt-1 border-t border-gray-200">
                <span className="text-gray-500">Jumlah baris</span>
                <span className="tabular-nums">{lines.length}</span></div>
            </div>
          </div>
        }
      />

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus General Journal"
        message={`Yakin ingin menghapus ${deleteIds.length} general journal? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      <ConfirmDialog
        open={!!postRow}
        onClose={() => setPostRow(null)}
        onConfirm={handlePost}
        title="Post General Journal"
        message={postRow
          ? `Post ${postRow.gj_no} sebesar ${fmtMoney(postRow.gj_total)}? Jurnal akan dibukukan dan dokumen tidak bisa diubah lagi.`
          : ''}
        confirmText="Post"
        loading={posting}
      />

      <Modal
        open={!!reverseRow}
        onClose={() => { setReverseRow(null); setReverseReason('') }}
        title="Reverse General Journal"
        width={440}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => { setReverseRow(null); setReverseReason('') }} disabled={reversing}>Batal</Button>
            <Button variant="danger" size="sm" onClick={handleReverse} disabled={reversing || !reverseReason.trim()}>
              {reversing ? 'Memproses...' : 'Reverse'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <p className="text-theme-sm text-gray-600">
            Jurnal <span className="font-mono font-medium text-gray-800">{reverseRow?.gj_no}</span> sebesar{' '}
            <span className="font-medium text-gray-800">{fmtMoney(reverseRow?.gj_total)}</span> akan dibalik.
          </p>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Alasan Reverse <span className="text-red-500">*</span></label>
            <textarea
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              rows={3}
              placeholder="Jelaskan alasan pembatalan jurnal ini..."
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-theme-sm text-gray-700 outline-none resize-none hover:border-brand-400 focus:border-brand-400"
            />
          </div>
        </div>
      </Modal>

      {/* ── Reclass modal — koreksi akun 1 baris posted tanpa reverse total. ─── */}
      <Modal
        open={reclassIdx !== null}
        onClose={() => setReclassIdx(null)}
        title="Reclass Baris — Koreksi Akun"
        width={480}
        centered
        bodyPadding
        overlayClassName="z-[100010]"
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setReclassIdx(null)} disabled={reclassing}>Batal</Button>
            <Button variant="primary" size="sm" onClick={handleReclass}
              disabled={reclassing || !reclassAccount || !reclassReason.trim()}>
              {reclassing ? 'Memproses...' : 'Reclass'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <p className="text-theme-sm text-gray-600">
            Baris <span className="font-medium text-gray-800">{reclassLine?.gjl_account_label}</span> ({reclassLine?.gjl_account_type})
            sebesar <span className="font-medium text-gray-800">{fmtMoney(Number(reclassLine?.gjl_debit) || Number(reclassLine?.gjl_kredit) || 0)}</span> akan
            dikoreksi. Jumlah TIDAK berubah — hanya akun pencatatannya.
          </p>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Account Type Baru</label>
            <select
              value={reclassNewType}
              onChange={(e) => { setReclassNewType(e.target.value as AccountType); setReclassAccount(null) }}
              className="w-full h-9 px-2.5 border border-gray-300 rounded-md text-theme-sm text-gray-700 outline-none hover:border-brand-400 focus:border-brand-400"
            >
              {reclassAllowedTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <p className="mt-1 text-[11px] text-gray-400">
              Hanya koreksi pada Account Type yang sama diizinkan — perpindahan antar Account Type memakai Reverse.
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Account Baru <span className="text-red-500">*</span></label>
            <ItemGrid.GridSearchTrigger
              displayValue={reclassAccount?.kode ?? ''}
              placeholder="Pilih account baru..."
              onSearch={reclassAccountSearch}
              onSelect={(opt) => setReclassAccount({ id: opt.value, kode: opt.code ?? opt.value, label: opt.label })}
              searchPlaceholder="Ketik nama / kode..."
              browsable
              className="rounded border border-gray-300 bg-white hover:border-brand-400"
            />
            {reclassAccount && <p className="mt-1 text-[11px] text-gray-500">{reclassAccount.label}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Alasan Reclass <span className="text-red-500">*</span></label>
            <textarea
              value={reclassReason}
              onChange={(e) => setReclassReason(e.target.value)}
              rows={3}
              placeholder="Jelaskan alasan koreksi (mis. salah pilih akun saat input)..."
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-theme-sm text-gray-700 outline-none resize-none hover:border-brand-400 focus:border-brand-400"
            />
          </div>
        </div>
      </Modal>

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat General Journal"
          refLabel={auditRow.gj_no}
          endpoint={`${API.generalJournalAuditTrail}?no=${encodeURIComponent(auditRow.gj_no)}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="GeneralJournal" />
    </div>
  )
}
