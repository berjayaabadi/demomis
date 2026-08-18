import { useState, useEffect, useCallback, useRef } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { API, apiFetch } from '@/lib/api'
import { formatDate } from '@/lib/date'
import { useCabangList, CabangSelect } from '@/components/ui/cabang-select'
import { PageHeader } from '@/components/ui/page-layout'
import { createPortal } from 'react-dom'

// ─── Types ────────────────────────────────────────────────────────────────────
interface CalendarEvent {
  event_id: string
  event_name: string
  event_kode: string
  event_status: string
  eventc_cabang: string
  eventc_datefrom: string
  eventc_dateto: string
  cabang_nama: string
}

interface CalendarResponse {
  success: boolean
  year: number
  month: number
  results: CalendarEvent[]
}

// ─── Colors ───────────────────────────────────────────────────────────────────
// Solid-enough colors so pills are clearly visible
const EVENT_PALETTE = [
  { pill: 'bg-blue-500 text-white',    dayBg: 'bg-blue-50',    legend: 'bg-blue-500'    },
  { pill: 'bg-emerald-500 text-white', dayBg: 'bg-emerald-50', legend: 'bg-emerald-500' },
  { pill: 'bg-violet-500 text-white',  dayBg: 'bg-violet-50',  legend: 'bg-violet-500'  },
  { pill: 'bg-orange-500 text-white',  dayBg: 'bg-orange-50',  legend: 'bg-orange-500'  },
  { pill: 'bg-rose-500 text-white',    dayBg: 'bg-rose-50',    legend: 'bg-rose-500'    },
  { pill: 'bg-cyan-600 text-white',    dayBg: 'bg-cyan-50',    legend: 'bg-cyan-600'    },
  { pill: 'bg-amber-500 text-white',   dayBg: 'bg-amber-50',   legend: 'bg-amber-500'   },
  { pill: 'bg-pink-500 text-white',    dayBg: 'bg-pink-50',    legend: 'bg-pink-500'    },
  { pill: 'bg-teal-600 text-white',    dayBg: 'bg-teal-50',    legend: 'bg-teal-600'    },
  { pill: 'bg-indigo-500 text-white',  dayBg: 'bg-indigo-50',  legend: 'bg-indigo-500'  },
  { pill: 'bg-lime-600 text-white',    dayBg: 'bg-lime-50',    legend: 'bg-lime-600'    },
  { pill: 'bg-fuchsia-500 text-white', dayBg: 'bg-fuchsia-50', legend: 'bg-fuchsia-500' },
]
function paletteFor(idx: number) { return EVENT_PALETTE[idx % EVENT_PALETTE.length] }

// ─── Constants ────────────────────────────────────────────────────────────────
const MONTH_NAMES = ['Januari','Februari','Maret','April','Mei','Juni',
                     'Juli','Agustus','September','Oktober','November','Desember']
const DAY_NAMES   = ['Min','Sen','Sel','Rab','Kam','Jum','Sab']

// ─── Helpers ──────────────────────────────────────────────────────────────────
function daysInMonth(y: number, m: number) { return new Date(y, m, 0).getDate() }
function firstDayOfMonth(y: number, m: number) { return new Date(y, m - 1, 1).getDay() }
function toYMD(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`
}
function eventOnDay(ev: CalendarEvent, ymd: string) {
  return ev.eventc_datefrom <= ymd && ev.eventc_dateto >= ymd
}
function eventDuration(ev: CalendarEvent) {
  return Math.round(
    (new Date(ev.eventc_dateto).getTime() - new Date(ev.eventc_datefrom).getTime()) / 86400000
  ) + 1
}

// ─── Fixed-position Tooltip (portal, never clipped) ──────────────────────────
interface TooltipState {
  ev: CalendarEvent
  x: number
  y: number
}

function Tooltip({ ev, x, y }: TooltipState) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })

  useEffect(() => {
    if (!ref.current) return
    const { width, height } = ref.current.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    let left = x + 12
    let top  = y - height / 2
    if (left + width  > vw - 8) left = x - width - 12
    if (top  < 8)               top  = 8
    if (top  + height > vh - 8) top  = vh - height - 8
    setPos({ left, top })
  }, [x, y])

  return createPortal(
    <div
      ref={ref}
      style={{ position: 'fixed', left: pos.left, top: pos.top, zIndex: 99999 }}
      className="w-[230px] bg-gray-900 text-white rounded-xl shadow-2xl px-3.5 py-3 text-[11.5px] pointer-events-none"
    >
      <p className="font-bold text-[13px] mb-1.5 leading-tight text-white">{ev.event_name}</p>
      <div className="flex flex-col gap-0.5 text-gray-300">
        <p>Kode: <span className="text-white font-medium">{ev.event_kode}</span></p>
        <p>Cabang: <span className="text-white font-medium">{ev.cabang_nama || ev.eventc_cabang}</span></p>
        <p>Mulai: <span className="text-white font-medium">{formatDate(ev.eventc_datefrom)}</span></p>
        <p>Selesai: <span className="text-white font-medium">{formatDate(ev.eventc_dateto)}</span></p>
        <p>Durasi: <span className="text-white font-medium">{eventDuration(ev)} hari</span></p>
      </div>
      <div className="mt-2">
        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold
          ${ev.event_status === 'Aktif' ? 'bg-emerald-500 text-white' : 'bg-gray-600 text-gray-200'}`}>
          {ev.event_status}
        </span>
      </div>
    </div>,
    document.body
  )
}

// ─── Event Pill ───────────────────────────────────────────────────────────────
function EventPill({ ev, palette, isFirst, isLast, onHover, onLeave }: {
  ev: CalendarEvent
  palette: typeof EVENT_PALETTE[0]
  isFirst: boolean
  isLast: boolean
  onHover: (ev: CalendarEvent, x: number, y: number) => void
  onLeave: () => void
}) {
  return (
    <div
      className={`
        text-[10px] font-semibold leading-none py-[4px] px-2 truncate cursor-default select-none
        ${palette.pill}
        ${isFirst ? 'rounded-l-md ml-0.5' : '-ml-0'}
        ${isLast  ? 'rounded-r-md mr-0.5' : ''}
      `}
      onMouseMove={(e) => onHover(ev, e.clientX, e.clientY)}
      onMouseLeave={onLeave}
    >
      {isFirst ? ev.event_name : ' '}
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function EventCalendarPage() {
  const today = new Date()
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [year,      setYear]      = useState(today.getFullYear())
  const [month,     setMonth]     = useState(today.getMonth() + 1)
  const [yearInput, setYearInput] = useState(String(today.getFullYear()))
  const [events,    setEvents]    = useState<CalendarEvent[]>([])
  const [loading,   setLoading]   = useState(false)
  const [error,     setError]     = useState<string | null>(null)
  const [tooltip,   setTooltip]   = useState<TooltipState | null>(null)

  const fetchData = useCallback(async (y: number, m: number, cab: string) => {
    if (!cab) return
    setLoading(true); setError(null)
    try {
      const res = await apiFetch<CalendarResponse>(
        `${API.eventGetCalendar}?cabang=${encodeURIComponent(cab)}&year=${y}&month=${m}`
      )
      setEvents(res.success ? (res.results ?? []) : [])
      if (!res.success) setError('Gagal memuat data')
    } catch {
      setError('Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (selectedCabang) fetchData(year, month, selectedCabang)
  }, [year, month, selectedCabang, fetchData])

  // keep yearInput in sync when year changes via prev/next
  useEffect(() => { setYearInput(String(year)) }, [year])

  function prevMonth() {
    if (month === 1) { setYear((y) => y - 1); setMonth(12) }
    else setMonth((m) => m - 1)
  }
  function nextMonth() {
    if (month === 12) { setYear((y) => y + 1); setMonth(1) }
    else setMonth((m) => m + 1)
  }
  function commitYear() {
    const y = parseInt(yearInput, 10)
    if (y >= 2000 && y <= 2100) setYear(y)
    else setYearInput(String(year))
  }

  // Color map: stable per event_id
  const uniqueEventIds = Array.from(new Set(events.map((e) => e.event_id)))
  const colorMap: Record<string, number> = {}
  uniqueEventIds.forEach((id, i) => { colorMap[id] = i })

  const totalDays      = daysInMonth(year, month)
  const firstDay       = firstDayOfMonth(year, month)
  const todayYMD       = toYMD(today.getFullYear(), today.getMonth() + 1, today.getDate())
  const lastDayOfMonth = toYMD(year, month, totalDays)
  const firstOfMonth   = toYMD(year, month, 1)

  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  return (
    <div className="flex flex-col gap-4 p-4">
      <PageHeader
        breadcrumbs={[{ label: 'Marketing', href: '#' }, { label: 'Event Calendar' }]}
        title="Event Calendar"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={setSelectedCabang}
          />
        }
      />

      {/* Calendar + Legend side by side */}
      <div className="flex items-start gap-4">

      {/* Calendar */}
      <div className="max-w-3xl w-full bg-white rounded-xl shadow-sm border border-gray-200">

        {/* Navigator */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200">
          <button onClick={prevMonth}
            className="h-8 w-8 flex items-center justify-center rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors text-gray-600">
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3">
            <h2 className="text-base font-bold text-gray-800 w-[90px] text-center">
              {MONTH_NAMES[month - 1]}
            </h2>
            <input
              type="number"
              value={yearInput}
              onChange={(e) => setYearInput(e.target.value)}
              onBlur={commitYear}
              onKeyDown={(e) => e.key === 'Enter' && commitYear()}
              className="w-[72px] h-7 px-2 text-center border border-gray-300 rounded text-sm font-semibold text-gray-700 outline-none focus:border-brand-400"
            />
            <button onClick={() => fetchData(year, month, selectedCabang)} disabled={loading}
              className="h-7 w-7 flex items-center justify-center rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors disabled:opacity-50">
              <RefreshCw className={`w-3.5 h-3.5 text-gray-500 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <button onClick={nextMonth}
            className="h-8 w-8 flex items-center justify-center rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors text-gray-600">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="px-5 py-2 bg-red-50 text-red-600 text-sm border-b border-red-100">{error}</div>
        )}

        {/* Day headers */}
        <div className="grid grid-cols-7 border-b border-gray-200">
          {DAY_NAMES.map((d, i) => (
            <div key={d} className={`py-2 text-center text-[12px] font-semibold
              ${i === 0 ? 'text-red-500' : i === 6 ? 'text-blue-500' : 'text-gray-500'}`}>
              {d}
            </div>
          ))}
        </div>

        {/* Grid */}
        <div className="grid grid-cols-7">
          {cells.map((day, idx) => {
            if (day === null) {
              return <div key={`e-${idx}`} className="border-r border-b border-gray-100 bg-gray-50/60 min-h-[88px]" />
            }

            const ymd       = toYMD(year, month, day)
            const isToday   = ymd === todayYMD
            const isSun     = (idx % 7) === 0
            const isSat     = (idx % 7) === 6
            const dayEvents = events.filter((ev) => eventOnDay(ev, ymd))
            const hasEvents = dayEvents.length > 0

            // Day cell bg: today highlighted, days with events get tint, otherwise plain white
            const firstEvColor = hasEvents ? paletteFor(colorMap[dayEvents[0].event_id] ?? 0) : null
            let cellBg = 'bg-white'
            if (isToday)        cellBg = 'bg-brand-50'
            else if (hasEvents) cellBg = firstEvColor!.dayBg

            return (
              <div key={day} className={`border-r border-b border-gray-100 min-h-[88px] p-1 flex flex-col gap-0.5 ${cellBg}`}>
                {/* Day number */}
                <div className={`
                  w-6 h-6 flex items-center justify-center text-[12px] font-bold mb-0.5 rounded-full flex-shrink-0
                  ${isToday  ? 'bg-brand-600 text-white'
                  : isSun    ? 'text-red-500'
                  : isSat    ? 'text-blue-600'
                  : hasEvents ? 'text-gray-800'
                  : 'text-gray-600'}
                `}>
                  {day}
                </div>

                {/* Pills */}
                <div className="flex flex-col gap-[2px] flex-1 overflow-hidden">
                  {dayEvents.map((ev) => {
                    const pal      = paletteFor(colorMap[ev.event_id] ?? 0)
                    const isFirst  = (ev.eventc_datefrom >= firstOfMonth ? ev.eventc_datefrom : firstOfMonth) === ymd
                    const isLast   = (ev.eventc_dateto   <= lastDayOfMonth ? ev.eventc_dateto : lastDayOfMonth) === ymd
                    return (
                      <EventPill
                        key={`${ev.event_id}-${ev.eventc_cabang}`}
                        ev={ev}
                        palette={pal}
                        isFirst={isFirst}
                        isLast={isLast}
                        onHover={(e, x, y) => setTooltip({ ev: e, x, y })}
                        onLeave={() => setTooltip(null)}
                      />
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>

        {!loading && events.length === 0 && (
          <div className="px-5 py-8 text-center text-sm text-gray-400">
            Tidak ada event pada {MONTH_NAMES[month - 1]} {year}
            {selectedCabang && selectedCabang !== 'ALL' ? ` · ${selectedCabangNama}` : ''}
          </div>
        )}
      </div>{/* end calendar card */}

      {/* Legend sidebar */}
      <div className="w-[220px] flex-shrink-0 bg-white rounded-xl shadow-sm border border-gray-200 px-4 py-3 flex flex-col gap-2 self-start sticky top-4">
        <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">Legend</p>
        {uniqueEventIds.length === 0 ? (
          <p className="text-[12px] text-gray-400 italic">Tidak ada event</p>
        ) : (
          <div className="flex flex-col gap-3">
            {uniqueEventIds.map((id) => {
              const ev  = events.find((e) => e.event_id === id)!
              const pal = paletteFor(colorMap[id])
              return (
                <div key={id} className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className={`w-2.5 h-2.5 rounded flex-shrink-0 ${pal.legend}`} />
                    <span className="text-[12px] text-gray-800 font-semibold leading-tight">{ev.event_name}</span>
                  </div>
                  <p className="text-[11px] text-gray-400 pl-4">
                    {formatDate(ev.eventc_datefrom)} – {formatDate(ev.eventc_dateto)}
                  </p>
                  <p className="pl-4">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold
                      ${ev.event_status === 'Aktif' ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                      {ev.event_status}
                    </span>
                  </p>
                </div>
              )
            })}
          </div>
        )}
      </div>

      </div>{/* end flex row */}

      {/* Portal tooltip — rendered on document.body, never clipped */}
      {tooltip && <Tooltip ev={tooltip.ev} x={tooltip.x} y={tooltip.y} />}
    </div>
  )
}
