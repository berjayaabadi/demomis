import { useState, useEffect, useCallback, Fragment } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Search, Printer, Undo2, ChevronRight, Monitor } from 'lucide-react'

import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import PosReceiptModal from '@/components/ui/pos-receipt-modal'
import ItemGrid from '@/components/ui/item-grid'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { fmtRp, deviceLabel } from './pos-shift-shared'

interface TrxRow {
  pos_id:        string
  pos_no:        string
  pos_tanggal:   string
  pos_type:      string
  pos_pool:      string
  pos_cust_nama: string | null
  /** Nomor Customer Account (bukan Party ID / pos_cust_no). */
  pos_cust_acc:  string | null
  pos_total:     string | number
  pos_status:    string
  pos_creator:   string | null
  pos_date_create: string | null
  pos_device:    string | null
  device_kode:   string | null
  device_nama:   string | null
}

interface LineRow {
  posline_id:      string
  posline_type:    string
  posline_kode:    string
  posline_nama:    string
  posline_satuan:  string | null
  posline_qty:     string | number
  posline_harga:   string | number
  posline_diskon_value: string | number
  posline_diskon_ref:   string | null
  posline_diskon_source: string | null
  posline_total:   string | number
  posline_sumber:  string | null
}

interface PayRow {
  pay_id:          string
  pay_method:      string
  pay_method_kode: string | null
  pay_amount:      string | number
}

interface Props {
  open: boolean
  onClose: () => void
  /** Cabang aktif kasir — daftar dibatasi ke cabang ini. */
  cabang: string
}

// Show Journal hanya menampilkan transaksi yang SUDAH final: Invoiced (terjual)
// dan Cancel (dibatalkan). Draft belum jadi transaksi, jadi tidak ditampilkan.
const JOURNAL_STATUSES = ['Invoiced', 'Cancel'] as const

const STATUS_OPTS = [
  { value: '',         label: 'Invoiced & Cancel' },
  { value: 'Invoiced', label: 'Invoiced' },
  { value: 'Cancel',   label: 'Cancel' },
]

const PAGE_SIZE = 25

// Lebar kolom grid item (pola ItemGrid Order Pembelian): #, kode, nama, qty,
// harga, diskon, total. Kolom Diskon dilebarkan (110→150) supaya nama skema
// diskon (mis. "MYF 2026 3P") tidak terlalu terpotong di bawah nominalnya.
const LINE_GRID_COLS = '34px 110px 2.2fr 70px 110px 150px 120px'

const statusBadge = (s: string) => {
  switch (s) {
    case 'Invoiced': return 'bg-green-100 text-green-700'
    case 'Posted':   return 'bg-emerald-100 text-emerald-700'
    case 'Draft':    return 'bg-amber-100 text-amber-700'
    case 'Retur':    return 'bg-orange-100 text-orange-700'
    case 'Cancel':   return 'bg-red-100 text-red-600'
    default:         return 'bg-gray-100 text-gray-500'
  }
}

const fmtDateTime = (s: string | null) => {
  if (!s) return '-'
  const d = new Date(String(s).replace(' ', 'T'))
  if (isNaN(d.getTime())) return String(s)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`
}

// Fallback label saat baris diskon tidak punya nama skema (posline_diskon_ref
// kosong) — misal diskon Manual yang diinput kasir langsung tanpa referensi.
const diskonSourceLabel = (src: string | null) => {
  switch (src) {
    case 'AllDiskon':      return 'Diskon Otomatis'
    case 'TradeAgreement': return 'Trade Agreement'
    case 'Voucher':        return 'Voucher'
    case 'Manual':         return 'Manual'
    default:               return ''
  }
}

/**
 * Show Journal — daftar transaksi POS di cabang aktif.
 *
 * Ringkas (bukan salinan penuh AllTransactionPage): kasir perlu melihat
 * transaksi, membuka rincian item, cetak ulang struk, dan retur. Retur DIBATASI
 * ke transaksi Retail berstatus Posted — treatment/paket/GV punya efek lanjutan
 * (rekam medis, saldo paket, saldo GV) yang tidak boleh dibalik dari sini.
 */
export default function PosJournalModal({ open, onClose, cabang }: Props) {
  const [rows, setRows]       = useState<TrxRow[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [loading, setLoading] = useState(false)
  const [query, setQuery]     = useState('')
  const [queryInput, setQueryInput] = useState('')
  const [status, setStatus]   = useState('')

  // Drilldown: satu baris terbuka pada satu waktu; detail di-cache per pos_id
  // supaya membuka-tutup baris yang sama tidak memicu request berulang.
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [detailCache, setDetailCache] = useState<Record<string, { lines: LineRow[]; payments: PayRow[] }>>({})
  const [detailLoading, setDetailLoading] = useState<string | null>(null)

  const [receiptId, setReceiptId] = useState<number | null>(null)
  const [returRow, setReturRow]   = useState<TrxRow | null>(null)
  const [returBusy, setReturBusy] = useState(false)

  const load = useCallback(async () => {
    if (!cabang) return
    setLoading(true)
    try {
      const body: Record<string, string> = {
        start: String((page - 1) * PAGE_SIZE), limit: String(PAGE_SIZE), cabang,
      }
      if (query) body.query = query
      // Selalu batasi ke status final. Kalau user memilih salah satu, kirim
      // status tunggal; kalau tidak, kirim daftarnya (Invoiced & Cancel).
      if (status) body.status = status
      else        body.status_in = JSON.stringify(JOURNAL_STATUSES)
      const r = await apiFetch<{ success: boolean; total: number; results: TrxRow[] }>(
        API.posList, { method: 'POST', body: toFormBody(body) })
      if (r.success) { setRows(r.results ?? []); setTotal(r.total ?? 0) }
      else { setRows([]); setTotal(0) }
    } catch {
      toast.error('Gagal memuat daftar transaksi.')
      setRows([]); setTotal(0)
    } finally { setLoading(false) }
  }, [cabang, query, status, page])

  useEffect(() => { if (open) void load() }, [open, load])
  // Reset ke halaman 1 tiap kali filter berubah — kalau tidak, filter baru bisa
  // mendarat di halaman yang sudah melewati batas hasil.
  useEffect(() => { setPage(1) }, [query, status])
  useEffect(() => { if (!open) { setExpandedId(null); setPage(1) } }, [open])

  async function toggleExpand(r: TrxRow) {
    if (expandedId === r.pos_id) { setExpandedId(null); return }
    setExpandedId(r.pos_id)
    if (detailCache[r.pos_id]) return
    setDetailLoading(r.pos_id)
    try {
      const d = await apiFetch<{ success: boolean; lines: LineRow[]; payments: PayRow[] }>(
        `${API.posDetail}?pos_id=${encodeURIComponent(r.pos_id)}`)
      if (d.success) {
        setDetailCache(prev => ({ ...prev, [r.pos_id]: { lines: d.lines ?? [], payments: d.payments ?? [] } }))
      } else toast.error('Gagal memuat rincian transaksi.')
    } catch {
      toast.error('Gagal memuat rincian transaksi.')
    } finally { setDetailLoading(null) }
  }

  // Retur hanya untuk Retail yang sudah final (lihat catatan di header file).
  // Status final POS = 'Invoiced' (dan 'Posted' pada data lama) — keduanya
  // diterima backend doRetur(), jadi keduanya dicek di sini.
  const canRetur = (r: TrxRow) =>
    r.pos_type === 'Retail' && (r.pos_status === 'Invoiced' || r.pos_status === 'Posted')

  async function handleRetur() {
    if (!returRow) return
    setReturBusy(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.posRetur, { method: 'POST', body: toFormBody({ pos_id: String(returRow.pos_id) }) })
      if (!r.success) { toast.error(r.message); return }
      toast.success(r.message)
      setReturRow(null)
      // Rincian transaksi ini berubah setelah retur — buang cache-nya.
      setDetailCache(prev => { const n = { ...prev }; delete n[returRow.pos_id]; return n })
      void load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal memproses retur.')
    } finally { setReturBusy(false) }
  }

  const totalPage = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <>
      {/* Lebar dinaikkan supaya kolom Customer & Aksi punya ruang lega tanpa
          scroll horizontal di layar biasa — sebelumnya 1200px nyaris pas-pasan
          dgn total lebar kolom tetap (~1170px), jadi kolom Customer terjepit. */}
      <Modal open={open} onClose={onClose} width={1360} centered bodyPadding
        title="Show Journal"
        subtitle={`Transaksi POS cabang ${cabang || '—'} — klik baris untuk rincian item, cetak ulang struk & retur (khusus Retail).`}
        footer={
          <div className="flex items-center justify-between w-full">
            <span className="text-[12px] text-gray-500">
              {total > 0
                ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} dari ${total} transaksi`
                : 'Tidak ada transaksi'}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1 || loading}
                onClick={() => setPage(p => Math.max(1, p - 1))}>Sebelumnya</Button>
              <span className="text-[12px] text-gray-500 tabular-nums">{page} / {totalPage}</span>
              <Button variant="outline" size="sm" disabled={page >= totalPage || loading}
                onClick={() => setPage(p => Math.min(totalPage, p + 1))}>Berikutnya</Button>
              <Button variant="ghost" size="sm" onClick={onClose}>Tutup</Button>
            </div>
          </div>
        }
      >
        <div className="px-4 pt-3 pb-2 flex items-center gap-2 border-b border-gray-200">
          <Input value={queryInput} onChange={e => setQueryInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') setQuery(queryInput) }}
            placeholder="Cari no. SO / nama customer..." className="h-8 flex-1" style={{ fontSize: 13 }} />
          <Button variant="outline" size="sm" onClick={() => setQuery(queryInput)} className="gap-1.5">
            <Search size={14} /> Cari
          </Button>
          <SmallSelect value={status} onChange={v => setStatus(v)} options={STATUS_OPTS} className="w-[140px]" />
          <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading} className="gap-1.5">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Muat ulang
          </Button>
        </div>

        {/* overflow-x tetap dijaga sbg jaring pengaman di layar sempit, tapi
            min-width tabel sekarang di bawah lebar modal — jadi normalnya
            tidak perlu scroll sama sekali. */}
        <div className="max-h-[52vh] overflow-y-auto overflow-x-auto">
          <table className="w-full min-w-[1100px] text-[13px]">
            <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 z-10">
              <tr className="text-[11px] uppercase tracking-wide text-gray-500">
                <th className="w-[36px] px-2 py-2.5" />
                <th className="text-left font-semibold px-3 py-2.5 w-[150px] whitespace-nowrap">No. SO</th>
                <th className="text-left font-semibold px-3 py-2.5 w-[120px] whitespace-nowrap">Waktu</th>
                <th className="text-left font-semibold px-3 py-2.5 w-[100px] whitespace-nowrap">Type</th>
                <th className="text-left font-semibold px-3 py-2.5 w-[150px] whitespace-nowrap">Device (POS)</th>
                <th className="text-left font-semibold px-3 py-2.5 w-[140px] whitespace-nowrap">Cust Account</th>
                <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Customer</th>
                <th className="text-right font-semibold px-3 py-2.5 w-[130px] whitespace-nowrap">Total</th>
                <th className="text-center font-semibold px-3 py-2.5 w-[100px] whitespace-nowrap">Status</th>
                <th className="text-right font-semibold px-3 py-2.5 w-[230px] whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr><td colSpan={10} className="text-center text-gray-400 py-8">Memuat…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={10} className="text-center text-gray-400 py-8">Tidak ada transaksi.</td></tr>
              ) : rows.map(r => {
                const isOpen = expandedId === r.pos_id
                const det = detailCache[r.pos_id]
                const dev = deviceLabel(r.device_kode, r.device_nama)
                return (
                  <Fragment key={r.pos_id}>
                    <tr
                      onClick={() => void toggleExpand(r)}
                      className={cn('border-b border-gray-100 cursor-pointer', isOpen ? 'bg-brand-50/60' : 'hover:bg-gray-50')}>
                      <td className="px-2 py-2 text-center">
                        <ChevronRight className={cn('w-3.5 h-3.5 text-gray-400 transition-transform inline', isOpen && 'rotate-90')} />
                      </td>
                      <td className="px-3 py-2 font-mono text-gray-800 whitespace-nowrap">{r.pos_no}</td>
                      <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{fmtDateTime(r.pos_date_create)}</td>
                      <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{r.pos_type}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {dev ? (
                          <span className="inline-flex items-center gap-1 text-gray-700">
                            <Monitor className="w-3 h-3 text-gray-400" /> {dev}
                          </span>
                        ) : (
                          <span className="text-[11px] text-gray-400 italic">tanpa device</span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-gray-600 whitespace-nowrap">{r.pos_cust_acc || '-'}</td>
                      <td className="px-3 py-2 text-gray-700 truncate max-w-[200px]">{r.pos_cust_nama || '-'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-900 whitespace-nowrap">{fmtRp(r.pos_total)}</td>
                      <td className="px-3 py-2 text-center">
                        <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium', statusBadge(r.pos_status))}>
                          {r.pos_status}
                        </span>
                      </td>
                      {/* stopPropagation: klik tombol tidak boleh ikut membuka/menutup baris */}
                      <td className="px-3 py-2" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button type="button" onClick={() => setReceiptId(Number(r.pos_id))}
                            title="Cetak ulang struk transaksi ini"
                            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded border border-gray-300 text-[11px] font-medium text-gray-700 hover:bg-gray-100 transition-colors whitespace-nowrap">
                            <Printer size={13} /> Cetak Struk
                          </button>
                          {canRetur(r) && (
                            <button type="button" onClick={() => setReturRow(r)}
                              title="Retur transaksi Retail ini"
                              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded border border-red-300 text-[11px] font-medium text-red-600 hover:bg-red-50 transition-colors whitespace-nowrap">
                              <Undo2 size={13} /> Retur
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {/* ── Drilldown: item yang dibeli + rincian bayar ── */}
                    {isOpen && (
                      <tr className="border-b border-gray-200 bg-gray-50/70">
                        <td />
                        <td colSpan={9} className="px-3 py-3">
                          {detailLoading === r.pos_id && !det ? (
                            <div className="text-[12px] text-gray-500 py-2">Memuat rincian…</div>
                          ) : !det || det.lines.length === 0 ? (
                            <div className="text-[12px] text-gray-400 py-2">Tidak ada item.</div>
                          ) : (
                            /* Tampilan grid item mengikuti pola Order Pembelian
                               (ItemGrid) — hanya desain; data & cara kerjanya
                               tetap read-only seperti sebelumnya. */
                            <>
                              <ItemGrid.Toolbar title={`Item Lines — ${r.pos_no}`} editable={false} />
                              <ItemGrid.Root className="bg-white">
                                <ItemGrid.Table
                                  gridCols={LINE_GRID_COLS}
                                  maxHeight={260}
                                  header={
                                    <>
                                      <ItemGrid.Th>#</ItemGrid.Th>
                                      <ItemGrid.Th>Kode</ItemGrid.Th>
                                      <ItemGrid.Th>Item</ItemGrid.Th>
                                      <ItemGrid.Th align="right">Qty</ItemGrid.Th>
                                      <ItemGrid.Th align="right">Harga</ItemGrid.Th>
                                      <ItemGrid.Th align="right">Diskon</ItemGrid.Th>
                                      <ItemGrid.Th align="right">Total</ItemGrid.Th>
                                    </>
                                  }
                                >
                                  {det.lines.map((l, idx) => (
                                    <ItemGrid.Row key={l.posline_id} gridCols={LINE_GRID_COLS}>
                                      <ItemGrid.Cell align="right" className="text-[11px] text-gray-400 justify-center select-none">
                                        {idx + 1}
                                      </ItemGrid.Cell>
                                      <ItemGrid.Cell className="font-mono text-gray-600">{l.posline_kode}</ItemGrid.Cell>
                                      <ItemGrid.Cell className="py-1">
                                        <span className="truncate">{l.posline_nama}</span>
                                        {l.posline_sumber === 'AP' && (
                                          <span className="ml-1.5 shrink-0 text-[10px] font-medium px-1 py-0.5 rounded bg-blue-100 text-blue-700">
                                            Ambil Paket
                                          </span>
                                        )}
                                      </ItemGrid.Cell>
                                      <ItemGrid.Cell align="right" className="tabular-nums">{Number(l.posline_qty)}</ItemGrid.Cell>
                                      <ItemGrid.Cell align="right" className="tabular-nums">{fmtRp(l.posline_harga)}</ItemGrid.Cell>
                                      <ItemGrid.Cell align="right" className="py-1">
                                        {Number(l.posline_diskon_value) > 0 ? (
                                          <div className="flex flex-col items-end leading-tight">
                                            <span className="tabular-nums text-amber-600 font-medium">
                                              −{fmtRp(l.posline_diskon_value)}
                                              {(() => {
                                                const bruto = Math.abs(Number(l.posline_qty)) * Number(l.posline_harga)
                                                const pct = bruto > 0 ? Number(l.posline_diskon_value) / bruto * 100 : 0
                                                return pct > 0 ? ` (${pct.toFixed(pct % 1 === 0 ? 0 : 1)}%)` : ''
                                              })()}
                                            </span>
                                            {(l.posline_diskon_ref || l.posline_diskon_source) && (
                                              <span className="text-[10px] text-gray-400 truncate max-w-[145px]" title={l.posline_diskon_ref ?? undefined}>
                                                {l.posline_diskon_ref || diskonSourceLabel(l.posline_diskon_source)}
                                              </span>
                                            )}
                                          </div>
                                        ) : '—'}
                                      </ItemGrid.Cell>
                                      <ItemGrid.Cell align="right" className="tabular-nums font-medium text-gray-900">
                                        {fmtRp(l.posline_total)}
                                      </ItemGrid.Cell>
                                    </ItemGrid.Row>
                                  ))}
                                </ItemGrid.Table>
                              </ItemGrid.Root>

                              {det.payments.length > 0 && (
                                <div className="flex items-center gap-2 flex-wrap mt-2">
                                  <span className="text-[10px] uppercase tracking-wide font-semibold text-gray-500">Bayar</span>
                                  {det.payments.map(p => (
                                    <span key={p.pay_id} className="text-[11px] text-gray-700 bg-white border border-gray-300 rounded px-1.5 py-0.5">
                                      {p.pay_method_kode || p.pay_method}
                                      <span className="ml-1 tabular-nums font-medium">{fmtRp(p.pay_amount)}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </Modal>

      <PosReceiptModal posId={receiptId} onClose={() => setReceiptId(null)} />

      <ConfirmDialog
        open={!!returRow}
        onClose={() => setReturRow(null)}
        onConfirm={handleRetur}
        title="Retur Transaksi"
        message={returRow
          ? `Retur transaksi ${returRow.pos_no} senilai Rp ${fmtRp(returRow.pos_total)}? Stok dikembalikan dan jurnal dibalik. Tindakan ini tidak bisa dibatalkan.`
          : ''}
        confirmText="Retur"
        variant="danger"
        loading={returBusy}
      />
    </>
  )
}
