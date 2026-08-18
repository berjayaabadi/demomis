import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import ItemGrid, { cellInputCls } from '@/components/ui/item-grid'
import { cn } from '@/lib/utils'

// ─── Types ────────────────────────────────────────────────────────────────────

interface DetailItem {
  dterima_dorder?: number
  dterima_produk: number
  dterima_jumlah: number
  /** null/'' = baris dikosongi (di-skip); 0 = tidak diterima (Cancel); >0 = diterima */
  dterima_qty_received: number | null
  dterima_harga:  number
  dterima_keterangan: string
  batch_number: string
  exp_date: string
  produk_kode?:  string
  produk_nama?:  string
  satuan_nama?:  string
  gudang_kode?:  string
  gudang_nama?:  string
}

export interface ReceiveFromPoTarget {
  order_id:         string
  order_no:         string
  order_bu:         string
  order_keterangan?: string | null
  supplier_nama?:   string | null
  supplier_kode?:   string | null
  cabang_nama?:     string | null
  order_status?:    string | null
  order_status_acc?: string | null
}

// ─── Component ────────────────────────────────────────────────────────────────
// Modal "Generate Product Receipt" — versi Tambah Penerimaan Barang dengan PO
// sudah ter-pilih (dipanggil dari halaman Order Pembelian via dropdown Receive).

export default function ReceiveFromPoModal({ open, target, onClose, onSaved }: {
  open: boolean
  target: ReceiveFromPoTarget | null
  onClose: () => void
  onSaved: () => void
}) {
  const [formTgl,         setFormTgl]         = useState(new Date().toISOString().slice(0, 10))
  const [formSuratJalan,  setFormSuratJalan]  = useState('')
  const [formKeterangan,  setFormKeterangan]  = useState('')
  const [formItems,       setFormItems]       = useState<DetailItem[]>([])
  const [formSaving,      setFormSaving]      = useState(false)
  const [formLoading,     setFormLoading]     = useState(false)
  // Bulk fill Batch Number/Expired Date — HIDE sementara bersama UI & applyBulkToAll().
  // const [bulkBatch,       setBulkBatch]       = useState('')
  // const [bulkExpDate,     setBulkExpDate]     = useState('')
  const [confirmSave,     setConfirmSave]     = useState(false)

  // itemsEditable — dulu menggate toolbar bulk fill Batch/Expired (HIDE sementara di atas).
  // const itemsEditable = !!target

  useEffect(() => {
    if (!open || !target) return
    setFormTgl(new Date().toISOString().slice(0, 10))
    setFormSuratJalan('')
    setFormKeterangan(target.order_keterangan ?? '')
    setFormLoading(true)
    apiFetch<{ success: boolean; results: DetailItem[] }>(
      `${API.pbOrderItems}?order_id=${target.order_id}`
    ).then(res => {
      if (res.success && res.results.length > 0) {
        setFormItems(res.results.map(it => ({ ...it, dterima_qty_received: it.dterima_jumlah, batch_number: '', exp_date: '' })))
      } else setFormItems([])
    }).catch(() => setFormItems([]))
      .finally(() => setFormLoading(false))
  }, [open, target])

  function updateItem(idx: number, patch: Partial<DetailItem>) {
    setFormItems(prev => prev.map((it, i) => i === idx ? { ...it, ...patch } : it))
  }

  // applyBulkToAll() — HIDE sementara bersama UI bulk fill Batch Number/Expired
  // Date di atas. Dinonaktifkan (bukan dihapus) supaya gampang dikembalikan.
  // function applyBulkToAll() {
  //   setFormItems(prev => prev.map(it => ({
  //     ...it,
  //     batch_number: bulkBatch || it.batch_number,
  //     exp_date:     bulkExpDate || it.exp_date,
  //   })))
  // }

  // Baris terisi = qty_received bukan null (0 termasuk terisi -> tidak diterima/Cancel).
  function isFilled(it: DetailItem): boolean {
    return it.dterima_produk > 0 && it.dterima_qty_received !== null
  }

  function validateForm(): string | null {
    if (!formSuratJalan.trim()) return 'No. Surat Jalan wajib diisi.'
    if (formItems.filter(isFilled).length === 0) return 'Isi minimal satu Qty Received (kosongkan baris yang belum diterima).'
    return null
  }

  function handleClickSimpan() {
    const err = validateForm()
    if (err) { toast.error(err); return }
    setConfirmSave(true)
  }

  async function executeSave() {
    if (!target) return
    const validItems = formItems.filter(isFilled)
    const body = toFormBody({
      terima_order:       target.order_id,
      terima_cabang:      target.order_bu,
      terima_tanggal:     formTgl,
      terima_surat_jalan: formSuratJalan,
      terima_keterangan:  formKeterangan,
      details: JSON.stringify(validItems),
    })

    setFormSaving(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(
        API.pbCreate, { method: 'POST', body }
      )
      if (!res.success) { toast.error(res.message); return }
      toast.success(res.message)
      onSaved()
      onClose()
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan.')
    } finally { setFormSaving(false) }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={() => { if (!formSaving) onClose() }}
        title="Generate Product Receipt"
        width={1300} centered bodyPadding={false}
        footer={
          <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-gray-200">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={formSaving}>
              Keluar
            </Button>
            <Button size="sm" onClick={handleClickSimpan} disabled={formSaving || formLoading}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }>

        {formLoading ? (
          <div className="flex items-center justify-center h-40 text-gray-400">Memuat...</div>
        ) : (
          <div className="flex flex-col">
            {/* ── Header ringkas gaya D365 (No. PO : Supplier + status) ───── */}
            <div className="px-5 pt-4 pb-3 border-b border-gray-200" style={{ marginTop: '-8px' }}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-[17px] font-semibold text-gray-800 truncate">
                    {target?.order_no ?? '-'}
                    {(target?.supplier_kode || target?.supplier_nama) && (
                      <span className="text-gray-600 font-normal">
                        {' : '}
                        {target?.supplier_kode ? `${target.supplier_kode} - ` : ''}
                        {target?.supplier_nama ?? ''}
                      </span>
                    )}
                  </h3>
                  <p className="mt-0.5 text-[12px] text-gray-400 truncate">
                    {target?.cabang_nama ?? '-'}
                  </p>
                  <p className="mt-1 text-[12px] text-gray-500 truncate">
                    <span className="text-gray-400">Keterangan PO:</span> {formKeterangan || '-'}
                  </p>
                </div>
                <div className="flex items-center gap-6 flex-shrink-0 pt-0.5">
                  {target?.order_status && (
                    <span className="text-[13px] text-gray-700">{target.order_status}</span>
                  )}
                  {target?.order_status_acc && (
                    <span className="text-[13px] text-gray-700">{target.order_status_acc}</span>
                  )}
                </div>
              </div>
            </div>

            {/* ── Input penerimaan: Tanggal + Surat Jalan ─────────────────── */}
            <div className="px-5 pt-4 pb-3 grid grid-cols-2 gap-4 border-b border-gray-200">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal Terima <span className="text-red-500">*</span></label>
                <input type="date" value={formTgl}
                  onChange={e => setFormTgl(e.target.value)}
                  className="w-full h-8 border border-gray-300 rounded px-2 text-sm text-gray-700 focus:outline-none focus:border-brand-400" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">No. Surat Jalan <span className="text-red-500">*</span></label>
                <Input value={formSuratJalan}
                  onChange={e => setFormSuratJalan(e.target.value)} placeholder="No. surat jalan..." className="h-8" />
              </div>
            </div>

            {/* ── Detail items ───────────────────────────────────────────── */}
            <div className="px-5 py-3">
              {/* Bulk fill Batch Number/Expired Date — HIDE sementara. */}
              <ItemGrid.Toolbar title="Item Produk" editable={false} />

              {formItems.length === 0 ? (
                <p className="py-4 text-center text-[12px] border border-dashed rounded-lg border-gray-200 text-gray-400">
                  Tidak ada item tersisa untuk diterima pada PO ini.
                </p>
              ) : (
                <ItemGrid.Root>
                  <div className="overflow-x-auto">
                    <div style={{ minWidth: 1100 }}>
                      <ItemGrid.Table
                        gridCols="28px 2.5fr 100px 120px 90px 100px 100px"
                        maxHeight={320}
                        header={
                          <>
                            <ItemGrid.Th />
                            <ItemGrid.Th>Produk</ItemGrid.Th>
                            <ItemGrid.Th>Satuan</ItemGrid.Th>
                            <ItemGrid.Th>Warehouse</ItemGrid.Th>
                            <ItemGrid.Th align="right">Order Qty</ItemGrid.Th>
                            <ItemGrid.Th align="right">Qty Received</ItemGrid.Th>
                            <ItemGrid.Th align="right">Harga</ItemGrid.Th>
                            {/* Kolom Batch Number/Expired Date — HIDE sementara. */}
                          </>
                        }
                      >
                        {formItems.map((item, idx) => (
                          <ItemGrid.Row key={idx} gridCols="28px 2.5fr 100px 120px 90px 100px 100px">
                            <ItemGrid.Cell align="right" className="text-[11px] text-gray-400 justify-center select-none">{idx + 1}</ItemGrid.Cell>
                            <ItemGrid.Cell>
                              {item.produk_nama ?? '-'}<span className="ml-1 text-gray-400 text-xs">{item.produk_kode}</span>
                            </ItemGrid.Cell>
                            <ItemGrid.Cell className="text-gray-700">{item.satuan_nama ?? '-'}</ItemGrid.Cell>
                            <ItemGrid.Cell className="text-gray-700">{item.gudang_nama ?? '-'}</ItemGrid.Cell>
                            <ItemGrid.Cell align="right" className="text-gray-700">{item.dterima_jumlah}</ItemGrid.Cell>
                            <input type="number" min={0} step="any"
                              placeholder="kosong = skip"
                              className={cn(cellInputCls, 'border-r border-gray-300 text-right')}
                              value={item.dterima_qty_received ?? ''}
                              onChange={e => {
                                const v = e.target.value
                                updateItem(idx, { dterima_qty_received: v === '' ? null : (parseFloat(v) || 0) })
                              }} />
                            <ItemGrid.Cell align="right" className="text-gray-700">
                              {Number(item.dterima_harga).toLocaleString('id-ID')}
                            </ItemGrid.Cell>
                            {/* Input Batch Number/Expired Date — HIDE sementara (batch_number/exp_date tetap terkirim kosong ke backend). */}
                          </ItemGrid.Row>
                        ))}
                      </ItemGrid.Table>
                    </div>
                  </div>
                </ItemGrid.Root>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmSave}
        title="Simpan Penerimaan Barang"
        message="Data akan langsung diposting ke stok, buku besar, dan status Order Beli. Lanjutkan?"
        confirmText="Simpan"
        onConfirm={() => { setConfirmSave(false); executeSave() }}
        onClose={() => setConfirmSave(false)} />
    </>
  )
}
