import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { RefreshCw, Plus, Download, SlidersHorizontal, X } from 'lucide-react'
import { toast } from 'sonner'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import DataTable, { type SortDir, calcPageLimit, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import EditAppointmentModal from './EditAppointmentModal'
import ScreeningModal from './ScreeningModal'
import RescheduleModal from './RescheduleModal'
import AddAppointmentFreeModal from './AddAppointmentFreeModal'
import AppointmentFilterModal, { type AppointmentFilterParams } from './AppointmentFilterModal'

const ROW_HEIGHT = 30
const TABLE_HEADER_HEIGHT = 33
const PAGE_LIMIT_MIN = 5

const LOCKED_STATUSES = new Set([
  'Jadwal Ulang',
  'Datang', 'Selesai', 'Tidak Datang',
  'Batal: Sakit', 'Batal: Keluar Kota',
  'Batal: No Feedback', 'Batal: Salah Input',
])

interface AppRow {
  app_id: string
  app_number: string
  app_catatan: string | null
  app_type: string
  app_customer: string
  app_custaccount: string | null
  app_customer_type: 'Leads' | 'Customer'
  app_dateupdate: string | null
  app_cabang: string
  app_date: string
  app_time: string
  app_endtime: string | null
  app_datang: string | null
  cust_nama: string
  app_status: string
  app_duration: string
  app_treatment: string | null
  app_resource: string | null
  app_resource_id: string | null
}

interface ApiResponse {
  success: boolean
  total: number
  results: AppRow[]
}

interface AppDetail {
  app_id: string
  app_number: string
  app_date: string
  app_time: string
  app_endtime: string | null
  app_duration: string
  app_status: string
  app_catatan: string
  app_resource: string
  app_cabang: string
  cust_no: string
  cust_nama: string
  cust_hp: string
  cust_keterangan: string
  rawat_nama: string
  event_name: string | null
  app_createdby: string | null
  app_datecreated: string | null
  app_updateby: string | null
  app_dateupdate: string | null
}

interface Resource {
  user_id: string
  user_name: string
  user_nama: string
}

const STATUS_OPTS = [
  { value: 'Semua',        label: 'Semua' },
  // Semua kecuali pembatalan — dipakai drill-down badge appointment di Resource Showcase.
  { value: 'Tanpa Batal',  label: 'Semua (Tanpa Batal)' },
  { value: 'Reservasi',    label: 'Reservasi' },
  { value: 'Confirmed',    label: 'Confirmed' },
  { value: 'Datang',       label: 'Datang' },
  { value: 'Selesai',      label: 'Selesai' },
  { value: 'Tidak Datang', label: 'Tidak Datang' },
  { value: 'Jadwal Ulang', label: 'Jadwal Ulang' },
  // Alias yang dipahami backend sebagai keempat status batal sekaligus —
  // dipakai drill-down card "Batal" di Dashboard.
  { value: 'Batal',        label: 'Batal (Semua Jenis)' },
  { value: 'Batal: Sakit',       label: 'Batal: Sakit' },
  { value: 'Batal: Keluar Kota', label: 'Batal: Keluar Kota' },
  { value: 'Batal: No Feedback', label: 'Batal: No Feedback' },
  { value: 'Batal: Salah Input', label: 'Batal: Salah Input' },
]

const TYPE_OPTS = ['Semua', 'Medical', 'Medical MASC', 'Aesthetic', 'Medis'].map((v) => ({ value: v, label: v }))

function toInputDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function fmtTime(v?: string | null) {
  if (!v) return '-'
  return v.slice(0, 5)
}

function statusBadge(s: string) {
  const map: Record<string, string> = {
    'Reservasi':    'bg-gray-100 text-gray-600',
    'Confirmed':    'bg-blue-100 text-blue-700',
    'Datang':       'bg-green-100 text-green-700',
    'Selesai':      'bg-emerald-100 text-emerald-700',
    'Tidak Datang': 'bg-orange-100 text-orange-700',
    'Jadwal Ulang': 'bg-yellow-100 text-yellow-700',
  }
  const cls = map[s] ?? 'bg-red-100 text-red-600'
  return (
    <span className={cn('inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap', cls)}>
      {s}
    </span>
  )
}

export default function AppointmentListPage() {
  // Drill-down dari Dashboard: /appointment/list?date_from=..&date_to=..&status=..&cabang=..
  // Dibaca sekali sebagai nilai awal filter; setelah itu filter murni dikontrol user.
  const [searchParams] = useSearchParams()
  const initial = useRef({
    dateFrom: searchParams.get('date_from') ?? '',
    dateTo:   searchParams.get('date_to')   ?? '',
    status:   searchParams.get('status')    ?? '',
    cabang:   searchParams.get('cabang')    ?? '',
    resource: searchParams.get('resource')  ?? '',
  }).current

  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList(initial.cabang || undefined)

  const today = new Date()
  const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1)

  const [dateFrom,    setDateFrom]    = useState(initial.dateFrom || toInputDate(firstOfMonth))
  const [dateTo,      setDateTo]      = useState(initial.dateTo   || toInputDate(today))
  const [status,      setStatus]      = useState(initial.status   || 'Semua')
  const [appType,     setAppType]     = useState('Semua')
  const [resource,    setResource]    = useState(initial.resource || 'Semua')
  const [searchInput, setSearchInput] = useState('')
  const [search,      setSearch]      = useState('')

  const [resourceList, setResourceList] = useState<Resource[]>([])
  const [rows,    setRows]    = useState<AppRow[]>([])
  const [total,   setTotal]   = useState(0)
  const [page,    setPage]    = useState(1)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [sort,    setSort]    = useState<{ field: string; dir: SortDir } | null>(null)
  const [exporting, setExporting] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)

  // Nilai default filter (dipakai tombol "Reset" di dalam AppointmentFilterModal
  // DAN handleReset() toolbar) — bulan berjalan, semua status/type/resource,
  // tanpa search. SAMA seperti default awal saat halaman pertama dibuka.
  const defaultFilter: AppointmentFilterParams = {
    dateFrom: toInputDate(firstOfMonth), dateTo: toInputDate(today),
    status: 'Semua', appType: 'Semua', resource: 'Semua', search: '',
  }

  const [addOpen, setAddOpen] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)
  const [limit, setLimit] = useState(20)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const newLimit = calcPageLimit(h, { rowHeight: ROW_HEIGHT, headerHeight: TABLE_HEADER_HEIGHT, minRows: PAGE_LIMIT_MIN })
      setLimit((prev) => {
        if (prev === newLimit) return prev
        setPage(1)
        return newLimit
      })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Edit modal state
  const [editApp,       setEditApp]       = useState<AppDetail | null>(null)
  const [editResources, setEditResources] = useState<Resource[]>([])
  const [editLoading,   setEditLoading]   = useState(false)
  const [screeningApp,  setScreeningApp]  = useState<AppDetail | null>(null)

  // Context menu state
  const [ctxMenu,       setCtxMenu]       = useState<{ rowLeft: number; rowTop: number; rowBottom: number; row: AppRow } | null>(null)
  const [ctxPos,        setCtxPos]        = useState<{ top: number; left: number } | null>(null)
  const ctxMenuRef = useRef<HTMLDivElement>(null)
  const [ctxSaving,     setCtxSaving]     = useState(false)
  const [rescheduleRow, setRescheduleRow] = useState<AppRow | null>(null)
  const [savingReschedule, setSavingReschedule] = useState(false)
  // Resources for reschedule modal (loaded on ctx open)
  const [ctxResources,  setCtxResources]  = useState<Resource[]>([])

  // Close ctx menu on outside click
  useEffect(() => {
    function onAnyClick(e: MouseEvent) {
      if (ctxMenuRef.current && ctxMenuRef.current.contains(e.target as Node)) return
      setCtxMenu(null)
    }
    document.addEventListener('click', onAnyClick)
    return () => document.removeEventListener('click', onAnyClick)
  }, [])

  // Position the context menu AFTER it mounts, using its real measured size.
  // The menu is portalled to <body> as a SIBLING of #root, so it is NOT affected
  // by the `transform: scale(0.8)` on `#root > *`. That means the row's
  // getBoundingClientRect() (real viewport coords) maps 1:1 onto our fixed
  // top/left — no scale correction needed. We only clamp/flip against the
  // viewport using the menu's measured height so it never spills off-screen.
  useLayoutEffect(() => {
    if (!ctxMenu) { setCtxPos(null); return }
    const el = ctxMenuRef.current
    if (!el) return
    const MARGIN = 6
    const vw = window.innerWidth
    const vh = window.innerHeight
    const w = el.offsetWidth
    const h = el.offsetHeight
    // Desired: just below the row, left edge aligned to the row.
    let left = ctxMenu.rowLeft
    let top  = ctxMenu.rowBottom
    // Clamp horizontally inside the viewport.
    if (left + w + MARGIN > vw) left = vw - w - MARGIN
    if (left < MARGIN) left = MARGIN
    // Flip above the row if it would overflow the bottom edge.
    if (top + h + MARGIN > vh) top = Math.max(MARGIN, ctxMenu.rowTop - h)
    setCtxPos({ top, left })
  }, [ctxMenu])

  async function handleRowContextMenu(e: React.MouseEvent, row: AppRow) {
    e.preventDefault()
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    // Fetch Dokter+Terapis untuk cabang ini (sama seperti ScheduleBoard)
    const [y, mo, d] = row.app_date.split('-')
    const tanggal = `${d}-${mo}-${y}`
    const params = new URLSearchParams({ role: 'Semua', resource: 'Semua', cabang: row.app_cabang, tanggal, search: '' })
    fetch(`${API.getResourcesAndAppointments}?${params}`, { credentials: 'include' })
      .then((r) => r.json())
      .then((json: { resources?: Resource[] }) => {
        setCtxResources(json.resources ?? [])
      })
      .catch(() => {})
    setCtxMenu({ rowLeft: rect.left, rowTop: rect.top, rowBottom: rect.bottom, row })
  }

  async function handleCtxStatusChange(row: AppRow, newStatus: string) {
    setCtxMenu(null)
    if (newStatus === 'Datang') {
      // Need full detail to open screening modal
      setEditLoading(true)
      try {
        const detail = await apiFetch<{ success: boolean; data: AppDetail; message?: string }>(
          `${API.appointmentDetail}`, { method: 'POST', body: toFormBody({ app_number: row.app_number }) }
        )
        if (!detail.success) throw new Error(detail.message ?? 'Gagal memuat detail')
        setScreeningApp(detail.data)
      } catch (e) {
        const { toast } = await import('sonner')
        toast.error(e instanceof Error ? e.message : 'Tidak dapat memuat detail')
      } finally {
        setEditLoading(false)
      }
      return
    }
    setCtxSaving(true)
    try {
      const { toast } = await import('sonner')
      const res = await apiFetch<{ success: boolean; msg?: string; message?: string }>(API.updateStatus, {
        method: 'POST',
        body: toFormBody({
          app_number:      row.app_number,
          new_cabang:      row.app_cabang,
          new_status:      newStatus,
          new_catatan:     '',
          new_date:        row.app_date,
          new_time:        row.app_time.slice(0, 5),
          new_duration:    row.app_duration ?? '60',
          new_resource:    row.app_resource_id ?? '',
          new_pasien:      row.app_customer,
          client_datetime: clientDatetime(),
        }),
      })
      if (!res.success) throw new Error(res.msg ?? res.message ?? 'Gagal menyimpan')
      toast.success(`Status diubah ke "${newStatus}"`)
      fetchData(page, selectedCabang, dateFrom, dateTo, status, appType, resource, search, limit, sort)
    } catch (e) {
      const { toast } = await import('sonner')
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setCtxSaving(false)
    }
  }

  async function handleCtxReschedule({ newDate, newTime, newResourceId, alasan }: {
    newDate: string; newTime: string; newResourceId: string; alasan: string
  }) {
    if (!rescheduleRow) return
    const row = rescheduleRow
    setSavingReschedule(true)
    try {
      const { toast } = await import('sonner')
      const res = await apiFetch<{ success: boolean; message?: string }>(API.rescheduleDrag, {
        method: 'POST',
        body: toFormBody({
          app_number:      row.app_number,
          app_cabang:      row.app_cabang,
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
          app_number:    row.app_number,
          app_cabang:    row.app_cabang,
          app_catatan:   alasan,
          append:        '1',
          append_prefix: 'Jadwal Ulang',
        }),
      })
      toast.success('Salinan appointment dibuat dengan status "Reservasi"')
      setRescheduleRow(null)
      fetchData(page, selectedCabang, dateFrom, dateTo, status, appType, resource, search, limit, sort)
    } catch (err) {
      const { toast } = await import('sonner')
      toast.error(err instanceof Error ? err.message : 'Tidak dapat terhubung ke server')
    } finally {
      setSavingReschedule(false)
    }
  }

  async function handleAppNumberClick(row: AppRow) {
    setEditLoading(true)
    try {
      const [detailRes, resourceRes] = await Promise.all([
        apiFetch<{ success: boolean; data: AppDetail; message?: string }>(
          `${API.appointmentDetail}`, { method: 'POST', body: toFormBody({ app_number: row.app_number }) }
        ),
        apiFetch<{ success: boolean; data: Resource[] }>(
          `${API.appointmentResourceByCabang}`, { method: 'POST', body: toFormBody({ cabang: row.app_cabang }) }
        ),
      ])
      if (!detailRes.success) throw new Error(detailRes.message ?? 'Gagal memuat detail')
      // filter out the "Semua" sentinel from resources
      const resources = (resourceRes.data ?? []).filter((r) => r.user_id.toString() !== '0')
      setEditResources(resources)
      setEditApp(detailRes.data)
    } catch (e) {
      const { toast } = await import('sonner')
      toast.error(e instanceof Error ? e.message : 'Tidak dapat memuat detail appointment')
    } finally {
      setEditLoading(false)
    }
  }

  const fetchData = useCallback(async (
    pg: number, cab: string, df: string, dt: string,
    st: string, tp: string, res: string, q: string, lim: number,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    if (!cab) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = {
        start:     String((pg - 1) * lim),
        limit:     String(lim),
        cabang:    cab,
        date_from: df,
        date_to:   dt,
        status:    st,
        app_type:  tp,
        resource:  res,
        query:     q,
      }
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang 20 baris halaman itu saja, bukan seluruh data.
      if (srt) {
        body.sort_field = srt.field
        body.sort_dir   = srt.dir ?? 'asc'
      }
      const res2 = await apiFetch<ApiResponse>(API.appointmentList, {
        method: 'POST',
        body: toFormBody(body),
      })
      if (res2.success) {
        setRows(res2.results ?? [])
        setTotal(res2.total ?? 0)
      } else {
        setError('Gagal memuat data')
        setRows([])
        setTotal(0)
      }
    } catch {
      setError('Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selectedCabang) fetchData(page, selectedCabang, dateFrom, dateTo, status, appType, resource, search, limit, sort)
  }, [fetchData, page, selectedCabang, dateFrom, dateTo, status, appType, resource, search, limit, sort])

  // Daftar Dokter/Terapis untuk filter Resource di toolbar (mengikuti cabang aktif).
  useEffect(() => {
    if (!selectedCabang) return
    let cancelled = false
    apiFetch<{ success: boolean; data: Resource[] }>(API.appointmentResourceByCabang, {
      method: 'POST',
      body: toFormBody({ cabang: selectedCabang }),
    })
      .then((r) => { if (!cancelled) setResourceList(r.data ?? []) })
      .catch(() => { if (!cancelled) setResourceList([]) })
    return () => { cancelled = true }
  }, [selectedCabang])

  // Nilai difilter berdasarkan user_name (bukan user_nama) karena itu yang dicocokkan backend.
  // Nilai dari drill-down disisipkan sebagai fallback supaya Select tidak tampil kosong
  // selama daftar resource belum selesai dimuat.
  const resourceOpts = (() => {
    const opts = [{ value: 'Semua', label: 'Semua' }]
    for (const r of resourceList) {
      if (r.user_name === 'Semua') continue
      opts.push({ value: r.user_name, label: r.user_nama || r.user_name })
    }
    if (resource !== 'Semua' && !opts.some((o) => o.value === resource)) {
      opts.push({ value: resource, label: resource })
    }
    return opts
  })()

  function handleReset() {
    const df = toInputDate(firstOfMonth)
    const dt = toInputDate(today)
    setSearchInput('')
    setSearch('')
    setStatus('Semua')
    setAppType('Semua')
    setResource('Semua')
    setDateFrom(df)
    setDateTo(dt)
    setPage(1)
    setSort(null)
    fetchData(1, selectedCabang, df, dt, 'Semua', 'Semua', 'Semua', '', limit, null)
  }

  // Export ke Excel — file .xls berisi tabel HTML (dikenali Excel versi lama,
  // termasuk Office 2003 ke bawah, TANPA perlu library SheetJS/xlsx tambahan) —
  // pola sama dgn CustomersPage.tsx. Body request PERSIS sama dgn fetchData()
  // (tanggal, status, type, resource, search aktif) — backend
  // (AppList::export()) memakai filter WHERE yang identik dgn grid
  // (buildAppListFilter()), jadi yang diekspor SELALU hasil filter/pencarian
  // yang sedang aktif di layar, bukan seluruh data appointment.
  async function runExport() {
    if (!selectedCabang) return
    setExporting(true)
    try {
      const body: Record<string, string> = {
        cabang: selectedCabang,
        date_from: dateFrom,
        date_to: dateTo,
        status,
        app_type: appType,
        resource,
        query: search,
      }

      const res = await apiFetch<{ success: boolean; results: Record<string, unknown>[]; total: number; truncated: boolean; message?: string }>(
        API.appointmentListExport,
        { method: 'POST', body: toFormBody(body) })
      if (!res.success || !res.results?.length) { toast.error(res.message ?? 'Tidak ada data untuk diekspor.'); return }

      // kolom: [key, header, tipe] — tipe menentukan format/alignment sel di Excel.
      const kolom: [string, string, 'text' | 'date' | 'time'][] = [
        ['app_number', 'No Appointment', 'text'], ['app_custaccount', 'Customer', 'text'],
        ['cust_nama', 'Name', 'text'], ['app_type', 'Type', 'text'],
        ['app_treatment', 'Treatment', 'text'], ['app_resource', 'Dokter / Resource', 'text'],
        ['app_date', 'Tanggal', 'date'], ['app_status', 'Status', 'text'],
        ['app_catatan', 'Catatan', 'text'], ['app_customer_type', 'Tipe', 'text'],
        ['app_time', 'Jam Mulai', 'time'], ['app_endtime', 'Jam Selesai', 'time'],
        ['app_datang', 'Jam Datang', 'time'], ['app_dateupdate', 'Date Update', 'text'],
      ]
      const escHtml = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v)
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      }
      // Semua kolom dipaksa teks (mso-number-format:\@) — tanggal/jam sengaja
      // TIDAK diserahkan ke auto-detect Excel, supaya format id-ID (jam
      // HH:MM:SS, tanggal Y-m-d dari backend) tidak disalahartikan locale lain.
      const tdAttr = ' style="mso-number-format:\\@"'
      const theadHtml = `<tr>${kolom.map(([, h]) => `<th>${escHtml(h)}</th>`).join('')}</tr>`
      const rowsHtml = res.results.map(r =>
        `<tr>${kolom.map(([key]) => `<td${tdAttr}>${escHtml(r[key])}</td>`).join('')}</tr>`
      ).join('')
      const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8">
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>
<x:Name>Appointments</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
<style>td,th{mso-number-format:\\@;} th{font-weight:bold;background:#f0f0f0;}</style>
</head><body><table border="1">${theadHtml}${rowsHtml}</table></body></html>`

      const blob = new Blob([html], { type: 'application/vnd.ms-excel' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `appointments_${new Date().toISOString().slice(0, 10)}.xls`
      a.click()
      URL.revokeObjectURL(url)

      toast.success(`${res.total} baris diekspor.${res.truncated ? ' Dibatasi 10.000 baris pertama — persempit filter untuk data lengkap.' : ''}`)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengekspor.')
    } finally { setExporting(false) }
  }

  return (
    <div className="p-4 h-full flex flex-col">

      <PageHeader
        breadcrumbs={[{ label: 'Appointment', href: '#' }, { label: 'Appointment List' }]}
        title="Appointment List"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => { setSelectedCabang(kode); setPage(1) }}
          />
        }
      />

      <Toolbar className="border-gray-300">
        <Button
          size="sm"
          onClick={() => setAddOpen(true)}
          icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
          className="flex-shrink-0"
          style={{ zoom: '90%' }}
        >
          New Appointment
        </Button>
        <ToolbarDivider />

        <ToolbarGhostButton
          icon={<SlidersHorizontal className="w-3.5 h-3.5 text-brand-600" />}
          onClick={() => setFilterOpen(true)}
        >
          Filter
        </ToolbarGhostButton>

        {/* Ringkasan filter aktif — periode selalu tampil (tak pernah kosong),
            chip lain hanya muncul kalau berbeda dari "Semua"/kosong. Tiap chip
            bisa dihapus sendiri tanpa buka modal (mis. hapus filter Status saja). */}
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[11px] flex-shrink-0">
            {formatDate(dateFrom)} – {formatDate(dateTo)}
          </span>
          {status !== 'Semua' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 text-[11px] flex-shrink-0">
              {STATUS_OPTS.find((o) => o.value === status)?.label ?? status}
              <button type="button" onClick={() => { setStatus('Semua'); setPage(1) }} className="hover:text-brand-900"><X className="w-3 h-3" /></button>
            </span>
          )}
          {appType !== 'Semua' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 text-[11px] flex-shrink-0">
              {appType}
              <button type="button" onClick={() => { setAppType('Semua'); setPage(1) }} className="hover:text-brand-900"><X className="w-3 h-3" /></button>
            </span>
          )}
          {resource !== 'Semua' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 text-[11px] flex-shrink-0">
              {resourceOpts.find((o) => o.value === resource)?.label ?? resource}
              <button type="button" onClick={() => { setResource('Semua'); setPage(1) }} className="hover:text-brand-900"><X className="w-3 h-3" /></button>
            </span>
          )}
          {search !== '' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 text-[11px] min-w-0">
              <span className="truncate max-w-[140px]">"{search}"</span>
              <button type="button" onClick={() => { setSearchInput(''); setSearch(''); setPage(1) }} className="hover:text-brand-900 flex-shrink-0"><X className="w-3 h-3" /></button>
            </span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2 flex-shrink-0">
          <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
            Reset
          </ToolbarGhostButton>
          <ToolbarGhostButton
            icon={<Download className="w-3.5 h-3.5 text-emerald-600" />}
            onClick={runExport}
            disabled={exporting || !selectedCabang}
            title="Export ke Excel (.xls) sesuai filter/pencarian aktif"
          >
            {exporting ? 'Mengekspor...' : 'Export Excel'}
          </ToolbarGhostButton>
        </div>
      </Toolbar>

      <AppointmentFilterModal
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        onApply={(p) => {
          setDateFrom(p.dateFrom); setDateTo(p.dateTo)
          setStatus(p.status); setAppType(p.appType); setResource(p.resource)
          setSearchInput(p.search); setSearch(p.search)
          setPage(1)
        }}
        initial={{ dateFrom, dateTo, status, appType, resource, search: searchInput }}
        defaults={defaultFilter}
        statusOpts={STATUS_OPTS}
        typeOpts={TYPE_OPTS}
        resourceOpts={resourceOpts}
      />

      {/* Table */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<AppRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={rows}
          rowKey={(r) => r.app_id}
          sort={sort}
          externallySorted
          onSortChange={(s) => { setSort(s); setPage(1) }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.app_id === r.app_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : undefined}
          columns={[
            {
              key: 'app_number', header: 'No Appointment', sortable: true,
              className: 'min-w-[140px]',
              cell: (r) => (
                <button
                  type="button"
                  onClick={() => handleAppNumberClick(r)}
                  onContextMenu={(e) => handleRowContextMenu(e, r)}
                  disabled={editLoading}
                  title="Klik untuk edit · Klik kanan untuk menu status"
                  className="font-medium text-brand-600 hover:text-brand-800 hover:underline whitespace-nowrap disabled:opacity-50 disabled:cursor-wait transition-colors"
                >
                  {r.app_number || '-'}
                </button>
              ),
            },
            { key: 'app_custaccount', header: 'Customer', sortable: true, className: 'min-w-[90px]', cell: (r) => r.app_custaccount || '-' },
            {
              key: 'cust_nama', header: 'Name', sortable: true,
              className: 'min-w-[160px] max-w-[240px]',
              cell: (r) => <span className="block truncate" title={r.cust_nama}>{r.cust_nama || '-'}</span>,
            },
            { key: 'app_type', header: 'Type', sortable: true, className: 'min-w-[80px]', cell: (r) => r.app_type || '-' },
            {
              key: 'app_treatment', header: 'Treatment', sortable: true,
              className: 'min-w-[180px] max-w-[280px]',
              cell: (r) => <span className="block truncate" title={r.app_treatment ?? ''}>{r.app_treatment || '-'}</span>,
            },
            {
              key: 'app_resource', header: 'Dokter / Resource', sortable: true,
              className: 'min-w-[160px] max-w-[200px]',
              cell: (r) => <span className="block truncate" title={r.app_resource ?? ''}>{r.app_resource || '-'}</span>,
            },
            { key: 'app_date',    header: 'Tanggal',     sortable: true, className: 'min-w-[100px]', cell: (r) => formatDate(r.app_date) },
            {
              key: 'app_status', header: 'Status', sortable: true,
              className: 'min-w-[110px]',
              cell: (r) => statusBadge(r.app_status),
            },
            { key: 'app_catatan', header: 'Catatan',      sortable: true, className: 'min-w-[160px] max-w-[240px]', cell: (r) => <span className="block truncate" title={r.app_catatan ?? ''}>{r.app_catatan || '-'}</span> },
            {
              key: 'app_customer_type', header: 'Tipe', sortable: true, className: 'min-w-[90px]',
              cell: (r) => r.app_customer_type === 'Leads'
                ? <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-orange-100 text-orange-700 border border-orange-200">Leads</span>
                : <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-blue-100 text-blue-700 border border-blue-200">Customer</span>,
            },
            { key: 'app_time',    header: 'Jam Mulai',   sortable: true, className: 'min-w-[85px]',  cell: (r) => fmtTime(r.app_time) },
            { key: 'app_endtime', header: 'Jam Selesai', sortable: true, className: 'min-w-[90px]',  cell: (r) => fmtTime(r.app_endtime) },
            { key: 'app_datang',  header: 'Jam Datang',  sortable: true, className: 'min-w-[90px]',  cell: (r) => fmtTime(r.app_datang) },
            {
              key: 'app_dateupdate', header: 'Date Update', sortable: true, className: 'min-w-[130px]',
              cell: (r) => formatDateTime(r.app_dateupdate),
            },
          ]}
        />
      </div>

      <Pagination
        page={page}
        total={total}
        limit={limit}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, selectedCabang, dateFrom, dateTo, status, appType, resource, search, limit, sort)}
      />

      <EditAppointmentModal
        open={!!editApp}
        onClose={() => setEditApp(null)}
        onSaved={() => {
          setEditApp(null)
          fetchData(page, selectedCabang, dateFrom, dateTo, status, appType, resource, search, limit, sort)
        }}
        onDatang={(app) => {
          setEditApp(null)
          setScreeningApp(app as unknown as AppDetail)
        }}
        appointment={editApp}
        resources={editResources}
      />

      <RescheduleModal
        open={!!rescheduleRow}
        onClose={() => setRescheduleRow(null)}
        onConfirm={handleCtxReschedule}
        appNumber={rescheduleRow?.app_number ?? ''}
        custNama={rescheduleRow?.cust_nama ?? ''}
        defaultDate={rescheduleRow?.app_date ?? ''}
        resources={ctxResources}
        loading={savingReschedule}
      />

      {/* Context menu — portal ke body agar tidak terclip scroll container */}
      {ctxMenu && createPortal(
        (() => {
          const row = ctxMenu.row
          const isLeads = row.app_customer.startsWith('L')
          const isLocked = LOCKED_STATUSES.has(row.app_status)
          // Status terminal (Tidak Datang / semua Batal) → semua item disabled
          const isFullyLocked = [
            'Tidak Datang', 'Selesai',
            'Batal: Sakit', 'Batal: Keluar Kota',
            'Batal: No Feedback', 'Batal: Salah Input',
          ].includes(row.app_status)
          const MENU_W = 180
          return (
            <div
              ref={ctxMenuRef}
              className="fixed bg-white border border-gray-200 rounded-md shadow-xl py-0.5 overflow-y-auto"
              style={{
                top: ctxPos?.top ?? -9999,
                left: ctxPos?.left ?? -9999,
                width: MENU_W,
                maxHeight: '236px',
                visibility: ctxPos ? 'visible' : 'hidden',
                zIndex: 2147483647,
              }}
            >
              {/* Header */}
              <div className="px-2 pt-1.5 pb-1 border-b border-gray-100">
                <p className="text-[10.5px] font-semibold text-gray-800 leading-snug truncate">{row.app_customer} – {row.cust_nama}</p>
                <p className="text-[9.5px] text-gray-400 leading-snug truncate">{row.app_number}</p>
                <p className="text-[9.5px] text-gray-400 leading-snug truncate">{row.app_time.slice(0,5)} · {row.app_treatment || '-'}</p>
              </div>

              {!isLocked && (
                <>
                  <div className="px-2 py-0.5 text-[9px] font-semibold text-gray-400 uppercase tracking-wide">
                    Ubah Status
                  </div>
                  {(['Reservasi', 'Confirmed'] as const).map((s) => (
                    <button
                      key={s}
                      disabled={isFullyLocked || ctxSaving || row.app_status === s}
                      onClick={() => handleCtxStatusChange(row, s)}
                      className="w-full text-left px-2 py-[3px] text-[11px] text-gray-700 hover:bg-gray-50 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                  {!isLeads && (
                    <>
                      <div className="h-px bg-gray-100 my-0.5" />
                      <button
                        disabled={isFullyLocked || ctxSaving || row.app_status === 'Datang'}
                        onClick={() => handleCtxStatusChange(row, 'Datang')}
                        className="w-full text-left px-2 py-[3px] text-[11px] text-gray-700 hover:bg-gray-50 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors"
                      >
                        Datang
                      </button>
                    </>
                  )}
                  <div className="h-px bg-gray-100 my-0.5" />
                  <button
                    disabled={isFullyLocked || ctxSaving}
                    onClick={() => { setCtxMenu(null); setRescheduleRow(row) }}
                    className="w-full text-left px-2 py-[3px] text-[11px] text-yellow-700 hover:bg-yellow-50 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors"
                  >
                    Jadwal Ulang
                  </button>
                  <div className="h-px bg-gray-100 my-0.5" />
                  {(['Tidak Datang', 'Batal: Sakit', 'Batal: Keluar Kota', 'Batal: No Feedback', 'Batal: Salah Input'] as const).map((s) => (
                    <button
                      key={s}
                      disabled={ctxSaving || row.app_status === s}
                      onClick={() => handleCtxStatusChange(row, s)}
                      className="w-full text-left px-2 py-[3px] text-[11px] text-red-600 hover:bg-red-50 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </>
              )}
            </div>
          )
        })(),
        document.body
      )}

      {screeningApp && (
        <ScreeningModal
          open={!!screeningApp}
          onClose={() => setScreeningApp(null)}
          onSaved={() => {
            const savedApp = screeningApp!
            setScreeningApp(null)
            // Optimistic update — langsung update row tanpa tunggu refetch
            const nowTime = new Date().toTimeString().slice(0, 8)
            setRows((prev) => prev.map((r) =>
              r.app_number === savedApp.app_number
                ? { ...r, app_status: 'Datang', app_datang: nowTime }
                : r
            ))
            // Refetch di background untuk sinkronisasi data server
            fetchData(page, selectedCabang, dateFrom, dateTo, status, appType, resource, search, limit, sort)
          }}
          appNumber={screeningApp.app_number}
          appCabang={screeningApp.app_cabang}
          appDate={screeningApp.app_date}
          appTime={screeningApp.app_time.slice(0, 5)}
          appDuration={screeningApp.app_duration ?? '60'}
          appResource={screeningApp.app_resource ?? ''}
          custNo={screeningApp.cust_no}
          custNama={screeningApp.cust_nama}
          newCatatan={screeningApp.app_catatan ?? ''}
        />
      )}

      <AddAppointmentFreeModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSaved={() => {
          setAddOpen(false)
          fetchData(page, selectedCabang, dateFrom, dateTo, status, appType, resource, search, limit, sort)
        }}
        cabangkode={selectedCabang}
        cabangNama={selectedCabangNama}
        resources={[]}
      />
    </div>
  )
}
