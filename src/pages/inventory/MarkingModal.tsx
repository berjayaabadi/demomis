import { useState, useEffect, useCallback } from 'react'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'

// ─── Types ────────────────────────────────────────────────────────────────────

// 1 baris marking: movement source + qty (0 = auto ambil sisa saat simpan)
// lot_id disertakan untuk tampilan (opsional; server tetap resolve dari movement_id).
export interface MarkEntry {
  movement_id: string
  qty: number
  lot_id?: string
  /** Harga/unit lot sumber (movement_harga). Dipakai form untuk menyelaraskan
   *  Harga/unit baris dgn marking — backend menghitung ulang hal yang sama saat
   *  Post (weighted average dari cost_marked). Bisa 0: lot sumber memang tanpa
   *  rupiah, dan itu nilai yang sah (bukan "tidak diketahui"). */
  unit_cost?: number
}

export interface MarkingTarget {
  /** Ada → mode simpan-ke-server (Detail Draft). Kosong → mode in-memory (form Create). */
  line_id?:    string
  produk_id:   string
  produk_kode: string
  produk_nama: string
  cabang:      string
  issueQty:    number   // qty baris (positif absolut) yang perlu di-mark
  /** Arah baris: 'out' (pengeluaran) mark ke movement IN; 'in' (penerimaan) mark ke movement OUT. */
  direction:   'in' | 'out'
  /** Pre-fill marking (mode in-memory) — dari state baris form. */
  initialMarks?: MarkEntry[]
}

// Sumber marking dari inventory_movement_history
interface MovementSource {
  movement_id:   number
  lot_id:        string | null
  source_id:     string        // movement_no
  source_type:   string        // movement_type
  layer_date:    string | null
  qty_movement:  number
  qty_remaining: number        // sisa belum ter-marking
  unit_cost:     number
}

interface ExistingMark {
  movement_id: string
  qty_marked:  string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtRp(v: string | number): string {
  return Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

// ─── Component ────────────────────────────────────────────────────────────────
// Panel marking untuk 1 baris issue (OUT) Movement Draft: pilih cost layer receipt
// + qty per layer. Total qty marking tidak boleh melebihi qty issue.

export default function MarkingModal({ open, target, onClose, onSaved, onCommit }: {
  open: boolean
  target: MarkingTarget | null
  onClose: () => void
  /** Dipanggil setelah marking tersimpan ke server (mode line_id). */
  onSaved?: () => void
  /** Dipanggil dengan set marking (mode in-memory / form Create). */
  onCommit?: (marks: MarkEntry[]) => void
}) {
  const [layers,  setLayers]  = useState<MovementSource[]>([])
  const [marks,   setMarks]   = useState<Record<string, string>>({}) // movement_id → qty (string; '' = auto)
  const [loading, setLoading] = useState(false)
  const [saving,  setSaving]  = useState(false)

  const load = useCallback(async (t: MarkingTarget) => {
    setLoading(true)
    try {
      const layerRes = await apiFetch<{ success: boolean; results: MovementSource[] }>(
        `${API.inventoryMarkingLayers}?produk_id=${encodeURIComponent(t.produk_id)}&cabang=${encodeURIComponent(t.cabang)}&direction=${t.direction}`
      )
      setLayers(layerRes.success ? layerRes.results : [])

      const pre: Record<string, string> = {}
      if (t.line_id) {
        // Mode server: ambil marking yang sudah tersimpan
        const markRes = await apiFetch<{ success: boolean; results: ExistingMark[] }>(
          `${API.inventoryMarkingByLine}?line_id=${encodeURIComponent(t.line_id)}`
        )
        if (markRes.success) for (const m of markRes.results) pre[String(m.movement_id)] = m.qty_marked
      } else if (t.initialMarks) {
        // Mode in-memory: pre-fill dari state form
        for (const m of t.initialMarks) pre[String(m.movement_id)] = m.qty > 0 ? String(m.qty) : ''
      }
      setMarks(pre)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal memuat sumber marking.')
      setLayers([]); setMarks({})
    } finally { setLoading(false) }
  }, [])

  // Muat sumber+prefill sekali per pembukaan modal untuk target tertentu.
  // Depend pada identitas target yang STABIL (produk+line+arah), bukan object
  // identity — agar re-render parent (mis. saat commit) tidak mereset pilihan marks.
  const targetKey = target ? `${target.line_id ?? 'new'}|${target.produk_id}|${target.direction}` : ''
  useEffect(() => {
    if (!open || !target) return
    load(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, targetKey])

  const issueQty = target?.issueQty ?? 0

  // Qty efektif per movement (untuk display & validasi). Baris yang dipilih tapi
  // qty dikosongkan → auto ambil min(sisa movement, sisa budget qty issue) secara
  // berurutan sesuai daftar (mengikuti perilaku backend).
  function effectiveQtys(): Record<string, number> {
    const eff: Record<string, number> = {}
    let budget = issueQty
    for (const l of layers) {
      const key = String(l.movement_id)
      if (!(key in marks)) continue           // tidak dipilih
      const raw = parseFloat(marks[key])
      const avail = l.qty_remaining
      let q: number
      if (raw > 0) q = Math.min(raw, avail, Math.max(0, budget))
      else         q = Math.min(avail, Math.max(0, budget)) // blank → auto
      eff[key] = q
      budget -= q
    }
    return eff
  }

  const eff         = effectiveQtys()
  const totalMarked = Object.values(eff).reduce((s, v) => s + v, 0)
  const remaining   = issueQty - totalMarked

  // Toggle pilih movement (checkbox). Terpilih tanpa qty = auto.
  function toggleSelect(movementId: string, on: boolean) {
    setMarks(prev => {
      const next = { ...prev }
      if (on) next[movementId] = ''   // pilih, qty auto
      else    delete next[movementId]
      return next
    })
  }

  // Batas qty untuk 1 sumber = min(sisa qty movement sumber, sisa budget qty baris
  // setelah dikurangi qty efektif sumber-sumber LAIN yang terpilih).
  function capFor(movementId: string): number {
    const src = layers.find(l => String(l.movement_id) === movementId)
    if (!src) return 0
    let usedByOthers = 0
    for (const [k, v] of Object.entries(eff)) if (k !== movementId) usedByOthers += v
    const budgetLeft = Math.max(0, issueQty - usedByOthers)
    return Math.min(src.qty_remaining, budgetLeft)
  }

  function setMark(movementId: string, val: string) {
    // Clamp real-time: tidak boleh melebihi sisa sumber maupun sisa qty baris.
    const cap = capFor(movementId)
    let clean = val
    const n = parseFloat(val)
    if (!isNaN(n) && n > cap) clean = String(cap)
    if (!isNaN(n) && n < 0)   clean = '0'
    setMarks(prev => ({ ...prev, [movementId]: clean }))
  }

  // Hapus semua marking (lepas seluruh pilihan sumber).
  function clearAll() { setMarks({}) }

  // Auto-isi: pilih semua movement (qty auto) sampai qty issue terpenuhi.
  function autoFill() {
    let need = issueQty
    const next: Record<string, string> = {}
    for (const l of layers) {
      if (need <= 0.0001) break
      const take = Math.min(need, l.qty_remaining)
      if (take > 0) { next[String(l.movement_id)] = '' ; need -= take }
    }
    setMarks(next)
  }

  async function handleSave() {
    if (!target) return
    if (totalMarked - issueQty > 0.0001) {
      toast.error(`Total marking (${totalMarked}) melebihi qty baris (${issueQty}).`)
      return
    }
    // Kirim qty apa adanya (0/blank = auto di backend); hanya movement terpilih.
    // Sertakan lot_id (untuk tampilan in-memory di form Create).
    const markings: MarkEntry[] = Object.entries(marks)
      .map(([movement_id, qty]) => {
        const src = layers.find(l => String(l.movement_id) === movement_id)
        return {
          movement_id,
          qty: parseFloat(qty) || 0,
          lot_id: src?.lot_id ?? undefined,
          // Harga lot sumber ikut dibawa supaya form bisa menyelaraskan
          // Harga/unit baris dgn marking (termasuk saat harganya 0).
          unit_cost: src ? Number(src.unit_cost) || 0 : undefined,
        }
      })

    // Set kosong diperbolehkan → menghapus seluruh marking (kembali ke FIFO).

    // Mode in-memory (form Create) — kembalikan marking ke caller tanpa hit server
    if (!target.line_id) {
      onCommit?.(markings)
      onClose()
      return
    }

    // Mode server (Detail Draft) — simpan langsung
    setSaving(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(
        API.inventoryMarkingSave,
        { method: 'POST', body: toFormBody({ line_id: target.line_id, markings: JSON.stringify(markings) }) }
      )
      if (!res.success) { toast.error(res.message); return }
      toast.success(res.message)
      onSaved?.()
      onClose()
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan marking.')
    } finally { setSaving(false) }
  }

  return (
    <Modal
      open={open}
      onClose={() => { if (!saving) onClose() }}
      title={`Marking — ${target?.produk_nama ?? ''}`}
      width={980}
      centered
      bodyPadding={false}
      footer={
        <div className="flex items-center justify-between w-full px-1">
          <div className="text-[12px] text-gray-500">
            Qty baris: <strong className="text-gray-700">{issueQty}</strong>
            {' · '}Ter-mark: <strong className={remaining < -0.0001 ? 'text-red-500' : 'text-gray-700'}>{totalMarked.toLocaleString('id-ID', { maximumFractionDigits: 2 })}</strong>
            {' · '}Sisa: <strong className={Math.abs(remaining) < 0.0001 ? 'text-green-600' : 'text-amber-600'}>{remaining.toLocaleString('id-ID', { maximumFractionDigits: 2 })}</strong>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Batal</Button>
            <Button size="sm" onClick={handleSave} disabled={saving || loading}>
              {saving ? 'Menyimpan...' : 'Simpan Marking'}
            </Button>
          </div>
        </div>
      }
    >
      {loading ? (
        <div className="flex items-center justify-center h-40 text-gray-400">Memuat...</div>
      ) : (
        <div className="px-5 py-4">
          <div className="flex items-start justify-between gap-3 mb-3">
            <p className="text-[12px] text-gray-500 flex-1 min-w-0">
              {target?.direction === 'in'
                ? 'Pilih movement OUT sebagai sumber harga pokok (mis. mengembalikan barang yang terpotong dengan rupiah sama).'
                : 'Pilih movement IN (penerimaan) sebagai sumber harga pokok untuk baris ini.'}
              {' '}Centang baris & kosongkan Qty untuk ambil sisa qty otomatis.
            </p>
            <div className="flex-shrink-0 flex items-center gap-2">
              <button
                type="button"
                onClick={clearAll}
                disabled={Object.keys(marks).length === 0}
                className="whitespace-nowrap h-7 px-3 text-[12px] font-medium text-red-600 border border-red-200 bg-red-50 rounded hover:bg-red-100 transition-colors disabled:opacity-40"
              >
                Hapus Semua
              </button>
              <button
                type="button"
                onClick={autoFill}
                disabled={layers.length === 0}
                className="whitespace-nowrap h-7 px-3 text-[12px] font-medium text-brand-600 border border-brand-300 bg-brand-50 rounded hover:bg-brand-100 transition-colors disabled:opacity-40"
              >
                Auto (FIFO)
              </button>
            </div>
          </div>

          {layers.length === 0 ? (
            <p className="py-8 text-center text-[12px] border border-dashed rounded-lg border-gray-200 text-gray-400">
              Tidak ada movement {target?.direction === 'in' ? 'OUT' : 'IN'} dengan sisa qty belum ter-marking untuk produk ini.
            </p>
          ) : (
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50/60">
                    <th className="text-center px-2 py-1.5 font-medium text-gray-600 w-[40px]">Pilih</th>
                    <th className="text-left px-3 py-1.5 font-medium text-gray-600 w-[130px]">Lot ID</th>
                    <th className="text-left px-3 py-1.5 font-medium text-gray-600">Sumber Movement</th>
                    <th className="text-left px-3 py-1.5 font-medium text-gray-600 w-[100px]">Tanggal</th>
                    <th className="text-right px-3 py-1.5 font-medium text-gray-600 w-[90px]">Sisa Qty</th>
                    <th className="text-right px-3 py-1.5 font-medium text-gray-600 w-[110px]">Harga/unit</th>
                    <th className="text-right px-3 py-1.5 font-medium text-gray-600 w-[130px]">Qty Mark</th>
                  </tr>
                </thead>
                <tbody>
                  {layers.map(l => {
                    const key      = String(l.movement_id)
                    const selected = key in marks
                    const markVal  = marks[key] ?? ''
                    const effQty   = eff[key] ?? 0
                    return (
                      <tr key={key} className={`border-b border-gray-100 last:border-b-0 hover:bg-gray-50/60 ${selected ? 'bg-brand-50/40' : ''}`}>
                        <td className="px-2 py-1.5 text-center">
                          <input type="checkbox" checked={selected}
                            onChange={e => toggleSelect(key, e.target.checked)}
                            className="cursor-pointer" />
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[12px] text-brand-600">{l.lot_id || '-'}</td>
                        <td className="px-3 py-1.5">
                          <span className="font-mono text-[12px] text-gray-700">{l.source_id}</span>
                          <span className="ml-1.5 text-[11px] text-gray-400">{l.source_type}</span>
                        </td>
                        <td className="px-3 py-1.5 text-gray-600">{l.layer_date ? formatDate(l.layer_date) : '-'}</td>
                        <td className="px-3 py-1.5 text-right text-gray-700 tabular-nums">{fmtRp(l.qty_remaining)}</td>
                        <td className="px-3 py-1.5 text-right text-gray-700 tabular-nums">{fmtRp(l.unit_cost)}</td>
                        <td className="px-3 py-1.5">
                          <div className="flex items-center gap-1 justify-end">
                            <input
                              type="number" min={0} max={selected ? capFor(key) : l.qty_remaining} step="any"
                              value={markVal}
                              disabled={!selected}
                              onChange={e => setMark(key, e.target.value)}
                              title={selected ? `Maks ${fmtRp(capFor(key))}` : undefined}
                              placeholder={selected ? `auto: ${fmtRp(effQty)}` : '—'}
                              className="h-7 flex-1 min-w-0 px-2 text-[12px] text-right border border-gray-300 rounded outline-none focus:border-brand-400 disabled:bg-gray-50 disabled:cursor-not-allowed"
                            />
                            <button
                              type="button"
                              onClick={() => toggleSelect(key, false)}
                              disabled={!selected}
                              title="Hapus marking baris ini"
                              className="flex-shrink-0 p-1 text-gray-300 hover:text-red-500 transition-colors disabled:opacity-0 disabled:cursor-default"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
