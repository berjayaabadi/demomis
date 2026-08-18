import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import ItemGrid from '@/components/ui/item-grid'

// ─── Types ────────────────────────────────────────────────────────────────────

interface CnLine {
  dorder_id:     string
  dorder_produk: number
  dorder_satuan: string
  dorder_jumlah: number   // NEGATIF
  dorder_harga:  number
  dorder_total:  number   // NEGATIF
  dorder_gudang: string
  dorder_status?: string
  produk_kode?:  string
  produk_nama?:  string
}

export interface ReceiveCreditNoteTarget {
  order_id: string
  order_no: string
  order_bu: string
  supplier_nama?: string | null
  supplier_kode?: string | null
  cabang_nama?:   string | null
}

function fmtRp(n: number | string): string {
  return Number(n).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const GRID_COLS = '80px 2.5fr 1fr 90px 120px 120px'

// ─── Component ────────────────────────────────────────────────────────────────
// Receive untuk Credit Note (PO order_type Returned Order). Jauh lebih sederhana
// dari Generate Product Receipt biasa — tidak ada input qty/batch/expired/No.
// Surat Jalan (baris CN sudah final dari picker saat PO disimpan). Cukup
// tampilkan ringkasan baris (qty & total negatif) lalu konfirmasi.

export default function ReceiveCreditNoteModal({ open, target, onClose, onSaved }: {
  open: boolean
  target: ReceiveCreditNoteTarget | null
  onClose: () => void
  onSaved: () => void
}) {
  const [lines, setLines]     = useState<CnLine[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving]   = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    if (!open || !target) return
    setLoading(true)
    apiFetch<{ success: boolean; details: CnLine[] }>(`${API.orderBeliDetail}?order_id=${target.order_id}`)
      .then((r) => {
        if (!r.success) { toast.error('Gagal memuat detail Credit Note.'); setLines([]); return }
        // Hanya baris yang masih Open (belum di-Receive) yang relevan ditampilkan.
        setLines((r.details ?? []).filter((d) => !d.dorder_status || d.dorder_status === 'Open'))
      })
      .catch(() => { toast.error('Gagal memuat detail Credit Note.'); setLines([]) })
      .finally(() => setLoading(false))
  }, [open, target])

  const totalQty = lines.reduce((s, l) => s + Number(l.dorder_jumlah), 0)
  const totalRp  = lines.reduce((s, l) => s + Number(l.dorder_total), 0)

  async function executeReceive() {
    if (!target) return
    setSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.creditNoteReceiptCreate,
        { method: 'POST', body: toFormBody({ order_id: target.order_id, tanggal: new Date().toISOString().slice(0, 10) }) }
      )
      if (!r.success) { toast.error(r.message); return }
      toast.success(r.message)
      onSaved()
      onClose()
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal memproses Receive Credit Note.')
    } finally {
      setSaving(false)
      setConfirmOpen(false)
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={() => { if (!saving) onClose() }}
        title="Receive Credit Note"
        width={900} centered bodyPadding={false}
        footer={
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <span className="text-[12px] text-gray-500 whitespace-nowrap">
              Total: <strong className="text-red-600 font-mono">{fmtRp(totalRp)}</strong>
            </span>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Keluar</Button>
              <Button size="sm" onClick={() => setConfirmOpen(true)} disabled={saving || loading || lines.length === 0}>
                {saving ? 'Memproses...' : 'Receive'}
              </Button>
            </div>
          </div>
        }
      >
        {loading ? (
          <div className="flex items-center justify-center h-40 text-gray-400">Memuat...</div>
        ) : (
          <div className="flex flex-col">
            <div className="px-5 pt-4 pb-3 border-b border-gray-200" style={{ marginTop: '-8px' }}>
              <h3 className="text-[17px] font-semibold text-gray-800 truncate">
                {target?.order_no ?? '-'}
                {(target?.supplier_kode || target?.supplier_nama) && (
                  <span className="text-gray-600 font-normal">
                    {' : '}{target?.supplier_kode ? `${target.supplier_kode} - ` : ''}{target?.supplier_nama ?? ''}
                  </span>
                )}
              </h3>
              <p className="mt-0.5 text-[12px] text-gray-400 truncate">{target?.cabang_nama ?? '-'}</p>
              <p className="mt-2 text-[12px] text-gray-500">
                Barang berikut akan dikeluarkan dari stok (retur ke vendor). Tidak perlu No. Surat Jalan — proses ini membalik penerimaan yang sudah pernah dicatat.
              </p>
            </div>

            <div className="px-5 py-3">
              {lines.length === 0 ? (
                <p className="py-6 text-center text-[12px] border border-dashed rounded-lg border-gray-200 text-gray-400">
                  Tidak ada baris Credit Note yang perlu di-Receive.
                </p>
              ) : (
                <ItemGrid.Root>
                  <ItemGrid.Table
                    gridCols={GRID_COLS}
                    maxHeight={320}
                    header={
                      <>
                        <ItemGrid.Th>Item</ItemGrid.Th>
                        <ItemGrid.Th>Nama</ItemGrid.Th>
                        <ItemGrid.Th>Gudang</ItemGrid.Th>
                        <ItemGrid.Th align="right">Qty</ItemGrid.Th>
                        <ItemGrid.Th align="right">Harga</ItemGrid.Th>
                        <ItemGrid.Th align="right">Total</ItemGrid.Th>
                      </>
                    }
                  >
                    {lines.map((l) => (
                      <ItemGrid.Row key={l.dorder_id} gridCols={GRID_COLS}>
                        <ItemGrid.Cell className="font-mono text-brand-600">{l.produk_kode ?? '-'}</ItemGrid.Cell>
                        <ItemGrid.Cell>{l.produk_nama ?? '-'}</ItemGrid.Cell>
                        <ItemGrid.Cell>{l.dorder_gudang || '-'}</ItemGrid.Cell>
                        <ItemGrid.Cell align="right" className="text-red-600 font-mono">{l.dorder_jumlah}</ItemGrid.Cell>
                        <ItemGrid.Cell align="right" className="font-mono">{fmtRp(l.dorder_harga)}</ItemGrid.Cell>
                        <ItemGrid.Cell align="right" className="text-red-600 font-mono">{fmtRp(l.dorder_total)}</ItemGrid.Cell>
                      </ItemGrid.Row>
                    ))}
                  </ItemGrid.Table>
                </ItemGrid.Root>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        title="Receive Credit Note"
        message={`Stok akan berkurang sebesar ${Math.abs(totalQty)} unit (total Rp ${fmtRp(Math.abs(totalRp))}). Sistem akan memvalidasi ketersediaan stok terlebih dahulu — proses gagal bila stok sudah terlanjur terpakai. Lanjutkan?`}
        confirmText="Ya, Receive"
        variant="danger"
        loading={saving}
        onConfirm={executeReceive}
        onClose={() => setConfirmOpen(false)}
      />
    </>
  )
}
