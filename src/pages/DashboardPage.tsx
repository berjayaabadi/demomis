import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useCabangList, CabangSelect } from '@/components/ui/cabang-select'
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  RadialBarChart, RadialBar, PolarAngleAxis,
} from 'recharts'
import { Calendar, Users, UserCheck, UserX, RefreshCw, TrendingUp, Activity, ClipboardList } from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────
interface Kpi {
  total_appointment: number
  total_datang: number
  total_selesai: number
  total_tidak_datang: number
  total_batal: number
  total_jadwal_ulang: number
  leads_active: number
  leads_converted: number
  leads_new: number
  customer_new: number
}

interface DailyPoint { date: string; total: number; datang: number; selesai: number }
interface StatusPoint { status: string; total: number }
interface TreatmentPoint { name: string; total: number }
interface SalesAchievement { kategori: string; target: number; pencapaian: number; prosentase: number }

interface DashboardData {
  success: boolean
  period: { from: string; to: string }
  kpi: Kpi
  daily_trend: DailyPoint[]
  status_breakdown: StatusPoint[]
  leads_funnel: StatusPoint[]
  top_treatments: TreatmentPoint[]
  sales_achievement: SalesAchievement[]
}

// ─── Color palette ────────────────────────────────────────────────────────────
const STATUS_COLORS: Record<string, string> = {
  Reservasi:           '#60a5fa',
  Confirmed:           '#34d399',
  Datang:              '#a78bfa',
  Selesai:             '#10b981',
  'Tidak Datang':      '#f87171',
  'Jadwal Ulang':      '#fb923c',
  'Batal: Sakit':      '#fca5a5',
  'Batal: Keluar Kota':'#fcd34d',
  'Batal: No Feedback':'#d1d5db',
  'Batal: Salah Input':'#e5e7eb',
}
const LEADS_COLORS: Record<string, string> = {
  New:            '#60a5fa',
  Contacted:      '#34d399',
  Appointment:    '#a78bfa',
  Qualified:      '#10b981',
  Converted:      '#059669',
  Lost:           '#f87171',
  Cancel:         '#fca5a5',
  'Not Interested':'#d1d5db',
}
const CHART_COLORS = ['#6366f1','#10b981','#f59e0b','#ef4444','#8b5cf6','#14b8a6']
const KATEGORI_COLORS: Record<string, string> = {
  'Retail':    '#a3d977',
  'Medis':     '#6d8de8',
  'Non Medis': '#f0a860',
  'Surgery':   '#e879a8',
}
const GAUGE_TOTAL_COLOR = '#b06a3a'

// Format angka besar ala Indonesia: 250.000.000 -> "250Jt", 250.000 -> "250rb".
// Desimal cuma muncul kalau perlu (bukan bulat), maks 2 angka di belakang koma.
function trimDecimals(n: number): string {
  return n.toFixed(2).replace(/\.?0+$/, '')
}
function fmtCompact(v: number): string {
  const abs = Math.abs(v)
  if (abs >= 1_000_000_000) return `${trimDecimals(v / 1_000_000_000)}M`
  if (abs >= 1_000_000)     return `${trimDecimals(v / 1_000_000)}Jt`
  if (abs >= 1_000)         return `${trimDecimals(v / 1_000)}rb`
  return trimDecimals(v)
}

// ─── Helper: short date label ─────────────────────────────────────────────────
function shortDate(d: string) {
  const parts = d.split('-')
  return `${parts[2]}/${parts[1]}`
}

// ─── Stat Card ────────────────────────────────────────────────────────────────
function StatCard({
  label, value, sub, icon, color, loading, onClick, title,
}: {
  label: string
  value: number | string
  sub?: string
  icon: React.ReactNode
  color: string
  loading?: boolean
  /** Jika diisi, card menjadi tombol (drill-down). Tanpa ini card tetap statis. */
  onClick?: () => void
  title?: string
}) {
  const inner = (
    <>
      <div className={`w-11 h-11 rounded-lg flex items-center justify-center flex-shrink-0 ${color}`}>
        {icon}
      </div>
      <div className="min-w-0 text-left">
        <p className="text-[12px] text-gray-500 leading-none">{label}</p>
        {loading ? (
          <div className="h-7 w-16 bg-gray-100 animate-pulse rounded mt-1" />
        ) : (
          <p className="text-2xl font-bold text-gray-800 leading-tight mt-0.5">{value}</p>
        )}
        {sub && <p className="text-[11px] text-gray-400 mt-0.5">{sub}</p>}
      </div>
    </>
  )

  const base = 'bg-white rounded-xl border border-gray-200 shadow-sm px-5 py-4 flex items-center gap-4'

  if (!onClick) {
    return <div className={base}>{inner}</div>
  }

  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={cn(
        base,
        'w-full cursor-pointer transition-colors hover:bg-gray-50 hover:border-brand-300',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400',
      )}
    >
      {inner}
    </button>
  )
}

// ─── Section title ────────────────────────────────────────────────────────────
function SectionTitle({ title }: { title: string }) {
  return <h3 className="text-[13px] font-semibold text-gray-700 mb-3">{title}</h3>
}

// ─── Custom Pie label ─────────────────────────────────────────────────────────
function PieLabel({ cx, cy, midAngle, innerRadius, outerRadius, percent }: any) {
  if (percent < 0.05) return null
  const RADIAN = Math.PI / 180
  const radius = innerRadius + (outerRadius - innerRadius) * 0.5
  const x = cx + radius * Math.cos(-midAngle * RADIAN)
  const y = cy + radius * Math.sin(-midAngle * RADIAN)
  return (
    <text x={x} y={y} fill="white" textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={600}>
      {`${(percent * 100).toFixed(0)}%`}
    </text>
  )
}

// ─── Gauge (speedometer) chart — half-circle radial progress ─────────────────
function GaugeChart({
  label, value, max, color, valueLabel,
}: {
  label: string
  value: number
  max: number
  color: string
  valueLabel: string
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  const data = [{ name: label, value: pct, fill: color }]
  return (
    <div className="flex flex-col items-center">
      <p className="text-[12px] font-semibold text-gray-500 tracking-wide mb-1">{label}</p>
      <div className="relative w-full" style={{ height: 110 }}>
        <ResponsiveContainer width="100%" height="100%">
          <RadialBarChart
            width={200} height={110}
            cx="50%" cy="100%"
            innerRadius="140%" outerRadius="220%"
            barSize={14}
            startAngle={180} endAngle={0}
            data={data}
          >
            <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
            <RadialBar
              background={{ fill: '#e8e4de' }}
              dataKey="value"
              cornerRadius={7}
              angleAxisId={0}
            />
          </RadialBarChart>
        </ResponsiveContainer>
        <div className="absolute inset-x-0 bottom-2 flex justify-center">
          <span className="text-[15px] font-bold" style={{ color }}>{valueLabel}</span>
        </div>
        <div className="absolute left-2 bottom-0 text-[9px] text-gray-400">0</div>
        <div className="absolute right-2 bottom-0 text-[9px] text-gray-400">{fmtCompact(max)}</div>
      </div>
    </div>
  )
}

// ─── Date helpers ─────────────────────────────────────────────────────────────
function todayStr() {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
function firstOfMonthStr() {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-01`
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function DashboardPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [data, setData]       = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [dateFrom,      setDateFrom]      = useState(firstOfMonthStr)
  const [dateTo,        setDateTo]        = useState(todayStr)
  const [dateFromInput, setDateFromInput] = useState(firstOfMonthStr)
  const [dateToInput,   setDateToInput]   = useState(todayStr)

  const fetchData = useCallback(async (cabang: string, from: string, to: string) => {
    if (!cabang) return
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch<DashboardData>(
        `${API.dashboardStats}?cabang=${encodeURIComponent(cabang)}&date_from=${from}&date_to=${to}`
      )
      if (!res.success) throw new Error('Gagal memuat data')
      setData(res)
    } catch {
      setError('Gagal memuat data dashboard')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selectedCabang) fetchData(selectedCabang, dateFrom, dateTo)
  }, [selectedCabang, fetchData])

  function handleReload() {
    setDateFrom(dateFromInput)
    setDateTo(dateToInput)
    fetchData(selectedCabang, dateFromInput, dateToInput)
  }

  const kpi = data?.kpi
  const hadir_rate = kpi && kpi.total_appointment > 0
    ? Math.round((kpi.total_datang / kpi.total_appointment) * 100)
    : 0

  /**
   * Drill-down: buka Appointment List dengan filter yang sama persis dengan
   * angka yang diklik — rentang tanggal yang SUDAH diterapkan (bukan draft di
   * input), cabang yang sedang aktif, dan status card tsb.
   * 'Semua' untuk Total Appointment; 'Batal' adalah alias 4 jenis pembatalan.
   */
  function drillDown(status: string) {
    const params = new URLSearchParams({
      date_from: dateFrom,
      date_to:   dateTo,
      status,
      cabang:    selectedCabang,
    })
    navigate(`/appointment/list?${params.toString()}`)
  }

  return (
    <div className="flex flex-col gap-5 p-5">

      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-xs text-gray-400">Selamat datang, <span className="font-medium text-gray-600">{user?.user_nama}</span></p>
          <h1 className="text-xl font-bold text-gray-800 mt-0.5">Dashboard</h1>
          {/* Date picker + Reload */}
          <div className="flex items-center gap-1.5 mt-1.5">
            <span className="text-[12px] text-gray-500 flex-shrink-0">Dari</span>
            <input
              type="date"
              value={dateFromInput}
              onChange={(e) => setDateFromInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleReload()}
              className="h-7 px-2 border border-gray-300 rounded-md bg-white text-[12px] text-gray-700 outline-none focus:border-blue-400"
            />
            <span className="text-[12px] text-gray-500 flex-shrink-0">s/d</span>
            <input
              type="date"
              value={dateToInput}
              onChange={(e) => setDateToInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleReload()}
              className="h-7 px-2 border border-gray-300 rounded-md bg-white text-[12px] text-gray-700 outline-none focus:border-blue-400"
            />
            <button
              onClick={handleReload}
              disabled={loading}
              className="h-7 px-2.5 flex items-center gap-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[12px] font-medium rounded-md transition-colors"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              Reload
            </button>
          </div>
        </div>
        <CabangSelect
          cabangList={cabangList}
          selectedCabang={selectedCabang}
          selectedCabangNama={selectedCabangNama}
          onChange={(k) => { setSelectedCabang(k) }}
        />
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-600 text-sm rounded-lg px-4 py-3">{error}</div>
      )}

      {/* Pencapaian Target — tabel + pie chart + gauge (paling atas) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">

        {/* a. Tabel Pencapaian Target */}
        <div className="xl:col-span-1 bg-white rounded-xl border border-gray-200 shadow-sm p-5">
          <SectionTitle title="Pencapaian Target" />
          {loading ? (
            <div className="h-48 bg-gray-50 animate-pulse rounded-lg" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="border-b border-gray-200 text-gray-500">
                    <th className="text-left font-medium py-2 pr-2">Kategori</th>
                    <th className="text-right font-medium py-2 px-2">Target</th>
                    <th className="text-right font-medium py-2 px-2">Pencapaian</th>
                    <th className="text-right font-medium py-2 pl-2">%</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.sales_achievement ?? []).map((r) => (
                    <tr key={r.kategori} className="border-b border-gray-100 last:border-0">
                      <td className="py-2 pr-2 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: KATEGORI_COLORS[r.kategori] ?? '#9ca3af' }} />
                        {r.kategori}
                      </td>
                      <td className="text-right py-2 px-2 text-gray-600 tabular-nums">{fmtCompact(r.target)}</td>
                      <td className="text-right py-2 px-2 text-gray-800 font-medium tabular-nums">{fmtCompact(r.pencapaian)}</td>
                      <td className={`text-right py-2 pl-2 font-semibold tabular-nums ${r.prosentase >= 100 ? 'text-emerald-600' : r.prosentase >= 70 ? 'text-amber-600' : 'text-red-500'}`}>
                        {r.prosentase.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                  {(data?.sales_achievement ?? []).length === 0 && (
                    <tr><td colSpan={4} className="text-center py-6 text-gray-400">Belum ada data target/pencapaian.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* b. Pie chart pencapaian per kategori */}
        <div className="xl:col-span-1 bg-white rounded-xl border border-gray-200 shadow-sm p-5">
          <SectionTitle title="Pencapaian per Kategori" />
          {loading ? (
            <div className="h-48 bg-gray-50 animate-pulse rounded-lg" />
          ) : (data?.sales_achievement ?? []).filter((r) => r.pencapaian > 0).length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-gray-400 text-sm">
              Belum ada data pencapaian.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={(data?.sales_achievement ?? []).filter((r) => r.pencapaian > 0)}
                  dataKey="pencapaian"
                  nameKey="kategori"
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  labelLine={false}
                  label={PieLabel}
                >
                  {(data?.sales_achievement ?? []).filter((r) => r.pencapaian > 0).map((entry, i) => (
                    <Cell key={i} fill={KATEGORI_COLORS[entry.kategori] ?? CHART_COLORS[i % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e5e7eb' }}
                  formatter={(v, name) => [fmtCompact(Number(v)), name]}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} iconSize={10} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* c. Gauge chart per kategori + total achievement */}
        <div className="xl:col-span-1 bg-[#f7f3ee] rounded-xl border border-gray-200 shadow-sm p-5">
          {loading ? (
            <div className="h-48 bg-gray-100 animate-pulse rounded-lg" />
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2">
                {(data?.sales_achievement ?? []).slice(0, 3).map((r) => (
                  <GaugeChart
                    key={r.kategori}
                    label={r.kategori.toUpperCase()}
                    value={r.pencapaian}
                    max={Math.max(r.target, r.pencapaian) * 1.15 || 1}
                    color={KATEGORI_COLORS[r.kategori] ?? '#9ca3af'}
                    valueLabel={fmtCompact(r.pencapaian)}
                  />
                ))}
              </div>
              <p className="text-center text-[13px] font-semibold text-gray-600 mt-2">TOTAL ACHIEVEMENT</p>
              <div className="flex justify-center">
                <div className="w-1/3">
                  <GaugeChart
                    label=""
                    value={(data?.sales_achievement ?? []).reduce((s, r) => s + r.pencapaian, 0)}
                    max={((data?.sales_achievement ?? []).reduce((s, r) => s + Math.max(r.target, r.pencapaian), 0) * 1.1) || 1}
                    color={GAUGE_TOTAL_COLOR}
                    valueLabel={fmtCompact((data?.sales_achievement ?? []).reduce((s, r) => s + r.pencapaian, 0))}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* KPI Cards — Row 1: Appointment. Diklik → buka Appointment List
          dengan filter tanggal + cabang + status yang sama. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatCard label="Total Appointment" value={kpi?.total_appointment ?? 0} icon={<Calendar className="w-5 h-5 text-white" />} color="bg-blue-500" loading={loading}
          onClick={() => drillDown('Semua')} title="Lihat semua appointment pada rentang tanggal ini" />
        <StatCard label="Hadir (Datang)" value={kpi?.total_datang ?? 0} sub={`${hadir_rate}% hadir rate`} icon={<UserCheck className="w-5 h-5 text-white" />} color="bg-violet-500" loading={loading}
          onClick={() => drillDown('Datang')} title="Lihat appointment berstatus Datang" />
        <StatCard label="Selesai" value={kpi?.total_selesai ?? 0} icon={<Activity className="w-5 h-5 text-white" />} color="bg-emerald-500" loading={loading}
          onClick={() => drillDown('Selesai')} title="Lihat appointment berstatus Selesai" />
        <StatCard label="Tidak Datang" value={kpi?.total_tidak_datang ?? 0} icon={<UserX className="w-5 h-5 text-white" />} color="bg-red-400" loading={loading}
          onClick={() => drillDown('Tidak Datang')} title="Lihat appointment berstatus Tidak Datang" />
        <StatCard label="Jadwal Ulang" value={kpi?.total_jadwal_ulang ?? 0} icon={<ClipboardList className="w-5 h-5 text-white" />} color="bg-orange-400" loading={loading}
          onClick={() => drillDown('Jadwal Ulang')} title="Lihat appointment berstatus Jadwal Ulang" />
        <StatCard label="Batal" value={kpi?.total_batal ?? 0} icon={<UserX className="w-5 h-5 text-white" />} color="bg-gray-400" loading={loading}
          onClick={() => drillDown('Batal')} title="Lihat semua jenis pembatalan" />
      </div>

      {/* KPI Cards — Row 2: Leads & Customer */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Leads Aktif" value={kpi?.leads_active ?? 0} icon={<Users className="w-5 h-5 text-white" />} color="bg-sky-500" loading={loading} />
        <StatCard label="Leads Baru (Periode)" value={kpi?.leads_new ?? 0} icon={<TrendingUp className="w-5 h-5 text-white" />} color="bg-cyan-500" loading={loading} />
        <StatCard label="Converted (Periode)" value={kpi?.leads_converted ?? 0} icon={<UserCheck className="w-5 h-5 text-white" />} color="bg-teal-500" loading={loading} />
        <StatCard label="Customer Baru (Periode)" value={kpi?.customer_new ?? 0} icon={<UserCheck className="w-5 h-5 text-white" />} color="bg-indigo-500" loading={loading} />
      </div>

      {/* Charts — Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

        {/* Daily trend — area chart, takes 2/3 */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200 shadow-sm p-5">
          <SectionTitle title="Tren Appointment (14 Hari Terakhir)" />
          {loading ? (
            <div className="h-48 bg-gray-50 animate-pulse rounded-lg" />
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={data?.daily_trend ?? []} margin={{ top: 4, right: 12, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradTotal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.25}/>
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="gradDatang" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.25}/>
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e5e7eb' }}
                  labelFormatter={(v) => `Tanggal: ${v}`}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area type="monotone" dataKey="total"   name="Total" stroke="#6366f1" fill="url(#gradTotal)"  strokeWidth={2} dot={false} />
                <Area type="monotone" dataKey="datang"  name="Hadir" stroke="#10b981" fill="url(#gradDatang)" strokeWidth={2} dot={false} />
                <Area type="monotone" dataKey="selesai" name="Selesai" stroke="#f59e0b" fill="none" strokeWidth={1.5} strokeDasharray="4 2" dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Status breakdown — pie chart, takes 1/3 */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
          <SectionTitle title="Status Appointment" />
          {loading ? (
            <div className="h-48 bg-gray-50 animate-pulse rounded-lg" />
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={data?.status_breakdown ?? []}
                  dataKey="total"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  labelLine={false}
                  label={PieLabel}
                >
                  {(data?.status_breakdown ?? []).map((entry, i) => (
                    <Cell key={i} fill={STATUS_COLORS[entry.status] ?? CHART_COLORS[i % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e5e7eb' }}
                  formatter={(v, name) => [v, name]}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} iconSize={10} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Charts — Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Top treatments bar chart */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
          <SectionTitle title="Top 5 Treatment (Periode Ini)" />
          {loading ? (
            <div className="h-44 bg-gray-50 animate-pulse rounded-lg" />
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={data?.top_treatments ?? []} layout="vertical" margin={{ left: 10, right: 20, top: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f0f0f0" />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e5e7eb' }} />
                <Bar dataKey="total" name="Appointment" radius={[0, 4, 4, 0]}>
                  {(data?.top_treatments ?? []).map((_, i) => (
                    <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Leads funnel bar chart */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
          <SectionTitle title="Leads per Status" />
          {loading ? (
            <div className="h-44 bg-gray-50 animate-pulse rounded-lg" />
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={data?.leads_funnel ?? []} margin={{ top: 4, right: 12, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="status" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e5e7eb' }} />
                <Bar dataKey="total" name="Leads" radius={[4, 4, 0, 0]}>
                  {(data?.leads_funnel ?? []).map((entry, i) => (
                    <Cell key={i} fill={LEADS_COLORS[entry.status] ?? CHART_COLORS[i % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

    </div>
  )
}
