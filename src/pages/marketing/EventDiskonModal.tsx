import { useEffect, useState, useCallback } from 'react'
import { toast } from 'sonner'
import { ChevronDown, Tag, Percent, Building2 } from 'lucide-react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'
import { cn } from '@/lib/utils'

/**
 * Modal "View Diskon" — daftar All Diskon yang di-assign ke satu event.
 *
 * Read-only sepenuhnya: hanya butuh hak R di modul Events, tidak ada aksi ubah.
 * Untuk mengelola diskonnya sendiri, user tetap masuk ke modul All Diskon.
 */

interface DiskonItem {
  adiskonit_produk: string
  adiskonit_role: string
  adiskonit_lines: string | null
  adiskonit_qty: string | number | null
  adiskonit_nominal: string | number | null
  adiskonit_discount: string | number | null
  adiskonit_disc_mode: string | null
  adiskonit_lineheader: string | number | null
  item_nama: string | null
}

interface DiskonCabang {
  adiskonc_cabang: string
  cabang_nama: string | null
  adiskonc_datefrom: string | null
  adiskonc_dateto: string | null
  /** '1' bila periode cabang ini mencakup hari ini. */
  berjalan: string | number
}

interface DiskonTier {
  adiskontier_minqty: string | number
  adiskontier_discount: string | number
}

interface DiskonRow {
  adiskon_id: string
  adiskon_no: string
  adiskon_name: string
  adiskon_type: string
  adiskon_akumulatif: string | null
  adiskon_priority: string | null
  adiskon_status: string
  dgroup_kode: string | null
  dgroup_nama: string | null
  item_count: string | number
  cabang_count: string | number
  date_from: string | null
  date_to: string | null
  /** Jumlah cabang yang periodenya mencakup hari ini. 0 = belum/sudah lewat. */
  cabang_berjalan: string | number
  items: DiskonItem[]
  tiers: DiskonTier[]
  cabangs: DiskonCabang[]
}

interface Props {
  open: boolean
  onClose: () => void
  eventId: string
  eventName: string
  eventKode: string
}

const TYPE_COLOR: Record<string, string> = {
  'Mix and Match':      'bg-purple-100 text-purple-700',
  'Quantity Discount':  'bg-blue-100 text-blue-700',
  'Simple Discount':    'bg-emerald-100 text-emerald-700',
  'Gift Voucher':       'bg-amber-100 text-amber-700',
}

function fmtDisc(v: string | number | null, mode: string | null): string {
  const n = Number(v ?? 0)
  if (!n) return '-'
  return mode === 'Rupiah'
    ? `Rp ${n.toLocaleString('id-ID')}`
    : `${Number(n.toFixed(2))}%`
}

export default function EventDiskonModal({ open, onClose, eventId, eventName, eventKode }: Props) {
  const [rows, setRows]       = useState<DiskonRow[]>([])
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [cabangOpen, setCabangOpen] = useState<Set<string>>(new Set())
  // Default hanya yang sedang berjalan — itu yang biasanya ingin dilihat kasir
  // saat event berlangsung. Bisa dilonggarkan lewat checkbox.
  const [aktifSaja, setAktifSaja] = useState(true)

  const load = useCallback(async (onlyActive: boolean) => {
    if (!eventId) return
    setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string; results: DiskonRow[] }>(
        API.eventDiskonList,
        { method: 'POST', body: toFormBody({ event_id: eventId, aktif_saja: onlyActive ? '1' : '' }) },
      )
      if (!res.success) { toast.error(res.msg ?? 'Gagal memuat diskon event'); setRows([]); return }
      setRows(res.results ?? [])
    } catch {
      toast.error('Tidak dapat terhubung ke server')
      setRows([])
    } finally { setLoading(false) }
  }, [eventId])

  useEffect(() => {
    if (!open) return
    setExpanded(new Set())
    setCabangOpen(new Set())
    void load(aktifSaja)
  }, [open, aktifSaja, load])

  function toggle(id: string) {
    setExpanded((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  // Daftar cabang bisa panjang (23 baris pada data nyata) dan mendorong bagian
  // Item jauh ke bawah, jadi default TERTUTUP — dibuka hanya saat dibutuhkan.
  function toggleCabang(id: string) {
    setCabangOpen((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Diskon Event — ${eventName}`}
      width={860}
      centered
      zoom={1}
      maxHeight="88vh"
      footer={<Button variant="outline" onClick={onClose}>Tutup</Button>}
    >
      <div className="px-5 py-4 flex flex-col gap-3" style={{ zoom: '90%' }}>

        {/* Header info + filter */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-[12px] text-gray-500">
            <span className="font-mono font-semibold tracking-widest text-gray-700">{eventKode || '-'}</span>
            <span className="text-gray-300">|</span>
            <span>{rows.length} diskon{aktifSaja ? ' sedang berjalan' : ' aktif'}</span>
          </div>
          <label className="flex items-center gap-1.5 cursor-pointer select-none text-[12px] text-gray-600">
            <input
              type="checkbox"
              checked={aktifSaja}
              onChange={(e) => setAktifSaja(e.target.checked)}
              className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
            />
            Hanya yang berjalan hari ini
          </label>
        </div>

        {loading && (
          <div className="py-10 text-center text-sm text-gray-400">Memuat diskon…</div>
        )}

        {!loading && rows.length === 0 && (
          <div className="py-10 text-center text-gray-400">
            <Tag className="w-7 h-7 mx-auto mb-2 text-gray-300" />
            <p className="text-sm">Tidak ada diskon yang di-assign ke event ini.</p>
            <p className="text-xs mt-1">
              {aktifSaja
                ? 'Coba lepas centang "Hanya yang berjalan hari ini".'
                : 'Diskon di-assign ke event dari modul All Diskon.'}
            </p>
          </div>
        )}

        {!loading && rows.map((d) => {
          const isOpen   = expanded.has(d.adiskon_id)
          const berjalan = Number(d.cabang_berjalan) > 0
          return (
            <div key={d.adiskon_id} className="rounded border border-gray-200 overflow-hidden">
              {/* Ringkasan — klik untuk buka detail item */}
              <button
                onClick={() => toggle(d.adiskon_id)}
                className="w-full flex items-start gap-3 px-3 py-2.5 bg-gray-50 hover:bg-gray-100 transition-colors text-left"
              >
                <ChevronDown
                  className={cn('w-4 h-4 mt-0.5 flex-shrink-0 text-gray-400 transition-transform duration-200',
                    isOpen ? 'rotate-0' : '-rotate-90')}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[11px] font-semibold tracking-wider text-gray-500">{d.adiskon_no}</span>
                    <span className="text-sm font-medium text-gray-800">{d.adiskon_name}</span>
                    <span className={cn('inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium',
                      TYPE_COLOR[d.adiskon_type] ?? 'bg-gray-100 text-gray-600')}>
                      {d.adiskon_type}
                    </span>
                    {berjalan
                      ? <span className="inline-flex items-center rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-700">Berjalan</span>
                      : <span className="inline-flex items-center rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">Di luar periode</span>}
                  </div>
                  <div className="mt-1 flex items-center gap-x-3 gap-y-0.5 flex-wrap text-[11px] text-gray-500">
                    <span>Price Group: <span className="text-gray-700">{d.dgroup_nama ?? '-'}</span></span>
                    <span>Item: <span className="text-gray-700">{d.item_count}</span></span>
                    {/* "Cabang: 23" terbaca seperti kode cabang. Diberi satuan
                        eksplisit + daftar nama di tooltip. */}
                    <span
                      className={cn((d.cabangs ?? []).length > 0 && 'cursor-help underline decoration-dotted decoration-gray-300')}
                      title={(d.cabangs ?? []).length > 0
                        ? `Berlaku di: ${(d.cabangs ?? []).map((c) => c.cabang_nama || c.adiskonc_cabang).join(', ')}`
                        : undefined}
                    >
                      <span className="text-gray-700">{d.cabang_count}</span> cabang
                      {Number(d.cabang_berjalan) === Number(d.cabang_count)
                        ? ' (semua berjalan)'
                        : Number(d.cabang_berjalan) > 0
                          ? ` (${d.cabang_berjalan} berjalan)`
                          : ''}
                    </span>
                    <span>
                      Periode: <span className="text-gray-700">
                        {d.date_from ? formatDate(d.date_from) : '…'} s/d {d.date_to ? formatDate(d.date_to) : '…'}
                      </span>
                    </span>
                    {d.adiskon_priority && <span>Prioritas: <span className="text-gray-700">{d.adiskon_priority}</span></span>}
                    {d.adiskon_type === 'Quantity Discount' && (
                      <span>Akumulatif: <span className="text-gray-700">{d.adiskon_akumulatif === 'Y' ? 'Ya' : 'Tidak'}</span></span>
                    )}
                  </div>
                </div>
              </button>

              {/* Detail item + tier */}
              {isOpen && (
                <div className="border-t border-gray-200 bg-white px-3 py-2.5">
                  {/* Tier hanya bermakna untuk Quantity Discount */}
                  {d.adiskon_type === 'Quantity Discount' && d.tiers.length > 0 && (
                    <div className="mb-3">
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Tier Quantity</p>
                      <div className="flex flex-wrap gap-1.5">
                        {d.tiers.map((t, i) => (
                          <span key={i} className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] text-blue-700">
                            <Percent className="w-3 h-3" />
                            min {t.adiskontier_minqty} → {Number(Number(t.adiskontier_discount).toFixed(2))}%
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Cabang berlaku — di sini nama & periode per cabang terlihat
                      penuh, bukan cuma jumlahnya. */}
                  {(d.cabangs ?? []).length > 0 && (
                    <div className="mb-3">
                      <button
                        onClick={() => toggleCabang(d.adiskon_id)}
                        className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400 hover:text-gray-600 transition-colors"
                      >
                        <ChevronDown
                          className={cn('w-3 h-3 transition-transform duration-200',
                            cabangOpen.has(d.adiskon_id) ? 'rotate-0' : '-rotate-90')}
                        />
                        <Building2 className="w-3 h-3" />
                        Cabang Berlaku ({d.cabangs.length})
                      </button>
                      {cabangOpen.has(d.adiskon_id) && (
                      <div className="max-h-[150px] overflow-auto rounded border border-gray-100">
                        <table className="w-full text-[12px]">
                          <tbody>
                            {d.cabangs.map((c, i) => (
                              <tr key={i} className="border-b border-gray-100 last:border-b-0">
                                <td className="py-1 pl-2 pr-2 font-mono text-[11px] text-gray-500 w-14">{c.adiskonc_cabang}</td>
                                <td className="py-1 pr-2 text-gray-800">{c.cabang_nama || '-'}</td>
                                <td className="py-1 pr-2 text-right text-gray-500 whitespace-nowrap">
                                  {c.adiskonc_datefrom ? formatDate(c.adiskonc_datefrom) : '…'} s/d {c.adiskonc_dateto ? formatDate(c.adiskonc_dateto) : '…'}
                                </td>
                                <td className="py-1 pr-2 text-center w-20">
                                  {Number(c.berjalan) === 1
                                    ? <span className="inline-flex rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-700">Berjalan</span>
                                    : <span className="inline-flex rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">Lewat</span>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      )}
                    </div>
                  )}

                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Item</p>
                  {d.items.length === 0 ? (
                    <p className="py-2 text-[12px] text-gray-400">Belum ada item.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-[12px]">
                        <thead>
                          <tr className="border-b border-gray-200 text-gray-600">
                            <th className="py-1 pr-2 text-left font-medium">Kode</th>
                            <th className="py-1 pr-2 text-left font-medium">Nama</th>
                            <th className="py-1 pr-2 text-left font-medium w-24">Jenis</th>
                            {d.adiskon_type === 'Mix and Match' && (
                              <>
                                <th className="py-1 pr-2 text-left font-medium w-20">Posisi</th>
                                <th className="py-1 pr-2 text-center font-medium w-14">Qty</th>
                              </>
                            )}
                            {d.adiskon_type === 'Gift Voucher' && (
                              <th className="py-1 pr-2 text-right font-medium w-32">Nominal</th>
                            )}
                            <th className="py-1 text-right font-medium w-28">Diskon</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.items.map((it, i) => (
                            <tr key={i} className="border-b border-gray-100 last:border-b-0">
                              <td className="py-1 pr-2 font-mono text-gray-600">{it.adiskonit_produk || '-'}</td>
                              <td className="py-1 pr-2 text-gray-800">{it.item_nama || '-'}</td>
                              <td className="py-1 pr-2 text-gray-500">{it.adiskonit_role || '-'}</td>
                              {d.adiskon_type === 'Mix and Match' && (
                                <>
                                  <td className="py-1 pr-2">
                                    <span className={cn('inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium',
                                      it.adiskonit_lines === 'Header'
                                        ? 'bg-indigo-100 text-indigo-700'
                                        : 'bg-gray-100 text-gray-600')}>
                                      {it.adiskonit_lines ?? '-'}
                                    </span>
                                  </td>
                                  <td className="py-1 pr-2 text-center text-gray-600">{Number(it.adiskonit_qty ?? 0) || '-'}</td>
                                </>
                              )}
                              {d.adiskon_type === 'Gift Voucher' && (
                                <td className="py-1 pr-2 text-right text-gray-700">
                                  {it.adiskonit_nominal ? `Rp ${Number(it.adiskonit_nominal).toLocaleString('id-ID')}` : '-'}
                                </td>
                              )}
                              <td className="py-1 text-right font-medium text-gray-800">
                                {fmtDisc(it.adiskonit_discount, it.adiskonit_disc_mode)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
