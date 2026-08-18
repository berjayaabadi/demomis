import { useEffect, useState } from 'react'
import { Printer, RotateCcw } from 'lucide-react'
import { API, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'

// ─── PosTransaction360Modal ─────────────────────────────────────────────────
// Tampilan 360° satu transaksi POS (SO): item terjual, pembayaran + voucher,
// jurnal, inventory movement (kartu stok), HPP/pemakaian, sales invoice, audit
// trail. Plus tombol reprint faktur.

interface JurnalRow { buku_ref?: string; buku_akun_kode: string; akun_nama?: string | null; buku_keterangan: string; buku_debet: string | number; buku_kredit: string | number }

interface Trx360 {
  header: Record<string, string | number | null>
  si_no?: string
  si_summary?: { si_subtotal: string | number; si_diskon: string | number; si_dpp: string | number; si_ppn: string | number; si_total: string | number }
  lines: { posline_kode: string; posline_nama: string; posline_type: string; posline_sumber?: string | null; posline_qty: string | number; posline_harga: string | number; posline_diskon_value: string | number; posline_diskon_ref?: string | null; posline_diskon_source?: string | null; posline_dpp: string | number; posline_ppn: string | number; posline_total: string | number }[]
  payments: { pay_method: string; pay_method_kode?: string | null; pay_type: string | null; pay_amount: string | number; pay_bank: string | null; pay_no_kartu: string | null; pay_no_akun: string | null; pay_vendor: string | null; pay_gv_no: string | null; pay_atas_nama: string | null }[]
  vouchers: { pv_no: string; pv_type: string | null; pv_method?: string | null; pv_akun: string | null; pv_akun_nama?: string | null; pv_amount: string | number; pv_bank: string | null; pv_gv_no: string | null; pv_ref?: string | null }[]
  jurnal: JurnalRow[]
  movement: { movement_type: string; movement_gudang: string; produk_kode: string | null; produk_nama: string | null; movement_qty_before: string | number; movement_qty_change: string | number; movement_qty_after: string | number; movement_harga: string | number }[]
  pemakaian: { produk_kode: string | null; produk_nama: string | null; jumlah_keluar: string | number; harga_per_kecil: string | number; total_COGS: string | number; referensi: string | null }[]
  sales_invoice: { si_nobukti?: string; si_invoice?: string; si_reff?: string; si_kode: string; si_produkname: string; si_type?: string | null; si_jumlah: string | number; si_price: string | number; si_discount?: string | number; si_diskon_ref?: string | null; si_diskon_source?: string | null; si_dpp: string | number; si_ppn: string | number; si_total: string | number }[]
  audit: { audt_username: string; audt_activity: string; audt_datetime: string }[]
  rekam_medis?: { rmedis_id: number; rmedis_no: string | null; rmedis_custno: string | null; rmedis_status: string | null; rmedis_notindakan: string | null }[]
}

function fmtRp(n: number): string { return n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) }
function fmtDate(s: string | null): string { if (!s) return '-'; return String(s).replace('T', ' ').slice(0, 19) }

// Badge nama promo/diskon per baris item — gaya & ikon disamakan dgn kolom
// "Promo" di POS (PosPage) supaya kasir mengenali lambang yang sama:
//   🎂 pink  = Trade Agreement (Birthday Discount)
//   🎟 hijau = Voucher
//   🏷 brand = All Diskon (Price Group)
function PromoBadge({ ref_, source }: { ref_?: string | null; source?: string | null }) {
  if (!ref_ || !source || source === 'None' || source === 'Manual') return <span className="text-gray-300">—</span>
  const style = source === 'TradeAgreement' ? { cls: 'bg-pink-50 text-pink-600',       icon: '🎂', title: 'Trade Agreement (Birthday Discount)' }
              : source === 'Voucher'        ? { cls: 'bg-emerald-50 text-emerald-700', icon: '🎟', title: 'Voucher' }
              :                               { cls: 'bg-brand-50 text-brand-600',     icon: '🏷', title: 'Diskon otomatis (Price Group)' }
  return (
    <span className={cn('inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium max-w-[240px] truncate', style.cls)}
      title={`${style.title}: ${ref_}`}>
      {style.icon} {ref_}
    </span>
  )
}

type TabKey = 'ringkasan' | 'item' | 'bayar' | 'voucher' | 'inventory' | 'hpp' | 'audit'
type VoucherSub = 'invoice' | 'payment'

interface Props { posId: number | null; onClose: () => void; onReprint: (id: number) => void; onRetur: (id: number) => void }

export default function PosTransaction360Modal({ posId, onClose, onReprint, onRetur }: Props) {
  const [data, setData]   = useState<Trx360 | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab]     = useState<TabKey>('ringkasan')
  const [voucherSub, setVoucherSub] = useState<VoucherSub>('invoice')

  useEffect(() => {
    if (!posId) { setData(null); return }
    let alive = true
    setLoading(true); setTab('ringkasan'); setVoucherSub('invoice')
    apiFetch<{ success: boolean } & Trx360>(`${API.posTransaction360}?pos_id=${posId}`)
      .then(r => { if (alive && r.success) setData(r) })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [posId])

  const h = data?.header ?? {}
  const posNo = String(h.pos_no ?? '')
  const num = (k: string) => Number(h[k] ?? 0)
  const canRetur = ['Invoiced', 'Posted'].includes(String(h.pos_status ?? ''))

  // Pisahkan jurnal invoice (buku_ref = pos_no) dari jurnal Payment Voucher
  // (buku_ref = pv_no). Sub-tab Invoice → jurnal SI; sub-tab Payment → jurnal PV.
  const jurnalInvoice = (data?.jurnal ?? []).filter(j => (j.buku_ref ?? posNo) === posNo)
  const jurnalPv      = (data?.jurnal ?? []).filter(j => (j.buku_ref ?? posNo) !== posNo)

  // Label sub-tab dinamis mengikuti nomor voucher:
  //   Invoice → nomor SI (data.si_no, SI-YY-xxx)
  //   Payment → nomor PV (distinct buku_ref jurnal PV; bisa >1 → gabung koma)
  const invoiceLabel = data?.si_no || 'Invoice'
  const pvNos = [...new Set(jurnalPv.map(j => j.buku_ref).filter((r): r is string => !!r))]
  const paymentLabel = pvNos.length > 0 ? pvNos.join(', ') : 'Payment'

  // Untuk AP: header pos_total=0 (tak ditagih kas); nilai riil dari si_summary
  // (= detail_jual_paket). Pakai si_summary bila header total 0 tapi ada nilai SI.
  const siSum = data?.si_summary
  const useSiSummary = num('pos_total') === 0 && !!siSum && Number(siSum.si_total) > 0
  const sum = (headerKey: string, siKey: keyof NonNullable<typeof siSum>) =>
    useSiSummary && siSum ? Number(siSum[siKey]) : num(headerKey)

  const TABS: { key: TabKey; label: string; count?: number }[] = [
    { key: 'ringkasan', label: 'Ringkasan' },
    { key: 'item',      label: 'Item Terjual', count: data?.lines.length },
    { key: 'bayar',     label: 'Pembayaran', count: data?.payments.length },
    { key: 'voucher',   label: 'Voucher', count: jurnalInvoice.length + jurnalPv.length },
    { key: 'inventory', label: 'Inventory', count: data?.movement.length },
    { key: 'hpp',       label: 'HPP', count: data?.pemakaian.length },
    { key: 'audit',     label: 'Audit Trail', count: data?.audit.length },
  ]

  const th = 'px-2 py-1.5 font-medium text-gray-600 text-left'
  const td = 'px-2 py-1.5'

  return (
    <Modal open={posId != null} onClose={onClose} title={`Transaksi ${String(h.pos_no ?? '')}`} width={1100} centered bodyPadding
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-[12px] text-gray-400">{String(h.pos_status ?? '')}</span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>Tutup</Button>
            {posId && canRetur && <Button variant="danger" size="sm" onClick={() => onRetur(posId)} className="gap-1.5"><RotateCcw size={14} /> Retur</Button>}
            {posId && <Button size="sm" onClick={() => onReprint(posId)} className="gap-1.5"><Printer size={14} /> Reprint Faktur</Button>}
          </div>
        </div>
      }
    >
      <div className="h-[65vh] flex flex-col">
      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[12px] text-gray-400">Memuat transaksi…</div>
      ) : !data ? (
        <div className="flex-1 flex items-center justify-center text-[12px] text-gray-400">Data tidak dapat dimuat.</div>
      ) : (
        <div className="flex flex-col gap-3 min-h-0 flex-1">
          {/* Tabs */}
          <div className="flex flex-wrap gap-1 border-b border-gray-200 shrink-0">
            {TABS.map(t => (
              <button key={t.key} type="button" onClick={() => setTab(t.key)}
                className={cn('px-3 py-1.5 text-[12px] font-medium rounded-t-md -mb-px border-b-2 transition-colors',
                  tab === t.key ? 'border-brand-500 text-brand-600' : 'border-transparent text-gray-500 hover:text-gray-700')}>
                {t.label}{typeof t.count === 'number' ? ` (${t.count})` : ''}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-auto">
            {/* Ringkasan */}
            {tab === 'ringkasan' && (
              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[13px]">
                <Info label="No. SO" value={String(h.pos_no ?? '')} mono />
                {data.si_no && <Info label="No. Invoice (SI)" value={data.si_no} mono />}
                <Info label="Status" value={String(h.pos_status ?? '')} />
                <Info label="Tanggal" value={fmtDate(String(h.pos_date_create ?? h.pos_tanggal ?? ''))} />
                <Info label="Type / Pool" value={`${h.pos_type ?? ''} / ${h.pos_pool ?? ''}`} />
                <Info label="Customer" value={`${h.pos_cust_nama ?? ''} (${h.pos_cust_no ?? ''})`} />
                <Info label="Cabang" value={String(h.pos_cabang ?? '')} />
                <Info label="Kasir" value={String(h.pos_creator ?? '')} />
                <Info label="No. RM" value={String(h.pos_rm_norm ?? '-')} />
                {h.pos_voucher_serial && (
                  <Info label="Voucher" value={`${h.pos_voucher_nama ?? ''} (${h.pos_voucher_serial})`} />
                )}
                {data.rekam_medis && data.rekam_medis.length > 0 && (
                  <div className="col-span-2 border-t border-gray-100 mt-1 pt-2">
                    <div className="text-[12px] font-semibold text-gray-600 mb-1">Rekam Medis Terkait</div>
                    <div className="flex flex-col gap-1">
                      {data.rekam_medis.map((rm) => (
                        <div key={rm.rmedis_id} className="flex items-center gap-2 text-[12px]">
                          <span className="font-mono text-brand-600">{rm.rmedis_no || `RM#${rm.rmedis_id}`}</span>
                          {rm.rmedis_notindakan && <span className="text-gray-400">· {rm.rmedis_notindakan}</span>}
                          {rm.rmedis_custno && <span className="text-gray-400">· {rm.rmedis_custno}</span>}
                          {rm.rmedis_status && (
                            <span className={cn('px-1.5 py-0.5 rounded text-[11px] font-medium',
                              rm.rmedis_status === 'Posted' ? 'bg-green-100 text-green-700'
                                : rm.rmedis_status === 'Proses' ? 'bg-amber-100 text-amber-700'
                                : 'bg-gray-100 text-gray-600')}>
                              {rm.rmedis_status}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="col-span-2 border-t border-gray-100 mt-1 pt-2 grid grid-cols-2 gap-x-6 gap-y-1">
                  <Info label="Subtotal" value={fmtRp(sum('pos_subtotal', 'si_subtotal'))} />
                  <Info label="Diskon" value={fmtRp(sum('pos_diskon', 'si_diskon'))} />
                  <Info label="PPN" value={fmtRp(sum('pos_ppn', 'si_ppn'))} />
                  <Info label="Total" value={fmtRp(sum('pos_total', 'si_total'))} strong />
                  <Info label="Bayar" value={fmtRp(num('pos_bayar'))} />
                  <Info label="Kembalian" value={fmtRp(num('pos_kembalian'))} />
                </div>
              </div>
            )}

            {/* Item terjual — untuk AP (useSiSummary), tampilkan dari new_sales_invoice
                (nilai = detail_jual_paket, harga saat beli). Selain itu dari lines. */}
            {tab === 'item' && (useSiSummary && data.sales_invoice.length > 0 ? (
              <>
                <table className="w-full text-[12px]">
                  <thead className="bg-gray-50/60"><tr className="border-b border-gray-200">
                    <th className={th}>Kode</th><th className={th}>Item</th><th className={th}>Type</th>
                    <th className={cn(th, 'text-right')}>Qty</th><th className={cn(th, 'text-right')}>Harga</th>
                    <th className={cn(th, 'text-right')}>Diskon</th><th className={th}>Promo</th>
                    <th className={cn(th, 'text-right')}>DPP</th>
                    <th className={cn(th, 'text-right')}>PPN</th><th className={cn(th, 'text-right')}>Total</th>
                  </tr></thead>
                  <tbody>
                    {data.sales_invoice.map((s, i) => (
                      <tr key={i} className="border-b border-gray-100">
                        <td className={cn(td, 'font-mono text-gray-500')}>{s.si_kode}</td>
                        <td className={td}>{s.si_produkname}</td>
                        <td className={td}>{s.si_type}</td>
                        <td className={cn(td, 'text-right')}>{Number(s.si_jumlah)}</td>
                        <td className={cn(td, 'text-right tabular-nums')}>{fmtRp(Number(s.si_price))}</td>
                        <td className={cn(td, 'text-right tabular-nums text-amber-600')}>{fmtRp(Number(s.si_discount ?? 0))}</td>
                        <td className={td}><PromoBadge ref_={s.si_diskon_ref} source={s.si_diskon_source} /></td>
                        <td className={cn(td, 'text-right tabular-nums')}>{fmtRp(Number(s.si_dpp))}</td>
                        <td className={cn(td, 'text-right tabular-nums')}>{fmtRp(Number(s.si_ppn))}</td>
                        <td className={cn(td, 'text-right tabular-nums font-medium')}>{fmtRp(Number(s.si_total))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : (
              <table className="w-full text-[12px]">
                <thead className="bg-gray-50/60"><tr className="border-b border-gray-200">
                  <th className={th}>Kode</th><th className={th}>Item</th><th className={th}>Type</th>
                  <th className={cn(th, 'text-right')}>Qty</th><th className={cn(th, 'text-right')}>Harga</th>
                  <th className={cn(th, 'text-right')}>Diskon</th><th className={th}>Promo</th>
                  <th className={cn(th, 'text-right')}>DPP</th>
                  <th className={cn(th, 'text-right')}>PPN</th><th className={cn(th, 'text-right')}>Total</th>
                </tr></thead>
                <tbody>
                  {data.lines.map((l, i) => (
                    <tr key={i} className="border-b border-gray-100">
                      <td className={cn(td, 'font-mono text-gray-500')}>{l.posline_kode}</td>
                      <td className={td}>{l.posline_nama}</td>
                      <td className={td}>{l.posline_type}</td>
                      <td className={cn(td, 'text-right')}>{Number(l.posline_qty)}</td>
                      <td className={cn(td, 'text-right tabular-nums')}>{fmtRp(Number(l.posline_harga))}</td>
                      <td className={cn(td, 'text-right tabular-nums text-amber-600')}>{fmtRp(Number(l.posline_diskon_value))}</td>
                      <td className={td}><PromoBadge ref_={l.posline_diskon_ref} source={l.posline_diskon_source} /></td>
                      <td className={cn(td, 'text-right tabular-nums')}>{fmtRp(Number(l.posline_dpp))}</td>
                      <td className={cn(td, 'text-right tabular-nums')}>{fmtRp(Number(l.posline_ppn))}</td>
                      <td className={cn(td, 'text-right tabular-nums font-medium')}>{fmtRp(Number(l.posline_total))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}

            {/* Pembayaran */}
            {tab === 'bayar' && (
              <div>
                  <table className="w-full text-[12px]">
                    <thead className="bg-gray-50/60"><tr className="border-b border-gray-200">
                      <th className={th}>Metode</th><th className={th}>Type</th><th className={th}>Detail</th><th className={cn(th, 'text-right')}>Nominal</th>
                    </tr></thead>
                    <tbody>
                      {data.payments.map((p, i) => {
                        // pay_method enum lama tak punya "Customer Account" (fallback
                        // Cash) — pay_method_kode simpan nilai asli; prioritaskan itu.
                        const isCustAcc = (p.pay_method_kode ?? '').toUpperCase() === 'CUSTOMER ACCOUNT'
                        return (
                        <tr key={i} className="border-b border-gray-100">
                          <td className={td}>{isCustAcc ? 'Customer Account' : p.pay_method}</td>
                          <td className={td}>{isCustAcc ? 'Customer Account' : p.pay_type}</td>
                          <td className={cn(td, 'text-gray-500')}>
                            {[p.pay_bank, p.pay_no_kartu, p.pay_no_akun, p.pay_vendor, p.pay_gv_no, p.pay_atas_nama].filter(Boolean).join(' · ') || '-'}
                          </td>
                          <td className={cn(td, 'text-right tabular-nums font-medium')}>{fmtRp(Number(p.pay_amount))}</td>
                        </tr>
                      )})}
                    </tbody>
                  </table>
              </div>
            )}

            {/* Voucher — sub-tab Invoice (jurnal SI) & Payment (jurnal PV) */}
            {tab === 'voucher' && (
              <div className="flex flex-col gap-2">
                <div className="flex gap-1 border-b border-gray-100 shrink-0">
                  {([
                    { key: 'invoice' as const, label: invoiceLabel, count: jurnalInvoice.length },
                    { key: 'payment' as const, label: paymentLabel, count: jurnalPv.length },
                  ]).map(st => (
                    <button key={st.key} type="button" onClick={() => setVoucherSub(st.key)}
                      title={st.key === 'invoice' ? 'Jurnal Invoice (SI)' : 'Jurnal Payment Voucher (PV)'}
                      className={cn('px-3 py-1 text-[12px] font-medium rounded-t -mb-px border-b-2 transition-colors font-mono',
                        voucherSub === st.key ? 'border-brand-500 text-brand-600' : 'border-transparent text-gray-500 hover:text-gray-700')}>
                      {st.label} ({st.count})
                    </button>
                  ))}
                </div>
                {voucherSub === 'invoice'
                  ? <JurnalTable rows={jurnalInvoice} th={th} td={td} emptyMsg="Belum ada jurnal Invoice (belum diposting)." />
                  : <JurnalTable rows={jurnalPv} th={th} td={td} emptyMsg="Tidak ada jurnal Payment Voucher untuk transaksi ini." />}
              </div>
            )}

            {/* Inventory movement */}
            {tab === 'inventory' && (
              data.movement.length === 0 ? <p className="text-[12px] text-gray-400">Tidak ada pergerakan stok (mis. treatment / belum diposting).</p> : (
                <table className="w-full text-[12px]">
                  <thead className="bg-gray-50/60"><tr className="border-b border-gray-200">
                    <th className={th}>Produk</th><th className={th}>Gudang</th><th className={th}>Type</th>
                    <th className={cn(th, 'text-right')}>Before</th><th className={cn(th, 'text-right')}>Change</th>
                    <th className={cn(th, 'text-right')}>After</th><th className={cn(th, 'text-right')}>Harga</th>
                  </tr></thead>
                  <tbody>
                    {data.movement.map((m, i) => (
                      <tr key={i} className="border-b border-gray-100">
                        <td className={td}><span className="font-mono text-gray-400 text-[11px]">{m.produk_kode}</span> {m.produk_nama}</td>
                        <td className={cn(td, 'font-mono text-gray-500')}>{m.movement_gudang}</td>
                        <td className={td}>{m.movement_type}</td>
                        <td className={cn(td, 'text-right tabular-nums')}>{Number(m.movement_qty_before)}</td>
                        <td className={cn(td, 'text-right tabular-nums text-red-600')}>{Number(m.movement_qty_change)}</td>
                        <td className={cn(td, 'text-right tabular-nums')}>{Number(m.movement_qty_after)}</td>
                        <td className={cn(td, 'text-right tabular-nums')}>{fmtRp(Number(m.movement_harga))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}

            {/* HPP / pemakaian */}
            {tab === 'hpp' && (
              data.pemakaian.length === 0 ? <p className="text-[12px] text-gray-400">Tidak ada catatan HPP (produk tanpa cost layer / belum diposting).</p> : (
                <table className="w-full text-[12px]">
                  <thead className="bg-gray-50/60"><tr className="border-b border-gray-200">
                    <th className={th}>Produk</th><th className={cn(th, 'text-right')}>Qty Keluar</th>
                    <th className={cn(th, 'text-right')}>Harga/Unit</th><th className={cn(th, 'text-right')}>Total HPP</th><th className={th}>Lot / Ref</th>
                  </tr></thead>
                  <tbody>
                    {data.pemakaian.map((p, i) => (
                      <tr key={i} className="border-b border-gray-100">
                        <td className={td}><span className="font-mono text-gray-400 text-[11px]">{p.produk_kode}</span> {p.produk_nama}</td>
                        <td className={cn(td, 'text-right tabular-nums')}>{Number(p.jumlah_keluar)}</td>
                        <td className={cn(td, 'text-right tabular-nums')}>{fmtRp(Number(p.harga_per_kecil))}</td>
                        <td className={cn(td, 'text-right tabular-nums font-medium')}>{fmtRp(Number(p.total_COGS))}</td>
                        <td className={cn(td, 'text-gray-500 text-[11px]')}>{p.referensi}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}

            {/* Audit trail */}
            {tab === 'audit' && (
              data.audit.length === 0 ? <p className="text-[12px] text-gray-400">Belum ada aktivitas.</p> : (
                <table className="w-full text-[12px]">
                  <thead className="bg-gray-50/60"><tr className="border-b border-gray-200">
                    <th className={th}>Waktu</th><th className={th}>User</th><th className={th}>Aktivitas</th>
                  </tr></thead>
                  <tbody>
                    {data.audit.map((a, i) => (
                      <tr key={i} className="border-b border-gray-100">
                        <td className={cn(td, 'text-gray-500 whitespace-nowrap')}>{fmtDate(a.audt_datetime)}</td>
                        <td className={td}>{a.audt_username}</td>
                        <td className={td}>{a.audt_activity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}
          </div>
        </div>
      )}
      </div>
    </Modal>
  )
}

function Info({ label, value, mono, strong }: { label: string; value: string; mono?: boolean; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-gray-500">{label}</span>
      <span className={cn('text-right', mono && 'font-mono', strong ? 'font-semibold text-gray-900' : 'text-gray-800')}>{value}</span>
    </div>
  )
}

// Tabel jurnal dengan kolom COA + Nama COA. Dipakai tab Jurnal & Payment Voucher.
function JurnalTable({ rows, th, td, emptyMsg }: { rows: JurnalRow[]; th: string; td: string; emptyMsg: string }) {
  if (rows.length === 0) return <p className="text-[12px] text-gray-400">{emptyMsg}</p>
  const totDebet = rows.reduce((s, j) => s + Number(j.buku_debet), 0)
  const totKredit = rows.reduce((s, j) => s + Number(j.buku_kredit), 0)
  return (
    <table className="w-full text-[12px]">
      <thead className="bg-gray-50/60"><tr className="border-b border-gray-200">
        <th className={th}>COA</th><th className={th}>COA Name</th><th className={th}>Keterangan</th>
        <th className={cn(th, 'text-right')}>Debet</th><th className={cn(th, 'text-right')}>Kredit</th>
      </tr></thead>
      <tbody>
        {rows.map((j, i) => (
          <tr key={i} className="border-b border-gray-100">
            <td className={cn(td, 'font-mono text-gray-600')}>{j.buku_akun_kode}</td>
            <td className={cn(td, 'text-gray-700')}>{j.akun_nama || '-'}</td>
            <td className={cn(td, 'text-gray-500')}>{j.buku_keterangan}</td>
            <td className={cn(td, 'text-right tabular-nums')}>{Number(j.buku_debet) ? fmtRp(Number(j.buku_debet)) : '-'}</td>
            <td className={cn(td, 'text-right tabular-nums')}>{Number(j.buku_kredit) ? fmtRp(Number(j.buku_kredit)) : '-'}</td>
          </tr>
        ))}
        <tr className="border-t border-gray-300 font-semibold">
          <td className={td} colSpan={3}>Total</td>
          <td className={cn(td, 'text-right tabular-nums')}>{fmtRp(totDebet)}</td>
          <td className={cn(td, 'text-right tabular-nums')}>{fmtRp(totKredit)}</td>
        </tr>
      </tbody>
    </table>
  )
}
