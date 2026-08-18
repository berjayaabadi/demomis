import { useCallback, useEffect, useState } from 'react'
import { Printer, LockOpen, Lock, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'

import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input, CurrencyInput } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { fmtRp, deviceLabel, fetchAndPrintZReport, type MyAccess, type ShiftRecap } from './pos-shift-shared'

interface Props {
  open: boolean
  onClose: () => void
  /** Data akses POS (device + shift berjalan) — dimuat oleh PosPage. */
  access: MyAccess | null
  /** Dipanggil setelah buka/tutup shift berhasil agar PosPage refresh state-nya. */
  onChanged: () => void
}

const labelCls = 'block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1'

/**
 * Modal Buka Kas / Tutup Kas.
 *
 * Mode ditentukan otomatis dari `access.open_shift`:
 *   null  → form Buka Kas  (pilih device + modal awal)
 *   ada   → form Tutup Kas (cash declaration + rekap dari server)
 *
 * Tutup shift TIDAK menulis jurnal — hanya rekap & selisih (lihat
 * PosDevice::shiftClose di backend).
 */
export default function ShiftModal({ open, onClose, access, onChanged }: Props) {
  const shift = access?.open_shift ?? null
  const isClosing = !!shift

  const [deviceId, setDeviceId] = useState('')
  const [note, setNote]         = useState('')
  // Nominal kas dalam angka polos; format ribuan diurus CurrencyInput.
  const [cashValue, setCashValue] = useState(0)
  const [saving, setSaving]     = useState(false)

  const [recap, setRecap]     = useState<ShiftRecap | null>(null)
  const [loadingRecap, setLoadingRecap] = useState(false)

  // Reset tiap kali modal dibuka supaya tidak membawa sisa input sebelumnya.
  useEffect(() => {
    if (!open) return
    setNote(''); setCashValue(0); setRecap(null)
    setDeviceId(access?.devices?.length === 1 ? String(access.devices[0].device_id) : '')
  }, [open, access])

  const loadRecap = useCallback(async () => {
    if (!shift) return
    setLoadingRecap(true)
    try {
      const r = await apiFetch<{ success: boolean; recap?: ShiftRecap; message?: string }>(
        `${API.posShiftSummary}?shift_id=${shift.shift_id}`)
      if (r.success && r.recap) setRecap(r.recap)
      else toast.error(r.message || 'Gagal memuat rekap shift.')
    } catch { toast.error('Gagal memuat rekap shift.') }
    finally { setLoadingRecap(false) }
  }, [shift])

  useEffect(() => { if (open && isClosing) void loadRecap() }, [open, isClosing, loadRecap])

  const expected = Number(recap?.cash_expected ?? 0)
  const diff = cashValue - expected

  const handleOpenShift = async () => {
    if (!deviceId) { toast.error('Pilih device dulu.'); return }
    setSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message?: string; shift_no?: string }>(
        API.posShiftOpen, {
          method: 'POST',
          body: toFormBody({ device_id: deviceId, modal_awal: String(cashValue), note }),
        })
      if (!r.success) { toast.error(r.message || 'Gagal membuka shift.'); return }
      toast.success(r.message || 'Shift dibuka.')
      onChanged()
      onClose()
    } catch { toast.error('Gagal membuka shift.') }
    finally { setSaving(false) }
  }

  const handleCloseShift = async () => {
    if (!shift) return
    setSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message?: string; shift_id?: string }>(
        API.posShiftClose, {
          method: 'POST',
          body: toFormBody({ shift_id: shift.shift_id, cash_declared: String(cashValue), note }),
        })
      if (!r.success) { toast.error(r.message || 'Gagal menutup shift.'); return }
      toast.success(r.message || 'Shift ditutup.')
      onChanged()
      onClose()
      // Langsung tawarkan cetak Z-Report — ini titik EOD-nya.
      void fetchAndPrintZReport(shift.shift_id)
    } catch { toast.error('Gagal menutup shift.') }
    finally { setSaving(false) }
  }

  const cashField = (label: string) => (
    <div>
      <label className={labelCls}>{label}</label>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-gray-400 pointer-events-none">Rp</span>
        <CurrencyInput value={cashValue} onCommit={n => setCashValue(Math.max(0, n))}
          placeholder="0" className="pl-9 text-right tabular-nums" />
      </div>
    </div>
  )

  // ── Form Buka Kas ────────────────────────────────────────────────────────
  const openForm = (
    <div className="flex flex-col gap-3">
      <div>
        <label className={labelCls}>Device / Register</label>
        {access?.devices?.length ? (
          <div className="flex flex-col gap-1.5">
            {access.devices.map(d => (
              <button key={d.device_id} type="button" onClick={() => setDeviceId(String(d.device_id))}
                className={cn(
                  'flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-colors',
                  deviceId === String(d.device_id)
                    ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-200'
                    : 'border-gray-300 bg-white hover:border-brand-400',
                )}>
                <span>
                  <span className="block text-[13px] font-semibold text-gray-800">{deviceLabel(d.device_kode, d.device_nama)}</span>
                  <span className="block text-[11px] text-gray-500">
                    {d.device_cabang}{d.device_keterangan ? ` — ${d.device_keterangan}` : ''}
                  </span>
                </span>
                {Number(d.device_shift_open ?? 0) > 0 && (
                  <span className="text-[11px] font-medium text-amber-600 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                    Sedang dipakai
                  </span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <div className="text-[13px] text-gray-500 border border-dashed border-gray-300 rounded-lg px-3 py-4 text-center">
            Belum ada device yang di-assign ke Anda.<br />
            <span className="text-[12px]">Hubungi admin — Settings → POS → POS Device.</span>
          </div>
        )}
      </div>

      {cashField('Modal awal (kas di laci)')}

      <div>
        <label className={labelCls}>Catatan (opsional)</label>
        <Input value={note} onChange={e => setNote(e.target.value)} placeholder="mis. serah terima dari shift pagi" />
      </div>
    </div>
  )

  // ── Form Tutup Kas ───────────────────────────────────────────────────────
  const row = (label: string, value: string, strong = false) => (
    <div className="flex items-center justify-between py-1">
      <span className={strong ? 'text-[13px] font-semibold text-gray-700' : 'text-[13px] text-gray-600'}>{label}</span>
      <span className={strong ? 'text-[14px] font-bold tabular-nums text-gray-900' : 'text-[13px] tabular-nums text-gray-800'}>{value}</span>
    </div>
  )

  const closeForm = shift && (
    <div className="flex flex-col gap-3">
      {/* Identitas shift — device, kasir, jam buka (pola AX: tercatat jelas). */}
      <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold text-gray-800">{shift.shift_no}</span>
          <span className="text-[11px] text-gray-500">{shift.shift_device_kode} · {shift.shift_cabang}</span>
        </div>
        <div className="text-[11px] text-gray-500 mt-0.5">
          Kasir {shift.shift_user_name} — dibuka {shift.shift_open_at}
        </div>
      </div>

      <div className="rounded-lg border border-gray-200 px-3 py-2">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Rekap sistem</span>
          <button type="button" onClick={() => void loadRecap()} disabled={loadingRecap}
            className="text-[11px] text-brand-600 hover:text-brand-700 inline-flex items-center gap-1 disabled:opacity-50">
            <RefreshCw size={11} className={loadingRecap ? 'animate-spin' : ''} /> Muat ulang
          </button>
        </div>
        {loadingRecap && !recap ? (
          <div className="text-[13px] text-gray-500 py-2 text-center">Memuat rekap…</div>
        ) : (
          <>
            {row('Jumlah transaksi', String(recap?.trx_count ?? 0))}
            {row('Transaksi void/retur', String(recap?.void_count ?? 0))}

            {/* ── Rincian per cara bayar (pola AX: tiap tender dipisah) ── */}
            {(recap?.tender ?? []).length > 0 && (
              <>
                <div className="border-t border-dashed border-gray-200 my-1" />
                <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide pt-0.5">Rincian cara bayar</div>
                {(recap?.tender ?? []).map((t, i) => (
                  <div key={i} className="flex items-center justify-between py-0.5">
                    <span className="text-[12px] text-gray-600">
                      {t.pay_method_kode || t.pay_method}
                      <span className="text-gray-400"> ({t.n}x)</span>
                    </span>
                    <span className="text-[12px] tabular-nums text-gray-800">{fmtRp(t.amount)}</span>
                  </div>
                ))}
              </>
            )}

            <div className="border-t border-dashed border-gray-200 my-1" />
            {row('Penjualan tunai', fmtRp(recap?.sales_cash))}
            {row('Penjualan non-tunai', fmtRp(recap?.sales_noncash))}
            {row('Total penjualan', fmtRp(recap?.sales_total), true)}
            <div className="border-t border-dashed border-gray-200 my-1" />
            {row('Modal awal', fmtRp(recap?.modal_awal))}
            {row('Kas seharusnya', fmtRp(expected), true)}
          </>
        )}
      </div>

      {cashField('Kas fisik dihitung')}

      {/* Selisih — ditampilkan realtime supaya kasir sadar sebelum submit. */}
      <div className={cn(
        'rounded-lg border px-3 py-2 flex items-center justify-between',
        Math.abs(diff) < 0.5 ? 'border-green-200 bg-green-50'
          : diff > 0 ? 'border-amber-200 bg-amber-50' : 'border-red-200 bg-red-50',
      )}>
        <span className="text-[13px] font-semibold text-gray-700">Selisih</span>
        <span className={cn('text-[15px] font-bold tabular-nums',
          Math.abs(diff) < 0.5 ? 'text-green-700' : diff > 0 ? 'text-amber-700' : 'text-red-700')}>
          {Math.abs(diff) < 0.5 ? 'NIHIL (pas)' : `${diff > 0 ? 'Lebih' : 'Kurang'} ${fmtRp(Math.abs(diff))}`}
        </span>
      </div>

      <div>
        <label className={labelCls}>
          Catatan {Math.abs(diff) >= 0.5 && <span className="text-red-500 normal-case">— wajib diisi bila ada selisih</span>}
        </label>
        <Input value={note} onChange={e => setNote(e.target.value)} placeholder="mis. kembalian kurang, uang palsu, dsb." />
      </div>
    </div>
  )

  const canSubmitClose = !!shift && !loadingRecap && !!recap
    && (Math.abs(diff) < 0.5 || note.trim() !== '')

  return (
    <Modal open={open} onClose={onClose} centered width={isClosing ? 560 : 480}
      title={isClosing ? 'Tutup Kas (Tutup Shift)' : 'Buka Kas (Buka Shift)'}
      subtitle={isClosing
        ? 'Hitung kas fisik lalu tutup shift. Z-Report otomatis dicetak setelah ditutup.'
        : 'Pilih device kasir dan catat modal awal sebelum mulai transaksi.'}
      footer={
        <div className="flex items-center justify-between w-full">
          {isClosing && shift ? (
            <Button variant="ghost" size="sm" onClick={() => void fetchAndPrintZReport(shift.shift_id)} className="gap-1.5">
              <Printer size={14} /> Cetak X-Report
            </Button>
          ) : <span />}
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Batal</Button>
            {isClosing ? (
              <Button size="sm" onClick={handleCloseShift} loading={saving} disabled={!canSubmitClose} className="gap-1.5">
                <Lock size={14} /> Tutup Shift & Cetak Z
              </Button>
            ) : (
              <Button size="sm" onClick={handleOpenShift} loading={saving} disabled={!deviceId} className="gap-1.5">
                <LockOpen size={14} /> Buka Shift
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="p-4">{isClosing ? closeForm : openForm}</div>
    </Modal>
  )
}
