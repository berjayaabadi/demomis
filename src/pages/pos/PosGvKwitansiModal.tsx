import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Ticket, Receipt } from 'lucide-react'

import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { API, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'

interface GvRow {
  gift_voucher_no: string
  gift_voucher_cust: string
  gift_voucher_nilai: string | number
  gift_voucher_sisa: string | number
  gift_voucher_type: string | null
  gift_cabang: string
  /** Masa berlaku; null = tidak pernah kedaluwarsa (GV lama / setting nonaktif). */
  gift_voucher_expired: string | null
  atas_nama: string | null
}

interface KwitansiRow {
  kwitansi_no: string
  kwitansi_cust: string
  kode_cust: string
  kwitansi_tanggal: string
  kwitansi_nilai: string | number
  kwitansi_bayar: string | number
  kwitansi_sisa: string | number
  kwitansi_status: string
  kwitansi_cara: string | null
  kwitansi_keterangan: string | null
  no_nota: string | null
  atas_nama: string | null
}

interface Props {
  open: boolean
  onClose: () => void
  /** Cabang aktif kasir — dikirim ke GV (kwitansi tidak difilter cabang). */
  cabang: string
  partyId: string
  custNama: string
}

const fmtRp = (n: number | string) =>
  Number(n).toLocaleString('id-ID', { maximumFractionDigits: 0 })

const fmtTgl = (s: string) => {
  const d = new Date(s)
  if (isNaN(d.getTime())) return s
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
}

/**
 * Cek GV/Kwitansi — saldo Gift Voucher & Kwitansi milik customer terpilih di
 * POS. Dua sumber terpisah (cetak_gift_voucher & cetak_kwitansi), ditampilkan
 * sebagai dua daftar berdampingan supaya kasir bisa cek cepat sebelum
 * menyarankan metode pembayaran ke customer. Read-only.
 */
export default function PosGvKwitansiModal({ open, onClose, cabang, partyId, custNama }: Props) {
  const [gvRows, setGvRows] = useState<GvRow[]>([])
  const [kwRows, setKwRows] = useState<KwitansiRow[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    if (!partyId) return
    setLoading(true)
    try {
      const [gvRes, kwRes] = await Promise.all([
        apiFetch<{ success: boolean; results: GvRow[] }>(
          `${API.posGiftVoucher}?cust=${encodeURIComponent(partyId)}&cabang=${encodeURIComponent(cabang)}`),
        apiFetch<{ success: boolean; results: KwitansiRow[] }>(
          `${API.posKwitansi}?cust=${encodeURIComponent(partyId)}`),
      ])
      setGvRows(gvRes.success ? (gvRes.results ?? []) : [])
      setKwRows(kwRes.success ? (kwRes.results ?? []) : [])
      if (!gvRes.success && !kwRes.success) toast.error('Gagal memuat data GV/Kwitansi.')
    } catch {
      toast.error('Gagal memuat data GV/Kwitansi.')
      setGvRows([]); setKwRows([])
    } finally { setLoading(false); setLoaded(true) }
  }, [partyId, cabang])

  useEffect(() => { if (open) void load() }, [open, load])
  useEffect(() => { if (!open) setLoaded(false) }, [open])

  const gvTotal = gvRows.reduce((s, r) => s + Number(r.gift_voucher_sisa ?? 0), 0)
  const kwTotal = kwRows.reduce((s, r) => s + Number(r.kwitansi_sisa ?? 0), 0)

  return (
    <Modal open={open} onClose={onClose} width={860} centered bodyPadding
      title="Cek GV/Kwitansi"
      subtitle={custNama ? `Saldo milik ${custNama}` : 'Pilih customer terlebih dahulu.'}
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-[12px] text-gray-500">
            Total sisa GV: <strong className="text-gray-700">Rp {fmtRp(gvTotal)}</strong>
            {' · '}Total sisa Kwitansi: <strong className="text-gray-700">Rp {fmtRp(kwTotal)}</strong>
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading || !partyId} className="gap-1.5">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Muat ulang
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>Tutup</Button>
          </div>
        </div>
      }
    >
      {!partyId ? (
        <div className="text-center text-gray-400 py-14">
          <Receipt className="w-7 h-7 mx-auto mb-2 text-gray-300" />
          <div className="text-[13px]">Pilih customer dahulu untuk melihat saldo GV/Kwitansi.</div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 p-4">
          <div>
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
              <Ticket size={13} /> Gift Voucher
            </div>
            <div className="border border-gray-200 rounded max-h-[52vh] overflow-y-auto">
              {loading && !loaded ? (
                <div className="text-center text-gray-400 py-10 text-[13px]">Memuat…</div>
              ) : gvRows.length === 0 ? (
                <div className="text-center text-gray-400 py-10 text-[13px]">Tidak ada Gift Voucher aktif.</div>
              ) : (
                <table className="w-full text-[13px]">
                  <thead className="sticky top-0 bg-gray-50 border-b border-gray-200">
                    <tr className="text-[10px] uppercase tracking-wide text-gray-500">
                      <th className="text-left font-semibold px-3 py-1.5">No. GV</th>
                      <th className="text-right font-semibold px-3 py-1.5">Sisa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gvRows.map(r => (
                      <tr key={r.gift_voucher_no} className={cn('border-b border-gray-100 hover:bg-gray-50')}>
                        <td className="px-3 py-1.5">
                          <div className="text-gray-900">{r.gift_voucher_no}</div>
                          <div className="text-[10px] text-gray-400">
                            {r.gift_voucher_type || '-'} · {r.gift_cabang}
                            {/* Masa berlaku ditandai supaya kasir bisa mengingatkan
                                customer sebelum GV hangus. null = tanpa batas waktu. */}
                            {r.gift_voucher_expired && <> · s/d {fmtTgl(r.gift_voucher_expired)}</>}
                          </div>
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <div className="font-semibold text-green-700 tabular-nums">Rp {fmtRp(r.gift_voucher_sisa)}</div>
                          <div className="text-[10px] text-gray-400 tabular-nums">dari Rp {fmtRp(r.gift_voucher_nilai)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
              <Receipt size={13} /> Kwitansi
            </div>
            <div className="border border-gray-200 rounded max-h-[52vh] overflow-y-auto">
              {loading && !loaded ? (
                <div className="text-center text-gray-400 py-10 text-[13px]">Memuat…</div>
              ) : kwRows.length === 0 ? (
                <div className="text-center text-gray-400 py-10 text-[13px]">Tidak ada Kwitansi aktif.</div>
              ) : (
                <table className="w-full text-[13px]">
                  <thead className="sticky top-0 bg-gray-50 border-b border-gray-200">
                    <tr className="text-[10px] uppercase tracking-wide text-gray-500">
                      <th className="text-left font-semibold px-3 py-1.5">No. Kwitansi</th>
                      <th className="text-right font-semibold px-3 py-1.5">Sisa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {kwRows.map(r => (
                      <tr key={r.kwitansi_no} className={cn('border-b border-gray-100 hover:bg-gray-50')}>
                        <td className="px-3 py-1.5">
                          <div className="text-gray-900">{r.kwitansi_no}</div>
                          <div className="text-[10px] text-gray-400">{fmtTgl(r.kwitansi_tanggal)}{r.kwitansi_cara ? ` · ${r.kwitansi_cara}` : ''}</div>
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <div className="font-semibold text-green-700 tabular-nums">Rp {fmtRp(r.kwitansi_sisa)}</div>
                          <div className="text-[10px] text-gray-400 tabular-nums">dari Rp {fmtRp(r.kwitansi_nilai)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
