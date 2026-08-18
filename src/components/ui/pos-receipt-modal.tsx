import { useEffect, useState } from 'react'
import { Printer } from 'lucide-react'
import { API, apiFetch } from '@/lib/api'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'

// ─── PosReceiptModal ────────────────────────────────────────────────────────
// Faktur/receipt POS yang bisa dipakai ulang: fetch data via pos/receipt,
// tampilkan layout struk, dan cetak ke window baru. Dipakai di POS (setelah post)
// dan di All Transaction (re-print).

export interface ReceiptData {
  header: {
    pos_no: string; pos_tanggal: string; pos_cust_no: string | null; pos_cust_nama: string | null
    pos_subtotal: string | number; pos_diskon: string | number; pos_ppn: string | number
    pos_total: string | number; pos_bayar: string | number; pos_kembalian: string | number
    pos_date_create: string | null
    pos_voucher_serial?: string | null; pos_voucher_nama?: string | null
    pos_type?: string
  }
  lines: { posline_nama: string; posline_qty: string | number; posline_harga: string | number; posline_dpp: string | number; posline_total: string | number; posline_diskon_value: string | number; posline_diskon_ref?: string | null; posline_sumber?: string | null; posline_kategori?: string | null; kategori_display?: string | null }[]
  /** bank_group = nama bank ringkas hasil pencocokan backend ke master bank. */
  payments: { pay_method: string; pay_method_kode?: string | null; pay_type: string | null; pay_amount: string | number; pay_bank: string | null; bank_group?: string | null; pay_gv_no: string | null }[]
  company: { cabang_nama?: string; cabang_pt?: string; cabang_alamat?: string; cabang_npwp?: string; cabang_phone?: string; cabang_fax?: string }
  customer: { alamat: string }
  kasir: string
}

function fmtRp(n: number): string { return n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) }
function fmtTgl(s: string | null): string { if (!s) return '-'; return s.replace('T', ' ').slice(0, 16) }

// URL absolut logo (public/logo-miracle.png) supaya tetap termuat di window print.
const LOGO_URL = `${window.location.origin}${import.meta.env.BASE_URL}logo-miracle.png`

// Cetak lewat <iframe> tersembunyi (bukan window.open): tidak kena popup blocker,
// dan render terjamin karena dokumen di-inject via srcdoc lalu dicetak setelah load.
function printReceipt() {
  const el = document.getElementById('pos-receipt-print')
  if (!el) return

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Faktur</title><style>
    body,table,td,th,div,span{font-family:'Courier New',monospace;font-size:12px;color:#000;margin:0}
    body{padding:8px}
    table{width:100%;border-collapse:collapse} td,th{padding:2px 4px}
    .r{text-align:right} .c{text-align:center} .b{font-weight:bold}
    hr{border:none;border-top:1px dashed #000;margin:6px 0}
    img{max-width:150px;height:auto}
    @media print{@page{margin:8mm}}
  </style></head><body>${el.innerHTML}</body></html>`

  // Hapus iframe cetak sebelumnya bila masih ada.
  document.getElementById('pos-receipt-iframe')?.remove()

  const iframe = document.createElement('iframe')
  iframe.id = 'pos-receipt-iframe'
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)

  let done = false
  const go = () => {
    if (done) return
    done = true
    const win = iframe.contentWindow
    if (!win) return
    win.focus()
    win.print()
    // Bersihkan iframe setelah dialog print ditutup (afterprint) atau via fallback.
    win.onafterprint = () => iframe.remove()
    setTimeout(() => iframe.remove(), 60000)
  }

  const doc = iframe.contentWindow?.document
  if (!doc) { iframe.remove(); return }
  doc.open()
  doc.write(html)
  doc.close()

  // Tunggu logo termuat agar tidak tercetak kosong; fallback bila event tak firing.
  const img = doc.querySelector('img')
  if (img && !img.complete) {
    img.onload = go
    img.onerror = go
    setTimeout(go, 2000)
  } else {
    setTimeout(go, 300)
  }
}

interface Props {
  /** pos_id transaksi yang mau ditampilkan; null → modal tertutup. */
  posId: number | null
  onClose: () => void
}

export default function PosReceiptModal({ posId, onClose }: Props) {
  const [receipt, setReceipt] = useState<ReceiptData | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!posId) { setReceipt(null); return }
    let alive = true
    setLoading(true)
    apiFetch<{ success: boolean } & ReceiptData>(`${API.posReceipt}?pos_id=${posId}`)
      .then(r => { if (alive && r.success) setReceipt(r) })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [posId])

  return (
    <Modal open={posId != null} onClose={onClose} title="Faktur" width={620} centered bodyPadding
      footer={
        <div className="flex items-center justify-end gap-2 w-full">
          <Button variant="ghost" size="sm" onClick={onClose}>Tutup</Button>
          <Button size="sm" onClick={printReceipt} disabled={!receipt} className="gap-1.5"><Printer size={14} /> Cetak</Button>
        </div>
      }
    >
      {loading && !receipt ? (
        <p className="py-8 text-center text-[12px] text-gray-400">Memuat faktur…</p>
      ) : receipt ? (() => {
        const rc = receipt
        const co = rc.company ?? {}
        const tgl = rc.header.pos_date_create || rc.header.pos_tanggal
        // Paket: harga sudah termasuk PPN (diekstrak, bukan ditambah di atas DPP)
        // → Sub Total tidak relevan, dan Net Amount per baris = posline_total.
        const isPaketFaktur = rc.header.pos_type === 'Paket'
        // Kolom KATEGORI (Medis / Anti Aging / Non Medis / Surgery / Cek Lab, dst)
        // hanya ditampilkan di faktur Treatment & Paket — di Retail semua baris
        // kategorinya sama ('Retail') jadi tidak informatif.
        const showKategori = rc.header.pos_type === 'Treatment' || isPaketFaktur
        // Baris Ambil Paket (AP): dikecualikan dari pos_total header (bukan
        // tagihan kas — dibayar dari deposit paket saat beli). Tapi customer
        // tetap harus melihat NILAI barang yang diambil di struk. Karena itu,
        // Grand Total di sini dihitung dari Σ Net Amount baris (posline_total /
        // posline_dpp), BUKAN dari pos_total header — pos_total di database
        // TETAP mencerminkan tagihan kas (dipakai laporan keuangan), tidak diubah.
        const hasApLine = rc.lines.some(l => (l.posline_sumber ?? '') === 'AP')
        // Σ NET AMOUNT baris = posline_total (sudah termasuk PPN), konsisten dgn
        // kolom NET AMOUNT di tabel & Grand Total di ringkasan.
        const netAmountTotal = rc.lines.reduce((s, l) => s + Number(l.posline_total), 0)
        const ppnDisplay = hasApLine
          ? rc.lines.reduce((s, l) => s + (Number(l.posline_total) - Number(l.posline_dpp)), 0)
          : Number(rc.header.pos_ppn)
        const grandTotalDisplay = hasApLine ? netAmountTotal : Number(rc.header.pos_total)
        return (
          <div id="pos-receipt-print" className="font-mono text-[12px] text-gray-900 leading-relaxed">
            {/* Kop perusahaan — logo kiri + info rata kiri (seperti faktur cetak) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <img src={LOGO_URL} alt="Miracle" style={{ width: 150, height: 'auto', flexShrink: 0 }} />
              <div style={{ lineHeight: 1.35 }}>
                <div className="b" style={{ fontWeight: 700 }}>{co.cabang_pt || 'MIRACLE'}</div>
                {co.cabang_alamat && <div>{co.cabang_alamat}</div>}
                {co.cabang_npwp && <div>NPWP. {co.cabang_npwp}</div>}
                {(co.cabang_phone || co.cabang_fax) && <div>Telp: {co.cabang_phone}{co.cabang_fax ? ` | Fax ${co.cabang_fax}` : ''}</div>}
              </div>
            </div>
            <hr />
            <table>
              <tbody>
                <tr><td>No. Faktur</td><td className="b">{rc.header.pos_no}</td><td className="r">Tanggal</td><td className="r">{fmtTgl(tgl)}</td></tr>
                <tr><td>Customer</td><td>{rc.header.pos_cust_nama} <span style={{ color: '#666' }}>{rc.header.pos_cust_no}</span></td><td className="r">Kasir</td><td className="r">{rc.kasir}</td></tr>
                {rc.header.pos_voucher_serial && (
                  <tr><td>Voucher</td><td colSpan={3}>{rc.header.pos_voucher_nama} <span style={{ color: '#666' }}>({rc.header.pos_voucher_serial})</span></td></tr>
                )}
              </tbody>
            </table>
            <div className="c b" style={{ margin: '4px 0' }}>RECEIPT</div>
            <hr />
            <table>
              <thead>
                <tr className="b">
                  <td>ITEM NAME</td>
                  {showKategori && <td>KATEGORI</td>}
                  <td className="r">QTY</td><td className="r">UNIT PRICE</td>
                  {!isPaketFaktur && <td className="r">SUB TOTAL</td>}
                  <td className="r">DISKON</td><td className="r">NET AMOUNT</td>
                </tr>
              </thead>
              <tbody>
                {rc.lines.map((l, i) => {
                  const qty = Number(l.posline_qty), harga = Number(l.posline_harga)
                  const disc = Number(l.posline_diskon_value)
                  // Nama skema diskon + persentasenya (mis. "Birthday Discount 15%")
                  // ditampilkan di BAWAH nama item, dalam kurung & italic — bukan di
                  // kolom DISKON (kolom itu tetap murni angka, sejajar dgn kolom lain).
                  // Persentase dihitung dari bruto baris (qty × harga), sama seperti
                  // dulu sebelum dipindah ke sini.
                  const diskonRef = (l.posline_diskon_ref ?? '').trim()
                  const bruto = qty * harga
                  const diskonPct = bruto > 0 ? (disc / bruto) * 100 : 0
                  const diskonLabel = [diskonRef, diskonPct > 0 ? `${diskonPct.toFixed(diskonPct % 1 === 0 ? 0 : 2)}%` : '']
                    .filter(Boolean).join(' ')
                  return (
                    <tr key={i}>
                      <td>
                        {l.posline_nama}
                        {disc > 0 && diskonLabel !== '' && (
                          <div style={{ fontSize: 10, fontStyle: 'italic', color: '#555' }}>({diskonLabel})</div>
                        )}
                      </td>
                      {showKategori && <td>{l.kategori_display || l.posline_kategori || '-'}</td>}
                      <td className="r">{qty}</td>
                      <td className="r">{fmtRp(harga)}</td>
                      {!isPaketFaktur && <td className="r">{fmtRp(qty * harga)}</td>}
                      <td className="r">{disc > 0 ? `(${fmtRp(disc)})` : '-'}</td>
                      {/* NET AMOUNT = nilai yang DIBAYAR baris ini (PPN sudah di
                          dalamnya), bukan DPP — supaya kolom ini menjumlah tepat
                          ke Grand Total yang juga sudah termasuk PPN. Split
                          DPP/PPN-nya ditampilkan di ringkasan bawah. */}
                      <td className="r">{fmtRp(Number(l.posline_total))}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <hr />
            {/* Tanda tangan Pembeli di kiri, ringkasan total di kanan — sejajar
                seperti faktur cetak yang sudah dipakai (lihat contoh fisik). */}
            <table>
              <tbody>
                <tr>
                  <td style={{ width: '45%', verticalAlign: 'top', textAlign: 'center' }}>
                    <div style={{ marginTop: 4 }}>Pembeli,</div>
                    <div style={{ height: 44 }} />
                    <div>(________________________)</div>
                  </td>
                  <td style={{ width: '55%', verticalAlign: 'top' }}>
                    <table>
                      <tbody>
                        {/* Sub Total sengaja tidak dicetak — membingungkan pembeli
                            karena nilainya gross (sebelum diskon), sementara yang
                            dibayar = Grand Total. Diskon per baris sudah tampil di
                            kolom DISKON & nama skemanya di bawah nama item. */}
                        {Number(rc.header.pos_diskon) > 0 && (
                          <tr><td></td><td className="r">Total Diskon :</td><td className="r">({fmtRp(Number(rc.header.pos_diskon))})</td></tr>
                        )}
                        <tr><td></td><td className="r">Total Amount :</td><td className="r b">{fmtRp(grandTotalDisplay - ppnDisplay)}</td></tr>
                        <tr><td></td><td className="r">Tax (PPN) :</td><td className="r">{fmtRp(ppnDisplay)}</td></tr>
                        <tr><td></td><td className="r b">Grand Total :</td><td className="r b">{fmtRp(grandTotalDisplay)}</td></tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
              </tbody>
            </table>
            {hasApLine && (
              <div style={{ fontSize: 11, fontStyle: 'italic' }}>* Dibayar via Deposit Paket (Customer Account) — bukan tagihan baru.</div>
            )}
            <hr />
            <table>
              <tbody>
                {rc.payments.map((p, i) => {
                  // pay_type/pay_method enum lama tak punya "Customer Account" (fallback
                  // ke Cash) — pay_method_kode simpan nilai aslinya, prioritaskan itu.
                  const isCustAcc = (p.pay_method_kode ?? '').toUpperCase() === 'CUSTOMER ACCOUNT'
                  const label = isCustAcc ? 'Customer Account' : (p.pay_type || p.pay_method)
                  return (
                    // Bank ditampilkan sbg GROUP saja (mis. "BCA"), bukan nama
                    // rekening panjang — backend yang mencocokkannya ke master bank.
                    <tr key={i}><td>{label}{p.bank_group ? ` (${p.bank_group})` : ''}{p.pay_gv_no ? ` ${p.pay_gv_no}` : ''}</td><td className="r">{fmtRp(Number(p.pay_amount))}</td></tr>
                  )
                })}
                <tr><td>Kembalian</td><td className="r">{fmtRp(Number(rc.header.pos_kembalian))}</td></tr>
              </tbody>
            </table>
            <hr />
            <div style={{ fontSize: 11 }}>PERHATIAN: BARANG-BARANG YANG SUDAH DIBELI TIDAK DAPAT DITUKAR/DIKEMBALIKAN KECUALI ADA PERJANJIAN</div>
          </div>
        )
      })() : (
        <p className="py-8 text-center text-[12px] text-gray-400">Faktur tidak dapat dimuat.</p>
      )}
    </Modal>
  )
}
