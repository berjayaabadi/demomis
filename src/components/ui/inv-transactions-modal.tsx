import { useState, useCallback, useEffect } from 'react'
import { Search, RefreshCw } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import Modal from '@/components/ui/modal'
import { formatDate } from '@/lib/date'

interface TrxRow {
  tanggal:     string
  reference:   string
  number:      string
  produk_kode: string
  produk_nama: string
  receipt:     number | null
  issue:       number | null
  qty:         number
  unit:        string | null
  cost_amount: number
  warehouse:   string | null
  lot_id:      string | null
  keterangan:  string | null
}

interface ApiListResponse { success: boolean; message?: string; total: number; results: TrxRow[] }

interface Props {
  open: boolean
  onClose: () => void
  produkId: string
  produkNama: string
}

function fmtNum(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

function defaultDateRange(): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` }
}

/**
 * Reusable "Inv. Transactions" modal — shows raw inventory_movement_history
 * rows (ledger-style: Financial date, Reference, Number, Receipt, Issue,
 * Quantity, Unit, Cost amount, Warehouse, Lot ID) for a single product.
 * Trigger from any module's row context menu / action by passing produkId.
 */
export default function InvTransactionsModal({ open, onClose, produkId, produkNama }: Props) {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const initRange = defaultDateRange()
  const [dateFrom, setDateFrom] = useState(initRange.from)
  const [dateTo, setDateTo]     = useState(initRange.to)

  const [data, setData]   = useState<TrxRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const limit = 20

  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const runSearch = useCallback(async (pg: number) => {
    if (!dateFrom || !dateTo) { setError('Tanggal dari & sampai wajib diisi.'); return }
    if (dateFrom > dateTo) { setError('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    if (!selectedCabang || !produkId) return

    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = {
        date_from: dateFrom, date_to: dateTo, cabang: selectedCabang, produk_id: produkId,
        start: String((pg - 1) * limit), limit: String(limit),
      }
      const r = await apiFetch<ApiListResponse>(API.inventoryTransactionList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat laporan.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0); setPage(pg) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setData([]); setTotal(0)
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang, produkId])

  // Re-run whenever the modal opens for a (possibly new) product, once cabang is resolved.
  useEffect(() => {
    if (open && selectedCabang && produkId) runSearch(1)
    if (!open) { setData([]); setTotal(0); setPage(1); setError(null) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedCabang, produkId])

  const totalQty  = data.reduce((s, r) => s + Number(r.qty || 0), 0)
  const totalCost = data.reduce((s, r) => s + Number(r.cost_amount || 0), 0)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Inv. Transactions"
      subtitle={produkNama}
      width="95vw"
      centered
      zoom={0.8}
      maxHeight="122vh"
    >
      <div className="flex flex-col h-[112vh]">
        <div className="flex items-center gap-2 px-5 py-3 border-b border-gray-200 flex-shrink-0">
          <span className="text-[12px] text-gray-500 whitespace-nowrap">Dari</span>
          <div className="w-[150px]">
            <DatePicker value={dateFrom} onChange={setDateFrom} placeholder="dd-mm-yyyy" />
          </div>
          <span className="text-[12px] text-gray-500 whitespace-nowrap">s/d</span>
          <div className="w-[150px]">
            <DatePicker value={dateTo} onChange={setDateTo} placeholder="dd-mm-yyyy" />
          </div>

          <div className="w-px h-5 bg-gray-200 mx-1" />

          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={setSelectedCabang}
          />

          <div className="w-px h-5 bg-gray-200 mx-1" />

          <Button size="sm" icon={<Search className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={() => runSearch(1)} disabled={loading}>
            {loading ? 'Mencari...' : 'Cari'}
          </Button>
          <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={() => runSearch(1)}>
            Refresh
          </Button>

          <div className="flex-1" />
          <span className="text-[12px] text-gray-500 whitespace-nowrap">
            Periode: <span className="font-medium text-gray-700">{formatDate(dateFrom)} - {formatDate(dateTo)}</span>
          </span>
        </div>

        <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0 px-5 py-3">
          <DataTable<TrxRow>
            className="border border-gray-200 rounded-lg"
            rowHeight={TABLE_ROW_HEIGHT}
            fontSize={TABLE_FONT_SIZE}
            loading={loading}
            error={error}
            data={data}
            rowKey={(r, i) => `${r.number}_${r.warehouse}_${i}`}
            emptyMessage="Tidak ada transaksi inventory untuk produk ini pada periode ini."
            columns={[
              { key: 'tanggal', header: 'Financial Date', className: 'w-[100px]', cell: (r) => <span className="text-gray-700">{formatDate(r.tanggal)}</span> },
              { key: 'reference', header: 'Reference', className: 'w-[130px]', cell: (r) => <span className="text-gray-700">{r.reference}</span> },
              { key: 'number', header: 'Number', className: 'w-[150px]', cell: (r) => <span className="font-mono text-gray-700">{r.number}</span> },
              { key: 'receipt', header: 'Receipt', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-emerald-600">{r.receipt != null ? fmtNum(r.receipt) : '-'}</span> },
              { key: 'issue', header: 'Issue', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-red-500">{r.issue != null ? fmtNum(r.issue) : '-'}</span> },
              { key: 'qty', header: 'Quantity', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.qty)}</span> },
              { key: 'unit', header: 'Unit', className: 'w-[80px]', cell: (r) => <span className="text-gray-600">{r.unit || '-'}</span> },
              { key: 'cost_amount', header: 'Cost Amount', className: 'w-[140px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-gray-900">{fmtNum(r.cost_amount)}</span> },
              { key: 'warehouse', header: 'Warehouse', className: 'w-[100px]', cell: (r) => <span className="font-mono text-gray-600">{r.warehouse || '-'}</span> },
              { key: 'lot_id', header: 'Lot ID', className: 'w-[160px]', cell: (r) => <span className="font-mono text-[12px] text-gray-500">{r.lot_id || '-'}</span> },
              { key: 'keterangan', header: 'Keterangan', className: 'w-[220px]', cell: (r) => <span className="text-gray-500 text-[12px]">{r.keterangan || '-'}</span> },
            ]}
          />
          {total > 0 && (
            <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={(p) => runSearch(p)} />
          )}
        </div>

        {data.length > 0 && (
          <div className="flex items-center justify-end gap-6 px-5 py-2.5 border-t border-gray-200 bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
            <span>Baris di halaman ini: <span className="font-medium text-gray-800">{data.length}</span></span>
            <span>Total Quantity: <span className="font-medium text-gray-800 font-mono">{fmtNum(totalQty)}</span></span>
            <span>Total Cost Amount: <span className="font-semibold text-gray-900 font-mono">{fmtNum(totalCost)}</span></span>
          </div>
        )}
      </div>
    </Modal>
  )
}
