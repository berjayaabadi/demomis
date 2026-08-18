import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { RefreshCw, ChevronDown, Check, Save } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarGhostButton } from '@/components/ui/page-layout'
import { type Cabang } from '@/components/ui/cabang-select'
import { fmtNum, varianceColor } from './counting-shared'

// ─── CountingHistoryPage ────────────────────────────────────────────────────
// Riwayat opname per gudang — "kapan terakhir dihitung", turunan query dari
// counting_header/counting_detail (bukan tabel/log baru). Menjawab pertanyaan
// yang belum terjawab list Counting biasa: gudang mana yang SUDAH LAMA tidak
// diopname, vs yang rutin dihitung.
//   /inventory/counting/history

interface CabangListResponse { success: boolean; results: Cabang[] }

interface HistoryRow {
  gudang:            string
  gudang_nama:       string
  last_counted_date: string | null
  total_counting:    number
  total_posted:      number
  last_posted_no:    string | null
  last_posted_id:    string | null
  last_posted_date:  string | null
  last_posted_variance_qty:   number | null
  last_posted_variance_value: number | null
}

interface ScheduleRow {
  abc_class:       'A' | 'B' | 'C'
  interval_days:   number | null
  last_counted_at: string | null
  days_since:      number | null
  is_due:          boolean
  produk_count:    number
}

interface AccuracySummary {
  total_counting: number
  total_bersih:   number
  akurasi_persen: number | null
  total_variance_value_abs: number
  total_not_counted_lines: number
}
interface AccuracyTrendRow {
  bulan: string
  total_counting: number
  total_variance_qty: number
  total_variance_value_abs: number
  total_variance_value: number
}
interface AccuracyTopRow {
  produk_kode: string | null
  produk_nama: string | null
  jumlah_kejadian: number
  total_qty_variance_abs: number
  total_value_variance_abs: number
}

function daysSince(dateStr: string | null): number | null {
  if (!dateStr) return null
  const then = new Date(dateStr).getTime()
  if (isNaN(then)) return null
  return Math.floor((Date.now() - then) / 86_400_000)
}

export default function CountingHistoryPage() {
  const navigate = useNavigate()
  const { user } = useAuth()

  const [data, setData]       = useState<HistoryRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // Jadwal cycle count (manual trigger — reminder saja, tanpa cron).
  const [schedule, setSchedule]         = useState<ScheduleRow[]>([])
  const [scheduleEdits, setScheduleEdits] = useState<Record<string, string>>({})
  const [scheduleSaving, setScheduleSaving] = useState<string | null>(null)

  // Ringkasan akurasi opname (variance %, tren).
  const [accSummary, setAccSummary] = useState<AccuracySummary | null>(null)
  const [accTrend, setAccTrend]     = useState<AccuracyTrendRow[]>([])
  const [accTop, setAccTop]         = useState<AccuracyTopRow[]>([])

  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<CabangListResponse>(API.cabangList)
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

  const fetchData = useCallback(async (cab: string) => {
    if (!cab) return
    setLoading(true); setError(null)
    try {
      const r = await apiFetch<{ success: boolean; results: HistoryRow[]; message?: string }>(
        `${API.countingHistoryByGudang}?cabang=${cab}`
      )
      if (!r.success) { setError(r.message || 'Gagal memuat data.'); setData([]) }
      else setData(r.results ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  const fetchSchedule = useCallback(async (cab: string) => {
    if (!cab) return
    try {
      const r = await apiFetch<{ success: boolean; results: ScheduleRow[] }>(`${API.countingSchedule}?cabang=${cab}`)
      if (r.success) { setSchedule(r.results ?? []); setScheduleEdits({}) }
    } catch { /* silent — panel sekunder, tidak menghalangi halaman utama */ }
  }, [])

  const fetchAccuracy = useCallback(async (cab: string) => {
    if (!cab) return
    try {
      const r = await apiFetch<{ success: boolean; summary: AccuracySummary; trend: AccuracyTrendRow[]; top_variance: AccuracyTopRow[] }>(
        `${API.countingAccuracyDashboard}?cabang=${cab}&months=6`
      )
      if (r.success) { setAccSummary(r.summary); setAccTrend(r.trend ?? []); setAccTop(r.top_variance ?? []) }
    } catch { /* silent */ }
  }, [])

  useEffect(() => {
    fetchData(selectedCabang)
    fetchSchedule(selectedCabang)
    fetchAccuracy(selectedCabang)
  }, [fetchData, fetchSchedule, fetchAccuracy, selectedCabang])

  async function saveSchedule(abcClass: 'A' | 'B' | 'C') {
    const raw = abcClass in scheduleEdits ? scheduleEdits[abcClass] : String(schedule.find((s) => s.abc_class === abcClass)?.interval_days ?? '')
    setScheduleSaving(abcClass)
    try {
      const r = await apiFetch<{ success: boolean; message?: string }>(
        API.countingScheduleSave,
        { method: 'POST', body: toFormBody({ cabang: selectedCabang, abc_class: abcClass, interval_days: raw }) }
      )
      if (!r.success) { toast.error(r.message || 'Gagal menyimpan jadwal.'); return }
      toast.success(r.message || 'Jadwal tersimpan.')
      fetchSchedule(selectedCabang)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setScheduleSaving(null) }
  }

  const selectedCabangNama = cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama
    || user?.user_cabangnama || '—'

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Counting', href: '#/inventory/counting' }, { label: 'Riwayat per Gudang' }]}
        title="Riwayat Opname per Gudang"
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
        <ToolbarGhostButton
          icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}
          onClick={() => { fetchData(selectedCabang); fetchSchedule(selectedCabang); fetchAccuracy(selectedCabang) }}
        >
          <span className="hidden sm:inline">Refresh</span>
        </ToolbarGhostButton>
      </Toolbar>

      {/* ── Jadwal cycle count (reminder manual, tanpa cron) ─────────────── */}
      <div className="mb-3 flex-shrink-0">
        <h3 className="text-[12px] font-semibold text-gray-600 mb-1.5">Jadwal Cycle Count (per Kelas ABC)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {schedule.map((s) => (
            <div key={s.abc_class} className={cn(
              'border rounded-lg px-3 py-2 text-[12px]',
              s.is_due ? 'border-orange-300 bg-orange-50' : 'border-gray-200'
            )}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-gray-800">Kelas {s.abc_class}</span>
                <span className="text-gray-400">{s.produk_count} produk</span>
              </div>
              <div className="flex items-center gap-1.5 mb-1">
                <input
                  type="number"
                  min="1"
                  value={s.abc_class in scheduleEdits ? scheduleEdits[s.abc_class] : (s.interval_days ?? '')}
                  onChange={(e) => setScheduleEdits((prev) => ({ ...prev, [s.abc_class]: e.target.value }))}
                  placeholder="tanpa jadwal"
                  className="w-20 h-7 px-1.5 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400"
                />
                <span className="text-gray-500">hari</span>
                <button
                  type="button"
                  onClick={() => saveSchedule(s.abc_class)}
                  disabled={scheduleSaving === s.abc_class}
                  className="ml-auto p-1 text-gray-400 hover:text-brand-600 disabled:opacity-50"
                  title="Simpan"
                >
                  <Save className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className={cn('text-[11px]', s.is_due ? 'text-orange-600 font-medium' : 'text-gray-400')}>
                {s.interval_days == null
                  ? 'Belum ada jadwal'
                  : s.last_counted_at == null
                    ? 'Belum pernah dihitung — jatuh tempo'
                    : s.is_due
                      ? `Jatuh tempo (${s.days_since} hari sejak terakhir)`
                      : `Terakhir ${s.days_since} hari lalu`}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Ringkasan akurasi opname (6 bulan terakhir) ──────────────────── */}
      {accSummary && accSummary.total_counting > 0 && (
        <div className="mb-3 flex-shrink-0">
          <h3 className="text-[12px] font-semibold text-gray-600 mb-1.5">Akurasi Opname (6 Bulan Terakhir)</h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-2">
            <div className="border border-gray-200 rounded-lg px-3 py-2 text-[12px]">
              <div className="text-gray-400">Total Opname</div>
              <div className="font-semibold text-gray-800">{accSummary.total_counting}</div>
            </div>
            <div className="border border-gray-200 rounded-lg px-3 py-2 text-[12px]">
              <div className="text-gray-400" title="Dokumen TANPA satu pun baris berselisih — bukan lagi jumlah selisih bersih (yang bisa 0 walau ada baris + dan − yang saling menutup)">Tanpa Selisih</div>
              <div className="font-semibold text-gray-800">{accSummary.total_bersih}</div>
            </div>
            <div className="border border-gray-200 rounded-lg px-3 py-2 text-[12px]">
              <div className="text-gray-400">Akurasi</div>
              <div className={cn('font-semibold', (accSummary.akurasi_persen ?? 0) >= 90 ? 'text-emerald-600' : 'text-orange-600')}>
                {accSummary.akurasi_persen == null ? '-' : `${accSummary.akurasi_persen}%`}
              </div>
            </div>
            <div className="border border-gray-200 rounded-lg px-3 py-2 text-[12px]">
              <div className="text-gray-400">Total Nilai Selisih</div>
              <div className="font-semibold text-gray-800">Rp {fmtNum(accSummary.total_variance_value_abs)}</div>
            </div>
            <div className="border border-gray-200 rounded-lg px-3 py-2 text-[12px]">
              <div className="text-gray-400" title="Baris opname Posted yang qty_counted-nya tidak pernah diisi — dianggap tidak berubah, bukan berarti sudah dicek">Baris Belum Dihitung</div>
              <div className={cn('font-semibold', accSummary.total_not_counted_lines > 0 ? 'text-amber-600' : 'text-gray-800')}>
                {accSummary.total_not_counted_lines}
              </div>
            </div>
          </div>
          {accTrend.length > 0 && (
            <div className="mb-2 border border-gray-200 rounded-lg overflow-hidden overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead className="bg-gray-50 text-gray-500">
                  <tr>
                    <th className="text-left px-2.5 py-1.5">Bulan</th>
                    <th className="text-right px-2.5 py-1.5">Jumlah Opname</th>
                    <th className="text-right px-2.5 py-1.5">Selisih Qty</th>
                    <th className="text-right px-2.5 py-1.5">Selisih Nilai</th>
                  </tr>
                </thead>
                <tbody>
                  {accTrend.map((t) => (
                    <tr key={t.bulan} className="border-t border-gray-100">
                      <td className="px-2.5 py-1.5 font-medium text-gray-700">{t.bulan}</td>
                      <td className="text-right px-2.5 py-1.5 tabular-nums">{t.total_counting}</td>
                      <td className={cn('text-right px-2.5 py-1.5 tabular-nums font-medium', varianceColor(t.total_variance_qty))}>{fmtNum(t.total_variance_qty)}</td>
                      <td className={cn('text-right px-2.5 py-1.5 tabular-nums font-medium', varianceColor(t.total_variance_value))}>Rp {fmtNum(t.total_variance_value_abs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {accTop.length > 0 && (
            <details className="text-[12px]">
              <summary className="cursor-pointer text-gray-500 hover:text-gray-700">
                {accTop.length} produk paling sering selisih — lihat detail
              </summary>
              <div className="mt-2 border border-gray-200 rounded-lg overflow-hidden">
                <table className="w-full text-[12px]">
                  <thead className="bg-gray-50 text-gray-500">
                    <tr>
                      <th className="text-left px-2.5 py-1.5">Produk</th>
                      <th className="text-right px-2.5 py-1.5">Kejadian</th>
                      <th className="text-right px-2.5 py-1.5">Total |Selisih Qty|</th>
                      <th className="text-right px-2.5 py-1.5">Total |Nilai|</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accTop.map((p, i) => (
                      <tr key={i} className="border-t border-gray-100">
                        <td className="px-2.5 py-1.5">{p.produk_kode} — {p.produk_nama}</td>
                        <td className="text-right px-2.5 py-1.5 tabular-nums">{p.jumlah_kejadian}</td>
                        <td className="text-right px-2.5 py-1.5 tabular-nums">{fmtNum(p.total_qty_variance_abs)}</td>
                        <td className="text-right px-2.5 py-1.5 tabular-nums">Rp {fmtNum(p.total_value_variance_abs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<HistoryRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.gudang}
          emptyMessage="Tidak ada gudang aktif untuk cabang ini."
          onRowClick={(r) => r.last_posted_id && navigate(`/inventory/counting/detail?counting_id=${r.last_posted_id}`)}
          columns={[
            { key: 'gudang_nama', header: 'Gudang', className: 'w-[200px]', cell: (r) => <span className="font-medium text-gray-800">{r.gudang_nama}</span> },
            {
              key: 'last_counted_date', header: 'Terakhir Dihitung', className: 'w-[160px]',
              cell: (r) => {
                if (!r.last_counted_date) return <span className="text-red-500 font-medium">Belum pernah</span>
                const days = daysSince(r.last_counted_date)
                const stale = days !== null && days > 90
                return (
                  <span className={cn(stale && 'text-orange-600 font-medium')}>
                    {formatDate(r.last_counted_date)}
                    {days !== null && <span className="text-gray-400 text-[11px]"> ({days} hari lalu)</span>}
                  </span>
                )
              },
            },
            { key: 'total_counting', header: 'Total Worksheet', className: 'w-[120px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-600">{r.total_counting}</span> },
            { key: 'total_posted', header: 'Selesai Diposting', className: 'w-[130px]', align: 'right', cell: (r) => <span className="tabular-nums text-gray-600">{r.total_posted}</span> },
            {
              key: 'last_posted_no', header: 'Opname Posted Terakhir', className: 'w-[160px]',
              cell: (r) => r.last_posted_no ? <span className="text-brand-600 font-mono text-xs">{r.last_posted_no}</span> : <span className="text-gray-300">-</span>,
            },
            {
              key: 'last_posted_variance_qty', header: 'Selisih Terakhir', className: 'w-[140px]', align: 'right',
              cell: (r) => r.last_posted_id ? (
                <span className={cn('font-medium tabular-nums', varianceColor(r.last_posted_variance_qty))}>
                  {fmtNum(r.last_posted_variance_qty)} · {fmtNum(r.last_posted_variance_value)}
                </span>
              ) : <span className="text-gray-300">-</span>,
            },
          ]}
        />
      </div>
    </div>
  )
}
