import { useState, useEffect, useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Tag, Search, X } from 'lucide-react'

import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { API, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'

interface DiskonItem {
  adiskonit_role: string
  adiskonit_produk: string
  item_nama: string | null
  adiskonit_qty: string | number
  adiskonit_discount: string | number
  adiskonit_disc_mode: 'Persen' | 'Rupiah'
  adiskonit_lineheader: string | number | null
}

/** Baris dari GET /api/all-diskon/active. */
interface DiskonRow {
  adiskon_id: string
  adiskon_no: string
  adiskon_name: string
  adiskon_type: 'Simple Discount' | 'Quantity Discount' | 'Mix and Match' | 'Gift Voucher'
  adiskon_akumulatif: string
  dgroup_kode: string | null
  dgroup_nama: string | null
  event_name: string | null
  adiskonc_datefrom: string
  adiskonc_dateto: string
  item_count: string | number
  items: DiskonItem[]
}

/** Baris dari GET /api/trade-agreement/active — Birthday Discount. Item &
 * diskonnya dari Simple Discount yang sama (new_alldiskon_item), tanggalnya
 * NULL kalau ta_all_cabang_forever='Y' (selalu berlaku, tak pernah expire). */
interface TaRow {
  ta_id: string
  ta_no: string
  ta_name: string
  ta_type: 'Birthday Discount'
  ta_alldiskon_ref: string | null
  tac_datefrom: string | null
  tac_dateto: string | null
  items: DiskonItem[]
}

/** Satu baris tampilan = satu (item × skema diskon), hasil "flatten" dari
 * All Diskon MAUPUN Trade Agreement — supaya kasir bisa cari langsung per
 * nama produk/treatment lintas kedua sumber sekaligus. */
interface FlatRow {
  key: string
  itemNama: string
  discLabel: string
  discNama: string
  /** Asal skema — dipisah dari discType supaya kasir tahu ini "diskon biasa"
   * atau "Trade Agreement" (aturan aktifnya beda: TA butuh syarat ulang tahun). */
  source: 'All Diskon' | 'Trade Agreement'
  /** Mekanisme diskonnya — tipe All Diskon apa adanya, atau 'Birthday Discount'
   * utk baris Trade Agreement (saat ini satu-satunya tipe TA). */
  discType: DiskonRow['adiskon_type'] | 'Birthday Discount'
  /** null = selalu berlaku (ta_all_cabang_forever), tidak pernah expire. */
  dateFrom: string | null
  dateTo: string | null
}

interface Props {
  open: boolean
  onClose: () => void
  /** Cabang aktif kasir — daftar dibatasi ke cabang ini. */
  cabang: string
}

const PAGE_SIZE = 20

const typeBadge = (t: string) => {
  switch (t) {
    case 'Mix and Match':      return 'bg-purple-100 text-purple-700'
    case 'Quantity Discount':  return 'bg-amber-100 text-amber-700'
    case 'Simple Discount':    return 'bg-blue-100 text-blue-700'
    case 'Birthday Discount':  return 'bg-pink-100 text-pink-700'
    default:                   return 'bg-gray-100 text-gray-600'
  }
}

const sourceBadge = (s: FlatRow['source']) =>
  s === 'Trade Agreement' ? 'bg-pink-50 text-pink-700 border border-pink-200' : 'bg-indigo-50 text-indigo-700 border border-indigo-200'

const fmtRp = (n: number | string) =>
  Number(n).toLocaleString('id-ID', { maximumFractionDigits: 0 })

const fmtTgl = (s: string) => {
  const d = new Date(s)
  if (isNaN(d.getTime())) return s
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
}

const itemLabel = (it: DiskonItem) => it.item_nama?.trim() || it.adiskonit_produk

const discLabel = (it: DiskonItem) =>
  it.adiskonit_disc_mode === 'Rupiah'
    ? `Rp ${fmtRp(it.adiskonit_discount)}`
    : `${Number(it.adiskonit_discount)}%`

function flattenDiskon(rows: DiskonRow[]): FlatRow[] {
  const out: FlatRow[] = []
  rows.forEach(r => {
    r.items.forEach((it, i) => {
      out.push({
        key: `ad-${r.adiskon_id}-${i}`,
        itemNama: itemLabel(it),
        discLabel: discLabel(it),
        discNama: r.adiskon_name,
        source: 'All Diskon',
        discType: r.adiskon_type,
        dateFrom: r.adiskonc_datefrom,
        dateTo: r.adiskonc_dateto,
      })
    })
  })
  return out
}

function flattenTa(rows: TaRow[]): FlatRow[] {
  const out: FlatRow[] = []
  rows.forEach(r => {
    r.items.forEach((it, i) => {
      out.push({
        key: `ta-${r.ta_id}-${i}`,
        itemNama: itemLabel(it),
        discLabel: discLabel(it),
        discNama: r.ta_name,
        source: 'Trade Agreement',
        discType: 'Birthday Discount',
        dateFrom: r.tac_datefrom,
        dateTo: r.tac_dateto,
      })
    })
  })
  return out
}

/**
 * Show Diskon — daftar ITEM yang sedang kena diskon hari ini di cabang aktif
 * kasir, satu baris per (item, skema diskon). UNION dua sumber:
 *   - All Diskon (Simple/Quantity/Mix and Match) — GET /api/all-diskon/active
 *   - Trade Agreement (Birthday Discount)        — GET /api/trade-agreement/active
 * Beda dari tampilan admin (dikelompokkan per skema) — di sini kasir cari per
 * NAMA PRODUK/TREATMENT, langsung lihat diskonnya berapa, nama skemanya apa,
 * dan berlaku sampai kapan. Read-only.
 *
 * Birthday Discount TIDAK menjamin aktif untuk SEMUA customer — hanya untuk
 * yang ulang tahun bulan berjalan (lihat TradeAgreement::resolvePosTa()).
 * Baris Birthday Discount diberi keterangan itu di kolom Berlaku Sampai.
 */
export default function PosDiskonModal({ open, onClose, cabang }: Props) {
  const [diskonRows, setDiskonRows] = useState<DiskonRow[]>([])
  const [taRows, setTaRows] = useState<TaRow[]>([])
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)

  const load = useCallback(async () => {
    if (!cabang) return
    setLoading(true)
    try {
      const [dRes, tRes] = await Promise.all([
        apiFetch<{ success: boolean; results: DiskonRow[] }>(
          `${API.allDiskonActive}?cabang=${encodeURIComponent(cabang)}`),
        apiFetch<{ success: boolean; results: TaRow[] }>(
          `${API.tradeAgreementActive}?cabang=${encodeURIComponent(cabang)}`),
      ])
      setDiskonRows(dRes.success ? (dRes.results ?? []) : [])
      setTaRows(tRes.success ? (tRes.results ?? []) : [])
      if (!dRes.success && !tRes.success) toast.error('Gagal memuat daftar diskon.')
    } catch {
      toast.error('Gagal memuat daftar diskon.')
      setDiskonRows([]); setTaRows([])
    } finally { setLoading(false) }
  }, [cabang])

  useEffect(() => { if (open) void load() }, [open, load])
  useEffect(() => { if (!open) { setQuery(''); setPage(1) } }, [open])
  // Cari ulang → selalu kembali ke halaman 1, kalau tidak bisa "nyangkut" di
  // halaman yang sudah di luar jangkauan hasil filter baru.
  useEffect(() => { setPage(1) }, [query])

  const flatRows = useMemo(() => {
    const out = [...flattenDiskon(diskonRows), ...flattenTa(taRows)]
    // Nama item dulu, biar produk yang sama (dari sumber manapun) tampil berdekatan.
    out.sort((a, b) => a.itemNama.localeCompare(b.itemNama, 'id'))
    return out
  }, [diskonRows, taRows])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return flatRows
    return flatRows.filter(r =>
      r.itemNama.toLowerCase().includes(q) || r.discNama.toLowerCase().includes(q))
  }, [flatRows, query])

  const totalPage = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageRows = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page],
  )

  return (
    <Modal open={open} onClose={onClose} width={1120} centered bodyPadding
      title="Show Diskon"
      subtitle={`Item yang sedang kena diskon hari ini di cabang ${cabang || '—'} — termasuk Trade Agreement.`}
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-[12px] text-gray-500">
            {filtered.length > 0
              ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, filtered.length)} dari ${filtered.length} baris`
              : `0 dari ${flatRows.length} baris`}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}>Sebelumnya</Button>
            <span className="text-[12px] text-gray-500 tabular-nums">{page} / {totalPage}</span>
            <Button variant="outline" size="sm" disabled={page >= totalPage}
              onClick={() => setPage(p => Math.min(totalPage, p + 1))}>Berikutnya</Button>
            <Button variant="ghost" size="sm" onClick={onClose}>Tutup</Button>
          </div>
        </div>
      }
    >
      <div className="px-4 pt-3 pb-2 flex items-center gap-2 border-b border-gray-200">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <Input value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Cari nama produk / treatment / nama diskon... (mis. Krim Malam 2)"
            className="h-8 pl-8 pr-8" style={{ fontSize: 13 }} />
          {query && (
            <button type="button" onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
              <X size={14} />
            </button>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading} className="gap-1.5">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Muat ulang
        </Button>
      </div>

      <div className="max-h-[58vh] overflow-y-auto">
        {loading && flatRows.length === 0 ? (
          <div className="text-center text-gray-400 py-14 text-[13px]">Memuat…</div>
        ) : flatRows.length === 0 ? (
          <div className="text-center text-gray-400 py-14">
            <Tag className="w-7 h-7 mx-auto mb-2 text-gray-300" />
            <div className="text-[13px]">Tidak ada item yang sedang kena diskon hari ini di cabang ini.</div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center text-gray-400 py-14">
            <Search className="w-7 h-7 mx-auto mb-2 text-gray-300" />
            <div className="text-[13px]">Tidak ada item/diskon yang cocok dengan "{query}".</div>
          </div>
        ) : (
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 z-10">
              <tr className="text-[11px] uppercase tracking-wide text-gray-500">
                <th className="text-left font-semibold px-4 py-1.5">Item</th>
                <th className="text-right font-semibold px-3 py-1.5 w-[100px] whitespace-nowrap">Diskon</th>
                <th className="text-left font-semibold px-3 py-1.5 w-[220px] whitespace-nowrap">Nama Diskon</th>
                <th className="text-left font-semibold px-3 py-1.5 w-[130px] whitespace-nowrap">Sumber</th>
                <th className="text-left font-semibold px-3 py-1.5 w-[130px] whitespace-nowrap">Tipe</th>
                <th className="text-right font-semibold px-4 py-1.5 w-[210px] whitespace-nowrap">Berlaku Sampai</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map(r => (
                <tr key={r.key} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="px-4 py-1.5 text-gray-900">{r.itemNama}</td>
                  <td className="px-3 py-1.5 text-right">
                    <span className="font-semibold text-green-700">{r.discLabel}</span>
                  </td>
                  <td className="px-3 py-1.5 text-gray-700 truncate max-w-[220px]" title={r.discNama}>
                    {r.discNama}
                  </td>
                  <td className="px-3 py-1.5">
                    <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap', sourceBadge(r.source))}>
                      {r.source}
                    </span>
                  </td>
                  <td className="px-3 py-1.5">
                    <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap', typeBadge(r.discType))}>
                      {r.discType}
                    </span>
                  </td>
                  <td className="px-4 py-1.5 text-right text-gray-500 whitespace-nowrap">
                    {r.discType === 'Birthday Discount' ? (
                      r.dateFrom && r.dateTo
                        ? <span title="Hanya berlaku untuk customer yang ulang tahun bulan transaksi">{fmtTgl(r.dateFrom)} – {fmtTgl(r.dateTo)} · ultah</span>
                        : <span title="Selalu berlaku, hanya untuk customer yang ulang tahun bulan transaksi">Selalu · ultah</span>
                    ) : (
                      r.dateFrom && r.dateTo ? `${fmtTgl(r.dateFrom)} – ${fmtTgl(r.dateTo)}` : '-'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Modal>
  )
}
