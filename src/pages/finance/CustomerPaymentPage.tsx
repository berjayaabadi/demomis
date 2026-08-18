import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { toast } from 'sonner'
import {
  RefreshCw, Search, Trash2, History, ChevronDown, Check, CheckCircle2,
  Send, Undo2, Eye, ListChecks, Pencil, Upload, Download,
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
// Mirror AR dari VendorPaymentPage.tsx — lihat file itu utk struktur asli.
// Prefix field: cp_ (header), cpl_ (line), cps_ (settle), cplr_ (reclass).

interface CustomerPaymentRow {
  cp_id:             string
  cp_no:             string
  cp_journal_name_id: string
  cp_journal_name:   string | null
  cp_voucher_no:     string | null
  cp_tanggal:        string
  cp_cabang:         string
  cp_keterangan:     string | null
  cp_total:          string | number
  cp_status:         string
  cp_created_by:     string | null
  cp_created_at:     string | null
  cp_updated_by:     string | null
  cp_updated_at:     string | null
  cp_posted_by:      string | null
  cp_posted_at:      string | null
  cp_reversed_by:    string | null
  cp_reversed_at:    string | null
  cp_reverse_reason: string | null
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

interface PaymethodOption { value: string; paymethod_kode: string; paymethod_nama: string; paymethod_type: string; label: string }

interface BankAccountOption {
  value:             string
  label:             string
  group_nama:        string | null
  account_kode:      string | null
  account_no_rek:    string | null
  account_akun_kode: string | null
}

interface AkunOption { value: string; akun_kode: string; label: string; akun_nama: string }
interface CustomerOption { party_id: string; cust_nama: string; cust_hp: string | null; cust_acc: string }
interface DepartemenOption { value: string; label: string; departemen_tipe?: string }

type AccountType = 'Customer' | 'Ledger' | 'Bank'

const ACCOUNT_TYPE_OPTS: { value: AccountType; label: string }[] = [
  { value: 'Customer', label: 'Customer' },
  { value: 'Ledger',   label: 'Ledger' },
  { value: 'Bank',     label: 'Bank' },
]

/** Sisi wajib untuk Account Type yang wajib Settle Transaction. Harus sinkron dgn CustomerPayment::SETTLE_SIDE. */
const SETTLE_SIDE: Partial<Record<AccountType, 'debit' | 'kredit'>> = { Customer: 'kredit' }

/** Transisi Account Type yang diizinkan saat Reclass baris Posted (harus sinkron dgn CustomerPayment::RECLASS_SAME_GROUP). */
const RECLASS_ALLOWED: Record<AccountType, AccountType[]> = {
  Customer: ['Customer'], Ledger: ['Ledger'], Bank: ['Bank'],
}

/** SI terbuka hasil Settle Transaction. */
interface OpenBill {
  ref_id:       number
  invoice_no:   string
  tanggal:      string
  due_date:     string | null
  ref_label:    string | null
  order_no:     string | null
  description:  string
  total:        number
  settled:      number
  reserved:     number
  outstanding:  number
  days_overdue: number
}

/** SI yang di-mark pada satu baris jurnal. */
interface SettleMark {
  ref_id:      number
  invoice_no:  string
  amount:      number
  outstanding?: number
  due_date?:   string | null
}

/** Riwayat Reclass 1 baris — dari customer_payment_line_reclass. */
interface ReclassEntry {
  cplr_id: string
  cplr_old_account_type: AccountType
  cplr_old_account_nama: string | null
  cplr_new_account_type: AccountType
  cplr_new_account_nama: string | null
  cplr_reason: string
  cplr_reclass_voucher_no: string | null
  cplr_created_by: string | null
  cplr_created_at: string | null
}

interface PaymentLine {
  /** Kunci lokal React saja. */
  key:                string
  /** cpl_id asli (dokumen sudah tersimpan). */
  cpl_id:             string
  cpl_tanggal:        string
  cpl_account_type:   AccountType
  cpl_account_id:     string
  /** Kode akun/customer/rekening — kolom "Account" ala AX. */
  cpl_account_kode:   string
  /** Nama resolusi akun/customer/rekening — kolom "Customer name" ala AX (read-only, terisi otomatis). */
  cpl_account_label:  string
  /** Method of Payment — opsional, hanya relevan utk Account Type Bank/Ledger. */
  cpl_paymethod_id:    string
  cpl_paymethod_label: string
  cpl_debit:          string
  cpl_kredit:         string
  cpl_keterangan:     string
  /** Financial dimension opsional per baris — dibawa ke buku_besar.buku_departemen saat Post. */
  cpl_departemen_id:  string
  settles:            SettleMark[]
  /** Jumlah kali baris ini sudah di-reclass + riwayatnya (dari detail()). */
  cpl_reclassed:      number
  reclass_history:    ReclassEntry[]
}

interface DetailResponse {
  success: boolean
  message?: string
  header: CustomerPaymentRow & { jn_name: string | null; jn_voucher_series: string | null }
  lines: Array<{
    cpl_id:               string
    cpl_tanggal:          string
    cpl_account_type:     AccountType
    cpl_account_id:       string
    cpl_account_kode:     string | null
    cpl_account_nama:     string | null
    cpl_paymethod_id:     string | null
    paymethod_nama:       string | null
    paymethod_type:       string | null
    cpl_debit:            string | number
    cpl_kredit:           string | number
    cpl_keterangan:       string | null
    cpl_departemen_id:    string | number | null
    cpl_reclassed:        string | number | null
    settles: Array<{
      cps_ledger:     'AR'
      cps_ref_id:     string
      cps_invoice_no: string
      cps_amount:     string | number
    }>
    reclass_history: ReclassEntry[]
  }>
}

/** Baris hasil parse Excel Import (server-side) — siap dipakai langsung jadi PaymentLine. */
interface ImportedLine {
  cpl_tanggal:       string
  cpl_account_type:  AccountType
  cpl_account_id:    string
  cpl_account_kode:  string
  cpl_account_nama:  string
  cpl_debit:         string
  cpl_kredit:        string
  cpl_keterangan:    string
  cpl_departemen_id: number | null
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

/** Toleransi pembulatan rupiah — harus sama dgn CustomerPayment::EPS di backend. */
const EPS = 0.004

/**
 * Kolom grid Lines — mengikuti urutan AX "Payment journal" lines:
 * Date | Company | Account type | Account | Customer name | Description |
 * Debit | Credit | Method (of payment) | Departemen.
 *
 * "Method" OPSIONAL — hanya aktif utk Account Type Bank/Ledger, sengaja
 * diletakkan PALING KANAN (setelah Credit) karena jarang diisi. Departemen
 * (financial dimension, gap #4) opsional juga, diletakkan paling ujung.
 */
const LINE_GRID_COLS = '32px 124px 74px 118px minmax(150px,0.9fr) 130px minmax(180px,1.1fr) 140px 140px 140px 130px'

function today() { return new Date().toISOString().slice(0, 10) }

function fmtMoney(v: string | number | null | undefined): string {
  return (Number(v) || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function sumSettles(s: SettleMark[]): number {
  return s.reduce((a, b) => a + (Number(b.amount) || 0), 0)
}

let lineSeq = 0
function newLine(description: string): PaymentLine {
  lineSeq += 1
  return {
    key: `L${lineSeq}`, cpl_id: '',
    cpl_tanggal: today(),
    cpl_account_type: 'Customer', cpl_account_id: '', cpl_account_kode: '', cpl_account_label: '',
    cpl_paymethod_id: '', cpl_paymethod_label: '',
    cpl_debit: '', cpl_kredit: '', cpl_keterangan: description,
    cpl_departemen_id: '',
    settles: [],
    cpl_reclassed: 0, reclass_history: [],
  }
}

const EMPTY_HEADER = {
  cp_id:              '',
  cp_journal_name_id: '',
  cp_tanggal:         today(),
  cp_keterangan:      '',
}

export default function CustomerPaymentPage() {
  const { canCreate, canUpdate, canDelete, canShow } = usePagePerm()
  const { user } = useAuth()

  const [data, setData]   = useState<CustomerPaymentRow[]>([])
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
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: CustomerPaymentRow } | null>(null)

  // ── Journal form ───────────────────────────────────────────────────────────
  const [formOpen, setFormOpen]         = useState(false)
  const [header, setHeader]             = useState(EMPTY_HEADER)
  const [lines, setLines]               = useState<PaymentLine[]>([])
  const [formSaving, setFormSaving]     = useState(false)
  const [formValidating, setFormValidating] = useState(false)
  const [formLoading, setFormLoading]   = useState(false)
  const [formReadOnly, setFormReadOnly] = useState(false)
  const [formCabang, setFormCabang]     = useState('')
  const [viewRow, setViewRow]           = useState<CustomerPaymentRow | null>(null)
  const [checkedLines, setCheckedLines] = useState<Set<number>>(new Set())
  const [selectedLineIdx, setSelectedLineIdx] = useState<number | null>(null)

  const [journalNameOpts, setJournalNameOpts] = useState<JournalNameOption[]>([])
  const [paymethodOpts, setPaymethodOpts]     = useState<PaymethodOption[]>([])
  const [departemenOpts, setDepartemenOpts]   = useState<DepartemenOption[]>([])
  // Token optimistic-lock: cp_updated_at yang dilihat client saat form dibuka
  // ('' bila draft belum pernah diedit / mode Create). Dikirim balik saat
  // save() supaya server bisa deteksi kalau user/tab lain sudah menyimpan
  // duluan sejak form ini dibuka.
  const [formExpectedUpdatedAt, setFormExpectedUpdatedAt] = useState('')

  // ── Reclass modal ────────────────────────────────────────────────────────
  const [reclassIdx, setReclassIdx]           = useState<number | null>(null)
  const [reclassNewType, setReclassNewType]   = useState<AccountType>('Customer')
  const [reclassAccount, setReclassAccount]   = useState<{ id: string; kode: string; label: string } | null>(null)
  const [reclassReason, setReclassReason]     = useState('')
  const [reclassing, setReclassing]           = useState(false)

  // ── Import Excel ─────────────────────────────────────────────────────────
  const [importingLines, setImportingLines]     = useState(false)
  const [importLinesResult, setImportLinesResult] = useState<{ message: string; row_errors?: string[]; skipped_empty?: number } | null>(null)
  const importFileRef = useRef<HTMLInputElement>(null)

  // ── Settle transactions modal (toolbar-triggered, bukan per-cell) ──────────
  const [settleIdx, setSettleIdx]           = useState<number | null>(null)
  const [openBills, setOpenBills]           = useState<OpenBill[]>([])
  const [billsLoading, setBillsLoading]     = useState(false)
  const [draftMarks, setDraftMarks]         = useState<Record<string, string>>({})

  // ── Konfirmasi pembayaran sebagian (nominal baris diubah manual) ───────────
  const [partialConfirm, setPartialConfirm] = useState<{ idx: number; field: 'cpl_debit' | 'cpl_kredit'; value: string } | null>(null)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [postRow, setPostRow] = useState<CustomerPaymentRow | null>(null)
  /** Konfirmasi Post yang dipicu dari tombol di dalam modal jurnal. */
  const [postConfirm, setPostConfirm] = useState(false)
  const [posting, setPosting] = useState(false)

  const [reverseRow, setReverseRow]       = useState<CustomerPaymentRow | null>(null)
  const [reverseReason, setReverseReason] = useState('')
  const [reversing, setReversing]         = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<CustomerPaymentRow | null>(null)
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
    apiFetch<{ success: boolean; results: JournalNameOption[] }>(API.customerPaymentJournalNames)
      .then((r) => { if (r.success) setJournalNameOpts(r.results ?? []) })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!formCabang) return
    apiFetch<{ success: boolean; results: PaymethodOption[] }>(`${API.customerPaymentPaymentMethods}?cabang=${encodeURIComponent(formCabang)}`)
      .then((r) => { if (r.success) setPaymethodOpts(r.results ?? []) })
      .catch(() => {})
  }, [formCabang])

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

  const searchCustomer = useCallback(async (q: string): Promise<GridSearchOption[]> => {
    if (!formCabang) return []
    const r = await apiFetch<{ success: boolean; results: CustomerOption[] }>(
      `${API.posCustomerSearch}?cabang=${encodeURIComponent(formCabang)}&query=${encodeURIComponent(q)}`)
    const results = r.success ? (r.results ?? []) : []
    return results.map((c) => ({
      value: c.party_id, label: c.cust_nama, code: c.cust_acc,
      sublabel: c.cust_hp ?? undefined, data: c,
    }))
  }, [formCabang])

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
      `${API.customerPaymentAkunSearch}?query=${encodeURIComponent(q)}`)
    const results = r.success ? (r.results ?? []) : []
    return results.map((a) => ({ value: a.value, label: a.akun_nama, code: a.akun_kode, data: a }))
  }, [])

  const fetchData = useCallback(async (sort: { field: string; dir: SortDir } | null) => {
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
      if (sort) { body.sort_field = sort.field; body.sort_dir = sort.dir }
      const r = await apiFetch<{ success: boolean; total: number; results: CustomerPaymentRow[] }>(
        API.customerPaymentList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [page, limit, search, filterStatus, selectedCabang, dateFrom, dateTo])

  useEffect(() => { fetchData(sort) }, [fetchData, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() {
    setSearchInput(''); setSearch(''); setFilterStatus('')
    setDateFrom(''); setDateTo(''); setPage(1)
  }

  // ── Buka form ──────────────────────────────────────────────────────────────

  function openAdd() {
    if (selectedCabang === ALL_CABANG) {
      toast.error('Pilih satu cabang dulu — jurnal penerimaan selalu milik satu cabang.')
      return
    }
    setHeader({ ...EMPTY_HEADER, cp_tanggal: today() })
    if (journalNameOpts.length === 1) {
      setHeader((h) => ({ ...h, cp_journal_name_id: journalNameOpts[0].value }))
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

  async function openRow(row: CustomerPaymentRow) {
    setCtxMenu(null)
    setFormLoading(true)
    setFormOpen(true)
    setFormReadOnly(row.cp_status !== 'Draft')
    setViewRow(row)
    setAuditRow(row)
    setFormCabang(row.cp_cabang)
    setCheckedLines(new Set())
    setSelectedLineIdx(null)
    try {
      const r = await apiFetch<DetailResponse>(`${API.customerPaymentDetail}?cp_id=${row.cp_id}`)
      if (!r.success) { toast.error(r.message || 'Gagal memuat dokumen.'); setFormOpen(false); return }
      setHeader({
        cp_id:              row.cp_id,
        cp_journal_name_id: String(r.header.cp_journal_name_id ?? ''),
        cp_tanggal:         String(r.header.cp_tanggal ?? '').slice(0, 10),
        cp_keterangan:      r.header.cp_keterangan ?? '',
      })
      setFormExpectedUpdatedAt(r.header.cp_updated_at ?? '')
      setLines((r.lines ?? []).map((l) => {
        lineSeq += 1
        return {
          key:               `L${lineSeq}`,
          cpl_id:            String(l.cpl_id),
          cpl_tanggal:       String(l.cpl_tanggal ?? '').slice(0, 10),
          cpl_account_type:  l.cpl_account_type,
          cpl_account_id:    String(l.cpl_account_id ?? ''),
          cpl_account_kode:  l.cpl_account_kode ?? '',
          cpl_account_label: l.cpl_account_nama ?? '',
          cpl_paymethod_id:    l.cpl_paymethod_id ? String(l.cpl_paymethod_id) : '',
          cpl_paymethod_label: l.paymethod_nama ?? '',
          cpl_debit:         String(Number(l.cpl_debit) || 0),
          cpl_kredit:        String(Number(l.cpl_kredit) || 0),
          cpl_keterangan:    l.cpl_keterangan ?? '',
          cpl_departemen_id: l.cpl_departemen_id ? String(l.cpl_departemen_id) : '',
          settles: (l.settles ?? []).map((s) => ({
            ref_id:     Number(s.cps_ref_id) || 0,
            invoice_no: s.cps_invoice_no,
            amount:     Number(s.cps_amount) || 0,
          })),
          cpl_reclassed:   Number(l.cpl_reclassed) || 0,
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

  function patchLine(idx: number, patch: Partial<PaymentLine>) {
    setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, ...patch } : l)))
  }

  function changeAccountType(idx: number, type: AccountType) {
    patchLine(idx, {
      cpl_account_type: type, cpl_account_id: '', cpl_account_kode: '', cpl_account_label: '',
      // Method of Payment hanya relevan utk Bank/Ledger — kosongkan saat ganti keluar dari itu.
      ...(type !== 'Bank' && type !== 'Ledger' ? { cpl_paymethod_id: '', cpl_paymethod_label: '' } : {}),
      settles: [], cpl_debit: '', cpl_kredit: '',
    })
  }

  function pickAccount(idx: number, opt: GridSearchOption) {
    const line = lines[idx]
    if (line.cpl_account_id !== opt.value) {
      patchLine(idx, {
        cpl_account_id: opt.value, cpl_account_kode: opt.code ?? opt.value, cpl_account_label: opt.label,
        settles: [], cpl_debit: '', cpl_kredit: '',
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
    const lastDesc = lines.length > 0 ? lines[lines.length - 1].cpl_keterangan : header.cp_keterangan
    setLines((ls) => [...ls, newLine(lastDesc || header.cp_keterangan)])
  }

  // ── Import Excel — file dikirim mentah ke server (FormData), parsing &
  // resolusi Account sepenuhnya di server (ZipArchive+XML, tanpa library).
  // Baris valid LANGSUNG masuk grid (append), baris gagal dilaporkan inline
  // sbg row_errors — tidak ada tahap preview terpisah. Hanya Account Type
  // Ledger/Bank yang didukung; baris Customer wajib diisi manual krn butuh
  // pilih SI spesifik (Settle Transaction). ──────────────────────────────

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
      }>(API.customerPaymentImportLines, { method: 'POST', body: fd })

      setImportLinesResult({ message: r.message, row_errors: r.row_errors, skipped_empty: r.skipped_empty })
      if (!r.success) { toast.error(r.message ?? 'Gagal import.'); return }

      const imported: PaymentLine[] = (r.lines ?? []).map((l) => {
        lineSeq += 1
        return {
          key: `L${lineSeq}`, cpl_id: '',
          cpl_tanggal: l.cpl_tanggal, cpl_account_type: l.cpl_account_type,
          cpl_account_id: l.cpl_account_id, cpl_account_kode: l.cpl_account_kode, cpl_account_label: l.cpl_account_nama,
          cpl_paymethod_id: '', cpl_paymethod_label: '',
          cpl_debit: l.cpl_debit, cpl_kredit: l.cpl_kredit,
          cpl_keterangan: l.cpl_keterangan,
          cpl_departemen_id: l.cpl_departemen_id ? String(l.cpl_departemen_id) : '',
          settles: [], cpl_reclassed: 0, reclass_history: [],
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
    window.location.href = API.customerPaymentImportLinesSample
  }

  function removeCheckedLines() {
    if (checkedLines.size === 0) return
    setLines((ls) => ls.filter((_, i) => !checkedLines.has(i)))
    setCheckedLines(new Set())
    setSelectedLineIdx(null)
  }

  // ── Settle Transaction (toolbar) ────────────────────────────────────────────

  const settleEligibleIdx = selectedLineIdx !== null && SETTLE_SIDE[lines[selectedLineIdx]?.cpl_account_type] ? selectedLineIdx : null

  async function openSettleToolbar() {
    if (settleEligibleIdx === null) {
      toast.error('Pilih 1 baris dengan Account Type Customer terlebih dahulu.')
      return
    }
    const line = lines[settleEligibleIdx]
    if (!line.cpl_account_id) {
      toast.error(`Pilih ${line.cpl_account_type} terlebih dahulu sebelum memilih tagihan.`)
      return
    }

    setSettleIdx(settleEligibleIdx)
    setBillsLoading(true)
    setOpenBills([])
    const pre: Record<string, string> = {}
    for (const s of line.settles) pre[s.invoice_no] = String(s.amount)
    setDraftMarks(pre)

    try {
      const q = new URLSearchParams({ customer: line.cpl_account_id, cabang: formCabang })
      const r = await apiFetch<{ success: boolean; message?: string; results: OpenBill[] }>(`${API.customerPaymentOpenReceivables}?${q.toString()}`)
      if (!r.success) { toast.error(r.message || 'Gagal memuat tagihan.'); return }

      const fromServer = r.results ?? []
      const byNo = new Map(fromServer.map((v) => [v.invoice_no, { ...v }]))
      for (const s of line.settles) {
        const ex = byNo.get(s.invoice_no)
        if (ex) ex.outstanding = Number((ex.outstanding + s.amount).toFixed(2))
        else byNo.set(s.invoice_no, {
          ref_id: s.ref_id, invoice_no: s.invoice_no, tanggal: '', due_date: s.due_date ?? null,
          ref_label: null, order_no: null, description: s.invoice_no,
          total: s.amount, settled: 0, reserved: 0, outstanding: s.amount, days_overdue: 0,
        })
      }
      setOpenBills(Array.from(byNo.values()).sort((a, b) => a.invoice_no.localeCompare(b.invoice_no)))
    } catch {
      toast.error('Gagal memuat tagihan.')
    } finally {
      setBillsLoading(false)
    }
  }

  function toggleMark(inv: OpenBill) {
    setDraftMarks((m) => {
      const n = { ...m }
      if (n[inv.invoice_no] !== undefined) delete n[inv.invoice_no]
      else n[inv.invoice_no] = String(inv.outstanding)
      return n
    })
  }

  function markAll() {
    setDraftMarks(Object.fromEntries(openBills.map((i) => [i.invoice_no, String(i.outstanding)])))
  }

  const draftMarkTotal = useMemo(
    () => Object.values(draftMarks).reduce((a, v) => a + (Number(v) || 0), 0),
    [draftMarks])

  function applySettle() {
    if (settleIdx === null) return
    const line = lines[settleIdx]
    const side = SETTLE_SIDE[line.cpl_account_type]
    if (!side) return

    const marks: SettleMark[] = []
    for (const [no, raw] of Object.entries(draftMarks)) {
      const inv = openBills.find((i) => i.invoice_no === no)
      if (!inv) continue
      const amt = Number(raw) || 0
      if (amt <= 0) { toast.error(`Jumlah untuk ${inv.invoice_no} harus lebih besar dari 0.`); return }
      if (amt - inv.outstanding > EPS) {
        toast.error(`Nilai ${inv.invoice_no} melebihi sisa tagihan ${fmtMoney(inv.outstanding)}.`)
        return
      }
      marks.push({ ref_id: inv.ref_id, invoice_no: inv.invoice_no, amount: Number(amt.toFixed(2)), outstanding: inv.outstanding, due_date: inv.due_date })
    }
    if (marks.length === 0) { toast.error('Pilih minimal 1 tagihan.'); return }

    const total = Number(sumSettles(marks).toFixed(2))
    patchLine(settleIdx, {
      settles: marks,
      ...(side === 'debit' ? { cpl_debit: String(total), cpl_kredit: '0' } : { cpl_kredit: String(total), cpl_debit: '0' }),
    })
    setSettleIdx(null)
  }

  // ── Perubahan manual nominal baris (potensi pembayaran sebagian) ───────────

  function requestAmountChange(idx: number, field: 'cpl_debit' | 'cpl_kredit', newAmt: number) {
    const line = lines[idx]
    const side = SETTLE_SIDE[line.cpl_account_type]
    const isSettleSide = side === 'debit' ? field === 'cpl_debit' : field === 'cpl_kredit'
    const value = String(newAmt)

    if (isSettleSide && line.settles.length > 0) {
      const markedTotal = sumSettles(line.settles)
      if (Math.abs(newAmt - markedTotal) > EPS) {
        setPartialConfirm({ idx, field, value })
        return
      }
    }
    patchLine(idx, { [field]: value } as Partial<PaymentLine>)
  }

  function confirmPartial() {
    if (!partialConfirm) return
    const { idx, field, value } = partialConfirm
    const line = lines[idx]
    const newAmt = Number(value) || 0

    if (line.settles.length !== 1) {
      toast.error('Untuk baris dengan lebih dari 1 tagihan, buka Settle Transaction lagi untuk mengatur ulang jumlah per tagihan.')
      setPartialConfirm(null)
      return
    }
    if (newAmt <= 0) { toast.error('Jumlah harus lebih besar dari 0.'); setPartialConfirm(null); return }
    if (newAmt - (line.settles[0].outstanding ?? newAmt) > EPS) {
      toast.error('Jumlah tidak boleh melebihi sisa tagihan.')
      setPartialConfirm(null)
      return
    }

    patchLine(idx, {
      [field]: value,
      settles: [{ ...line.settles[0], amount: newAmt }],
    } as Partial<PaymentLine>)
    setPartialConfirm(null)
  }

  // ── Simpan / Post / Reverse ────────────────────────────────────────────────

  /**
   * Validasi ringan sebelum SIMPAN (Draft) — dokumen boleh belum lengkap:
   * baris boleh Debit & Kredit sama-sama 0 (belum diisi), dan total boleh
   * belum balance. Field administratif (tanggal/Description/Account) tetap
   * wajib supaya baris punya identitas jelas. Validasi penuh (wajib isi
   * salah satu Debit/Kredit, Settle Transaction, balance total) ada di
   * validateBeforePost() — dipakai Validate & Post, BUKAN di sini.
   */
  function validateBeforeSave(): string | null {
    if (!header.cp_journal_name_id) return 'Journal Name wajib dipilih.'
    if (!header.cp_keterangan.trim()) return 'Description header wajib diisi.'
    if (lines.length === 0) return 'Minimal 1 baris.'

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i], no = i + 1
      if (!l.cpl_tanggal) return `Baris ${no}: tanggal wajib diisi.`
      if (!l.cpl_keterangan.trim()) return `Baris ${no}: Description wajib diisi.`
      if (!l.cpl_account_id) return `Baris ${no}: Account wajib dipilih.`
      const debit = Number(l.cpl_debit) || 0
      const kredit = Number(l.cpl_kredit) || 0
      if (debit > 0 && kredit > 0) return `Baris ${no}: hanya boleh diisi salah satu, Debit atau Kredit.`
    }
    return null
  }

  /**
   * Validasi PENUH sebelum Validate/Post — persis validateBeforeSave() versi
   * lama sebelum dilonggarkan: wajib isi salah satu Debit/Kredit tiap baris,
   * Settle Transaction wajib & cocok nominal utk Account Type yg butuh, dan
   * total Debit harus balance Kredit. Dokumen yg lolos Simpan (longgar) bisa
   * saja gagal di sini — itu yang diharapkan, Post tidak boleh menerima
   * dokumen tidak lengkap/tidak balance.
   */
  function validateBeforePost(): string | null {
    if (!header.cp_journal_name_id) return 'Journal Name wajib dipilih.'
    if (!header.cp_keterangan.trim()) return 'Description header wajib diisi.'
    if (lines.length === 0) return 'Minimal 1 baris.'

    let totalDebit = 0, totalKredit = 0
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i], no = i + 1
      if (!l.cpl_tanggal) return `Baris ${no}: tanggal wajib diisi.`
      if (!l.cpl_keterangan.trim()) return `Baris ${no}: Description wajib diisi.`
      if (!l.cpl_account_id) return `Baris ${no}: Account wajib dipilih.`
      const debit = Number(l.cpl_debit) || 0
      const kredit = Number(l.cpl_kredit) || 0
      if (debit > 0 && kredit > 0) return `Baris ${no}: hanya boleh diisi salah satu, Debit atau Kredit.`
      if (debit <= 0 && kredit <= 0) return `Baris ${no}: Debit atau Kredit harus diisi.`

      const side = SETTLE_SIDE[l.cpl_account_type]
      if (side) {
        const actualSide = debit > 0 ? 'debit' : 'kredit'
        if (actualSide !== side) return `Baris ${no}: Account Type ${l.cpl_account_type} harus diisi di kolom ${side === 'debit' ? 'Debit' : 'Kredit'}.`
        if (l.settles.length === 0) return `Baris ${no}: ${l.cpl_account_type} wajib memilih tagihan (Settle Transaction).`
        const amount = side === 'debit' ? debit : kredit
        if (Math.abs(sumSettles(l.settles) - amount) > EPS) {
          return `Baris ${no}: total tagihan (${fmtMoney(sumSettles(l.settles))}) tidak sama dengan jumlah (${fmtMoney(amount)}).`
        }
      }
      totalDebit += debit
      totalKredit += kredit
    }

    if (Math.abs(totalDebit - totalKredit) > EPS) {
      return `Jurnal tidak balance: total Debit ${fmtMoney(totalDebit)} tidak sama dengan total Kredit ${fmtMoney(totalKredit)}.`
    }
    return null
  }

  /**
   * Kirim dokumen ke server. Mengembalikan cp_id bila berhasil, atau null bila
   * gagal (pesan error sudah ditampilkan). Kalau server balas conflict:true
   * (dokumen sudah diubah user lain sejak form dibuka), form di-reload otomatis
   * supaya user melihat state terbaru sebelum mengulang input.
   */
  async function saveJournal(): Promise<string | null> {
    const payload = lines.map((l) => ({
      cpl_id:            l.cpl_id,
      cpl_tanggal:       l.cpl_tanggal,
      cpl_account_type:  l.cpl_account_type,
      cpl_account_id:    l.cpl_account_id,
      cpl_paymethod_id:  l.cpl_paymethod_id,
      cpl_debit:         Number(l.cpl_debit) || 0,
      cpl_kredit:        Number(l.cpl_kredit) || 0,
      cpl_keterangan:    l.cpl_keterangan.trim(),
      cpl_departemen_id: l.cpl_departemen_id,
      settles: l.settles.map((s) => ({ ref_id: s.ref_id, invoice_no: s.invoice_no, amount: s.amount })),
    }))

    const body: Record<string, string> = {
      cp_id:              header.cp_id,
      cp_journal_name_id: header.cp_journal_name_id,
      cp_tanggal:         header.cp_tanggal,
      cp_cabang:          formCabang,
      cp_keterangan:      header.cp_keterangan.trim(),
      lines:              JSON.stringify(payload),
    }
    // Optimistic-lock token — hanya relevan utk update() dokumen yang sudah ada.
    if (header.cp_id) body.expected_updated_at = formExpectedUpdatedAt

    const r = await apiFetch<{ success: boolean; message: string; cp_id?: number; cp_no?: string; warning?: string; conflict?: boolean }>(
      API.customerPaymentSave, { method: 'POST', body: toFormBody(body) })

    if (!r.success) {
      toast.error(r.message, r.conflict ? { duration: 9000 } : undefined)
      if (r.conflict && viewRow) await openRow(viewRow)
      return null
    }
    if (r.warning) toast.warning(r.warning, { duration: 10000 })

    const savedId = String(r.cp_id ?? header.cp_id)
    setHeader((h) => ({ ...h, cp_id: savedId }))
    return savedId
  }

  async function handleSave() {
    const err = validateBeforeSave()
    if (err) { toast.error(err); return }

    setFormSaving(true)
    try {
      const savedId = await saveJournal()
      if (!savedId) return
      toast.success('Customer Payment Journal berhasil disimpan.')
      setFormOpen(false)
      fetchData(sort)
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

      const r = await apiFetch<{ success: boolean; message: string }>(API.customerPaymentValidate, {
        method: 'POST', body: toFormBody({ cp_id: savedId }),
      })
      if (r.success) toast.success(r.message, { duration: 6000 })
      else toast.error(r.message, { duration: 9000 })

      fetchData(sort)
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.customerPaymentDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) { toast.success(r.message); setSelectedIds(new Set()); fetchData(sort) }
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.customerPaymentPost, {
        method: 'POST', body: toFormBody({ cp_id: postRow.cp_id }),
      })
      if (r.success) { toast.success(r.message); setPostRow(null); fetchData(sort) }
      else toast.error(r.message, { duration: 8000 })
    } catch {
      toast.error('Gagal posting customer payment.')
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

      const r = await apiFetch<{ success: boolean; message: string }>(API.customerPaymentPost, {
        method: 'POST', body: toFormBody({ cp_id: savedId }),
      })
      if (r.success) {
        toast.success(r.message, { duration: 7000 })
        setPostConfirm(false)
        setFormOpen(false)
        fetchData(sort)
      } else {
        toast.error(r.message, { duration: 9000 })
        setPostConfirm(false)
      }
    } catch {
      toast.error('Gagal posting customer payment.')
      setPostConfirm(false)
    } finally {
      setPosting(false)
    }
  }

  const reclassLine = reclassIdx !== null ? lines[reclassIdx] : null
  const reclassAllowedTypes = reclassLine ? RECLASS_ALLOWED[reclassLine.cpl_account_type] : []
  const reclassAccountSearch = reclassNewType === 'Customer' ? searchCustomer
    : reclassNewType === 'Ledger' ? searchAkun
    : searchBank

  async function handleReclass() {
    if (reclassIdx === null || !reclassLine) return
    if (!reclassAccount) { toast.error('Account baru wajib dipilih.'); return }
    if (!reclassReason.trim()) { toast.error('Alasan reclass wajib diisi.'); return }

    setReclassing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.customerPaymentReclassLine, {
        method: 'POST',
        body: toFormBody({
          cpl_id:            reclassLine.cpl_id,
          new_account_type:  reclassNewType,
          new_account_id:    reclassAccount.id,
          reason:            reclassReason.trim(),
        }),
      })
      if (r.success) {
        toast.success(r.message)
        setReclassIdx(null)
        if (viewRow) await openRow(viewRow)
        fetchData(sort)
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
      const r = await apiFetch<{ success: boolean; message: string }>(API.customerPaymentReverse, {
        method: 'POST', body: toFormBody({ cp_id: reverseRow.cp_id, reason: reverseReason.trim() }),
      })
      if (r.success) { toast.success(r.message); setReverseRow(null); setReverseReason(''); fetchData(sort) }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal reverse customer payment.')
    } finally {
      setReversing(false)
    }
  }

  // ── Derived ────────────────────────────────────────────────────────────────

  const draftIds = data.filter((r) => r.cp_status === 'Draft').map((r) => r.cp_id)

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

  const totalDebit  = lines.reduce((a, l) => a + (Number(l.cpl_debit) || 0), 0)
  const totalKredit = lines.reduce((a, l) => a + (Number(l.cpl_kredit) || 0), 0)
  const isBalanced  = Math.abs(totalDebit - totalKredit) <= EPS
  const activeJn    = journalNameOpts.find((j) => j.value === header.cp_journal_name_id)
  const settleLine  = settleIdx !== null ? lines[settleIdx] : null

  // Journal Name bertipe Customer WAJIB minimal 1 baris Customer — tidak ada
  // opsi lawan (Vendor) di modul ini utk difilter, jadi accountTypeOpts
  // selalu tetap; jn_account_type murni ditegakkan di backend.
  const accountTypeOpts = ACCOUNT_TYPE_OPTS

  /** Rekap tagihan yang akan di-settle — ditampilkan di dialog konfirmasi Post. */
  const settleSummary = useMemo(() => {
    const all = lines.flatMap((l) => l.settles)
    return {
      count:  all.length,
      total:  all.reduce((a, s) => a + (Number(s.amount) || 0), 0),
      labels: all.map((s) => s.invoice_no),
    }
  }, [lines])

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Customer Payment Journal' }]}
        title="Customer Payment Journal"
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
        <DataTable<CustomerPaymentRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.cp_id}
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
            ? ctxMenu.row.cp_id === r.cp_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.cp_id) ? 'bg-blue-50' : undefined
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
                <input type="checkbox" checked={selectedIds.has(r.cp_id)}
                  disabled={r.cp_status !== 'Draft'}
                  title={r.cp_status !== 'Draft' ? 'Hanya dokumen Draft yang bisa dihapus' : undefined}
                  onChange={() => toggleSelect(r.cp_id)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-30" />
              ),
            },
            {
              key: 'cp_no', header: 'Journal Batch', sortable: true, className: 'w-[140px]',
              cell: (r) => (
                <button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left" onClick={() => openRow(r)}>
                  {r.cp_no}
                </button>
              ),
            },
            {
              key: 'cp_journal_name', header: 'Name', sortable: true, className: 'w-[110px]',
              cell: (r) => (
                <span className="text-gray-700" title={r.journal_name_desc ?? undefined}>
                  <span className="font-mono">{r.cp_journal_name || '-'}</span>
                </span>
              ),
            },
            {
              key: 'journal_name_desc', header: 'Description', className: 'w-[190px]',
              cell: (r) => <span className="text-gray-600 truncate">{r.journal_name_desc || '-'}</span>,
            },
            {
              key: 'cp_voucher_no', header: 'Voucher', sortable: true, className: 'w-[140px]',
              cell: (r) => r.cp_voucher_no
                ? <span className="font-mono text-gray-700">{r.cp_voucher_no}</span>
                : <span className="text-gray-300 text-[11px] italic">belum di-post</span>,
            },
            {
              key: 'cp_tanggal', header: 'Tanggal', sortable: true, className: 'w-[95px]',
              cell: (r) => <span className="text-gray-700">{formatDate(r.cp_tanggal)}</span>,
            },
            {
              key: 'line_count', header: 'Baris', align: 'center', className: 'w-[60px]',
              cell: (r) => <span className="text-gray-500 tabular-nums">{Number(r.line_count) || 0}</span>,
            },
            {
              key: 'cp_total', header: 'Total', align: 'right', className: 'w-[140px]',
              cell: (r) => <span className="font-google-sans tabular-nums text-gray-800">{fmtMoney(r.cp_total)}</span>,
            },
            {
              key: 'cp_status', header: 'Status', align: 'center', className: 'w-[90px]',
              cell: (r) => (
                <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', STATUS_BADGE[r.cp_status] ?? 'bg-gray-100 text-gray-600')}>
                  {r.cp_status}
                </span>
              ),
            },
            {
              key: '_posted', header: 'Diproses Oleh', className: 'w-[180px]',
              cell: (r) => {
                if (r.cp_status === 'Reversed') {
                  return (
                    <span className="text-gray-500 truncate" title={r.cp_reverse_reason ?? undefined}>
                      {r.cp_reversed_by || '-'}
                      {r.cp_reversed_at && <span className="text-gray-400"> · {formatDateTime(r.cp_reversed_at)}</span>}
                    </span>
                  )
                }
                if (r.cp_status === 'Posted') {
                  return (
                    <span className="text-gray-500 truncate">
                      {r.cp_posted_by || '-'}
                      {r.cp_posted_at && <span className="text-gray-400"> · {formatDateTime(r.cp_posted_at)}</span>}
                    </span>
                  )
                }
                return <span className="text-gray-400 truncate">{r.cp_created_by || '-'}</span>
              },
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage} onRefresh={() => fetchData(sort)} />

      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[190px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openRow(ctxMenu.row)}>
              {ctxMenu.row.cp_status === 'Draft'
                ? <><Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit</>
                : <><Eye className="w-3.5 h-3.5 text-gray-500" /> Lihat Detail</>}
            </button>

            {ctxMenu.row.cp_status === 'Draft' && canShow && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-green-50 text-green-700 text-left"
                onClick={() => { setPostRow(ctxMenu.row); setCtxMenu(null) }}>
                <Send className="w-3.5 h-3.5" /> Post
              </button>
            )}

            {ctxMenu.row.cp_status === 'Posted' && canShow && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-amber-50 text-amber-700 text-left"
                onClick={() => { setReverseRow(ctxMenu.row); setReverseReason(''); setCtxMenu(null) }}>
                <Undo2 className="w-3.5 h-3.5" /> Reverse
              </button>
            )}

            {ctxMenu.row.cp_status === 'Draft' && canDelete && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
                onClick={() => promptDelete([ctxMenu.row.cp_id])}>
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
          ? `Customer Payment Journal — ${viewRow?.cp_no ?? ''}`
          : header.cp_id ? `Edit Customer Payment Journal — ${viewRow?.cp_no ?? ''}` : 'Customer Payment Journal Baru'}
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
                  disabled={formSaving || formValidating || formLoading || !(header.cp_id ? canUpdate : canCreate)}
                  title="Simpan lalu periksa kesiapan jurnal untuk di-post (tanpa memposting)">
                  {formValidating ? 'Memvalidasi...' : 'Validate'}
                </Button>
              )}
              {!formReadOnly && (
                <Button variant="outline" size="sm" onClick={handleSave}
                  disabled={formSaving || formValidating || posting || formLoading || !(header.cp_id ? canUpdate : canCreate)}
                  title={(header.cp_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${header.cp_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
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
                  Dokumen sudah di-{viewRow?.cp_status === 'Reversed' ? 'reverse' : 'post'} — hanya bisa dilihat.
                  {viewRow?.cp_voucher_no && (
                    <> Voucher GL: <span className="font-mono text-gray-700">{viewRow.cp_voucher_no}</span>.</>
                  )}
                  {viewRow?.cp_reverse_reason && <> Alasan reverse: {viewRow.cp_reverse_reason}.</>}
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
                      value={header.cp_journal_name_id}
                      options={journalNameOpts.map((j) => ({ value: j.value, label: j.jn_name, sublabel: j.jn_description }))}
                      onChange={(v) => setHeader((h) => ({ ...h, cp_journal_name_id: v }))}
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
                        Belum ada Journal Name bermodul "Customer Payment Journal". Buat dulu di Accounting → Journal Names.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      Tanggal <span className="text-red-500">*</span>
                    </label>
                    <DatePicker value={header.cp_tanggal}
                      onChange={(v) => setHeader((h) => ({ ...h, cp_tanggal: v }))} disabled={formReadOnly} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Cabang</label>
                    <Input value={formCabang} disabled className="bg-gray-100 text-gray-500 font-mono" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      Description <span className="text-red-500">*</span>
                    </label>
                    <Input value={header.cp_keterangan} disabled={formReadOnly}
                      onChange={(e) => setHeader((h) => ({ ...h, cp_keterangan: e.target.value }))}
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
                        onClick={openSettleToolbar}
                        disabled={formReadOnly || settleEligibleIdx === null}
                        title={settleEligibleIdx === null ? 'Pilih 1 baris Customer terlebih dahulu' : 'Settle Transaction'}
                        className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-[12.5px] font-medium text-gray-900 hover:bg-gray-100 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                      >
                        <ListChecks className="w-3.5 h-3.5" strokeWidth={2.5} /> Settle Transaction
                      </button>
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
                        <ItemGrid.Th>Customer name</ItemGrid.Th>
                        <ItemGrid.Th>Description <span className="text-red-500">*</span></ItemGrid.Th>
                        <ItemGrid.Th align="right">Debit</ItemGrid.Th>
                        <ItemGrid.Th align="right">Credit</ItemGrid.Th>
                        <ItemGrid.Th>Method</ItemGrid.Th>
                        <ItemGrid.Th>Departemen</ItemGrid.Th>
                      </>
                    }
                  >
                    {lines.map((l, idx) => {
                      const side = SETTLE_SIDE[l.cpl_account_type]
                      const isSelected = selectedLineIdx === idx
                      const accountSearch = l.cpl_account_type === 'Customer' ? searchCustomer
                        : l.cpl_account_type === 'Ledger' ? searchAkun
                        : searchBank
                      const accountPlaceholder = l.cpl_account_type === 'Customer' ? 'Pilih customer...'
                        : l.cpl_account_type === 'Ledger' ? 'Cari akun COA...'
                        : 'Pilih rekening...'
                      const accountSearchPlaceholder = l.cpl_account_type === 'Customer' ? 'Ketik nama customer...'
                        : l.cpl_account_type === 'Ledger' ? 'Ketik kode / nama akun...'
                        : 'Ketik nama / kode rekening...'
                      const paymethodEligible = l.cpl_account_type === 'Bank' || l.cpl_account_type === 'Ledger'

                      return (
                        <ItemGrid.Row key={l.key} gridCols={LINE_GRID_COLS}
                          selected={isSelected} onSelect={() => setSelectedLineIdx(idx)}
                          checked={checkedLines.has(idx)}
                          onToggleCheck={formReadOnly ? undefined : () => toggleCheckedLine(idx)}
                        >
                          <ItemGrid.Cell className="!px-0">
                            <input
                              type="date" value={l.cpl_tanggal} disabled={formReadOnly}
                              onChange={(e) => patchLine(idx, { cpl_tanggal: e.target.value })}
                              className={cn(cellInputCls, 'px-2')}
                            />
                          </ItemGrid.Cell>

                          {/* Company berlaku utk SELURUH dokumen (bukan per baris) — read-only. */}
                          <ItemGrid.Cell>
                            <span className="text-gray-600 lowercase">{formCabang}</span>
                          </ItemGrid.Cell>

                          <ItemGrid.Cell className="!px-0">
                            <select
                              value={l.cpl_account_type}
                              disabled={formReadOnly}
                              onChange={(e) => changeAccountType(idx, e.target.value as AccountType)}
                              className={cn(cellInputCls, 'px-2 cursor-pointer')}
                            >
                              {accountTypeOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </ItemGrid.Cell>

                          {/* Account — picker: cari & pilih customer/akun/rekening. */}
                          <ItemGrid.Cell className="!px-1.5 !py-1">
                            <ItemGrid.GridSearchTrigger
                              displayValue={l.cpl_account_kode}
                              placeholder={accountPlaceholder}
                              disabled={formReadOnly}
                              onSearch={accountSearch}
                              onSelect={(opt) => pickAccount(idx, opt)}
                              searchPlaceholder={accountSearchPlaceholder}
                              browsable={l.cpl_account_type === 'Bank' || l.cpl_account_type === 'Ledger'}
                              className="rounded border border-gray-200 bg-white hover:border-brand-400"
                            />
                          </ItemGrid.Cell>

                          {/* Customer name — read-only, otomatis terisi dari Account yang dipilih.
                              Utk dokumen Posted: badge "Reclassed" (riwayat) + tombol Reclass. */}
                          <ItemGrid.Cell>
                            <span className="truncate text-gray-700 flex items-center gap-1.5" title={l.cpl_account_label}>
                              {l.cpl_account_label || <span className="text-gray-300">—</span>}
                              {l.cpl_reclassed > 0 && (
                                <span
                                  className="shrink-0 px-1 py-0.5 rounded bg-purple-100 text-purple-700 text-[9px] font-medium cursor-help"
                                  title={l.reclass_history.map((h) =>
                                    `${h.cplr_old_account_nama} → ${h.cplr_new_account_nama} (${h.cplr_reason})`).join('\n')}
                                >
                                  Reclassed
                                </span>
                              )}
                              {formReadOnly && viewRow?.cp_status === 'Posted' && canShow && (
                                <button
                                  type="button"
                                  title="Reclass — koreksi akun/customer baris ini"
                                  onClick={() => {
                                    setReclassIdx(idx)
                                    setReclassNewType(l.cpl_account_type)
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
                              value={l.cpl_keterangan} disabled={formReadOnly}
                              onChange={(e) => patchLine(idx, { cpl_keterangan: e.target.value })}
                              placeholder="Wajib diisi"
                              className={cn(cellInputCls, 'rounded border bg-white px-2',
                                !formReadOnly && !l.cpl_keterangan.trim()
                                  ? 'border-red-300 hover:border-red-400'
                                  : 'border-gray-200 hover:border-brand-400')}
                            />
                          </ItemGrid.Cell>

                          {/* Debit / Credit — sisi yang tidak berlaku utk Account Type
                              baris ini (Customer selalu Kredit) ditampilkan sbg sel
                              kosong bergaris, bukan input mati yang terlihat rusak. */}
                          <ItemGrid.Cell align="right" className="!px-0">
                            {side === 'kredit' ? (
                              <span className="w-full px-2 text-right text-gray-300 select-none">–</span>
                            ) : (
                              <CurrencyInput
                                value={Number(l.cpl_debit) || 0}
                                disabled={formReadOnly}
                                onCommit={(n) => requestAmountChange(idx, 'cpl_debit', n)}
                                className={cn(cellInputCls, 'text-right px-2')}
                                style={{ fontSize: 13 }}
                                placeholder="0,00"
                              />
                            )}
                          </ItemGrid.Cell>

                          <ItemGrid.Cell align="right" className="!px-0">
                            {side === 'debit' ? (
                              <span className="w-full px-2 text-right text-gray-300 select-none">–</span>
                            ) : (
                              <CurrencyInput
                                value={Number(l.cpl_kredit) || 0}
                                disabled={formReadOnly}
                                onCommit={(n) => requestAmountChange(idx, 'cpl_kredit', n)}
                                className={cn(cellInputCls, 'text-right px-2')}
                                style={{ fontSize: 13 }}
                                placeholder="0,00"
                              />
                            )}
                          </ItemGrid.Cell>

                          {/* Method (of payment) — OPSIONAL, hanya aktif utk Bank/Ledger.
                              Diletakkan paling kanan (setelah Credit) krn jarang diisi. */}
                          <ItemGrid.Cell className="!px-0">
                            {paymethodEligible ? (
                              <select
                                value={l.cpl_paymethod_id}
                                disabled={formReadOnly}
                                onChange={(e) => {
                                  const opt = paymethodOpts.find((p) => p.value === e.target.value)
                                  patchLine(idx, { cpl_paymethod_id: e.target.value, cpl_paymethod_label: opt?.paymethod_nama ?? '' })
                                }}
                                className={cn(cellInputCls, 'px-2 cursor-pointer')}
                              >
                                <option value="">—</option>
                                {paymethodOpts.map((o) => <option key={o.value} value={o.value}>{o.paymethod_nama}</option>)}
                              </select>
                            ) : (
                              <span className="w-full px-2 text-gray-300 select-none">–</span>
                            )}
                          </ItemGrid.Cell>

                          {/* Departemen (financial dimension, OPSIONAL) — gap #4. */}
                          <ItemGrid.Cell className="!px-0">
                            <select
                              value={l.cpl_departemen_id}
                              disabled={formReadOnly}
                              onChange={(e) => patchLine(idx, { cpl_departemen_id: e.target.value })}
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
                  Pilih 1 baris Customer lalu klik <span className="font-medium">Settle Transaction</span> di toolbar untuk memilih tagihan (SI) —
                  nominal Debit/Kredit baris terisi otomatis. Total Debit harus sama dengan total Kredit sebelum jurnal bisa di-Post.
                  Nomor voucher diambil dari Journal Name.
                </p>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* ── Settle Transaction modal ─────────────────────────────────────────── */}
      <Modal
        open={settleIdx !== null}
        onClose={() => setSettleIdx(null)}
        title="Settle Transaction — Tagihan Terbuka"
        width={1280}
        centered
        zoom={0.8}
        bodyPadding
        overlayClassName="z-[100010]"
        footer={
          <div className="flex items-center justify-between gap-2 px-5 py-3">
            <div className="text-theme-sm text-gray-600">
              Dipilih :{' '}
              <span className="font-google-sans font-semibold tabular-nums text-gray-800">{fmtMoney(draftMarkTotal)}</span>
              <span className="text-gray-400"> · {Object.keys(draftMarks).length} tagihan</span>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setSettleIdx(null)}>Tutup</Button>
              {!formReadOnly && (
                <Button variant="primary" size="sm" onClick={applySettle} disabled={Object.keys(draftMarks).length === 0}>
                  Terapkan
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <p className="text-theme-sm text-gray-600">
              {settleLine?.cpl_account_type} : <span className="font-medium text-gray-800">{settleLine?.cpl_account_label || '-'}</span>
              <span className="text-gray-400"> · cabang {formCabang}</span>
            </p>
            {!formReadOnly && openBills.length > 0 && (
              <Button size="sm" variant="outline" onClick={markAll} style={{ zoom: '90%' }}>
                Mark All
              </Button>
            )}
          </div>

          {billsLoading && <div className="text-theme-sm text-gray-400 py-8 text-center">Memuat tagihan...</div>}

          {!billsLoading && openBills.length === 0 && (
            <div className="text-theme-sm text-gray-400 py-8 text-center">
              Tidak ada tagihan terbuka untuk customer ini di cabang {formCabang}.
            </div>
          )}

          {!billsLoading && openBills.length > 0 && (
            <div className="border border-gray-200 rounded-md overflow-auto max-h-[420px]">
              <table className="w-full text-theme-sm">
                <thead className="bg-gray-50 text-gray-500 text-[11px] uppercase tracking-wide sticky top-0">
                  <tr>
                    <th className="px-2 py-2 w-[32px]">Mark</th>
                    <th className="px-2 py-2 text-left">Description</th>
                    <th className="px-2 py-2 text-left w-[130px]">Invoice</th>
                    <th className="px-2 py-2 text-left w-[135px]">Reference</th>
                    <th className="px-2 py-2 text-left w-[95px]">Due date</th>
                    <th className="px-2 py-2 text-right w-[120px]">Amount</th>
                    <th className="px-2 py-2 text-right w-[150px]">Amount to settle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {openBills.map((inv) => {
                    const checked = draftMarks[inv.invoice_no] !== undefined
                    const val     = draftMarks[inv.invoice_no] ?? ''
                    const over    = checked && (Number(val) || 0) - inv.outstanding > EPS
                    return (
                      <tr key={inv.invoice_no} className={cn('hover:bg-gray-50/50', checked && 'bg-blue-50/40')}>
                        <td className="px-2 py-1.5 text-center">
                          <input type="checkbox" checked={checked} disabled={formReadOnly}
                            onChange={() => toggleMark(inv)} className="cursor-pointer" />
                        </td>
                        <td className="px-2 py-1.5 text-gray-700 truncate max-w-[260px]">
                          {inv.description}
                          {inv.days_overdue > 0 && <span className="ml-1.5 text-[10px] text-red-600 font-medium">{inv.days_overdue} hr telat</span>}
                        </td>
                        <td className="px-2 py-1.5">
                          <span className="font-mono text-brand-600">{inv.invoice_no}</span>
                        </td>
                        {/* Reference — no. bukti SI. */}
                        <td className="px-2 py-1.5">
                          {inv.order_no || inv.ref_label ? (
                            <span className="font-mono text-gray-600 truncate" title={inv.order_no ?? inv.ref_label ?? undefined}>
                              {inv.order_no ?? inv.ref_label}
                            </span>
                          ) : <span className="text-gray-300">-</span>}
                        </td>
                        <td className="px-2 py-1.5 text-gray-600">{inv.due_date ? formatDate(inv.due_date) : '-'}</td>
                        <td className="px-2 py-1.5 text-right font-google-sans tabular-nums text-gray-800 font-medium">
                          {fmtMoney(inv.outstanding)}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          {checked ? (
                            <CurrencyInput
                              value={Number(val) || 0}
                              disabled={formReadOnly}
                              onCommit={(n) => setDraftMarks((m) => ({ ...m, [inv.invoice_no]: String(n) }))}
                              className={cn('text-right h-7', over && 'border-red-400 text-red-600')}
                              placeholder="0,00"
                            />
                          ) : <span className="text-gray-300">-</span>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-[11px] text-gray-400">
            Amount = sisa tagihan saat ini (nilai dokumen dikurangi yang sudah disettle dan yang sedang dipesan draft lain).
            Centang untuk melunasi penuh, atau ubah "Amount to settle" untuk pembayaran sebagian.
          </p>
        </div>
      </Modal>

      {/* ── Konfirmasi pembayaran sebagian (nominal baris diubah manual) ─────── */}
      <ConfirmDialog
        open={!!partialConfirm}
        onClose={() => setPartialConfirm(null)}
        onConfirm={confirmPartial}
        title="Penerimaan Sebagian?"
        message={partialConfirm
          ? `Tagihan yang dipilih senilai ${fmtMoney(sumSettles(lines[partialConfirm.idx]?.settles ?? []))}, tapi Anda mengubah jumlah menjadi ${fmtMoney(partialConfirm.value)}. Ini akan dicatat sebagai penerimaan SEBAGIAN terhadap tagihan tersebut — sisanya tetap outstanding. Lanjutkan?`
          : ''}
        confirmText="Ya, Terima Sebagian"
        overlayClassName="z-[100010]"
      />

      {/* Konfirmasi Post dari dalam modal jurnal — merangkum jurnal & tagihan
          yang akan terbentuk supaya user bisa memeriksa sebelum membukukan. */}
      <ConfirmDialog
        open={postConfirm}
        onClose={() => setPostConfirm(false)}
        onConfirm={handlePostFromForm}
        title="Post Customer Payment Journal"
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
              {settleSummary.count > 0 && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Tagihan di-settle</span>
                  <span className="tabular-nums">{settleSummary.count} ({fmtMoney(settleSummary.total)})</span>
                </div>
              )}
            </div>
            {settleSummary.count > 0 && (
              <p className="text-[11px] text-gray-500">
                Tagihan berikut akan langsung berkurang: {settleSummary.labels.join(', ')}.
              </p>
            )}
          </div>
        }
      />

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Customer Payment Journal"
        message={`Yakin ingin menghapus ${deleteIds.length} jurnal penerimaan? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      <ConfirmDialog
        open={!!postRow}
        onClose={() => setPostRow(null)}
        onConfirm={handlePost}
        title="Post Customer Payment Journal"
        message={postRow
          ? `Post ${postRow.cp_no} sebesar ${fmtMoney(postRow.cp_total)}? Jurnal akan dibukukan dan dokumen tidak bisa diubah lagi.`
          : ''}
        confirmText="Post"
        loading={posting}
      />

      <Modal
        open={!!reverseRow}
        onClose={() => { setReverseRow(null); setReverseReason('') }}
        title="Reverse Customer Payment Journal"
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
            Jurnal <span className="font-mono font-medium text-gray-800">{reverseRow?.cp_no}</span> sebesar{' '}
            <span className="font-medium text-gray-800">{fmtMoney(reverseRow?.cp_total)}</span> akan dibalik.
          </p>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Alasan Reverse <span className="text-red-500">*</span></label>
            <textarea
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              rows={3}
              placeholder="Jelaskan alasan pembatalan penerimaan ini..."
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-theme-sm text-gray-700 outline-none resize-none hover:border-brand-400 focus:border-brand-400"
            />
          </div>
        </div>
      </Modal>

      {/* ── Reclass modal — koreksi akun/customer 1 baris posted tanpa reverse
          total; tagihan yang sudah settled TETAP settled. ───────────────────── */}
      <Modal
        open={reclassIdx !== null}
        onClose={() => setReclassIdx(null)}
        title="Reclass Baris — Koreksi Akun/Customer"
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
            Baris <span className="font-medium text-gray-800">{reclassLine?.cpl_account_label}</span> ({reclassLine?.cpl_account_type})
            sebesar <span className="font-medium text-gray-800">{fmtMoney(Number(reclassLine?.cpl_debit) || Number(reclassLine?.cpl_kredit) || 0)}</span> akan
            dikoreksi. Jumlah TIDAK berubah — hanya akun/customer pencatatannya. Tagihan yang sudah disettle baris ini tetap settled (tidak reopen).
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
              browsable={reclassNewType === 'Bank' || reclassNewType === 'Ledger'}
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
              placeholder="Jelaskan alasan koreksi (mis. salah pilih customer/akun saat input)..."
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-theme-sm text-gray-700 outline-none resize-none hover:border-brand-400 focus:border-brand-400"
            />
          </div>
        </div>
      </Modal>

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Customer Payment Journal"
          refLabel={auditRow.cp_no}
          endpoint={`${API.customerPaymentAuditTrail}?no=${encodeURIComponent(auditRow.cp_no)}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="CustomerPayment" />
    </div>
  )
}
