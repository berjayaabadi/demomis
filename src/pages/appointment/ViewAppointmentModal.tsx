import { useState, useEffect } from 'react'
import type React from 'react'
import { RefreshCw } from 'lucide-react'
import Modal from '@/components/ui/modal'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import { Button } from '@/components/ui/button'
import { AddonButton } from '@/components/ui/addon-button'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'

interface AppRow {
  cust_nama: string
  bur_custaccount: string
  rawat_kode: string
  rawat_nama: string
  app_time: string
  app_status: string
  app_catatan: string
}

interface Props {
  open: boolean
  onClose: () => void
  resourceId: string
  resourceName: string
  date: string   // YYYY-MM-DD
}

const statusStyle = (s: string): React.CSSProperties => {
  switch (s) {
    case 'Reservasi':          return { backgroundColor: '#cccccc', borderColor: '#aaaaaa', color: '#111' }
    case 'Confirmed':          return { backgroundColor: '#0074D9', borderColor: '#005bb5', color: '#fff' }
    case 'Datang':
    case 'Selesai':            return { backgroundColor: '#01FF70', borderColor: '#00cc55', color: '#111' }
    case 'Jadwal Ulang':       return { backgroundColor: '#FFDC00', borderColor: '#ccaf00', color: '#111' }
    case 'Tidak Datang':
    case 'Batal: Sakit':
    case 'Batal: Keluar Kota':
    case 'Batal: No Feedback':
    case 'Batal: Salah Input': return { backgroundColor: '#FF4136', borderColor: '#cc2d23', color: '#fff' }
    default:                   return { backgroundColor: '#b2f7b2', borderColor: '#7dd87d', color: '#111' }
  }
}

const fmtTime = (t?: string) => t ? t.slice(0, 5) : '-'

export default function ViewAppointmentModal({ open, onClose, resourceId, resourceName, date }: Props) {
  const [allRows,     setAllRows]     = useState<AppRow[]>([])
  const [rows,        setRows]        = useState<AppRow[]>([])
  const [loading,     setLoading]     = useState(false)
  const [error,       setError]       = useState<string | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [search,      setSearch]      = useState('')

  useEffect(() => {
    if (!open || !resourceId || !date) return
    setSearchInput('')
    setSearch('')
    fetchData()
  }, [open, resourceId, date])

  async function fetchData() {
    setLoading(true)
    setError(null)
    setAllRows([])
    setRows([])
    try {
      const res = await apiFetch<{ success: boolean; data: AppRow[]; total: number }>(API.getAppointments, {
        method: 'POST',
        body: toFormBody({ resource: resourceId, date }),
      })
      if (!res.success) { setError('Gagal memuat data'); return }
      setAllRows(res.data ?? [])
      setRows(res.data ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }

  function applySearch(q: string) {
    if (!q.trim()) { setRows(allRows); return }
    const lq = q.toLowerCase()
    setRows(allRows.filter((r) =>
      r.cust_nama?.toLowerCase().includes(lq) ||
      r.bur_custaccount?.toLowerCase().includes(lq) ||
      r.app_status?.toLowerCase().includes(lq) ||
      r.rawat_nama?.toLowerCase().includes(lq)
    ))
  }

  function handleSearch() {
    setSearch(searchInput)
    applySearch(searchInput)
  }

  function handleReset() {
    setSearchInput('')
    setSearch('')
    setRows(allRows)
  }

  const columns: DataTableColumn<AppRow>[] = [
    {
      key: 'app_status',
      header: 'Status',
      sortable: true,
      nowrap: true,
      cell: (r) => (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border"
          style={statusStyle(r.app_status)}>
          {r.app_status || '-'}
        </span>
      ),
    },
    {
      key: 'app_time',
      header: 'Time',
      sortable: true,
      nowrap: true,
      cell: (r) => fmtTime(r.app_time),
    },
    {
      key: 'bur_custaccount',
      header: 'Account',
      sortable: true,
      nowrap: true,
    },
    {
      key: 'cust_nama',
      header: 'Nama',
      sortable: true,
      cell: (r) => <span className="font-medium">{r.cust_nama || '-'}</span>,
    },
    {
      key: 'rawat_nama',
      header: 'Treatment',
      sortable: true,
      cell: (r) => (
        <>
          <span className="font-mono text-gray-400 mr-1 text-xs">{r.rawat_kode}</span>
          {r.rawat_nama || '-'}
        </>
      ),
    },
    {
      key: 'app_catatan',
      header: 'Catatan',
      sortable: false,
      cell: (r) => (
        <span title={r.app_catatan} className="block truncate max-w-[180px]">
          {r.app_catatan || '-'}
        </span>
      ),
    },
  ]

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Appointments — ${resourceName.toUpperCase()}`}
      subtitle={formatDate(date)}
      width={860}
      centered
      zoom={1}
      maxHeight="80vh"
      footer={
        <Button variant="outline" onClick={onClose}>
          Tutup
        </Button>
      }
    >
      <div className="flex flex-col min-h-0 px-4 py-3" style={{ minHeight: 260, zoom: "90%" }}>

        {/* Toolbar */}
        <div className="flex items-center gap-2 px-3 py-2 bg-gray-50 border-x border-t border-gray-300 rounded-t-lg flex-shrink-0">
          <label className="text-theme-sm text-gray-600 flex items-center gap-2">
            <span>Cari:</span>
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="Nama, account, status, treatment..."
              className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[220px]"
            />
          </label>
          <AddonButton onClick={handleReset} icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}>
            Reset
          </AddonButton>
        </div>

        {/* Table */}
        <DataTable
          columns={columns}
          data={rows}
          rowKey={(_, i) => i}
          loading={loading}
          error={error ?? undefined}
          emptyMessage={search ? `Tidak ada hasil untuk "${search}"` : 'Tidak ada appointment pada tanggal ini'}
          stickyHeader={false}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
        />

        {/* Footer */}
        <div className="flex items-center justify-end bg-gray-50 border border-t-0 border-gray-200 rounded-b-lg px-3 py-1.5 text-theme-sm text-gray-500 flex-shrink-0" style={{ zoom: '85%' }}>
          {!loading && rows.length > 0 && <span>{rows.length} appointment</span>}
        </div>
      </div>
    </Modal>
  )
}
