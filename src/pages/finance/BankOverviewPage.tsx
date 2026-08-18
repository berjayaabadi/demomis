import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { ChevronDown, Check, AlertTriangle, Info } from 'lucide-react'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import { PageHeader } from '@/components/ui/page-layout'
import { SmallSelect } from '@/components/ui/small-select'
import { type Cabang } from '@/components/ui/cabang-select'

// ─── BankOverviewPage ────────────────────────────────────────────────────────
// Landing page modul Finance (ala AX D365 "Bank overview" workspace):
// D5 saldo semua rekening, D6 cheque aging, D3 cash flow forecast sederhana.
// 3 endpoint independen — summary & aging dimuat sekaligus di mount (murah,
// scope-nya seluruh halaman), forecast baru dimuat setelah user pilih 1 akun.

const ALL_CABANG = 'ALL'

interface SummaryRow {
  account_id:          string
  account_kode:         string
  account_nama:         string
  account_no_rek:       string | null
  group_kode:           string | null
  group_nama:           string | null
  cabang_nama:          string | null
  balance:              number
  outstanding_cheque:   number
  available_balance:    number
  has_akun:             boolean
}

interface AgingItem {
  chq_id:            number
  chq_nomor:          string
  chq_tanggal:        string
  chq_jatuh_tempo:    string | null
  chq_payee:          string
  chq_amount:         number
  account_nama:       string | null
  account_kode:       string | null
  group_nama:         string | null
  age_days:           number
}

type BucketKey = '0-7' | '8-30' | '31-60' | '>60'
type AgingBuckets = Record<BucketKey, AgingItem[]>

interface AgingSummaryItem { bucket: BucketKey; count: number; total: number }

interface BankAccountOption {
  value:          string
  label:          string
  group_nama:     string | null
  account_kode:   string | null
  account_no_rek: string | null
}

interface ForecastDay { date: string; projected_balance: number; cheque_out: number }
interface ScheduledCheque { chq_id: number; chq_nomor: string; chq_jatuh_tempo: string | null; chq_payee: string; chq_amount: number }
interface ForecastData {
  account:                  { account_id: string; account_nama: string; account_akun_kode: string | null }
  current_balance:          number
  avg_daily_net_90d:        number
  scheduled_cheques:        ScheduledCheque[]
  unscheduled_cheque_total: number
  days:                     ForecastDay[]
  disclaimer:               string
}

const BUCKET_ORDER: BucketKey[] = ['0-7', '8-30', '31-60', '>60']
const BUCKET_LABEL: Record<BucketKey, string> = { '0-7': '0-7 Hari', '8-30': '8-30 Hari', '31-60': '31-60 Hari', '>60': '> 60 Hari' }
const BUCKET_COLOR: Record<BucketKey, { bg: string; text: string; ring: string }> = {
  '0-7':  { bg: 'bg-green-50',  text: 'text-green-700',  ring: 'ring-green-200' },
  '8-30': { bg: 'bg-amber-50',  text: 'text-amber-700',  ring: 'ring-amber-200' },
  '31-60':{ bg: 'bg-orange-50', text: 'text-orange-700', ring: 'ring-orange-200' },
  '>60':  { bg: 'bg-red-50',    text: 'text-red-700',    ring: 'ring-red-200' },
}

function fmtRp(v: number | string | null | undefined): string {
  const n = Number(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function BankOverviewPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  // ── Cabang filter (page-wide, sama pola dgn BankAccountsPage) ──
  // Default cabang user (BUKAN "Semua Cabang") — sama seperti halaman finance
  // lain (BankAccountsPage, PaymentMethodPage dst.), supaya begitu masuk
  // halaman langsung terfilter ke cabang kerja user, admin bisa ganti manual.
  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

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

  // ── Section D5: Summary ──
  const [summaryRows, setSummaryRows]   = useState<SummaryRow[]>([])
  const [grandBalance, setGrandBalance] = useState(0)
  const [grandOutstanding, setGrandOutstanding] = useState(0)
  const [grandAvailable, setGrandAvailable]     = useState(0)
  const [summaryLoading, setSummaryLoading]     = useState(false)

  const loadSummary = useCallback(async (cab: string) => {
    setSummaryLoading(true)
    try {
      const r = await apiFetch<{
        success: boolean; results: SummaryRow[]
        grand_balance: number; grand_outstanding: number; grand_available: number
      }>(API.bankOverviewSummary, { method: 'POST', body: toFormBody({ cabang: cab === ALL_CABANG ? '' : cab }) })
      if (r.success) {
        setSummaryRows(r.results ?? [])
        setGrandBalance(r.grand_balance ?? 0)
        setGrandOutstanding(r.grand_outstanding ?? 0)
        setGrandAvailable(r.grand_available ?? 0)
      }
    } catch {
      toast.error('Gagal memuat saldo rekening.')
    } finally {
      setSummaryLoading(false)
    }
  }, [])

  useEffect(() => { loadSummary(selectedCabang) }, [loadSummary, selectedCabang])

  // ── Section D6: Aging — selalu semua akun, sengaja tidak difilter cabang
  // supaya sederhana (D6 melihat exposure cek perusahaan secara keseluruhan). ──
  const [agingBuckets, setAgingBuckets]   = useState<AgingBuckets | null>(null)
  const [agingSummary, setAgingSummary]   = useState<AgingSummaryItem[]>([])
  const [agingLoading, setAgingLoading]   = useState(false)
  const [agingFilter, setAgingFilter]     = useState<BucketKey | null>(null)

  const loadAging = useCallback(async () => {
    setAgingLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; buckets: AgingBuckets; summary: AgingSummaryItem[]; total_outstanding: number }>(
        API.bankOverviewAging, { method: 'POST', body: toFormBody({ account_id: '' }) })
      if (r.success) { setAgingBuckets(r.buckets); setAgingSummary(r.summary ?? []) }
    } catch {
      toast.error('Gagal memuat cheque aging.')
    } finally {
      setAgingLoading(false)
    }
  }, [])

  useEffect(() => { loadAging() }, [loadAging])

  const agingRows: AgingItem[] = agingBuckets
    ? (agingFilter ? agingBuckets[agingFilter] : BUCKET_ORDER.flatMap((b) => agingBuckets[b]))
    : []

  // ── Section D3: Forecast — lazy, butuh account_id dulu ──
  const [accountOpts, setAccountOpts]         = useState<BankAccountOption[]>([])
  const [forecastAccountId, setForecastAccountId] = useState('')
  const [forecastHorizon, setForecastHorizon] = useState('30')
  const [forecast, setForecast]               = useState<ForecastData | null>(null)
  const [forecastLoading, setForecastLoading] = useState(false)

  useEffect(() => {
    if (!selectedCabang) return
    apiFetch<{ success: boolean; results: BankAccountOption[] }>(
      `${API.bankAccountDropdown}?cabang=${encodeURIComponent(selectedCabang)}`)
      .then((r) => { if (r.success) setAccountOpts(r.results ?? []) })
      .catch(() => {})
    // Cabang berganti → rekening yg sebelumnya dipilih bisa jadi tidak relevan
    // lagi (mis. rekening cabang lain) — reset supaya user pilih ulang.
    setForecastAccountId('')
    setForecast(null)
  }, [selectedCabang])

  const loadForecast = useCallback(async (accountId: string, horizon: string) => {
    if (!accountId) { setForecast(null); return }
    setForecastLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; message?: string } & ForecastData>(
        API.bankOverviewForecast, { method: 'POST', body: toFormBody({ account_id: accountId, horizon_days: horizon }) })
      if (!r.success) { toast.error(r.message || 'Gagal memuat forecast.'); setForecast(null); return }
      setForecast(r)
    } catch {
      toast.error('Gagal memuat forecast.')
      setForecast(null)
    } finally {
      setForecastLoading(false)
    }
  }, [])

  useEffect(() => { loadForecast(forecastAccountId, forecastHorizon) }, [loadForecast, forecastAccountId, forecastHorizon])

  const selectedCabangLabel = selectedCabang === ALL_CABANG
    ? 'Semua Cabang'
    : (cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama || selectedCabang)

  return (
    <div className="p-3 sm:p-4 pb-6 h-full overflow-y-auto scrollbar-thin min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Bank Overview' }]}
        title="Bank Overview"
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button
              type="button"
              onClick={() => setCabangOpen((v) => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
            >
              <span className="truncate">{selectedCabangLabel}</span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                <button
                  type="button"
                  onClick={() => { setSelectedCabang(ALL_CABANG); setCabangOpen(false) }}
                  className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                    selectedCabang === ALL_CABANG ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}
                >
                  <span className="flex-1 truncate">Semua Cabang</span>
                  {selectedCabang === ALL_CABANG && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                </button>
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button
                      key={c.cabang_id}
                      type="button"
                      onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false) }}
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

      <div className="flex flex-col gap-6 mt-2">
        {/* ── Section: Saldo Semua Rekening (D5) ── */}
        <section>
          <h2 className="text-[15px] font-semibold text-gray-800 mb-3">Saldo Semua Rekening</h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            <div className="border border-gray-200 rounded-lg bg-white px-4 py-3">
              <p className="text-[11px] text-gray-400 mb-1 uppercase tracking-wide">Total Balance</p>
              <p className="text-lg font-semibold tabular-nums text-gray-900">{fmtRp(grandBalance)}</p>
            </div>
            <div className="border border-gray-200 rounded-lg bg-white px-4 py-3">
              <p className="text-[11px] text-gray-400 mb-1 uppercase tracking-wide">Total Outstanding Cheque</p>
              <p className="text-lg font-semibold tabular-nums text-gray-900">{fmtRp(grandOutstanding)}</p>
            </div>
            <div className="border border-brand-200 bg-brand-50/40 rounded-lg px-4 py-3">
              <p className="text-[11px] text-gray-400 mb-1 uppercase tracking-wide">Total Available</p>
              <p className="text-lg font-semibold tabular-nums text-brand-700">{fmtRp(grandAvailable)}</p>
            </div>
          </div>

          <div className="border border-gray-200 rounded-lg bg-white overflow-x-auto scrollbar-thin">
            {summaryLoading ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
            ) : summaryRows.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Tidak ada rekening bank.</div>
            ) : (
              <table className="w-full border-collapse whitespace-nowrap text-[13px]">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-left text-[11px] font-medium text-gray-500 uppercase tracking-wide">
                    <th className="px-3 py-2.5">Rekening</th>
                    <th className="px-3 py-2.5">Cabang</th>
                    <th className="px-3 py-2.5 text-right">Balance</th>
                    <th className="px-3 py-2.5 text-right">Outstanding Cheque</th>
                    <th className="px-3 py-2.5 text-right">Available Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {summaryRows.map((r) => (
                    <tr key={r.account_id}
                      className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50 cursor-pointer"
                      onClick={() => navigate(`/finance/bank-accounts/detail?account_id=${r.account_id}`)}>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-gray-800">
                          {r.group_nama ? `${r.group_nama} · ` : ''}{r.account_kode} — {r.account_nama}
                        </div>
                        <div className="text-[11px] text-gray-400">
                          {r.account_no_rek || '-'}
                          {!r.has_akun && (
                            <span className="ml-2 inline-flex items-center gap-1 text-amber-600 font-medium">
                              <AlertTriangle className="w-3 h-3" /> Belum ada Ledger Account
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-gray-600">{r.cabang_nama || 'Semua Cabang'}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-800">{fmtRp(r.balance)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-600">{fmtRp(r.outstanding_cheque)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-brand-700">{fmtRp(r.available_balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* ── Section: Cheque Aging (D6) ── */}
        <section>
          <h2 className="text-[15px] font-semibold text-gray-800 mb-3">Cheque Aging</h2>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <button
              type="button"
              onClick={() => setAgingFilter(null)}
              className={cn('text-left border rounded-lg px-4 py-3 transition-colors',
                agingFilter === null ? 'border-gray-400 ring-2 ring-gray-200 bg-white' : 'border-gray-200 bg-white hover:border-gray-300')}
            >
              <p className="text-[11px] text-gray-400 mb-1 uppercase tracking-wide">Semua</p>
              <p className="text-lg font-semibold tabular-nums text-gray-900">
                {agingSummary.reduce((s, a) => s + a.count, 0)}
              </p>
              <p className="text-[11px] text-gray-500 tabular-nums">{fmtRp(agingSummary.reduce((s, a) => s + a.total, 0))}</p>
            </button>
            {BUCKET_ORDER.map((b) => {
              const item = agingSummary.find((a) => a.bucket === b)
              const c = BUCKET_COLOR[b]
              const active = agingFilter === b
              return (
                <button
                  key={b}
                  type="button"
                  onClick={() => setAgingFilter(b)}
                  className={cn('text-left border rounded-lg px-4 py-3 transition-colors', c.bg,
                    active ? cn('ring-2', c.ring, 'border-transparent') : 'border-transparent hover:opacity-80')}
                >
                  <p className={cn('text-[11px] mb-1 uppercase tracking-wide', c.text)}>{BUCKET_LABEL[b]}</p>
                  <p className={cn('text-lg font-semibold tabular-nums', c.text)}>{item?.count ?? 0}</p>
                  <p className={cn('text-[11px] tabular-nums opacity-80', c.text)}>{fmtRp(item?.total ?? 0)}</p>
                </button>
              )
            })}
          </div>

          <div className="border border-gray-200 rounded-lg bg-white overflow-x-auto scrollbar-thin">
            {agingLoading ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
            ) : agingRows.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Tidak ada cek outstanding.</div>
            ) : (
              <table className="w-full border-collapse whitespace-nowrap text-[13px]">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-left text-[11px] font-medium text-gray-500 uppercase tracking-wide">
                    <th className="px-3 py-2.5">No. Cek</th>
                    <th className="px-3 py-2.5">Rekening</th>
                    <th className="px-3 py-2.5">Tanggal</th>
                    <th className="px-3 py-2.5">Jatuh Tempo</th>
                    <th className="px-3 py-2.5">Payee</th>
                    <th className="px-3 py-2.5 text-right">Jumlah</th>
                    <th className="px-3 py-2.5 text-right">Umur (hari)</th>
                  </tr>
                </thead>
                <tbody>
                  {agingRows.map((r) => (
                    <tr key={r.chq_id} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50">
                      <td className="px-3 py-2 font-mono text-gray-700">{r.chq_nomor}</td>
                      <td className="px-3 py-2 text-gray-600">{r.account_kode}{r.account_nama ? ` — ${r.account_nama}` : ''}</td>
                      <td className="px-3 py-2 text-gray-600">{formatDate(r.chq_tanggal)}</td>
                      <td className="px-3 py-2 text-gray-600">{r.chq_jatuh_tempo ? formatDate(r.chq_jatuh_tempo) : '-'}</td>
                      <td className="px-3 py-2 text-gray-700 max-w-[220px] truncate" title={r.chq_payee}>{r.chq_payee}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-800">{fmtRp(r.chq_amount)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-600">{r.age_days}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* ── Section: Cash Flow Forecast (D3) ── */}
        <section>
          <h2 className="text-[15px] font-semibold text-gray-800 mb-3">Cash Flow Forecast</h2>

          <div className="flex flex-wrap items-end gap-3 mb-3">
            <div className="w-[280px]">
              <label className="block text-xs font-medium text-gray-600 mb-1">Bank Account</label>
              <SmallSelect
                value={forecastAccountId}
                onChange={setForecastAccountId}
                options={accountOpts.map((a) => ({ value: a.value, label: a.group_nama ? `${a.group_nama} — ${a.label}` : a.label }))}
                placeholder={accountOpts.length === 0 ? '— Tidak ada rekening di cabang ini —' : '— Pilih rekening —'}
                panelClassName="max-h-80"
              />
            </div>
            <div className="w-[140px]">
              <label className="block text-xs font-medium text-gray-600 mb-1">Horizon</label>
              <SmallSelect
                value={forecastHorizon}
                onChange={setForecastHorizon}
                options={[{ value: '30', label: '30 Hari' }, { value: '60', label: '60 Hari' }, { value: '90', label: '90 Hari' }]}
              />
            </div>
          </div>

          {!forecastAccountId ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400 border border-gray-200 rounded-lg bg-white">
              Pilih rekening bank untuk melihat proyeksi arus kas.
            </div>
          ) : forecastLoading ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400 border border-gray-200 rounded-lg bg-white">Memuat...</div>
          ) : !forecast ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400 border border-gray-200 rounded-lg bg-white">Gagal memuat forecast.</div>
          ) : (
            <div className="border border-gray-200 rounded-lg bg-white p-4 flex flex-col gap-4">
              <div className="flex items-start gap-2 text-[12px] text-gray-500 italic bg-gray-50 border border-gray-200 rounded-md px-3 py-2">
                <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                <span>{forecast.disclaimer}</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="border border-gray-200 rounded-lg px-4 py-3">
                  <p className="text-[11px] text-gray-400 mb-1 uppercase tracking-wide">Saldo Saat Ini</p>
                  <p className="text-lg font-semibold tabular-nums text-gray-900">{fmtRp(forecast.current_balance)}</p>
                </div>
                <div className="border border-gray-200 rounded-lg px-4 py-3">
                  <p className="text-[11px] text-gray-400 mb-1 uppercase tracking-wide">Rata-rata Net Harian (90 hari)</p>
                  <p className={cn('text-lg font-semibold tabular-nums', forecast.avg_daily_net_90d >= 0 ? 'text-green-600' : 'text-red-600')}>
                    {fmtRp(forecast.avg_daily_net_90d)}
                  </p>
                </div>
                <div className="border border-gray-200 rounded-lg px-4 py-3">
                  <p className="text-[11px] text-gray-400 mb-1 uppercase tracking-wide">Cek Tanpa Jatuh Tempo</p>
                  <p className="text-lg font-semibold tabular-nums text-gray-900">{fmtRp(forecast.unscheduled_cheque_total)}</p>
                </div>
              </div>

              <div>
                <p className="text-[12px] font-medium text-gray-600 mb-2">Proyeksi Saldo</p>
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart data={forecast.days} margin={{ top: 4, right: 12, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="forecastFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#465fff" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#465fff" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                    <XAxis dataKey="date" tickFormatter={(d: string) => formatDate(d)} tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => v.toLocaleString('id-ID')} />
                    <Tooltip
                      formatter={(value) => fmtRp(value as number)}
                      labelFormatter={(d) => formatDate(String(d))}
                      contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e5e7eb' }}
                    />
                    <Area type="monotone" dataKey="projected_balance" name="Proyeksi Saldo" stroke="#465fff" fill="url(#forecastFill)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <div>
                <p className="text-[12px] font-medium text-gray-600 mb-2">Cek yang Akan Cair dalam Periode Ini</p>
                <div className="border border-gray-200 rounded-lg overflow-x-auto scrollbar-thin">
                  {forecast.scheduled_cheques.length === 0 ? (
                    <div className="flex items-center justify-center py-6 text-[13px] text-gray-400">Tidak ada cek terjadwal cair dalam periode ini.</div>
                  ) : (
                    <table className="w-full border-collapse whitespace-nowrap text-[13px]">
                      <thead>
                        <tr className="bg-gray-50 border-b border-gray-200 text-left text-[11px] font-medium text-gray-500 uppercase tracking-wide">
                          <th className="px-3 py-2">No. Cek</th>
                          <th className="px-3 py-2">Jatuh Tempo</th>
                          <th className="px-3 py-2">Payee</th>
                          <th className="px-3 py-2 text-right">Jumlah</th>
                        </tr>
                      </thead>
                      <tbody>
                        {forecast.scheduled_cheques.map((c) => (
                          <tr key={c.chq_id} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50">
                            <td className="px-3 py-2 font-mono text-gray-700">{c.chq_nomor}</td>
                            <td className="px-3 py-2 text-gray-600">{c.chq_jatuh_tempo ? formatDate(c.chq_jatuh_tempo) : '-'}</td>
                            <td className="px-3 py-2 text-gray-700 max-w-[240px] truncate" title={c.chq_payee}>{c.chq_payee}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-gray-800">{fmtRp(c.chq_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
