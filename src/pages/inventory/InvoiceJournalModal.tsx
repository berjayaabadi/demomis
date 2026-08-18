import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { ChevronRight, ChevronDown, BookOpen } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import DataTable, { type DataTableColumn, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'

// ─── Types ────────────────────────────────────────────────────────────────────

interface InvoiceRow {
  pinv_id:             string
  pinv_no:             string
  pinv_vendor_ref:     string | null
  pinv_tanggal:        string
  pinv_due_date:       string | null
  pinv_dpp:            string
  pinv_ppn:            string
  pinv_total:          string
  pinv_price_variance: string
  pinv_status:         string
  pinv_cabang:         string
  supplier_nama:       string | null
  order_no:            string | null
}

interface InvoiceLine {
  pil_id:         string
  pil_produk_kode:string | null
  pil_produk_nama:string | null
  pil_satuan:     string | null
  pil_qty:        string
  pil_harga:      string
  pil_diskon:     string | null
  pil_ppn:        string
  pil_total:      string
  pil_gudang:     string | null
}

interface AccountingRow {
  buku_akun_kode:  string
  akun_nama:       string | null
  buku_keterangan: string | null
  buku_debet:      string | number
  buku_kredit:     string | number
  buku_jenis:      string
}

function fmtRp(v: string | number): string {
  return Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

function fmtQty(v: string | number): string {
  return Number(v).toLocaleString('id-ID', { maximumFractionDigits: 4 })
}

// ─── Component ────────────────────────────────────────────────────────────────
// Modal "Invoice Journal" — daftar Purchase Invoice untuk sebuah PO (atau semua).
// Baris bisa di-expand untuk melihat item invoice. Toolbar (gaya D365) punya
// View Accounting (jurnal penuh) & Vouchers (netted per akun), aktif bila satu
// baris invoice dicentang. Layout meniru ReceiptListModal.

export default function InvoiceJournalModal({ open, orderNo, cabang, onClose }: {
  open: boolean
  orderNo?: string | null
  cabang?: string
  onClose: () => void
}) {
  const [rows,    setRows]    = useState<InvoiceRow[]>([])
  const [total,   setTotal]   = useState(0)
  const [loading, setLoading] = useState(false)
  const [page,    setPage]    = useState(1)
  const [limit]   = useState(20)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [expandedId,  setExpandedId]  = useState<string | null>(null)
  const [detailCache, setDetailCache] = useState<Record<string, InvoiceLine[]>>({})

  const [acctOpen, setAcctOpen]       = useState(false)
  const [acctRows, setAcctRows]       = useState<AccountingRow[]>([])
  const [acctVoucher, setAcctVoucher] = useState('')
  const [acctLoading, setAcctLoading] = useState(false)
  const [acctRingkas, setAcctRingkas] = useState(false)  // false = Penuh, true = Vouchers (net per akun)

  const selectedRow = rows.find(r => r.pinv_id === selectedId) ?? null
  const canView = selectedRow != null

  const loadList = useCallback(async (pg = page, lim = limit) => {
    setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; total: number; results: InvoiceRow[] }>(
        API.purchaseInvoiceList,
        { method: 'POST', body: toFormBody({
          start: String((pg - 1) * lim),
          limit: String(lim),
          order_no: orderNo ?? '',
          cabang: cabang ?? '',
        }) }
      )
      if (res.success) { setRows(res.results); setTotal(res.total) }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal memuat data.')
    } finally { setLoading(false) }
  }, [page, limit, orderNo, cabang])

  useEffect(() => {
    if (!open) return
    setPage(1); setSelectedId(null); setExpandedId(null); setDetailCache({})
    loadList(1, limit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderNo])

  async function toggleExpand(id: string) {
    if (expandedId === id) { setExpandedId(null); return }
    setExpandedId(id)
    if (!detailCache[id]) {
      try {
        const res = await apiFetch<{ success: boolean; lines: InvoiceLine[] }>(
          `${API.purchaseInvoiceDetail}?pinv_id=${id}`
        )
        if (res.success) setDetailCache(prev => ({ ...prev, [id]: res.lines }))
      } catch { /* ignore */ }
    }
  }

  async function openAccounting(ringkas: boolean) {
    if (!selectedRow) return
    setAcctRingkas(ringkas)
    setAcctOpen(true)
    setAcctRows([])
    setAcctVoucher(selectedRow.pinv_no)
    setAcctLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; voucher: string; rows: AccountingRow[] }>(
        `${API.purchaseInvoiceAccounting}?pinv_id=${selectedRow.pinv_id}`, { cache: 'no-store' }
      )
      if (res.success) { setAcctRows(res.rows ?? []); setAcctVoucher(res.voucher ?? selectedRow.pinv_no) }
    } catch { /* ignore */ }
    finally { setAcctLoading(false) }
  }

  // Netted-per-account view (spt "Voucher" transactions D365): 1 baris per akun,
  // dikelompokkan per buku_jenis (asli & pembalik terpisah, tidak saling meniadakan).
  interface VoucherLineRow { akun_kode: string; akun_nama: string; keterangan: string; amountSigned: number; amount: number }
  interface VoucherGroup { jenis: string; rows: VoucherLineRow[] }
  const voucherGroups: VoucherGroup[] = (() => {
    const byJenis = new Map<string, Map<string, VoucherLineRow>>()
    for (const r of acctRows) {
      const net = Number(r.buku_debet) - Number(r.buku_kredit)
      // Posting type = bagian sebelum " / " di keterangan (mis. "Cost of purchased
      // materials received"). Grouping per (akun + posting type) supaya 1 akun bisa
      // muncul beberapa baris kalau posting type-nya beda (spt gambar Voucher D365) —
      // mis. 1140100 "received" & "invoiced" tampil terpisah.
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
    // Buang baris yang net-nya 0 (mis. "Purchase expenditure, un-invoiced" yang
    // dpp + diskon − gross = 0) — layar Voucher AX hanya menampilkan baris net≠0.
    // Baris net≠0 dgn akun sama tapi posting type beda (mis. 1140100 received vs
    // invoiced) tetap terpisah karena mewakili nilai berbeda.
    const collapseZeros = (rows: VoucherLineRow[]): VoucherLineRow[] =>
      rows.filter(r => Math.abs(r.amountSigned) >= 0.001)
    return Array.from(byJenis.entries()).map(([jenis, map]) => ({
      jenis,
      rows: collapseZeros(Array.from(map.values())),
    })).filter(g => g.rows.length > 0)
  })()

  const columns: DataTableColumn<InvoiceRow>[] = [
    {
      key: 'sel', header: '', className: 'w-9 text-center',
      cell: r => (
        <input type="checkbox" className="rounded border-gray-300 align-middle"
          checked={selectedId === r.pinv_id}
          onChange={() => setSelectedId(selectedId === r.pinv_id ? null : r.pinv_id)}
          onClick={e => e.stopPropagation()} />
      ),
    },
    {
      key: 'exp', header: '', className: 'w-8 text-center',
      cell: r => (
        <button className="text-gray-400 hover:text-gray-700 align-middle"
          onClick={e => { e.stopPropagation(); toggleExpand(r.pinv_id) }}>
          {expandedId === r.pinv_id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
      ),
    },
    { key: 'pinv_no',         header: 'Voucher',       sortable: true, cell: r => <span className="font-mono">{r.pinv_no}</span> },
    { key: 'order_no',        header: 'Reff',          cell: r => r.order_no ?? '-' },
    { key: 'pinv_tanggal',    header: 'Tanggal',       sortable: true, cell: r => formatDate(r.pinv_tanggal) },
    { key: 'pinv_vendor_ref', header: 'Invoice',       cell: r => r.pinv_vendor_ref || '-' },
    { key: 'pinv_ppn',        header: 'Sales Tax',     align: 'right', cell: r => `Rp ${fmtRp(r.pinv_ppn)}` },
    { key: 'pinv_total',      header: 'Invoice Amount', align: 'right', cell: r => `Rp ${fmtRp(r.pinv_total)}` },
  ]

  function renderExpanded(r: InvoiceRow) {
    const items = detailCache[r.pinv_id]
    if (!items) return <div className="px-6 py-3 text-[12px] text-gray-400">Memuat item…</div>
    if (items.length === 0) return <div className="px-6 py-3 text-[12px] text-gray-400">Tidak ada item.</div>
    return (
      <div className="px-6 py-2 bg-gray-50/60">
        <table className="w-full text-[12px] border-collapse">
          <thead>
            <tr className="text-gray-500 border-b border-gray-200">
              <th className="px-3 py-1.5 text-left w-8">#</th>
              <th className="px-3 py-1.5 text-left">Produk</th>
              <th className="px-3 py-1.5 text-left w-20">Satuan</th>
              <th className="px-3 py-1.5 text-right w-20">Qty</th>
              <th className="px-3 py-1.5 text-right w-28">Harga</th>
              <th className="px-3 py-1.5 text-right w-28">Diskon</th>
              <th className="px-3 py-1.5 text-right w-28">PPN</th>
              <th className="px-3 py-1.5 text-right w-32">Total</th>
              <th className="px-3 py-1.5 text-left w-24">Gudang</th>
            </tr>
          </thead>
          <tbody>
            {items.map((d, i) => (
              <tr key={d.pil_id} className="border-b border-gray-100 last:border-b-0">
                <td className="px-3 py-1.5 text-gray-400">{i + 1}</td>
                <td className="px-3 py-1.5">{d.pil_produk_nama ?? '-'}<span className="ml-1 text-gray-400 font-mono">{d.pil_produk_kode}</span></td>
                <td className="px-3 py-1.5">{d.pil_satuan ?? '-'}</td>
                <td className="px-3 py-1.5 text-right">{fmtQty(d.pil_qty)}</td>
                <td className="px-3 py-1.5 text-right">{fmtRp(d.pil_harga)}</td>
                <td className="px-3 py-1.5 text-right">
                  {Number(d.pil_diskon ?? 0) > 0
                    ? <span className="text-amber-600">{fmtRp(d.pil_diskon ?? 0)}</span>
                    : <span className="text-gray-300">-</span>}
                </td>
                <td className="px-3 py-1.5 text-right">{fmtRp(d.pil_ppn)}</td>
                <td className="px-3 py-1.5 text-right whitespace-nowrap">{fmtRp(d.pil_total)}</td>
                <td className="px-3 py-1.5">{d.pil_gudang ?? '-'}</td>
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
        title={orderNo ? `Invoice Journal — ${orderNo}` : 'Invoice Journal'}
        width={1250} centered bodyPadding={false}
        footer={<Button variant="ghost" onClick={onClose}>Tutup</Button>}
      >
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
            {!selectedRow && (
              <span className="text-[11px] text-gray-400 ml-2">Centang satu invoice untuk melihat jurnal.</span>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-auto border border-gray-200 rounded-lg">
            <DataTable<InvoiceRow>
              columns={columns}
              data={rows}
              rowKey={r => r.pinv_id}
              loading={loading}
              rowHeight={TABLE_ROW_HEIGHT * 0.9}
              fontSize={TABLE_FONT_SIZE * 0.9}
              emptyMessage="Belum ada invoice."
              onRowClick={row => toggleExpand(row.pinv_id)}
              rowClassName={row => selectedId === row.pinv_id ? 'bg-blue-50' : undefined}
              expandedRowRender={renderExpanded}
              isRowExpanded={row => expandedId === row.pinv_id}
            />
          </div>
          <Pagination
            page={page} total={total} limit={limit}
            onPageChange={p => { setPage(p); loadList(p, limit) }}
          />
        </div>
      </Modal>

      {/* ── View Accounting / Vouchers (jurnal buku besar invoice) ───────────── */}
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
            <div className="text-center text-gray-400 text-[12px] py-6">Belum ada jurnal untuk invoice ini.</div>
          )}

          {/* ── Vouchers: net per akun, dikelompokkan per voucher (asli & pembalik) ── */}
          {!acctLoading && acctRows.length > 0 && acctRingkas && (
            <div className="space-y-4">
              {voucherGroups.map((g, gi) => (
                <div key={gi}>
                  <div className="text-[11px] font-semibold text-gray-500 mb-1">
                    {g.jenis} {g.jenis === 'Purchase Invoice Reversal' && <span className="text-red-500 font-normal">(pembalik)</span>}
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
