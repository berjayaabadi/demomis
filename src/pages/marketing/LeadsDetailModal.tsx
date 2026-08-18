import { useState, useEffect, useCallback, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Plus, Trash2, ChevronRight, ChevronDown, Search, Upload, Download, CalendarPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDateTime } from '@/lib/date'
import ModalFull from '@/components/ui/modal-full'
import Modal from '@/components/ui/modal'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Select } from '@/components/ui/select'
import AddLeadModal from './AddLeadModal'
import AddActivityModal from './AddActivityModal'
import AddAppointmentFreeModal from '@/pages/appointment/AddAppointmentFreeModal'

const PAGE_SIZE = 50
const HIST_PAGE_SIZE = 5

const STATUS_COLOR: Record<string, string> = {
  'New':          'bg-blue-100 text-blue-700',
  'Contacted':    'bg-yellow-100 text-yellow-700',
  'Appointment':  'bg-purple-100 text-purple-700',
  'Qualified':    'bg-green-100 text-green-700',
  'Converted':    'bg-emerald-100 text-emerald-700',
  'Lost':         'bg-red-100 text-red-700',
  'App Canceled': 'bg-orange-100 text-orange-700',
}

interface LeadDetail {
  lead_id: string
  cust_no: string
  lead_status: string
  lead_source: string
  lead_channel: string
  event_name: string
  lead_nama: string
  lead_custhp: string
  lead_notes: string
  lead_instagram: string
  lead_email: string
  voucher_code: string
  update_at: string
  created_by: string
}

interface LeadHistory {
  hist_note: string
  hist_created_by: string
  hist_created_at: string
}

interface Props {
  open: boolean
  onClose: () => void
  lgroupId: string
  lgroupName: string
  cabang: string
  cabangNama?: string
}

const HIST_COLS: DataTableColumn<LeadHistory>[] = [
  { key: 'hist_note',       header: 'Note', nowrap: false, cell: (r) => r.hist_note || '-' },
  { key: 'hist_created_by', header: 'Created By', className: 'w-[140px] whitespace-nowrap', cell: (r) => r.hist_created_by || '-' },
  { key: 'hist_created_at', header: 'Created at', className: 'w-[130px] whitespace-nowrap', cell: (r) => formatDateTime(r.hist_created_at) },
]

interface Resource { user_id: string; user_name: string; user_nama: string; user_pool: string }

function HistoryPanel({ custNo, leadId, leadNama, leadStatus, cabang, cabangNama, open, onLeadUpdated }: {
  custNo: string; leadId: string; leadNama: string; leadStatus: string; cabang: string; cabangNama: string; open: boolean; onLeadUpdated: () => void
}) {
  const [rows, setRows] = useState<LeadHistory[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [everOpened, setEverOpened] = useState(false)
  const [activityOpen, setActivityOpen] = useState(false)
  const [appOpen, setAppOpen] = useState(false)
  const [resources, setResources] = useState<Resource[]>([])

  useEffect(() => { if (open && !everOpened) setEverOpened(true) }, [open, everOpened])

  const load = useCallback(async (p: number) => {
    setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; total: number; results: LeadHistory[] }>(
        API.leadsHistoryByCustNo,
        { method: 'POST', body: toFormBody({ cust_no: custNo, start: String((p - 1) * HIST_PAGE_SIZE), limit: String(HIST_PAGE_SIZE) }) }
      )
      if (res.success) { setRows(res.results ?? []); setTotal(res.total ?? 0) }
    } catch {
      toast.error('Gagal memuat history')
    } finally {
      setLoading(false)
    }
  }, [custNo])

  useEffect(() => { if (everOpened) load(1) }, [everOpened, load])
  useEffect(() => { if (everOpened) load(page) }, [page, load, everOpened])

  const isAppointmentLocked = leadStatus === 'Appointment'

  async function handleOpenAppointment() {
    if (isAppointmentLocked) {
      toast.warning('Lead sedang berstatus Appointment. Cancel appointment aktif terlebih dahulu.')
      return
    }
    try {
      const today = new Date()
      const dd = String(today.getDate()).padStart(2, '0')
      const mm = String(today.getMonth() + 1).padStart(2, '0')
      const yyyy = today.getFullYear()
      const res = await fetch(`${API.getResourcesAndAppointments}?tanggal=${dd}-${mm}-${yyyy}&cabang=${cabang}`, { credentials: 'include' })
      const json: { resources?: Resource[] } = await res.json()
      setResources(json.resources ?? [])
    } catch {
      setResources([])
    }
    setAppOpen(true)
  }

  return (
    <>
      <AddActivityModal
        open={activityOpen}
        onClose={() => setActivityOpen(false)}
        onSaved={() => { setPage(1); load(1); onLeadUpdated() }}
        leadId={leadId}
        cabang={cabang}
        leadNama={leadNama}
      />
      <AddAppointmentFreeModal
        open={appOpen}
        onClose={() => setAppOpen(false)}
        onSaved={() => { setAppOpen(false); setPage(1); load(1); onLeadUpdated() }}
        cabangkode={cabang}
        cabangNama={cabangNama}
        resources={resources}
        defaultPatient={{ cust_no: custNo, cust_nama: leadNama }}
      />
      <div className="bg-gray-50 border-t border-gray-100 px-8 py-3">
        <div className="flex items-center gap-2 mb-2">
          <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Lead History</p>
          <Button variant="outline" size="sm" icon={<Plus className="w-3 h-3" strokeWidth={2.5} />} onClick={() => setActivityOpen(true)}>
            Add Activity
          </Button>
          <div className="relative group inline-flex">
            <Button
              variant="outline"
              size="sm"
              icon={<CalendarPlus className="w-3 h-3" strokeWidth={2.5} />}
              onClick={handleOpenAppointment}
              disabled={isAppointmentLocked}
            >
              Add Appointment
            </Button>
            {isAppointmentLocked && (
              <div className="absolute bottom-full left-0 mb-1 hidden group-hover:block z-50 whitespace-nowrap bg-gray-800 text-white text-[11px] rounded px-2 py-1 shadow-lg pointer-events-none">
                Cancel appointment aktif terlebih dahulu
              </div>
            )}
          </div>
        </div>
        <DataTable
          columns={HIST_COLS}
          data={rows}
          rowKey={(r) => r.hist_created_at + r.hist_note}
          fontSize={TABLE_FONT_SIZE}
          rowHeight={TABLE_ROW_HEIGHT}
          loading={loading}
          emptyMessage="Belum ada history"
          stickyHeader={false}
          className="!flex-none"
        />
        <Pagination
          page={page}
          total={total}
          limit={HIST_PAGE_SIZE}
          loading={loading}
          onPageChange={setPage}
          onRefresh={() => load(page)}
        />
      </div>
    </>
  )
}

export default function LeadsDetailModal({ open, onClose, lgroupId, lgroupName, cabang, cabangNama }: Props) {
  const [rows, setRows] = useState<LeadDetail[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [showLost, setShowLost] = useState(true)
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [addLeadOpen, setAddLeadOpen] = useState(false)

  // Context menu + Edit Catatan state
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: LeadDetail } | null>(null)
  const [editCatatanOpen, setEditCatatanOpen]   = useState(false)
  const [editCatatanRow,  setEditCatatanRow]    = useState<LeadDetail | null>(null)
  const [editCatatanVal,  setEditCatatanVal]    = useState('')
  const [savingCatatan,   setSavingCatatan]     = useState(false)

  // Set to Lost state
  const [lostOpen,    setLostOpen]    = useState(false)
  const [lostRow,     setLostRow]     = useState<LeadDetail | null>(null)
  const [lostReason,  setLostReason]  = useState('')
  const [lostConfirm, setLostConfirm] = useState(false)
  const [savingLost,  setSavingLost]  = useState(false)

  // Upload Leads state
  const [uploadOpen, setUploadOpen]         = useState(false)
  const [uploadFile, setUploadFile]         = useState<File | null>(null)
  const [uploadCampaign, setUploadCampaign] = useState('0')
  const [uploadCatatan, setUploadCatatan]   = useState('')
  const [uploading, setUploading]           = useState(false)
  const [campaignOpts, setCampaignOpts]     = useState<{ value: string; label: string }[]>([{ value: '0', label: 'Regular' }])

  useEffect(() => {
    if (!open || !lgroupId) { setRows([]); setTotal(0); setSelected(new Set()); setExpanded(null); return }
    setPage(1)
    load(1, showLost)
  }, [open, lgroupId])

  useEffect(() => {
    if (!open || !lgroupId) return
    load(page, showLost)
  }, [page])

  useEffect(() => {
    if (!open || !lgroupId) return
    setPage(1)
    load(1, showLost)
  }, [showLost])

  async function load(p: number, inclLost: boolean) {
    setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; total: number; results: LeadDetail[] }>(API.leadsByGroup, {
        method: 'POST',
        body: toFormBody({
          lgroup_id: lgroupId,
          start: String((p - 1) * PAGE_SIZE),
          limit: String(PAGE_SIZE),
          show_lost: inclLost ? '1' : '0',
        }),
      })
      if (res.success) {
        setRows(res.results ?? [])
        setTotal(res.total ?? 0)
      }
    } catch {
      toast.error('Gagal memuat data leads')
    } finally {
      setLoading(false)
    }
  }

  async function handleDelete() {
    if (selected.size === 0) return

    // Cek apakah ada lead yang sedang berstatus Appointment
    const appointmentLeads = rows.filter(
      (r) => selected.has(r.cust_no) && r.lead_status === 'Appointment'
    )
    if (appointmentLeads.length > 0) {
      const names = appointmentLeads.map((r) => r.lead_nama || r.cust_no).join(', ')
      toast.error(`Tidak dapat menghapus lead yang sedang berstatus Appointment: ${names}`)
      setDeleteConfirm(false)
      return
    }

    setDeleting(true)
    try {
      toast.info('Fitur delete belum tersedia')
    } finally {
      setDeleting(false)
      setDeleteConfirm(false)
    }
  }

  // Load dropdowns when upload modal opens
  useEffect(() => {
    if (!uploadOpen) return
    setUploadFile(null); setUploadCampaign('0'); setUploadCatatan('')
    apiFetch<{ success: boolean; results: { event_name: string; event_id: string }[] }>(API.eventListActive)
      .then((r) => setCampaignOpts([
        { value: '0', label: 'Regular' },
        ...(r.results?.map((x) => ({ value: x.event_id, label: x.event_name })) ?? []),
      ]))
      .catch(() => {})
  }, [uploadOpen])

  function handleDownloadSample() {
    const form = document.createElement('form')
    form.method = 'POST'
    form.action = API.leadsDownloadSample
    form.target = '_blank'
    form.style.display = 'none'
    const addField = (name: string, value: string) => {
      const input = document.createElement('input')
      input.type = 'hidden'
      input.name = name
      input.value = value
      form.appendChild(input)
    }
    addField('lgroup_id', lgroupId)
    addField('lgroup_name', lgroupName)
    document.body.appendChild(form)
    form.submit()
    document.body.removeChild(form)
  }

  async function handleUpload() {
    if (!uploadFile) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('importlead_file', uploadFile)
      fd.append('cabang', cabang)
      fd.append('importlead_source', 'Billboard')
      fd.append('importlead_event_id', uploadCampaign)
      fd.append('importlead_catatan', uploadCatatan)
      fd.append('lgroup_id', lgroupId)
      const res = await fetch(API.leadsImport, { method: 'POST', credentials: 'include', body: fd })
      const json: { success: boolean; msg?: string } = await res.json()
      if (!json.success) throw new Error(json.msg ?? 'Gagal import')
      toast.success(json.msg ?? 'Import berhasil')
      setUploadOpen(false)
      setPage(1)
      load(1, showLost)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setUploading(false)
    }
  }

  const statusCounts = rows.reduce<Record<string, number>>((acc, r) => {
    if (r.lead_status) acc[r.lead_status] = (acc[r.lead_status] ?? 0) + 1
    return acc
  }, {})

  const STATUS_SUMMARY = [
    { key: 'New',          cls: 'bg-blue-100 text-blue-700' },
    { key: 'Contacted',    cls: 'bg-yellow-100 text-yellow-700' },
    { key: 'Appointment',  cls: 'bg-purple-100 text-purple-700' },
    { key: 'Qualified',    cls: 'bg-green-100 text-green-700' },
    { key: 'Converted',    cls: 'bg-emerald-100 text-emerald-700' },
    { key: 'App Canceled', cls: 'bg-orange-100 text-orange-700' },
    { key: 'Lost',         cls: 'bg-red-100 text-red-700' },
  ]

  const displayRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (filterStatus && r.lead_status !== filterStatus) return false
      if (!q) return true
      return (
        r.cust_no?.toLowerCase().includes(q) ||
        r.lead_nama?.toLowerCase().includes(q) ||
        r.lead_custhp?.toLowerCase().includes(q) ||
        r.lead_email?.toLowerCase().includes(q) ||
        r.lead_instagram?.toLowerCase().includes(q) ||
        r.lead_notes?.toLowerCase().includes(q)
      )
    })
  }, [rows, search, filterStatus])

  const allChecked = displayRows.length > 0 && displayRows.every((r) => selected.has(r.cust_no))
  const someChecked = displayRows.some((r) => selected.has(r.cust_no))

  function toggleAll() {
    if (allChecked) setSelected(new Set())
    else setSelected(new Set(displayRows.map((r) => r.cust_no)))
  }

  function toggleOne(key: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })
  }

  function toggleExpand(custNo: string) {
    setExpanded((prev) => (prev === custNo ? null : custNo))
  }

  function handleRowContextMenu(e: React.MouseEvent, row: LeadDetail) {
    e.preventDefault()
    e.stopPropagation()
    setCtxMenu({ x: e.clientX, y: e.clientY, row })
  }

  function openEditCatatan(row: LeadDetail) {
    setCtxMenu(null)
    setEditCatatanRow(row)
    setEditCatatanVal(row.lead_notes || '')
    setEditCatatanOpen(true)
  }

  async function handleSaveCatatan() {
    if (!editCatatanRow) return
    setSavingCatatan(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.leadsUpdateNotes, {
        method: 'POST',
        body: toFormBody({ lead_id: editCatatanRow.lead_id, lead_notes: editCatatanVal }),
      })
      if (!res.success) throw new Error(res.msg ?? 'Gagal menyimpan catatan')
      // insert ke leads_history via leadsActivityCreate dengan note catatan
      await apiFetch(API.leadsActivityCreate, {
        method: 'POST',
        body: toFormBody({
          lead_id:             editCatatanRow.lead_id,
          cabang,
          activitylead_status: 'Contacted',
          activity_pertanyaan: '',
          activity_note:       `Status : Contacted | Note : Edit Catatan — ${editCatatanVal.trim()}`,
        }),
      }).catch(() => {})
      toast.success('Catatan berhasil disimpan')
      setEditCatatanOpen(false)
      load(page, showLost)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setSavingCatatan(false)
    }
  }

  function openSetLost(row: LeadDetail) {
    setCtxMenu(null)
    setLostRow(row)
    setLostReason('')
    setLostConfirm(false)
    setLostOpen(true)
  }

  async function handleSaveLost() {
    if (!lostRow) return
    setSavingLost(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.leadsActivityCreate, {
        method: 'POST',
        body: toFormBody({
          lead_id:             lostRow.lead_id,
          cabang,
          activitylead_status: 'Not Interested',
          activity_pertanyaan: '',
          activity_note:       `Status : Lost | Note : ${lostReason.trim()}`,
        }),
      })
      if (!res.success) throw new Error(res.msg ?? 'Gagal menyimpan')
      toast.success('Lead berhasil di-set menjadi Lost')
      setLostConfirm(false)
      setLostOpen(false)
      load(page, showLost)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setSavingLost(false)
    }
  }

  const columns: DataTableColumn<LeadDetail>[] = [
    {
      key: '_chk',
      header: (
        <input
          type="checkbox"
          checked={allChecked}
          ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked }}
          onChange={toggleAll}
          className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600"
        />
      ),
      align: 'center',
      className: 'w-8',
      cell: (row) => (
        <input
          type="checkbox"
          checked={selected.has(row.cust_no)}
          onChange={() => toggleOne(row.cust_no)}
          className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600"
        />
      ),
    },
    {
      key: 'cust_no',
      header: 'Lead Number',
      sortable: true,
      cell: (row) => (
        <button
          onClick={() => toggleExpand(row.cust_no)}
          className="flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium text-left"
        >
          {expanded === row.cust_no
            ? <ChevronDown className="w-3.5 h-3.5 flex-shrink-0" />
            : <ChevronRight className="w-3.5 h-3.5 flex-shrink-0" />
          }
          {row.cust_no || '-'}
        </button>
      ),
    },
    {
      key: 'lead_status',
      header: 'Status',
      sortable: true,
      cell: (row) => row.lead_status
        ? <span className={`inline-flex px-1.5 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${STATUS_COLOR[row.lead_status] ?? 'bg-gray-100 text-gray-600'}`}>{row.lead_status}</span>
        : '-',
    },
    { key: 'lead_source',    header: 'Source',     sortable: true, cell: (row) => row.lead_source    || '-' },
    { key: 'lead_channel',   header: 'Channel',    sortable: true, cell: (row) => row.lead_channel   || '-' },
    {
      key: 'event_name',
      header: 'Campaign',
      sortable: true,
      cell: (row) => row.event_name || <span className="text-gray-400 italic">Reguler</span>,
    },
    { key: 'lead_nama',      header: 'Nama',       sortable: true, cell: (row) => row.lead_nama      || '-' },
    { key: 'lead_custhp',    header: 'Phone',                      cell: (row) => row.lead_custhp    || '-' },
    { key: 'lead_notes',     header: 'Catatan',    nowrap: false, className: 'max-w-[140px] truncate', cell: (row) => row.lead_notes || '-' },
    { key: 'lead_instagram', header: 'Instagram',                  cell: (row) => row.lead_instagram || '-' },
    { key: 'lead_email',     header: 'Email',                      cell: (row) => row.lead_email     || '-' },
    { key: 'voucher_code',   header: 'Voucher',                    cell: (row) => row.voucher_code   || '-' },
    { key: 'update_at',      header: 'Update At',  sortable: true, cell: (row) => formatDateTime(row.update_at) },
    { key: 'created_by',     header: 'Created By', sortable: true, cell: (row) => row.created_by     || '-' },
  ]

  return (
    <>
      <AddLeadModal
        open={addLeadOpen}
        onClose={() => setAddLeadOpen(false)}
        onCreated={async (custNo) => {
          setPage(1)
          await load(1, showLost)
          if (custNo) setExpanded(custNo)
        }}
        lgroupId={lgroupId}
        cabang={cabang}
      />

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Leads?"
        message={<>Anda akan menghapus <span className="font-semibold">{selected.size} leads</span> dari group ini. Data tidak dapat dikembalikan.</>}
        confirmText="Ya, Hapus"
        cancelText="Batal"
        variant="danger"
        loading={deleting}
      />

      <ModalFull
        open={open}
        onClose={onClose}
        title={`Leads — ${lgroupName}`}
        subtitle={`${total} data`}
        width="calc(100vw - 48px)"
        centered
        height="95vh"
        footer={
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        }
      >
        <div className="flex flex-col h-full">
          {/* Toolbar */}
          <div className="flex items-center gap-2 px-4 py-2 border-b border-gray-100 bg-gray-50" style={{ zoom: '90%' }}>
            <Button variant="outline" size="sm" icon={<Plus className="w-3.5 h-3.5 text-green-600" strokeWidth={2.5} />} onClick={() => setAddLeadOpen(true)}>
              Add Lead
            </Button>
            <Button variant="outline" size="sm" icon={<Upload className="w-3.5 h-3.5 text-blue-600" strokeWidth={2} />} onClick={() => setUploadOpen(true)}>
              Upload Leads
            </Button>
            <Button variant="outline" size="sm" icon={<Download className="w-3.5 h-3.5 text-gray-500" strokeWidth={2} />} onClick={handleDownloadSample}>
              Download Sample
            </Button>
            <div className="relative flex items-center">
              <Search className="absolute left-2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, no, email..."
                className="h-7 pl-7 pr-2 text-[13px] border border-gray-300 rounded bg-white focus:outline-none focus:border-brand-400 w-52"
              />
            </div>
            <Select
              value={filterStatus}
              onChange={setFilterStatus}
              className="h-7 px-2 text-[13px] border border-gray-300 rounded w-28"
              placeholder="All Status"
              options={['New','Contacted','Appointment','Qualified','Converted','App Canceled','Lost'].map((s) => ({ value: s, label: s }))}
            />
            <label className="flex items-center gap-1.5 cursor-pointer select-none text-[13px] text-gray-600 ml-1">
              <input
                type="checkbox"
                checked={showLost}
                onChange={(e) => setShowLost(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600"
              />
              Show Lost
            </label>
            {selected.size > 0 && (
              <button
                onClick={() => setDeleteConfirm(true)}
                className="flex items-center gap-1 h-7 px-2.5 text-[14px] font-medium text-red-600 rounded border border-red-200 hover:bg-red-50 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete ({selected.size})
              </button>
            )}
            <div className="ml-auto flex items-center gap-1.5">
              {STATUS_SUMMARY.filter((s) => statusCounts[s.key] > 0).map((s) => (
                <span key={s.key} className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold ${s.cls}`}>
                  {s.key} <span className="font-bold">{statusCounts[s.key]}</span>
                </span>
              ))}
            </div>
          </div>

          {/* Table with expandable rows */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="px-5 pt-3 pb-1" style={{ zoom: '80%' }}>
              <DataTable
                columns={columns}
                data={displayRows}
                rowKey={(row) => row.cust_no}
                fontSize={TABLE_FONT_SIZE}
                rowHeight={TABLE_ROW_HEIGHT}
                loading={loading}
                emptyMessage="Tidak ada leads dalam group ini"
                stickyHeader={false}
                className="!flex-none"
                onRowContextMenu={handleRowContextMenu}
                expandedRowRender={(row) => <HistoryPanel custNo={row.cust_no} leadId={row.lead_id} leadNama={row.lead_nama} leadStatus={row.lead_status} cabang={cabang} cabangNama={cabangNama ?? cabang} open={expanded === row.cust_no} onLeadUpdated={() => load(page, showLost)} />}
                isRowExpanded={(row) => expanded === row.cust_no}
              />
            </div>
          </div>

          {/* Pagination */}
          <div className="px-5 border-t border-gray-100">
            <Pagination
              page={page}
              total={total}
              limit={PAGE_SIZE}
              loading={loading}
              onPageChange={setPage}
              onRefresh={() => load(page, showLost)}
            />
          </div>
        </div>
      </ModalFull>

      {/* ── Upload Leads Modal ── */}
      <Modal
        open={uploadOpen}
        onClose={uploading ? () => {} : () => setUploadOpen(false)}
        title="Upload Leads"
        width={460}
        centered
        zoom={1}
        maxHeight="90vh"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" disabled={uploading} onClick={() => setUploadOpen(false)}>Batal</Button>
            <Button variant="primary" icon={<Upload className="w-3.5 h-3.5" />} disabled={!uploadFile || uploading} loading={uploading} onClick={handleUpload}>Upload</Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4" style={{ zoom: '90%' }}>
          {/* Source & Channel — inline info, not editable */}
          <div className="flex items-center gap-4 px-3 py-2 bg-gray-50 rounded border border-gray-200 text-[13px] text-gray-600">
            <span>Source: <span className="font-semibold text-gray-800">Billboard</span></span>
            <span className="text-gray-300">|</span>
            <span>Channel: <span className="font-semibold text-gray-800">Import Excel</span></span>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-gray-700">Campaign</span>
            <Select
              value={uploadCampaign}
              options={campaignOpts}
              onChange={setUploadCampaign}
              className="h-9"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-gray-700">Catatan</span>
            <textarea
              rows={2}
              value={uploadCatatan}
              onChange={(e) => setUploadCatatan(e.target.value)}
              disabled={uploading}
              className="px-3 py-1.5 border border-gray-300 rounded text-sm text-gray-800 outline-none focus:border-brand-400 bg-white resize-none"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-gray-700">File Excel <span className="text-red-500">*</span></span>
            <input
              type="file"
              accept=".xlsx,.xls,.xlsm"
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

      {/* ── Context Menu (portal to body, z above ModalFull z-[100000]) ── */}
      {ctxMenu && createPortal(
        <>
          <div className="fixed inset-0 z-[100001]" onClick={() => setCtxMenu(null)} onContextMenu={(e) => { e.preventDefault(); setCtxMenu(null) }} />
          <div
            className="fixed z-[100002] bg-white border border-gray-200 rounded shadow-xl py-1 min-w-[160px]"
            style={{ top: ctxMenu.y, left: ctxMenu.x }}
          >
            <button
              className="w-full text-left px-4 py-2 text-[13px] text-gray-700 hover:bg-blue-50 hover:text-blue-700 transition-colors"
              onClick={() => openEditCatatan(ctxMenu.row)}
            >
              Edit Catatan
            </button>
            <button
              className="w-full text-left px-4 py-2 text-[13px] text-red-600 hover:bg-red-50 transition-colors"
              onClick={() => openSetLost(ctxMenu.row)}
            >
              Set to Lost
            </button>
          </div>
        </>,
        document.body
      )}

      {/* ── Edit Catatan Modal ── */}
      <Modal
        open={editCatatanOpen}
        onClose={savingCatatan ? () => {} : () => setEditCatatanOpen(false)}
        title="Edit Catatan"
        subtitle={editCatatanRow?.lead_nama ?? ''}
        width={420}
        centered
        zoom={1}
        maxHeight="90vh"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" disabled={savingCatatan} onClick={() => setEditCatatanOpen(false)}>Batal</Button>
            <Button variant="primary" loading={savingCatatan} onClick={handleSaveCatatan}>Simpan</Button>
          </div>
        }
      >
        <div className="px-5 py-4">
          <textarea
            rows={4}
            className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors disabled:bg-gray-100 resize-none"
            placeholder="Catatan untuk lead ini..."
            value={editCatatanVal}
            onChange={(e) => setEditCatatanVal(e.target.value)}
            disabled={savingCatatan}
          />
        </div>
      </Modal>

      {/* ── Set to Lost Modal ── */}
      <Modal
        open={lostOpen}
        onClose={savingLost ? () => {} : () => setLostOpen(false)}
        title="Set to Lost"
        subtitle={lostRow?.lead_nama ?? ''}
        width={420}
        centered
        zoom={1}
        maxHeight="90vh"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" disabled={savingLost} onClick={() => setLostOpen(false)}>Batal</Button>
            <Button variant="danger" disabled={!lostReason.trim()} loading={savingLost} onClick={() => setLostConfirm(true)}>Set Lost</Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-2">
          <label className="text-[13px] font-medium text-gray-700">Alasan <span className="text-red-500">*</span></label>
          <textarea
            rows={4}
            className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 transition-colors disabled:bg-gray-100 resize-none"
            placeholder="Alasan lead di-set menjadi Lost..."
            value={lostReason}
            onChange={(e) => setLostReason(e.target.value)}
            disabled={savingLost}
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={lostConfirm}
        onClose={() => setLostConfirm(false)}
        onConfirm={handleSaveLost}
        title="Set Lead menjadi Lost?"
        message={<>Lead <span className="font-semibold">{lostRow?.lead_nama}</span> akan diubah statusnya menjadi <span className="font-semibold text-red-600">Lost</span>.</>}
        confirmText="Ya, Set Lost"
        cancelText="Batal"
        variant="danger"
        loading={savingLost}
      />
    </>
  )
}
