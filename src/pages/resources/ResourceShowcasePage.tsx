import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { RefreshCw, ImageDown } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { useAuth } from '@/context/AuthContext'
import { buildShowcasePoster } from './showcasePoster'

const ROLES = ['Dokter', 'Terapis', 'Semua']
const BASE_URL = '/api-backend'

interface ResourceCard {
  user_id: string
  user_name: string
  user_nama: string
  user_pict: string | null
  cabang: string
  jadwal_hari_ini: string
  schedule_timefrom_hari_ini: string
  schedule_timeto_hari_ini: string
  total_tindakan_hari_ini: string | number
  total_tindakan_bulan_ini: string | number
  total_appointment_hari_ini: string | number
}

interface ApiResponse {
  success: boolean
  total: string | number
  results: ResourceCard[]
}

function toInputDate(d: Date) {
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

function fmtTime(t: string | null | undefined) {
  if (!t) return '-'
  return t.slice(0, 5)
}

function AvatarImg({ pict, nama }: { pict: string | null; nama: string }) {
  const [err, setErr] = useState(false)
  const src = pict && !err ? `${BASE_URL}/assets/resource_avatar/${pict}` : null

  const initials = nama
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')

  if (src) {
    return (
      <img
        src={src}
        alt={nama}
        onError={() => setErr(true)}
        className="w-full h-full object-cover"
      />
    )
  }

  // default avatar — gradient + initials
  return (
    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-brand-400 to-brand-600 text-white text-2xl font-bold select-none">
      {initials || '?'}
    </div>
  )
}

function jadwalBadgeStyle(kode: string): string {
  const v = (kode ?? '').trim().toUpperCase()
  if (!v || v === '-') return 'bg-gray-100 text-gray-400'
  if (v === 'OFF')     return 'bg-red-100 text-red-700'
  if (v === 'NS' || v === 'NO SHIFT') return 'bg-gray-200 text-gray-500'
  if (/^P\d/i.test(v)) return 'bg-green-500 text-white'
  if (/^M\d/i.test(v)) return 'bg-red-400 text-white'
  if (/^S\d/i.test(v)) return 'bg-blue-500 text-white'
  return 'bg-brand-500 text-white'
}

function ResourceCard({ card, onApptClick }: { card: ResourceCard; onApptClick: (card: ResourceCard) => void }) {
  const jadwal    = (card.jadwal_hari_ini ?? '').trim().toUpperCase()
  const hasJadwal = jadwal !== '' && jadwal !== '-' && jadwal !== 'OFF' && jadwal !== 'NS' && jadwal !== 'NO SHIFT'
  const isOff     = !hasJadwal
  const appt      = Number(card.total_appointment_hari_ini) || 0
  const tindakan  = Number(card.total_tindakan_hari_ini) || 0

  return (
    <div className={cn(
      'rounded-2xl border shadow-sm hover:shadow-md transition-all duration-200 flex flex-col items-center p-5 gap-3 min-w-0 relative',
      isOff
        ? 'bg-gray-100 border-gray-200 opacity-50'
        : 'bg-white border-gray-200'
    )}>
      {/* Jadwal badge */}
      <span className={cn(
        'absolute top-3 right-3 px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide shadow-sm',
        hasJadwal ? jadwalBadgeStyle(card.jadwal_hari_ini) : 'bg-gray-300 text-gray-500'
      )}>
        {hasJadwal ? card.jadwal_hari_ini : jadwal || 'OFF'}
      </span>

      {/* Avatar */}
      <div className={cn(
        'w-24 h-24 rounded-full overflow-hidden border-2 flex-shrink-0 shadow-sm',
        isOff ? 'border-gray-300 grayscale' : 'border-gray-300'
      )}>
        <AvatarImg pict={card.user_pict} nama={card.user_nama} />
      </div>

      {/* Name */}
      <div className="text-center min-w-0 w-full">
        <p className={cn('text-[14px] font-bold leading-snug line-clamp-2', isOff ? 'text-gray-400' : 'text-gray-900')}>
          {card.user_nama}
        </p>
        {hasJadwal ? (
          <p className="text-[12px] text-green-600 font-medium mt-0.5 italic">
            Jam praktek: {fmtTime(card.schedule_timefrom_hari_ini)} – {fmtTime(card.schedule_timeto_hari_ini)} WIB
          </p>
        ) : (
          <p className="text-[12px] text-gray-400 font-medium mt-0.5 italic">Tidak ada jadwal</p>
        )}
        {/* Appointment count — diklik membuka Appointment List untuk resource & tanggal ini */}
        <button
          type="button"
          onClick={() => onApptClick(card)}
          title={`Lihat ${appt} appointment milik ${card.user_nama}`}
          className={cn(
            'mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold',
            'cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400',
            appt > 0
              ? 'bg-orange-100 text-orange-700 hover:bg-orange-200'
              : 'bg-gray-100 text-gray-400 hover:bg-gray-200'
          )}
        >
          <svg viewBox="0 0 14 14" className="w-3 h-3 fill-current flex-shrink-0">
            <rect x="1" y="3" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.2" fill="none"/>
            <path d="M4 1v3M10 1v3M1 6h12" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
          </svg>
          {appt} appointment
        </button>
      </div>

      {/* Stats */}
      <div className="w-full mt-1">
        <div className={cn(
          'rounded-xl px-3 py-2 text-center border',
          isOff ? 'bg-gray-200 border-gray-300' : 'bg-green-50 border-green-100'
        )}>
          <p className={cn('text-[18px] font-bold leading-none', isOff ? 'text-gray-400' : 'text-green-600')}>
            {tindakan}
          </p>
          <p className="text-[10px] text-gray-500 mt-0.5">Tindakan Hari Ini</p>
        </div>
      </div>
    </div>
  )
}

export default function ResourceShowcasePage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()
  const [date, setDate] = useState(toInputDate(new Date()))
  const [role, setRole] = useState('Dokter')
  const [cards, setCards] = useState<ResourceCard[]>([])
  const [loading, setLoading] = useState(false)

  async function handleGeneratePoster() {
    // Cabang name comes from the logged-in user's session (not the toolbar filter).
    const res = await buildShowcasePoster({
      resources: cards,
      cabangNama: user?.user_cabangnama ?? selectedCabangNama ?? '',
      dateISO: date,
      avatarBaseUrl: `${BASE_URL}/assets/resource_avatar`,
    })
    if (!res.ok && res.reason) {
      // Surface the reason (e.g. no resources / popup blocked).
      window.alert(res.reason)
    }
  }

  /**
   * Drill-down: buka Appointment List untuk resource ini, pada tanggal & cabang
   * yang sedang ditampilkan showcase. Rentang tanggal dibuat sama (from = to)
   * karena showcase memang menampilkan satu hari saja.
   *
   * status='Tanpa Batal' karena angka pada badge juga tidak menghitung
   * appointment yang dibatalkan — dengan begitu jumlah baris di list cocok
   * persis dengan angka yang diklik.
   *
   * Backend memfilter resource lewat users.user_name, bukan user_nama/user_id.
   */
  function openAppointments(card: ResourceCard) {
    const params = new URLSearchParams({
      date_from: date,
      date_to:   date,
      status:    'Tanpa Batal',
      cabang:    card.cabang || selectedCabang,
      resource:  card.user_name,
    })
    navigate(`/appointment/list?${params.toString()}`)
  }

  const fetchData = useCallback(async (d: string, r: string, cabang: string) => {
    if (!cabang) return
    setLoading(true)
    try {
      const res = await apiFetch<ApiResponse>(API.getScheduleOverview, {
        method: 'POST',
        body: toFormBody({ tgl: d, role: r, cabang, start: '0', limit: '100' }),
      })
      setCards(res.results ?? [])
    } catch {
      setCards([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selectedCabang) fetchData(date, role, selectedCabang)
  }, [date, role, selectedCabang, fetchData])

  return (
    <div className="p-4 h-full flex flex-col">

      <PageHeader
        breadcrumbs={[
          { label: 'Klinik', href: '#' },
          { label: 'Resources', href: '#' },
          { label: 'Resource Showcase' },
        ]}
        title="Resource Showcase"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => setSelectedCabang(kode)}
          />
        }
      />

      <Toolbar>
        {/* Date */}
        <label className="text-[13px] text-gray-600 flex items-center gap-2 flex-shrink-0">
          <span>Tanggal:</span>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 outline-none focus:border-brand-400 rounded-sm"
          />
        </label>

        <ToolbarDivider />

        {/* Role filter */}
        <div className="flex items-center gap-1 flex-shrink-0">
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRole(r)}
              className={cn(
                'h-7 px-3 rounded text-[13px] font-medium transition-colors',
                role === r
                  ? 'bg-brand-600 text-white'
                  : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-50'
              )}
            >
              {r}
            </button>
          ))}
        </div>

        <ToolbarDivider />

        <ToolbarGhostButton
          icon={<RefreshCw className={cn('w-3.5 h-3.5 text-blue-500', loading && 'animate-spin')} />}
          onClick={() => fetchData(date, role, selectedCabang)}
          disabled={loading}
        >
          Reload
        </ToolbarGhostButton>

        <ToolbarDivider />

        {/* Generate poster — opens a new tab with the schedule image */}
        <Button
          size="sm"
          icon={<ImageDown className="w-3.5 h-3.5" strokeWidth={2.2} />}
          onClick={handleGeneratePoster}
          disabled={loading || cards.length === 0}
          style={{ zoom: '90%' }}
        >
          Generate Poster
        </Button>

        {/* Summary */}
        <div className="ml-auto flex-shrink-0 text-[13px] text-gray-500 pr-1">
          {loading ? 'Memuat...' : `${cards.length} resource`}
        </div>
      </Toolbar>

      {/* Cards grid */}
      <div className="flex-1 overflow-auto pt-4">
        {loading ? (
          <div className="flex items-center justify-center h-40 gap-2 text-gray-400">
            <div className="w-5 h-5 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
            Memuat data...
          </div>
        ) : cards.length === 0 ? (
          <div className="flex items-center justify-center h-40 text-gray-400 text-[14px]">
            Tidak ada resource dengan jadwal pada tanggal ini.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {cards.map((card) => (
              <ResourceCard key={card.user_id} card={card} onApptClick={openAppointments} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
