import { useEffect, useRef, useState, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Link2, FileText, Plus, X, History } from 'lucide-react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import DataTable from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import BusinessUnitRelationModal from './BusinessUnitRelationModal'
import CatatanCustomerModal from './CatatanCustomerModal'
import HistoryPasienModal from './HistoryPasienModal'
import AddCustomerModal from './AddCustomerModal'
import ReleaseCustomerModal from './ReleaseCustomerModal'
import AuditTrailModal from '@/components/ui/audit-trail-modal'

interface CustomerRow {
  cust_no: string
  cust_id?: string
  cust_nama: string
  cust_hp: string
  cust_no_identitas: string
  cust_tgllahir: string
  cust_rfmcode?: string
  cust_rfmdesc?: string
  cust_note?: number
  bur_custaccount?: string
  cabang_nama?: string
  cust_datecreated?: string
  screening_file?: string
}

interface ApiResponse {
  success: boolean
  total: number
  results: CustomerRow[]
}

interface Props {
  open: boolean
  onClose: () => void
  onSelect: (customer: CustomerRow) => void
  cabangkode?: string
}

const PAGE_SIZE = 11

function fmt(date: string) {
  if (!date || date === '0000-00-00') return '-'
  const [y, m, d] = date.split('-')
  if (!y || !m || !d) return date
  return `${d}-${m}-${y}`
}

function truncate(str: string, max: number) {
  if (!str || str === '0') return '-'
  return str.length > max ? str.slice(0, max) + '...' : str
}

export default function CustomerPickerModal({ open, onClose, onSelect, cabangkode }: Props) {
  const { user } = useAuth()
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [rows, setRows] = useState<CustomerRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: CustomerRow } | null>(null)
  const [burModal, setBurModal] = useState<{ open: boolean; custNo: string; custNama: string }>({ open: false, custNo: '', custNama: '' })
  const [noteModal, setNoteModal] = useState<{ open: boolean; custNo: string; custNama: string }>({ open: false, custNo: '', custNama: '' })
  const [historyModal, setHistoryModal] = useState<{ open: boolean; custNo: string; custNama: string; custHp: string }>({ open: false, custNo: '', custNama: '', custHp: '' })
  const [addCustomerOpen, setAddCustomerOpen] = useState(false)
  const [selectedRow, setSelectedRow] = useState<CustomerRow | null>(null)
  const [releaseModal, setReleaseModal] = useState<{ open: boolean; custNo: string; custNama: string }>({ open: false, custNo: '', custNama: '' })
  const [auditModal, setAuditModal] = useState<{ open: boolean; custNo: string; custAccount: string; custNama: string }>({ open: false, custNo: '', custAccount: '', custNama: '' })

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const cabang = cabangkode ?? user?.user_cabang ?? ''

  const load = useCallback(async (q: string, pg: number) => {
    setLoading(true)
    try {
      const start = (pg - 1) * PAGE_SIZE
      const res = await apiFetch<ApiResponse>(API.customerListAll, {
        method: 'POST',
        body: toFormBody({ query: q, start: String(start), limit: String(PAGE_SIZE), cabangkode: cabang }),
      })
      setRows(res.results ?? [])
      setTotal(res.total ?? 0)
    } catch {
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [cabang])

  useEffect(() => {
    if (!open) return
    setSearch('')
    setSearchInput('')
    setPage(1)
    setRows([])
    setTotal(0)
    setHasSearched(false)
    setSelectedRow(null)
    setTimeout(() => searchRef.current?.focus(), 100)
  }, [open])

  useEffect(() => {
    if (!ctxMenu) return
    function close() { setCtxMenu(null) }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setCtxMenu(null) }
    document.addEventListener('mousedown', close)
    document.addEventListener('scroll', close, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('scroll', close, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [ctxMenu])

  function handleSearch() {
    setSearch(searchInput)
    setPage(1)
    setHasSearched(true)
    load(searchInput, 1)
  }

  function handleClearAll() {
    setSearchInput('')
    setSearch('')
    setPage(1)
    setRows([])
    setTotal(0)
    setHasSearched(false)
  }

  function handleRowContextMenu(e: React.MouseEvent, row: CustomerRow) {
    e.preventDefault()
    const menuW = 240, menuH = 180
    const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
    const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
    setCtxMenu({ x, y, row })
  }

  function handleMenuAction(action: string, row: CustomerRow) {
    setCtxMenu(null)
    if (action === 'release') setReleaseModal({ open: true, custNo: row.cust_no, custNama: row.cust_nama })
    else if (action === 'check_bu') setBurModal({ open: true, custNo: row.cust_no, custNama: row.cust_nama })
    else if (action === 'note') setNoteModal({ open: true, custNo: row.cust_no, custNama: row.cust_nama })
    else if (action === 'history') setHistoryModal({ open: true, custNo: row.cust_no, custNama: row.cust_nama, custHp: row.cust_hp ?? '' })
    else if (action === 'audit_trail') setAuditModal({ open: true, custNo: row.cust_no, custAccount: row.bur_custaccount ?? '', custNama: row.cust_nama })
  }

  function goPage(pg: number) {
    const clamped = Math.min(Math.max(1, pg), totalPages)
    setPage(clamped)
    load(search, clamped)
  }

  const menuBtnCls = 'w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left text-[12px]'

  const columns: DataTableColumn<CustomerRow>[] = [
    { key: 'cust_no', header: 'Party ID', className: 'w-[72px]', cell: (row) => row.cust_no },
    { key: 'bur_custaccount', header: 'Account', className: 'w-[90px]', cell: (row) => row.bur_custaccount || '-' },
    {
      key: 'cluster',
      header: 'Cluster',
      className: 'w-[52px]',
      cell: (row) => (
        <span className={cn('inline-block w-3 h-3 rounded-full', row.cust_note ? 'bg-yellow-400' : 'bg-gray-300')} />
      ),
    },
    {
      key: 'screening_file',
      header: 'Doc',
      align: 'center' as const,
      className: 'w-[36px]',
      cell: (row) => row.screening_file ? (
        <button
          type="button"
          title="Buka Patient Screening Form"
          onClick={(e) => { e.stopPropagation(); window.open(`${API.serveScreeningPdf}?file=${encodeURIComponent(row.screening_file!)}`, '_blank') }}
          className="inline-flex items-center justify-center text-blue-500 hover:text-blue-700 transition-colors"
        >
          <FileText className="w-3.5 h-3.5" />
        </button>
      ) : <span className="text-gray-300">-</span>,
    },
    { key: 'cust_nama', header: 'Full Name', cell: (row) => row.cust_nama },
    { key: 'cust_hp', header: 'Phone', className: 'w-[100px]', cell: (row) => row.cust_hp || '-' },
    { key: 'cust_tgllahir', header: 'Tgl Lahir', className: 'w-[88px]', cell: (row) => fmt(row.cust_tgllahir) },
    { key: 'cust_no_identitas', header: 'ID Number', className: 'w-[110px]', cell: (row) => truncate(row.cust_no_identitas, 12) },
    { key: 'cust_rfmdesc', header: 'Catatan', className: 'w-[100px]', cell: (row) => row.cust_rfmdesc || '-' },
    { key: 'cabang_nama', header: 'First Registered', cell: (row) => (row.cabang_nama ? truncate(row.cabang_nama, 14) : '-') },
    {
      key: '_action',
      header: '',
      align: 'center',
      className: 'w-[28px]',
      cell: (row) => (
        <button
          onClick={(e) => { e.stopPropagation(); onSelect(row); onClose() }}
          className="text-gray-400 hover:text-gray-700"
          title="Pilih"
        >
          ⋮
        </button>
      ),
    },
  ]

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Cari Customer"
        width={960}
        centered
        zoom={0.99}
        maxHeight="90vh"
        footer={
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        }
      >
        <div className="flex flex-col h-[358px] mx-4 my-3 rounded-lg border border-gray-300 overflow-hidden">
          {/* Search + action bar — single row */}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-300 bg-gray-50 flex-shrink-0" style={{ zoom: '90%' }}>
            <Button
              size="sm"
              icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
              onClick={() => setAddCustomerOpen(true)}
            >
              Add Account
            </Button>
            <div className="h-4 w-px bg-gray-300 flex-shrink-0" />
            <span className="text-[12px] font-semibold text-gray-700 whitespace-nowrap">Cari:</span>
            <input
              ref={searchRef}
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="Search Anything..."
              className="flex-1 h-7 px-2 border border-gray-300 bg-white text-[14px] text-gray-800 outline-none focus:border-brand-400 rounded-sm"
            />
            <Button variant="outline" size="sm" icon={<X className="w-3 h-3" />} onClick={handleClearAll}>
              Clear All
            </Button>
          </div>

          {/* Table */}
          <div className="flex-1 min-h-0 flex flex-col" style={{ zoom: '85%' }}>
          <DataTable<CustomerRow>
            columns={columns}
            data={rows}
            rowKey={(row, i) => `${row.cust_no}-${i}`}
            loading={loading}
            emptyMessage={hasSearched ? 'Tidak ada data ditemukan' : 'Ketik kata kunci lalu tekan Enter untuk mencari data'}
            stickyHeader
            className="border-0 rounded-none"
            onRowClick={(row) => setSelectedRow(row)}
            onRowContextMenu={(e, row) => { setSelectedRow(row); handleRowContextMenu(e, row) }}
            rowClassName={(row) => cn(
              'cursor-pointer',
              ctxMenu
                ? ctxMenu.row.cust_no === row.cust_no ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
                : selectedRow?.cust_no === row.cust_no
                ? '!bg-brand-100 hover:!bg-brand-100'
                : undefined
            )}
          />

          {/* Pagination */}
          <Pagination
            page={page}
            total={total}
            limit={PAGE_SIZE}
            loading={loading}
            onPageChange={goPage}
            onRefresh={() => load(search, page)}
            className="rounded-none"
          />
          </div>
        </div>
      </Modal>

      {/* Context menu — rendered via portal so it escapes modal stacking */}
      {ctxMenu && createPortal(
        <>
          <div className="fixed inset-0 z-[999998]" onMouseDown={() => setCtxMenu(null)} />
          <div
            className="fixed z-[999999] bg-white border border-gray-200 rounded-xl shadow-theme-lg py-1 w-[250px] text-[12px]"
            style={{ top: ctxMenu.y, left: ctxMenu.x, zoom: '85%' }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-2 border-b border-gray-100 mb-1">
              <p className="text-[12px] font-semibold text-gray-800 truncate">{ctxMenu.row.cust_no} — {ctxMenu.row.cust_nama}</p>
            </div>
            <button onClick={() => handleMenuAction('release', ctxMenu.row)} className={menuBtnCls}>
              <span className="text-[13px] flex-shrink-0">🏢</span>
              <span>Release Customer</span>
            </button>
            <div className="h-px bg-gray-200 my-1" />
            <button onClick={() => handleMenuAction('check_bu', ctxMenu.row)} className={menuBtnCls}>
              <Link2 className="w-4 h-4 text-amber-600 flex-shrink-0" />
              <span>Check Business Unit Relation</span>
            </button>
            <button onClick={() => handleMenuAction('note', ctxMenu.row)} className={menuBtnCls}>
              <FileText className="w-4 h-4 text-yellow-500 flex-shrink-0" />
              <span>Catatan Customer</span>
            </button>
            <button onClick={() => handleMenuAction('audit_trail', ctxMenu.row)} className={menuBtnCls}>
              <History className="w-4 h-4 text-purple-500 flex-shrink-0" />
              <span>Audit Trail</span>
            </button>
          </div>
        </>,
        document.body
      )}

      <BusinessUnitRelationModal
        open={burModal.open}
        custNo={burModal.custNo}
        custNama={burModal.custNama}
        onClose={() => setBurModal((m) => ({ ...m, open: false }))}
      />
      <CatatanCustomerModal
        open={noteModal.open}
        custNo={noteModal.custNo}
        custNama={noteModal.custNama}
        onClose={() => setNoteModal((m) => ({ ...m, open: false }))}
      />
      <HistoryPasienModal
        open={historyModal.open}
        custNo={historyModal.custNo}
        custNama={historyModal.custNama}
        custHp={historyModal.custHp}
        onClose={() => setHistoryModal((m) => ({ ...m, open: false }))}
      />
      <AddCustomerModal
        open={addCustomerOpen}
        onClose={() => setAddCustomerOpen(false)}
        onSaved={(custNo) => {
          setAddCustomerOpen(false)
          if (custNo) {
            // Search by the new cust_no so it appears at the top
            setSearchInput(custNo)
            setSearch(custNo)
            setPage(1)
            setHasSearched(true)
            load(custNo, 1)
          } else {
            load(search, page)
          }
        }}
      />
      <ReleaseCustomerModal
        open={releaseModal.open}
        custNo={releaseModal.custNo}
        custNama={releaseModal.custNama}
        onClose={() => setReleaseModal((m) => ({ ...m, open: false }))}
        onReleased={() => {
          setReleaseModal((m) => ({ ...m, open: false }))
          const q = releaseModal.custNo
          setSearchInput(q)
          setSearch(q)
          setPage(1)
          setHasSearched(true)
          load(q, 1)
        }}
      />
      <AuditTrailModal
        open={auditModal.open}
        onClose={() => setAuditModal((m) => ({ ...m, open: false }))}
        refLabel={`${auditModal.custNo}${auditModal.custAccount ? ` · ${auditModal.custAccount}` : ''} — ${auditModal.custNama}`}
        endpoint={`${API.customerAuditTrail}?cust_no=${encodeURIComponent(auditModal.custNo)}&cust_account=${encodeURIComponent(auditModal.custAccount)}`}
      />
    </>
  )
}

