import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  ArrowLeft, RefreshCw, Search, ArrowLeftRight, Wallet, ClipboardCheck,
  Plus, Trash2, CheckCircle2, Save, ChevronLeft, CheckCircle, AlertTriangle,
  Undo2, Printer, FileSpreadsheet,
} from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import { PageHeader } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DatePicker } from '@/components/ui/date-picker'
import { SmallSelect } from '@/components/ui/small-select'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { usePermissions } from '@/context/PermissionContext'
import BankStatementTab from './BankStatementTab'
import { fetchAndPrintReconciliation } from './bank-recon-print'
import { fetchAndPrintStatement } from './bank-statement-print'

// ─── BankAccountDetailPage ─────────────────────────────────────────────────
// Halaman detail 1 Bank Account, 4 tab: Transactions | Balance | Reconciliation
// | Bank Statement (ala AX/D365). Route query-param: ?account_id=X&tab=Y —
// pola sama dgn MovementDetailPage supaya bisa di-bookmark/refresh.
//
// Tidak ada endpoint "get by id" khusus — account diambil sbg efek samping
// dari panggilan bank-account-ledger/balance (dipanggil selalu utk tab
// Balance & sbg sumber header), jadi tidak perlu request tambahan.

type TabKey = 'transactions' | 'balance' | 'reconciliation' | 'statement'

interface AccountInfo {
  account_id: string
  account_kode: string
  account_nama: string
  account_akun_kode: string | null
  account_cabang: string | null
}

interface LedgerRow {
  buku_id: number
  buku_tanggal: string
  buku_ref: string | null
  buku_ref2: string | null
  buku_keterangan: string | null
  buku_debet: number | string
  buku_kredit: number | string
  buku_jenis: string | null
  buku_cabang: string | null
  running_balance: number
  is_cleared: 'Y' | 'N'
}

interface BalanceData {
  opening: number
  debit: number
  kredit: number
  closing: number
  gl_balance: number
  cleared_balance: number
  last_statement_balance: number
  last_statement_date: string | null
}

interface ReconRow {
  recon_id: number
  recon_no: string
  recon_statement_date: string
  recon_statement_balance: number
  recon_gl_balance_snapshot: number | null
  recon_cleared_balance: number | null
  recon_difference: number | null
  recon_status: 'Draft' | 'Completed' | 'Reversed'
  recon_creator: string | null
  recon_date_create: string | null
  recon_posted_by: string | null
  recon_posted_at: string | null
  recon_reversed_by?: string | null
  recon_reversed_at?: string | null
  recon_reverse_reason?: string | null
}

interface AdjustmentRow {
  adj_id: number
  adj_recon_id: number
  adj_tanggal: string
  adj_tipe: string
  adj_akun_kode: string
  adj_amount: number | string
  adj_keterangan: string | null
  adj_buku_id_bank: number | null
  adj_buku_id_lawan: number | null
  adj_created_by: string | null
  adj_created_at: string | null
  akun_nama: string | null
}

interface WorksheetRow {
  buku_id: number
  buku_tanggal: string
  buku_ref: string | null
  buku_ref2: string | null
  buku_keterangan: string | null
  buku_debet: number | string
  buku_kredit: number | string
  buku_jenis: string | null
  already_matched: 'Y' | 'N'
}

function fmtRp(v: number | string | null | undefined): string {
  const n = Number(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function defaultDateRange(): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` }
}
function todayStr(): string {
  return defaultDateRange().to
}

const RECON_STATUS_BADGE: Record<string, string> = {
  Draft: 'bg-amber-100 text-amber-700',
  Completed: 'bg-green-100 text-green-700',
  Reversed: 'bg-slate-200 text-slate-600',
}

const ADJ_TIPE_OPTS = [
  { value: 'Bank Fee', label: 'Bank Fee' },
  { value: 'Interest Income', label: 'Interest Income' },
  { value: 'Correction', label: 'Correction' },
  { value: 'Other', label: 'Other' },
]

export default function BankAccountDetailPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const accountId = searchParams.get('account_id') ?? ''
  const { canDo } = usePermissions()
  const canCreate = canDo('/finance/bank-accounts', 'C')
  const canDelete = canDo('/finance/bank-accounts', 'D')
  const canUpdate = canDo('/finance/bank-accounts', 'U')

  const tabParam = searchParams.get('tab')
  const [tab, setTab] = useState<TabKey>(
    tabParam === 'balance' || tabParam === 'reconciliation' || tabParam === 'statement' ? tabParam : 'transactions')

  const [account, setAccount] = useState<AccountInfo | null>(null)
  const [accountLoading, setAccountLoading] = useState(false)

  const thCls = 'text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white'

  function goBack() {
    navigate('/finance/bank-accounts')
  }

  function selectTab(next: TabKey) {
    setTab(next)
    navigate(`/finance/bank-accounts/detail?account_id=${accountId}&tab=${next}`, { replace: true })
  }

  // ── Tab: Transactions ──
  const initRange = defaultDateRange()
  const [txDateFrom, setTxDateFrom] = useState(initRange.from)
  const [txDateTo, setTxDateTo]     = useState(initRange.to)
  const [txSearchInput, setTxSearchInput] = useState('')
  const [txSearch, setTxSearch]           = useState('')
  const [txLoading, setTxLoading] = useState(false)
  const [txError, setTxError]     = useState<string | null>(null)
  const [txRows, setTxRows]       = useState<LedgerRow[]>([])
  const [txOpening, setTxOpening] = useState(0)
  const [txTotalDebet, setTxTotalDebet]   = useState(0)
  const [txTotalKredit, setTxTotalKredit] = useState(0)
  const [txLoaded, setTxLoaded] = useState(false)

  const loadTransactions = useCallback(async () => {
    if (!accountId) return
    if (!txDateFrom || !txDateTo) { setTxError('Tanggal dari & sampai wajib diisi.'); return }
    setTxLoading(true); setTxError(null)
    try {
      const body: Record<string, string> = { account_id: accountId, date_from: txDateFrom, date_to: txDateTo }
      if (txSearch) body.query = txSearch
      const r = await apiFetch<{
        success: boolean; account: AccountInfo; results: LedgerRow[]
        opening_balance: number; total_debet: number; total_kredit: number; message?: string
      }>(API.bankAccountLedgerTransactions, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setTxError(r.message || 'Gagal memuat transaksi.'); setTxRows([]); return }
      setAccount(r.account)
      setTxRows(r.results ?? [])
      setTxOpening(r.opening_balance ?? 0)
      setTxTotalDebet(r.total_debet ?? 0)
      setTxTotalKredit(r.total_kredit ?? 0)
      setTxLoaded(true)
    } catch {
      setTxError('Tidak dapat terhubung ke server.')
    } finally {
      setTxLoading(false)
    }
  }, [accountId, txDateFrom, txDateTo, txSearch])

  function handleTxSearch() { setTxSearch(txSearchInput) }
  function handleTxReset() {
    const r = defaultDateRange()
    setTxDateFrom(r.from); setTxDateTo(r.to)
    setTxSearchInput(''); setTxSearch('')
  }
  useEffect(() => { if (txLoaded || tab === 'transactions') loadTransactions() }, [loadTransactions]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Tab: Balance ──
  const [balDateFrom, setBalDateFrom] = useState(initRange.from)
  const [balDateTo, setBalDateTo]     = useState(initRange.to)
  const [balLoading, setBalLoading] = useState(false)
  const [balError, setBalError]     = useState<string | null>(null)
  const [balance, setBalance]       = useState<BalanceData | null>(null)
  const [balLoaded, setBalLoaded]   = useState(false)

  const loadBalance = useCallback(async () => {
    if (!accountId) return
    if (!balDateFrom || !balDateTo) { setBalError('Tanggal dari & sampai wajib diisi.'); return }
    setBalLoading(true); setBalError(null)
    try {
      const r = await apiFetch<{ success: boolean; account: AccountInfo; message?: string } & BalanceData>(
        API.bankAccountLedgerBalance, { method: 'POST', body: toFormBody({ account_id: accountId, date_from: balDateFrom, date_to: balDateTo }) })
      if (!r.success) { setBalError(r.message || 'Gagal memuat saldo.'); return }
      setAccount(r.account)
      setBalance({
        opening: r.opening, debit: r.debit, kredit: r.kredit, closing: r.closing,
        gl_balance: r.gl_balance, cleared_balance: r.cleared_balance,
        last_statement_balance: r.last_statement_balance, last_statement_date: r.last_statement_date,
      })
      setBalLoaded(true)
    } catch {
      setBalError('Tidak dapat terhubung ke server.')
    } finally {
      setBalLoading(false)
    }
  }, [accountId, balDateFrom, balDateTo])

  useEffect(() => { if (balLoaded || tab === 'balance') loadBalance() }, [loadBalance]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Account header info — jalankan sekali di awal (balance jg dipakai sbg
  // sumber account_nama/kode utk PageHeader, terlepas dari tab mana yg aktif). ──
  useEffect(() => {
    if (!accountId || account) return
    setAccountLoading(true)
    apiFetch<{ success: boolean; account: AccountInfo }>(
      API.bankAccountLedgerBalance, { method: 'POST', body: toFormBody({ account_id: accountId, date_from: initRange.from, date_to: initRange.to }) })
      .then(r => { if (r.success) setAccount(r.account) })
      .catch(() => {})
      .finally(() => setAccountLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId])

  // ── Tab: Reconciliation — daftar / worksheet ──
  const [reconView, setReconView] = useState<'list' | 'worksheet'>('list')
  const [reconRows, setReconRows] = useState<ReconRow[]>([])
  const [reconTotal, setReconTotal] = useState(0)
  const [reconLoading, setReconLoading] = useState(false)
  const [reconLoaded, setReconLoaded] = useState(false)

  const loadReconList = useCallback(async () => {
    if (!accountId) return
    setReconLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; total: number; results: ReconRow[] }>(
        API.bankReconciliationList, { method: 'POST', body: toFormBody({ account_id: accountId, start: '0', limit: '100' }) })
      if (r.success) { setReconRows(r.results ?? []); setReconTotal(r.total ?? 0) }
      setReconLoaded(true)
    } catch {
      toast.error('Gagal memuat riwayat reconciliation.')
    } finally {
      setReconLoading(false)
    }
  }, [accountId])

  useEffect(() => { if (reconLoaded || tab === 'reconciliation') loadReconList() }, [loadReconList]) // eslint-disable-line react-hooks/exhaustive-deps

  const [reconDeleteConfirm, setReconDeleteConfirm] = useState(false)
  const [reconDeleteId, setReconDeleteId] = useState<number | null>(null)
  const [reconDeleting, setReconDeleting] = useState(false)

  function promptReconDelete(id: number) { setReconDeleteId(id); setReconDeleteConfirm(true) }

  // ── Reverse Completed reconciliation (C9) ──
  const [reconReverseId, setReconReverseId] = useState<number | null>(null)
  const [reconReverseNo, setReconReverseNo] = useState('')
  const [reconReverseReason, setReconReverseReason] = useState('')
  const [reconReversing, setReconReversing] = useState(false)

  function promptReconReverse(row: ReconRow) {
    setReconReverseId(row.recon_id)
    setReconReverseNo(row.recon_no)
    setReconReverseReason('')
  }

  async function handleReconReverse() {
    if (!reconReverseId) return
    if (!reconReverseReason.trim()) { toast.error('Alasan reverse wajib diisi.'); return }
    setReconReversing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.bankReconciliationReverse, { method: 'POST', body: toFormBody({ recon_id: String(reconReverseId), reason: reconReverseReason.trim() }) })
      if (r.success) { toast.success(r.message); setReconReverseId(null); loadReconList() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal reverse reconciliation.')
    } finally {
      setReconReversing(false)
    }
  }

  // ── Cetak laporan reconciliation (C12) — fetchAndPrintReconciliation sudah
  // menangani error/toast sendiri, di sini cukup dipanggil langsung. ──
  const [printingReconId, setPrintingReconId] = useState<number | null>(null)
  async function handlePrintRecon(reconId: number) {
    setPrintingReconId(reconId)
    await fetchAndPrintReconciliation(reconId)
    setPrintingReconId(null)
  }

  async function handleReconDelete() {
    if (!reconDeleteId) return
    setReconDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.bankReconciliationDelete, { method: 'POST', body: toFormBody({ recon_id: String(reconDeleteId) }) })
      if (r.success) { toast.success(r.message); loadReconList() }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal menghapus draft.')
    } finally {
      setReconDeleting(false)
      setReconDeleteConfirm(false)
      setReconDeleteId(null)
    }
  }

  // ── Worksheet state ──
  const [wsReconId, setWsReconId] = useState<number | null>(null)
  const [wsStatementDate, setWsStatementDate] = useState(todayStr())
  const [wsStatementBalance, setWsStatementBalance] = useState('')
  const [wsRows, setWsRows] = useState<WorksheetRow[]>([])
  const [wsChecked, setWsChecked] = useState<Set<number>>(new Set())
  const [wsLoading, setWsLoading] = useState(false)
  const [wsSaving, setWsSaving] = useState(false)
  const [wsCompleting, setWsCompleting] = useState(false)
  const [wsCompleteConfirm, setWsCompleteConfirm] = useState(false)

  const loadWorksheet = useCallback(async (reconId: number | null, asOfDate: string) => {
    if (!accountId) return
    setWsLoading(true)
    try {
      const body: Record<string, string> = { account_id: accountId, as_of_date: asOfDate }
      if (reconId) body.recon_id = String(reconId)
      const r = await apiFetch<{
        success: boolean; account: AccountInfo; recon: ReconRow | null; results: WorksheetRow[]; message?: string
      }>(API.bankReconciliationWorksheet, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { toast.error(r.message || 'Gagal memuat worksheet.'); return }
      setAccount(r.account)
      setWsRows(r.results ?? [])
      const matched = new Set((r.results ?? []).filter(row => row.already_matched === 'Y').map(row => row.buku_id))
      setWsChecked(matched)
      if (r.recon) {
        setWsReconId(r.recon.recon_id)
        setWsStatementDate(r.recon.recon_statement_date)
        setWsStatementBalance(String(r.recon.recon_statement_balance))
      }
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setWsLoading(false)
    }
  }, [accountId])

  function openNewReconciliation() {
    setWsReconId(null)
    setWsStatementDate(todayStr())
    setWsStatementBalance('')
    setWsRows([])
    setWsChecked(new Set())
    setReconView('worksheet')
    loadWorksheet(null, todayStr())
  }

  function openResumeReconciliation(row: ReconRow) {
    setWsReconId(row.recon_id)
    setWsStatementDate(row.recon_statement_date)
    setWsStatementBalance(String(row.recon_statement_balance))
    setWsRows([])
    setWsChecked(new Set())
    setReconView('worksheet')
    loadWorksheet(row.recon_id, row.recon_statement_date)
  }

  function backToList() {
    setReconView('list')
    loadReconList()
  }

  function toggleWsRow(bukuId: number) {
    setWsChecked(prev => {
      const next = new Set(prev)
      if (next.has(bukuId)) next.delete(bukuId); else next.add(bukuId)
      return next
    })
  }

  // ── Adjustment (C11) — posting langsung ke GL, baris bank-nya otomatis masuk
  // bank_reconciliation_line via backend, jadi biasanya SUDAH ikut kehitung
  // lewat wsRows/wsChecked begitu worksheet di-reload. Pengecualian: adjustment
  // bertanggal > as_of_date tidak lolos filter buku_tanggal <= as_of_date di
  // worksheet(), sehingga baris bank-nya tidak pernah muncul di wsRows — utk
  // kasus itu kontribusinya ditambahkan manual, dan usernya diberi tahu (bukan
  // dikoreksi diam-diam) via wsAdjOutOfRange di bawah.
  const [wsAdjustments, setWsAdjustments] = useState<AdjustmentRow[]>([])
  const [wsAdjLoading, setWsAdjLoading] = useState(false)
  const [wsAdjFormOpen, setWsAdjFormOpen] = useState(false)
  const [wsAdjSaving, setWsAdjSaving] = useState(false)
  const [wsAdjTanggal, setWsAdjTanggal] = useState('')
  const [wsAdjTipe, setWsAdjTipe] = useState('Bank Fee')
  const [wsAdjAkun, setWsAdjAkun] = useState('')
  const [wsAdjAkunOpts, setWsAdjAkunOpts] = useState<SelectSearchOption[]>([])
  const [wsAdjAmount, setWsAdjAmount] = useState('')
  const [wsAdjKeterangan, setWsAdjKeterangan] = useState('')
  const [wsAdjDeleteId, setWsAdjDeleteId] = useState<number | null>(null)
  const [wsAdjDeleting, setWsAdjDeleting] = useState(false)

  const loadAdjustments = useCallback(async (reconId: number) => {
    setWsAdjLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: AdjustmentRow[] }>(
        API.bankReconciliationAdjustmentList, { method: 'POST', body: toFormBody({ recon_id: String(reconId) }) })
      if (r.success) setWsAdjustments(r.results ?? [])
    } catch { /* silent — panel tetap kosong, tidak fatal */ }
    finally { setWsAdjLoading(false) }
  }, [])

  useEffect(() => { if (wsReconId) loadAdjustments(wsReconId) }, [wsReconId, loadAdjustments])

  const wsBukuIdsInSheet = new Set(wsRows.map(r => r.buku_id))
  const wsAdjOutOfRange = wsAdjustments.filter(a => a.adj_buku_id_bank && !wsBukuIdsInSheet.has(a.adj_buku_id_bank))
  const wsAdjOutOfRangeTotal = wsAdjOutOfRange.reduce((sum, a) => sum + (Number(a.adj_amount) || 0), 0)

  const wsClearedBalance = wsRows
    .filter(r => wsChecked.has(r.buku_id))
    .reduce((sum, r) => sum + (Number(r.buku_debet) || 0) - (Number(r.buku_kredit) || 0), 0)
    + wsAdjOutOfRangeTotal
  const wsStatementBalanceNum = Number(wsStatementBalance) || 0
  const wsDifference = wsStatementBalanceNum - wsClearedBalance
  const wsIsBalanced = Math.abs(wsDifference) < 0.005

  const searchAdjAkun = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: { value: string; akun_kode: string; label: string }[] }>(
      `${API.bankAccountAkunSearch}?query=${encodeURIComponent(q)}`)
      .then(r => { if (r.success) setWsAdjAkunOpts(r.results.map(a => ({ value: a.akun_kode, label: `${a.akun_kode} — ${a.label}` }))) })
      .catch(() => {})
  }, [])

  function openAdjForm() {
    setWsAdjTanggal(wsStatementDate)
    setWsAdjTipe('Bank Fee')
    setWsAdjAkun('')
    setWsAdjAkunOpts([])
    setWsAdjAmount('')
    setWsAdjKeterangan('')
    setWsAdjFormOpen(true)
  }

  async function handleAdjSave() {
    if (!wsReconId) return
    if (!wsAdjTanggal) { toast.error('Tanggal adjustment wajib diisi.'); return }
    if (!wsAdjAkun) { toast.error('Akun lawan wajib dipilih.'); return }
    const amt = Number(wsAdjAmount)
    if (wsAdjAmount === '' || isNaN(amt) || amt === 0) { toast.error('Nilai adjustment wajib diisi dan tidak boleh 0.'); return }

    setWsAdjSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.bankReconciliationAdjustmentAdd, { method: 'POST', body: toFormBody({
          recon_id: String(wsReconId), adj_tanggal: wsAdjTanggal, adj_tipe: wsAdjTipe,
          adj_akun_kode: wsAdjAkun, adj_amount: wsAdjAmount, adj_keterangan: wsAdjKeterangan,
        }) })
      if (!r.success) { toast.error(r.message); return }
      toast.success(r.message)
      setWsAdjFormOpen(false)
      // Baris bank-side adjustment otomatis masuk bank_reconciliation_line di
      // backend, jadi worksheet WAJIB di-reload supaya wsChecked & Cleared
      // Balance ikut mencerminkannya (lihat komentar wsAdjOutOfRange di atas).
      await loadWorksheet(wsReconId, wsStatementDate)
      await loadAdjustments(wsReconId)
    } catch {
      toast.error('Gagal menyimpan adjustment.')
    } finally {
      setWsAdjSaving(false)
    }
  }

  async function handleAdjDelete() {
    if (!wsAdjDeleteId || !wsReconId) return
    setWsAdjDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.bankReconciliationAdjustmentDelete, { method: 'POST', body: toFormBody({ adj_id: String(wsAdjDeleteId) }) })
      if (!r.success) { toast.error(r.message); return }
      toast.success(r.message)
      await loadWorksheet(wsReconId, wsStatementDate)
      await loadAdjustments(wsReconId)
    } catch {
      toast.error('Gagal menghapus adjustment.')
    } finally {
      setWsAdjDeleting(false)
      setWsAdjDeleteId(null)
    }
  }

  function validateWorksheet(): boolean {
    if (!wsStatementDate) { toast.error('Tanggal statement wajib diisi.'); return false }
    if (wsStatementBalance === '' || isNaN(Number(wsStatementBalance))) { toast.error('Saldo statement wajib diisi.'); return false }
    return true
  }

  async function saveDraft(): Promise<number | null> {
    if (!validateWorksheet()) return null
    setWsSaving(true)
    try {
      const body: Record<string, string> = {
        account_id: accountId,
        statement_date: wsStatementDate,
        statement_balance: wsStatementBalance,
        buku_ids: JSON.stringify(Array.from(wsChecked)),
      }
      if (wsReconId) body.recon_id = String(wsReconId)
      const r = await apiFetch<{ success: boolean; message: string; recon_id: number; cleared_balance: number }>(
        API.bankReconciliationSaveDraft, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { toast.error(r.message || 'Gagal menyimpan draft.'); return null }
      toast.success(r.message)
      setWsReconId(r.recon_id)
      return r.recon_id
    } catch {
      toast.error('Gagal menyimpan draft.')
      return null
    } finally {
      setWsSaving(false)
    }
  }

  async function handleSaveDraft() {
    await saveDraft()
  }

  async function handleComplete() {
    const reconId = await saveDraft()
    if (!reconId) return
    setWsCompleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; difference: number }>(
        API.bankReconciliationComplete, { method: 'POST', body: toFormBody({ recon_id: String(reconId) }) })
      if (!r.success) { toast.error(r.message || 'Gagal complete.'); return }
      toast.success(r.message)
      setWsCompleteConfirm(false)
      backToList()
    } catch {
      toast.error('Gagal complete reconciliation.')
    } finally {
      setWsCompleting(false)
    }
  }

  const headerSubtitle = account
    ? `${account.account_kode} — ${account.account_nama}`
    : accountLoading ? 'Memuat...' : accountId

  return (
    <div className="p-3 sm:p-4 pb-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Bank Accounts', href: '#' }, { label: 'Detail' }]}
        title={
          <span className="flex items-center gap-3">
            <button type="button" onClick={goBack} title="Kembali"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:text-gray-700 transition-colors flex-shrink-0">
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span>{account?.account_nama || 'Detail Bank Account'}</span>
          </span>
        }
        right={
          account && (
            <span className="text-[13px] text-gray-500">{headerSubtitle}</span>
          )
        }
      />

      {/* ── Tabs ── */}
      <div className="flex items-center gap-5 border-b border-gray-200 flex-shrink-0 mb-3">
        {([
          { key: 'transactions',   label: 'Transactions',        icon: <ArrowLeftRight className="w-3.5 h-3.5" /> },
          { key: 'balance',        label: 'Balance',              icon: <Wallet className="w-3.5 h-3.5" /> },
          { key: 'reconciliation', label: 'Bank Reconciliation',  icon: <ClipboardCheck className="w-3.5 h-3.5" /> },
          { key: 'statement',      label: 'Bank Statement',       icon: <FileSpreadsheet className="w-3.5 h-3.5" /> },
        ] as const).map(t => (
          <button key={t.key} onClick={() => selectTab(t.key)}
            className={cn('pb-2 flex items-center gap-1.5 text-[13px] font-medium border-b-2 transition-colors',
              tab === t.key ? 'border-brand-600 text-brand-600' : 'border-transparent text-gray-500 hover:text-gray-700')}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {/* ── Tab: Transactions ── */}
      {tab === 'transactions' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-shrink-0 flex flex-wrap items-end gap-2 mb-3">
            <div className="w-[140px]">
              <label className="block text-xs font-medium text-gray-600 mb-1">Dari Tanggal</label>
              <DatePicker value={txDateFrom} onChange={setTxDateFrom} placeholder="dd-mm-yyyy" />
            </div>
            <div className="w-[140px]">
              <label className="block text-xs font-medium text-gray-600 mb-1">Sampai Tanggal</label>
              <DatePicker value={txDateTo} onChange={setTxDateTo} placeholder="dd-mm-yyyy" />
            </div>
            <div className="w-[220px]">
              <label className="block text-xs font-medium text-gray-600 mb-1">Cari</label>
              <Input value={txSearchInput} onChange={(e) => setTxSearchInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleTxSearch()} placeholder="Ref / keterangan..." />
            </div>
            <Button size="sm" icon={<Search className="w-3.5 h-3.5" />} onClick={handleTxSearch} style={{ zoom: '90%' }}>Cari</Button>
            <Button size="sm" variant="outline" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={handleTxReset} style={{ zoom: '90%' }}>Reset</Button>
            <Button size="sm" variant="outline" icon={<Printer className="w-3.5 h-3.5" />}
              onClick={() => fetchAndPrintStatement(accountId, txDateFrom, txDateTo)} style={{ zoom: '90%' }}>
              Cetak
            </Button>
            <div className="flex-1" />
            <div className="text-[13px] text-gray-500 pb-1.5">
              Opening Balance: <span className="font-semibold text-gray-800 tabular-nums">{fmtRp(txOpening)}</span>
            </div>
          </div>

          <div className="flex-1 min-h-[45vh] overflow-auto scrollbar-thin border border-gray-200 rounded-lg bg-white">
            {txLoading ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
            ) : txError ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-red-500">{txError}</div>
            ) : txRows.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Tidak ada transaksi pada periode ini.</div>
            ) : (
              <table className="w-full border-collapse whitespace-nowrap" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
                <thead className="sticky top-0 z-[1]">
                  <tr className="bg-white border-b border-gray-200">
                    <th className={thCls}>Tanggal</th>
                    <th className={thCls}>Ref</th>
                    <th className={thCls}>Keterangan</th>
                    <th className={thCls}>Jenis</th>
                    <th className={cn(thCls, 'text-right')}>Debet</th>
                    <th className={cn(thCls, 'text-right')}>Kredit</th>
                    <th className={cn(thCls, 'text-right')}>Running Balance</th>
                    <th className={cn(thCls, 'text-center')}>Cleared</th>
                  </tr>
                </thead>
                <tbody>
                  {txRows.map(r => {
                    const debet = Number(r.buku_debet) || 0
                    const kredit = Number(r.buku_kredit) || 0
                    return (
                      <tr key={r.buku_id} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50">
                        <td className="px-3 py-2 text-gray-600">{formatDate(r.buku_tanggal)}</td>
                        <td className="px-3 py-2 font-mono text-gray-700">{r.buku_ref || '-'}</td>
                        <td className="px-3 py-2 text-gray-700 max-w-[280px] truncate" title={r.buku_keterangan || ''}>{r.buku_keterangan || '-'}</td>
                        <td className="px-3 py-2 text-gray-600">{r.buku_jenis || '-'}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{debet ? fmtRp(debet) : '-'}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{kredit ? fmtRp(kredit) : '-'}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-medium text-gray-900">{fmtRp(r.running_balance)}</td>
                        <td className="px-3 py-2 text-center">
                          {r.is_cleared === 'Y'
                            ? <CheckCircle2 className="w-4 h-4 text-green-500 inline-block" />
                            : <span className="text-gray-300">-</span>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot className="sticky bottom-0">
                  <tr className="bg-gray-50 border-t border-gray-200">
                    <td colSpan={4} className="px-3 py-2 text-right text-[11px] text-gray-500 font-medium uppercase tracking-wide">Total</td>
                    <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900">{fmtRp(txTotalDebet)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900">{fmtRp(txTotalKredit)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ── Tab: Balance ── */}
      {tab === 'balance' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-shrink-0 flex flex-wrap items-end gap-2 mb-4">
            <div className="w-[140px]">
              <label className="block text-xs font-medium text-gray-600 mb-1">Dari Tanggal</label>
              <DatePicker value={balDateFrom} onChange={setBalDateFrom} placeholder="dd-mm-yyyy" />
            </div>
            <div className="w-[140px]">
              <label className="block text-xs font-medium text-gray-600 mb-1">Sampai Tanggal</label>
              <DatePicker value={balDateTo} onChange={setBalDateTo} placeholder="dd-mm-yyyy" />
            </div>
            <Button size="sm" icon={<Search className="w-3.5 h-3.5" />} onClick={loadBalance} style={{ zoom: '90%' }}>Terapkan</Button>
          </div>

          {balLoading ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
          ) : balError ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-red-500">{balError}</div>
          ) : balance ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {[
                { label: 'Opening Balance', value: balance.opening },
                { label: 'Debit (Periode)', value: balance.debit, positive: true },
                { label: 'Kredit (Periode)', value: balance.kredit },
                { label: 'Closing Balance', value: balance.closing, emphasize: true },
                { label: 'GL Balance', value: balance.gl_balance },
                { label: 'Cleared Balance', value: balance.cleared_balance },
                { label: 'Last Statement Balance', value: balance.last_statement_balance, sub: balance.last_statement_date ? formatDate(balance.last_statement_date) : 'Belum ada reconciliation' },
              ].map((card, i) => (
                <div key={i} className={cn('border border-gray-200 rounded-lg bg-white px-4 py-3',
                  card.emphasize && 'border-brand-200 bg-brand-50/40')}>
                  <p className="text-[11px] text-gray-400 mb-1 uppercase tracking-wide">{card.label}</p>
                  <p className={cn('text-lg font-semibold tabular-nums', card.emphasize ? 'text-brand-700' : 'text-gray-900')}>
                    {fmtRp(card.value)}
                  </p>
                  {card.sub && <p className="text-[11px] text-gray-400 mt-0.5">{card.sub}</p>}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Belum ada data.</div>
          )}
        </div>
      )}

      {/* ── Tab: Bank Reconciliation ── */}
      {tab === 'reconciliation' && reconView === 'list' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-shrink-0 flex items-center gap-2 mb-3">
            {canCreate && (
              <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openNewReconciliation} style={{ zoom: '90%' }}>
                New Reconciliation
              </Button>
            )}
            <Button size="sm" variant="outline" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadReconList} style={{ zoom: '90%' }}>Refresh</Button>
            <div className="flex-1" />
            <span className="text-[12px] text-gray-400">{reconTotal} reconciliation</span>
          </div>

          <div className="flex-1 min-h-[45vh] overflow-auto scrollbar-thin border border-gray-200 rounded-lg bg-white">
            {reconLoading ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
            ) : reconRows.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Belum ada reconciliation.</div>
            ) : (
              <table className="w-full border-collapse whitespace-nowrap" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
                <thead className="sticky top-0 z-[1]">
                  <tr className="bg-white border-b border-gray-200">
                    <th className={thCls}>No. Reconciliation</th>
                    <th className={thCls}>Tanggal Statement</th>
                    <th className={cn(thCls, 'text-right')}>Saldo Statement</th>
                    <th className={cn(thCls, 'text-right')}>Cleared Balance</th>
                    <th className={cn(thCls, 'text-right')}>Selisih</th>
                    <th className={thCls}>Status</th>
                    <th className={thCls}>Posted</th>
                    <th className={cn(thCls, 'text-center')}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {reconRows.map(r => (
                    <tr key={r.recon_id} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50">
                      <td className="px-3 py-2">
                        {r.recon_status === 'Draft' ? (
                          <button type="button" className="font-mono font-medium text-brand-600 hover:underline" onClick={() => openResumeReconciliation(r)}>
                            {r.recon_no}
                          </button>
                        ) : (
                          <span className="font-mono text-gray-700">{r.recon_no}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-gray-600">{formatDate(r.recon_statement_date)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-800">{fmtRp(r.recon_statement_balance)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-800">{r.recon_cleared_balance !== null ? fmtRp(r.recon_cleared_balance) : '-'}</td>
                      <td className={cn('px-3 py-2 text-right tabular-nums font-medium',
                        r.recon_difference === null ? 'text-gray-400' : Math.abs(r.recon_difference) < 0.005 ? 'text-green-600' : 'text-amber-600')}>
                        {r.recon_difference !== null ? fmtRp(r.recon_difference) : '-'}
                      </td>
                      <td className="px-3 py-2">
                        <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', RECON_STATUS_BADGE[r.recon_status])}>{r.recon_status}</span>
                      </td>
                      <td className="px-3 py-2 leading-tight">
                        <div className="text-gray-700">{r.recon_posted_by || '-'}</div>
                        <div className="text-[11px] text-gray-400">{r.recon_posted_at ? formatDateTime(r.recon_posted_at) : ''}</div>
                      </td>
                      <td className="px-3 py-2 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {r.recon_status === 'Draft' && canDelete && (
                            <button type="button" className="p-1 rounded hover:bg-red-100 text-red-500" title="Hapus draft"
                              onClick={() => promptReconDelete(r.recon_id)}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {r.recon_status === 'Completed' && canUpdate && (
                            <button type="button" className="p-1 rounded hover:bg-amber-100 text-amber-600" title="Reverse — batalkan reconciliation ini"
                              onClick={() => promptReconReverse(r)}>
                              <Undo2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {(r.recon_status === 'Completed' || r.recon_status === 'Reversed') && (
                            <button type="button" className="p-1 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-40" title="Cetak laporan"
                              disabled={printingReconId === r.recon_id}
                              onClick={() => handlePrintRecon(r.recon_id)}>
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ── Tab: Bank Reconciliation — Worksheet ── */}
      {tab === 'reconciliation' && reconView === 'worksheet' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <button type="button" onClick={backToList}
            className="flex-shrink-0 inline-flex items-center gap-1 text-[13px] text-gray-500 hover:text-brand-600 mb-3 self-start">
            <ChevronLeft className="w-4 h-4" /> Kembali ke daftar
          </button>

          <div className="flex-shrink-0 flex flex-wrap items-end gap-3 mb-3 border border-gray-200 rounded-lg bg-white px-4 py-3">
            <div className="w-[160px]">
              <label className="block text-xs font-medium text-gray-600 mb-1">Statement Date <span className="text-red-500">*</span></label>
              <DatePicker value={wsStatementDate} onChange={setWsStatementDate} placeholder="dd-mm-yyyy" />
            </div>
            <div className="w-[200px]">
              <label className="block text-xs font-medium text-gray-600 mb-1">Statement Balance <span className="text-red-500">*</span></label>
              <Input type="number" value={wsStatementBalance} onChange={(e) => setWsStatementBalance(e.target.value)} placeholder="0.00" />
            </div>
            <div className="flex-1" />
            <div className="flex items-center gap-4 text-[13px]">
              <div>
                <p className="text-[11px] text-gray-400 uppercase tracking-wide">Cleared Balance</p>
                <p className="font-semibold tabular-nums text-gray-800">{fmtRp(wsClearedBalance)}</p>
              </div>
              <div>
                <p className="text-[11px] text-gray-400 uppercase tracking-wide">Difference</p>
                <p className={cn('font-semibold tabular-nums flex items-center gap-1',
                  wsIsBalanced ? 'text-green-600' : 'text-amber-600')}>
                  {wsIsBalanced ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                  {fmtRp(wsDifference)}
                </p>
              </div>
            </div>
          </div>

          <div className="flex-1 min-h-[40vh] overflow-auto scrollbar-thin border border-gray-200 rounded-lg bg-white">
            {wsLoading ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
            ) : wsRows.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Tidak ada transaksi yang belum cleared.</div>
            ) : (
              <table className="w-full border-collapse whitespace-nowrap" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
                <thead className="sticky top-0 z-[1]">
                  <tr className="bg-white border-b border-gray-200">
                    <th className={cn(thCls, 'w-10 text-center')}>
                      <input type="checkbox"
                        checked={wsRows.length > 0 && wsChecked.size === wsRows.length}
                        ref={(el) => { if (el) el.indeterminate = wsChecked.size > 0 && wsChecked.size < wsRows.length }}
                        onChange={() => {
                          if (wsChecked.size === wsRows.length) setWsChecked(new Set())
                          else setWsChecked(new Set(wsRows.map(r => r.buku_id)))
                        }}
                        className="cursor-pointer" />
                    </th>
                    <th className={thCls}>Tanggal</th>
                    <th className={thCls}>Ref</th>
                    <th className={thCls}>Keterangan</th>
                    <th className={cn(thCls, 'text-right')}>Debet</th>
                    <th className={cn(thCls, 'text-right')}>Kredit</th>
                  </tr>
                </thead>
                <tbody>
                  {wsRows.map(r => {
                    const debet = Number(r.buku_debet) || 0
                    const kredit = Number(r.buku_kredit) || 0
                    const checked = wsChecked.has(r.buku_id)
                    return (
                      <tr key={r.buku_id} onClick={() => toggleWsRow(r.buku_id)}
                        className={cn('border-b border-gray-100 last:border-b-0 cursor-pointer', checked ? 'bg-brand-50/50' : 'hover:bg-gray-50')}>
                        <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" checked={checked} onChange={() => toggleWsRow(r.buku_id)} className="cursor-pointer" />
                        </td>
                        <td className="px-3 py-2 text-gray-600">{formatDate(r.buku_tanggal)}</td>
                        <td className="px-3 py-2 font-mono text-gray-700">{r.buku_ref || '-'}</td>
                        <td className="px-3 py-2 text-gray-700 max-w-[300px] truncate" title={r.buku_keterangan || ''}>{r.buku_keterangan || '-'}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{debet ? fmtRp(debet) : '-'}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{kredit ? fmtRp(kredit) : '-'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* ── Adjustment (C11) — bunga bank / biaya admin / koreksi, posting langsung ke GL ── */}
          <div className="flex-shrink-0 border border-gray-200 rounded-lg bg-white mt-3">
            <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100">
              <span className="text-[12px] font-medium text-gray-600 uppercase tracking-wide">Adjustment</span>
              <Button size="sm" variant="outline" icon={<Plus className="w-3.5 h-3.5" />} onClick={openAdjForm}
                disabled={!wsReconId} title={!wsReconId ? 'Simpan draft dulu untuk menambah adjustment.' : undefined}
                style={{ zoom: '85%' }}>
                Tambah Adjustment
              </Button>
            </div>
            {wsAdjOutOfRange.length > 0 && (
              <div className="px-3 py-1.5 text-[11px] text-amber-600 bg-amber-50 border-b border-amber-100">
                {wsAdjOutOfRange.length} adjustment bertanggal setelah Statement Date (di luar periode worksheet) —
                tetap dihitung dalam Cleared Balance ({fmtRp(wsAdjOutOfRangeTotal)}) meski tidak tampil di daftar transaksi di atas.
              </div>
            )}
            {wsAdjLoading ? (
              <div className="px-3 py-4 text-center text-[12px] text-gray-400">Memuat...</div>
            ) : wsAdjustments.length === 0 ? (
              <div className="px-3 py-4 text-center text-[12px] text-gray-400">Belum ada adjustment.</div>
            ) : (
              <table className="w-full text-[12px]">
                <tbody>
                  {wsAdjustments.map(a => (
                    <tr key={a.adj_id} className="border-b border-gray-50 last:border-0">
                      <td className="px-3 py-1.5 text-gray-600 w-[90px]">{formatDate(a.adj_tanggal)}</td>
                      <td className="px-3 py-1.5 text-gray-700 w-[120px]">{a.adj_tipe}</td>
                      <td className="px-3 py-1.5 font-mono text-gray-600 w-[160px]">{a.adj_akun_kode}{a.akun_nama ? ` — ${a.akun_nama}` : ''}</td>
                      <td className="px-3 py-1.5 text-gray-600">{a.adj_keterangan || '-'}</td>
                      <td className={cn('px-3 py-1.5 text-right tabular-nums font-medium w-[130px]', Number(a.adj_amount) >= 0 ? 'text-green-600' : 'text-red-600')}>
                        {fmtRp(a.adj_amount)}
                      </td>
                      <td className="px-3 py-1.5 text-center w-[36px]">
                        <button type="button" className="p-1 rounded hover:bg-red-100 text-red-500" title="Hapus adjustment"
                          onClick={() => setWsAdjDeleteId(a.adj_id)}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="flex-shrink-0 flex items-center justify-end gap-2 mt-3">
            <Button variant="ghost" size="sm" onClick={backToList} disabled={wsSaving || wsCompleting}>Batal</Button>
            <Button variant="outline" size="sm" icon={<Save className="w-3.5 h-3.5" />} onClick={handleSaveDraft}
              loading={wsSaving} disabled={wsCompleting}>
              Save Draft
            </Button>
            <Button variant="primary" size="sm" icon={<CheckCircle2 className="w-3.5 h-3.5" />}
              onClick={() => { if (validateWorksheet()) setWsCompleteConfirm(true) }}
              disabled={wsSaving || wsCompleting}>
              Complete
            </Button>
          </div>
        </div>
      )}

      {/* ── Tab: Bank Statement ── */}
      {tab === 'statement' && (
        <BankStatementTab
          accountId={accountId}
          canCreate={canCreate}
          canDelete={canDelete}
          thCls={thCls}
          fmtRp={fmtRp}
          todayStr={todayStr}
        />
      )}

      <ConfirmDialog
        open={reconDeleteConfirm}
        onClose={() => setReconDeleteConfirm(false)}
        onConfirm={handleReconDelete}
        title="Hapus Draft Reconciliation"
        message="Yakin ingin menghapus draft reconciliation ini? Tindakan ini tidak dapat dibatalkan."
        confirmText="Hapus"
        variant="danger"
        loading={reconDeleting}
      />

      <ConfirmDialog
        open={wsCompleteConfirm}
        onClose={() => setWsCompleteConfirm(false)}
        onConfirm={handleComplete}
        title="Complete Reconciliation"
        message={
          <>
            Selesaikan reconciliation ini? Setelah di-complete, status berubah menjadi <strong>Completed</strong> dan
            tidak bisa diubah lagi.
            {!wsIsBalanced && (
              <span className="block mt-2 text-amber-600">
                Terdapat selisih {fmtRp(wsDifference)} antara saldo statement dan cleared balance. Ini wajar terjadi
                (mis. cek belum cair / outstanding items) dan tetap dapat di-complete sesuai praktik rekonsiliasi bank.
              </span>
            )}
          </>
        }
        confirmText="Complete"
        variant="primary"
        loading={wsCompleting}
      />

      <ConfirmDialog
        open={reconReverseId !== null}
        onClose={() => setReconReverseId(null)}
        onConfirm={handleReconReverse}
        title={`Reverse Reconciliation ${reconReverseNo}`}
        message={
          <div className="flex flex-col gap-2">
            <p>
              Membatalkan reconciliation ini akan mengembalikan seluruh baris GL yang sudah dicocokkan menjadi
              belum cleared, sehingga tersedia lagi untuk direkonsiliasi ulang. Jurnal adjustment (bila ada) juga
              akan dibalik.
            </p>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Alasan Reverse <span className="text-red-500">*</span></label>
              <textarea
                value={reconReverseReason}
                onChange={(e) => setReconReverseReason(e.target.value)}
                rows={3}
                className="w-full text-[13px] border border-gray-300 rounded-md px-2.5 py-1.5 outline-none focus:border-brand-400 resize-none"
                placeholder="Contoh: salah pilih statement balance, statement bank direvisi, dll."
              />
            </div>
          </div>
        }
        confirmText="Reverse"
        variant="danger"
        confirmDisabled={!reconReverseReason.trim()}
        loading={reconReversing}
      />

      <Modal
        open={wsAdjFormOpen}
        onClose={() => setWsAdjFormOpen(false)}
        title="Tambah Adjustment"
        width={440}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setWsAdjFormOpen(false)} disabled={wsAdjSaving}>Batal</Button>
            <Button variant="primary" size="sm" onClick={handleAdjSave} disabled={wsAdjSaving}>
              {wsAdjSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal <span className="text-red-500">*</span></label>
              <DatePicker value={wsAdjTanggal} onChange={setWsAdjTanggal} placeholder="dd-mm-yyyy" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tipe</label>
              <SmallSelect value={wsAdjTipe} onChange={setWsAdjTipe} options={ADJ_TIPE_OPTS} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Akun Lawan <span className="text-red-500">*</span></label>
            <SelectSearch
              value={wsAdjAkun}
              options={wsAdjAkunOpts}
              onChange={setWsAdjAkun}
              onSearch={searchAdjAkun}
              placeholder="Cari kode / nama akun..."
              searchPlaceholder="Ketik kode / nama akun..."
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Nilai <span className="text-red-500">*</span></label>
            <Input type="number" value={wsAdjAmount} onChange={(e) => setWsAdjAmount(e.target.value)} placeholder="0.00" />
            <p className="mt-1 text-[11px] text-gray-400">Positif = menambah saldo bank (mis. bunga), negatif = mengurangi (mis. biaya admin).</p>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <Input value={wsAdjKeterangan} onChange={(e) => setWsAdjKeterangan(e.target.value)} placeholder="Opsional" />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={wsAdjDeleteId !== null}
        onClose={() => setWsAdjDeleteId(null)}
        onConfirm={handleAdjDelete}
        title="Hapus Adjustment"
        message="Yakin ingin menghapus adjustment ini? Jurnal yang sudah terposting akan ikut dihapus."
        confirmText="Hapus"
        variant="danger"
        loading={wsAdjDeleting}
      />
    </div>
  )
}
