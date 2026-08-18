import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Search, PackageSearch } from 'lucide-react'

import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'

interface StokRow {
  stok_id:       string
  stok_produk:   string
  produk_kode:   string | null
  produk_nama:   string | null
  stok_gudang:   string
  gudang_nama:   string | null
  satuan_nama:   string | null
  stok_jumlah:   string | number
  stok_reserved: string | number
  stok_ordered:  string | number
}

interface Props {
  open: boolean
  onClose: () => void
  /** Cabang aktif kasir — stok dibatasi ke cabang ini. */
  cabang: string
}

const PAGE_SIZE = 25

const fmtQty = (n: number | string | null | undefined) => {
  const v = Number(n ?? 0)
  return Number.isInteger(v) ? String(v) : v.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

/**
 * Cek Stok Aktual — lihat stok on-hand per gudang di cabang aktif.
 *
 * Read-only: kasir sering ditanya "barangnya masih ada?" saat melayani, dan
 * sebelumnya harus keluar dari POS ke modul Inventory. Kolom Tersedia =
 * on-hand − reserved, yaitu jumlah yang benar-benar bisa dijual sekarang.
 */
export default function PosStockModal({ open, onClose, cabang }: Props) {
  const [rows, setRows]       = useState<StokRow[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [loading, setLoading] = useState(false)
  const [query, setQuery]     = useState('')
  const [queryInput, setQueryInput] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    if (!cabang) return
    setLoading(true)
    try {
      const body: Record<string, string> = {
        start: String((page - 1) * PAGE_SIZE), limit: String(PAGE_SIZE), cabang,
      }
      if (query) body.query = query
      const r = await apiFetch<{ success: boolean; total: number; results: StokRow[] }>(
        API.stokList, { method: 'POST', body: toFormBody(body) })
      if (r.success) { setRows(r.results ?? []); setTotal(r.total ?? 0) }
      else { setRows([]); setTotal(0) }
    } catch {
      toast.error('Gagal memuat data stok.')
      setRows([]); setTotal(0)
    } finally { setLoading(false) }
  }, [cabang, query, page])

  useEffect(() => { if (open) void load() }, [open, load])
  useEffect(() => { setPage(1) }, [query])
  useEffect(() => {
    if (!open) { setPage(1); return }
    // Fokus ke kotak cari saat modal dibuka — kasir langsung bisa mengetik.
    const t = setTimeout(() => searchRef.current?.focus(), 120)
    return () => clearTimeout(t)
  }, [open])

  const totalPage = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <Modal open={open} onClose={onClose} width={900} centered bodyPadding
      title="Cek Stok Aktual"
      subtitle={`Stok on-hand cabang ${cabang || '—'} per gudang. Tersedia = on-hand dikurangi yang direservasi.`}
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-[12px] text-gray-500">
            {total > 0
              ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} dari ${total} baris`
              : 'Tidak ada data'}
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
        <Input ref={searchRef} value={queryInput} onChange={e => setQueryInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') setQuery(queryInput) }}
          placeholder="Cari kode / nama produk..." className="h-8 flex-1" style={{ fontSize: 13 }} />
        <Button variant="outline" size="sm" onClick={() => setQuery(queryInput)} className="gap-1.5">
          <Search size={14} /> Cari
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading} className="gap-1.5">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Muat ulang
        </Button>
      </div>

      <div className="max-h-[52vh] overflow-y-auto overflow-x-auto">
        <table className="w-full min-w-[820px] text-[13px]">
          <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 z-10">
            <tr className="text-[11px] uppercase tracking-wide text-gray-500">
              <th className="text-left font-semibold px-3 py-2 w-[120px] whitespace-nowrap">Kode</th>
              <th className="text-left font-semibold px-3 py-2 whitespace-nowrap">Produk</th>
              <th className="text-left font-semibold px-3 py-2 w-[150px] whitespace-nowrap">Gudang</th>
              <th className="text-right font-semibold px-3 py-2 w-[90px] whitespace-nowrap">On Hand</th>
              <th className="text-right font-semibold px-3 py-2 w-[90px] whitespace-nowrap">Reserved</th>
              <th className="text-right font-semibold px-3 py-2 w-[100px] whitespace-nowrap">Tersedia</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr><td colSpan={6} className="text-center text-gray-400 py-8">Memuat…</td></tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center text-gray-400 py-10">
                  <PackageSearch className="w-6 h-6 mx-auto mb-2 text-gray-300" />
                  {query ? 'Produk tidak ditemukan.' : 'Ketik kode / nama produk untuk mencari.'}
                </td>
              </tr>
            ) : rows.map(s => {
              const onHand   = Number(s.stok_jumlah ?? 0)
              const reserved = Number(s.stok_reserved ?? 0)
              const avail    = onHand - reserved
              return (
                <tr key={s.stok_id} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="px-3 py-2 font-mono text-gray-600 whitespace-nowrap">{s.produk_kode || '-'}</td>
                  <td className="px-3 py-2 text-gray-800 truncate max-w-[240px]">{s.produk_nama || '-'}</td>
                  <td className="px-3 py-2 text-gray-600 whitespace-nowrap">
                    {s.stok_gudang}
                    {s.gudang_nama && <span className="text-gray-400"> · {s.gudang_nama}</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-700">{fmtQty(onHand)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-500">
                    {reserved > 0 ? fmtQty(reserved) : '—'}
                  </td>
                  <td className={cn('px-3 py-2 text-right tabular-nums font-semibold',
                    avail > 0 ? 'text-green-700' : avail < 0 ? 'text-red-600' : 'text-gray-400')}>
                    {fmtQty(avail)}
                    {s.satuan_nama && <span className="ml-1 text-[11px] font-normal text-gray-400">{s.satuan_nama}</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
