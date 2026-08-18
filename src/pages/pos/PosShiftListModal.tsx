import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Printer } from 'lucide-react'

import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { SmallSelect } from '@/components/ui/small-select'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { deviceLabel, fetchAndPrintZReport, type PosShift } from './pos-shift-shared'

interface Props {
  open: boolean
  onClose: () => void
  /** Cabang aktif kasir — daftar dibatasi ke cabang ini. */
  cabang: string
}

const STATUS_OPTS = [
  { value: '',       label: 'Semua Status' },
  { value: 'Open',   label: 'Open' },
  { value: 'Closed', label: 'Closed' },
]

const PAGE_SIZE = 25

/** "09 Agu 14:05" — tanggal+jam ringkas. */
const fmtDateTime = (s: string | null) => {
  if (!s) return '—'
  const d = new Date(String(s).replace(' ', 'T'))
  if (isNaN(d.getTime())) return String(s)
  const p = (n: number) => String(n).padStart(2, '0')
  const bulan = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'][d.getMonth()]
  return `${p(d.getDate())} ${bulan} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** Durasi shift: dari jam buka ke jam tutup (atau ke sekarang bila masih Open). */
const durasi = (openAt: string | null, closeAt: string | null) => {
  if (!openAt) return '—'
  const t0 = new Date(String(openAt).replace(' ', 'T')).getTime()
  const t1 = closeAt ? new Date(String(closeAt).replace(' ', 'T')).getTime() : Date.now()
  if (isNaN(t0) || isNaN(t1)) return '—'
  const mins = Math.max(0, Math.floor((t1 - t0) / 60000))
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}j ${mins % 60}m`
}

/**
 * Daftar Shift — riwayat buka/tutup kas di cabang aktif.
 *
 * Menampilkan jam buka → jam tutup, device, kasir, dan nilai kas. Tombol cetak
 * menghasilkan Z-Report untuk shift Closed dan X-Report (sementara) untuk shift
 * yang masih Open — keduanya lewat endpoint yang sama, server yang menentukan
 * mana yang final (lihat PosDevice::zReport).
 */
export default function PosShiftListModal({ open, onClose, cabang }: Props) {
  const [rows, setRows]       = useState<PosShift[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [loading, setLoading] = useState(false)
  const [status, setStatus]   = useState('')

  const load = useCallback(async () => {
    if (!cabang) return
    setLoading(true)
    try {
      const body: Record<string, string> = {
        start: String((page - 1) * PAGE_SIZE), limit: String(PAGE_SIZE), cabang,
      }
      if (status) body.status = status
      const r = await apiFetch<{ success: boolean; total: number; results: PosShift[] }>(
        API.posShiftList, { method: 'POST', body: toFormBody(body) })
      if (r.success) { setRows(r.results ?? []); setTotal(r.total ?? 0) }
      else { setRows([]); setTotal(0) }
    } catch {
      toast.error('Gagal memuat daftar shift.')
      setRows([]); setTotal(0)
    } finally { setLoading(false) }
  }, [cabang, status, page])

  useEffect(() => { if (open) void load() }, [open, load])
  // Ganti filter → kembali ke halaman 1 (halaman lama bisa di luar jangkauan).
  useEffect(() => { setPage(1) }, [status])
  useEffect(() => { if (!open) setPage(1) }, [open])

  const totalPage = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <Modal open={open} onClose={onClose} width={980} centered bodyPadding
      title="Daftar Shift"
      subtitle={`Riwayat buka & tutup kas cabang ${cabang || '—'} — cetak ulang X/Z-Report.`}
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-[12px] text-gray-500">
            {total > 0
              ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} dari ${total} shift`
              : 'Tidak ada shift'}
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
        <SmallSelect value={status} onChange={v => setStatus(v)} options={STATUS_OPTS} className="w-[150px]" />
        <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading} className="gap-1.5">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Muat ulang
        </Button>
      </div>

      {/* overflow-x: kalau layar sempit, tabel digeser mendatar — bukan
          diperas sampai teksnya patah jadi beberapa baris. */}
      <div className="max-h-[54vh] overflow-y-auto overflow-x-auto">
        <table className="w-full min-w-[860px] text-[13px]">
          {/* Kolom Penjualan & Selisih sengaja tidak ditampilkan di sini —
              angka lengkapnya ada di X/Z-Report. Tabel dibuat lapang supaya
              nomor shift & device tidak terpotong jadi beberapa baris. */}
          <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 z-10">
            <tr className="text-[11px] uppercase tracking-wide text-gray-500">
              <th className="text-left font-semibold px-3 py-2 w-[150px] whitespace-nowrap">No. Shift</th>
              <th className="text-left font-semibold px-3 py-2 w-[150px] whitespace-nowrap">Device</th>
              <th className="text-left font-semibold px-3 py-2 whitespace-nowrap">Kasir</th>
              <th className="text-left font-semibold px-3 py-2 w-[118px] whitespace-nowrap">Buka</th>
              <th className="text-left font-semibold px-3 py-2 w-[118px] whitespace-nowrap">Tutup</th>
              <th className="text-right font-semibold px-3 py-2 w-[80px] whitespace-nowrap">Durasi</th>
              <th className="text-center font-semibold px-3 py-2 w-[84px] whitespace-nowrap">Status</th>
              <th className="text-right font-semibold px-3 py-2 w-[120px] whitespace-nowrap">Cetak</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr><td colSpan={8} className="text-center text-gray-400 py-8">Memuat…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={8} className="text-center text-gray-400 py-8">Belum ada shift.</td></tr>
            ) : rows.map(s => {
              const isOpen = s.shift_status === 'Open'
              return (
                <tr key={s.shift_id} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="px-3 py-2 font-mono text-gray-800 whitespace-nowrap">{s.shift_no}</td>
                  <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{deviceLabel(s.shift_device_kode, s.shift_device_nama) || '-'}</td>
                  <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{s.shift_user_name || '-'}</td>
                  <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{fmtDateTime(s.shift_open_at)}</td>
                  <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{fmtDateTime(s.shift_close_at)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-600 whitespace-nowrap">
                    {durasi(s.shift_open_at, s.shift_close_at)}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium',
                      isOpen ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600')}>
                      {s.shift_status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {/* Label eksplisit: shift berjalan → X-Report (sementara),
                        shift tertutup → Z-Report (final EOD). */}
                    <button type="button" onClick={() => void fetchAndPrintZReport(s.shift_id)}
                      title={isOpen
                        ? 'Cetak X-Report — rekap sementara shift yang masih berjalan'
                        : 'Cetak ulang Z-Report — laporan akhir shift (EOD)'}
                      className={cn(
                        'inline-flex items-center gap-1.5 h-7 px-2.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap',
                        isOpen
                          ? 'border-amber-300 text-amber-700 hover:bg-amber-50'
                          : 'border-gray-300 text-gray-700 hover:bg-gray-100',
                      )}>
                      <Printer size={13} /> Cetak {isOpen ? 'X' : 'Z'}
                    </button>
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
