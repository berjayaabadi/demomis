import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { ChevronRight, ChevronDown, BookOpen } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import type { ReceiveFromPoTarget } from '@/pages/inventory/ReceiveFromPoModal'

// ─── Types ────────────────────────────────────────────────────────────────────

interface ReceiptRow {
  receipt_id:          string
  receipt_no:           string
  receipt_no_sj:        string | null
  receipt_date:         string
  receipt_status:       string
  receipt_keterangan:   string | null
  receipt_cabang:       string
  receipt_createdby:    string | null
  receipt_createdon:    string | null
  order_no:             string | null
  supplier_nama:        string | null
  receipt_total_qty:    string | null
}

interface DetailItem {
  dterima_produk: number
  dterima_jumlah: number
  dterima_harga:  number
  dterima_total?: number
  qty_order?:     number
  qty_remaining?: number
  produk_kode?:  string
  produk_nama?:  string
  satuan_nama?:  string
  gudang_nama?:  string
  exp_date?:     string
}

interface AccountingRow {
  buku_akun_kode:  string
  akun_nama:       string | null
  buku_keterangan: string | null
  buku_debet:      string | number
  buku_kredit:     string | number
  buku_jenis:      string
}

// ─── Component ────────────────────────────────────────────────────────────────
// Modal "Receipt List" — daftar Penerimaan Barang untuk sebuah PO.
// Baris bisa di-expand untuk melihat item yang diterima. Aksi Correct & Cancel
// ada di toolbar, aktif hanya bila tepat satu baris (belum Batal) dicentang.

export default function ReceiptListModal({ open, orderId, orderNo, isCreditNote, orderStatus, initialExpandedReceiptId, onClose, onChanged, onCorrect, onExpandedChange }: {
  open: boolean
  orderId?: string | null
  orderNo?: string | null
  /** true bila PO induk order_type = Returned Order — pakai endpoint Credit Note Receipt (hanya Cancel, tanpa Correct). */
  isCreditNote?: boolean
  /** Status PO induk saat ini — dipakai utk blokir Cancel & Correct receipt (PO biasa maupun CN) bila PO sudah 'Invoiced'. */
  orderStatus?: string | null
  /** receipt_id yang harus langsung ter-expand saat modal dibuka (restore state, mis. setelah navigate(-1) dari InventoryDetailPage). */
  initialExpandedReceiptId?: string | null
  onClose: () => void
  onChanged?: () => void
  onCorrect?: (target: ReceiveFromPoTarget) => void
  /** Dipanggil tiap kali baris expand berubah — parent bisa simpan ke URL utk restore. */
  onExpandedChange?: (receiptId: string | null) => void
}) {
  const navigate = useNavigate()
  const [rows,    setRows]    = useState<ReceiptRow[]>([])
  const [total,   setTotal]   = useState(0)
  const [loading, setLoading] = useState(false)
  const [page,    setPage]    = useState(1)
  const [limit]   = useState(20)
  const [busy,    setBusy]    = useState(false)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [detailCache, setDetailCache] = useState<Record<string, DetailItem[]>>({})

  const [confirmCancel,  setConfirmCancel]  = useState(false)
  const [confirmCorrect, setConfirmCorrect] = useState(false)

  const [acctOpen, setAcctOpen]       = useState(false)
  const [acctRows, setAcctRows]       = useState<AccountingRow[]>([])
  const [acctVoucher, setAcctVoucher] = useState('')
  const [acctLoading, setAcctLoading] = useState(false)
  const [acctRingkas, setAcctRingkas] = useState(false)  // false = Penuh (4 baris), true = Ringkas (net per akun)

  const selectedRow = rows.find(r => r.receipt_id === selectedId) ?? null
  // Cancel & Correct tidak boleh lagi setelah PO-nya berstatus 'Invoiced' — berlaku
  // utk PO biasa maupun Credit Note (backend juga sudah menolak, tapi tombol harus
  // ikut disabled di UI supaya tidak menyesatkan/pengguna klik lalu ditolak server).
  const blockedByInvoiced = orderStatus === 'Invoiced'
  const canAct = selectedRow != null && selectedRow.receipt_status !== 'Batal' && !blockedByInvoiced
  // View Accounting boleh utk semua receipt yg dipilih (termasuk Batal, utk lihat jurnal reversal).
  const canView = selectedRow != null

  const loadList = useCallback(async (pg = page, lim = limit) => {
    setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; total: number; results: ReceiptRow[] }>(
        API.pbList,
        { method: 'POST', body: toFormBody({
          start: String((pg - 1) * lim),
          limit: String(lim),
          filter_order_id: orderId ? String(orderId) : '',
        }) }
      )
      if (res.success) { setRows(res.results); setTotal(res.total) }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal memuat data.')
    } finally { setLoading(false) }
  }, [page, limit, orderId])

  useEffect(() => {
    if (!open) return
    setPage(1)
    setSelectedId(null)
    // Restore baris expand dari parent (mis. balik dari InventoryDetailPage) —
    // kalau tidak ada, mulai dari tertutup spt biasa.
    setExpandedId(initialExpandedReceiptId ?? null)
    setDetailCache({})
    loadList(1, limit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderId])

  const loadDetailFor = useCallback(async (id: string) => {
    try {
      const res = await apiFetch<{ success: boolean; details: DetailItem[] }>(
        `${API.pbDetail}?receipt_id=${id}`
      )
      if (res.success) setDetailCache(prev => ({ ...prev, [id]: res.details }))
    } catch { /* ignore */ }
  }, [])

  // Baris expand hasil restore (bukan klik user) belum sempat trigger fetch
  // detail-nya di toggleExpand — muat di sini begitu expandedId ter-set.
  useEffect(() => {
    if (expandedId && !detailCache[expandedId]) loadDetailFor(expandedId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedId])

  async function toggleExpand(id: string) {
    if (expandedId === id) { setExpandedId(null); onExpandedChange?.(null); return }
    setExpandedId(id)
    onExpandedChange?.(id)
    if (!detailCache[id]) await loadDetailFor(id)
  }

  async function doCancel() {
    if (!selectedRow) return
    setBusy(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(
        isCreditNote ? API.creditNoteReceiptCancel : API.pbCancel,
        { method: 'POST', body: toFormBody({ receipt_id: selectedRow.receipt_id }) }
      )
      if (!res.success) { toast.error(res.message); return }
      toast.success(res.message)
      setSelectedId(null)
      loadList(page, limit)
      onChanged?.()
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal membatalkan.')
    } finally { setBusy(false); setConfirmCancel(false) }
  }

  // Correct tidak berlaku utk Credit Note Receipt (lihat toolbar — button
  // disembunyikan bila isCreditNote). CN cuma bisa Cancel penuh, tidak sebagian.
  async function doCorrect() {
    if (!selectedRow || isCreditNote) return
    setBusy(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string; order?: Record<string, unknown> }>(
        API.pbCorrect, { method: 'POST', body: toFormBody({ receipt_id: selectedRow.receipt_id }) }
      )
      if (!res.success) { toast.error(res.message); return }
      toast.success(res.message)
      loadList(page, limit)
      onChanged?.()
      const o = res.order
      if (o && onCorrect) {
        onCorrect({
          order_id:         String(o.order_id ?? ''),
          order_no:         String(o.order_no ?? ''),
          order_bu:         String(o.order_bu ?? ''),
          order_keterangan: (o.order_keterangan as string) ?? null,
          supplier_nama:    (o.supplier_nama as string) ?? null,
          supplier_kode:    (o.supplier_kode as string) ?? null,
          cabang_nama:      (o.cabang_nama as string) ?? null,
          order_status:     (o.order_status as string) ?? null,
          order_status_acc: (o.order_status_acc as string) ?? null,
        })
        onClose()
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengoreksi.')
    } finally { setBusy(false); setConfirmCorrect(false) }
  }

  async function openAccounting(ringkas: boolean) {
    if (!selectedRow) return
    setAcctRingkas(ringkas)
    setAcctOpen(true)
    setAcctRows([])
    setAcctVoucher(selectedRow.receipt_no)
    setAcctLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; voucher: string; rows: AccountingRow[] }>(
        `${API.pbAccounting}?receipt_id=${selectedRow.receipt_id}`, { cache: 'no-store' }
      )
      if (res.success) { setAcctRows(res.rows ?? []); setAcctVoucher(res.voucher ?? selectedRow.receipt_no) }
    } catch { /* ignore */ }
    finally { setAcctLoading(false) }
  }

  // Netted-per-account view (spt "Voucher" transactions D365): 1 baris per akun,
  // Amount in transaction currency bertanda (Dr positif / Cr negatif), Amount = |net|.
  // Dikelompokkan per buku_jenis (Goods Receipt vs Goods Receipt Reversal) supaya
  // penerimaan yang sudah di-Cancel/Correct tetap menampilkan KEDUA voucher (asli +
  // pembalik), bukan saling meniadakan jadi kosong.
  interface VoucherLineRow { akun_kode: string; akun_nama: string; keterangan: string; amountSigned: number; amount: number }
  interface VoucherGroup { jenis: string; rows: VoucherLineRow[] }
  const voucherGroups: VoucherGroup[] = (() => {
    const byJenis = new Map<string, Map<string, VoucherLineRow>>()
    for (const r of acctRows) {
      const net = Number(r.buku_debet) - Number(r.buku_kredit)
      // Grouping per (akun + posting type) spt layar Voucher D365 — 1 akun bisa
      // muncul beberapa baris kalau posting type-nya beda (mis. 1140100).
      const postingType = (r.buku_keterangan ?? '').split(' / ')[0] || (r.akun_nama ?? '-')
      const key = `${r.buku_akun_kode}|${postingType}`
      let map = byJenis.get(r.buku_jenis)
      if (!map) { map = new Map(); byJenis.set(r.buku_jenis, map) }
      const existing = map.get(key)
      if (existing) {
        existing.amountSigned += net
        existing.amount = Math.abs(existing.amountSigned)
      } else {
        map.set(key, {
          akun_kode: r.buku_akun_kode,
          akun_nama: r.akun_nama ?? '-',
          keterangan: postingType,
          amountSigned: net,
          amount: Math.abs(net),
        })
      }
    }
    // Received (spt AX): baris akun perantara net-0 (mis. 6060100 Inventory
    // Receipts) DISEMBUNYIKAN — hanya tampilkan dampak bersih (Inventory lawan
    // Accrued Purchases). Jadi voucher Goods Receipt = 2 baris.
    return Array.from(byJenis.entries()).map(([jenis, map]) => ({
      jenis,
      rows: Array.from(map.values()).filter(r => Math.abs(r.amountSigned) > 0.001),
    })).filter(g => g.rows.length > 0)
  })()

  const columns: import('@/components/ui/data-table').DataTableColumn<ReceiptRow>[] = [
    {
      key: 'sel', header: '', className: 'w-9 text-center',
      cell: r => (
        <input type="checkbox" className="rounded border-gray-300 align-middle"
          checked={selectedId === r.receipt_id}
          onChange={() => setSelectedId(selectedId === r.receipt_id ? null : r.receipt_id)}
          onClick={e => e.stopPropagation()} />
      ),
    },
    {
      key: 'exp', header: '', className: 'w-8 text-center',
      cell: r => (
        <button className="text-gray-400 hover:text-gray-700 align-middle"
          onClick={e => { e.stopPropagation(); toggleExpand(r.receipt_id) }}>
          {expandedId === r.receipt_id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
      ),
    },
    { key: 'receipt_no',      header: 'No. Receipt',  sortable: true,  cell: r => <span className="font-mono">{r.receipt_no}</span> },
    { key: 'receipt_date',    header: 'Tanggal',       sortable: true,  cell: r => formatDate(r.receipt_date) },
    { key: 'supplier_nama',   header: 'Supplier',      sortable: true,  cell: r => r.supplier_nama ?? '-' },
    { key: 'receipt_no_sj',   header: 'Surat Jalan',                    cell: r => r.receipt_no_sj ?? '-' },
    { key: 'receipt_total_qty', header: 'Total Qty',   align: 'right',  cell: r => r.receipt_total_qty ?? '0' },
    { key: 'receipt_createdby',  header: 'Dibuat',     cell: r => r.receipt_createdby ?? '-' },
  ]

  function renderExpanded(r: ReceiptRow) {
    const items = detailCache[r.receipt_id]
    if (!items) return <div className="px-6 py-3 text-[12px] text-gray-400">Memuat item…</div>
    if (items.length === 0) return <div className="px-6 py-3 text-[12px] text-gray-400">Tidak ada item.</div>
    return (
      <div className="px-6 py-2 bg-gray-50/60">
        <table className="w-full text-[12px] border-collapse">
          <thead>
            <tr className="text-gray-500 border-b border-gray-200">
              <th className="px-3 py-1.5 text-left w-8">#</th>
              <th className="px-3 py-1.5 text-left">Produk</th>
              <th className="px-3 py-1.5 text-left w-24">Satuan</th>
              <th className="px-3 py-1.5 text-left w-40 whitespace-nowrap">Gudang</th>
              <th className="px-3 py-1.5 text-right w-24">Qty Order</th>
              <th className="px-3 py-1.5 text-right w-24">Qty Terima</th>
              <th className="px-3 py-1.5 text-right w-28">Qty Remaining</th>
              <th className="px-3 py-1.5 text-left w-32">Exp. Date</th>
            </tr>
          </thead>
          <tbody>
            {items.map((d, i) => (
              <tr key={i} className="border-b border-gray-100 last:border-b-0">
                <td className="px-3 py-1.5 text-gray-400">{i + 1}</td>
                <td className="px-3 py-1.5">
                  {d.produk_nama ?? '-'}
                  {d.produk_kode && (
                    <button type="button"
                      onClick={() => navigate(`/inventory/detail?produk_id=${d.dterima_produk}&kode=${encodeURIComponent(d.produk_kode ?? '')}&nama=${encodeURIComponent(d.produk_nama ?? '')}&cabang=${encodeURIComponent(r.receipt_cabang)}`)}
                      className="ml-1 text-brand-600 font-medium hover:underline"
                      title="Lihat Inventory 360 (kartu average cost & on-hand)">
                      {d.produk_kode}
                    </button>
                  )}
                </td>
                <td className="px-3 py-1.5">{d.satuan_nama ?? '-'}</td>
                <td className="px-3 py-1.5 whitespace-nowrap">{d.gudang_nama ?? '-'}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{Number(d.qty_order ?? 0).toLocaleString('id-ID')}</td>
                <td className="px-3 py-1.5 text-right tabular-nums font-medium">{Number(d.dterima_jumlah).toLocaleString('id-ID')}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">
                  <span className={Number(d.qty_remaining ?? 0) > 0 ? 'text-amber-600 font-medium' : 'text-gray-400'}>
                    {Number(d.qty_remaining ?? 0).toLocaleString('id-ID')}
                  </span>
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">{d.exp_date ? formatDate(d.exp_date) : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={orderNo ? `Receipt List — ${orderNo}` : 'Receipt List'}
        width={1200} centered bodyPadding={false}
        footer={<Button variant="ghost" onClick={onClose}>Tutup</Button>}>
        <div className="flex flex-col px-5 py-4" style={{ height: 520 }}>
          {/* ── Toolbar (gaya link + separator, spt D365) ── */}
          <div className="flex items-center gap-2 mb-3 text-[13px]">
            <button
              type="button" disabled={!canView}
              onClick={() => openAccounting(false)}
              className={cn('inline-flex items-center gap-1 transition-colors',
                canView ? 'text-brand-600 hover:text-brand-700 hover:underline' : 'text-gray-300 cursor-not-allowed')}>
              <BookOpen className="w-3.5 h-3.5" /> View Accounting
            </button>
            <span className="text-gray-300 select-none">|</span>
            <button
              type="button" disabled={!canView}
              onClick={() => openAccounting(true)}
              className={cn('inline-flex items-center gap-1 transition-colors',
                canView ? 'text-brand-600 hover:text-brand-700 hover:underline' : 'text-gray-300 cursor-not-allowed')}>
              <BookOpen className="w-3.5 h-3.5" /> Vouchers
            </button>
            {!isCreditNote && (
              <>
                <span className="text-gray-300 select-none">|</span>
                <button
                  type="button" disabled={!canAct}
                  onClick={() => setConfirmCorrect(true)}
                  className={cn('transition-colors',
                    canAct ? 'text-brand-600 hover:text-brand-700 hover:underline' : 'text-gray-300 cursor-not-allowed')}>
                  Correct
                </button>
              </>
            )}
            <span className="text-gray-300 select-none">|</span>
            <button
              type="button" disabled={!canAct}
              onClick={() => setConfirmCancel(true)}
              className={cn('transition-colors',
                canAct ? 'text-red-600 hover:text-red-700 hover:underline' : 'text-gray-300 cursor-not-allowed')}>
              Cancel
            </button>
            {!selectedRow && (
              <span className="text-[11px] text-gray-400 ml-2">Centang satu receipt untuk mengaktifkan aksi.</span>
            )}
            {selectedRow && blockedByInvoiced && (
              <span className="text-[11px] text-gray-400 ml-2">PO sudah Invoiced — Cancel/Correct tidak tersedia lagi.</span>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-auto border border-gray-200 rounded-lg">
            <DataTable
              columns={columns}
              data={rows}
              rowKey={r => r.receipt_id}
              loading={loading}
              rowHeight={TABLE_ROW_HEIGHT * 0.9}
              fontSize={TABLE_FONT_SIZE * 0.9}
              onRowClick={row => toggleExpand(row.receipt_id)}
              rowClassName={row => selectedId === row.receipt_id ? 'bg-blue-50' : undefined}
              expandedRowRender={renderExpanded}
              isRowExpanded={row => expandedId === row.receipt_id}
            />
          </div>

          <Pagination
            page={page} total={total} limit={limit}
            onPageChange={p => { setPage(p); loadList(p, limit) }}
          />
        </div>
      </Modal>

      {/* ── Confirm Cancel ────────────────────────────────────────────────── */}
      <ConfirmDialog
        open={confirmCancel}
        title={isCreditNote ? 'Cancel Credit Note Receipt' : 'Cancel Penerimaan Barang'}
        message={isCreditNote
          ? `Batalkan Credit Note Receipt ${selectedRow?.receipt_no ?? ''}? Stok akan dikembalikan (masuk lagi), cost layer & buku besar dibalik, dan baris CN kembali berstatus Open. Aksi ini tidak bisa diurungkan.`
          : `Batalkan penerimaan ${selectedRow?.receipt_no ?? ''}? Semua efek stok, cost layer, dan buku besar akan dibalik, dan status PO kembali ke Open Order. Aksi ini tidak bisa diurungkan.`}
        confirmText="Ya, Cancel"
        variant="danger"
        loading={busy}
        onConfirm={doCancel}
        onClose={() => setConfirmCancel(false)} />

      {/* ── Confirm Correct (tidak berlaku utk Credit Note — lihat toolbar) ── */}
      <ConfirmDialog
        open={confirmCorrect}
        title="Correct Penerimaan Barang"
        message={`Koreksi penerimaan ${selectedRow?.receipt_no ?? ''}? Penerimaan lama akan dibalik (stok/cost/GL) lalu Anda akan diminta mengisi ulang penerimaan yang benar.`}
        confirmText="Ya, Correct"
        variant="primary"
        loading={busy}
        onConfirm={doCorrect}
        onClose={() => setConfirmCorrect(false)} />

      {/* ── View Accounting / Vouchers (jurnal buku besar penerimaan) ───────── */}
      <Modal
        open={acctOpen}
        onClose={() => setAcctOpen(false)}
        title={acctRingkas ? 'Vouchers' : 'Voucher'}
        subtitle={acctVoucher}
        width={acctRingkas ? 1140 : 940} centered bodyPadding={false}
        footer={<Button variant="ghost" onClick={() => setAcctOpen(false)}>Tutup</Button>}>
        <div className="px-5 pt-4 pb-3">
          {acctLoading && <div className="text-center text-gray-400 text-[12px] py-6">Memuat...</div>}
          {!acctLoading && acctRows.length === 0 && (
            <div className="text-center text-gray-400 text-[12px] py-6">Belum ada jurnal untuk penerimaan ini.</div>
          )}

          {/* ── Ringkas: net per akun, dikelompokkan per voucher (asli & pembalik terpisah) ── */}
          {!acctLoading && acctRows.length > 0 && acctRingkas && (
            <div className="space-y-4">
              {voucherGroups.map((g, gi) => (
                <div key={gi}>
                  <div className="text-[11px] font-semibold text-gray-500 mb-1">
                    {g.jenis} {g.jenis === 'Goods Receipt Reversal' && <span className="text-red-500 font-normal">(pembalik)</span>}
                  </div>
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-[12px] table-fixed">
                      <colgroup>
                        <col className="w-[120px]" />
                        <col className="w-[200px]" />
                        <col />
                        <col className="w-[64px]" />
                        <col className="w-[150px]" />
                        <col className="w-[130px]" />
                      </colgroup>
                      <thead className="bg-gray-50/70">
                        <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                          <th className="px-3 py-2 font-semibold">Account</th>
                          <th className="px-3 py-2 font-semibold">Account name</th>
                          <th className="px-3 py-2 font-semibold">Description</th>
                          <th className="px-3 py-2 font-semibold">Currency</th>
                          <th className="px-3 py-2 font-semibold text-right">Amount in transa...</th>
                          <th className="px-3 py-2 font-semibold text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {g.rows.map((r, i) => (
                          <tr key={i}>
                            <td className="px-3 py-1.5 font-mono text-gray-700">{r.akun_kode}</td>
                            <td className="px-3 py-1.5 text-gray-800 truncate" title={r.akun_nama}>{r.akun_nama}</td>
                            <td className="px-3 py-1.5 text-gray-600 truncate" title={r.keterangan}>{r.keterangan}</td>
                            <td className="px-3 py-1.5 text-brand-600">IDR</td>
                            <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">
                              {r.amountSigned.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            {/* Amount (positif): Debit align-kiri, Credit align-kanan — spt D365 */}
                            <td className={cn('px-3 py-1.5 tabular-nums text-gray-800', r.amountSigned < 0 ? 'text-right' : 'text-left')}>
                              {r.amount.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ── Penuh: semua baris jurnal apa adanya (Posting type / Ledger account / Debit / Credit) ── */}
          {!acctLoading && acctRows.length > 0 && !acctRingkas && (
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <table className="w-full text-[12px] table-fixed">
                <colgroup>
                  <col />
                  <col className="w-[130px]" />
                  <col className="w-[150px]" />
                  <col className="w-[150px]" />
                </colgroup>
                <thead className="bg-gray-50/70">
                  <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                    <th className="px-3 py-2 font-semibold">Posting type</th>
                    <th className="px-3 py-2 font-semibold">Ledger account</th>
                    <th className="px-3 py-2 font-semibold text-right">Debit</th>
                    <th className="px-3 py-2 font-semibold text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {acctRows.map((r, i) => {
                    // "Posting type" = bagian sebelum " / " di keterangan (Cost of purchased
                    // materials received, Purchase expenditure un-invoiced, Purchase accrual).
                    const postingType = (r.buku_keterangan ?? '').split(' / ')[0] || r.akun_nama || '-'
                    const debit  = Number(r.buku_debet)
                    const kredit = Number(r.buku_kredit)
                    return (
                      <tr key={i}>
                        <td className="px-3 py-1.5 text-gray-800 truncate" title={postingType}>{postingType}</td>
                        <td className="px-3 py-1.5 font-mono text-gray-700">{r.buku_akun_kode}</td>
                        <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{debit ? debit.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00'}</td>
                        <td className="px-3 py-1.5 tabular-nums text-gray-800 text-right">{kredit ? kredit.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00'}</td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot className="bg-gray-50/70 border-t border-gray-200">
                  <tr className="text-gray-700 font-semibold">
                    <td className="px-3 py-2" colSpan={2}>Total</td>
                    <td className="px-3 py-2 tabular-nums text-right">{acctRows.reduce((s, r) => s + Number(r.buku_debet), 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td className="px-3 py-2 tabular-nums text-right">{acctRows.reduce((s, r) => s + Number(r.buku_kredit), 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </Modal>
    </>
  )
}
