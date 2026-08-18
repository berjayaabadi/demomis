import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { RefreshCw, ChevronRight, Check } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import { cn } from '@/lib/utils'
import DataTable, { calcPageLimit, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import Modal from '@/components/ui/modal'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider } from '@/components/ui/page-layout'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { formatDate, formatDateTime } from '@/lib/date'

interface Cabang { cabang_id: number; cabang_kode: string; cabang_nama: string }

interface OverviewRow {
  user_id: string
  user_name: string
  user_nama: string
  cabang: string
  jadwal_hari_ini: string
  schedule_timefrom_hari_ini: string
  schedule_timeto_hari_ini: string
  total_tindakan_hari_ini: string | number
  total_tindakan_bulan_ini: string | number
  [key: string]: string | number
}

interface ApiResponse {
  success: boolean
  total: string | number
  results: OverviewRow[]
}

interface AppRow {
  app_id: string
  app_no: string
  cust_no: string
  cust_nama: string
  app_date: string
  app_status: string
  [key: string]: string
}

interface AppResponse {
  success: boolean
  total: string | number
  results: AppRow[]
}

const ROLES = ['Dokter', 'Terapis']
const ROW_HEIGHT          = 32
const TABLE_HEADER_HEIGHT = 33
const PAGE_LIMIT_MIN      = 5
const APP_PAGE_LIMIT      = 20

function fmt(v: string | number | null | undefined) {
  if (v === null || v === undefined || v === '') return '-'
  return String(v)
}

// ── Context Menu ──────────────────────────────────────────────────────────────
function ContextMenu({ x, y, onViewAppointment, onViewTindakan, onClose }: {
  x: number; y: number
  onViewAppointment: () => void
  onViewTindakan: () => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onMd(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [onClose])

  return (
    <div
      ref={ref}
      className="fixed z-[9999] bg-white border border-gray-200 rounded-lg shadow-xl py-1 min-w-[210px]"
      style={{ top: y, left: x, zoom: '110%' }}
    >
      <button
        onClick={() => { onViewAppointment(); onClose() }}
        className="w-full text-left px-4 py-2 text-[13px] text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors flex items-center gap-2"
      >
        <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5 text-brand-500 flex-shrink-0">
          <rect x="2" y="2" width="12" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.5"/>
          <path d="M5 6h6M5 9h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
        View Appointment List
      </button>
      <button
        onClick={() => { onViewTindakan(); onClose() }}
        className="w-full text-left px-4 py-2 text-[13px] text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors flex items-center gap-2"
      >
        <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5 text-green-500 flex-shrink-0">
          <path d="M3 4h10v9a1 1 0 01-1 1H4a1 1 0 01-1-1V4zM6 4V2.5a.5.5 0 01.5-.5h3a.5.5 0 01.5.5V4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
          <path d="M5.5 7.5h5M5.5 10h3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
        </svg>
        Rekam Medis Bulan Ini
      </button>
    </div>
  )
}

// ── Tindakan Modal (Rekam Medis) ─────────────────────────────────────────────
interface RekamMedisRow {
  rmedis_id: string
  rmedis_no: string
  rmedis_tanggal: string
  rmedis_jenis: string
  rmedis_status: string
  cust_no: string
  cust_nama: string
}

interface RmtRow {
  rmt_id: string
  rmt_treatmentkode: string
  rmt_treatmentname: string
  rmt_type: string
  rmt_qty: string
  rmt_status: string
  rmt_jamproses: string
  rmt_jamselesai: string
  rmt_asistensi: string
  rmt_catatan: string
}

function RmtDetail({ rmedisId }: { rmedisId: string }) {
  const [rows, setRows]       = useState<RmtRow[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded]   = useState(false)

  useEffect(() => {
    if (loaded) return
    setLoading(true)
    apiFetch<{ success: boolean; results: RmtRow[] }>(
      `${API.getRmtByRmedisId}?rmedis_id=${encodeURIComponent(rmedisId)}`
    ).then((res) => {
      setRows(res.results ?? [])
      setLoaded(true)
    }).catch(() => setRows([]))
     .finally(() => setLoading(false))
  }, [rmedisId])

  if (loading) return (
    <div className="flex items-center gap-2 py-2 pl-2 text-gray-400 text-xs">
      <div className="w-3 h-3 border-2 border-brand-400 border-t-transparent rounded-full animate-spin" />
      Memuat...
    </div>
  )
  if (!rows.length) return <div className="py-2 pl-2 text-xs text-gray-400">Tidak ada tindakan</div>

  return (
    <div className="bg-gray-50 border-t border-gray-200">
      <table className="w-full text-[11px]">
        <thead>
          <tr className="bg-gray-100 text-gray-500 text-left">
            <th className="px-3 py-1.5 font-medium">Kode</th>
            <th className="px-3 py-1.5 font-medium">Nama Treatment</th>
            <th className="px-3 py-1.5 font-medium">Type</th>
            <th className="px-3 py-1.5 font-medium text-center">Qty</th>
            <th className="px-3 py-1.5 font-medium">Status</th>
            <th className="px-3 py-1.5 font-medium">Jam Proses</th>
            <th className="px-3 py-1.5 font-medium">Jam Selesai</th>
            <th className="px-3 py-1.5 font-medium">Asisten</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.rmt_id} className="border-t border-gray-200 hover:bg-gray-100">
              <td className="px-3 py-1.5 font-mono text-gray-500">{r.rmt_treatmentkode || '-'}</td>
              <td className="px-3 py-1.5">{r.rmt_treatmentname || '-'}</td>
              <td className="px-3 py-1.5 text-gray-500">{r.rmt_type || '-'}</td>
              <td className="px-3 py-1.5 text-center">{r.rmt_qty || '-'}</td>
              <td className="px-3 py-1.5">
                <span className={cn(
                  'inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium',
                  r.rmt_status === 'selesai' ? 'bg-green-100 text-green-700' :
                  r.rmt_status === 'proses'  ? 'bg-blue-100 text-blue-700' :
                  'bg-gray-100 text-gray-600'
                )}>{r.rmt_status || '-'}</span>
              </td>
              <td className="px-3 py-1.5 text-gray-500">{r.rmt_jamproses || '-'}</td>
              <td className="px-3 py-1.5 text-gray-500">{r.rmt_jamselesai || '-'}</td>
              <td className="px-3 py-1.5 text-gray-500">{r.rmt_asistensi || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TindakanModal({ open, onClose, row, date, cabang }: {
  open: boolean; onClose: () => void
  row: OverviewRow | null
  date: string   // YYYY-MM-DD
  cabang: string
}) {
  const [tRows, setTRows]   = useState<RekamMedisRow[]>([])
  const [total, setTotal]   = useState(0)
  const [page, setPage]     = useState(1)
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const PAGE_LIMIT = 25

  const bulanLabel = date ? (() => {
    const d = new Date(date)
    return d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
  })() : ''

  const load = useCallback(async (p: number) => {
    if (!row) return
    setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; total: number; results: RekamMedisRow[] }>(
        API.getRekamMedisByResource, {
          method: 'POST',
          body: toFormBody({
            user_id: row.user_id,
            tgl:     date,
            cabang,
            start:   String((p - 1) * PAGE_LIMIT),
            limit:   String(PAGE_LIMIT),
          }),
        }
      )
      setTRows(res.results ?? [])
      setTotal(res.total ?? 0)
      setExpanded(new Set())
    } catch {
      toast.error('Gagal memuat data rekam medis')
      setTRows([])
    } finally {
      setLoading(false)
    }
  }, [row, date, cabang])

  useEffect(() => {
    if (open && row) { setPage(1); load(1) }
  }, [open, row])

  useEffect(() => {
    if (open && row) load(page)
  }, [page])

  const statusCls = (s: string) => {
    if (s === 'Posted') return 'bg-green-100 text-green-700'
    if (s === 'Proses')  return 'bg-blue-100 text-blue-700'
    return 'bg-gray-100 text-gray-600'
  }

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Rekam Medis — ${row?.user_nama ?? ''}`}
      subtitle={bulanLabel}
      width={900}
      zoom={1}
      centered
      maxHeight="85vh"
      footer={<Button variant="outline" onClick={onClose}>Tutup</Button>}
    >
      <div className="px-4 py-3 flex flex-col gap-2">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-gray-400">
            <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
            Memuat data...
          </div>
        ) : tRows.length === 0 ? (
          <div className="py-16 text-center text-gray-400 text-sm">Tidak ada rekam medis bulan ini</div>
        ) : (
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr className="bg-gray-50 text-gray-600 text-left border-b border-gray-200">
                  <th className="px-3 py-2 w-8" />
                  <th className="px-3 py-2 font-semibold">Tanggal</th>
                  <th className="px-3 py-2 font-semibold">No. RM</th>
                  <th className="px-3 py-2 font-semibold text-center">Status</th>
                  <th className="px-3 py-2 font-semibold">No. Pasien</th>
                  <th className="px-3 py-2 font-semibold">Nama Pasien</th>
                  <th className="px-3 py-2 font-semibold">Jenis</th>
                </tr>
              </thead>
              <tbody>
                {tRows.map((r, i) => {
                  const isExp = expanded.has(r.rmedis_id)
                  return (
                    <>
                      <tr
                        key={r.rmedis_id}
                        className={cn('border-b border-gray-100 cursor-pointer hover:bg-brand-50 transition-colors', i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50')}
                        onClick={() => toggleExpand(r.rmedis_id)}
                      >
                        <td className="px-3 py-2 text-center text-gray-400">
                          <ChevronRight className={cn('w-3.5 h-3.5 transition-transform', isExp ? 'rotate-90' : '')} />
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(r.rmedis_tanggal)}</td>
                        <td className="px-3 py-2 whitespace-nowrap font-mono text-xs text-brand-700 font-medium">{r.rmedis_no || '-'}</td>
                        <td className="px-3 py-2 text-center">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${statusCls(r.rmedis_status)}`}>
                            {r.rmedis_status}
                          </span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-gray-500">{r.cust_no || '-'}</td>
                        <td className="px-3 py-2">{r.cust_nama || '-'}</td>
                        <td className="px-3 py-2 text-gray-500">{r.rmedis_jenis || '-'}</td>
                      </tr>
                      {isExp && (
                        <tr key={`${r.rmedis_id}-detail`}>
                          <td colSpan={7} className="p-0">
                            <RmtDetail rmedisId={r.rmedis_id} />
                          </td>
                        </tr>
                      )}
                    </>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={page}
          total={total}
          limit={PAGE_LIMIT}
          loading={loading}
          onPageChange={setPage}
          onRefresh={() => load(page)}
        />
      </div>
    </Modal>
  )
}

// ── Appointment Detail Modal (readonly) ───────────────────────────────────────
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

const STATUS_STYLE: Record<string, string> = {
  'Reservasi':          'bg-gray-100 text-gray-700 border-gray-300',
  'Confirmed':          'bg-blue-100 text-blue-700 border-blue-300',
  'Datang':             'bg-green-100 text-green-700 border-green-300',
  'Selesai':            'bg-green-100 text-green-700 border-green-300',
  'Jadwal Ulang':       'bg-yellow-100 text-yellow-700 border-yellow-300',
  'Tidak Datang':       'bg-red-100 text-red-600 border-red-300',
  'Batal: Sakit':       'bg-red-100 text-red-600 border-red-300',
  'Batal: Keluar Kota': 'bg-red-100 text-red-600 border-red-300',
  'Batal: No Feedback': 'bg-red-100 text-red-600 border-red-300',
  'Batal: Salah Input': 'bg-red-100 text-red-600 border-red-300',
}

function AppointmentDetailModal({ open, onClose, appNumber }: {
  open: boolean
  onClose: () => void
  appNumber: string
}) {
  const [detail, setDetail]   = useState<AppDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [auditOpen, setAuditOpen] = useState(false)

  useEffect(() => {
    if (!open || !appNumber) return
    setDetail(null)
    setError(null)
    setLoading(true)
    apiFetch<{ success: boolean; data: AppDetail; message?: string }>(
      API.appointmentDetail, {
        method: 'POST',
        body: toFormBody({ app_number: appNumber }),
      }
    ).then((res) => {
      if (!res.success) throw new Error(res.message ?? 'Tidak ditemukan')
      setDetail(res.data)
    }).catch((e) => {
      setError(e instanceof Error ? e.message : 'Gagal memuat detail')
    }).finally(() => setLoading(false))
  }, [open, appNumber])

  const d = detail
  const statusCls = d ? (STATUS_STYLE[d.app_status] ?? 'bg-gray-100 text-gray-600 border-gray-300') : ''

  const RO = ({ label, value }: { label: string; value?: string | null }) => (
    <div className="flex items-start gap-3 min-h-[30px]">
      <span className="w-[130px] flex-shrink-0 text-sm text-gray-400">{label}:</span>
      <span className="text-sm text-gray-800 flex-1">{value?.trim() || '-'}</span>
    </div>
  )

  return (
    <>
    <Modal
      open={open}
      onClose={onClose}
      title="Detail Appointment"
      subtitle={appNumber}
      width={500}
      centered
      zoom={1}
      maxHeight="90vh"
      headerActions={appNumber ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
      footer={<Button variant="outline" onClick={onClose}>Tutup</Button>}
    >
      <div className="px-5 py-4 flex flex-col gap-2">
        {loading && (
          <div className="flex items-center justify-center gap-2 py-12 text-gray-400">
            <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
            Memuat detail...
          </div>
        )}
        {error && <div className="text-red-500 text-sm py-4 text-center">{error}</div>}
        {d && (
          <>
            <div className="flex items-center gap-2 mb-1">
              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusCls}`}>
                {d.app_status}
              </span>
              <span className="text-xs text-gray-400">{d.app_cabang}</span>
            </div>
            <div className="h-px bg-gray-100 mb-1" />
            <RO label="Nama Pasien"  value={d.cust_nama} />
            <RO label="No. Pasien"   value={d.cust_no} />
            <RO label="No. HP"       value={d.cust_hp} />
            <RO label="Keterangan"   value={d.cust_keterangan} />
            <div className="h-px bg-gray-100 my-1" />
            <RO label="Treatment"    value={d.rawat_nama} />
            <RO label="Event"        value={d.event_name} />
            <RO label="Tanggal"      value={formatDate(d.app_date)} />
            <RO label="Jam"          value={d.app_time ? d.app_time.slice(0, 5) : undefined} />
            <RO label="Durasi"       value={d.app_duration ? `${d.app_duration} menit` : undefined} />
            <RO label="Catatan"      value={d.app_catatan} />
            <div className="h-px bg-gray-100 my-1" />
            <RO label="Dibuat oleh"  value={d.app_createdby} />
            <RO label="Dibuat"       value={formatDateTime(d.app_datecreated)} />
            <RO label="Diubah oleh"  value={d.app_updateby} />
            <RO label="Diubah"       value={formatDateTime(d.app_dateupdate)} />
          </>
        )}
      </div>
    </Modal>

    {appNumber && (
      <AuditTrailModal
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        refLabel={appNumber}
        endpoint={`${API.appointmentAuditTrail}?app_number=${encodeURIComponent(appNumber)}`}
      />
    )}
    </>
  )
}

// ── Appointment List Modal ────────────────────────────────────────────────────
function AppointmentModal({ open, onClose, row, initDate, initCabang, cabangList }: {
  open: boolean
  onClose: () => void
  row: OverviewRow | null
  initDate: string
  initCabang: string
  cabangList: Cabang[]
}) {
  const [filterDate, setFilterDate]       = useState(initDate)
  const [filterCabang, setFilterCabang]   = useState(initCabang)
  const [cabangOpen, setCabangOpen]       = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [appRows, setAppRows]   = useState<AppRow[]>([])
  const [appTotal, setAppTotal] = useState(0)
  const [appPage, setAppPage]   = useState(1)
  const [appLoading, setAppLoading] = useState(false)

  const [detailOpen, setDetailOpen]       = useState(false)
  const [detailAppNo, setDetailAppNo]     = useState('')

  // Reset filters when modal opens
  useEffect(() => {
    if (open) { setFilterDate(initDate); setFilterCabang(initCabang) }
  }, [open, initDate, initCabang])

  // Close cabang dropdown on outside click
  useEffect(() => {
    if (!cabangOpen) return
    function onMd(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [cabangOpen])

  const loadApps = useCallback(async (p: number, d: string, cab: string) => {
    if (!row) return
    setAppLoading(true)
    try {
      const res = await apiFetch<AppResponse>(API.getAppointmentByResource, {
        method: 'POST',
        body: toFormBody({
          user_id: row.user_id,
          tgl: d,
          app_cabang: cab,
          start: String((p - 1) * APP_PAGE_LIMIT),
          limit: String(APP_PAGE_LIMIT),
        }),
      })
      setAppRows(res.results ?? [])
      setAppTotal(Number(res.total) || 0)
    } catch {
      toast.error('Gagal memuat appointment list')
      setAppRows([])
      setAppTotal(0)
    } finally {
      setAppLoading(false)
    }
  }, [row])

  useEffect(() => {
    if (open && row) { setAppPage(1); loadApps(1, filterDate, filterCabang) }
  }, [open, row])

  useEffect(() => {
    if (open && row) loadApps(appPage, filterDate, filterCabang)
  }, [appPage])

  function handleReload() { setAppPage(1); loadApps(1, filterDate, filterCabang) }

  const selectedCabangNama = cabangList.find((c) => c.cabang_kode === filterCabang)?.cabang_nama ?? filterCabang

  const columns: DataTableColumn<AppRow>[] = [
    {
      key: 'app_no',
      header: 'App Number',
      sortable: true,
      cell: (r) => r.app_no ? (
        <button
          type="button"
          className="font-medium text-brand-600 hover:text-brand-800 hover:underline underline-offset-2 transition-colors"
          onClick={() => { setDetailAppNo(r.app_no); setDetailOpen(true) }}
        >
          {r.app_no}
        </button>
      ) : <span className="text-gray-400">-</span>,
    },
    {
      key: 'cust_no',
      header: 'Customer',
      sortable: true,
      cell: (r) => fmt(r.cust_no),
    },
    {
      key: 'cust_nama',
      header: 'Name',
      sortable: true,
      cell: (r) => fmt(r.cust_nama),
    },
    {
      key: 'app_date',
      header: 'Tanggal',
      sortable: true,
      cell: (r) => formatDate(r.app_date),
    },
    {
      key: 'app_status',
      header: 'Status',
      align: 'center',
      sortable: true,
      cell: (r) => {
        const s = fmt(r.app_status)
        const cls = s === 'selesai'
          ? 'bg-green-100 text-green-700'
          : s === 'batal'
          ? 'bg-red-100 text-red-600'
          : 'bg-blue-100 text-blue-700'
        return (
          <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${cls}`}>
            {s}
          </span>
        )
      },
    },
  ]

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Appointment List — ${row?.user_nama ?? ''}`}
      width={900}
      centered
      zoom={1}
      maxHeight="85vh"
      footer={
        <Button variant="outline" onClick={onClose}>Tutup</Button>
      }
    >
      <div className="px-4 py-3 flex flex-col" style={{ zoom: '90%' }}>

        {/* ── Filter bar ── */}
        <div className="flex items-center gap-2 px-3 py-2 bg-gray-50 border border-gray-300 rounded-t mb-0 flex-shrink-0">
          <label className="text-theme-sm text-gray-600 flex items-center gap-2">
            <span>Tanggal:</span>
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 outline-none focus:border-brand-400 rounded-sm"
            />
          </label>

          <div className="h-5 w-px bg-gray-300 mx-1" />

          <label className="text-theme-sm text-gray-600 flex items-center gap-2 relative">
            <span>Cabang:</span>
            <div ref={cabangRef} className="relative">
              <button
                type="button"
                onClick={() => setCabangOpen((v) => !v)}
                className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-sm w-[180px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
              >
                <span className="truncate">{selectedCabangNama}</span>
                <ChevronRight className={cn('w-3 h-3 text-gray-500 transition-transform', cabangOpen ? '-rotate-90' : 'rotate-90')} />
              </button>
              {cabangOpen && (
                <div className="absolute left-0 top-full mt-1 w-[240px] max-h-[240px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                  {cabangList.map((c) => {
                    const active = c.cabang_kode === filterCabang
                    return (
                      <button
                        key={c.cabang_id}
                        type="button"
                        onClick={() => { setFilterCabang(c.cabang_kode); setCabangOpen(false) }}
                        className={cn(
                          'w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                          active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                        )}
                      >
                        <span className="flex-1 truncate">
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
          </label>

          <ToolbarGhostButton
            onClick={handleReload}
            icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500 flex-shrink-0" />}
          >
            Reload
          </ToolbarGhostButton>
        </div>

        <DataTable<AppRow>
          columns={columns}
          data={appRows}
          rowKey={(r, i) => r.app_id ?? String(i)}
          loading={appLoading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage="Tidak ada appointment untuk resource ini"
          stickyHeader
          className="border-t-0 rounded-none"
        />
        <Pagination
          page={appPage}
          total={appTotal}
          limit={APP_PAGE_LIMIT}
          loading={appLoading}
          onPageChange={setAppPage}
          onRefresh={() => loadApps(appPage, filterDate, filterCabang)}
        />
      </div>

      <AppointmentDetailModal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        appNumber={detailAppNo}
      />
    </Modal>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function ScheduleOverviewPage() {
  const [date, setDate] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })

  const [role, setRole] = useState('Dokter')

  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [rows, setRows]   = useState<OverviewRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(20)
  const [loading, setLoading] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h, { rowHeight: ROW_HEIGHT, headerHeight: TABLE_HEADER_HEIGHT, minRows: PAGE_LIMIT_MIN })
      setLimit((prev) => { if (prev === rows) return prev; setPage(1); return rows })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Context menu
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: OverviewRow } | null>(null)

  // Appointment modal
  const [appRow, setAppRow] = useState<OverviewRow | null>(null)
  const [appOpen, setAppOpen] = useState(false)

  // Tindakan modal
  const [tindakanRow, setTindakanRow] = useState<OverviewRow | null>(null)
  const [tindakanOpen, setTindakanOpen] = useState(false)

  const fetchData = useCallback(async (p: number, d: string, r: string, cabang: string, lim: number) => {
    if (!cabang) return
    setLoading(true)
    try {
      const res = await apiFetch<ApiResponse>(API.getScheduleOverview, {
        method: 'POST',
        body: toFormBody({
          tgl: d,
          role: r,
          cabang,
          start: String((p - 1) * lim),
          limit: String(lim),
        }),
      })
      const results = (res.results ?? []).filter((r) => r.jadwal_hari_ini && r.jadwal_hari_ini !== '-')
      setRows(results)
      setTotal(Number(res.total) || 0)
    } catch {
      toast.error('Gagal memuat data schedule overview')
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selectedCabang) fetchData(page, date, role, selectedCabang, limit)
  }, [page, date, role, selectedCabang, limit, fetchData])

  const columns: DataTableColumn<OverviewRow>[] = [
    {
      key: 'user_nama',
      header: 'Nama Lengkap',
      sortable: true,
      cell: (r) => fmt(r.user_nama),
    },
    {
      key: 'user_name',
      header: 'Sales Group',
      sortable: true,
      cell: (r) => fmt(r.user_name),
    },
    {
      key: 'total_tindakan_hari_ini',
      header: 'Tindakan (Hari)',
      align: 'center',
      sortable: true,
      cell: (r) => {
        const n = Number(r.total_tindakan_hari_ini)
        if (!n) return <span className="text-gray-400 text-xs">0</span>
        return (
          <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-700">
            {n}
          </span>
        )
      },
    },
    {
      key: 'total_tindakan_bulan_ini',
      header: 'Tindakan (Bulan)',
      align: 'center',
      sortable: true,
      cell: (r) => {
        const n = Number(r.total_tindakan_bulan_ini)
        if (!n) return <span className="text-gray-400 text-xs">0</span>
        return (
          <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-semibold bg-green-100 text-green-700">
            {n}
          </span>
        )
      },
    },
  ]

  return (
    <div className="p-4 h-full flex flex-col">

      <PageHeader
        breadcrumbs={[
          { label: 'Klinik', href: '#' },
          { label: 'Resources', href: '#' },
          { label: 'Resource Overview' },
        ]}
        title="Resource Overview"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => { setSelectedCabang(kode); setPage(1) }}
          />
        }
      />

      {/* ── Toolbar ── */}
      <Toolbar className="border-gray-300">

        {/* Date */}
        <label className="text-theme-sm text-gray-600 flex items-center gap-2">
          <span>Tanggal:</span>
          <input
            type="date"
            value={date}
            onChange={(e) => { setDate(e.target.value); setPage(1) }}
            className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 outline-none focus:border-brand-400 rounded-sm"
          />
        </label>

        <ToolbarDivider />

        {/* Roles */}
        <label className="text-theme-sm text-gray-600 flex items-center gap-2">
          <span>Roles:</span>
          <Select
            className="h-7 w-[140px] rounded-sm border-gray-300 px-2"
            value={role}
            options={ROLES.map((r) => ({ value: r, label: r }))}
            onChange={(v) => { setRole(v); setPage(1) }}
          />
        </label>

        <ToolbarDivider />

        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={() => fetchData(page, date, role, selectedCabang, limit)}>Reload</ToolbarGhostButton>
      </Toolbar>

      {/* ── Table ── */}
      <div ref={tableContainerRef} className="flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<OverviewRow>
          columns={columns}
          data={rows}
          rowKey={(r, i) => r.user_id ?? String(i)}
          loading={loading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage="Tidak ada data untuk tanggal dan filter ini"
          className="border-t-0 rounded-none"
          stickyHeader
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.user_id === r.user_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : undefined}
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            setCtxMenu({ x: e.clientX, y: e.clientY, row })
          }}
        />
        <Pagination
          page={page}
          total={total}
          limit={limit}
          loading={loading}
          onPageChange={setPage}
          onRefresh={() => fetchData(page, date, role, selectedCabang, limit)}
        />
      </div>

      {/* ── Context Menu ── */}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onViewAppointment={() => {
            setAppRow(ctxMenu.row)
            setAppOpen(true)
          }}
          onViewTindakan={() => {
            setTindakanRow(ctxMenu.row)
            setTindakanOpen(true)
          }}
          onClose={() => setCtxMenu(null)}
        />
      )}

      {/* ── Appointment Modal ── */}
      <AppointmentModal
        open={appOpen}
        onClose={() => { setAppOpen(false); setAppRow(null) }}
        row={appRow}
        initDate={date}
        initCabang={selectedCabang}
        cabangList={cabangList}
      />

      {/* ── Tindakan Modal ── */}
      <TindakanModal
        open={tindakanOpen}
        onClose={() => { setTindakanOpen(false); setTindakanRow(null) }}
        row={tindakanRow}
        date={date}
        cabang={selectedCabang}
      />
    </div>
  )
}
