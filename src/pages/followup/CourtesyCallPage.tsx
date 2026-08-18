import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { toast } from 'sonner'
import { ChevronDown, RefreshCw } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import CatatanCustomerModal from '@/pages/contacts/CatatanCustomerModal'
import HistoryPasienModal from '@/pages/contacts/HistoryPasienModal'
import DetailCustomerModal from '@/pages/contacts/DetailCustomerModal'
import AddAppointmentFreeModal from '@/pages/appointment/AddAppointmentFreeModal'
import { Select } from '@/components/ui/select'
import { SelectSearch } from '@/components/ui/select-search'
import { Button } from '@/components/ui/button'
import { PageHeader, Toolbar, ToolbarGhostButton } from '@/components/ui/page-layout'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'

type SortDir = 'asc' | 'desc'
interface SortState { field: string; dir: SortDir }

function useSort() {
  const [sort, setSort] = useState<SortState | null>(null)
  function toggle(field: string) {
    setSort((prev) => {
      if (!prev || prev.field !== field) return { field, dir: 'asc' }
      if (prev.dir === 'asc') return { field, dir: 'desc' }
      return null
    })
  }
  return { sort, toggle }
}

function sortRows<T extends Record<string, unknown>>(rows: T[], sort: SortState | null): T[] {
  if (!sort) return rows
  return [...rows].sort((a, b) => {
    const av = a[sort.field] ?? ''
    const bv = b[sort.field] ?? ''
    const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' })
    return sort.dir === 'asc' ? cmp : -cmp
  })
}

interface UserItem { karyawan_id: string; karyawan_username: string }
interface UserListResponse { success: boolean; results: UserItem[] }

interface CourtesyRow {
  courtesy_id: string
  courtesy_tgl_awal: string
  courtesy_tgl_akhir: string
  courtesy_keterangan: string
  event_name: string
}
interface CourtesyListResponse { success: boolean; results: CourtesyRow[] }

interface CustRow {
  dcourtesy_id: string
  cust_id: string
  cust_no: string
  cust_hp: string
  cust_telprumah?: string
  bur_custaccount: string
  cust_nama: string
  usia_then_now: string
  cust_kelamin: string
  bur_datecreated: string
  dcourtesy_status_akhir: string
  has_note?: number
}
interface CustListResponse { results: CustRow[]; total: number }

interface DetailCourtesyRow {
  dcourtesy_id: string
  dcourtesy_dateupdate: string
  cabang_nama: string
  dcourtesy_updatedby: string
  dcourtesy_status_akhir: string
  dcourtesy_keterangan: string
}
interface DetailCourtesyListResponse { results: DetailCourtesyRow[]; total: number }

interface CtxMenu { x: number; y: number; row: CustRow }

interface Resource {
  user_id: string
  user_name: string
  user_nama: string
  user_pool: string
  schedule_timefrom: string
  schedule_timeto: string
}

const STATUS_OPTIONS = [
  'Telepon tidak valid',
  'Telepon tidak aktif',
  'Telepon tidak diangkat',
  'Hubungi kembali',
  'Ditolak',
  'Lain-lain',
  'Sudah di cabang lain',
  'Pindah klinik lain',
]

export default function CourtesyCallPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  // User list
  const [userList, setUserList]         = useState<UserItem[]>([])
  const [selectedUser, setSelectedUser] = useState('')

  // Courtesy Call list
  const [ccRows, setCcRows]         = useState<CourtesyRow[]>([])
  const [ccLoading, setCcLoading]   = useState(false)
  const [selectedCc, setSelectedCc] = useState<CourtesyRow | null>(null)
  const [ccPage, setCcPage]         = useState(1)
  const CC_PAGE_SIZE = 5

  // Customer list
  const [custRows, setCustRows]         = useState<CustRow[]>([])
  const [custLoading, setCustLoading]   = useState(false)
  const [custSearch, setCustSearch]     = useState('')
  const custScrollRef = useRef<HTMLDivElement>(null)

  // Selected customer + detail
  const [selectedCust, setSelectedCust] = useState<CustRow | null>(null)
  const [detailRows, setDetailRows]     = useState<DetailCourtesyRow[]>([])
  const [detailLoading, setDetailLoading] = useState(false)
  const [contactTelp, setContactTelp]   = useState('')
  const [contactHp, setContactHp]       = useState('')

  // Sorting
  const ccSort = useSort()

  const sortedCcRows     = useMemo(() => sortRows(ccRows as unknown as Record<string, unknown>[], ccSort.sort) as unknown as CourtesyRow[], [ccRows, ccSort.sort])
  const ccPagedRows      = useMemo(() => sortedCcRows.slice((ccPage - 1) * CC_PAGE_SIZE, ccPage * CC_PAGE_SIZE), [sortedCcRows, ccPage])

  // Context menu
  const [ctxMenu, setCtxMenu] = useState<CtxMenu | null>(null)
  const [ctxSubOpen, setCtxSubOpen] = useState(false)
  const ctxRef = useRef<HTMLDivElement>(null)

  // Update status modal
  const [statusModal, setStatusModal] = useState<{ row: CustRow; status: string } | null>(null)
  const [statusKet, setStatusKet]     = useState('')
  const [saving, setSaving]           = useState(false)
  const [noteModal,    setNoteModal]    = useState<{ open: boolean; custNo: string; custNama: string }>({ open: false, custNo: '', custNama: '' })
  const [historyModal, setHistoryModal] = useState<{ open: boolean; custNo: string; custNama: string; custHp: string }>({ open: false, custNo: '', custNama: '', custHp: '' })
  const [detailModal,  setDetailModal]  = useState<{ open: boolean; custNo: string; custNama: string }>({ open: false, custNo: '', custNama: '' })
  const [arrangeOpen,  setArrangeOpen]  = useState(false)
  const [arrangeRow,   setArrangeRow]   = useState<CustRow | null>(null)
  const [resources,    setResources]    = useState<Resource[]>([])

  // ── Load user list + resources when cabang changes
  useEffect(() => {
    if (!selectedCabang) return
    setSelectedUser('')
    setCcRows([])
    apiFetch<UserListResponse>(API.courtesyUserList, {
      method: 'POST',
      body: toFormBody({ cabangkode: selectedCabang }),
    })
      .then((r) => { if (r.success) setUserList(r.results ?? []) })
      .catch(() => toast.error('Gagal memuat daftar user'))

  }, [selectedCabang])

  // ── Fetch resources lazily when arrange modal opens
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

  // ── Load courtesy call list
  const loadCourtesyList = useCallback(async (userId: string, cabang: string) => {
    if (!userId || !cabang) return
    setCcLoading(true)
    try {
      const res = await apiFetch<CourtesyListResponse>(API.courtesyCallList, {
        method: 'POST',
        body: toFormBody({ user_id: userId, cabangkode: cabang }),
      })
      setCcRows(res.results ?? []); setCcPage(1)
    } catch {
      toast.error('Gagal memuat daftar courtesy call')
    } finally {
      setCcLoading(false)
    }
  }, [])

  // ── Load customer list (preserve scroll)
  const loadCustList = useCallback(async (
    courtesyId: string, userId: string, cabang: string, search = '', preserveScroll = false
  ) => {
    if (!courtesyId) return
    const prevScroll = preserveScroll ? custScrollRef.current?.scrollTop ?? 0 : 0
    setCustLoading(true)
    try {
      const res = await apiFetch<CustListResponse>(API.courtesyDaftarCustList, {
        method: 'POST',
        body: toFormBody({ courtesy_id: courtesyId, userID: userId, cabangkode: cabang, query: search, start: '0', limit: '200' }),
      })
      const freshRows = res.results ?? []
      setCustRows(freshRows)
      // Re-sync selectedCust so highlight + detail stay correct after reload
      setSelectedCust((prev) => prev
        ? freshRows.find((r) => r.dcourtesy_id === prev.dcourtesy_id) ?? prev
        : null
      )
      if (preserveScroll) {
        requestAnimationFrame(() => {
          if (custScrollRef.current) custScrollRef.current.scrollTop = prevScroll
        })
      }
    } catch {
      toast.error('Gagal memuat daftar customer')
    } finally {
      setCustLoading(false)
    }
  }, [])

  // ── Load detail courtesy list for a selected customer
  const loadDetailList = useCallback(async (custId: string) => {
    setDetailLoading(true)
    try {
      const res = await apiFetch<DetailCourtesyListResponse>(API.courtesyDetailList, {
        method: 'POST',
        body: toFormBody({ cust_id: custId, start: '0', limit: '200' }),
      })
      setDetailRows(res.results ?? [])
    } catch {
      toast.error('Gagal memuat detail courtesy')
    } finally {
      setDetailLoading(false)
    }
  }, [])

  function handleCustRowClick(row: CustRow) {
    setSelectedCust(row)
    setContactTelp(row.cust_telprumah ?? '')
    setContactHp(row.cust_hp ?? '')
    if (row.cust_id) loadDetailList(row.cust_id)
    else setDetailRows([])
  }

  function handleUserChange(userId: string) {
    setSelectedUser(userId)
    setSelectedCc(null)
    setCustRows([])
    if (userId) loadCourtesyList(userId, selectedCabang)
    else setCcRows([])
  }

  function handleReload() {
    setSelectedUser('')
    setSelectedCc(null)
    setSelectedCust(null)
    setCcRows([])
    setCcPage(1)
    setCustRows([])
    setDetailRows([])
    setContactTelp('')
    setContactHp('')
    if (selectedCabang) {
      apiFetch<UserListResponse>(API.courtesyUserList, {
        method: 'POST',
        body: toFormBody({ cabangkode: selectedCabang }),
      })
        .then((r) => { if (r.success) setUserList(r.results ?? []) })
        .catch(() => toast.error('Gagal memuat daftar user'))
    }
  }

  function handleCcRowClick(row: CourtesyRow) {
    setSelectedCc(row)
    loadCustList(row.courtesy_id, selectedUser, selectedCabang, custSearch)
    setSelectedCust(null)
    setDetailRows([])
  }

  // ── Context menu close (deferred)
  useEffect(() => {
    if (!ctxMenu) return
    function close(e: MouseEvent) {
      if (ctxRef.current && ctxRef.current.contains(e.target as Node)) return
      setCtxMenu(null)
      setCtxSubOpen(false)
    }
    const tid = window.setTimeout(() => {
      document.addEventListener('mousedown', close)
    }, 0)
    return () => { window.clearTimeout(tid); document.removeEventListener('mousedown', close) }
  }, [ctxMenu])

  // ── Update status
  async function handleUpdateStatus() {
    if (!statusModal) return
    setSaving(true)
    try {
      const res = await apiFetch<{ success: boolean; message?: string }>(API.courtesyUpdateStatus, {
        method: 'POST',
        body: toFormBody({ id: statusModal.row.dcourtesy_id, status: statusModal.status, keterangan: statusKet }),
      })
      if (!res.success) { toast.error(res.message ?? 'Gagal update status'); return }
      toast.success('Status berhasil diupdate')
      setStatusModal(null)
      setStatusKet('')
      if (selectedCc) loadCustList(selectedCc.courtesy_id, selectedUser, selectedCabang, custSearch, true)
      if (selectedCust?.cust_id) loadDetailList(selectedCust.cust_id)
    } catch {
      toast.error('Tidak dapat terhubung ke server')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-3 min-h-full overflow-y-auto flex flex-col gap-3 bg-gray-100" style={{zoom: '105%'}}>

      {/* ── Page header ── */}
      <PageHeader
        breadcrumbs={[
          { label: 'Customer Service', href: '#' },
          { label: 'Follow Up Center', href: '#' },
          { label: 'Courtesy Call' },
        ]}
        title="Courtesy Call"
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

        {/* Daftar Courtesy Call */}
        <div className="flex flex-col w-[520px] flex-shrink-0 bg-white border border-gray-200 rounded-lg overflow-hidden">
          <div className="bg-[#4a5568] text-white text-sm font-semibold px-3 py-2 flex-shrink-0">Daftar Courtesy Call</div>
          <div style={{ zoom: '90%' }} className="flex flex-col flex-1 min-h-0">
            {/* Toolbar */}
            <Toolbar className="border-gray-300">
              <label className="flex items-center gap-1.5 text-theme-sm text-gray-600">
                User:
                <SelectSearch
                  value={selectedUser}
                  options={userList.map((u) => ({ value: u.karyawan_id, label: u.karyawan_username }))}
                  onChange={handleUserChange}
                  placeholder="Pilih User"
                  searchPlaceholder="Cari username..."
                  className="w-[220px]"
                  clearable={false}
                />
              </label>
              <ToolbarGhostButton
                icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}
                onClick={handleReload}
              >
                Reload
              </ToolbarGhostButton>
            </Toolbar>
            <div className="relative z-10 flex-1 min-h-0 flex flex-col">
              <DataTable<CourtesyRow>
                columns={[
                  { key: 'courtesy_tgl_awal',   header: 'Periode Awal',  sortable: true, cell: (r) => formatDate(r.courtesy_tgl_awal) },
                  { key: 'courtesy_tgl_akhir',  header: 'Periode Akhir', sortable: true, cell: (r) => formatDate(r.courtesy_tgl_akhir) },
                  { key: 'courtesy_keterangan', header: 'Keterangan',    sortable: true, cell: (r) => r.courtesy_keterangan || '-' },
                  { key: 'event_name',          header: 'Event',         sortable: true, cell: (r) => r.event_name || '-' },
                ] as DataTableColumn<CourtesyRow>[]}
                data={ccPagedRows}
                rowKey={(r) => r.courtesy_id}
                loading={ccLoading}
                rowHeight={TABLE_ROW_HEIGHT}
                fontSize={TABLE_FONT_SIZE}
                emptyMessage="Tidak ada data"
                stickyHeader
                className="border-t-0"
                rowClassName={(r) => selectedCc?.courtesy_id === r.courtesy_id ? '!bg-blue-100 hover:!bg-blue-100' : undefined}
                onRowClick={(r) => handleCcRowClick(r)}
              />
            </div>
            <Pagination
              page={ccPage}
              total={sortedCcRows.length}
              limit={CC_PAGE_SIZE}
              loading={ccLoading}
              onPageChange={setCcPage}
              onRefresh={() => {}}
            />
          </div>
        </div>

        {/* Daftar Customer */}
        <div className="flex flex-col flex-1 min-w-0 bg-white border border-gray-300 rounded overflow-hidden" style={{ height: 294 }}>
          <div className="bg-[#4a5568] text-white text-sm font-semibold px-3 py-2">Daftar Customer</div>
          <div className="flex items-center gap-2 px-2 py-1.5 border-b border-gray-200 bg-gray-50 text-[13px]">
            <label className="flex items-center gap-1.5 text-gray-600">
              Search:
              <input type="text" value={custSearch}
                onChange={(e) => setCustSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && selectedCc) loadCustList(selectedCc.courtesy_id, selectedUser, selectedCabang, custSearch) }}
                placeholder="Cari data..."
                className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 placeholder:text-gray-400 outline-none focus:border-blue-400 rounded-sm w-[220px]"
              />
            </label>
            <span className="ml-auto flex items-center gap-1.5 pr-1 text-[12px] text-gray-500">
              Total App:
              <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full bg-green-500 text-white text-[11px] font-bold leading-none">
                {custRows.filter((r) => r.dcourtesy_status_akhir === 'appointment').length}
              </span>
            </span>
          </div>
          {/* scrollable horizontally, Full Name ellipsis */}
          <div ref={custScrollRef} className="flex-1 overflow-auto">
            <DataTable<CustRow>
              columns={[
                { key: 'cust_no', header: 'Party ID', sortable: true, className: 'w-24', cell: (r) => r.cust_no || '-' },
                { key: 'bur_custaccount', header: 'Customer', sortable: true, className: 'w-32', cell: (r) => r.bur_custaccount || '-' },
                {
                  key: 'cust_nama', header: 'Full Name', sortable: true, className: 'w-44 max-w-[176px]', nowrap: false,
                  cell: (r) => <span className={`block truncate${r.has_note && r.has_note > 0 ? ' font-semibold' : ''}`} title={r.cust_nama}>{r.cust_nama || '-'}</span>,
                },
                { key: 'usia_then_now', header: 'Age', sortable: true, className: 'w-24', cell: (r) => r.usia_then_now || '-' },
                { key: 'cust_kelamin', header: 'Gender', sortable: true, className: 'w-20', cell: (r) => r.cust_kelamin || '-' },
                { key: 'bur_datecreated', header: 'Date Update', sortable: true, className: 'w-28', cell: (r) => formatDate(r.bur_datecreated) },
                { key: 'dcourtesy_status_akhir', header: 'Hasil Akhir', sortable: true, cell: (r) => r.dcourtesy_status_akhir || '-' },
              ] as DataTableColumn<CustRow>[]}
              data={custRows}
              rowKey={(r) => r.dcourtesy_id}
              loading={custLoading}
              rowHeight={TABLE_ROW_HEIGHT}
              emptyMessage="Tidak ada data"
              stickyHeader
              className="border-0"
              onRowClick={(r) => handleCustRowClick(r)}
              onRowContextMenu={(e, r) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, row: r }); setCtxSubOpen(false) }}
              rowClassName={(r) => {
                const isApp = r.dcourtesy_status_akhir === 'appointment'
                if (ctxMenu) {
                  if (ctxMenu.row.dcourtesy_id === r.dcourtesy_id) return isApp ? '!bg-blue-100 hover:!bg-blue-100 opacity-50' : '!bg-blue-100 hover:!bg-blue-100'
                  return isApp ? 'opacity-50' : ''
                }
                if (selectedCust?.dcourtesy_id === r.dcourtesy_id) return isApp ? '!bg-blue-100 hover:!bg-blue-100 opacity-50' : '!bg-blue-100 hover:!bg-blue-100'
                return isApp ? 'opacity-50' : undefined
              }}
            />
          </div>
        </div>
      </div>

      {/* ── Bottom row ── */}
      <div className="flex gap-3">
        <div className="flex flex-col w-[520px] flex-shrink-0 bg-white border border-gray-300 rounded overflow-hidden" style={{ minHeight: 280 }}>
          <div className="bg-[#4a5568] text-white text-sm font-semibold px-3 py-2">Detail Kontak</div>
          <div className="flex-1 p-4">
            <fieldset className="border border-gray-300 rounded px-4 pt-2 pb-4">
              <legend className="px-2 text-[13px] font-semibold text-gray-700">Kontak</legend>
              <div className="flex flex-col gap-3 mt-1">
                <div className="flex items-center gap-2">
                  <label className="w-28 text-[13px] text-gray-600 text-right flex-shrink-0">Telp Rumah:</label>
                  <input type="text" readOnly value={contactTelp} className="h-7 px-2 border border-gray-300 bg-gray-50 text-[13px] text-gray-700 outline-none rounded-sm w-[200px]" />
                </div>
                <div className="flex items-center gap-2">
                  <label className="w-28 text-[13px] text-gray-600 text-right flex-shrink-0">HP:</label>
                  <input type="text" readOnly value={contactHp} className="h-7 px-2 border border-gray-300 bg-gray-50 text-[13px] text-gray-700 outline-none rounded-sm w-[200px]" />
                </div>
                <div className="flex items-start gap-2">
                  <label className="w-28 text-[13px] text-gray-600 text-right flex-shrink-0 mt-1">Catatan Cust:</label>
                  <textarea rows={4} className="px-2 py-1 border border-gray-300 bg-white text-[13px] text-gray-700 outline-none focus:border-blue-400 rounded-sm w-[200px] resize-none" />
                </div>
              </div>
            </fieldset>
          </div>
        </div>
        <div className="flex flex-col flex-1 min-w-0 bg-white border border-gray-300 rounded overflow-hidden" style={{ minHeight: 280 }}>
          <div className="bg-[#4a5568] text-white text-sm font-semibold px-3 py-2">Detail Courtesy Call</div>
          <div className="flex-1 overflow-auto">
            <DataTable<DetailCourtesyRow>
              columns={[
                { key: 'dcourtesy_dateupdate', header: 'Tanggal', sortable: true, cell: (r) => formatDate(r.dcourtesy_dateupdate) },
                { key: 'cabang_nama', header: 'Cabang', sortable: true, cell: (r) => r.cabang_nama || '-' },
                { key: 'dcourtesy_updatedby', header: 'Updated By', sortable: true, cell: (r) => r.dcourtesy_updatedby || '-' },
                { key: 'dcourtesy_status_akhir', header: 'Hasil', sortable: true, cell: (r) => r.dcourtesy_status_akhir || '-' },
                { key: 'dcourtesy_keterangan', header: 'Keterangan', sortable: true, nowrap: false, cell: (r) => r.dcourtesy_keterangan || '-' },
              ] as DataTableColumn<DetailCourtesyRow>[]}
              data={detailRows}
              rowKey={(r) => r.dcourtesy_id}
              loading={detailLoading}
              rowHeight={TABLE_ROW_HEIGHT}
              emptyMessage="Tidak ada data"
              stickyHeader
              className="border-0"
            />
          </div>
        </div>
      </div>

      {/* ── Context Menu ── */}
      {ctxMenu && (
        <div ref={ctxRef} onMouseDown={(e) => e.stopPropagation()}
          style={{ position: 'fixed', top: ctxMenu.y, left: ctxMenu.x, zIndex: 9999 }}
          className="min-w-[200px] bg-white border border-gray-200 rounded shadow-xl py-1 text-[13px]">
          <div className="px-3 py-2 border-b border-gray-200 mb-1 select-none">
            <p className="text-[11px] font-semibold text-gray-800 truncate max-w-[200px]" title={ctxMenu.row.cust_nama}>
              {ctxMenu.row.cust_no} — {ctxMenu.row.cust_nama}
            </p>
          </div>
          {/* Ubah Status with submenu — disabled if already appointment */}
          <div className="relative">
            {ctxMenu.row.dcourtesy_status_akhir === 'appointment' ? (
              <div className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-400 cursor-not-allowed mx-1 rounded" style={{ width: 'calc(100% - 8px)' }}>
                <svg className="w-4 h-4 text-gray-300 flex-shrink-0" viewBox="0 0 16 16" fill="none">
                  <path d="M2 12h12M2 8h8M2 4h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
                <span className="flex-1 text-left font-medium">Ubah Status</span>
                <span className="text-[11px] text-gray-400 italic">appointment</span>
              </div>
            ) : (
              <>
                <button onClick={() => setCtxSubOpen((v) => !v)} className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-blue-50 mx-1 rounded transition-colors" style={{ width: 'calc(100% - 8px)' }}>
                  <svg className="w-4 h-4 text-blue-500 flex-shrink-0" viewBox="0 0 16 16" fill="none">
                    <path d="M2 12h12M2 8h8M2 4h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                  </svg>
                  <span className="flex-1 text-left font-medium">Ubah Status</span>
                  <ChevronDown className="w-3.5 h-3.5 text-gray-400 -rotate-90" />
                </button>
                {ctxSubOpen && (
                  <div className="absolute left-full top-0 min-w-[200px] bg-white border border-gray-200 rounded shadow-xl py-1 z-[10000]">
                    {STATUS_OPTIONS.map((s) => (
                      <button key={s}
                        className="w-full text-left px-4 py-1.5 text-gray-800 hover:bg-blue-50 mx-1 rounded transition-colors" style={{ width: 'calc(100% - 8px)', color: 'black' }}
                        onClick={() => {
                          setCtxMenu(null)
                          setCtxSubOpen(false)
                          setStatusKet('')
                          setStatusModal({ row: ctxMenu.row, status: s })
                        }}>
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          <div className="h-px bg-gray-100 my-1" />
          <button
            onClick={() => { setArrangeRow(ctxMenu!.row); setCtxMenu(null); setArrangeOpen(true) }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-blue-50 mx-1 rounded transition-colors" style={{ width: 'calc(100% - 8px)' }}>
            <svg className="w-4 h-4 text-green-500 flex-shrink-0" viewBox="0 0 16 16" fill="none">
              <rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M5 8h6M5 5.5h6M5 10.5h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
            </svg>
            Arrange Appointment
          </button>
          <button
            onClick={() => { setCtxMenu(null); setNoteModal({ open: true, custNo: ctxMenu!.row.cust_no, custNama: ctxMenu!.row.cust_nama }) }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-blue-50 mx-1 rounded transition-colors" style={{ width: 'calc(100% - 8px)' }}>
            <svg className="w-4 h-4 text-yellow-500 flex-shrink-0" viewBox="0 0 16 16" fill="none">
              <path d="M8 2a6 6 0 100 12A6 6 0 008 2zM8 5v4l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
            Catatan Customer
          </button>
          <button
            onClick={() => { setCtxMenu(null); setDetailModal({ open: true, custNo: ctxMenu!.row.cust_no, custNama: ctxMenu!.row.cust_nama }) }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-blue-50 mx-1 rounded transition-colors" style={{ width: 'calc(100% - 8px)' }}>
            <svg className="w-4 h-4 text-blue-400 flex-shrink-0" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="6" r="3" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M2 14c0-3 2.7-5 6-5s6 2 6 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
            Detail Customer
          </button>
          <div className="h-px bg-gray-100 my-1" />
          <button
            onClick={() => { setCtxMenu(null); setHistoryModal({ open: true, custNo: ctxMenu!.row.cust_no, custNama: ctxMenu!.row.cust_nama, custHp: contactHp }) }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-blue-50 mx-1 rounded transition-colors" style={{ width: 'calc(100% - 8px)' }}>
            <svg className="w-4 h-4 text-gray-400 flex-shrink-0" viewBox="0 0 16 16" fill="none">
              <path d="M3 4h10v9a1 1 0 01-1 1H4a1 1 0 01-1-1V4zM6 4V3h4v1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
            History Pasien
          </button>
        </div>
      )}

      {/* ── Update Status Modal ── */}
      {statusModal && (
        <div className="fixed inset-0 z-[200000] flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-lg shadow-xl w-[420px] text-[13px]">
            <div className="bg-[#4a5568] text-white font-semibold px-4 py-2.5 rounded-t-lg">
              Ubah Status — {statusModal.row.cust_nama}
            </div>
            <div className="p-5 flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <label className="w-24 text-gray-600 text-right flex-shrink-0">Status:</label>
                <div className="flex-1">
                  <Select
                    value={statusModal.status}
                    options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
                    onChange={(v) => setStatusModal((m) => m ? { ...m, status: v } : null)}
                    className="w-full h-8 px-2 rounded border-gray-300 text-gray-700 text-[13px]"
                  />
                </div>
              </div>
              <div className="flex items-start gap-3">
                <label className="w-24 text-gray-600 text-right flex-shrink-0 mt-1">Keterangan:</label>
                <textarea
                  rows={3}
                  value={statusKet}
                  onChange={(e) => setStatusKet(e.target.value)}
                  className="flex-1 px-2 py-1 border border-gray-300 bg-white text-[13px] text-gray-700 outline-none focus:border-blue-400 rounded resize-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 pb-4">
              <Button
                variant="outline"
                onClick={() => { setStatusModal(null); setStatusKet('') }}
              >Batal</Button>
              <Button
                variant="primary"
                loading={saving}
                onClick={handleUpdateStatus}
              >Simpan</Button>
            </div>
          </div>
        </div>
      )}

      <CatatanCustomerModal
        open={noteModal.open}
        custNo={noteModal.custNo}
        custNama={noteModal.custNama}
        onClose={() => setNoteModal((m) => ({ ...m, open: false }))}
        onSaved={() => {
          if (selectedCc) loadCustList(selectedCc.courtesy_id, selectedUser, selectedCabang, custSearch, true)
        }}
      />

      <HistoryPasienModal
        open={historyModal.open}
        custNo={historyModal.custNo}
        custNama={historyModal.custNama}
        custHp={historyModal.custHp}
        onClose={() => setHistoryModal((m) => ({ ...m, open: false }))}
      />

      <DetailCustomerModal
        open={detailModal.open}
        custNo={detailModal.custNo}
        custNama={detailModal.custNama}
        cabangkode={selectedCabang}
        onClose={() => setDetailModal((m) => ({ ...m, open: false }))}
      />

      <AddAppointmentFreeModal
        open={arrangeOpen}
        onClose={() => { setArrangeOpen(false); setArrangeRow(null) }}
        onSaved={() => {
          setArrangeOpen(false)
          setArrangeRow(null)
          if (selectedCc) loadCustList(selectedCc.courtesy_id, selectedUser, selectedCabang, custSearch, true)
          if (arrangeRow?.cust_id) loadDetailList(arrangeRow.cust_id)
        }}
        cabangkode={selectedCabang}
        cabangNama={selectedCabangNama}
        resources={resources}
        dcourtesy_id={arrangeRow?.dcourtesy_id}
        defaultPatient={arrangeRow ? {
          cust_no: arrangeRow.cust_no,
          cust_nama: arrangeRow.cust_nama,
          bur_custaccount: arrangeRow.bur_custaccount,
        } : null}
      />

    </div>
  )
}
