import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { Plus, RefreshCw, RotateCcw, Calendar, ChevronDown, Check, Maximize2, ChevronRight } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/context/PermissionContext'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/lib/date'
import { Button } from '@/components/ui/button'
import { AddonButton } from '@/components/ui/addon-button'
import AddAppointmentModal from './AddAppointmentModal'
import AddAppointmentFreeModal from './AddAppointmentFreeModal'
import EditAppointmentModal from './EditAppointmentModal'
import ScreeningModal from './ScreeningModal'
import RescheduleReasonModal from './RescheduleReasonModal'
import RescheduleModal from './RescheduleModal'

const LOCKED_STATUSES = new Set([
  'Jadwal Ulang',
  'Datang', 'Selesai', 'Tidak Datang',
  'Batal: Sakit', 'Batal: Keluar Kota',
  'Batal: No Feedback', 'Batal: Salah Input',
])

// ─── Types ────────────────────────────────────────────────────────────────────
interface Resource {
  user_id: string
  user_name: string
  user_nama: string
  schedule_timefrom: string
  schedule_timeto: string
  user_pool: string
  schedule_type: string
}

interface Appointment {
  app_id: string
  app_number: string
  app_source: string | null
  app_type: string
  app_customer: string
  app_custaccount: string
  app_treatment: string
  app_resource: string
  app_cabang: string
  app_date: string
  app_time: string
  app_endtime: string | null
  app_status: string
  app_catatan: string
  app_duration: string
  app_event: string
  cust_no: string
  cust_nama: string
  cust_hp: string
  cust_keterangan: string
  rawat_nama: string
  user_pool: string
  event_name: string | null
  app_updateby: string | null
  app_dateupdate: string | null
  app_createdby: string | null
  app_datecreated: string | null
}

interface ApiResponse {
  resources: Resource[]
  appointments: Appointment[]
}

interface Cabang { cabang_id: number; cabang_kode: string; cabang_nama: string }
interface CabangListResponse { success: boolean; results: Cabang[] }

// ─── Constants ────────────────────────────────────────────────────────────────
const ROLES = ['Dokter', 'Terapis', 'Semua']
const TIME_START_HOUR = 8       // 08:00
const TIME_END_HOUR   = 22      // 22:00
const SLOT_MINUTES    = 30
const SLOT_WIDTH      = 100     // px per 30-min slot
const RESOURCE_COL_W  = 200     // px

// ─── Helpers ──────────────────────────────────────────────────────────────────
function fmtDateForApi(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}-${mm}-${d.getFullYear()}`
}

function parseDateInput(value: string): Date {
  // input type="date" returns yyyy-mm-dd
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function toInputDateValue(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

function timeToMinutes(t: string | null | undefined): number {
  if (!t) return 0
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

function buildTimeSlots() {
  const slots: string[] = []
  const total = (TIME_END_HOUR - TIME_START_HOUR) * 60
  for (let m = 0; m <= total; m += SLOT_MINUTES) {
    const h = Math.floor(m / 60) + TIME_START_HOUR
    const mm = m % 60
    slots.push(`${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`)
  }
  return slots
}

function statusStyle(s: string): { backgroundColor: string; borderColor: string; color: string } {
  switch (s) {
    case 'Reservasi':       return { backgroundColor: '#cccccc', borderColor: '#aaaaaa', color: '#111' }
    case 'Confirmed':       return { backgroundColor: '#0074D9', borderColor: '#005bb5', color: '#fff' }
    case 'Datang':
    case 'Selesai':         return { backgroundColor: '#01FF70', borderColor: '#00cc55', color: '#111' }
    case 'Jadwal Ulang':    return { backgroundColor: '#FFDC00', borderColor: '#ccaf00', color: '#111' }
    case 'Tidak Datang':
    case 'Batal: Sakit':
    case 'Batal: Keluar Kota':
    case 'Batal: No Feedback':
    case 'Batal: Salah Input': return { backgroundColor: '#FF4136', borderColor: '#cc2d23', color: '#fff' }
    default:                return { backgroundColor: '#b2f7b2', borderColor: '#7dd87d', color: '#111' }
  }
}

// ─── DetailRow ────────────────────────────────────────────────────────────────
function DetailRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex items-start gap-2 text-[12px] leading-snug">
      <span className="w-[100px] flex-shrink-0 text-gray-400">{label}:</span>
      <span className="text-gray-800 font-medium">{value && value.trim() !== '' ? value : '-'}</span>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────
interface ScheduleBoardPageProps {
  /** Hide the toolbar's "Show Full" button (used when this page is already in full-screen mode). */
  fullscreen?: boolean
}

const PAGE_PATH = '/appointment/schedule'

export default function ScheduleBoardPage({ fullscreen = false }: ScheduleBoardPageProps) {
  const { user } = useAuth()
  const { canDo } = usePermissions()
  const canCreate = canDo(PAGE_PATH, 'C')
  const canUpdate = canDo(PAGE_PATH, 'U')

  const [tanggal, setTanggal]   = useState<Date>(new Date())
  const [role, setRole]         = useState<string>('Dokter')
  const [resource, setResource] = useState<string>('Semua')

  const [cabangList, setCabangList]       = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]       = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [roleOpen, setRoleOpen] = useState(false)
  const roleRef = useRef<HTMLLabelElement>(null)

  const [resourceOpen, setResourceOpen] = useState(false)
  const resourceRef = useRef<HTMLLabelElement>(null)

  const [resources, setResources]       = useState<Resource[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [loading, setLoading] = useState(false)

  // Add Appointment modal (from row click)
  const [addModal, setAddModal] = useState<{
    open: boolean; date: string; time: string; resourceId: string; resourceName: string; userPool: string
  }>({ open: false, date: '', time: '', resourceId: '', resourceName: '', userPool: 'Medical' })

  // Add Appointment free modal (from toolbar Add button)
  const [addFreeOpen, setAddFreeOpen] = useState(false)

  // Edit Appointment modal
  const [editAppointment, setEditAppointment] = useState<Appointment | null>(null)

  // Context menu
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; app: Appointment } | null>(null)
  const ctxMenuRef = useRef<HTMLDivElement>(null)
  const [ctxSaving, setCtxSaving] = useState(false)

  // Screening modal — triggered when status "Datang" is chosen
  const [screeningApp, setScreeningApp] = useState<Appointment | null>(null)

  // Hover tooltip delay — stored with the card's viewport rect so the tooltip
  // can be placed precisely beside the card row (and flipped if needed).
  const [hoverTooltip, setHoverTooltip] = useState<
    { app: Appointment; cardLeft: number; cardRight: number; cardTop: number } | null
  >(null)
  // Drives the zoom-in animation: set true on next frame after mount.
  const [tooltipShown, setTooltipShown] = useState(false)
  // Measured real height of the tooltip so we can clamp it within the viewport
  // (the content height varies, so a fixed estimate caused bottom-row clipping).
  const tooltipRef = useRef<HTMLDivElement>(null)
  const [tooltipH, setTooltipH] = useState(0)
  const hoverTimerRef  = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hideTimerRef   = useRef<ReturnType<typeof setTimeout> | null>(null)

  function clearHideTimer() {
    if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null }
  }
  function scheduleHide() {
    hideTimerRef.current = setTimeout(() => {
      setTooltipShown(false)
      setHoverTooltip(null)
    }, 80)
  }

  // Measure the tooltip's real rendered height once it mounts, so the vertical
  // clamp below uses the true height instead of a fixed guess (fixes clipping
  // when a card sits in the bottom row).
  useLayoutEffect(() => {
    if (hoverTooltip && tooltipRef.current) {
      setTooltipH(tooltipRef.current.offsetHeight)
    }
  }, [hoverTooltip])

  // Drag-to-pan on the board scroll container
  const boardScrollRef = useRef<HTMLDivElement>(null)
  const panRef = useRef<{ startX: number; scrollLeft: number } | null>(null)

  function handleBoardMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    // Only pan with left button; ignore clicks on cards/buttons
    if (e.button !== 0) return
    if ((e.target as HTMLElement).closest('button,a,input,select,textarea')) return
    const el = boardScrollRef.current
    if (!el) return
    panRef.current = { startX: e.clientX, scrollLeft: el.scrollLeft }
    el.style.cursor = 'grabbing'
    el.style.userSelect = 'none'
  }

  function handleBoardMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!panRef.current) return
    const dx = e.clientX - panRef.current.startX
    const el = boardScrollRef.current
    if (!el) return
    el.scrollLeft = panRef.current.scrollLeft - dx
  }

  function handleBoardMouseUp() {
    if (!panRef.current) return
    panRef.current = null
    const el = boardScrollRef.current
    if (!el) return
    el.style.cursor = ''
    el.style.userSelect = ''
  }

  const slots = useMemo(() => buildTimeSlots(), [])
  const totalWidth = (slots.length - 1) * SLOT_WIDTH

  // Init: cabang default from session
  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<CabangListResponse>(API.cabangList)
        .then((r) => { if (r.success) setCabangList(r.results) })
        .catch(() => {})
    }
  }, [user])

  // One-time backfill: fix any historical rows missing app_endtime
  useEffect(() => {
    apiFetch(API.appointmentBackfillEndtime, { method: 'POST' }).catch(() => {})
  }, [])

  // Outside click handlers
  useEffect(() => {
    function onMd(e: MouseEvent) {
      const t = e.target as Node
      if (cabangRef.current && !cabangRef.current.contains(t))   setCabangOpen(false)
      if (roleRef.current   && !roleRef.current.contains(t))     setRoleOpen(false)
      if (resourceRef.current && !resourceRef.current.contains(t)) setResourceOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [])

  // Close context menu on any click outside the menu
  useEffect(() => {
    function onAnyClick(e: MouseEvent) {
      if (ctxMenuRef.current && ctxMenuRef.current.contains(e.target as Node)) return
      setCtxMenu(null)
    }
    document.addEventListener('click', onAnyClick)
    return () => document.removeEventListener('click', onAnyClick)
  }, [])

  async function handleCtxStatusChange(app: Appointment, newStatus: string) {
    setCtxMenu(null)
    // Datang → open screening modal first
    if (newStatus === 'Datang') {
      setScreeningApp(app)
      return
    }
    setCtxSaving(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string; message?: string }>(API.updateStatus, {
        method: 'POST',
        body: toFormBody({
          app_number:      app.app_number,
          new_cabang:      app.app_cabang,
          new_status:      newStatus,
          new_catatan:     app.app_catatan ?? '',
          new_date:        app.app_date,
          new_time:        app.app_time.slice(0, 5),
          new_duration:    app.app_duration ?? '60',
          new_resource:    app.app_resource,
          new_pasien:      app.cust_no,
          client_datetime: clientDatetime(),
        }),
      })
      if (!res.success) throw new Error(res.msg ?? res.message ?? 'Gagal menyimpan')
      toast.success(`Status diubah ke "${newStatus}"`)
      loadBoard()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setCtxSaving(false)
    }
  }

  async function handleCtxReschedule({ newDate, newTime, newResourceId, alasan }: {
    newDate: string; newTime: string; newResourceId: string; alasan: string
  }) {
    if (!rescheduleApp) return
    const app = rescheduleApp
    setSavingReschedule(true)
    try {
      const res = await apiFetch<{ success: boolean; message?: string }>(API.rescheduleDrag, {
        method: 'POST',
        body: toFormBody({
          app_number:      app.app_number,
          app_cabang:      app.app_cabang,
          new_date:        newDate,
          new_time:        newTime,
          new_resource:    newResourceId,
          client_datetime: clientDatetime(),
        }),
      })
      if (!res.success) throw new Error(res.message ?? 'Gagal mengubah jadwal')

      await apiFetch(API.updateCatatan, {
        method: 'POST',
        body: toFormBody({
          app_number:    app.app_number,
          app_cabang:    app.app_cabang,
          app_catatan:   alasan,
          append:        '1',
          append_prefix: 'Jadwal Ulang',
        }),
      })

      toast.success('Salinan appointment dibuat dengan status "Reservasi"')
      setRescheduleApp(null)
      loadBoard()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Tidak dapat terhubung ke server')
    } finally {
      setSavingReschedule(false)
    }
  }

  // Load board data — always fetch the full role+cabang+date set so the
  // Resources dropdown stays complete. The selected resource filter is
  // applied client-side below.
  const loadBoard = useCallback(async () => {
    if (!selectedCabang) return
    setLoading(true)
    try {
      const params = new URLSearchParams({
        role,
        resource: 'Semua',
        cabang: selectedCabang,
        tanggal: fmtDateForApi(tanggal),
        search: '',
      })
      const res = await fetch(`${API.getResourcesAndAppointments}?${params}`, { credentials: 'include' })
      const json: ApiResponse = await res.json()
      setResources(json.resources ?? [])
      setAppointments(json.appointments ?? [])
    } catch {
      toast.error('Gagal memuat jadwal')
      setResources([])
      setAppointments([])
    } finally {
      setLoading(false)
    }
  }, [role, selectedCabang, tanggal])

  useEffect(() => { loadBoard() }, [loadBoard])

  function handleReset() {
    setRole('Dokter')
    setResource('Semua')
    setTanggal(new Date())
  }

  // Group appointments by resource id
  const appsByResource = useMemo(() => {
    const map = new Map<string, Appointment[]>()
    appointments.forEach((a) => {
      const list = map.get(a.app_resource) ?? []
      list.push(a)
      map.set(a.app_resource, list)
    })
    return map
  }, [appointments])

  // Resource dropdown options (from full resources list — never shrinks)
  const resourceOptions = useMemo(() => {
    const opts = [{ value: 'Semua', label: 'Semua' }]
    resources.forEach((r) => opts.push({ value: r.user_name, label: r.user_nama }))
    return opts
  }, [resources])

  // Resources rendered in the board (client-side filtered by Resources dropdown)
  const visibleResources = useMemo(() => {
    if (resource === 'Semua') return resources
    return resources.filter((r) => r.user_name === resource)
  }, [resources, resource])

  const selectedCabangNama = cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama
    || user?.user_cabangnama
    || '—'

  const selectedResourceLabel = resourceOptions.find((o) => o.value === resource)?.label ?? 'Semua'

  // X position in px relative to start of grid for a given time
  function timeToX(time: string): number {
    const startMin = TIME_START_HOUR * 60
    const t = timeToMinutes(time) - startMin
    return (t / SLOT_MINUTES) * SLOT_WIDTH
  }

  // ── Drag-and-drop reschedule ──────────────────────────────────────────────
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ resourceId: string; slot: string } | null>(null)
  const [pendingDrop, setPendingDrop] = useState<{
    app: Appointment
    newResource: Resource
    newSlot: string
  } | null>(null)
  const [savingDrop, setSavingDrop] = useState(false)
  const [reasonModalOpen, setReasonModalOpen] = useState(false)
  const [rescheduleApp, setRescheduleApp] = useState<Appointment | null>(null)
  const [savingReschedule, setSavingReschedule] = useState(false)

  function handleDragStart(e: React.DragEvent, a: Appointment) {
    if (!canUpdate) {
      e.preventDefault()
      toast.error('Anda tidak memiliki hak akses untuk memindah appointment')
      return
    }
    if (LOCKED_STATUSES.has(a.app_status)) {
      e.preventDefault()
      toast.error(`Status "${a.app_status}" tidak dapat dipindah`)
      return
    }
    setDraggingId(a.app_id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', a.app_id)
  }

  function handleDragEnd() {
    setDraggingId(null)
    setDropTarget(null)
  }

  function handleCellDragOver(e: React.DragEvent, resourceId: string, slot: string) {
    if (!draggingId) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dropTarget?.resourceId !== resourceId || dropTarget?.slot !== slot) {
      setDropTarget({ resourceId, slot })
    }
  }

  function handleCellDrop(e: React.DragEvent, resource: Resource, slot: string) {
    e.preventDefault()
    const appId = e.dataTransfer.getData('text/plain')
    const app = appointments.find((x) => x.app_id === appId)
    setDraggingId(null)
    setDropTarget(null)
    if (!app) return
    if (LOCKED_STATUSES.has(app.app_status)) {
      toast.error(`Status "${app.app_status}" tidak dapat dipindah`)
      return
    }
    // No-op if dropped on same resource + same time
    if (app.app_resource === resource.user_id && app.app_time.slice(0, 5) === slot) return
    setPendingDrop({ app, newResource: resource, newSlot: slot })
    setReasonModalOpen(true)
  }

  async function confirmReschedule(alasan: string) {
    if (!pendingDrop) return
    setReasonModalOpen(false)
    setSavingDrop(true)
    const app = pendingDrop.app
    try {
      const res = await apiFetch<{ success: boolean; message?: string }>(API.rescheduleDrag, {
        method: 'POST',
        body: toFormBody({
          app_number:      app.app_number,
          app_cabang:      app.app_cabang,
          new_date:        app.app_date,
          new_time:        pendingDrop.newSlot,
          new_resource:    pendingDrop.newResource.user_id,
          client_datetime: clientDatetime(),
        }),
      })
      if (!res.success) throw new Error(res.message ?? 'Gagal mengubah jadwal')

      // Simpan alasan ke app_catatan appointment lama (yang kini ber-status "Jadwal Ulang")
      await apiFetch(API.updateCatatan, {
        method: 'POST',
        body: toFormBody({
          app_number:    app.app_number,
          app_cabang:    app.app_cabang,
          app_catatan:   alasan,
          append:        '1',
          append_prefix: 'Jadwal Ulang',
        }),
      })

      toast.success('Salinan appointment dibuat dengan status "Reservasi"')
      setPendingDrop(null)
      loadBoard()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Tidak dapat terhubung ke server')
    } finally {
      setSavingDrop(false)
    }
  }

  return (
    <div className="p-4 h-full flex flex-col">

      {/* ── Page header ── */}
      <div className="flex-shrink-0 pb-3">
        <nav className="flex items-center gap-2 text-[13px] text-gray-400">
          <a href="#" className="text-brand-500 hover:text-brand-600 transition-colors">Customer Service</a>
          <ChevronRight className="w-3 h-3" />
          <a href="#" className="text-brand-500 hover:text-brand-600 transition-colors">Appointment</a>
          <ChevronRight className="w-3 h-3" />
          <span className="text-gray-700 font-medium">Schedule Board</span>
        </nav>
        <div className="mt-1 flex items-end justify-between gap-4">
          <h1 className="text-[28px] font-semibold text-gray-900 tracking-tight leading-tight">
            Schedule Board
          </h1>
          {/* Cabang filter — sejajar judul, di kanan */}
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative pb-1" ref={cabangRef}>
            <span>Cabang :</span>
            <button
              type="button"
              onClick={() => setCabangOpen((v) => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
            >
              <span className="truncate">{selectedCabangNama}</span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                {cabangList.length === 0 && (
                  <p className="px-3 py-3 text-center text-theme-xs text-gray-400">Tidak ada cabang</p>
                )}
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button key={c.cabang_id} type="button"
                      onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false) }}
                      className={cn(
                        'w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                        active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                      )}
                      title={`${c.cabang_nama} - ${c.cabang_kode}`}
                    >
                      <span className="flex-1 min-w-0 truncate">
                        {c.cabang_nama}
                        <span className="text-gray-400 font-normal"> - {c.cabang_kode}</span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Toolbar ── */}
      <div className="flex items-center gap-2 flex-nowrap bg-gray-50 border border-gray-200 rounded-t-lg px-3 py-2 flex-shrink-0" style={{zoom: "108%"}}>

        {/* Add — solid black base button with icon */}
        {canCreate && (
          <Button
            size="sm"
            onClick={() => setAddFreeOpen(true)}
            icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
            className="flex-shrink-0"
            style={{ zoom: '90%' }}
          >
            New Appointment
          </Button>
        )}

        <div className="h-5 w-px bg-gray-300" />

        {/* Reload / Reset / Show Full — toolbar add-on buttons */}
        <AddonButton
          onClick={loadBoard}
          icon={<RefreshCw className={cn('w-3.5 h-3.5 text-blue-500', loading && 'animate-spin')} />}
        >
          Reload
        </AddonButton>
        <AddonButton
          onClick={handleReset}
          icon={<RotateCcw className="w-3.5 h-3.5 text-orange-500" />}
        >
          Reset
        </AddonButton>
        {!fullscreen && (
          <AddonButton
            onClick={() => window.open(`${import.meta.env.BASE_URL}appointment/schedule/full`, '_blank', 'noopener,noreferrer')}
            icon={<Maximize2 className="w-3.5 h-3.5 text-purple-500" />}
            title="Buka tampilan layar penuh di tab baru"
          >
            Show Full
          </AddonButton>
        )}

        <div className="h-5 w-px bg-gray-300" />

        {/* Date */}
        <label className="text-theme-sm text-gray-600 flex items-center gap-2 relative flex-shrink-0">
          <Calendar className="w-3.5 h-3.5 text-gray-500" />
          <input
            type="date"
            value={toInputDateValue(tanggal)}
            onChange={(e) => setTanggal(parseDateInput(e.target.value))}
            className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 outline-none focus:border-brand-400 rounded-sm"
          />
        </label>

        {/* Roles */}
        <label className="text-theme-sm text-gray-600 flex items-center gap-2 relative flex-shrink-0" ref={roleRef}>
          <span>Roles :</span>
          <button
            type="button"
            onClick={() => setRoleOpen((v) => !v)}
            className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-sm w-[120px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
          >
            <span className="truncate">{role}</span>
            <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform', roleOpen && 'rotate-180')} />
          </button>
          {roleOpen && (
            <div className="absolute left-[55px] top-full mt-1 w-[140px] bg-white border border-gray-300 rounded shadow-theme-md z-50">
              {ROLES.map((r) => {
                const active = r === role
                return (
                  <button key={r} type="button"
                    onClick={() => { setRole(r); setResource('Semua'); setRoleOpen(false) }}
                    className={cn(
                      'w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                      active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                    )}
                  >
                    <span className="flex-1 truncate">{r}</span>
                    {active && <Check className="w-3.5 h-3.5 text-brand-500" />}
                  </button>
                )
              })}
            </div>
          )}
        </label>

        {/* Resources */}
        <label className="text-theme-sm text-gray-600 flex items-center gap-2 relative flex-shrink-0" ref={resourceRef}>
          <span>Resources :</span>
          <button
            type="button"
            onClick={() => setResourceOpen((v) => !v)}
            className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-sm w-[170px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
          >
            <span className="truncate">{selectedResourceLabel}</span>
            <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform', resourceOpen && 'rotate-180')} />
          </button>
          {resourceOpen && (
            <div className="absolute left-[80px] top-full mt-1 w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
              {resourceOptions.map((o) => {
                const active = o.value === resource
                return (
                  <button key={o.value} type="button"
                    onClick={() => { setResource(o.value); setResourceOpen(false) }}
                    className={cn(
                      'w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                      active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                    )}
                  >
                    <span className="flex-1 truncate">{o.label}</span>
                    {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                  </button>
                )
              })}
            </div>
          )}
        </label>

      </div>

      {/* ── Board ── */}
      <div
        className="flex-1 min-h-0 border border-t-0 border-gray-200 rounded-b-lg bg-white overflow-hidden flex flex-col"
        style={{ zoom: '120%' }}
      >

        {/* Scrollable board — single scroll container so sticky works */}
        <div
          ref={boardScrollRef}
          className="flex-1 overflow-auto scrollbar-thin"
          onMouseDown={handleBoardMouseDown}
          onMouseMove={handleBoardMouseMove}
          onMouseUp={handleBoardMouseUp}
          onMouseLeave={handleBoardMouseUp}
        >
          {/* Min-width wraps header + all rows together */}
          <div style={{ minWidth: RESOURCE_COL_W + totalWidth }}>

          {/* Header: time columns */}
          <div className="flex border-b border-gray-200 bg-gray-50 sticky top-0 z-20 flex-shrink-0">
            {/* Sticky resource header cell */}
            <div
              className="flex-shrink-0 px-3 py-2 text-[12px] font-semibold text-gray-700 border-r border-gray-200 bg-gray-50 sticky left-0 z-30"
              style={{ width: RESOURCE_COL_W }}
            >
              Resource
            </div>
            {/* Time slot headers */}
            <div className="flex">
              {slots.slice(0, -1).map((slot, i) => (
                <div
                  key={slot}
                  className={cn(
                    'flex-shrink-0 px-2 py-2 text-[12px] font-semibold text-gray-600 text-center border-r border-gray-200',
                    i % 2 === 0 ? 'bg-gray-50' : 'bg-white'
                  )}
                  style={{ width: SLOT_WIDTH }}
                >
                  {slot}
                </div>
              ))}
            </div>
          </div>

          {/* Body rows */}
          <div>
          {loading && resources.length === 0 ? (
            <div className="flex items-center justify-center py-20 text-gray-400 text-sm">
              <div className="w-5 h-5 border-2 border-brand-500 border-t-transparent rounded-full animate-spin mr-3" />
              Memuat jadwal...
            </div>
          ) : visibleResources.length === 0 ? (
            <div className="flex items-center justify-center py-20 text-gray-400 text-sm">
              Tidak ada resource pada tanggal ini.
            </div>
          ) : visibleResources.map((r) => {
            const startMin = timeToMinutes(r.schedule_timefrom)
            const endMin   = timeToMinutes(r.schedule_timeto)
            const NOON     = 12 * 60
            const RED_FROM = 15 * 60
            const apps = appsByResource.get(r.user_id) ?? []

            const cellBg = (slotIndex: number): string => {
              const slotStart = TIME_START_HOUR * 60 + slotIndex * SLOT_MINUTES
              if (slotStart < startMin || slotStart >= endMin) return 'bg-white'
              if (slotStart < NOON)     return 'bg-green-100'
              if (slotStart < RED_FROM) return 'bg-blue-100'
              return 'bg-red-100'
            }

            return (
              <div key={r.user_id} className="flex border-b border-gray-100 min-h-[94px] items-stretch">
                {/* Resource label — sticky left */}
                <div
                  className="flex-shrink-0 px-3 py-3 border-r border-gray-200 bg-gray-50 flex items-start sticky left-0 z-10"
                  style={{ width: RESOURCE_COL_W }}
                >
                  <div className="text-[13px] font-semibold text-gray-800 leading-snug">
                    {r.user_nama}
                    <div className="text-[10px] font-normal text-gray-500 mt-0.5">
                      {r.schedule_timefrom.slice(0,5)} – {r.schedule_timeto.slice(0,5)}
                    </div>
                  </div>
                </div>

                {/* Time grid row */}
                <div className="relative flex-shrink-0" style={{ width: totalWidth }}>

                  {/* Background slot cells — one layer covering full row height */}
                  <div className="absolute inset-0 flex" style={{ zIndex: 0 }}>
                    {(() => {
                      const _rId   = r.user_id
                      const _rNama = r.user_nama
                      const _rPool: 'Aesthetic' | 'Medical' = r.schedule_type === 'Terapis' ? 'Aesthetic' : 'Medical'
                      return slots.slice(0, -1).map((slot, i) => {
                        const isDropTarget = dropTarget?.resourceId === r.user_id && dropTarget?.slot === slot
                        return (
                          <div
                            key={i}
                            onClick={() => setAddModal({ open: true, date: toInputDateValue(tanggal), time: slot, resourceId: _rId, resourceName: _rNama, userPool: _rPool })}
                            onDragOver={(e) => handleCellDragOver(e, r.user_id, slot)}
                            onDrop={(e) => handleCellDrop(e, r, slot)}
                            className={cn(
                              'flex-shrink-0 border-r border-gray-200/70 cursor-pointer hover:brightness-95 transition-all',
                              cellBg(i),
                              isDropTarget && 'outline outline-2 outline-brand-500 outline-offset-[-2px] brightness-95'
                            )}
                            style={{ width: SLOT_WIDTH, height: '100%' }}
                          />
                        )
                      })
                    })()}
                  </div>

                  {/* Cards — absolutely positioned; overlapping time ranges stack into separate vertical lanes */}
                  {(() => {
                    const CARD_H = 86
                    const CARD_GAP = 6
                    const CARD_PAD = 4
                    // Assign each card to the lowest vertical lane that has no time-range
                    // overlap with cards already placed there (interval-graph layout).
                    const laneIndexByAppId = new Map<string, number>()
                    const laneEndMinutes: number[] = []   // end-time (min) of last card in each lane

                    const sortedApps = [...apps].sort((a, b) => {
                      const sa = timeToMinutes(a.app_time), sb = timeToMinutes(b.app_time)
                      if (sa !== sb) return sa - sb
                      return timeToMinutes(a.app_endtime) - timeToMinutes(b.app_endtime)
                    })

                    sortedApps.forEach((a) => {
                      const start = timeToMinutes(a.app_time)
                      // Lane collision berdasarkan WAKTU ASLI appointment (bukan lebar
                      // visual yang di-inflate). Kartu hanya turun ke lane berikutnya bila
                      // jamnya BENAR-BENAR overlap dengan appointment lain — jadi appointment
                      // tunggal / berurutan tetap menempel di atas row (lane 0).
                      const end   = Math.max(start + SLOT_MINUTES, timeToMinutes(a.app_endtime))
                      // Cari lane pertama yang appointment terakhirnya sudah selesai (<= start).
                      let lane = laneEndMinutes.findIndex((laneEnd) => laneEnd <= start)
                      if (lane === -1) { lane = laneEndMinutes.length; laneEndMinutes.push(end) }
                      else laneEndMinutes[lane] = end
                      laneIndexByAppId.set(a.app_id, lane)
                    })

                    const maxLanes = Math.max(1, laneEndMinutes.length)
                    const containerH = maxLanes * (CARD_H + CARD_GAP) - CARD_GAP + CARD_PAD * 2

                    return (
                      <div className="relative pointer-events-none" style={{ zIndex: 1, height: containerH }}>
                        {apps.map((a) => {
                          const left      = timeToX(a.app_time)
                          const width     = Math.max(60, ((timeToMinutes(a.app_endtime) - timeToMinutes(a.app_time)) / SLOT_MINUTES) * SLOT_WIDTH - 8 + SLOT_WIDTH)
                          const laneIdx   = laneIndexByAppId.get(a.app_id) ?? 0
                          const top       = CARD_PAD + laneIdx * (CARD_H + CARD_GAP)
                          const isLocked  = LOCKED_STATUSES.has(a.app_status)
                          const isDragging = draggingId === a.app_id

                          return (
                            <div
                              key={a.app_id}
                              className="absolute pointer-events-auto group/card"
                              style={{ left, width, top, height: CARD_H }}
                              onMouseEnter={(e) => {
                                clearHideTimer()
                                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
                                hoverTimerRef.current = setTimeout(() => {
                                  setTooltipShown(false)
                                  setHoverTooltip({
                                    app: a,
                                    cardLeft: rect.left,
                                    cardRight: rect.right,
                                    cardTop: rect.top,
                                  })
                                  requestAnimationFrame(() => setTooltipShown(true))
                                }, 2000)
                              }}
                              onMouseLeave={() => {
                                if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current)
                                scheduleHide()
                              }}
                            >
                              <button
                                type="button"
                                draggable={!isLocked}
                                onDragStart={(e) => handleDragStart(e, a)}
                                onDragEnd={handleDragEnd}
                                onClick={(e) => { e.stopPropagation(); setEditAppointment(a) }}
                                onContextMenu={(e) => {
                                  e.preventDefault()
                                  e.stopPropagation()
                                  if (!isLocked) setCtxMenu({ x: e.clientX, y: e.clientY, app: a })
                                }}
                                className={cn(
                                  'w-full h-full text-left rounded-md border px-2.5 py-1.5 transition-all duration-150 ease-out hover:shadow-lg hover:scale-[1.06] hover:z-10',
                                  !isLocked && 'cursor-grab active:cursor-grabbing',
                                  isLocked && 'cursor-pointer opacity-80',
                                  isDragging && 'opacity-40'
                                )}
                                style={{ ...statusStyle(a.app_status), fontFamily: '"Google Sans", sans-serif' }}
                              >
                                <p className="text-[11px] font-semibold leading-tight truncate">
                                  {a.cust_no} - {a.cust_nama}
                                </p>
                                <p className="text-[10px] leading-tight truncate opacity-80">
                                  <span className="font-medium">Treatment:</span> {a.rawat_nama || '-'}
                                </p>
                                <p className="text-[10px] leading-tight truncate opacity-80">
                                  <span className="font-medium">Cat. Permanen:</span> {a.cust_keterangan || '-'}
                                </p>
                                <p className="text-[10px] leading-tight truncate opacity-80">
                                  <span className="font-medium">Catatan:</span> {a.app_catatan || '-'}
                                </p>
                                <p className="text-[10px] leading-tight truncate opacity-80">
                                  <span className="font-medium">Status:</span> {a.app_status}
                                </p>
                                {a.app_source && (
                                  <p className="text-[10px] leading-tight truncate opacity-60">
                                    #{a.app_source}
                                  </p>
                                )}
                              </button>

                            </div>
                          )
                        })}
                      </div>
                    )
                  })()}
                </div>
              </div>
            )
          })}
          </div>
          </div>
        </div>
      </div>

      <EditAppointmentModal
        open={!!editAppointment}
        onClose={() => setEditAppointment(null)}
        onSaved={() => { setEditAppointment(null); loadBoard() }}
        onDatang={(app) => { setEditAppointment(null); setScreeningApp(app as unknown as Appointment) }}
        appointment={editAppointment}
        resources={resources}
      />

      <AddAppointmentFreeModal
        open={addFreeOpen}
        onClose={() => setAddFreeOpen(false)}
        onSaved={() => { setAddFreeOpen(false); loadBoard() }}
        cabangkode={selectedCabang}
        cabangNama={selectedCabangNama}
        resources={resources}
        defaultDate={toInputDateValue(tanggal)}
      />

      <AddAppointmentModal
        open={addModal.open}
        onClose={() => setAddModal((m) => ({ ...m, open: false }))}
        onSaved={() => { setAddModal((m) => ({ ...m, open: false })); loadBoard() }}
        defaultDate={addModal.date}
        defaultTime={addModal.time}
        defaultResourceId={addModal.resourceId}
        defaultResourceName={addModal.resourceName}
        defaultUserPool={addModal.userPool}
        cabangkode={selectedCabang}
        cabangNama={selectedCabangNama}
      />

      <RescheduleReasonModal
        open={reasonModalOpen && !!pendingDrop}
        appNumber={pendingDrop?.app.app_number ?? ''}
        custNama={pendingDrop?.app.cust_nama ?? ''}
        onConfirm={confirmReschedule}
        onCancel={() => { setReasonModalOpen(false); setPendingDrop(null) }}
        loading={savingDrop}
      />

      <RescheduleModal
        open={!!rescheduleApp}
        onClose={() => setRescheduleApp(null)}
        onConfirm={handleCtxReschedule}
        appNumber={rescheduleApp?.app_number ?? ''}
        custNama={rescheduleApp?.cust_nama ?? ''}
        defaultDate={rescheduleApp?.app_date ?? ''}
        resources={resources}
        loading={savingReschedule}
      />

      {/* Hover tooltip — portal to body so it escapes overflow/zoom clipping.
          NOTE: no `zoom` here — `zoom` rescales the coordinate space and was the
          cause of the misplaced tooltip. We position with raw viewport coords. */}
      {hoverTooltip && draggingId === null && !ctxMenu && createPortal(
        (() => {
          const TOOLTIP_W = 300
          const GAP = 8
          // Use the measured height once available; fall back to an estimate on
          // the very first frame before measurement.
          const effectiveH = tooltipH || 320
          // Prefer to the right of the card; flip to the left if it would overflow.
          const overflowsRight = hoverTooltip.cardRight + GAP + TOOLTIP_W > window.innerWidth - 8
          const left = overflowsRight
            ? Math.max(8, hoverTooltip.cardLeft - GAP - TOOLTIP_W)
            : hoverTooltip.cardRight + GAP
          // Align top with the card row, clamp so it never spills off the bottom
          // (or top) of the viewport using the real measured height.
          const top = Math.min(
            Math.max(8, hoverTooltip.cardTop),
            Math.max(8, window.innerHeight - effectiveH - 8),
          )
          // Transform-origin points toward the card so the zoom grows from it.
          const origin = overflowsRight ? 'right top' : 'left top'
          return (
            <div
              ref={tooltipRef}
              className="fixed z-[9998] w-[300px] bg-white border border-gray-200 rounded-xl shadow-xl"
              onMouseEnter={clearHideTimer}
              onMouseLeave={scheduleHide}
              style={{
                left,
                top,
                transformOrigin: origin,
                transform: tooltipShown ? 'scale(1)' : 'scale(0.85)',
                opacity: tooltipShown ? 1 : 0,
                transition: 'transform 150ms ease-out, opacity 150ms ease-out',
              }}
            >
              <div className="px-4 pt-3 pb-2 border-b border-gray-100">
                <p className="text-[13px] font-bold text-gray-900 leading-snug">
                  {hoverTooltip.app.app_custaccount || hoverTooltip.app.cust_no} - {hoverTooltip.app.cust_nama}
                </p>
              </div>
              <div className="px-4 py-2.5 flex flex-col gap-1.5">
                <DetailRow label="Account"       value={hoverTooltip.app.app_custaccount || hoverTooltip.app.cust_no} />
                <DetailRow label="Phone"         value={hoverTooltip.app.cust_hp} />
                <div className="h-px bg-gray-100 my-0.5" />
                <DetailRow label="Event"         value={hoverTooltip.app.event_name} />
                <DetailRow label="Time"          value={`${hoverTooltip.app.app_time?.slice(0,5) ?? '-'} - ${hoverTooltip.app.app_endtime?.slice(0,5) ?? '-'}`} />
                <DetailRow label="Treatment"     value={hoverTooltip.app.rawat_nama} />
                <DetailRow label="Cat. Permanen" value={hoverTooltip.app.cust_keterangan} />
                <DetailRow label="Catatan"       value={hoverTooltip.app.app_catatan} />
                <div className="h-px bg-gray-100 my-0.5" />
                <DetailRow label="Created by"  value={hoverTooltip.app.app_createdby} />
                <DetailRow label="Created on"  value={formatDateTime(hoverTooltip.app.app_datecreated)} />
                {hoverTooltip.app.app_updateby && (
                  <>
                    <DetailRow label="Modified by" value={hoverTooltip.app.app_updateby} />
                    <DetailRow label="Modified on" value={formatDateTime(hoverTooltip.app.app_dateupdate)} />
                  </>
                )}
              </div>
            </div>
          )
        })(),
        document.body
      )}

      {/* Context menu */}
      {ctxMenu && (() => {
        const app = ctxMenu.app
        const isLeads = app.cust_no.startsWith('L')
        const MENU_W = 196
        const MENU_H = 320
        const left = ctxMenu.x + MENU_W > window.innerWidth  - 4 ? ctxMenu.x - MENU_W : ctxMenu.x + 2
        const top  = ctxMenu.y + MENU_H > window.innerHeight - 4 ? ctxMenu.y - MENU_H : ctxMenu.y
        return (
          <div
            ref={ctxMenuRef}
            className="fixed bg-white border border-gray-200 rounded-md shadow-xl py-0.5 w-[180px]"
            style={{ top, left, zoom: '108%', zIndex: 2147483647 }}
          >
            {/* Card identity header */}
            <div className="px-2.5 pt-2 pb-1.5 border-b border-gray-100">
              <p className="text-[11px] font-semibold text-gray-800 leading-snug truncate">{app.cust_no} – {app.cust_nama}</p>
              <p className="text-[10px] text-gray-400 leading-snug truncate">{app.app_number}</p>
              <p className="text-[10px] text-gray-400 leading-snug truncate">{app.app_time.slice(0,5)} · {app.rawat_nama || '-'}</p>
            </div>
            {canUpdate && (
              <>
                <div className="px-2.5 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wide">
                  Ubah Status
                </div>
                {(['Reservasi', 'Confirmed'] as const).map((s) => (
                  <button
                    key={s}
                    disabled={ctxSaving || app.app_status === s}
                    onClick={() => handleCtxStatusChange(app, s)}
                    className="w-full text-left px-2.5 py-1 text-[12px] text-gray-700 hover:bg-gray-50 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors"
                  >
                    {s}
                  </button>
                ))}
                {!isLeads && (
                  <>
                    <div className="h-px bg-gray-100 my-0.5" />
                    <button
                      disabled={ctxSaving || app.app_status === 'Datang'}
                      onClick={() => handleCtxStatusChange(app, 'Datang')}
                      className="w-full text-left px-2.5 py-1 text-[12px] text-gray-700 hover:bg-gray-50 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors"
                    >
                      Datang
                    </button>
                  </>
                )}
                <div className="h-px bg-gray-100 my-0.5" />
                <button
                  disabled={ctxSaving || LOCKED_STATUSES.has(app.app_status)}
                  onClick={() => { setCtxMenu(null); setRescheduleApp(app) }}
                  className="w-full text-left px-2.5 py-1 text-[12px] text-yellow-700 hover:bg-yellow-50 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors"
                >
                  Jadwal Ulang
                </button>
                <div className="h-px bg-gray-100 my-0.5" />
                {(['Tidak Datang', 'Batal: Sakit', 'Batal: Keluar Kota', 'Batal: No Feedback', 'Batal: Salah Input'] as const).map((s) => (
                  <button
                    key={s}
                    disabled={ctxSaving || app.app_status === s}
                    onClick={() => handleCtxStatusChange(app, s)}
                    className="w-full text-left px-2.5 py-1 text-[12px] text-red-600 hover:bg-red-50 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </>
            )}
          </div>
        )
      })()}

      {/* Screening modal — shown when "Datang" is chosen from context menu or edit modal */}
      <ScreeningModal
        open={!!screeningApp}
        onClose={() => setScreeningApp(null)}
        onSaved={() => { setScreeningApp(null); loadBoard() }}
        appNumber={screeningApp?.app_number ?? ''}
        appCabang={screeningApp?.app_cabang ?? ''}
        appDate={screeningApp?.app_date ?? ''}
        appTime={screeningApp?.app_time.slice(0, 5) ?? ''}
        appDuration={screeningApp?.app_duration ?? '60'}
        appResource={screeningApp?.app_resource ?? ''}
        custNo={screeningApp?.cust_no ?? ''}
        custNama={screeningApp?.cust_nama ?? ''}
        newCatatan={screeningApp?.app_catatan ?? ''}
      />
    </div>
  )
}
