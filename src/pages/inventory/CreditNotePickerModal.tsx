import { useState, useEffect, useMemo } from 'react'
import { toast } from 'sonner'
import { API, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import ItemGrid from '@/components/ui/item-grid'
import { formatDate } from '@/lib/date'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CreditNoteLine {
  pil_id:          string
  pil_produk:      string
  pil_produk_kode: string | null
  pil_produk_nama: string | null
  pil_satuan:      string | null
  pil_gudang:      string | null
  pil_qty:         number
  qty_returned:    number
  qty_remaining:   number
  pil_harga:       number
  pil_diskon:      number
  pil_ppn:         number
  pil_total:       number
}

export interface CreditNoteInvoice {
  pinv_id:         string
  pinv_no:         string
  pinv_vendor_ref: string | null
  pinv_tanggal:    string
  pinv_total:      number
  pinv_order:      string | null
  pinv_cabang:     string
  pinv_jurnal_ref: string | null
  order_no:        string | null
  supplier_kode:   string | null
  supplier_nama:   string | null
  lines:           CreditNoteLine[]
}

/** Baris yang dikembalikan ke pemanggil untuk diisikan ke grid Item Produk PO. */
export interface CreditNotePickedLine {
  ref_invoice:  string
  ref_line:     string
  invoice_no:   string
  produk_id:    string
  produk_kode:  string
  produk_nama:  string
  satuan:       string
  gudang:       string
  qty:          number
  harga:        number
  diskon:       number
  /** PPN proporsional terhadap qty yang diretur (dari pil_ppn baris invoice asal). */
  ppn:          number
}

const HEADER_COLS = '36px 150px 130px 1.6fr 130px 110px 130px'
const LINE_COLS   = '36px 70px 120px 1.8fr 110px 90px 90px 120px 130px'

function fmtRp(n: number): string {
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// ─── Component ────────────────────────────────────────────────────────────────
// Picker invoice + baris untuk Credit Note (retur pembelian), meniru layout AX
// "HEADERS / LINES": pilih invoice di atas, centang baris item di bawah.
// Hanya invoice Posted milik vendor terpilih yang masih punya sisa qty.

export default function CreditNotePickerModal({ open, supplierId, supplierNama, cabang, onClose, onPick }: {
  open: boolean
  supplierId: string
  supplierNama?: string
  cabang: string
  onClose: () => void
  onPick: (lines: CreditNotePickedLine[]) => void
}) {
  const [invoices, setInvoices] = useState<CreditNoteInvoice[]>([])
  const [loading, setLoading]   = useState(false)
  // Invoice (header) yang dicentang — bisa lebih dari satu.
  const [checkedInv, setCheckedInv] = useState<Set<string>>(new Set())
  // Baris yang dicentang, key = pil_id.
  const [checkedLines, setCheckedLines] = useState<Set<string>>(new Set())
  // Qty retur per baris (default = qty_remaining, bisa dikurangi user).
  const [qtyByLine, setQtyByLine] = useState<Record<string, number>>({})

  useEffect(() => {
    if (!open) return
    setCheckedInv(new Set()); setCheckedLines(new Set()); setQtyByLine({})
    if (!supplierId) { setInvoices([]); return }
    setLoading(true)
    apiFetch<{ success: boolean; results: CreditNoteInvoice[]; message?: string }>(
      `${API.purchaseInvoiceCreditNoteCandidates}?supplier=${encodeURIComponent(supplierId)}&cabang=${encodeURIComponent(cabang)}`
    ).then((r) => {
      if (!r.success) { toast.error(r.message ?? 'Gagal memuat invoice.'); setInvoices([]); return }
      setInvoices(r.results ?? [])
    }).catch(() => { toast.error('Gagal memuat invoice.'); setInvoices([]) })
      .finally(() => setLoading(false))
  }, [open, supplierId, cabang])

  // Baris yang ditampilkan di panel LINES = milik invoice yang dicentang.
  const visibleLines = useMemo(() => {
    const out: { inv: CreditNoteInvoice; line: CreditNoteLine }[] = []
    for (const inv of invoices) {
      if (!checkedInv.has(inv.pinv_id)) continue
      for (const line of inv.lines) out.push({ inv, line })
    }
    return out
  }, [invoices, checkedInv])

  function toggleInvoice(inv: CreditNoteInvoice) {
    setCheckedInv((prev) => {
      const next = new Set(prev)
      if (next.has(inv.pinv_id)) {
        next.delete(inv.pinv_id)
        // Lepas juga centang baris milik invoice ini.
        setCheckedLines((cl) => {
          const n = new Set(cl)
          inv.lines.forEach((l) => n.delete(l.pil_id))
          return n
        })
      } else {
        next.add(inv.pinv_id)
      }
      return next
    })
  }

  function toggleLine(line: CreditNoteLine) {
    setCheckedLines((prev) => {
      const next = new Set(prev)
      if (next.has(line.pil_id)) next.delete(line.pil_id)
      else {
        next.add(line.pil_id)
        // Default qty retur = seluruh sisa.
        setQtyByLine((q) => (q[line.pil_id] != null ? q : { ...q, [line.pil_id]: line.qty_remaining }))
      }
      return next
    })
  }

  function setQty(pilId: string, val: number, max: number) {
    const clamped = Math.max(0, Math.min(val, max))
    setQtyByLine((q) => ({ ...q, [pilId]: clamped }))
  }

  function handleOk() {
    const picked: CreditNotePickedLine[] = []
    for (const { inv, line } of visibleLines) {
      if (!checkedLines.has(line.pil_id)) continue
      const qty = qtyByLine[line.pil_id] ?? line.qty_remaining
      if (qty <= 0) continue
      // PPN proporsional terhadap qty yang diretur (baris invoice bisa diretur sebagian).
      const ppn = line.pil_qty > 0 ? (line.pil_ppn * qty) / line.pil_qty : 0
      picked.push({
        ref_invoice: inv.pinv_id,
        ref_line:    line.pil_id,
        invoice_no:  inv.pinv_no,
        produk_id:   line.pil_produk,
        produk_kode: line.pil_produk_kode ?? '',
        produk_nama: line.pil_produk_nama ?? '',
        satuan:      line.pil_satuan ?? '',
        gudang:      line.pil_gudang ?? '',
        qty,
        harga:       line.pil_harga,
        diskon:      line.pil_diskon,
        ppn,
      })
    }
    if (picked.length === 0) { toast.error('Centang minimal satu baris item dengan qty lebih dari 0.'); return }
    onPick(picked)
    onClose()
  }

  const okDisabled = checkedInv.size === 0 || checkedLines.size === 0

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pilih Invoice untuk Credit Note"
      width={1250} centered bodyPadding={false}
      footer={
        <div className="flex items-center justify-between w-full px-5 py-3">
          <span className="text-[12px] text-gray-500">
            {supplierNama ? <>Vendor: <span className="font-medium text-gray-700">{supplierNama}</span></> : null}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={handleOk} disabled={okDisabled}
              title={okDisabled ? 'Centang invoice pada HEADERS lalu centang baris pada LINES' : undefined}>
              OK
            </Button>
          </div>
        </div>
      }
    >
      {loading ? (
        <div className="flex items-center justify-center h-40 text-gray-400">Memuat...</div>
      ) : (
        <div className="flex flex-col px-5 py-4 gap-4">
          {/* ── HEADERS: daftar invoice ── */}
          <div>
            <ItemGrid.Toolbar title="Headers" editable={false} />
            {invoices.length === 0 ? (
              <p className="py-6 text-center text-[12px] border border-dashed rounded-lg border-gray-200 text-gray-400">
                Tidak ada invoice yang bisa di-Credit Note untuk vendor ini.
              </p>
            ) : (
              <ItemGrid.Root>
                <div className="overflow-x-auto">
                  <div style={{ minWidth: 900 }}>
                    <ItemGrid.Table
                      gridCols={HEADER_COLS}
                      maxHeight={220}
                      header={
                        <>
                          <ItemGrid.Th />
                          <ItemGrid.Th>Purchase order</ItemGrid.Th>
                          <ItemGrid.Th>Vendor account</ItemGrid.Th>
                          <ItemGrid.Th>Name</ItemGrid.Th>
                          <ItemGrid.Th>Invoice</ItemGrid.Th>
                          <ItemGrid.Th>Date</ItemGrid.Th>
                          <ItemGrid.Th align="right">Invoice amount</ItemGrid.Th>
                        </>
                      }
                    >
                      {invoices.map((inv) => (
                        <ItemGrid.Row key={inv.pinv_id} gridCols={HEADER_COLS}
                          selected={checkedInv.has(inv.pinv_id)}
                          onSelect={() => toggleInvoice(inv)}>
                          <ItemGrid.Cell className="justify-center" onMouseDown={(e) => e.stopPropagation()}>
                            <input type="checkbox" checked={checkedInv.has(inv.pinv_id)}
                              onChange={() => toggleInvoice(inv)}
                              className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600 focus:ring-brand-400 cursor-pointer" />
                          </ItemGrid.Cell>
                          <ItemGrid.Cell className="font-mono text-brand-600 whitespace-nowrap">{inv.order_no ?? '-'}</ItemGrid.Cell>
                          <ItemGrid.Cell className="font-mono text-gray-600">{inv.supplier_kode ?? '-'}</ItemGrid.Cell>
                          <ItemGrid.Cell>
                            <span className="truncate block" title={inv.supplier_nama ?? ''}>{inv.supplier_nama ?? '-'}</span>
                          </ItemGrid.Cell>
                          <ItemGrid.Cell className="font-mono text-gray-700 whitespace-nowrap">{inv.pinv_vendor_ref || inv.pinv_no}</ItemGrid.Cell>
                          <ItemGrid.Cell className="whitespace-nowrap">{formatDate(inv.pinv_tanggal)}</ItemGrid.Cell>
                          <ItemGrid.Cell align="right" className="font-mono">{fmtRp(inv.pinv_total)}</ItemGrid.Cell>
                        </ItemGrid.Row>
                      ))}
                    </ItemGrid.Table>
                  </div>
                </div>
              </ItemGrid.Root>
            )}
          </div>

          {/* ── LINES: item dari invoice yang dicentang ── */}
          <div>
            <ItemGrid.Toolbar title="Lines" editable={false} />
            {checkedInv.size === 0 ? (
              <p className="py-6 text-center text-[12px] border border-dashed rounded-lg border-gray-200 text-gray-400">
                Centang invoice pada tabel Headers untuk menampilkan item-nya.
              </p>
            ) : (
              <ItemGrid.Root>
                <div className="overflow-x-auto">
                  <div style={{ minWidth: 980 }}>
                    <ItemGrid.Table
                      gridCols={LINE_COLS}
                      maxHeight={240}
                      header={
                        <>
                          <ItemGrid.Th />
                          <ItemGrid.Th>Line</ItemGrid.Th>
                          <ItemGrid.Th>Item</ItemGrid.Th>
                          <ItemGrid.Th>Description</ItemGrid.Th>
                          <ItemGrid.Th>Warehouse</ItemGrid.Th>
                          <ItemGrid.Th align="right">Sisa</ItemGrid.Th>
                          <ItemGrid.Th align="right">Qty retur</ItemGrid.Th>
                          <ItemGrid.Th>Unit</ItemGrid.Th>
                          <ItemGrid.Th align="right">Unit price</ItemGrid.Th>
                        </>
                      }
                    >
                      {visibleLines.map(({ inv, line }, i) => {
                        const isChecked = checkedLines.has(line.pil_id)
                        return (
                          <ItemGrid.Row key={line.pil_id} gridCols={LINE_COLS}
                            selected={isChecked}
                            onSelect={() => toggleLine(line)}>
                            <ItemGrid.Cell className="justify-center" onMouseDown={(e) => e.stopPropagation()}>
                              <input type="checkbox" checked={isChecked}
                                onChange={() => toggleLine(line)}
                                className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600 focus:ring-brand-400 cursor-pointer" />
                            </ItemGrid.Cell>
                            <ItemGrid.Cell align="right" className="text-gray-400">{(i + 1) * 10}</ItemGrid.Cell>
                            <ItemGrid.Cell className="font-mono text-brand-600">{line.pil_produk_kode ?? '-'}</ItemGrid.Cell>
                            <ItemGrid.Cell>
                              <span className="truncate block" title={line.pil_produk_nama ?? ''}>
                                {line.pil_produk_nama ?? '-'}
                                <span className="ml-1.5 text-[11px] text-gray-400">({inv.pinv_no})</span>
                              </span>
                            </ItemGrid.Cell>
                            <ItemGrid.Cell>{line.pil_gudang || '-'}</ItemGrid.Cell>
                            <ItemGrid.Cell align="right" className="tabular-nums">
                              {line.qty_remaining}
                              {line.qty_returned > 0 && (
                                <span className="ml-1 text-[11px] text-amber-600" title={`Sudah diretur ${line.qty_returned}`}>*</span>
                              )}
                            </ItemGrid.Cell>
                            <input type="number" min={0} max={line.qty_remaining} step="any"
                              disabled={!isChecked}
                              value={qtyByLine[line.pil_id] ?? line.qty_remaining}
                              onMouseDown={(e) => e.stopPropagation()}
                              onChange={(e) => setQty(line.pil_id, parseFloat(e.target.value) || 0, line.qty_remaining)}
                              className={cn(
                                'h-7 w-full bg-transparent px-2 text-[13px] text-right text-gray-700 border-r border-gray-300',
                                'focus:outline-none focus:ring-1 focus:ring-inset focus:ring-brand-400 focus:bg-white',
                                'disabled:text-gray-300 disabled:cursor-not-allowed',
                              )} />
                            <ItemGrid.Cell>{line.pil_satuan || '-'}</ItemGrid.Cell>
                            <ItemGrid.Cell align="right" className="font-mono">{fmtRp(line.pil_harga)}</ItemGrid.Cell>
                          </ItemGrid.Row>
                        )
                      })}
                    </ItemGrid.Table>
                  </div>
                </div>
              </ItemGrid.Root>
            )}
            <p className="mt-2 text-[11px] text-gray-400">
              Tanda <span className="text-amber-600">*</span> menandai baris yang sudah pernah diretur sebagian — kolom Sisa menunjukkan qty yang masih boleh di-Credit Note.
              Qty retur bisa dikurangi bila hanya sebagian item yang dibatalkan.
            </p>
          </div>
        </div>
      )}
    </Modal>
  )
}
