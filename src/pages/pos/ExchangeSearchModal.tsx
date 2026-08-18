import { useState, useCallback, useEffect } from 'react'
import { toast } from 'sonner'
import { Search, X, ArrowLeft, RefreshCw, PackageOpen } from 'lucide-react'

import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { API, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'

interface SearchRow {
  pos_id: string | number
  pos_no: string
  pos_tanggal: string
  pos_cust_nama: string | null
  pos_cust_no: string | null
  pos_cust_acc: string | null
  pos_total: string | number
}

interface LineRow {
  posline_id: string | number
  posline_kode: string
  posline_nama: string
  posline_satuan: string | null
  posline_qty: string | number
  posline_harga: string | number
  posline_gudang: string | null
  posline_kategori: string | null
  posline_diskon_value: string | number
  posline_diskon_ref: string | null
  already_returned: number
  returnable_qty: number
}

/** Baris yang dikirim balik ke PosPage untuk ditambahkan ke keranjang sbg
 * baris retur (qty negatif, retur_of terisi). diskon_pct/diskon_ref murni
 * tampilan (server SELALU men-derive ulang nilai retur dari baris asli saat
 * Post — lihat Pos::validateExchangeLines()), tapi tanpa ini kolom Diskon di
 * keranjang tampak kosong/0% walau baris asal aslinya kena diskon. */
export interface ExchangeReturnPick {
  posline_id: number
  kode: string
  nama: string
  satuan: string
  harga: number
  gudang: string
  kategori: string
  qty: number
  diskon_pct: number
  diskon_ref: string
}

/** Identitas customer pemilik faktur asal — dipakai PosPage utk mengisi
 * otomatis Customer/Party ID/Nama supaya transaksi tukar tidak salah tertaut
 * ke customer yang sedang aktif di layar (kasir mungkin belum pilih siapa2). */
export interface ExchangeOrigCustomer {
  cust_acc: string
  party_id: string
  nama: string
}

interface Props {
  open: boolean
  onClose: () => void
  cabang: string
  /** Dipanggil dgn baris terpilih + info invoice & customer asal, saat kasir klik "Tambahkan ke Keranjang". */
  onPick: (picks: ExchangeReturnPick[], origPosNo: string, cust: ExchangeOrigCustomer) => void
}

const fmtRp = (n: number | string) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: 0 })
const fmtTgl = (s: string) => {
  const d = new Date(s)
  if (isNaN(d.getTime())) return s
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
}

/**
 * Tukar Barang — cari faktur Retail Invoiced (mirip pola Recall, tapi utk
 * transaksi yang SUDAH diposting), lalu pilih baris & qty yang mau diretur.
 * Hasil pilihan dikirim balik ke PosPage sbg baris retur (qty negatif) yang
 * ditambahkan ke keranjang berjalan — barang pengganti ditambahkan terpisah
 * lewat alur tambah-item biasa. Selisih (retur vs barang baru) diselesaikan
 * di modal Pembayaran yang sama seperti transaksi normal.
 */
export default function ExchangeSearchModal({ open, onClose, cabang, onPick }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchRow[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedInvoice, setSelectedInvoice] = useState<SearchRow | null>(null)
  const [lines, setLines] = useState<LineRow[]>([])
  const [linesLoading, setLinesLoading] = useState(false)
  const [qtyByLine, setQtyByLine] = useState<Record<string, string>>({})
  const [checkedByLine, setCheckedByLine] = useState<Record<string, boolean>>({})

  const search = useCallback(async () => {
    if (!cabang) return
    setLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: SearchRow[] }>(
        `${API.posExchangeSearch}?cabang=${encodeURIComponent(cabang)}&query=${encodeURIComponent(query)}`
      )
      setResults(r.success ? (r.results ?? []) : [])
    } catch { toast.error('Gagal mencari faktur.'); setResults([]) }
    finally { setLoading(false) }
  }, [cabang, query])

  useEffect(() => { if (open) void search() }, [open, search])
  useEffect(() => {
    if (!open) { setQuery(''); setResults([]); setSelectedInvoice(null); setLines([]); setQtyByLine({}); setCheckedByLine({}) }
  }, [open])

  async function pickInvoice(row: SearchRow) {
    setSelectedInvoice(row)
    setLinesLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; message?: string; lines: LineRow[] }>(
        `${API.posExchangeLines}?pos_id=${row.pos_id}`
      )
      if (!r.success) { toast.error(r.message || 'Gagal memuat baris faktur.'); setSelectedInvoice(null); return }
      const returnable = (r.lines ?? []).filter(l => l.returnable_qty > 0)
      setLines(returnable)
      const qtyInit: Record<string, string> = {}
      returnable.forEach(l => { qtyInit[String(l.posline_id)] = String(l.returnable_qty) })
      setQtyByLine(qtyInit)
      setCheckedByLine({})
    } catch { toast.error('Gagal memuat baris faktur.'); setSelectedInvoice(null) }
    finally { setLinesLoading(false) }
  }

  function backToSearch() { setSelectedInvoice(null); setLines([]) }

  function toggleCheck(id: string) { setCheckedByLine(prev => ({ ...prev, [id]: !prev[id] })) }

  function handleAdd() {
    if (!selectedInvoice) return
    const picks: ExchangeReturnPick[] = []
    for (const l of lines) {
      const id = String(l.posline_id)
      if (!checkedByLine[id]) continue
      const qtyRaw = parseFloat(qtyByLine[id] ?? '0') || 0
      const qty = Math.min(Math.max(0, qtyRaw), l.returnable_qty)
      if (qty <= 0) continue
      // Diskon% dihitung dari NILAI ASLI (bruto qty penuh × harga), bukan
      // qty yang diretur sekarang — persentasenya tetap sama walau retur
      // parsial (mis. diskon 15% tetap 15%, terlepas beli 5 retur 2).
      const qtyAsli = Math.abs(Number(l.posline_qty) || 0)
      const bruto = qtyAsli * Number(l.posline_harga)
      const diskonPct = bruto > 0 ? Math.min(100, Math.max(0, Number(l.posline_diskon_value) / bruto * 100)) : 0
      picks.push({
        posline_id: Number(l.posline_id), kode: l.posline_kode, nama: l.posline_nama,
        satuan: l.posline_satuan ?? '', harga: Number(l.posline_harga), gudang: l.posline_gudang ?? '',
        kategori: l.posline_kategori ?? '', qty,
        diskon_pct: diskonPct, diskon_ref: l.posline_diskon_ref ?? '',
      })
    }
    if (picks.length === 0) { toast.error('Pilih minimal satu baris & isi qty retur.'); return }
    onPick(picks, selectedInvoice.pos_no, {
      cust_acc: selectedInvoice.pos_cust_acc ?? '',
      party_id: selectedInvoice.pos_cust_no ?? '',
      nama: selectedInvoice.pos_cust_nama ?? '',
    })
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} width={720} centered bodyPadding
      title="Tukar Barang"
      subtitle={selectedInvoice
        ? `Pilih baris & qty yang diretur dari faktur ${selectedInvoice.pos_no}`
        : `Cari faktur Retail yang sudah selesai di cabang ${cabang || '—'}`}
      footer={
        <div className="flex items-center justify-between w-full">
          {selectedInvoice ? (
            <Button variant="ghost" size="sm" onClick={backToSearch} className="gap-1.5">
              <ArrowLeft size={14} /> Cari faktur lain
            </Button>
          ) : <span />}
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>Batal</Button>
            {selectedInvoice && (
              <Button variant="primary" size="sm" onClick={handleAdd}>Tambahkan ke Keranjang</Button>
            )}
          </div>
        </div>
      }
    >
      {!selectedInvoice ? (
        <>
          <div className="px-4 pt-3 pb-2 flex items-center gap-2 border-b border-gray-200">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <Input value={query} onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') void search() }}
                placeholder="Cari no. faktur / nama customer..."
                className="h-8 pl-8 pr-8" style={{ fontSize: 13 }} />
              {query && (
                <button type="button" onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                  <X size={14} />
                </button>
              )}
            </div>
            <Button variant="ghost" size="sm" onClick={() => void search()} disabled={loading} className="gap-1.5">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Cari
            </Button>
          </div>
          <div className="max-h-[52vh] overflow-y-auto">
            {loading ? (
              <div className="text-center text-gray-400 py-14 text-[13px]">Memuat…</div>
            ) : results.length === 0 ? (
              <div className="text-center text-gray-400 py-14">
                <PackageOpen className="w-7 h-7 mx-auto mb-2 text-gray-300" />
                <div className="text-[13px]">Tidak ada faktur Retail yang cocok.</div>
              </div>
            ) : (
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 z-10">
                  <tr className="text-[11px] uppercase tracking-wide text-gray-500">
                    <th className="text-left font-semibold px-4 py-1.5">No. Faktur</th>
                    <th className="text-left font-semibold px-3 py-1.5">Customer</th>
                    <th className="text-left font-semibold px-3 py-1.5 w-[110px]">Tanggal</th>
                    <th className="text-right font-semibold px-4 py-1.5 w-[130px]">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map(r => (
                    <tr key={r.pos_id} onClick={() => void pickInvoice(r)}
                      className="border-b border-gray-100 hover:bg-brand-50 cursor-pointer">
                      <td className="px-4 py-1.5 font-mono text-gray-900">{r.pos_no}</td>
                      <td className="px-3 py-1.5 text-gray-700">{r.pos_cust_nama || '-'}</td>
                      <td className="px-3 py-1.5 text-gray-500">{fmtTgl(r.pos_tanggal)}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums text-gray-700">Rp {fmtRp(r.pos_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : (
        <div className="max-h-[58vh] overflow-y-auto">
          {linesLoading ? (
            <div className="text-center text-gray-400 py-14 text-[13px]">Memuat…</div>
          ) : lines.length === 0 ? (
            <div className="text-center text-gray-400 py-14">
              <PackageOpen className="w-7 h-7 mx-auto mb-2 text-gray-300" />
              <div className="text-[13px]">Tidak ada baris yang bisa ditukar di faktur ini (semua sudah diretur).</div>
            </div>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 z-10">
                <tr className="text-[11px] uppercase tracking-wide text-gray-500">
                  <th className="w-10 px-4 py-1.5"></th>
                  <th className="text-left font-semibold px-3 py-1.5">Item</th>
                  <th className="text-right font-semibold px-3 py-1.5 w-[110px]">Harga</th>
                  <th className="text-right font-semibold px-3 py-1.5 w-[100px]">Sisa Retur</th>
                  <th className="text-right font-semibold px-4 py-1.5 w-[110px]">Qty Retur</th>
                </tr>
              </thead>
              <tbody>
                {lines.map(l => {
                  const id = String(l.posline_id)
                  const checked = !!checkedByLine[id]
                  return (
                    <tr key={id} className={cn('border-b border-gray-100', checked && 'bg-brand-50')}>
                      <td className="px-4 py-1.5 text-center">
                        <input type="checkbox" checked={checked} onChange={() => toggleCheck(id)}
                          className="align-middle accent-brand-600" />
                      </td>
                      <td className="px-3 py-1.5 text-gray-900">{l.posline_nama}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-gray-700">Rp {fmtRp(l.posline_harga)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-gray-500">{l.returnable_qty}</td>
                      <td className="px-4 py-1.5 text-right">
                        <input type="number" min={0} max={l.returnable_qty} step={1}
                          disabled={!checked}
                          value={qtyByLine[id] ?? ''}
                          onChange={e => setQtyByLine(prev => ({ ...prev, [id]: e.target.value }))}
                          className="h-7 w-20 px-2 text-right text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-400" />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </Modal>
  )
}
