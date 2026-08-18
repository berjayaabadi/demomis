import { useState, useCallback, useEffect } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Unlock } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { usePermissions } from '@/context/PermissionContext'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { formatDate, formatDateTime } from '@/lib/date'

interface ReservationRow {
  resv_id:         number
  resv_modul:      string
  resv_ref:        string
  resv_ref_line:   string | null
  resv_qty:        number
  resv_created_at: string | null
  resv_created_by: string | null
}

interface OnOrderRow {
  order_no:         string
  order_tanggal:    string | null
  supplier_nama:    string | null
  dorder_jumlah:    number
  dorder_status:    string
  dorder_received:  number
  dorder_remaining: number
}

interface ApiResponse {
  success: boolean
  message?: string
  reservations: ReservationRow[]
  on_order: OnOrderRow[]
}

interface Props {
  open: boolean
  onClose: () => void
  produkId: string
  produkNama: string
  gudang: string
  gudangNama?: string | null
  cabang: string
}

function fmtNum(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

const MODUL_LABEL: Record<string, string> = {
  PickingList:        'Picking List',
  InventoryTransfer:  'Transfer',
  InventoryJournal:   'Movement',
  BomJournal:         'BOM Journal',
}

/**
 * Drill-down dari kolom Reserved / On Order di On-Hand — menjawab "stok ini
 * ditahan/dipesan oleh dokumen apa" supaya angka Reserved/Ordered bisa
 * ditelusuri, bukan cuma angka mentah yang memicu pertanyaan baru.
 */
export default function StockReservationModal({ open, onClose, produkId, produkNama, gudang, gudangNama, cabang }: Props) {
  const { canDo } = usePermissions()
  const canRelease = canDo('/inventory/on-hand', 'D')

  const [reservations, setReservations] = useState<ReservationRow[]>([])
  const [onOrder, setOnOrder]           = useState<OnOrderRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [releaseTarget, setReleaseTarget]   = useState<ReservationRow | null>(null)
  const [releaseLoading, setReleaseLoading] = useState(false)

  const runSearch = useCallback(async () => {
    if (!produkId || !gudang || !cabang) return
    setLoading(true); setError(null)
    try {
      const r = await apiFetch<ApiResponse>(API.stokReservationDetail, {
        method: 'POST',
        body: toFormBody({ produk_id: produkId, gudang, cabang }),
      })
      if (!r.success) { setError(r.message || 'Gagal memuat data.'); setReservations([]); setOnOrder([]) }
      else { setReservations(r.reservations ?? []); setOnOrder(r.on_order ?? []) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setReservations([]); setOnOrder([])
    } finally { setLoading(false) }
  }, [produkId, gudang, cabang])

  useEffect(() => {
    if (open) runSearch()
    if (!open) { setReservations([]); setOnOrder([]); setError(null); setReleaseTarget(null) }
  }, [open, runSearch])

  async function confirmRelease() {
    if (!releaseTarget) return
    setReleaseLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; message?: string }>(API.stokReleaseReservation, {
        method: 'POST',
        body: toFormBody({ resv_id: String(releaseTarget.resv_id) }),
      })
      if (!r.success) { toast.error(r.message || 'Gagal melepas reservasi.'); return }
      toast.success('Reservasi dilepas. Stok sudah bisa dipakai transaksi lain.')
      setReleaseTarget(null)
      runSearch()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setReleaseLoading(false) }
  }

  const totalReserved = reservations.reduce((s, r) => s + Number(r.resv_qty || 0), 0)
  const totalOrdered   = onOrder.reduce((s, r) => s + Number(r.dorder_remaining || 0), 0)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Reserved / On Order — Trace"
      subtitle={`${produkNama} · ${gudangNama || gudang}`}
      width="900px"
      centered
      zoom={0.9}
      maxHeight="90vh"
      headerActions={
        <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={runSearch}>
          Refresh
        </Button>
      }
    >
      <div className="flex flex-col max-h-[80vh] overflow-y-auto px-5 py-4 gap-5">
        {error && (
          <p className="text-[12px] text-red-500 bg-red-50 border border-red-100 rounded px-3 py-2">{error}</p>
        )}

        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[13px] font-semibold text-gray-800">
              Reserved <span className="text-orange-600">({fmtNum(totalReserved)})</span>
            </h3>
            <span className="text-[11px] text-gray-400">Dokumen yang sedang menahan stok fisik ini</span>
          </div>
          <DataTable<ReservationRow>
            className="border border-gray-200 rounded-lg"
            rowHeight={TABLE_ROW_HEIGHT}
            fontSize={TABLE_FONT_SIZE}
            loading={loading}
            data={reservations}
            rowKey={(r) => r.resv_id}
            emptyMessage="Tidak ada reservasi aktif untuk produk & gudang ini."
            columns={[
              { key: 'resv_modul', header: 'Modul', className: 'w-[120px]', cell: (r) => <span className="text-gray-700 font-medium">{MODUL_LABEL[r.resv_modul] || r.resv_modul}</span> },
              { key: 'resv_ref', header: 'No. Dokumen', className: 'w-[150px]', cell: (r) => <span className="font-mono text-brand-600">{r.resv_ref}</span> },
              { key: 'resv_qty', header: 'Qty Ditahan', className: 'w-[95px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-orange-600">{fmtNum(r.resv_qty)}</span> },
              { key: 'resv_created_by', header: 'Oleh', className: 'w-[110px]', cell: (r) => <span className="text-gray-600">{r.resv_created_by || '-'}</span> },
              { key: 'resv_created_at', header: 'Sejak', className: 'w-[135px]', cell: (r) => <span className="text-gray-400 text-[12px]">{formatDateTime(r.resv_created_at)}</span> },
              {
                key: 'release', header: '', className: 'w-[90px]', align: 'right',
                cell: (r) => canRelease ? (
                  <button
                    type="button"
                    onClick={() => setReleaseTarget(r)}
                    className="inline-flex items-center gap-1 text-[11px] text-red-500 hover:text-red-600 hover:underline"
                    title="Lepas paksa reservasi ini — stok jadi tersedia lagi untuk transaksi lain"
                  >
                    <Unlock className="w-3 h-3" /> Release
                  </button>
                ) : null,
              },
            ]}
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[13px] font-semibold text-gray-800">
              On Order <span className="text-blue-600">({fmtNum(totalOrdered)})</span>
            </h3>
            <span className="text-[11px] text-gray-400">PO belum diterima penuh untuk gudang ini</span>
          </div>
          <DataTable<OnOrderRow>
            className="border border-gray-200 rounded-lg"
            rowHeight={TABLE_ROW_HEIGHT}
            fontSize={TABLE_FONT_SIZE}
            loading={loading}
            data={onOrder}
            rowKey={(r, i) => `${r.order_no}_${i}`}
            emptyMessage="Tidak ada PO terbuka untuk produk & gudang ini."
            columns={[
              { key: 'order_no', header: 'No. PO', className: 'w-[140px]', cell: (r) => <span className="font-mono text-brand-600">{r.order_no}</span> },
              { key: 'order_tanggal', header: 'Tanggal', className: 'w-[100px]', cell: (r) => <span className="text-gray-700">{formatDate(r.order_tanggal)}</span> },
              { key: 'supplier_nama', header: 'Supplier', cell: (r) => <span className="text-gray-700">{r.supplier_nama || '-'}</span> },
              { key: 'dorder_jumlah', header: 'Qty PO', className: 'w-[90px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.dorder_jumlah)}</span> },
              { key: 'dorder_received', header: 'Diterima', className: 'w-[90px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-emerald-600">{fmtNum(r.dorder_received)}</span> },
              { key: 'dorder_remaining', header: 'Sisa', className: 'w-[90px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-medium text-blue-600">{fmtNum(r.dorder_remaining)}</span> },
              { key: 'dorder_status', header: 'Status', className: 'w-[110px]', cell: (r) => <span className="text-gray-600 text-[12px]">{r.dorder_status}</span> },
            ]}
          />
        </div>
      </div>

      <ConfirmDialog
        open={!!releaseTarget}
        onClose={() => setReleaseTarget(null)}
        onConfirm={confirmRelease}
        loading={releaseLoading}
        variant="danger"
        title="Lepas Reservasi?"
        confirmText="Ya, Lepas"
        message={
          releaseTarget && (
            <>
              Reservasi <strong>{fmtNum(releaseTarget.resv_qty)}</strong> dari{' '}
              <strong>{MODUL_LABEL[releaseTarget.resv_modul] || releaseTarget.resv_modul} {releaseTarget.resv_ref}</strong> akan
              dilepas paksa. Stok fisik akan langsung tersedia untuk transaksi lain.
              <br /><br />
              Dokumen sumbernya <strong>tidak</strong> ikut berubah — kalau dokumen itu
              disimpan ulang, reservasinya bisa terbentuk lagi. Gunakan ini hanya untuk
              dokumen draft yang sudah tidak akan dilanjutkan/dihapus.
            </>
          )
        }
      />
    </Modal>
  )
}
