import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Calendar, Trash2, ClipboardList, History } from 'lucide-react'
import UserAuditTrailModal from './UserAuditTrailModal'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import Modal from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider, ToolbarMenu, ToolbarMenuItem } from '@/components/ui/page-layout'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { usePagePerm } from '@/hooks/usePagePerm'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { formatDateTime } from '@/lib/date'

interface ScheduleRow {
  resource_id: string
  nama: string
  shift_type: string
  [key: string]: string
}

interface ApiResponse {
  success: boolean
  data: ScheduleRow[]
  total: number
}

interface ShiftPattern {
  schedule_kode: string
  timefrom: string
  timeto: string
  schedule_display: string
}

interface ShiftPatternResponse {
  success: boolean
  data: ShiftPattern[]
}

interface LogRow {
  schedulingh_id: number
  schedulingh_user: string
  schedulingh_description: string
  schedulingh_datetime: string
  schedulingh_cabang: string
}

interface LogResponse {
  results: LogRow[]
  total: number
}

const MONTHS = [
  'Januari','Februari','Maret','April','Mei','Juni',
  'Juli','Agustus','September','Oktober','November','Desember',
]

const LOG_PAGE_SIZE = 8

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate()
}

function cellStyle(val: string): { className: string; label: string } {
  const v = (val ?? '').trim().toUpperCase()
  if (v === 'OFF')       return { className: 'bg-white text-red-700 font-bold', label: val }
  if (v === 'NO SHIFT' || v === 'NS') return { className: 'bg-gray-200 text-gray-500 font-semibold', label: val }
  if (!val || val === '-' || val === '') return { className: 'text-gray-300', label: '-' }
  // Color by pattern prefix: P → green, M → blue, S → red
  if (/^P\d/i.test(v)) return { className: 'bg-green-100 font-semibold text-gray-800', label: val }
  if (/^M\d/i.test(v)) return { className: 'bg-red-100 font-semibold text-gray-800', label: val }
  if (/^S\d/i.test(v)) return { className: 'bg-blue-100 font-semibold text-gray-800', label: val }
  return { className: 'font-semibold text-gray-800', label: val }
}

// ── Searchable cell editor listbox ───────────────────────────────────────────
function CellEditor({
  value, patterns, onSelect, onClose,
}: {
  value: string
  patterns: ShiftPattern[]
  onSelect: (kode: string) => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [flipLeft, setFlipLeft] = useState(false)
  const inputRef  = useRef<HTMLInputElement>(null)
  const wrapRef   = useRef<HTMLDivElement>(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  useEffect(() => {
    if (!wrapRef.current) return
    const rect = wrapRef.current.getBoundingClientRect()
    if (rect.right > window.innerWidth - 8) setFlipLeft(true)
  }, [])

  const sorted   = [...patterns].sort((a, b) => a.schedule_kode.localeCompare(b.schedule_kode))
  const filtered = q.trim()
    ? sorted.filter((p) =>
        p.schedule_kode.toLowerCase().includes(q.toLowerCase()) ||
        p.schedule_display.toLowerCase().includes(q.toLowerCase()))
    : sorted

  function handleWrapBlur(e: React.FocusEvent<HTMLDivElement>) {
    if (!wrapRef.current?.contains(e.relatedTarget as Node)) onClose()
  }

  return (
    <div
      ref={wrapRef}
      onBlur={handleWrapBlur}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'absolute z-50 top-full mt-0.5 min-w-[240px] bg-white border border-brand-400 rounded-lg shadow-xl outline-none overflow-hidden',
        flipLeft ? 'right-0' : 'left-0'
      )}
      style={{ zoom: '90%' }}
    >
      <div className="px-2 py-1.5 border-b border-gray-100">
        <input
          ref={inputRef}
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari shift..."
          className="w-full h-7 px-2 text-[13px] bg-gray-50 border border-gray-200 rounded outline-none focus:border-brand-400"
        />
      </div>
      <ul className="max-h-[240px] overflow-y-auto py-1 scrollbar-thin">
        {filtered.length === 0 ? (
          <li className="px-3 py-2 text-[13px] text-gray-400 text-center">Tidak ditemukan</li>
        ) : filtered.map((p) => {
          const isActive = p.schedule_kode === value
          return (
            <li
              key={p.schedule_kode}
              tabIndex={-1}
              onMouseDown={(e) => { e.preventDefault(); onSelect(p.schedule_kode) }}
              className={cn(
                'flex items-center gap-2 px-3 py-2 text-[14px] cursor-pointer transition-colors select-none',
                isActive ? 'bg-brand-600 text-white font-semibold' : 'text-gray-800 hover:bg-brand-50 hover:text-brand-700'
              )}
            >
              <span className="font-bold w-8 flex-shrink-0">{p.schedule_kode}</span>
              {p.timefrom !== '00:00' && (
                <span className={cn('text-[12px]', isActive ? 'text-brand-100' : 'text-gray-400')}>
                  {p.timefrom}–{p.timeto}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// ── Schedule Log Modal ────────────────────────────────────────────────────────
function ScheduleLogModal({
  open, onClose, cabang,
}: {
  open: boolean
  onClose: () => void
  cabang: string
}) {
  const [logs, setLogs]       = useState<LogRow[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setPage(1)
  }, [open, cabang])

  useEffect(() => {
    if (!open || !cabang) return
    setLoading(true)
    apiFetch<LogResponse>(API.getScheduleLog, {
      method: 'POST',
      body: toFormBody({
        cabang,
        start: String((page - 1) * LOG_PAGE_SIZE),
        limit: String(LOG_PAGE_SIZE),
      }),
    })
      .then((r) => { setLogs(r.results ?? []); setTotal(Number(r.total) || 0) })
      .catch(() => toast.error('Gagal memuat log'))
      .finally(() => setLoading(false))
  }, [open, cabang, page])

  const columns: DataTableColumn<LogRow>[] = [
    { key: 'schedulingh_id',          header: 'ID',          cell: (r) => r.schedulingh_id },
    { key: 'schedulingh_user',        header: 'User',        cell: (r) => r.schedulingh_user },
    { key: 'schedulingh_description', header: 'Description', nowrap: false, cell: (r) => r.schedulingh_description },
    { key: 'schedulingh_datetime',    header: 'Datetime',    cell: (r) => formatDateTime(r.schedulingh_datetime) },
    { key: 'schedulingh_cabang',      header: 'Cabang',      align: 'center', cell: (r) => r.schedulingh_cabang },
  ]

  return (
    <Modal open={open} onClose={onClose} title="Schedule Log" width={800} centered zoom={1} maxHeight="85vh">
      <div className="flex flex-col px-4 py-3" style={{ minHeight: 0, zoom: '90%' }}>
        <DataTable<LogRow>
          columns={columns}
          data={logs}
          rowKey={(r) => r.schedulingh_id}
          loading={loading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage="Tidak ada log."
          stickyHeader
        />
        <Pagination
          page={page}
          total={total}
          limit={LOG_PAGE_SIZE}
          loading={loading}
          onPageChange={setPage}
        />
      </div>
    </Modal>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function ResourceSchedulingPage() {
  // Mengubah jadwal = UPDATE → sel tidak bisa diklik tanpa hak U.
  // Generate / Clear / Upload MEMBUAT sekaligus MENIMPA banyak baris sekaligus,
  // jadi butuh hak C DAN U (bukan salah satu).
  const { canCreate, canUpdate } = usePagePerm()
  const canBulkEdit = canCreate && canUpdate
  const now = new Date()

  const [tahun, setTahun] = useState(now.getFullYear())
  const [bulan, setBulan] = useState(now.getMonth() + 1)

  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [rows, setRows]       = useState<ScheduleRow[]>([])
  const [loading, setLoading] = useState(false)

  const [patterns, setPatterns]       = useState<ShiftPattern[]>([])
  const [editingCell, setEditingCell] = useState<{ rowIdx: number; day: number } | null>(null)
  const [saving, setSaving]           = useState(false)
  const tableScrollRef   = useRef<HTMLDivElement>(null)
  const tableWrapperRef  = useRef<HTMLDivElement>(null)
  const [tableHeight, setTableHeight] = useState<number | undefined>(undefined)

  useEffect(() => {
    const el = tableWrapperRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      setTableHeight(entries[0]?.contentRect.height ?? el.clientHeight)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Confirm dialogs
  const [confirmGenerate, setConfirmGenerate] = useState(false)
  const [confirmClear, setConfirmClear]       = useState(false)
  const [actionLoading, setActionLoading]     = useState(false)

  // Log modal
  const [logOpen, setLogOpen] = useState(false)

  // Upload modal
  const [uploadOpen, setUploadOpen]     = useState(false)
  const [uploadFile, setUploadFile]     = useState<File | null>(null)
  const [uploading, setUploading]       = useState(false)

  // Audit Trail modal
  const [auditOpen, setAuditOpen] = useState(false)

  // Init — load shift patterns (GET)
  useEffect(() => {
    apiFetch<ShiftPatternResponse>(API.getShiftPattern, { method: 'GET' })
      .then((r) => { if (r.success) setPatterns(r.data) })
      .catch(() => {})
  }, [])

  // Escape closes cell editor
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setEditingCell(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const loadData = useCallback(async () => {
    if (!selectedCabang) return
    const savedScroll = tableScrollRef.current?.scrollLeft ?? 0
    setLoading(true)
    try {
      const res = await apiFetch<ApiResponse>(API.getResourceScheduling, {
        method: 'POST',
        body: toFormBody({ tahun: String(tahun), bulan: String(bulan), bu: selectedCabang }),
      })
      if (!res.success) throw new Error('Gagal memuat data')
      setRows(res.data ?? [])
      requestAnimationFrame(() => {
        if (tableScrollRef.current) tableScrollRef.current.scrollLeft = savedScroll
      })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [tahun, bulan, selectedCabang])

  useEffect(() => { loadData() }, [loadData])

  async function handleCellSelect(row: ScheduleRow, day: number, kode: string) {
    setEditingCell(null)
    setSaving(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.updateScheduleCell, {
        method: 'POST',
        body: toFormBody({
          schedule_year: String(tahun), schedule_month: String(bulan),
          bu: selectedCabang, resource_id: row.resource_id,
          field: `day_${day}`, value: kode,
        }),
      })
      if (!res.success) throw new Error(res.msg ?? 'Gagal update')
      toast.success('Jadwal diperbarui')
      setRows((prev) =>
        prev.map((r) =>
          r.resource_id === row.resource_id ? { ...r, [`day_${day}`]: kode } : r
        )
      )
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setSaving(false)
    }
  }

  async function handleGenerate() {
    setConfirmGenerate(false)
    setActionLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.generateSchedule, {
        method: 'POST',
        body: toFormBody({ tahun: String(tahun), bulan: String(bulan), bu: selectedCabang }),
      })
      if (!res.success) throw new Error(res.msg ?? 'Gagal generate')
      toast.success(res.msg ?? 'Generate selesai')
      loadData()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setActionLoading(false)
    }
  }

  async function handleClear() {
    setConfirmClear(false)
    setActionLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.clearSchedule, {
        method: 'POST',
        body: toFormBody({ tahun: String(tahun), bulan: String(bulan), bu: selectedCabang }),
      })
      if (!res.success) throw new Error(res.msg ?? 'Gagal hapus')
      toast.success(res.msg ?? 'Schedule berhasil dihapus')
      loadData()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setActionLoading(false)
    }
  }

  // Fetch-blob download — handles session cookies correctly for CI4
  async function submitDownload(url: string, filename: string) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: toFormBody({ tahun: String(tahun), bulan: String(bulan), bu: selectedCabang }),
      })
      if (!res.ok) { toast.error('Gagal download file'); return }
      const blob = await res.blob()
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href; a.download = filename
      document.body.appendChild(a); a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(href)
    } catch { toast.error('Tidak dapat terhubung ke server') }
  }

  async function handleDownloadWithData() {
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.validateDownloadWithData, {
        method: 'POST',
        body: toFormBody({ tahun: String(tahun), bulan: String(bulan), bu: selectedCabang }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Data schedule belum tersedia.'); return }
      submitDownload(API.downloadWithData, `jadwal_with_data_${tahun}_${bulan}.xlsx`)
    } catch {
      toast.error('Gagal memeriksa data schedule.')
    }
  }

  async function handleUpload() {
    if (!uploadFile) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file_excel', uploadFile)
      const res = await fetch(API.importJadwal, { method: 'POST', credentials: 'include', body: fd })
      const json: { success: boolean; msg?: string } = await res.json()
      if (!json.success) throw new Error(json.msg ?? 'Gagal import')
      toast.success(json.msg ?? 'Import berhasil')
      setUploadOpen(false)
      setUploadFile(null)
      loadData()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setUploading(false)
    }
  }

  const numDays     = daysInMonth(tahun, bulan)
  const days        = Array.from({ length: numDays }, (_, i) => i + 1)
  const yearOptions = Array.from({ length: 5 }, (_, i) => now.getFullYear() - 2 + i)
  const yearOpts  = yearOptions.map((y) => ({ value: String(y), label: String(y) }))
  const monthOpts = MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))

  const isCurrentMonth = tahun === now.getFullYear() && bulan === (now.getMonth() + 1)
  const todayDay = isCurrentMonth ? now.getDate() : null

  return (
    <div className="p-4 h-full flex flex-col" style={{ zoom: '110%' }}>

      {/* ── Page header ── */}
      <PageHeader
        breadcrumbs={[
          { label: 'Klinik', href: '#' },
          { label: 'Resources', href: '#' },
          { label: 'Resource Scheduling' },
        ]}
        title="Resource Scheduling"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => setSelectedCabang(kode)}
          />
        }
      />

      {/* ── Toolbar ── */}
      <Toolbar className="border-gray-300" style={{ zoom: '90%' }}>

        {/* Tahun */}
        <div className="flex items-center gap-2 text-sm text-gray-600">
          <span className="font-medium">Tahun:</span>
          <Select
            className="h-7 w-[90px] rounded border-gray-300 px-2"
            value={String(tahun)}
            options={yearOpts}
            onChange={(v) => setTahun(Number(v))}
            panelMinWidth={110}
          />
        </div>

        {/* Bulan */}
        <div className="flex items-center gap-2 text-sm text-gray-600">
          <span className="font-medium">Bulan:</span>
          <Select
            className="h-7 w-[130px] rounded border-gray-300 px-2"
            value={String(bulan)}
            options={monthOpts}
            onChange={(v) => setBulan(Number(v))}
          />
        </div>


        <ToolbarDivider />

        {/* Reload */}
        <ToolbarGhostButton icon={<RefreshCw className={cn('w-3.5 h-3.5 text-blue-500 flex-shrink-0', loading && 'animate-spin')} />} disabled={loading || saving || actionLoading} onClick={loadData}>Reload</ToolbarGhostButton>

        {/* Schedule dropdown */}
        <ToolbarMenu
          label="Schedule"
          icon={<Calendar className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
          disabled={actionLoading}
          width={220}
        >
          {(close) => (
            <>
              {/* Generate & Clear membuat + menimpa massal → butuh C dan U. */}
              {canBulkEdit && (
                <>
                  <ToolbarMenuItem
                    tone="blue"
                    onClick={() => { close(); setConfirmGenerate(true) }}
                    icon={<span className="w-5 h-5 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0"><span className="text-green-600 font-bold text-[11px]">+</span></span>}
                  >
                    Generate Random Schedule
                  </ToolbarMenuItem>
                  <ToolbarMenuItem
                    tone="red"
                    onClick={() => { close(); setConfirmClear(true) }}
                    icon={<span className="w-5 h-5 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0"><Trash2 className="w-3 h-3 text-red-500" /></span>}
                  >
                    Clear Schedule
                  </ToolbarMenuItem>
                  <div className="h-px bg-gray-100 mx-2 my-0.5" />
                </>
              )}
              <ToolbarMenuItem
                onClick={() => { close(); setLogOpen(true) }}
                icon={<span className="w-5 h-5 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0"><ClipboardList className="w-3 h-3 text-gray-500" /></span>}
              >
                Schedule Log
              </ToolbarMenuItem>
            </>
          )}
        </ToolbarMenu>

        {/* Export / Import dropdown */}
        <ToolbarMenu
          label="Export / Import"
          icon={
            <svg viewBox="0 0 20 20" fill="none" className="w-3.5 h-3.5 text-green-600 flex-shrink-0">
              <rect x="3" y="2" width="14" height="16" rx="1.5" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M7 7h6M7 10h6M7 13h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          }
          width={210}
        >
          {(close) => (
            <>
              {/* Upload membuat + menimpa massal → butuh C dan U.
                  Download hanya membaca, jadi tetap tersedia. */}
              {canBulkEdit && (
                <ToolbarMenuItem
                  tone="blue"
                  onClick={() => { close(); setUploadFile(null); setUploadOpen(true) }}
                  icon={<span className="w-5 h-5 rounded flex items-center justify-center flex-shrink-0 bg-blue-100"><svg viewBox="0 0 16 16" fill="none" className="w-3 h-3 text-blue-600"><path d="M8 2v8M5 5l3-3 3 3M3 12h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg></span>}
                >
                  Upload Jadwal
                </ToolbarMenuItem>
              )}
              <ToolbarMenuItem
                tone="green"
                onClick={() => { close(); submitDownload(API.downloadSample, `jadwal_sample_${tahun}_${bulan}.xlsx`) }}
                icon={<span className="w-5 h-5 rounded flex items-center justify-center flex-shrink-0 bg-green-100"><svg viewBox="0 0 16 16" fill="none" className="w-3 h-3 text-green-600"><path d="M8 2v8M5 9l3 3 3-3M3 13h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg></span>}
              >
                Download Sample
              </ToolbarMenuItem>
              <ToolbarMenuItem
                tone="green"
                onClick={() => { close(); handleDownloadWithData() }}
                icon={<span className="w-5 h-5 rounded flex items-center justify-center flex-shrink-0 bg-green-100"><svg viewBox="0 0 16 16" fill="none" className="w-3 h-3 text-green-600"><path d="M8 2v8M5 9l3 3 3-3M3 13h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg></span>}
              >
                Download With Data
              </ToolbarMenuItem>
            </>
          )}
        </ToolbarMenu>

        <ToolbarDivider />
        <ToolbarGhostButton
          icon={<History className="w-3.5 h-3.5 text-purple-500" />}
          onClick={() => setAuditOpen(true)}
        >
          Audit Trail
        </ToolbarGhostButton>

        {(saving || actionLoading) && (
          <span className="text-xs text-brand-600 flex items-center gap-1.5">
            <span className="w-3 h-3 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
            Menyimpan...
          </span>
        )}
      </Toolbar>

      {/* ── Table ── */}
      <div ref={tableWrapperRef} className="flex-1 min-h-0 border border-t-0 border-gray-200 rounded-b-lg bg-white overflow-hidden">
        <div ref={tableScrollRef} className="overflow-auto scrollbar-thin" style={{ height: tableHeight ?? '100%' }}>
          <table className="border-collapse text-[12px]" style={{ minWidth: 'max-content' }}>
            <thead>
              <tr className="bg-[#2e3a4e] text-white">
                {/* Top-left corner cells: frozen on BOTH axes → highest z-index */}
                <th className="sticky top-0 left-0 z-40 bg-[#2e3a4e] px-3 py-2 text-left font-semibold whitespace-nowrap border-r border-[#3d4f66] w-[160px] min-w-[160px]">Nama</th>
                <th className="sticky top-0 left-[160px] z-40 bg-[#2e3a4e] px-3 py-2 text-left font-semibold whitespace-nowrap border-r border-[#3d4f66] w-[80px] min-w-[80px]">Type</th>
                {/* Day headers: frozen on top axis only */}
                {days.map((d) => (
                  <th
                    key={d}
                    className={cn(
                      'sticky top-0 z-30 px-2 py-2 text-center font-semibold min-w-[40px]',
                      d === todayDay ? 'bg-amber-400 text-white' : 'bg-[#2e3a4e] border-r border-[#3d4f66]'
                    )}
                    style={d === todayDay ? { borderLeft: '2px solid #f59e0b', borderRight: '2px solid #f59e0b', borderTop: '2px solid #f59e0b' } : undefined}
                  >{d}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={2 + days.length} className="py-16 text-center text-gray-400">
                  <div className="flex items-center justify-center gap-2">
                    <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
                    Memuat data...
                  </div>
                </td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={2 + days.length} className="py-16 text-center text-gray-400">Tidak ada data untuk periode ini.</td></tr>
              ) : rows.map((row, ri) => (
                <tr key={row.resource_id ?? ri} className={cn('border-b border-gray-100', ri % 2 === 0 ? 'bg-white' : 'bg-gray-50')}>
                  <td className={cn('sticky left-0 z-10 w-[160px] min-w-[160px] px-3 py-1.5 font-medium text-gray-800 whitespace-nowrap border-r border-gray-200', ri % 2 === 0 ? 'bg-white' : 'bg-gray-50')}>
                    {row.nama}
                  </td>
                  <td className={cn('sticky left-[160px] z-10 w-[80px] min-w-[80px] px-3 py-1.5 text-gray-500 whitespace-nowrap border-r border-gray-200', ri % 2 === 0 ? 'bg-white' : 'bg-gray-50')}>{row.shift_type}</td>
                  {days.map((d) => {
                    const val = row[`day_${d}`] ?? '-'
                    const { className, label } = cellStyle(val)
                    const isEditing = editingCell?.rowIdx === ri && editingCell?.day === d
                    const isToday = d === todayDay
                    return (
                      <td
                        key={d}
                        className={cn(
                          'relative px-1 py-1 text-center whitespace-nowrap transition-colors',
                          // Tanpa hak U: kursor normal & tanpa efek hover, supaya
                          // jelas selnya tidak bisa diubah.
                          canUpdate ? 'cursor-pointer' : 'cursor-default',
                          isToday
                            ? (canUpdate ? 'bg-amber-50 hover:bg-amber-100' : 'bg-amber-50')
                            : cn('border-r border-gray-100', canUpdate && 'hover:bg-brand-50'),
                          className,
                        )}
                        style={isToday ? {
                          borderLeft: '2px solid #f59e0b',
                          borderRight: '2px solid #f59e0b',
                          ...(ri === rows.length - 1 ? { borderBottom: '2px solid #f59e0b' } : {}),
                        } : undefined}
                        onClick={canUpdate ? () => setEditingCell({ rowIdx: ri, day: d }) : undefined}
                        title={canUpdate ? undefined : 'Butuh hak akses Update (U) untuk mengubah jadwal.'}
                      >
                        {label}
                        {isEditing && patterns.length > 0 && (
                          <CellEditor
                            value={val}
                            patterns={patterns}
                            onSelect={(kode) => handleCellSelect(row, d, kode)}
                            onClose={() => setEditingCell(null)}
                          />
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Confirm: Generate ── */}
      <ConfirmDialog
        open={confirmGenerate}
        onClose={() => setConfirmGenerate(false)}
        onConfirm={handleGenerate}
        title="Generate Random Schedule?"
        message={<>Generate jadwal acak untuk <span className="font-semibold">{MONTHS[bulan-1]} {tahun}</span> cabang <span className="font-semibold">{selectedCabangNama}</span>? Resource yang sudah ada jadwalnya akan dilewati.</>}
        confirmText="Ya, Generate"
        cancelText="Batal"
        variant="primary"
        loading={actionLoading}
      />

      {/* ── Confirm: Clear ── */}
      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={handleClear}
        title="Hapus Semua Jadwal?"
        message={<>Semua jadwal <span className="font-semibold">{MONTHS[bulan-1]} {tahun}</span> cabang <span className="font-semibold">{selectedCabangNama}</span> akan dihapus permanen.<br /><span className="text-xs text-gray-500">Tindakan ini tidak dapat dibatalkan.</span></>}
        confirmText="Ya, Hapus"
        cancelText="Batal"
        variant="danger"
        loading={actionLoading}
      />

      {/* ── Schedule Log Modal ── */}
      <ScheduleLogModal open={logOpen} onClose={() => setLogOpen(false)} cabang={selectedCabang} />

      {/* ── Upload Jadwal Modal ── */}
      <Modal
        open={uploadOpen}
        onClose={uploading ? () => {} : () => setUploadOpen(false)}
        title="Upload Jadwal"
        width={420}
        centered
        zoom={1}
        maxHeight="90vh"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" disabled={uploading} onClick={() => setUploadOpen(false)}>Batal</Button>
            <Button variant="primary" disabled={!uploadFile || uploading} loading={uploading} onClick={handleUpload}>Upload</Button>
          </div>
        }
      >
        <div className="px-6 py-5 flex flex-col gap-4">
          <p className="text-[13px] text-gray-500">
            Pilih file <span className="font-semibold text-gray-700">.xlsx</span> atau <span className="font-semibold text-gray-700">.csv</span> yang sudah sesuai format template untuk diimport ke jadwal.
          </p>
          <label className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-gray-700">File XLSX / CSV</span>
            <input
              type="file"
              accept=".xlsx,.csv"
              disabled={uploading}
              onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              className="block w-full text-[13px] text-gray-700 file:mr-3 file:h-8 file:px-3 file:rounded file:border-0 file:text-[12px] file:font-medium file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 transition-colors cursor-pointer"
            />
          </label>
          {uploadFile && (
            <p className="text-[12px] text-green-700 bg-green-50 border border-green-200 rounded px-3 py-1.5">
              {uploadFile.name} ({(uploadFile.size / 1024).toFixed(1)} KB)
            </p>
          )}
        </div>
      </Modal>

      {/* ── Audit Trail Modal ── */}
      <UserAuditTrailModal open={auditOpen} onClose={() => setAuditOpen(false)} modul="Schedule" />

    </div>
  )
}
