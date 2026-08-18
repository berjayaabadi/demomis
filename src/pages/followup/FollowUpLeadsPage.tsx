import { useState, useCallback, useEffect, useRef } from 'react'
import { RefreshCw, MessageSquarePlus, CalendarPlus, XCircle, History } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { PageHeader } from '@/components/ui/page-layout'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { Select } from '@/components/ui/select'
import AuditTrailModal from '@/components/ui/audit-trail-modal'
import { formatDate } from '@/lib/date'
import FollowUpModal from './FollowUpModal'
import AddAppointmentFreeModal from '@/pages/appointment/AddAppointmentFreeModal'

// ─── Types ────────────────────────────────────────────────────────────────────
interface CustRow {
  fu_id: string
  fu_customer: string
  fu_type: string
  fu_category: string
  fu_status: string
  fu_cabang: string | null
  fu_update_date: string | null
  fu_nextcall: string | null
  fu_updatedby: string | null
  lead_nama: string | null
  lead_custhp: string | null
  lead_instagram: string | null
  lead_email: string | null
  cust_no: string | null
  cust_nama: string | null
  cust_hp: string | null
  cust_email: string | null
  cust_instagram: string | null
}

interface Resource { user_id: string; user_name: string; user_nama: string; user_pool: string }
interface CustListResponse { results: CustRow[]; total: number }

interface ActivityRow {
  activity_date: string
  created_by: string
  activity_note: string
}
interface ActivityResponse { results: ActivityRow[]; total: number }


// ─── Helpers ──────────────────────────────────────────────────────────────────
const STATUS_OPTS = ['Semua','Pending','Contacted','Cancel','Not Interested','Qualified','Solved','Appointment'].map((v) => ({ value: v, label: v }))

const STATUS_CLS: Record<string, string> = {
  Contacted:        'bg-blue-100 text-blue-700',
  Appointment:      'bg-purple-100 text-purple-700',
  Converted:        'bg-green-100 text-green-700',
  Qualified:        'bg-green-100 text-green-700',
  Solved:           'bg-emerald-100 text-emerald-700',
  Lost:             'bg-red-100 text-red-600',
  Cancel:           'bg-orange-100 text-orange-700',
  'Not Interested': 'bg-red-100 text-red-600',
  Pending:          'bg-gray-100 text-gray-600',
}

function PanelHeader({ title }: { title: string }) {
  return <div className="bg-[#4a5568] text-white text-sm font-semibold px-3 py-2 flex-shrink-0">{title}</div>
}

const PAGE_CUST = 10
const FU_TYPE_CUSTOMER = 'Customer'

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function FollowUpLeadsPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  // ── Cust list
  const [custRows,    setCustRows]    = useState<CustRow[]>([])
  const [custTotal,   setCustTotal]   = useState(0)
  const [custPage,    setCustPage]    = useState(1)
  const [custLoading, setCustLoading] = useState(false)
  const [selectedCust, setSelectedCust] = useState<CustRow | null>(null)
  const [statusFilter, setStatusFilter] = useState('Semua')
  const [searchInput,  setSearchInput]  = useState('')

  // ── Activity list
  const [activities, setActivities] = useState<ActivityRow[]>([])
  const [actLoading, setActLoading] = useState(false)

  // ── Context menu + modals
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: CustRow } | null>(null)
  const ctxRef = useRef<HTMLDivElement>(null)
  const [fuModal,      setFuModal]      = useState<{ open: boolean; row: CustRow | null }>({ open: false, row: null })
  const [arrangeOpen,  setArrangeOpen]  = useState(false)
  const [arrangeRow,   setArrangeRow]   = useState<CustRow | null>(null)
  const [resources,    setResources]    = useState<Resource[]>([])
  const [notInterestRow, setNotInterestRow] = useState<CustRow | null>(null)
  const [savingNI,       setSavingNI]       = useState(false)

  // ── Audit Trail
  const [auditRow, setAuditRow] = useState<CustRow | null>(null)

  // Close context menu on outside click / Esc
  useEffect(() => {
    if (!ctxMenu) return
    function onDown(e: MouseEvent) {
      if (ctxRef.current?.contains(e.target as Node)) return
      setCtxMenu(null)
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setCtxMenu(null) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [ctxMenu])

  // Lazy-load resources when arrange modal opens
  useEffect(() => {
    if (!arrangeOpen || !selectedCabang) return
    const today = new Date()
    const dd = String(today.getDate()).padStart(2, '0')
    const mm = String(today.getMonth() + 1).padStart(2, '0')
    const yyyy = today.getFullYear()
    fetch(`${API.getResourcesAndAppointments}?tanggal=${dd}-${mm}-${yyyy}&cabang=${selectedCabang}`, { credentials: 'include' })
      .then((r) => r.json())
      .then((data: { resources?: Resource[] }) => { if (data.resources) setResources(data.resources) })
      .catch(() => {})
  }, [arrangeOpen, selectedCabang])

  function handleRowContextMenu(e: React.MouseEvent, row: CustRow) {
    e.preventDefault()
    setCtxMenu({ x: e.clientX, y: e.clientY, row })
  }

  async function handleNotInterested() {
    if (!notInterestRow) return
    setSavingNI(true)
    const row = notInterestRow
    const savePromise = apiFetch<{ success: boolean; msg?: string }>(API.fulistUpdateFollowup, {
      method: 'POST',
      body: toFormBody({
        fu_id:            row.fu_id,
        fu_status:        'Not Interested',
        fu_notes:         'Customer Not Interested',
        client_datetime:  clientDatetime(),
      }),
    }).then((res) => {
      if (!res.success) throw new Error(res.msg ?? 'Gagal menyimpan')
      return res
    })

    toast.promise(savePromise, {
      loading: 'Menyimpan...',
      success: 'Status diubah menjadi Not Interested',
      error: (e: unknown) => e instanceof Error ? e.message : 'Tidak dapat terhubung ke server',
    })

    try {
      await savePromise
      setNotInterestRow(null)
      loadCust(selectedCabang, custPage, statusFilter, searchInput)
      if (selectedCust?.fu_id === row.fu_id) loadActivity(row.fu_id)
    } catch {
      // shown by toast
    } finally {
      setSavingNI(false)
    }
  }

  // ── Load cust list (always fu_type = Customer)
  const loadCust = useCallback(async (cabang: string, pg: number, status: string, search: string) => {
    if (!cabang) return
    setCustLoading(true)
    try {
      const body: Record<string,string> = {
        fu_type: FU_TYPE_CUSTOMER,
        cabang,
        start: String((pg - 1) * PAGE_CUST),
        limit: String(PAGE_CUST),
      }
      if (status !== 'Semua') body.status = status
      if (search) body.query = search
      const res = await apiFetch<CustListResponse>(API.fulistCustList, { method: 'POST', body: toFormBody(body) })
      setCustRows(res.results ?? [])
      setCustTotal(res.total ?? 0)
      setSelectedCust(null)
      setActivities([])
    } catch { toast.error('Gagal memuat daftar customer') }
    finally { setCustLoading(false) }
  }, [])

  // Auto-load when cabang changes
  useEffect(() => {
    if (selectedCabang) {
      setCustPage(1)
      setStatusFilter('Semua')
      setSearchInput('')
      loadCust(selectedCabang, 1, 'Semua', '')
    }
  }, [selectedCabang, loadCust])

  function handleFilterChange(status: string, search: string) {
    setCustPage(1)
    loadCust(selectedCabang, 1, status, search)
  }

  // ── Load activity
  const loadActivity = useCallback(async (fuId: string) => {
    setActLoading(true)
    try {
      const res = await apiFetch<ActivityResponse>(API.fulistDetailList, {
        method: 'POST',
        body: toFormBody({ fu_id: fuId, start: '0', limit: '50' }),
      })
      setActivities(res.results ?? [])
    } catch { setActivities([]) }
    finally { setActLoading(false) }
  }, [])

  function openAuditTrail(row: CustRow) {
    setAuditRow(row)
    setCtxMenu(null)
  }

  function handleCustClick(row: CustRow) {
    setSelectedCust(row)
    loadActivity(row.fu_id)
  }

  // ── Contact detail from selected cust
  const contact = {
    phone:     selectedCust?.lead_custhp     || selectedCust?.cust_hp        || '',
    instagram: selectedCust?.lead_instagram  || selectedCust?.cust_instagram  || '',
    email:     selectedCust?.lead_email      || selectedCust?.cust_email      || '',
  }
  const custName = selectedCust?.lead_nama || selectedCust?.cust_nama || ''

  return (
    <div className="p-3 min-h-full overflow-y-auto flex flex-col gap-3 bg-gray-100" style={{ zoom: '105%' }}>

      <PageHeader
        breadcrumbs={[{ label: 'Follow Up Center', href: '#' }, { label: 'Follow Up Customer' }]}
        title="Follow Up Customer"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => setSelectedCabang(kode)}
          />
        }
      />

      {/* ── Top row ── */}
      <div className="flex gap-3">
        {/* Daftar Customer dan Leads */}
        <div className="flex flex-col flex-1 min-w-0 bg-white border border-gray-200 rounded-lg overflow-hidden" style={{ minHeight: 280 }}>
          <PanelHeader title="Daftar Customer" />
          <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-200 bg-gray-50 flex-shrink-0 text-[13px]">
            <label className="flex items-center gap-1.5 text-gray-600">
              Search :
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleFilterChange(statusFilter, searchInput)}
                placeholder="Cari data..."
                className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[160px]"
              />
            </label>
            <label className="flex items-center gap-1.5 text-gray-600">
              Status :
              <Select
                value={statusFilter}
                options={STATUS_OPTS}
                onChange={(v) => { setStatusFilter(v); handleFilterChange(v, searchInput) }}
                className="h-7 w-[120px] rounded-sm border-gray-300 px-1.5 text-[13px]"
              />
            </label>
            <button
              onClick={() => {
                setSearchInput(''); setStatusFilter('Semua')
                handleFilterChange('Semua', '')
              }}
              className="ml-auto flex items-center gap-1 text-[13px] text-gray-600 hover:text-gray-800 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset Filter
            </button>
          </div>
          <DataTable<CustRow>
            columns={[
              { key: 'no',          header: 'No',          align: 'center', className: 'w-8',    cell: (_r, i) => (custPage - 1) * PAGE_CUST + i + 1 },
              { key: 'fu_customer', header: 'No. Customer', sortable: true,  className: 'w-28',   cell: (r) => r.fu_customer },
              { key: 'name',        header: 'Nama',        sortable: true,
                cell: (r) => r.lead_nama || r.cust_nama || r.fu_customer },
              {
                key: 'fu_status', header: 'Status', sortable: true, className: 'w-24', align: 'center',
                cell: (r) => (
                  <span className={cn('inline-flex px-2 py-0.5 rounded text-[11px] font-medium', STATUS_CLS[r.fu_status] ?? 'bg-gray-100 text-gray-600')}>
                    {r.fu_status}
                  </span>
                ),
              },
              { key: 'fu_update_date',header: 'Date Update', sortable: true, className: 'w-24', cell: (r) => formatDate(r.fu_update_date) },
            ]}
            data={custRows}
            rowKey={(r) => r.fu_id}
            rowHeight={TABLE_ROW_HEIGHT}
            fontSize={TABLE_FONT_SIZE}
            loading={custLoading}
            stickyHeader={false}
            className="border-0 rounded-none flex-1"
            emptyMessage="Tidak ada data"
            onRowClick={handleCustClick}
            onRowContextMenu={handleRowContextMenu}
            rowClassName={(r) => selectedCust?.fu_id === r.fu_id ? '!bg-blue-100 hover:!bg-blue-100' : undefined}
          />
          <Pagination
            page={custPage}
            total={custTotal}
            limit={PAGE_CUST}
            loading={custLoading}
            onPageChange={(pg) => { setCustPage(pg); loadCust(selectedCabang, pg, statusFilter, searchInput) }}
            onRefresh={() => loadCust(selectedCabang, custPage, statusFilter, searchInput)}
            className="rounded-none border-t border-gray-200"
          />
        </div>
      </div>

      {/* ── Bottom row ── */}
      <div className="flex gap-3">

        {/* Detail Kontak */}
        <div className="flex flex-col w-[340px] flex-shrink-0 bg-white border border-gray-200 rounded-lg overflow-hidden" style={{ minHeight: 200 }}>
          <PanelHeader title="Detail Kontak" />
          <div className="flex-1 p-4">
            {selectedCust && custName && (
              <p className="text-[13px] font-semibold text-gray-800 mb-2 truncate">{custName}</p>
            )}
            <fieldset className="border border-gray-300 rounded px-4 pt-2 pb-4">
              <legend className="px-2 text-[13px] font-semibold text-gray-700">Kontak</legend>
              <div className="flex flex-col gap-2.5 mt-1">
                {([
                  ['Phone:',     contact.phone],
                  ['Instagram:', contact.instagram],
                  ['Email:',     contact.email],
                ] as [string, string][]).map(([label, val]) => (
                  <div key={label} className="flex items-center gap-2">
                    <label className="w-24 text-[13px] text-gray-600 flex-shrink-0">{label}</label>
                    <input type="text" readOnly value={val}
                      className="h-7 px-2 border border-gray-300 bg-gray-50 text-[13px] text-gray-700 outline-none rounded-sm flex-1" />
                  </div>
                ))}
              </div>
            </fieldset>
          </div>
        </div>

        {/* Follow Up Activity */}
        <div className="flex flex-col flex-1 min-w-0 bg-white border border-gray-200 rounded-lg overflow-hidden" style={{ minHeight: 200 }}>
          <PanelHeader title="Follow Up Activity" />
          <DataTable<ActivityRow>
            columns={[
              { key: 'activity_date', header: 'Tanggal',    sortable: true, className: 'w-36', cell: (r) => formatDate(r.activity_date) },
              { key: 'created_by',    header: 'Updated By', sortable: true, className: 'w-36', cell: (r) => r.created_by    || '-' },
              { key: 'activity_note', header: 'Catatan',    sortable: true, nowrap: false,      cell: (r) => r.activity_note || '-' },
            ]}
            data={activities}
            rowKey={(_r, i) => String(i)}
            rowHeight={TABLE_ROW_HEIGHT}
            fontSize={TABLE_FONT_SIZE}
            loading={actLoading}
            stickyHeader={false}
            className="border-0 rounded-none flex-1"
            emptyMessage={selectedCust ? 'Belum ada aktivitas' : 'Pilih customer di panel kiri'}
          />
        </div>
      </div>

      {/* ── Context Menu ── */}
      {ctxMenu && (
        <div
          ref={ctxRef}
          onMouseDown={(e) => e.stopPropagation()}
          style={{ position: 'fixed', top: ctxMenu.y, left: ctxMenu.x, zIndex: 9999 }}
          className="min-w-[200px] bg-white border border-gray-200 rounded shadow-xl py-1 text-[13px]"
        >
          <div className="px-3 py-2 border-b border-gray-200 mb-1 select-none">
            <p className="text-[11px] font-semibold text-gray-800 truncate max-w-[200px]">
              {ctxMenu.row.fu_customer} — {ctxMenu.row.lead_nama || ctxMenu.row.cust_nama || '-'}
            </p>
          </div>
          <button
            onClick={() => { setFuModal({ open: true, row: ctxMenu.row }); setCtxMenu(null) }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-blue-50 mx-1 rounded transition-colors"
            style={{ width: 'calc(100% - 8px)' }}
          >
            <MessageSquarePlus className="w-4 h-4 text-blue-500 flex-shrink-0" />
            Follow Up
          </button>
          <button
            onClick={() => { setArrangeRow(ctxMenu.row); setCtxMenu(null); setArrangeOpen(true) }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-blue-50 mx-1 rounded transition-colors"
            style={{ width: 'calc(100% - 8px)' }}
          >
            <CalendarPlus className="w-4 h-4 text-green-500 flex-shrink-0" />
            Rearrange Appointment
          </button>
          <div className="h-px bg-gray-100 my-1" />
          <button
            onClick={() => { setNotInterestRow(ctxMenu.row); setCtxMenu(null) }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-red-600 hover:bg-red-50 mx-1 rounded transition-colors"
            style={{ width: 'calc(100% - 8px)' }}
          >
            <XCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
            Not Interested
          </button>
          <div className="h-px bg-gray-100 my-1" />
          <button
            onClick={() => openAuditTrail(ctxMenu.row)}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-gray-50 mx-1 rounded transition-colors"
            style={{ width: 'calc(100% - 8px)' }}
          >
            <History className="w-4 h-4 text-gray-500 flex-shrink-0" />
            Audit Trail
          </button>
        </div>
      )}

      {/* ── Not Interested Confirm ── */}
      <ConfirmDialog
        open={!!notInterestRow}
        onClose={() => setNotInterestRow(null)}
        onConfirm={handleNotInterested}
        title="Tandai Not Interested?"
        message={<>Status follow up untuk <span className="font-semibold">{notInterestRow?.lead_nama || notInterestRow?.cust_nama || notInterestRow?.fu_customer}</span> akan diubah menjadi <span className="font-semibold text-red-600">Not Interested</span>.</>}
        confirmText="Ya, Tandai"
        cancelText="Batal"
        variant="danger"
        loading={savingNI}
      />

      {/* ── Follow Up Modal ── */}
      <FollowUpModal
        open={fuModal.open}
        onClose={() => setFuModal({ open: false, row: null })}
        onSaved={() => {
          setFuModal({ open: false, row: null })
          loadCust(selectedCabang, custPage, statusFilter, searchInput)
          if (fuModal.row) loadActivity(fuModal.row.fu_id)
        }}
        fuId={fuModal.row?.fu_id ?? ''}
        custNama={fuModal.row?.lead_nama || fuModal.row?.cust_nama || fuModal.row?.fu_customer || ''}
      />

      {/* ── Rearrange Appointment Modal ── */}
      <AddAppointmentFreeModal
        open={arrangeOpen}
        onClose={() => { setArrangeOpen(false); setArrangeRow(null) }}
        onSaved={() => {
          setArrangeOpen(false)
          setArrangeRow(null)
          loadCust(selectedCabang, custPage, statusFilter, searchInput)
          if (arrangeRow) loadActivity(arrangeRow.fu_id)
        }}
        cabangkode={selectedCabang}
        cabangNama={selectedCabangNama}
        resources={resources}
        defaultPatient={arrangeRow ? {
          cust_no: arrangeRow.cust_no || arrangeRow.fu_customer,
          cust_nama: arrangeRow.lead_nama || arrangeRow.cust_nama || arrangeRow.fu_customer,
        } : null}
        fuId={arrangeRow?.fu_id}
      />

      {/* ── Audit Trail Modal ── */}
      <AuditTrailModal
        open={!!auditRow}
        onClose={() => setAuditRow(null)}
        title="Audit Trail — Follow Up"
        refLabel={auditRow ? `${auditRow.fu_customer} — ${auditRow.lead_nama || auditRow.cust_nama || auditRow.fu_customer}` : ''}
        endpoint={auditRow ? `${API.fulistAuditTrail}?fu_customer=${encodeURIComponent(auditRow.fu_customer)}` : ''}
      />

    </div>
  )
}
