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
  dorder_ppn_value?: number // NEGATIF — proporsional dari invoice asal
  dorder_gudang: string
  dorder_status?: string
  produk_kode?:  string
  produk_nama?:  string
}

export interface InvoiceCreditNoteTarget {
  order_id: string
  order_no: string
  order_bu: string
  supplier_nama?: string | null
  supplier_kode?: string | null
}

function fmtRp(n: number | string): string {
  return Number(n).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const GRID_COLS = '80px 2.2fr 1fr 80px 110px 100px 110px'

// ─── Component ────────────────────────────────────────────────────────────────
// "Invoice CN" — tidak ada form isian kompleks seperti Generate Invoice biasa
// (No. Invoice vendor, tanggal, faktur pajak, dsb tidak relevan untuk CN).
// Cukup tampilkan ringkasan (total + detail item) lalu konfirmasi. Nomor,
// jurnal pembalik, dan settlement ke invoice asal semua otomatis di backend.

export default function InvoiceCreditNoteModal({ open, target, onClose, onSaved }: {
  open: boolean
  target: InvoiceCreditNoteTarget | null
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
        // Baris yang sudah di-Receive tapi belum di-Invoice.
        setLines((r.details ?? []).filter((d) => d.dorder_status === 'Received'))
      })
      .catch(() => { toast.error('Gagal memuat detail Credit Note.'); setLines([]) })
      .finally(() => setLoading(false))
  }, [open, target])

  const totalDpp = lines.reduce((s, l) => s + Math.abs(Number(l.dorder_total)), 0)
  // PPN proporsional dari invoice asal (dihitung di picker CN saat baris dipilih).
  const totalTax = lines.reduce((s, l) => s + Math.abs(Number(l.dorder_ppn_value ?? 0)), 0)
  const grandTotal = totalDpp + totalTax

  async function executePost() {
    if (!target) return
    setSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.purchaseInvoiceCreateCreditNoteInvoice,
        { method: 'POST', body: toFormBody({ order_id: target.order_id }) }
      )
      if (!r.success) { toast.error(r.message); return }
      toast.success(r.message)
      onSaved()
      onClose()
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal memposting Credit Note Invoice.')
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
        title="Invoice Credit Note"
        width={900} centered bodyPadding={false}
        footer={
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <div className="text-[12px] text-gray-500 whitespace-nowrap">
              DPP <strong className="text-red-600 font-mono">{fmtRp(totalDpp)}</strong>
              {' · '}Tax <strong className="text-gray-700 font-mono">{fmtRp(totalTax)}</strong>
              {' · '}Total <strong className="text-red-600 font-mono">{fmtRp(grandTotal)}</strong>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Keluar</Button>
              <Button size="sm" onClick={() => setConfirmOpen(true)} disabled={saving || loading || lines.length === 0}>
                {saving ? 'Memproses...' : 'Post Invoice'}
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
              <p className="mt-2 text-[12px] text-gray-500">
                Nomor invoice, jurnal pembalik, dan pengurangan tagihan invoice asal akan diposting otomatis. Tidak perlu isian tambahan.
              </p>
            </div>

            <div className="px-5 py-3">
              {lines.length === 0 ? (
                <p className="py-6 text-center text-[12px] border border-dashed rounded-lg border-gray-200 text-gray-400">
                  Tidak ada baris Credit Note yang siap di-Invoice. Pastikan sudah di-Receive terlebih dahulu.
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
                        <ItemGrid.Th align="right">PPN</ItemGrid.Th>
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
                        <ItemGrid.Cell align="right" className="text-red-600 font-mono">{fmtRp(l.dorder_ppn_value ?? 0)}</ItemGrid.Cell>
                        <ItemGrid.Cell align="right" className="text-red-600 font-mono">{fmtRp(Number(l.dorder_total) + Number(l.dorder_ppn_value ?? 0))}</ItemGrid.Cell>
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
        title="Post Credit Note Invoice"
        message={`Invoice CN akan diposting dengan total Rp ${fmtRp(grandTotal)}, mengurangi tagihan (AP) ke vendor secara otomatis. Lanjutkan?`}
        confirmText="Post Invoice"
        variant="danger"
        loading={saving}
        onConfirm={executePost}
        onClose={() => setConfirmOpen(false)}
      />
    </>
  )
}
