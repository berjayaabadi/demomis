import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Plus, Trash2, Tag, FlaskConical } from 'lucide-react'
import Modal from '@/components/ui/modal'
import SavingOverlay from '@/components/ui/saving-overlay'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { API, apiFetch, toFormBody } from '@/lib/api'

// ─── Types ───────────────────────────────────────────────────────────────────

interface DropdownOption { value: string; label: string }
interface SatuanOption extends DropdownOption { kode?: string }
interface Cabang { cabang_kode: string; cabang_nama: string }

interface HargaRow {
  id: number
  cabang_kode: string
  cabang_nama: string
  harga: string
}

interface KonversiRow {
  id:             number
  from_satuan_id: string
  to_satuan_id:   string
  nilai:          string
}

interface GudangOption { value: string; label: string; kode: string; cabang: string }

interface RacikanRow {
  id:          number
  produk_id:   string
  produk_nama: string
  satuan_id:   string
  satuan_nama: string
  qty:         string
  gudang_id:   string
  gudang_kode: string
  gudang_cabang: string
  satuanOpts:  DropdownOption[]
}

interface FormState {
  produk_kode:          string
  produk_kodelama:      string
  produk_nama:          string
  produk_nama_supplier: string
  produk_group:         string
  produk_kategori:      string
  produk_jenis:         string
  produk_aktif:         string
  purchase_ppn:         string
}

const EMPTY: FormState = {
  produk_kode:          '',
  produk_kodelama:      '',
  produk_nama:          '',
  produk_nama_supplier: '',
  produk_group:         '',
  produk_kategori:      '',
  produk_jenis:         '',
  produk_aktif:         'Aktif',
  purchase_ppn:         'PPN',
}

// ─── SearchSelect ─────────────────────────────────────────────────────────────

interface SearchSelectProps {
  options:     DropdownOption[]
  value:       string
  onChange:    (v: string) => void
  placeholder: string
  disabled?:   boolean
  error?:      string
  height?:     number
  /** Optional per-option secondary line (e.g. satuan_nama shown under satuan_kode). */
  sublabel?:   (o: DropdownOption) => string | undefined
}

function SearchSelect({ options, value, onChange, placeholder, disabled, error, height = 240, sublabel }: SearchSelectProps) {
  const [open,  setOpen]  = useState(false)
  const [query, setQuery] = useState('')
  const wrapRef  = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const filtered = query
    ? options.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()) || (sublabel?.(o) ?? '').toLowerCase().includes(query.toLowerCase()))
    : options

  const label = options.find((o) => o.value === value)?.label ?? ''

  useEffect(() => {
    if (!open) return
    function onMd(e: MouseEvent) {
      if (wrapRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [open])

  function openPanel() {
    if (disabled) return
    setOpen(true)
    setQuery('')
    setTimeout(() => inputRef.current?.focus(), 30)
  }

  const triggerCls =
    `h-8 w-full flex items-center justify-between gap-1.5 px-2.5 text-[13px] border rounded-md outline-none ` +
    `transition-colors cursor-pointer bg-white ` +
    (disabled ? 'opacity-50 cursor-not-allowed ' : '') +
    (error ? 'border-red-400' : open ? 'border-brand-400' : 'border-gray-300 hover:border-gray-400')

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => open ? setOpen(false) : openPanel()}
        className={triggerCls}
      >
        <span className={`truncate ${value ? 'text-gray-800' : 'text-gray-400'}`}>
          {label || placeholder}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-gray-400 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className="absolute left-0 right-0 top-[calc(100%+3px)] z-[9999] bg-white border border-gray-200 rounded-md shadow-xl flex flex-col overflow-hidden"
          style={{ maxHeight: height }}
        >
          <div className="p-1.5 border-b border-gray-100 flex-shrink-0">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari..."
              className="w-full h-7 px-2 text-[12px] border border-gray-200 rounded outline-none focus:border-brand-400"
            />
          </div>
          <div className="overflow-y-auto flex-1">
            {filtered.length === 0 ? (
              <p className="py-4 text-center text-[12px] text-gray-400">Tidak ditemukan</p>
            ) : filtered.map((o) => (
              <button
                key={o.value}
                type="button"
                onMouseDown={() => { onChange(o.value); setOpen(false) }}
                className={`w-full text-left px-3 py-1.5 text-[12px] border-b border-gray-50 last:border-b-0 transition-colors
                  ${value === o.value ? 'bg-brand-50 text-brand-700 font-medium' : 'text-gray-800 hover:bg-gray-50'}`}
              >
                <span className="block truncate">{o.label}</span>
                {sublabel?.(o) && (
                  <span className="block truncate text-[10px] text-gray-400 font-normal">{sublabel(o)}</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Section ─────────────────────────────────────────────────────────────────

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mb-1">
      <div className="flex items-center gap-3 px-1 mb-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 whitespace-nowrap flex-shrink-0">
          {title}
        </span>
        <div className="flex-1 h-px bg-gray-200" />
        {action && <div className="flex-shrink-0">{action}</div>}
      </div>
      <div className="px-1 pb-4">{children}</div>
    </div>
  )
}

// ─── HargaTable ──────────────────────────────────────────────────────────────

interface HargaTableProps {
  rows:         HargaRow[]
  cabangList:   Cabang[]
  usedCabang:   Set<string>
  errMsg:       string
  onAdd:        () => void
  onSetAll:     () => void
  onChange:     (id: number, field: 'cabang_kode' | 'harga', value: string) => void
  onRemove:     (id: number) => void
  fmtCurrency:  (v: string) => string
  defaultOpen?: boolean
}

function HargaTable({ rows, cabangList, usedCabang, errMsg, onAdd, onSetAll, onChange, onRemove, fmtCurrency, defaultOpen = true }: HargaTableProps) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <div className="mb-1">
      {/* ── Header row ── */}
      <div className="flex items-center gap-3 px-1 mb-2.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400 hover:text-gray-600 transition-colors whitespace-nowrap flex-shrink-0"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? '' : '-rotate-90'}`} />
          Harga per Cabang
          {rows.length > 0 && (
            <span className="ml-1 text-[10px] font-medium text-gray-400 normal-case tracking-normal">
              ({rows.length})
            </span>
          )}
        </button>
        <div className="flex-1 h-px bg-gray-200" />
        {open && (
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={onSetAll}
              className="inline-flex items-center gap-1 h-6 px-2.5 text-[12px] font-medium text-brand-600 border border-brand-300 bg-brand-50 rounded hover:bg-brand-100 transition-colors"
            >
              <Tag className="w-3 h-3" strokeWidth={2.5} />
              Set All Price
            </button>
            <button
              type="button"
              onClick={onAdd}
              className="inline-flex items-center gap-1 h-6 px-2.5 text-[12px] font-medium text-white bg-gray-800 rounded hover:bg-black transition-colors"
            >
              <Plus className="w-3 h-3" strokeWidth={2.5} />
              Tambah
            </button>
          </div>
        )}
      </div>

      {/* ── Collapsible content ── */}
      {open && (
      <div className="px-1 pb-4">
      <div className="border border-gray-200 rounded-lg overflow-hidden -mt-1">
        {rows.length === 0 ? (
          <p className="py-5 text-center text-[12px] text-gray-400">
            Belum ada harga. Klik <strong>Tambah</strong> untuk menambahkan.
          </p>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50/60">
                <th className="text-left px-3 py-1.5 font-medium text-gray-600 w-[50%]">Cabang</th>
                <th className="text-right px-3 py-1.5 font-medium text-gray-600">Harga (Rp)</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-gray-100 last:border-b-0">
                  <td className="px-2 py-1.5">
                    <select
                      className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none bg-white focus:border-brand-400"
                      value={row.cabang_kode}
                      onChange={(e) => onChange(row.id, 'cabang_kode', e.target.value)}
                    >
                      <option value="">— Pilih Cabang —</option>
                      {cabangList
                        .filter((c) => c.cabang_kode === row.cabang_kode || !usedCabang.has(c.cabang_kode))
                        .map((c) => (
                          <option key={c.cabang_kode} value={c.cabang_kode}>
                            {c.cabang_nama}
                          </option>
                        ))}
                    </select>
                  </td>
                  <td className="px-2 py-1.5">
                    <div className="relative">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-gray-400">Rp</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="h-7 w-full pl-7 pr-2 text-[12px] text-right border border-gray-300 rounded outline-none focus:border-brand-400"
                        value={row.harga}
                        onChange={(e) => onChange(row.id, 'harga', fmtCurrency(e.target.value))}
                        placeholder="0"
                      />
                    </div>
                  </td>
                  <td className="px-1.5 py-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => onRemove(row.id)}
                      className="p-1 text-gray-400 hover:text-red-500 transition-colors rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {errMsg && (
          <p className="px-3 py-1.5 text-[11px] text-red-500 border-t border-gray-100">{errMsg}</p>
        )}
      </div>
      </div>
      )}
    </div>
  )
}

// ─── Props ───────────────────────────────────────────────────────────────────

interface Props {
  open:     boolean
  onClose:  () => void
  onSaved:  () => void
  editId?:  string | null
}

// ─── Main Modal ──────────────────────────────────────────────────────────────

export default function AddProdukModal({ open, onClose, onSaved, editId }: Props) {
  const isEdit = !!(editId)
  const [form, setForm]     = useState<FormState>(EMPTY)
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({})
  const [saving, setSaving] = useState(false)
  const [savingMsg, setSavingMsg]       = useState('')
  const [savingStatus, setSavingStatus] = useState<'saving' | 'success' | 'error'>('saving')

  const [groups,        setGroups]    = useState<DropdownOption[]>([])
  const [jenisList,     setJenis]     = useState<DropdownOption[]>([])
  const [satuanList,    setSatuan]    = useState<SatuanOption[]>([])
  const [kategoriList,  setKategori]  = useState<DropdownOption[]>([])
  const [cabangList,    setCabang]    = useState<Cabang[]>([])
  const [gudangList,    setGudang]    = useState<GudangOption[]>([])
  const [loadOpts,      setLoadOpts]  = useState(false)
  const optsLoaded = useRef(false)

  const [keterangan, setKeterangan] = useState('')

  // ── Harga rows (Sell & Purchase) ─────────────────────────────────────────

  const [sellRows,     setSellRows]     = useState<HargaRow[]>([])
  const [sellErr,      setSellErr]      = useState('')
  const [purchaseRows, setPurchaseRows] = useState<HargaRow[]>([])
  const [purchaseErr,  setPurchaseErr]  = useState('')
  const [konversiRows, setKonversiRows] = useState<KonversiRow[]>([])

  // ── Satuan Jual / Satuan Beli (header produk — independen dari konversi) ──
  const [satuanJualId, setSatuanJualId] = useState('')
  const [satuanBeliId, setSatuanBeliId] = useState('')
  const [satuanErr,    setSatuanErr]    = useState<{ jual?: string; beli?: string }>({})

  // ── Modal Tambah Satuan Konversi ──────────────────────────────────────────
  const [konversiModalOpen, setKonversiModalOpen] = useState(false)
  const [konversiModalNilai, setKonversiModalNilai] = useState('')

  // ── BPOM & Resep & Racikan ────────────────────────────────────────────────
  const [hasBpom,      setHasBpom]      = useState(false)
  const [bpomNumber,   setBpomNumber]   = useState('')
  const [bpomExpired,  setBpomExpired]  = useState('')
  const [bpomErr,      setBpomErr]      = useState('')
  const [isResep,       setIsResep]       = useState(false)
  const [isRacikan,     setIsRacikan]     = useState(false)
  const [racikanRows,   setRacikanRows]   = useState<RacikanRow[]>([])
  const [racikanCabang, setRacikanCabang] = useState('')
  const racikanNextId = useRef(200)

  const nextId = useRef(1)

  // ── Confirm dialog ────────────────────────────────────────────────────────

  const [confirmOpen, setConfirmOpen] = useState(false)

  // ── Set All Price modal ───────────────────────────────────────────────────

  const [setPriceTarget, setSetPriceTarget] = useState<'sell' | 'purchase' | null>(null)
  const [setPriceInput,  setSetPriceInput]  = useState('')

  useEffect(() => {
    if (!open) return
    setForm(EMPTY)
    setErrors({})
    setSellRows([])
    setSellErr('')
    setPurchaseRows([])
    setPurchaseErr('')
    setKonversiRows([])
    setSatuanJualId('')
    setSatuanBeliId('')
    setSatuanErr({})
    setKonversiModalOpen(false)
    setKonversiModalNilai('')
    setHasBpom(false)
    setBpomNumber('')
    setBpomExpired('')
    setBpomErr('')
    setIsResep(false)
    setIsRacikan(false)
    setRacikanRows([])
    setRacikanCabang('')
    setKeterangan('')

    const loadOpts = !optsLoaded.current
    if (loadOpts) setLoadOpts(true)

    const optPromise: Promise<{ satuanList: SatuanOption[]; gudangList: GudangOption[]; kategoriList: DropdownOption[] }> = loadOpts
      ? Promise.allSettled([
          apiFetch<{ results: DropdownOption[] }>(API.produkGroupDropdown,    { method: 'POST' }),
          apiFetch<{ results: DropdownOption[] }>(API.produkJenisDropdown,    { method: 'POST' }),
          apiFetch<{ results: SatuanOption[] }>(API.produkSatuanDropdown,   { method: 'POST' }),
          apiFetch<{ results: Cabang[] }>(API.cabangListWithAll),
          apiFetch<{ results: { gudang_id: string; gudang_nama: string; gudang_kode: string; gudang_cabang: string }[] }>(API.gudangList, { method: 'POST', body: toFormBody({ limit: '500' }) }),
          apiFetch<{ results: DropdownOption[] }>(API.produkKategoriDropdown, { method: 'POST' }),
        ]).then(([g, j, s, c, gd, kt]) => {
          const satList  = s.status  === 'fulfilled' ? (s.value.results  ?? []) : []
          const gdRaw    = gd.status === 'fulfilled' ? (gd.value.results ?? []) : []
          const gdList: GudangOption[] = gdRaw.map((r) => ({ value: r.gudang_id, label: r.gudang_nama, kode: r.gudang_kode, cabang: r.gudang_cabang }))
          const ktList   = kt.status === 'fulfilled' ? (kt.value.results ?? []) : []
          if (g.status === 'fulfilled')  setGroups(g.value.results ?? [])
          if (j.status === 'fulfilled')  setJenis(j.value.results ?? [])
          setSatuan(satList)
          if (c.status === 'fulfilled')  setCabang((c.value.results ?? []).filter((x) => x.cabang_kode !== 'ALL'))
          setGudang(gdList)
          setKategori(ktList)
          optsLoaded.current = true
          return { satuanList: satList, gudangList: gdList, kategoriList: ktList }
        }).finally(() => setLoadOpts(false))
      : Promise.resolve({ satuanList, gudangList, kategoriList })

    if (editId) {
      optPromise.then(({ satuanList: satList, gudangList: gdList, kategoriList: ktList }) => {
        apiFetch<{
          success: boolean
          produk: Record<string, string>
          sell_rows: { cabang_kode: string; harga: string }[]
          purchase_rows: { cabang_kode: string; harga: string }[]
          konversi_rows: { konversi_id: string; from_satuan_id: string; to_satuan_id: string; nilai: string }[]
          racikan_rows: { produk_id: string; produk_nama: string; pracikan_satuan: string; satuan_id: string; satuan_nama: string; satuan_pakai_id: string; satuan_pakai_nama: string; satuan_beli_id: string; satuan_beli_nama: string; qty: string; pracikan_warehouse: string; pracikan_cabang: string }[]
        }>(`${API.produkDetail}?produk_id=${encodeURIComponent(editId)}`).then((res) => {
          if (!res.success) return
          const p = res.produk
          setForm({
            produk_kode:          p.produk_kode          ?? '',
            produk_kodelama:      p.produk_kodelama      ?? '',
            produk_nama:          p.produk_nama          ?? '',
            produk_nama_supplier: p.produk_nama_supplier ?? '',
            produk_group:         p.produk_group         ?? '',
            produk_kategori:      p.produk_kategori      ?? '',
            produk_jenis:         p.produk_jenis         ?? '',
            produk_aktif:         p.produk_aktif         ?? 'Aktif',
            purchase_ppn:         'PPN',
          })
          // Group/Jenis dropdown dedupe by nama (MIN id) bisa "menghilangkan"
          // id yang tersimpan di produk lama jika ada nama duplikat/mirip.
          // Sisipkan opsi sintetis dari data produk itu sendiri agar tetap terpilih.
          if (p.produk_group && p.group_nama) {
            setGroups((prev) => prev.some((o) => o.value === p.produk_group)
              ? prev : [...prev, { value: p.produk_group, label: p.group_nama }])
          }
          if (p.produk_jenis && p.jenis_nama) {
            setJenis((prev) => prev.some((o) => o.value === p.produk_jenis)
              ? prev : [...prev, { value: p.produk_jenis, label: p.jenis_nama }])
          }
          // Kategori disimpan sebagai nama (bukan id) dan dropdown di-dedupe
          // case-insensitive — jika produk tersimpan dengan varian case yang bukan
          // representatif (mis. "INVENTORY" sedangkan dropdown expose "Inventory"),
          // samakan value form ke representatif dropdown supaya tetap terpilih.
          if (p.produk_kategori) {
            const matchKategori = ktList.find((o) => o.value.toLowerCase() === p.produk_kategori.toLowerCase())
            if (matchKategori && matchKategori.value !== p.produk_kategori) {
              setForm((prev) => ({ ...prev, produk_kategori: matchKategori.value }))
            }
          }

          setKeterangan(p.produk_keterangan ?? '')
          setHasBpom(p.produk_bpom === 'Yes')
          setBpomNumber(p.produk_bpom_no ?? '')
          setBpomExpired(p.produk_bpom_expired ? p.produk_bpom_expired.substring(0, 10) : '')
          setIsResep(p.produk_resep === 'Yes')
          setIsRacikan(p.produk_racikan === '1')

          // Harga sell
          setSellRows((res.sell_rows ?? []).map((r) => ({
            id: nextId.current++,
            cabang_kode: r.cabang_kode,
            cabang_nama: '',
            harga: formatCurrency(String(r.harga)),
          })))
          // Harga purchase
          setPurchaseRows((res.purchase_rows ?? []).map((r) => ({
            id: nextId.current++,
            cabang_kode: r.cabang_kode,
            cabang_nama: '',
            harga: formatCurrency(String(r.harga)),
          })))
          // Konversi — 1 baris = 1 pasangan from_satuan (Satuan Beli) → to_satuan (Satuan Jual)
          const loadedKonversi: KonversiRow[] = (res.konversi_rows ?? []).map((k) => ({
            id:             racikanNextId.current++,
            from_satuan_id: k.from_satuan_id,
            to_satuan_id:   k.to_satuan_id,
            nilai:          k.nilai ?? '1',
          }))
          setKonversiRows(loadedKonversi)
          // Satuan Jual/Beli (header) — resolve dari baris konversi jika ada,
          // fallback ke pencarian by kode di satuanList (produk_satuan_pakai/beli
          // menyimpan satuan_kode, mis. "PCS", bukan satuan_nama "Pieces").
          // Data lama hasil migrate punya variasi case ("POT"/"pot"/"Pot",
          // "G"/"g") — cocokkan case-insensitive supaya tetap ter-lookup.
          const konversi = loadedKonversi[0]
          // Alias data legacy yang kodenya beda dari master satuan saat ini.
          const KODE_ALIAS: Record<string, string> = { G: 'GR' }
          const findByKode = (kodeRaw: string) => {
            const kode = KODE_ALIAS[kodeRaw.toUpperCase()] ?? kodeRaw
            return satList.find((s) => (s.kode ?? '').toLowerCase() === kode.toLowerCase())?.value ?? ''
          }
          setSatuanJualId(konversi?.to_satuan_id || (p.produk_satuan_pakai ? findByKode(p.produk_satuan_pakai) : '') || '')
          setSatuanBeliId(konversi?.from_satuan_id || (p.produk_satuan_beli ? findByKode(p.produk_satuan_beli) : '') || '')
          // Racikan BOM — tiru logika perawatan: build opts dari satuan_pakai & satuan_beli produk bahan
          if (p.produk_racikan === '1') {
            setRacikanRows((res.racikan_rows ?? []).map((r) => {
              const gudangKode = r.pracikan_warehouse ?? ''
              // Build satuanOpts dari satuan_pakai dan satuan_beli produk bahan
              const opts: { value: string; label: string }[] = []
              if (r.satuan_pakai_id && r.satuan_pakai_nama)
                opts.push({ value: String(r.satuan_pakai_id), label: r.satuan_pakai_nama })
              if (r.satuan_beli_id && r.satuan_beli_nama &&
                  String(r.satuan_beli_id) !== String(r.satuan_pakai_id))
                opts.push({ value: String(r.satuan_beli_id), label: r.satuan_beli_nama + ' (Beli)' })
              // satuan_id yang tersimpan di pracikan_satuan (kode) → resolve dari opts atau satuan_id JOIN
              const resolvedId = r.satuan_id
                ?? opts.find((o) => o.value === r.satuan_pakai_id)?.value
                ?? opts[0]?.value
                ?? ''
              const satuanNama = opts.find((o) => o.value === resolvedId)?.label ?? r.satuan_nama ?? ''
              // Lookup gudang_id dari gudangList berdasarkan kode
              const matchedGudang = gdList.find((g) => g.kode === gudangKode)
              const gudang_id     = matchedGudang?.value ?? ''
              return {
                id:            racikanNextId.current++,
                produk_id:     r.produk_id ?? '',
                produk_nama:   r.produk_nama ?? '',
                satuan_id:     resolvedId,
                satuan_nama:   satuanNama,
                qty:           r.qty ? String(parseFloat(r.qty)) : '',
                gudang_id,
                gudang_kode:   gudangKode,
                gudang_cabang: r.pracikan_cabang ?? '',
                satuanOpts:    opts.length > 0 ? opts : satList,
              }
            }))
          }
        }).catch(() => {/* silently ignore */})
      })
    }
  }, [open, editId])

  function set(field: keyof FormState, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => ({ ...prev, [field]: '' }))
  }

  // ── Currency helpers ──────────────────────────────────────────────────────

  function formatCurrency(val: string): string {
    const digits = val.replace(/\D/g, '')
    if (!digits) return ''
    return parseInt(digits, 10).toLocaleString('id-ID')
  }

  function parseCurrency(val: string): number {
    return parseFloat(val.replace(/\./g, '').replace(',', '.')) || 0
  }

  function handleSetPriceAll() {
    const harga    = parseCurrency(setPriceInput)
    if (isNaN(harga) || harga < 0) return
    const hargaStr = formatCurrency(String(Math.round(harga)))
    const setter   = setPriceTarget === 'sell' ? setSellRows : setPurchaseRows

    setter((prev) => {
      const existing = new Map(prev.map((r) => [r.cabang_kode, r]))
      return cabangList.map((c) => {
        if (existing.has(c.cabang_kode)) {
          return { ...existing.get(c.cabang_kode)!, harga: hargaStr }
        }
        return { id: nextId.current++, cabang_kode: c.cabang_kode, cabang_nama: c.cabang_nama, harga: hargaStr }
      })
    })

    if (setPriceTarget === 'sell') setSellErr('')
    else setPurchaseErr('')
    setSetPriceTarget(null)
    setSetPriceInput('')
  }

  // ── Harga row helpers ─────────────────────────────────────────────────────

  function makeRow(): HargaRow {
    return { id: nextId.current++, cabang_kode: '', cabang_nama: '', harga: '' }
  }

  function updateRows(
    setter: React.Dispatch<React.SetStateAction<HargaRow[]>>,
    id: number,
    field: 'cabang_kode' | 'harga',
    value: string,
  ) {
    setter((prev) => prev.map((r) => {
      if (r.id !== id) return r
      if (field === 'cabang_kode') {
        const cab = cabangList.find((c) => c.cabang_kode === value)
        return { ...r, cabang_kode: value, cabang_nama: cab?.cabang_nama ?? '' }
      }
      return { ...r, harga: value }
    }))
  }

  // ── Validate ──────────────────────────────────────────────────────────────

  const [konversiErr, setKonversiErr] = useState('')

  function validate(): boolean {
    const e: Partial<Record<keyof FormState, string>> = {}
    if (!form.produk_nama.trim()) e.produk_nama  = 'Nama produk wajib diisi'
    if (!form.produk_group)       e.produk_group = 'Group wajib dipilih'
    if (!form.produk_jenis)       e.produk_jenis = 'Jenis wajib dipilih'
    setErrors(e)

    let sellOk = true
    if (sellRows.length === 0) {
      setSellErr('Minimal 1 harga per cabang wajib diisi')
      sellOk = false
    } else {
      const invalid = sellRows.some((r) => !r.cabang_kode || !r.harga)
      if (invalid) { setSellErr('Pilih cabang dan isi harga untuk setiap baris'); sellOk = false }
      else setSellErr('')
    }

    let purchaseOk = true
    if (purchaseRows.length === 0) {
      setPurchaseErr('Minimal 1 harga per cabang wajib diisi')
      purchaseOk = false
    } else {
      const invalid = purchaseRows.some((r) => !r.cabang_kode || !r.harga)
      if (invalid) { setPurchaseErr('Pilih cabang dan isi harga untuk setiap baris'); purchaseOk = false }
      else setPurchaseErr('')
    }

    const satuanE: { jual?: string; beli?: string } = {}
    if (!satuanJualId) satuanE.jual = 'Satuan Jual wajib dipilih'
    if (!satuanBeliId) satuanE.beli = 'Satuan Beli wajib dipilih'
    setSatuanErr(satuanE)
    const satuanOk = Object.keys(satuanE).length === 0
    setKonversiErr('')

    if (hasBpom && !bpomExpired) {
      setBpomErr('BPOM expired date wajib diisi')
    } else {
      setBpomErr('')
    }

    // Resep racikan (bahan + qty) tidak lagi diisi di sini — dikelola lewat
    // menu BOM Recipe (lihat Section "Produk Racikan (BOM)" di bawah). Toggle
    // ini hanya menyimpan flag produk_racikan_flag, tidak ada validasi baris.

    const bpomOk = !(hasBpom && !bpomExpired)
    return Object.keys(e).length === 0 && sellOk && purchaseOk && satuanOk && bpomOk
  }

  // ── Submit ────────────────────────────────────────────────────────────────

  function handleSubmit() {
    if (!validate()) return
    setConfirmOpen(true)
  }

  async function doSave() {
    setConfirmOpen(false)
    setSaving(true)
    setSavingStatus('saving')
    setSavingMsg('Menyimpan data produk...')

    try {
      const payload: Record<string, string> = {
        produk_kode:          form.produk_kode.trim(),
        produk_kodelama:      form.produk_kodelama.trim(),
        produk_nama:          form.produk_nama.trim(),
        produk_nama_supplier: form.produk_nama_supplier.trim(),
        produk_group:         form.produk_group,
        produk_jenis:         form.produk_jenis,
        produk_kategori:      form.produk_kategori,
        produk_aktif:         form.produk_aktif,
        produk_keterangan:    keterangan.trim(),
        purchase_ppn:         'PPN', // form PPN dihapus — nilai sudah tidak dipakai backend (diambil dari app_setting), selalu kirim PPN agar backend tidak error
        produk_satuan_jual:   satuanJualId,
        produk_satuan_beli:   satuanBeliId,
        sell_rows:            JSON.stringify(sellRows.map((r) => ({ cabang_kode: r.cabang_kode, harga: parseCurrency(r.harga) }))),
        purchase_rows:        JSON.stringify(purchaseRows.map((r) => ({ cabang_kode: r.cabang_kode, harga: parseCurrency(r.harga) }))),
        konversi_rows:        JSON.stringify(konversiRows.filter((r) => r.from_satuan_id && r.to_satuan_id).map((r) => ({
          from_satuan_id: r.from_satuan_id,
          to_satuan_id:   r.to_satuan_id,
          nilai:          parseFloat(r.nilai) || 1,
        }))),
        has_bpom:            hasBpom ? 'Yes' : 'No',
        produk_bpom:         hasBpom ? bpomNumber : '',
        produk_bpom_expired: hasBpom ? bpomExpired : '',
        produk_resep:        isResep ? 'Yes' : 'No',
        produk_racikan_flag: isRacikan ? '1' : '0',
        racikan_cabang:      racikanCabang,
        racikan_rows:        isRacikan
          ? JSON.stringify(racikanRows.filter((r) => r.produk_id && parseFloat(r.qty) > 0).map((r) => ({
              produk_id:     r.produk_id,
              satuan_id:     r.satuan_id,
              satuan_nama:   r.satuanOpts.find((s) => s.value === r.satuan_id)?.label?.replace(/ \(.*\)$/, '') ?? r.satuan_nama,
              qty:           r.qty,
              gudang_kode:   r.gudang_kode,
              gudang_cabang: r.gudang_cabang,
            })))
          : '[]',
      }

      if (isEdit) payload.produk_id = editId!

      const url = isEdit ? API.produkUpdate : API.produkCreate
      const res = await apiFetch<{ success: boolean; message?: string }>(url, {
        method: 'POST',
        body: toFormBody(payload),
      })

      if (!res.success) throw new Error(res.message ?? 'Gagal menyimpan')

      setSavingStatus('success')
      setSavingMsg(`Produk "${form.produk_nama}" berhasil ${isEdit ? 'diupdate' : 'ditambahkan'}`)
      await new Promise((r) => setTimeout(r, 1400))
      setSaving(false)
      onSaved()
      onClose()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan'
      setSavingStatus('error')
      setSavingMsg(msg)
      await new Promise((r) => setTimeout(r, 2000))
      setSaving(false)
    }
  }

  // ── Render helpers ────────────────────────────────────────────────────────

  const inputCls = (err?: string) =>
    `h-8 px-3 text-[13px] border rounded-md outline-none w-full transition-colors ` +
    (err ? 'border-red-400 focus:border-red-500' : 'border-gray-300 focus:border-brand-400')

  function field(label: string, required: boolean, errKey: keyof FormState | undefined, children: React.ReactNode) {
    return (
      <div className="flex flex-col gap-1">
        <label className="text-[13px] font-medium text-gray-700">
          {label}{required && <span className="text-red-500 ml-0.5">*</span>}
        </label>
        {children}
        {errKey && errors[errKey] && <p className="text-[11px] text-red-500">{errors[errKey]}</p>}
      </div>
    )
  }

  const sellUsed     = new Set(sellRows.map((r) => r.cabang_kode))
  const purchaseUsed = new Set(purchaseRows.map((r) => r.cabang_kode))

  // Satuan Jual/Beli tampil sebagai kode (mis. "PCS"), nama (mis. "Pieces")
  // hanya sebagai sublabel — value & data tersimpan tetap satuan_id → satuan_kode.
  const satuanOptsByKode: DropdownOption[] = satuanList.map((s) => ({ value: s.value, label: s.kode || s.label }))
  const satuanSublabel = (o: DropdownOption) => satuanList.find((s) => s.value === o.value)?.label

  // ── JSX ───────────────────────────────────────────────────────────────────

  return (
    <>
      <SavingOverlay open={saving} message={savingMsg} status={savingStatus} />

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={doSave}
        title={isEdit ? 'Konfirmasi Update' : 'Konfirmasi Simpan'}
        message={
          <span>
            {isEdit ? 'Update' : 'Simpan'} produk <strong>{form.produk_nama || '—'}</strong>?<br />
            <span className="text-[12px] text-gray-500">
              {sellRows.length} harga Sell · {purchaseRows.length} harga Purchase
            </span>
          </span>
        }
        confirmText={isEdit ? 'Ya, Update' : 'Ya, Simpan'}
      />

      {/* ── Set All Price Modal ── */}
      {setPriceTarget !== null && createPortal(
        <div className="fixed inset-0 z-[200000] flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-lg shadow-2xl w-[340px] overflow-hidden">
            <div className="px-4 py-3 bg-[#4a5568] text-white">
              <p className="text-[14px] font-semibold">
                Set Price — {setPriceTarget === 'sell' ? 'Sell' : 'Purchase'} — Semua Cabang
              </p>
              <p className="text-[11px] text-gray-300 mt-0.5">
                Harga akan diterapkan ke {cabangList.length} cabang aktif
              </p>
            </div>
            <div className="px-4 py-4 flex flex-col gap-3">
              <div>
                <label className="block text-[12px] font-medium text-gray-600 mb-1">
                  Harga (Rp) <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-gray-400 font-medium">Rp</span>
                  <input
                    autoFocus
                    type="text"
                    inputMode="numeric"
                    value={setPriceInput}
                    onChange={(e) => setSetPriceInput(formatCurrency(e.target.value))}
                    onKeyDown={(e) => e.key === 'Enter' && handleSetPriceAll()}
                    placeholder="0"
                    className="h-9 w-full pl-9 pr-3 text-[14px] text-right border border-gray-300 rounded-md outline-none focus:border-brand-400"
                  />
                </div>
                {setPriceInput && (
                  <p className="text-[11px] text-gray-400 mt-1 text-right">Rp {setPriceInput}</p>
                )}
              </div>
              <p className="text-[11px] text-gray-500 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                Baris yang sudah ada akan diperbarui harganya. Baris baru akan ditambahkan untuk cabang yang belum ada.
              </p>
            </div>
            <div className="flex justify-end gap-2 px-4 py-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => { setSetPriceTarget(null); setSetPriceInput('') }}
                className="h-8 px-4 text-[13px] text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSetPriceAll}
                disabled={!setPriceInput}
                className="h-8 px-4 text-[13px] font-medium text-white bg-brand-600 rounded-md hover:bg-brand-700 disabled:opacity-40 transition-colors"
              >
                Set
              </button>
            </div>
          </div>
        </div>
      , document.body)}

      <Modal
        open={open}
        onClose={onClose}
        title={isEdit ? 'Edit Produk' : 'Tambah Produk'}
        width={720}
        bodyPadding
        zoom={1}
        centered
        maxHeight="92vh"
        footer={
          <>
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-4 text-[13px] font-medium text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
            >
              Batal
            </button>
            <Button size="sm" onClick={handleSubmit}>
              Simpan
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-0">

          {/* ═══ 1. Identitas ═══ */}
          <Section title="Identitas">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              {field('Kode Produk', false, 'produk_kode',
                <input
                  className={isEdit ? `${inputCls()} bg-gray-50 text-gray-500 cursor-not-allowed` : inputCls(errors.produk_kode)}
                  value={form.produk_kode}
                  onChange={(e) => !isEdit && set('produk_kode', e.target.value)}
                  readOnly={isEdit}
                  placeholder="Kosongkan — generate otomatis dari Group+Jenis"
                  maxLength={20}
                />
              )}
              {field('Kode Lama', false, 'produk_kodelama',
                <input
                  className={inputCls()}
                  value={form.produk_kodelama}
                  onChange={(e) => set('produk_kodelama', e.target.value)}
                  placeholder="Kode lama (opsional)"
                  maxLength={20}
                />
              )}
              <div className="col-span-2">
                {field('Nama Produk', true, 'produk_nama',
                  <input
                    className={inputCls(errors.produk_nama)}
                    value={form.produk_nama}
                    onChange={(e) => set('produk_nama', e.target.value)}
                    placeholder="Nama lengkap produk"
                  />
                )}
              </div>
              <div className="col-span-2">
                {field('Nama di Supplier', false, 'produk_nama_supplier',
                  <input
                    className={inputCls()}
                    value={form.produk_nama_supplier}
                    onChange={(e) => set('produk_nama_supplier', e.target.value)}
                    placeholder="Nama produk sesuai faktur supplier (opsional)"
                  />
                )}
              </div>
            </div>
          </Section>

          {/* ═══ 2. Klasifikasi ═══ */}
          <Section title="Klasifikasi">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              {field('Group', true, 'produk_group',
                <SearchSelect
                  options={groups}
                  value={form.produk_group}
                  onChange={(v) => { set('produk_group', v); setErrors((prev) => ({ ...prev, produk_group: undefined })) }}
                  placeholder="— Pilih Group —"
                  disabled={isEdit || loadOpts}
                  error={errors.produk_group}
                />
              )}
              {field('Jenis', true, 'produk_jenis',
                <SearchSelect
                  options={jenisList}
                  value={form.produk_jenis}
                  onChange={(v) => { set('produk_jenis', v); setErrors((prev) => ({ ...prev, produk_jenis: undefined })) }}
                  placeholder="— Pilih Jenis —"
                  disabled={isEdit || loadOpts}
                  error={errors.produk_jenis}
                />
              )}
              {field('Kategori', false, 'produk_kategori',
                <SearchSelect
                  options={kategoriList}
                  value={form.produk_kategori}
                  onChange={(v) => set('produk_kategori', v)}
                  placeholder="— Pilih Kategori —"
                  disabled={loadOpts}
                />
              )}
              <div className="flex flex-col gap-1">
                <label className="text-[13px] font-medium text-gray-700">
                  Satuan Jual<span className="text-red-500 ml-0.5">*</span>
                </label>
                <SearchSelect
                  options={satuanOptsByKode}
                  value={satuanJualId}
                  onChange={(v) => { setSatuanJualId(v); setSatuanErr((prev) => ({ ...prev, jual: undefined })); setKonversiRows([]) }}
                  placeholder="— Pilih Satuan Jual —"
                  disabled={loadOpts}
                  error={satuanErr.jual}
                  sublabel={satuanSublabel}
                />
                {satuanErr.jual && <p className="text-[11px] text-red-500">{satuanErr.jual}</p>}
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[13px] font-medium text-gray-700">
                  Satuan Beli<span className="text-red-500 ml-0.5">*</span>
                </label>
                <SearchSelect
                  options={satuanOptsByKode}
                  value={satuanBeliId}
                  onChange={(v) => { setSatuanBeliId(v); setSatuanErr((prev) => ({ ...prev, beli: undefined })); setKonversiRows([]) }}
                  placeholder="— Pilih Satuan Beli —"
                  disabled={loadOpts}
                  error={satuanErr.beli}
                  sublabel={satuanSublabel}
                />
                {satuanErr.beli && <p className="text-[11px] text-red-500">{satuanErr.beli}</p>}
              </div>
            </div>
          </Section>

          {/* ═══ 3. Sell ═══ */}
          <Section title="Sell">
            <HargaTable
              key={`sell-${editId ?? 'new'}`}
              rows={sellRows}
              cabangList={cabangList}
              usedCabang={sellUsed}
              errMsg={sellErr}
              onAdd={() => setSellRows((prev) => [...prev, makeRow()])}
              onSetAll={() => { setSetPriceInput(''); setSetPriceTarget('sell') }}
              onChange={(id, f, v) => { updateRows(setSellRows, id, f, v); setSellErr('') }}
              onRemove={(id) => setSellRows((prev) => prev.filter((r) => r.id !== id))}
              fmtCurrency={formatCurrency}
              defaultOpen={!isEdit}
            />
          </Section>

          {/* ═══ 4. Purchase ═══ */}
          <Section title="Purchase">
            <HargaTable
              key={`purchase-${editId ?? 'new'}`}
              rows={purchaseRows}
              cabangList={cabangList}
              usedCabang={purchaseUsed}
              errMsg={purchaseErr}
              onAdd={() => setPurchaseRows((prev) => [...prev, makeRow()])}
              onSetAll={() => { setSetPriceInput(''); setSetPriceTarget('purchase') }}
              onChange={(id, f, v) => { updateRows(setPurchaseRows, id, f, v); setPurchaseErr('') }}
              onRemove={(id) => setPurchaseRows((prev) => prev.filter((r) => r.id !== id))}
              fmtCurrency={formatCurrency}
              defaultOpen={!isEdit}
            />
          </Section>

          {/* ═══ 5. Satuan Konversi (opsional) ═══ */}
          <Section title="Satuan Konversi" action={
            konversiRows.length === 0 ? (
              <button
                type="button"
                onClick={() => {
                  if (!satuanJualId || !satuanBeliId) {
                    setKonversiErr('Isi Satuan Jual dan Satuan Beli pada bagian Klasifikasi terlebih dahulu')
                    return
                  }
                  setKonversiErr('')
                  setKonversiModalNilai('')
                  setKonversiModalOpen(true)
                }}
                className="inline-flex items-center gap-1 h-6 px-2.5 text-[12px] font-medium text-white bg-gray-800 rounded hover:bg-black transition-colors"
              >
                <Plus className="w-3 h-3" strokeWidth={2.5} />
                Tambah
              </button>
            ) : null
          }>
            {konversiRows.length === 0 ? (
              <p className="py-3 text-center text-[12px] text-gray-400 border border-dashed border-gray-200 rounded-lg">
                Belum ada satuan konversi (opsional). Klik <strong>Tambah</strong> untuk mendefinisikan rasio Satuan Beli ↔ Satuan Jual.
              </p>
            ) : (
              <div className="border border-gray-200 rounded-lg overflow-hidden">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50/60">
                      <th className="text-left px-3 py-1.5 font-medium text-gray-600 w-[35%]">Satuan Beli</th>
                      <th className="text-left px-3 py-1.5 font-medium text-gray-600 w-[35%]">Satuan Jual</th>
                      <th className="text-right px-3 py-1.5 font-medium text-gray-600 w-[20%]">Nilai Konversi</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody>
                    {konversiRows.map((row) => (
                      <tr key={row.id} className="border-b border-gray-100 last:border-b-0">
                        <td className="px-3 py-1.5 text-gray-700">
                          {satuanList.find((s) => s.value === satuanBeliId)?.label ?? '—'}
                        </td>
                        <td className="px-3 py-1.5 text-gray-700">
                          {satuanList.find((s) => s.value === satuanJualId)?.label ?? '—'}
                        </td>
                        <td className="px-3 py-1.5 text-right text-gray-700">{row.nilai}</td>
                        <td className="px-1.5 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => setKonversiRows((prev) => prev.filter((r) => r.id !== row.id))}
                            className="p-1 text-gray-400 hover:text-red-500 transition-colors rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-3 py-2 bg-blue-50 border-t border-blue-100 text-[11px] text-blue-600 font-mono">
                  1 {satuanList.find((s) => s.value === satuanBeliId)?.label ?? 'Satuan Beli'} = {konversiRows[0]?.nilai ?? '-'} {satuanList.find((s) => s.value === satuanJualId)?.label ?? 'Satuan Jual'}
                </div>
              </div>
            )}
            {konversiErr && (
              <p className="mt-2 text-[11px] text-red-500">{konversiErr}</p>
            )}
          </Section>

          {/* ═══ Modal Tambah Satuan Konversi ═══ */}
          {konversiModalOpen && createPortal(
            <div className="fixed inset-0 z-[200000] flex items-center justify-center bg-black/40">
              <div className="bg-white rounded-lg shadow-2xl w-[380px] overflow-hidden">
                <div className="px-4 py-3 bg-[#4a5568] text-white">
                  <p className="text-[14px] font-semibold">Tambah Satuan Konversi</p>
                  <p className="text-[11px] text-gray-300 mt-0.5">
                    Definisikan berapa Satuan Jual dalam 1 Satuan Beli
                  </p>
                </div>
                <div className="px-4 py-4 flex flex-col gap-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-medium text-gray-600 mb-1">From unit (Satuan Beli)</label>
                      <div className="h-9 px-3 flex items-center text-[13px] bg-gray-50 border border-gray-200 rounded text-gray-500">
                        {satuanList.find((s) => s.value === satuanBeliId)?.label ?? '—'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-gray-600 mb-1">To unit (Satuan Jual)</label>
                      <div className="h-9 px-3 flex items-center text-[13px] bg-gray-50 border border-gray-200 rounded text-gray-500">
                        {satuanList.find((s) => s.value === satuanJualId)?.label ?? '—'}
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-gray-600 mb-1">
                      Nilai Konversi <span className="text-red-500">*</span>
                      <span className="ml-1 text-gray-400 font-normal">(1 Satuan Beli = berapa Satuan Jual)</span>
                    </label>
                    <input
                      autoFocus
                      type="number"
                      min={0}
                      step="any"
                      value={konversiModalNilai}
                      onChange={(e) => setKonversiModalNilai(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && konversiModalNilai && Number(konversiModalNilai) > 0 && (() => {
                        setKonversiRows([{ id: nextId.current++, from_satuan_id: satuanBeliId, to_satuan_id: satuanJualId, nilai: konversiModalNilai }])
                        setKonversiModalOpen(false)
                      })()}
                      placeholder="Contoh: 10"
                      className="h-9 w-full px-3 text-[14px] border border-gray-300 rounded-md outline-none focus:border-brand-400"
                    />
                  </div>
                  {konversiModalNilai && Number(konversiModalNilai) > 0 && (
                    <p className="text-[11px] text-gray-500 font-mono">
                      1 {satuanList.find((s) => s.value === satuanBeliId)?.label} = {konversiModalNilai} {satuanList.find((s) => s.value === satuanJualId)?.label}
                    </p>
                  )}
                </div>
                <div className="flex justify-end gap-2 px-4 py-3 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setKonversiModalOpen(false)}
                    className="h-8 px-4 text-[13px] text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={!konversiModalNilai || Number(konversiModalNilai) <= 0}
                    onClick={() => {
                      setKonversiRows([{ id: nextId.current++, from_satuan_id: satuanBeliId, to_satuan_id: satuanJualId, nilai: konversiModalNilai }])
                      setKonversiModalOpen(false)
                    }}
                    className="h-8 px-4 text-[13px] font-medium text-white bg-brand-600 rounded-md hover:bg-brand-700 disabled:opacity-40 transition-colors"
                  >
                    Tambah
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )}

          {/* ═══ 6. Regulasi ═══ */}
          <Section title="Regulasi & Jenis Produk">
            <div className="flex flex-col gap-3">

              {/* Row 1: Produk Resep */}
              <div className="flex items-center">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isResep}
                    onChange={(e) => setIsResep(e.target.checked)}
                    className="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-400"
                  />
                  <span className="text-[13px] font-medium text-gray-700 select-none">Produk Resep</span>
                </label>
              </div>

              {/* Row 2: BPOM */}
              <div className="flex items-start gap-4">
                <label className="flex items-center gap-2 cursor-pointer mt-1.5 flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={hasBpom}
                    onChange={(e) => { setHasBpom(e.target.checked); if (!e.target.checked) { setBpomNumber(''); setBpomExpired(''); setBpomErr('') } }}
                    className="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-400"
                  />
                  <span className="text-[13px] font-medium text-gray-700 select-none">BPOM</span>
                </label>
                <div className={`flex-1 grid grid-cols-2 gap-3 transition-opacity ${hasBpom ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
                  <div className="flex flex-col gap-1">
                    <label className="text-[12px] text-gray-500">Nomor BPOM</label>
                    <input
                      className="h-8 px-3 text-[13px] border border-gray-300 rounded-md outline-none focus:border-brand-400 disabled:bg-gray-50"
                      value={bpomNumber}
                      onChange={(e) => setBpomNumber(e.target.value)}
                      placeholder="Contoh: BPOM RI MD 123456789"
                      disabled={!hasBpom}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[12px] text-gray-500">
                      BPOM Expired Date{hasBpom && <span className="text-red-500 ml-0.5">*</span>}
                    </label>
                    <input
                      type="date"
                      className={`h-8 px-3 text-[13px] border rounded-md outline-none focus:border-brand-400 disabled:bg-gray-50 ${bpomErr ? 'border-red-400' : 'border-gray-300'}`}
                      value={bpomExpired}
                      onChange={(e) => { setBpomExpired(e.target.value); setBpomErr('') }}
                      disabled={!hasBpom}
                    />
                    {bpomErr && <p className="text-[11px] text-red-500">{bpomErr}</p>}
                  </div>
                </div>
              </div>

              {/* Row 3: Produk Racikan */}
              <div className="flex items-center">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isRacikan}
                    onChange={(e) => { setIsRacikan(e.target.checked); if (!e.target.checked) setRacikanRows([]) }}
                    className="w-4 h-4 rounded border-gray-300 text-brand-600 focus:ring-brand-400"
                  />
                  <span className="text-[13px] font-medium text-gray-700 select-none">Produk Racikan</span>
                </label>
              </div>
            </div>
          </Section>

          {/* ═══ 7. Racikan BOM ═══ */}
          {/* Bahan + qty racikan tidak lagi diedit di sini — dikelola lewat
              menu BOM Recipe (Draft -> Waiting Approval -> Approved per
              cabang), supaya perubahan resep melalui review & tercatat
              versinya. Section ini sekarang murni informatif; racikanRows
              tetap dipakai utk MENAMPILKAN resep saat ini (baca-saja) yang
              dikembalikan detail() dari produk_racikan (read-model). */}
          <Section title="Produk Racikan (BOM)">
            {!isRacikan ? (
              <div className="flex items-center gap-2 py-3 px-3 bg-gray-50 border border-dashed border-gray-200 rounded-lg text-[12px] text-gray-400">
                <FlaskConical className="w-4 h-4 flex-shrink-0" />
                Aktifkan centang <strong className="mx-1 text-gray-600">Produk Racikan</strong> untuk menandai produk ini sebagai racikan.
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 py-2.5 px-3 mb-3 bg-blue-50 border border-blue-200 rounded-lg text-[12px] text-blue-700">
                  <FlaskConical className="w-4 h-4 flex-shrink-0" />
                  Bahan &amp; qty resep dikelola di menu <strong className="mx-1">BOM Recipe</strong> (Inventory), lengkap dengan versi &amp; approval per cabang. Daftar di bawah ini hanya menampilkan resep yang sedang aktif.
                </div>
                {racikanRows.length === 0 ? (
                  <p className="py-3 text-center text-[12px] border border-dashed border-gray-200 rounded-lg text-gray-400">
                    Belum ada resep aktif untuk produk ini. Buat di menu BOM Recipe.
                  </p>
                ) : (
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-[13px]">
                      <thead>
                        <tr className="border-b border-gray-200 bg-gray-50/60">
                          <th className="text-left px-3 py-1.5 font-medium text-gray-600">Produk Bahan</th>
                          <th className="text-left px-3 py-1.5 font-medium text-gray-600 w-[22%]">Satuan</th>
                          <th className="text-left px-3 py-1.5 font-medium text-gray-600 w-[22%]">Gudang</th>
                          <th className="text-right px-3 py-1.5 font-medium text-gray-600 w-[18%]">Qty</th>
                        </tr>
                      </thead>
                      <tbody>
                        {racikanRows.map((row) => (
                          <tr key={row.id} className="border-b border-gray-100 last:border-b-0">
                            <td className="px-3 py-1.5 text-gray-700">{row.produk_nama || '-'}</td>
                            <td className="px-3 py-1.5 text-gray-600">{row.satuan_nama || '-'}</td>
                            <td className="px-3 py-1.5 text-gray-600">{row.gudang_kode || '-'}</td>
                            <td className="px-3 py-1.5 text-right font-mono text-gray-700">{row.qty || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </Section>

          {/* ═══ 8. Lainnya ═══ */}
          <Section title="Lainnya">
            <div className="flex flex-col gap-3">
              <div className="max-w-[240px]">
                {field('Status', false, undefined,
                  <select
                    className="h-8 px-2 text-[13px] border border-gray-300 rounded-md outline-none w-full bg-white focus:border-brand-400 transition-colors"
                    value={form.produk_aktif}
                    onChange={(e) => set('produk_aktif', e.target.value)}
                  >
                    <option value="Aktif">Aktif</option>
                    <option value="Tidak Aktif">Tidak Aktif</option>
                  </select>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[13px] font-medium text-gray-700">Keterangan</label>
                <textarea
                  className="px-3 py-2 text-[13px] border border-gray-300 rounded-md outline-none focus:border-brand-400 resize-none"
                  rows={3}
                  value={keterangan}
                  onChange={(e) => setKeterangan(e.target.value)}
                  placeholder="Keterangan tambahan (opsional)"
                />
              </div>
            </div>
          </Section>

        </div>
      </Modal>
    </>
  )
}
