import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { Calculator, RefreshCcw } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import ItemGrid, { cellInputCls } from '@/components/ui/item-grid'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface GenerateInvoiceTarget {
  order_id:   string
  order_no:   string
  order_bu:   string
}

interface OrderInfo {
  order_id:            string
  order_no:            string
  order_bu:            string
  order_supplier:      string
  supplier_nama:       string | null
  supplier_kode:       string | null
  supplier_npwp:       string | null
  supplier_akun_hutang:string | null
  supplier_syarat_bayar:string | null
}

interface ReceiptLine {
  dterima_id:     string
  dterima_produk: string
  dterima_dorder: string | null
  dterima_satuan: string | null
  dterima_jumlah: string
  dterima_harga:  string
  dterima_diskon: string | null
  dterima_tax:    string
  dterima_total:  string
  terima_no:      string
  produk_kode:    string | null
  produk_nama:    string | null
  dorder_gudang:  string | null
  dorder_harga:   string | null   // harga GROSS PO (sebelum diskon %)
  qty_remaining:  number
}

type MatchStatus = 'unchecked' | 'matched' | 'variance'

// Editable line state
interface LineState {
  receipt_line_id: string
  po_line_id:      string
  produk_id:       string
  produk_kode:     string
  produk_nama:     string
  receipt_no:      string
  satuan:          string
  gudang:          string
  qty:             string
  harga:           number         // editable — untuk price variance
  harga_receipt:   number         // baseline dari receipt
  diskon:          number         // diskon PO (dari penerimaan, proporsional sisa qty)
  ppn:             number
  matchStatus:     MatchStatus    // hasil "Update Match Status" — reset ke 'unchecked' saat harga diedit
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtRp(n: number): string {
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10)
}

function addDays(base: string, days: number): string {
  const d = new Date(base)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function GenerateInvoiceModal({ open, target, onClose, onSaved }: {
  open: boolean
  target: GenerateInvoiceTarget | null
  onClose: () => void
  onSaved?: () => void
}) {
  const [orderInfo, setOrderInfo] = useState<OrderInfo | null>(null)
  // Semua baris penerimaan (dari seluruh PRV yang belum di-invoice penuh) selalu
  // ikut sekaligus — tidak ada lagi opsi pilih sebagian PRV.
  const [lines,     setLines]     = useState<LineState[]>([])
  const [hargaFocused, setHargaFocused] = useState<Set<number>>(new Set())
  const [loading,   setLoading]   = useState(false)
  const [saving,    setSaving]    = useState(false)
  const [confirmSave, setConfirmSave] = useState(false)
  const [showTotals,  setShowTotals]  = useState(false)

  // Header form
  const [vendorRef,   setVendorRef]   = useState('')
  const [tanggal,     setTanggal]     = useState(todayStr())
  const [postingDate, setPostingDate] = useState(todayStr())
  const [dueDate,     setDueDate]     = useState('')
  const [keterangan,  setKeterangan]  = useState('')
  const [fakturPrefix,setFakturPrefix]= useState('010.')
  const [fakturNo,    setFakturNo]    = useState('')
  const [fakturDate,  setFakturDate]  = useState('')

  const load = useCallback(async (orderId: string) => {
    setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; order: OrderInfo; results: ReceiptLine[]; message?: string }>(
        `${API.purchaseInvoiceReceiptLines}?order_id=${encodeURIComponent(orderId)}`
      )
      if (!res.success) { toast.error(res.message ?? 'Gagal memuat data.'); setLines([]); return }
      setOrderInfo(res.order)
      setLines(res.results.map(r => ({
        receipt_line_id: r.dterima_id,
        po_line_id:      r.dterima_dorder ?? '',
        produk_id:       r.dterima_produk,
        produk_kode:     r.produk_kode ?? '',
        produk_nama:     r.produk_nama ?? '',
        receipt_no:      r.terima_no,
        satuan:          r.dterima_satuan ?? '',
        gudang:          r.dorder_gudang ?? '',
        qty:             String(r.qty_remaining),
        harga:           Number(r.dterima_harga),
        harga_receipt:   Number(r.dterima_harga),
        // Diskon PO = (harga GROSS PO - harga NET receipt) * qty. Diskon % PO
        // sudah dibakukan ke dterima_harga (net) saat penerimaan — dterima_diskon
        // selalu 0 — jadi nilai diskon dihitung dari selisih harga.
        diskon:          Number((Math.max(0, Number(r.dorder_harga ?? 0) - Number(r.dterima_harga)) * r.qty_remaining).toFixed(2)),
        // PPN proporsional terhadap sisa qty yang di-invoice
        ppn:             r.qty_remaining > 0 && Number(r.dterima_jumlah) > 0
          ? Number((Number(r.dterima_tax) * r.qty_remaining / Number(r.dterima_jumlah)).toFixed(2))
          : 0,
        matchStatus:     'unchecked' as MatchStatus,
      })))
      // default due date dari payment terms supplier
      const terms = parseInt(res.order.supplier_syarat_bayar ?? '', 10)
      setDueDate(Number.isFinite(terms) && terms > 0 ? addDays(todayStr(), terms) : addDays(todayStr(), 14))
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal memuat data.')
      setLines([])
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (!open || !target) return
    setVendorRef(''); setKeterangan(''); setFakturNo(''); setFakturDate('')
    setTanggal(todayStr()); setPostingDate(todayStr())
    setOrderInfo(null); setLines([])
    load(target.order_id)
  }, [open, target, load])

  // Totals — dari seluruh baris (semua PRV tersisa selalu ikut).
  // DPP = qty*harga — harga (dterima_harga) SUDAH NET setelah diskon % PO.
  // Diskon di sini hanya INFORMASI (selisih gross PO vs net receipt) utk kolom
  // tampilan & pasangan jurnal clearing net-nol — TIDAK mengurangi DPP lagi.
  const totalDpp    = lines.reduce((s, l) => s + (parseFloat(l.qty) || 0) * l.harga, 0)
  const totalDiskon = lines.reduce((s, l) => s + l.diskon, 0)
  const totalPpn = lines.reduce((s, l) => s + l.ppn, 0)
  const grandTotal = totalDpp + totalPpn

  // Ringkasan match status keseluruhan — dipakai untuk badge toolbar.
  const matchSummary: MatchStatus =
    lines.length === 0 || lines.some(l => l.matchStatus === 'unchecked') ? 'unchecked'
    : lines.some(l => l.matchStatus === 'variance') ? 'variance'
    : 'matched'

  function updateMatchStatus() {
    setLines(prev => prev.map(l => ({
      ...l,
      matchStatus: Math.abs(l.harga - l.harga_receipt) > 0.004 ? 'variance' : 'matched',
    })))
  }

  function updateLineHarga(idx: number, harga: number) {
    setLines(prev => prev.map((l, i) => i === idx ? { ...l, harga, matchStatus: 'unchecked' } : l))
  }

  const canPostInvoice = lines.length > 0 && matchSummary === 'matched'

  function handleClickSave() {
    if (!vendorRef.trim()) { toast.error('Number wajib diisi.'); return }
    if (lines.length === 0) { toast.error('Tidak ada baris penerimaan untuk di-invoice.'); return }
    if (lines.some(l => (parseFloat(l.qty) || 0) <= 0)) { toast.error('Qty setiap baris harus lebih dari 0.'); return }
    if (matchSummary !== 'matched') { toast.error('Semua baris harus berstatus Matched. Klik Update match status terlebih dahulu.'); return }
    setConfirmSave(true)
  }

  async function executeSave() {
    if (!target) return
    setConfirmSave(false)
    setSaving(true)
    try {
      const payload = toFormBody({
        order_id:      target.order_id,
        cabang:        target.order_bu,
        vendor_ref:    vendorRef,
        tanggal,
        posting_date:  postingDate,
        due_date:      dueDate,
        keterangan,
        faktur_pajak:  fakturNo,
        faktur_prefix: fakturPrefix,
        faktur_date:   fakturDate,
        lines: JSON.stringify(lines.map(l => ({
          receipt_line_id: l.receipt_line_id,
          po_line_id:      l.po_line_id,
          produk_id:       l.produk_id,
          satuan:          l.satuan,
          gudang:          l.gudang,
          qty:             parseFloat(l.qty) || 0,
          harga:           l.harga,
          harga_receipt:   l.harga_receipt,
          diskon:          l.diskon,
          ppn:             l.ppn,
        }))),
      })
      const res = await apiFetch<{ success: boolean; message: string; pinv_no?: string }>(
        API.purchaseInvoiceCreate, { method: 'POST', body: payload }
      )
      if (!res.success) { toast.error(res.message); return }
      toast.success(res.message)
      onSaved?.()
      onClose()
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan invoice.')
    } finally { setSaving(false) }
  }

  const labelCls = 'block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1'
  const inputCls = 'w-full h-8 border border-gray-300 rounded px-2 text-[13px] text-gray-700 focus:outline-none focus:border-brand-400'

  return (
    <>
      <Modal
        open={open}
        onClose={() => { if (!saving) onClose() }}
        title={`Generate Invoice — ${target?.order_no ?? ''}`}
        width={1300} centered bodyPadding={false}
        footer={
          <div className="flex items-center justify-between w-full">
            <div className="text-[12px] text-gray-500">
              DPP <strong className="text-gray-700">Rp {fmtRp(totalDpp)}</strong>
              {totalDiskon > 0 && <>{' · '}Diskon <strong className="text-amber-600">Rp {fmtRp(totalDiskon)}</strong></>}
              {' · '}PPN <strong className="text-gray-700">Rp {fmtRp(totalPpn)}</strong>
              {' · '}Total <strong className="text-gray-800">Rp {fmtRp(grandTotal)}</strong>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Keluar</Button>
              <Button size="sm" onClick={handleClickSave} disabled={saving || loading || !canPostInvoice}
                title={!canPostInvoice ? 'Semua baris harus berstatus Matched — klik Update match status terlebih dahulu' : undefined}>
                {saving ? 'Menyimpan...' : 'Post Invoice'}
              </Button>
            </div>
          </div>
        }
      >
        {loading ? (
          <div className="flex items-center justify-center h-40 text-gray-400">Memuat...</div>
        ) : (
          <div className="flex flex-col">
            {/* ── Header ringkas gaya D365 (Vendor + No. PO + NPWP) ── */}
            <div className="px-5 pt-4 pb-3 border-b border-gray-200" style={{ marginTop: '-10px' }}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-[17px] font-semibold text-gray-800 truncate">
                    {orderInfo?.supplier_nama ?? '-'}
                    {orderInfo?.supplier_kode && (
                      <span className="text-gray-600 font-normal"> ({orderInfo.supplier_kode})</span>
                    )}
                  </h3>
                  <p className="mt-0.5 text-[12px] text-gray-400 truncate">
                    {target?.order_no ?? '-'}
                    {orderInfo?.supplier_npwp ? ` · NPWP ${orderInfo.supplier_npwp}` : ''}
                  </p>
                </div>

                {/* ── Toolbar: Update match status / Totals — grup menyatu seperti Action/Receive/Invoice ── */}
                <div className="flex items-stretch self-center rounded-lg border border-gray-300 divide-x divide-gray-300 bg-white flex-shrink-0">
                  <button type="button" onClick={updateMatchStatus} disabled={lines.length === 0}
                    className="flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium text-gray-900 hover:bg-gray-100 transition-colors disabled:text-gray-300 disabled:cursor-not-allowed rounded-l-[7px]">
                    <RefreshCcw className="w-3.5 h-3.5" />
                    Update match status
                    {matchSummary !== 'unchecked' && (
                      <span className={cn(
                        'ml-1 text-[10px] font-semibold px-1.5 py-0.5 rounded',
                        matchSummary === 'matched' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
                      )}>
                        {matchSummary === 'matched' ? 'Matched' : 'Variance'}
                      </span>
                    )}
                  </button>
                  <button type="button" onClick={() => setShowTotals(true)} disabled={lines.length === 0}
                    className="flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium text-gray-900 hover:bg-gray-100 transition-colors disabled:text-gray-300 disabled:cursor-not-allowed rounded-r-[7px]">
                    <Calculator className="w-3.5 h-3.5" />
                    Totals
                  </button>
                </div>
              </div>
            </div>

            {/* ── Vendor invoice header (input) ── */}
            <div className="px-5 pt-4 pb-4 border-b border-gray-200">
              <div className="grid grid-cols-4 gap-x-6 gap-y-3">
                {/* Invoice identification + dates */}
                <div>
                  <label className={labelCls}>Number <span className="text-red-500">*</span></label>
                  <input className={inputCls} value={vendorRef} onChange={e => setVendorRef(e.target.value)} placeholder="Invoice dari vendor..." />
                </div>
                <div>
                  <label className={labelCls}>Invoice Date</label>
                  <input type="date" className={inputCls} value={tanggal} onChange={e => setTanggal(e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Posting Date</label>
                  <input type="date" className={inputCls} value={postingDate} onChange={e => setPostingDate(e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Due Date</label>
                  <input type="date" className={inputCls} value={dueDate} onChange={e => setDueDate(e.target.value)} />
                </div>

                {/* Pajak */}
                <div>
                  <label className={labelCls}>Faktur Pajak Prefix</label>
                  <input className={inputCls} value={fakturPrefix} onChange={e => setFakturPrefix(e.target.value)} placeholder="010." />
                </div>
                <div>
                  <label className={labelCls}>Faktur Pajak No.</label>
                  <input className={inputCls} value={fakturNo} onChange={e => setFakturNo(e.target.value)} placeholder="Nomor faktur pajak..." />
                </div>
                <div>
                  <label className={labelCls}>Tanggal Faktur Pajak</label>
                  <input type="date" className={inputCls} value={fakturDate} onChange={e => setFakturDate(e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Keterangan</label>
                  <input className={inputCls} value={keterangan} onChange={e => setKeterangan(e.target.value)} placeholder="Keterangan (opsional)..." />
                </div>
              </div>
            </div>

            {/* ── Lines ── */}
            <div className="px-5 py-3">
              <ItemGrid.Toolbar title="Lines" editable={false} />

              {lines.length === 0 ? (
                <p className="py-6 text-center text-[12px] border border-dashed rounded-lg border-gray-200 text-gray-400">
                  Tidak ada baris penerimaan yang belum di-invoice untuk PO ini.
                </p>
              ) : (
                <ItemGrid.Root>
                  <div className="overflow-x-auto">
                    <div style={{ minWidth: 1300 }}>
                      <ItemGrid.Table
                        gridCols="130px 110px 2fr 70px 90px 120px 110px 110px 130px 90px 100px"
                        maxHeight={320}
                        header={
                          <>
                            <ItemGrid.Th>No. PRV</ItemGrid.Th>
                            <ItemGrid.Th>Item</ItemGrid.Th>
                            <ItemGrid.Th>Nama</ItemGrid.Th>
                            <ItemGrid.Th>Satuan</ItemGrid.Th>
                            <ItemGrid.Th align="right">Qty</ItemGrid.Th>
                            <ItemGrid.Th align="right">Harga</ItemGrid.Th>
                            <ItemGrid.Th align="right">Diskon</ItemGrid.Th>
                            <ItemGrid.Th align="right">PPN</ItemGrid.Th>
                            <ItemGrid.Th align="right">Line net</ItemGrid.Th>
                            <ItemGrid.Th>Gudang</ItemGrid.Th>
                            <ItemGrid.Th>Match</ItemGrid.Th>
                          </>
                        }
                      >
                        {lines.map((l, idx) => {
                          const net = (parseFloat(l.qty) || 0) * l.harga + l.ppn
                          const isHargaFocused = hargaFocused.has(idx)
                          return (
                            <ItemGrid.Row key={l.receipt_line_id} gridCols="130px 110px 2fr 70px 90px 120px 110px 110px 130px 90px 100px">
                              <ItemGrid.Cell className="font-mono text-brand-600 whitespace-nowrap">{l.receipt_no}</ItemGrid.Cell>
                              <ItemGrid.Cell className="font-mono text-gray-600">{l.produk_kode}</ItemGrid.Cell>
                              <ItemGrid.Cell>
                                <span className="truncate block" title={l.produk_nama}>{l.produk_nama}</span>
                              </ItemGrid.Cell>
                              <ItemGrid.Cell>{l.satuan}</ItemGrid.Cell>
                              <ItemGrid.Cell align="right">{l.qty}</ItemGrid.Cell>
                              <input
                                type={isHargaFocused ? 'number' : 'text'}
                                min={0} step="any"
                                className={cn(cellInputCls, 'border-r border-gray-300 text-right font-google-sans')}
                                value={isHargaFocused ? l.harga : new Intl.NumberFormat('id-ID').format(l.harga)}
                                onFocus={() => setHargaFocused(s => { const n = new Set(s); n.add(idx); return n })}
                                onBlur={() => setHargaFocused(s => { const n = new Set(s); n.delete(idx); return n })}
                                onChange={e => updateLineHarga(idx, parseFloat(e.target.value) || 0)} />
                              <ItemGrid.Cell align="right" className={l.diskon > 0 ? 'text-amber-600' : undefined}>
                                {l.diskon > 0 ? fmtRp(l.diskon) : '-'}
                              </ItemGrid.Cell>
                              <ItemGrid.Cell align="right">{fmtRp(l.ppn)}</ItemGrid.Cell>
                              <ItemGrid.Cell align="right" className="font-medium">{fmtRp(net)}</ItemGrid.Cell>
                              <ItemGrid.Cell>{l.gudang || '-'}</ItemGrid.Cell>
                              <ItemGrid.Cell>
                                {l.matchStatus === 'unchecked' ? (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">Belum dicek</span>
                                ) : l.matchStatus === 'matched' ? (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-green-100 text-green-700">Matched</span>
                                ) : (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">Variance</span>
                                )}
                              </ItemGrid.Cell>
                            </ItemGrid.Row>
                          )
                        })}
                      </ItemGrid.Table>
                    </div>
                  </div>
                </ItemGrid.Root>
              )}
              <p className="mt-2 text-[11px] text-gray-400">
                Seluruh baris penerimaan (PRV) yang belum di-invoice untuk PO ini otomatis dimasukkan.
                Harga dapat dikoreksi bila berbeda dari invoice vendor — klik <span className="font-medium text-gray-600">Update match status</span> untuk
                membandingkan ulang terhadap harga penerimaan. Hutang (AP) tidak dikredit ulang karena sudah dicatat saat penerimaan barang.
              </p>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmSave}
        title="Post Vendor Invoice"
        message={`Invoice akan diposting dengan total Rp ${fmtRp(grandTotal)}. Lanjutkan?`}
        confirmText="Post Invoice"
        loading={saving}
        onConfirm={executeSave}
        onClose={() => setConfirmSave(false)}
      />

      {/* ── Totals & Tax Invoice ─────────────────────────────────────────────── */}
      <Modal
        open={showTotals}
        onClose={() => setShowTotals(false)}
        title="Totals & Tax Invoice"
        width={480} centered
        footer={<Button variant="ghost" onClick={() => setShowTotals(false)}>Tutup</Button>}>
        <div className="space-y-5 px-5 py-4">
          {/* Totals */}
          <div>
            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-2">Totals</p>
            <div className="border border-gray-200 rounded-lg divide-y divide-gray-100 text-[13px]">
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-gray-500">DPP (Dasar Pengenaan Pajak)</span>
                <span className="font-mono text-gray-700">Rp {fmtRp(totalDpp)}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-gray-500">Diskon PO</span>
                <span className="font-mono text-amber-600">Rp {fmtRp(totalDiskon)}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-gray-500">PPN</span>
                <span className="font-mono text-gray-700">Rp {fmtRp(totalPpn)}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 bg-gray-50/60">
                <span className="font-semibold text-gray-700">Total Invoice</span>
                <span className="font-mono font-semibold text-gray-900">Rp {fmtRp(grandTotal)}</span>
              </div>
            </div>
            <p className="mt-1.5 text-[11px] text-gray-400">
              Diskon % PO sudah dibakukan ke harga (DPP sudah net) — baris Diskon PO bersifat informasi.
            </p>
          </div>

          {/* Tax Invoice */}
          <div>
            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-2">Tax Invoice (Faktur Pajak)</p>
            <div className="border border-gray-200 rounded-lg divide-y divide-gray-100 text-[13px]">
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-gray-500">No. Faktur Pajak</span>
                <span className="font-mono text-gray-700">{(fakturPrefix || '') + (fakturNo || '—')}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-gray-500">Tanggal Faktur</span>
                <span className="text-gray-700">{fakturDate || '—'}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-gray-500">DPP</span>
                <span className="font-mono text-gray-700">Rp {fmtRp(totalDpp)}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-gray-500">PPN (VAT In)</span>
                <span className="font-mono text-gray-700">Rp {fmtRp(totalPpn)}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2">
                <span className="text-gray-500">Tarif efektif</span>
                <span className="text-gray-700">{totalDpp > 0 ? ((totalPpn / totalDpp) * 100).toFixed(2) : '0'}%</span>
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </>
  )
}
