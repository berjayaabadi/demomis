import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import {
  Plus, RefreshCw, Search, Trash2, History, BookOpen, FileText,
  Send, CheckCircle2, Ban, OctagonMinus,
} from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { DatePicker } from '@/components/ui/date-picker'
import { SmallSelect } from '@/components/ui/small-select'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePagePerm } from '@/hooks/usePagePerm'
import { useAuth } from '@/context/AuthContext'

interface ChequeBookRow {
  cb_id:         string
  cb_account_id: string
  cb_no:         string
  cb_prefix:     string | null
  cb_start_no:   string | number
  cb_end_no:     string | number
  cb_tanggal:    string | null
  cb_keterangan: string | null
  cb_aktif:      string
  cb_created_by: string | null
  account_nama:  string | null
  account_kode:  string | null
  group_nama:    string | null
  total_lembar:  string | number
  sisa_lembar:   string | number
}

interface ChequeRow {
  chq_id:          string
  chq_book_id:     string
  chq_account_id:  string
  chq_nomor:       string
  chq_status:      string
  chq_tanggal:     string | null
  chq_jatuh_tempo: string | null
  chq_payee:       string | null
  chq_amount:      string | number | null
  chq_keterangan:  string | null
  chq_void_reason: string | null
  chq_cleared_at:  string | null
  cb_no:           string | null
  account_nama:    string | null
  group_nama:      string | null
}

interface OutstandingRow {
  chq_id:          string
  chq_nomor:       string
  chq_tanggal:     string | null
  chq_jatuh_tempo: string | null
  chq_payee:       string | null
  chq_amount:      string | number | null
  chq_keterangan:  string | null
}

interface BankAccountOption {
  value:          string
  label:          string
  group_nama:     string | null
  account_kode:   string | null
  account_no_rek: string | null
}

const CHQ_STATUS_BADGE: Record<string, string> = {
  'Unused':       'bg-gray-100 text-gray-600',
  'Issued':       'bg-blue-100 text-blue-700',
  'Cleared':      'bg-green-100 text-green-700',
  'Void':         'bg-red-100 text-red-600',
  'Stop Payment': 'bg-amber-100 text-amber-700',
}

const CHQ_STATUS_OPTS = [
  { value: '',             label: 'Semua Status' },
  { value: 'Unused',       label: 'Unused' },
  { value: 'Issued',       label: 'Issued' },
  { value: 'Cleared',      label: 'Cleared' },
  { value: 'Void',         label: 'Void' },
  { value: 'Stop Payment', label: 'Stop Payment' },
]

function today() { return new Date().toISOString().slice(0, 10) }

function fmtMoney(v: string | number | null | undefined): string {
  return (Number(v) || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const EMPTY_BOOK_FORM = {
  cb_no:         '',
  cb_prefix:     '',
  cb_start_no:   '',
  cb_end_no:     '',
  cb_tanggal:    today(),
  cb_keterangan: '',
}

const EMPTY_ISSUE_FORM = {
  chq_tanggal:     today(),
  chq_jatuh_tempo: '',
  chq_payee:       '',
  chq_amount:      '',
  chq_keterangan:  '',
  chq_akun_lawan:  '',
}

export default function ChequePage() {
  const { canCreate, canDelete, canShow } = usePagePerm()
  const { user } = useAuth()

  // Seluruh halaman selalu terkunci ke SATU rekening bank — buku cek & lembarnya
  // memang milik satu rekening, jadi tanpa ini semua daftar jadi ambigu.
  // Dropdown rekening difilter ke cabang user (admin lihat semua rekening,
  // sama pola dgn halaman finance lain) — supaya kasir/finance cabang tidak
  // melihat/pilih rekening cabang lain yang tidak relevan buat mereka.
  const [accountId, setAccountId]     = useState('')
  const [accountOpts, setAccountOpts] = useState<BankAccountOption[]>([])

  const [tab, setTab] = useState<'book' | 'sheet'>('book')

  // Buku cek
  const [books, setBooks]             = useState<ChequeBookRow[]>([])
  const [booksLoading, setBooksLoading] = useState(false)
  const [booksError, setBooksError]   = useState<string | null>(null)

  // Lembar cek
  const [sheets, setSheets]           = useState<ChequeRow[]>([])
  const [sheetTotal, setSheetTotal]   = useState(0)
  const [sheetPage, setSheetPage]     = useState(1)
  const [sheetLimit]                  = useState(25)
  const [sheetLoading, setSheetLoading] = useState(false)
  const [sheetError, setSheetError]   = useState<string | null>(null)
  const [filterBook, setFilterBook]   = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  // Outstanding summary
  const [outstanding, setOutstanding]           = useState<OutstandingRow[]>([])
  const [outstandingTotal, setOutstandingTotal] = useState(0)
  const [outstandingOpen, setOutstandingOpen]   = useState(false)

  // Buku cek — form baru
  const [bookFormOpen, setBookFormOpen]     = useState(false)
  const [bookForm, setBookForm]             = useState(EMPTY_BOOK_FORM)
  const [bookSaving, setBookSaving]         = useState(false)
  const [bookDeleteRow, setBookDeleteRow]   = useState<ChequeBookRow | null>(null)
  const [bookDeleting, setBookDeleting]     = useState(false)

  // Lembar cek — aksi
  const [issueRow, setIssueRow]     = useState<ChequeRow | null>(null)
  const [issueForm, setIssueForm]   = useState(EMPTY_ISSUE_FORM)
  const [issuing, setIssuing]       = useState(false)
  const [issueAkunOpts, setIssueAkunOpts] = useState<SelectSearchOption[]>([])
  const [clearRow, setClearRow]     = useState<ChequeRow | null>(null)
  const [clearing, setClearing]     = useState(false)
  // Satu dialog dipakai bersama Void & Stop Payment — keduanya butuh alasan wajib.
  const [reasonAction, setReasonAction] = useState<{ row: ChequeRow; kind: 'void' | 'stop' } | null>(null)
  const [reasonText, setReasonText]     = useState('')
  const [reasonSaving, setReasonSaving] = useState(false)

  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: ChequeRow } | null>(null)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<ChequeRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)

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
    // Admin (group 1) lihat semua rekening; user lain difilter ke cabang sendiri.
    const cabangParam = user.user_groupid === '1' ? '' : user.user_cabang
    apiFetch<{ success: boolean; results: BankAccountOption[] }>(
      `${API.bankAccountDropdown}?cabang=${encodeURIComponent(cabangParam)}`)
      .then((r) => { if (r.success) setAccountOpts(r.results ?? []) })
      .catch(() => {})
  }, [user])

  const fetchBooks = useCallback(async () => {
    if (!accountId) { setBooks([]); return }
    setBooksLoading(true)
    setBooksError(null)
    try {
      const r = await apiFetch<{ success: boolean; total: number; results: ChequeBookRow[] }>(
        API.chequeBookList, { method: 'POST', body: toFormBody({ account_id: accountId, start: '0', limit: '200' }) })
      if (!r.success) { setBooksError('Gagal memuat buku cek.'); setBooks([]) }
      else setBooks(r.results ?? [])
    } catch (e) {
      setBooksError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setBooksLoading(false)
    }
  }, [accountId])

  const fetchSheets = useCallback(async () => {
    if (!accountId) { setSheets([]); setSheetTotal(0); return }
    setSheetLoading(true)
    setSheetError(null)
    try {
      const body: Record<string, string> = {
        account_id: accountId,
        start: String((sheetPage - 1) * sheetLimit),
        limit: String(sheetLimit),
      }
      if (filterBook) body.book_id = filterBook
      if (filterStatus) body.status = filterStatus
      if (search) body.query = search
      if (sort) { body.sort_field = sort.field; body.sort_dir = sort.dir }
      const r = await apiFetch<{ success: boolean; total: number; results: ChequeRow[] }>(
        API.chequeList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setSheetError('Gagal memuat lembar cek.'); setSheets([]); setSheetTotal(0) }
      else { setSheets(r.results ?? []); setSheetTotal(r.total ?? 0) }
    } catch (e) {
      setSheetError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setSheetLoading(false)
    }
  }, [accountId, sheetPage, sheetLimit, filterBook, filterStatus, search, sort])

  const fetchOutstanding = useCallback(async () => {
    if (!accountId) { setOutstanding([]); setOutstandingTotal(0); return }
    try {
      const r = await apiFetch<{ success: boolean; results: OutstandingRow[]; total_outstanding: number }>(
        `${API.chequeOutstanding}?account_id=${encodeURIComponent(accountId)}`)
      if (r.success) { setOutstanding(r.results ?? []); setOutstandingTotal(Number(r.total_outstanding) || 0) }
    } catch { /* summary opsional — kegagalan tidak memblokir halaman */ }
  }, [accountId])

  useEffect(() => { fetchBooks() }, [fetchBooks])
  useEffect(() => { fetchSheets() }, [fetchSheets])
  useEffect(() => { fetchOutstanding() }, [fetchOutstanding])

  // Ganti rekening → filter buku lama tidak lagi relevan.
  useEffect(() => { setFilterBook(''); setSheetPage(1) }, [accountId])

  function refreshAll() { fetchBooks(); fetchSheets(); fetchOutstanding() }

  function handleSearch() { setSearch(searchInput); setSheetPage(1) }
  function handleReset() {
    setSearchInput(''); setSearch(''); setFilterBook(''); setFilterStatus(''); setSort(null); setSheetPage(1)
  }

  function accountLabel(o: BankAccountOption) {
    return o.group_nama ? `${o.group_nama} — ${o.label}` : o.label
  }

  // ── Buku cek ────────────────────────────────────────────────────────────────

  function openBookAdd() {
    if (!accountId) { toast.error('Pilih rekening bank terlebih dahulu.'); return }
    setBookForm({ ...EMPTY_BOOK_FORM, cb_tanggal: today() })
    setBookFormOpen(true)
  }

  const bookSheetCount = (() => {
    const s = Number(bookForm.cb_start_no) || 0
    const e = Number(bookForm.cb_end_no) || 0
    if (s <= 0 || e <= 0 || e < s) return 0
    return e - s + 1
  })()

  async function handleBookSave() {
    if (!accountId)            { toast.error('Rekening wajib dipilih.'); return }
    if (!bookForm.cb_no.trim()) { toast.error('No. buku cek wajib diisi.'); return }
    const s = Number(bookForm.cb_start_no) || 0
    const e = Number(bookForm.cb_end_no) || 0
    if (s <= 0 || e <= 0)      { toast.error('Nomor awal & akhir wajib diisi.'); return }
    if (e < s)                 { toast.error('Nomor akhir tidak boleh lebih kecil dari nomor awal.'); return }
    if (e - s + 1 > 1000)      { toast.error('Rentang terlalu besar (maks. 1000 lembar per buku).'); return }

    setBookSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.chequeBookSave, {
        method: 'POST',
        body: toFormBody({
          cb_account_id: accountId,
          cb_no:         bookForm.cb_no.trim(),
          cb_prefix:     bookForm.cb_prefix.trim(),
          cb_start_no:   String(s),
          cb_end_no:     String(e),
          cb_tanggal:    bookForm.cb_tanggal,
          cb_keterangan: bookForm.cb_keterangan.trim(),
        }),
      })
      if (r.success) { toast.success(r.message); setBookFormOpen(false); refreshAll() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal menyimpan buku cek.')
    } finally {
      setBookSaving(false)
    }
  }

  async function handleBookDelete() {
    if (!bookDeleteRow) return
    setBookDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.chequeBookDelete, {
        method: 'POST', body: toFormBody({ cb_id: bookDeleteRow.cb_id }),
      })
      if (r.success) { toast.success(r.message); setBookDeleteRow(null); refreshAll() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal menghapus buku cek.')
    } finally {
      setBookDeleting(false)
    }
  }

  // ── Lembar cek ──────────────────────────────────────────────────────────────

  function openIssue(row: ChequeRow) {
    setIssueRow(row)
    setIssueForm({ ...EMPTY_ISSUE_FORM, chq_tanggal: today() })
    setIssueAkunOpts([])
    setCtxMenu(null)
  }

  const searchIssueAkun = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: { value: string; akun_kode: string; label: string }[] }>(
      `${API.bankAccountAkunSearch}?query=${encodeURIComponent(q)}`)
      .then(r => { if (r.success) setIssueAkunOpts(r.results.map(a => ({ value: a.akun_kode, label: `${a.akun_kode} — ${a.label}` }))) })
      .catch(() => {})
  }, [])

  async function handleIssue() {
    if (!issueRow) return
    if (!issueForm.chq_tanggal)      { toast.error('Tanggal cek wajib diisi.'); return }
    if (!issueForm.chq_payee.trim()) { toast.error('Penerima (payee) wajib diisi.'); return }
    const amount = Number(issueForm.chq_amount) || 0
    if (amount <= 0)                 { toast.error('Nominal cek harus lebih besar dari 0.'); return }
    if (!issueForm.chq_akun_lawan)   { toast.error('Akun lawan wajib dipilih.'); return }

    setIssuing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.chequeIssue, {
        method: 'POST',
        body: toFormBody({
          chq_id:          issueRow.chq_id,
          chq_tanggal:     issueForm.chq_tanggal,
          chq_jatuh_tempo: issueForm.chq_jatuh_tempo,
          chq_payee:       issueForm.chq_payee.trim(),
          chq_amount:      String(amount),
          chq_keterangan:  issueForm.chq_keterangan.trim(),
          chq_akun_lawan:  issueForm.chq_akun_lawan,
        }),
      })
      if (r.success) { toast.success(r.message); setIssueRow(null); refreshAll() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal menerbitkan cek.')
    } finally {
      setIssuing(false)
    }
  }

  async function handleClear() {
    if (!clearRow) return
    setClearing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.chequeClear, {
        method: 'POST', body: toFormBody({ chq_id: clearRow.chq_id }),
      })
      if (r.success) { toast.success(r.message); setClearRow(null); refreshAll() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal menandai cek cair.')
    } finally {
      setClearing(false)
    }
  }

  async function handleReasonAction() {
    if (!reasonAction) return
    if (!reasonText.trim()) { toast.error('Alasan wajib diisi.'); return }
    setReasonSaving(true)
    try {
      const endpoint = reasonAction.kind === 'void' ? API.chequeVoid : API.chequeStopPayment
      const r = await apiFetch<{ success: boolean; message: string }>(endpoint, {
        method: 'POST', body: toFormBody({ chq_id: reasonAction.row.chq_id, reason: reasonText.trim() }),
      })
      if (r.success) { toast.success(r.message); setReasonAction(null); setReasonText(''); refreshAll() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal memproses lembar cek.')
    } finally {
      setReasonSaving(false)
    }
  }

  const selectedAccount = accountOpts.find((o) => o.value === accountId)

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Cheque Management' }]}
        title="Cheque Management"
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2">
            <span className="hidden sm:inline">Rekening :</span>
            <div className="w-[240px] sm:w-[280px]">
              <SmallSelect
                value={accountId}
                onChange={setAccountId}
                options={accountOpts.map((o) => ({ value: o.value, label: accountLabel(o), sublabel: o.account_no_rek ?? undefined }))}
                placeholder="— Pilih rekening bank —"
              />
            </div>
          </div>
        }
      />

      {!accountId ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <BookOpen className="w-8 h-8 text-gray-300 mx-auto mb-2" />
            <p className="text-theme-sm text-gray-400">Pilih rekening bank terlebih dahulu untuk melihat buku & lembar cek.</p>
          </div>
        </div>
      ) : (
        <>
          {/* Ringkasan outstanding — cek Issued yang belum cair. */}
          <div className="mb-2 flex items-center gap-3 rounded-md border border-blue-200 bg-blue-50 px-3 py-2">
            <div className="flex items-baseline gap-2 flex-shrink-0">
              <span className="text-xs font-semibold text-blue-800">Cek Outstanding</span>
              <span className="text-[13px] font-semibold text-blue-900 tabular-nums">{outstanding.length} lembar</span>
              <span className="text-blue-300">·</span>
              <span className="text-[13px] font-semibold text-blue-900 font-google-sans tabular-nums">{fmtMoney(outstandingTotal)}</span>
            </div>
            <p className="text-[11px] text-blue-700 min-w-0 flex-1 truncate">
              Cek sudah diterbitkan tapi belum cair — inilah yang menjelaskan selisih saldo buku vs rekening koran saat rekonsiliasi.
            </p>
            {outstanding.length > 0 && (
              <button type="button" onClick={() => setOutstandingOpen(true)}
                className="text-[11px] font-medium text-blue-700 hover:underline flex-shrink-0">
                Lihat daftar
              </button>
            )}
          </div>

          {/* Tabs */}
          <div className="flex items-center gap-1 border-b border-gray-300">
            <button type="button" onClick={() => setTab('book')}
              className={cn('flex items-center gap-1.5 px-3 py-2 text-theme-sm border-b-2 -mb-px transition-colors',
                tab === 'book' ? 'border-brand-500 text-brand-600 font-medium' : 'border-transparent text-gray-500 hover:text-gray-700')}>
              <BookOpen className="w-3.5 h-3.5" /> Buku Cek
              <span className="text-[10px] text-gray-400">({books.length})</span>
            </button>
            <button type="button" onClick={() => setTab('sheet')}
              className={cn('flex items-center gap-1.5 px-3 py-2 text-theme-sm border-b-2 -mb-px transition-colors',
                tab === 'sheet' ? 'border-brand-500 text-brand-600 font-medium' : 'border-transparent text-gray-500 hover:text-gray-700')}>
              <FileText className="w-3.5 h-3.5" /> Lembar Cek
              <span className="text-[10px] text-gray-400">({sheetTotal})</span>
            </button>
          </div>

          {tab === 'book' ? (
            <>
              <Toolbar className="border-gray-300">
                {canCreate && (
                  <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openBookAdd} style={{ zoom: '90%' }}>
                    Buku Cek Baru
                  </Button>
                )}
                <ToolbarDivider />
                <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={refreshAll}>
                  <span className="hidden sm:inline">Refresh</span>
                </ToolbarGhostButton>
                <ToolbarDivider />
                <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
                  <span className="hidden sm:inline">Audit Trail</span>
                </ToolbarGhostButton>
              </Toolbar>

              <div className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
                <DataTable<ChequeBookRow>
                  className="border-t-0"
                  rowHeight={TABLE_ROW_HEIGHT}
                  fontSize={TABLE_FONT_SIZE}
                  loading={booksLoading}
                  error={booksError}
                  data={books}
                  rowKey={(r) => r.cb_id}
                  columns={[
                    {
                      key: 'cb_no', header: 'No. Buku', className: 'w-[150px]',
                      cell: (r) => <span className="font-mono font-medium text-gray-800">{r.cb_no}</span>,
                    },
                    {
                      key: 'cb_prefix', header: 'Prefix', className: 'w-[90px]',
                      cell: (r) => <span className="font-mono text-gray-600">{r.cb_prefix || '-'}</span>,
                    },
                    {
                      key: '_range', header: 'Rentang Nomor', className: 'w-[180px]',
                      cell: (r) => (
                        <span className="font-mono text-gray-700">
                          {r.cb_prefix ?? ''}{r.cb_start_no} <span className="text-gray-400">s/d</span> {r.cb_prefix ?? ''}{r.cb_end_no}
                        </span>
                      ),
                    },
                    {
                      key: 'cb_tanggal', header: 'Tanggal', className: 'w-[100px]',
                      cell: (r) => <span className="text-gray-700">{r.cb_tanggal ? formatDate(r.cb_tanggal) : '-'}</span>,
                    },
                    {
                      key: 'total_lembar', header: 'Total Lembar', align: 'right', className: 'w-[110px]',
                      cell: (r) => <span className="tabular-nums text-gray-700">{Number(r.total_lembar) || 0}</span>,
                    },
                    {
                      key: 'sisa_lembar', header: 'Sisa (Unused)', align: 'right', className: 'w-[120px]',
                      cell: (r) => {
                        const sisa = Number(r.sisa_lembar) || 0
                        return <span className={cn('tabular-nums font-medium', sisa === 0 ? 'text-gray-400' : 'text-green-700')}>{sisa}</span>
                      },
                    },
                    {
                      key: 'cb_keterangan', header: 'Keterangan',
                      cell: (r) => <span className="text-gray-500 truncate">{r.cb_keterangan || '-'}</span>,
                    },
                    {
                      key: '_act', header: '', className: 'w-[80px]', align: 'center',
                      cell: (r) => (
                        <div className="flex items-center gap-1 justify-center">
                          <button type="button" title="Lihat lembar buku ini"
                            onClick={() => { setFilterBook(r.cb_id); setSheetPage(1); setTab('sheet') }}
                            className="p-1 rounded hover:bg-gray-200 text-gray-500">
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          {canDelete && (
                            <button type="button" title="Hapus buku cek"
                              onClick={() => setBookDeleteRow(r)}
                              className="p-1 rounded hover:bg-red-100 text-red-500">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ),
                    },
                  ]}
                />
              </div>
            </>
          ) : (
            <>
              <Toolbar className="border-gray-300">
                <div style={{ zoom: '90%' }} className="w-[200px]">
                  <SmallSelect
                    value={filterBook}
                    onChange={(v) => { setFilterBook(v); setSheetPage(1) }}
                    options={books.map((b) => ({ value: b.cb_id, label: `Buku ${b.cb_no}` }))}
                    placeholder="— Semua Buku —"
                  />
                </div>

                <select
                  value={filterStatus}
                  onChange={(e) => { setFilterStatus(e.target.value); setSheetPage(1) }}
                  style={{ zoom: '90%' }}
                  className="h-8 px-2 border border-gray-300 rounded text-[12px] bg-white text-gray-700 outline-none hover:border-brand-400 focus:border-brand-400"
                >
                  {CHQ_STATUS_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>

                <ToolbarDivider />

                <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari no. cek / payee / keterangan..." />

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
                <DataTable<ChequeRow>
                  className="border-t-0"
                  rowHeight={TABLE_ROW_HEIGHT}
                  fontSize={TABLE_FONT_SIZE}
                  loading={sheetLoading}
                  error={sheetError}
                  data={sheets}
                  rowKey={(r) => r.chq_id}
                  onRowContextMenu={(e, row) => {
                    e.preventDefault()
                    const menuW = 190, menuH = 150
                    const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
                    const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
                    setCtxMenu({ x, y, row })
                  }}
                  rowClassName={(r) => ctxMenu && ctxMenu.row.chq_id === r.chq_id ? '!bg-blue-100 hover:!bg-blue-100' : undefined}
                  sort={sort}
                  onSortChange={(s) => { setSort(s); setSheetPage(1) }}
                  externallySorted
                  columns={[
                    {
                      key: 'chq_nomor', header: 'No. Cek', className: 'w-[140px]', sortable: true,
                      cell: (r) => <span className="font-mono font-medium text-gray-800">{r.chq_nomor}</span>,
                    },
                    {
                      key: 'cb_no', header: 'Buku', className: 'w-[110px]', sortable: true,
                      cell: (r) => <span className="font-mono text-gray-500">{r.cb_no || '-'}</span>,
                    },
                    {
                      key: 'chq_status', header: 'Status', align: 'center', className: 'w-[110px]', sortable: true,
                      cell: (r) => (
                        <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', CHQ_STATUS_BADGE[r.chq_status] ?? 'bg-gray-100 text-gray-600')}>
                          {r.chq_status}
                        </span>
                      ),
                    },
                    {
                      key: 'chq_tanggal', header: 'Tanggal', className: 'w-[95px]', sortable: true,
                      cell: (r) => <span className="text-gray-700">{r.chq_tanggal ? formatDate(r.chq_tanggal) : '-'}</span>,
                    },
                    {
                      key: 'chq_jatuh_tempo', header: 'Jatuh Tempo', className: 'w-[105px]', sortable: true,
                      cell: (r) => <span className="text-gray-700">{r.chq_jatuh_tempo ? formatDate(r.chq_jatuh_tempo) : '-'}</span>,
                    },
                    {
                      key: 'chq_payee', header: 'Penerima (Payee)', sortable: true,
                      cell: (r) => <span className="text-gray-700 truncate">{r.chq_payee || '-'}</span>,
                    },
                    {
                      key: 'chq_amount', header: 'Nominal', align: 'right', className: 'w-[130px]', sortable: true,
                      cell: (r) => (
                        <span className={cn('font-google-sans tabular-nums', r.chq_amount ? 'text-gray-800' : 'text-gray-300')}>
                          {fmtMoney(r.chq_amount)}
                        </span>
                      ),
                    },
                    {
                      key: 'chq_keterangan', header: 'Keterangan', className: 'w-[180px]', sortable: true,
                      cell: (r) => (
                        <span className="text-gray-500 truncate" title={r.chq_void_reason ?? r.chq_keterangan ?? undefined}>
                          {r.chq_void_reason || r.chq_keterangan || '-'}
                        </span>
                      ),
                    },
                  ]}
                />
              </div>

              <Pagination page={sheetPage} total={sheetTotal} limit={sheetLimit} loading={sheetLoading}
                onPageChange={setSheetPage} onRefresh={fetchSheets} />
            </>
          )}
        </>
      )}

      {/* Context menu lembar cek — aksi mengikuti status. */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[190px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
              onClick={() => { setAuditRow(ctxMenu.row); setAuditOpen(true); setCtxMenu(null) }}>
              <History className="w-3.5 h-3.5 text-gray-500" /> Riwayat
            </button>

            {ctxMenu.row.chq_status === 'Unused' && (
              <>
                {canCreate && (
                  <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 text-blue-700 text-left"
                    onClick={() => openIssue(ctxMenu.row)}>
                    <Send className="w-3.5 h-3.5" /> Terbitkan
                  </button>
                )}
                {canShow && (
                  <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
                    onClick={() => { setReasonAction({ row: ctxMenu.row, kind: 'void' }); setReasonText(''); setCtxMenu(null) }}>
                    <Ban className="w-3.5 h-3.5" /> Void
                  </button>
                )}
              </>
            )}

            {ctxMenu.row.chq_status === 'Issued' && canShow && (
              <>
                <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-green-50 text-green-700 text-left"
                  onClick={() => { setClearRow(ctxMenu.row); setCtxMenu(null) }}>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Tandai Cair
                </button>
                <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-amber-50 text-amber-700 text-left"
                  onClick={() => { setReasonAction({ row: ctxMenu.row, kind: 'stop' }); setReasonText(''); setCtxMenu(null) }}>
                  <OctagonMinus className="w-3.5 h-3.5" /> Stop Payment
                </button>
                <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
                  onClick={() => { setReasonAction({ row: ctxMenu.row, kind: 'void' }); setReasonText(''); setCtxMenu(null) }}>
                  <Ban className="w-3.5 h-3.5" /> Void
                </button>
              </>
            )}

            {['Cleared', 'Void', 'Stop Payment'].includes(ctxMenu.row.chq_status) && (
              <div className="px-3 py-1.5 text-[11px] text-gray-400">Status final — tidak ada aksi.</div>
            )}
          </div>
        </>
      )}

      {/* Buku Cek Baru */}
      <Modal
        open={bookFormOpen}
        onClose={() => setBookFormOpen(false)}
        title="Buku Cek Baru"
        width={480}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setBookFormOpen(false)} disabled={bookSaving}>Batal</Button>
            <Button variant="primary" size="sm" onClick={handleBookSave} disabled={bookSaving || !canCreate}>
              {bookSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Rekening</label>
            <Input value={selectedAccount ? accountLabel(selectedAccount) : ''} disabled readOnly />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">No. Buku <span className="text-red-500">*</span></label>
              <Input value={bookForm.cb_no} onChange={(e) => setBookForm((f) => ({ ...f, cb_no: e.target.value }))} placeholder="Contoh: BK-001" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Prefix</label>
              <Input value={bookForm.cb_prefix} onChange={(e) => setBookForm((f) => ({ ...f, cb_prefix: e.target.value }))} placeholder="Opsional — mis. CQ" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nomor Awal <span className="text-red-500">*</span></label>
              <Input type="number" min={1} value={bookForm.cb_start_no}
                onChange={(e) => setBookForm((f) => ({ ...f, cb_start_no: e.target.value }))} className="text-right" placeholder="1" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nomor Akhir <span className="text-red-500">*</span></label>
              <Input type="number" min={1} value={bookForm.cb_end_no}
                onChange={(e) => setBookForm((f) => ({ ...f, cb_end_no: e.target.value }))} className="text-right" placeholder="25" />
            </div>
          </div>

          <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
            Menyimpan buku akan langsung membuat <span className="font-semibold">satu baris lembar cek per nomor</span> dalam rentang di atas.
            Maksimal 1000 lembar per buku.
            {bookSheetCount > 0 && (
              <span className="block mt-1 font-semibold">Akan dibuat {bookSheetCount} lembar.</span>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal</label>
            <DatePicker value={bookForm.cb_tanggal} onChange={(v) => setBookForm((f) => ({ ...f, cb_tanggal: v }))} />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <Input value={bookForm.cb_keterangan} onChange={(e) => setBookForm((f) => ({ ...f, cb_keterangan: e.target.value }))} placeholder="Opsional" />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!bookDeleteRow}
        onClose={() => setBookDeleteRow(null)}
        onConfirm={handleBookDelete}
        title="Hapus Buku Cek"
        message={bookDeleteRow
          ? `Hapus buku cek ${bookDeleteRow.cb_no} beserta ${Number(bookDeleteRow.total_lembar) || 0} lembarnya? Hanya bisa bila belum ada lembar terpakai.`
          : ''}
        confirmText="Hapus"
        variant="danger"
        loading={bookDeleting}
      />

      {/* Terbitkan cek */}
      <Modal
        open={!!issueRow}
        onClose={() => setIssueRow(null)}
        title={`Terbitkan Cek ${issueRow?.chq_nomor ?? ''}`}
        width={460}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setIssueRow(null)} disabled={issuing}>Batal</Button>
            <Button variant="primary" size="sm" onClick={handleIssue} disabled={issuing}>
              {issuing ? 'Memproses...' : 'Terbitkan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal Cek <span className="text-red-500">*</span></label>
              <DatePicker value={issueForm.chq_tanggal} onChange={(v) => setIssueForm((f) => ({ ...f, chq_tanggal: v }))} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Jatuh Tempo</label>
              <DatePicker value={issueForm.chq_jatuh_tempo} onChange={(v) => setIssueForm((f) => ({ ...f, chq_jatuh_tempo: v }))} placeholder="Opsional" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Penerima (Payee) <span className="text-red-500">*</span></label>
            <Input value={issueForm.chq_payee} onChange={(e) => setIssueForm((f) => ({ ...f, chq_payee: e.target.value }))} placeholder="Nama penerima cek" />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Nominal <span className="text-red-500">*</span></label>
            <Input type="number" min={0} step="0.01" value={issueForm.chq_amount}
              onChange={(e) => setIssueForm((f) => ({ ...f, chq_amount: e.target.value }))} className="text-right" placeholder="0" />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Akun Lawan <span className="text-red-500">*</span></label>
            <SelectSearch
              value={issueForm.chq_akun_lawan}
              options={issueAkunOpts}
              onChange={(v) => setIssueForm((f) => ({ ...f, chq_akun_lawan: v }))}
              onSearch={searchIssueAkun}
              placeholder="Cari kode / nama akun..."
              searchPlaceholder="Ketik kode / nama akun..."
            />
            <p className="mt-1 text-[11px] text-gray-400">Akun buku besar yg didebit saat cek ini diterbitkan (mis. Accounts Payable, Beban).</p>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <Input value={issueForm.chq_keterangan} onChange={(e) => setIssueForm((f) => ({ ...f, chq_keterangan: e.target.value }))} placeholder="Opsional" />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!clearRow}
        onClose={() => setClearRow(null)}
        onConfirm={handleClear}
        title="Tandai Cek Cair"
        message={clearRow
          ? `Tandai cek ${clearRow.chq_nomor} (${fmtMoney(clearRow.chq_amount)}) sebagai sudah cair? Cek ini tidak lagi dihitung sebagai outstanding.`
          : ''}
        confirmText="Tandai Cair"
        loading={clearing}
      />

      {/* Void / Stop Payment — sama-sama butuh alasan wajib. */}
      <Modal
        open={!!reasonAction}
        onClose={() => { setReasonAction(null); setReasonText('') }}
        title={reasonAction?.kind === 'void' ? 'Void Lembar Cek' : 'Stop Payment Cek'}
        width={440}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => { setReasonAction(null); setReasonText('') }} disabled={reasonSaving}>Batal</Button>
            <Button variant="danger" size="sm" onClick={handleReasonAction} disabled={reasonSaving || !reasonText.trim()}>
              {reasonSaving ? 'Memproses...' : reasonAction?.kind === 'void' ? 'Void' : 'Stop Payment'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <p className="text-theme-sm text-gray-600">
            Cek <span className="font-mono font-medium text-gray-800">{reasonAction?.row.chq_nomor}</span>
            {reasonAction?.kind === 'void'
              ? ' akan dibatalkan dan tidak dapat dipakai lagi.'
              : ' akan diblokir pencairannya di bank.'}
          </p>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Alasan {reasonAction?.kind === 'void' ? 'Pembatalan' : 'Stop Payment'} <span className="text-red-500">*</span>
            </label>
            <textarea
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              rows={3}
              placeholder="Jelaskan alasannya..."
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-theme-sm text-gray-700 outline-none resize-none hover:border-brand-400 focus:border-brand-400"
            />
          </div>
        </div>
      </Modal>

      {/* Daftar cek outstanding */}
      <Modal
        open={outstandingOpen}
        onClose={() => setOutstandingOpen(false)}
        title="Cek Outstanding (Belum Cair)"
        width={720}
        centered
        footer={
          <div className="flex justify-between items-center px-5 py-3">
            <span className="text-theme-sm text-gray-600">
              Total <span className="font-semibold text-gray-800 font-google-sans tabular-nums">{fmtMoney(outstandingTotal)}</span>
              <span className="text-gray-400"> · {outstanding.length} lembar</span>
            </span>
            <Button variant="ghost" size="sm" onClick={() => setOutstandingOpen(false)}>Tutup</Button>
          </div>
        }
      >
        <div className="max-h-[420px] overflow-y-auto scrollbar-thin">
          {outstanding.length === 0 ? (
            <div className="px-5 py-8 text-center text-theme-sm text-gray-400">Tidak ada cek outstanding.</div>
          ) : (
            <table className="w-full text-theme-sm">
              <thead className="sticky top-0 bg-gray-50 border-b border-gray-200">
                <tr className="text-left text-gray-500">
                  <th className="px-4 py-2 font-medium">No. Cek</th>
                  <th className="px-4 py-2 font-medium">Tanggal</th>
                  <th className="px-4 py-2 font-medium">Jatuh Tempo</th>
                  <th className="px-4 py-2 font-medium">Penerima</th>
                  <th className="px-4 py-2 font-medium text-right">Nominal</th>
                </tr>
              </thead>
              <tbody>
                {outstanding.map((o) => (
                  <tr key={o.chq_id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-4 py-2 font-mono text-gray-700">{o.chq_nomor}</td>
                    <td className="px-4 py-2 text-gray-600">{o.chq_tanggal ? formatDate(o.chq_tanggal) : '-'}</td>
                    <td className="px-4 py-2 text-gray-600">{o.chq_jatuh_tempo ? formatDate(o.chq_jatuh_tempo) : '-'}</td>
                    <td className="px-4 py-2 text-gray-700">{o.chq_payee || '-'}</td>
                    <td className="px-4 py-2 text-right font-google-sans tabular-nums text-gray-800">{fmtMoney(o.chq_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Modal>

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Lembar Cek"
          refLabel={auditRow.chq_nomor}
          endpoint={`${API.chequeAuditTrail}?nomor=${encodeURIComponent(auditRow.chq_nomor)}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="Cheque" />
    </div>
  )
}
