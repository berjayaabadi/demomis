import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Plus, Trash2, Tag, ChevronUp } from 'lucide-react'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import SavingOverlay from '@/components/ui/saving-overlay'
import { Button } from '@/components/ui/button'
import { API, apiFetch, toFormBody } from '@/lib/api'

// ─── Types ───────────────────────────────────────────────────────────────────

interface DropdownOption { value: string; label: string }
interface Cabang { cabang_kode: string; cabang_nama: string }

interface HargaRow {
  id: number
  cabang_kode: string
  cabang_nama: string
  harga: string
}

interface GudangOption { value: string; label: string }

interface BomRow {
  id: number
  produk_id: string
  produk_nama: string
  satuan_id: string
  satuan_nama: string
  qty: string
  gudang_kode: string
  satuanOptions: SatuanOption[]
}

interface SatuanOption { value: string; label: string }

function formatCurrencyStatic(val: number | string): string {
  const n = Number(String(val).replace(/\./g, '').replace(',', '.'))
  if (!n) return ''
  return Math.round(n).toLocaleString('id-ID')
}
interface ProdukResult {
  value: string
  label: string
  produk_kode: string
  satuan_pakai_id: string
  satuan_pakai_nama: string
  satuan_beli_id: string
  satuan_beli_nama: string
}

interface FormState {
  rawat_kode:      string
  rawat_kode_lama: string
  rawat_nama:      string
  rawat_group:     string
  rawat_jenis:     string
  rawat_kategori:  string
  rawat_durasi:    string
  rawat_ins_ref:   string
  rawat_ins_asst:  string
  rawat_aktif:     string
}

const EMPTY: FormState = {
  rawat_kode:      '',
  rawat_kode_lama: '',
  rawat_nama:      '',
  rawat_group:     '',
  rawat_jenis:     '',
  rawat_kategori:  '',
  rawat_durasi:    '',
  rawat_ins_ref:   '',
  rawat_ins_asst:  '',
  rawat_aktif:     'Aktif',
}

// ─── Inline SearchSelect ──────────────────────────────────────────────────────
// Dipakai untuk Group 1, Group 2, Kategori — semua data lokal (tidak fetch ulang)

interface SearchSelectProps {
  options:     DropdownOption[]
  value:       string
  onChange:    (v: string) => void
  placeholder: string
  disabled?:   boolean
  error?:      string
  height?:     number
}

function SearchSelect({ options, value, onChange, placeholder, disabled, error, height = 240 }: SearchSelectProps) {
  const [open,  setOpen]  = useState(false)
  const [query, setQuery] = useState('')
  const wrapRef  = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const filtered = query
    ? options.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()))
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
                {o.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── BOM Row with inline produk select-search ────────────────────────────────

interface BomRowItemProps {
  row: BomRow
  gudangList: GudangOption[]
  onProdukChange: (p: ProdukResult) => void
  onFieldChange: (f: 'satuan_id' | 'qty' | 'gudang_kode', v: string) => void
  onRemove: () => void
  canSave: boolean
}

function BomRowItem({ row, gudangList, onProdukChange, onFieldChange, onRemove, canSave }: BomRowItemProps) {
  const [query,    setQuery]    = useState(row.produk_nama)
  const [results,  setResults]  = useState<ProdukResult[]>([])
  const [open,     setOpen]     = useState(false)
  const [loading,  setLoading]  = useState(false)
  const wrapRef  = useRef<HTMLDivElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    if (!open) return
    function onMd(e: MouseEvent) {
      if (wrapRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [open])

  function handleQueryChange(val: string) {
    setQuery(val)
    clearTimeout(timerRef.current)
    if (!val.trim()) { setResults([]); setOpen(false); return }
    timerRef.current = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await apiFetch<{ results: ProdukResult[] }>(API.perawatanProdukSearch, {
          method: 'POST',
          body: toFormBody({ query: val, limit: '20' }),
        })
        const list = res.results ?? []
        setResults(list)
        setOpen(list.length > 0)
      } catch {
        setResults([])
        setOpen(false)
      } finally {
        setLoading(false)
      }
    }, 200)
  }

  function selectProduk(p: ProdukResult) {
    setQuery(p.label)
    setResults([])
    setOpen(false)
    onProdukChange(p)
  }

  return (
    <tr className="border-b border-gray-100 last:border-b-0 align-middle">
      <td className="px-2 py-1.5">
        <div ref={wrapRef} className="relative">
          <input
            type="text"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            onFocus={() => query && results.length && setOpen(true)}
            placeholder="Cari kode / nama produk..."
            readOnly={!canSave}
            className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400"
          />
          {loading && (
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-gray-400">...</span>
          )}
          {open && results.length > 0 && createPortal(
            <div
              style={{
                position: 'fixed',
                zIndex: 300000,
                top: (wrapRef.current?.getBoundingClientRect().bottom ?? 0) + 2,
                left: wrapRef.current?.getBoundingClientRect().left ?? 0,
                width: Math.max(300, wrapRef.current?.getBoundingClientRect().width ?? 300),
              }}
              className="bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto"
            >
              {results.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onMouseDown={() => selectProduk(p)}
                  className="w-full text-left px-3 py-1.5 text-[12px] border-b border-gray-50 last:border-b-0 hover:bg-brand-50 hover:text-brand-700 transition-colors"
                >
                  {p.produk_kode && <span className="text-gray-400 mr-1.5">[{p.produk_kode}]</span>}
                  <span className="font-medium">{p.label}</span>
                </button>
              ))}
            </div>,
            document.body
          )}
        </div>
      </td>
      <td className="px-2 py-1.5">
        <select
          className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none bg-white focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-400"
          value={row.satuan_id}
          onChange={(e) => onFieldChange('satuan_id', e.target.value)}
          disabled={!canSave || row.satuanOptions.length === 0}
        >
          <option value="">— Satuan —</option>
          {row.satuanOptions.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      </td>
      <td className="px-2 py-1.5">
        <select
          className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none bg-white focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-400"
          value={row.gudang_kode}
          onChange={(e) => onFieldChange('gudang_kode', e.target.value)}
          disabled={!canSave || gudangList.length === 0}
        >
          <option value="">— Gudang —</option>
          {gudangList.map((g) => (
            <option key={g.value} value={g.value}>{g.label}</option>
          ))}
        </select>
      </td>
      <td className="px-2 py-1.5">
        <input
          type="number"
          step="0.01"
          min={0}
          className="h-7 w-full px-2 text-[12px] text-right border border-gray-300 rounded outline-none focus:border-brand-400"
          value={row.qty}
          onChange={(e) => onFieldChange('qty', e.target.value)}
          placeholder="0"
          readOnly={!canSave}
        />
      </td>
      <td className="px-1.5 py-1.5 text-center">
        {canSave && (
          <button
            type="button"
            onClick={onRemove}
            className="p-1 text-gray-400 hover:text-red-500 transition-colors rounded"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </td>
    </tr>
  )
}

// ─── Section grouping ────────────────────────────────────────────────────────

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

// ─── Props ───────────────────────────────────────────────────────────────────

interface Props {
  open:     boolean
  onClose:  () => void
  onSaved:  () => void
  editId?:  string | null       // rawat_id — jika diisi maka mode Edit
  cabangKode?: string           // cabang aktif di PerawatanPage (untuk filter BOM)
  // Hak tulis ditentukan oleh induk (C utk tambah, U utk edit); modal ini
  // sengaja tidak memanggil hook permission sendiri.
  canSave:  boolean
}

// ─── Main Modal ──────────────────────────────────────────────────────────────

export default function AddPerawatanModal({ open, onClose, onSaved, editId, cabangKode, canSave }: Props) {
  const [form, setForm]     = useState<FormState>(EMPTY)
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({})
  const [saving, setSaving] = useState(false)
  const [savingMsg, setSavingMsg]       = useState('')
  const [savingStatus, setSavingStatus] = useState<'saving' | 'success' | 'error'>('saving')

  const [groups,       setGroups]   = useState<DropdownOption[]>([])
  const [jenisList,    setJenis]    = useState<DropdownOption[]>([])
  const [kategoriList, setKategori] = useState<DropdownOption[]>([])
  const [cabangList,   setCabang]   = useState<Cabang[]>([])
  const [loadOpts,     setLoadOpts] = useState(false)
  const optsLoaded = useRef(false)

  const [hargaRows, setHargaRows] = useState<HargaRow[]>([])
  const [hargaErr,  setHargaErr]  = useState<string>('')
  const nextId = useRef(1)

  // ── Confirm dialog ───────────────────────────────────────────────────────────
  const [confirmOpen, setConfirmOpen] = useState(false)

  // ── Set Price to All Cabang ─────────────────────────────────────────────────
  const [setPriceOpen,  setSetPriceOpen]  = useState(false)
  const [setPriceInput, setSetPriceInput] = useState('')

  // ── Harga toggle ─────────────────────────────────────────────────────────────
  const [hargaVisible, setHargaVisible] = useState(true)

  // ── BOM / Konsumsi ───────────────────────────────────────────────────────────
  const [bomRows,    setBomRows]    = useState<BomRow[]>([])
  const [bomVisible, setBomVisible] = useState(true)
  const [gudangList,     setGudangList]     = useState<GudangOption[]>([])
  const [selectedCabang, setSelectedCabang] = useState('ALL')
  const [loadingDetail,  setLoadingDetail]  = useState(false)

  const isEdit = !!editId

  useEffect(() => {
    if (!open) return
    setForm(EMPTY)
    setErrors({})
    setHargaRows([])
    setHargaErr('')
    setBomRows([])
    setSelectedCabang(cabangKode && cabangKode !== 'ALL' ? cabangKode : 'ALL')

    const optsPromise = optsLoaded.current
      ? Promise.resolve(null)
      : (setLoadOpts(true),
         Promise.allSettled([
           apiFetch<{ results: DropdownOption[] }>(API.perawatanGroupDropdown, { method: 'POST' }),
           apiFetch<{ results: DropdownOption[] }>(API.perawatanJenisDropdown, { method: 'POST' }),
           apiFetch<{ results: DropdownOption[] }>(API.kategoriDropdown, { method: 'POST', body: toFormBody({ kategori_jenis: 'Perawatan' }) }),
           apiFetch<{ results: Cabang[] }>(API.cabangListWithAll),
           apiFetch<{ results: GudangOption[] }>(API.perawatanGudangByCabang),
         ]).then(([g, j, k, c, gu]) => {
           if (g.status === 'fulfilled') setGroups(g.value.results ?? [])
           if (j.status === 'fulfilled') setJenis(j.value.results ?? [])
           if (k.status === 'fulfilled') setKategori(k.value.results ?? [])
           if (c.status === 'fulfilled') setCabang((c.value.results ?? []).filter((x) => x.cabang_kode !== 'ALL'))
           if (gu.status === 'fulfilled') setGudangList(gu.value.results ?? [])
           optsLoaded.current = true
         }).finally(() => setLoadOpts(false)))

    if (editId) {
      setLoadingDetail(true)
      const bomCabang = cabangKode && cabangKode !== 'ALL' ? cabangKode : ''
      const url = `${API.perawatanDetail}?rawat_id=${encodeURIComponent(editId)}${bomCabang ? `&cabang_kode=${encodeURIComponent(bomCabang)}` : ''}`
      Promise.all([optsPromise, apiFetch<{
        success: boolean
        rawat: Record<string, string>
        harga: { cabang_kode: string; cabang_nama: string; harga: number }[]
        konsumsi: {
          produk_id: string; produk_nama: string; krawat_satuan: string
          krawat_jumlah: number; krawat_gudang: string; gudang_nama: string
          satuan_id: string; satuan_nama: string
          satuan_pakai_id: string; satuan_pakai_nama: string
          satuan_beli_id: string; satuan_beli_nama: string
        }[]
      }>(url)]).then(([, res]) => {
        if (!res.success) return
        const r = res.rawat
        setForm({
          rawat_kode:      r.rawat_kode      ?? '',
          rawat_kode_lama: r.rawat_kodelama  ?? '',
          rawat_nama:      r.rawat_nama      ?? '',
          rawat_group:     r.rawat_group     ?? '',
          rawat_jenis:     r.rawat_jenis     ?? '',
          rawat_kategori:  r.rawat_kategori  ?? '',
          rawat_durasi:    r.rawat_durasi    ?? '',
          rawat_ins_ref:   r.rawat_ins_ref   ?? '',
          rawat_ins_asst:  r.rawat_ins_asst  ?? '',
          rawat_aktif:     r.rawat_aktif     ?? 'Aktif',
        })
        setHargaRows((res.harga ?? []).map((h, i) => ({
          id:         i + 1,
          cabang_kode: h.cabang_kode,
          cabang_nama: h.cabang_nama ?? '',
          harga:      h.harga ? formatCurrencyStatic(h.harga) : '',
        })))
        setBomRows((res.konsumsi ?? []).map((k, i) => {
          const opts: SatuanOption[] = []
          if (k.satuan_pakai_id && k.satuan_pakai_nama)
            opts.push({ value: String(k.satuan_pakai_id), label: `${k.satuan_pakai_nama} (Pakai)` })
          if (k.satuan_beli_id && k.satuan_beli_nama &&
              String(k.satuan_beli_id) !== String(k.satuan_pakai_id))
            opts.push({ value: String(k.satuan_beli_id), label: `${k.satuan_beli_nama} (Beli)` })
          if (opts.length === 0 && k.satuan_id)
            opts.push({ value: String(k.satuan_id), label: k.satuan_nama ?? k.krawat_satuan })
          return {
            id:           100 + i,
            produk_id:    k.produk_id   ?? '',
            produk_nama:  k.produk_nama ?? '',
            satuan_id:    String(k.satuan_id ?? ''),
            satuan_nama:  k.satuan_nama ?? '',
            qty:          String(k.krawat_jumlah ?? ''),
            gudang_kode:  k.gudang_nama ?? '',
            satuanOptions: opts,
          }
        }))
      }).finally(() => setLoadingDetail(false))
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editId])

  function set(field: keyof FormState, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => ({ ...prev, [field]: '' }))
  }

  // ── Harga rows ──────────────────────────────────────────────────────────────

  function addHargaRow() {
    setHargaRows((prev) => [
      ...prev,
      { id: nextId.current++, cabang_kode: '', cabang_nama: '', harga: '' },
    ])
    setHargaErr('')
  }

  function setHargaField(id: number, field: 'cabang_kode' | 'harga', value: string) {
    setHargaRows((prev) => prev.map((r) => {
      if (r.id !== id) return r
      if (field === 'cabang_kode') {
        const cab = cabangList.find((c) => c.cabang_kode === value)
        return { ...r, cabang_kode: value, cabang_nama: cab?.cabang_nama ?? '' }
      }
      const formatted = formatCurrency(value)
      return { ...r, harga: formatted }
    }))
  }

  function removeHargaRow(id: number) {
    setHargaRows((prev) => prev.filter((r) => r.id !== id))
  }

  function formatCurrency(val: string): string {
    const digits = val.replace(/\D/g, '')
    if (!digits) return ''
    return parseInt(digits, 10).toLocaleString('id-ID')
  }

  function parseCurrency(val: string): number {
    return parseFloat(val.replace(/\./g, '').replace(',', '.')) || 0
  }

  function handleSetPriceAll() {
    const harga = parseCurrency(setPriceInput)
    if (isNaN(harga) || harga < 0) return

    const hargaStr = formatCurrency(String(Math.round(harga)))
    const existing = new Map(hargaRows.map((r) => [r.cabang_kode, r]))

    const newRows: HargaRow[] = cabangList.map((c) => {
      if (existing.has(c.cabang_kode)) {
        return { ...existing.get(c.cabang_kode)!, harga: hargaStr }
      }
      return { id: nextId.current++, cabang_kode: c.cabang_kode, cabang_nama: c.cabang_nama, harga: hargaStr }
    })

    setHargaRows(newRows)
    setHargaErr('')
    setSetPriceOpen(false)
    setSetPriceInput('')
  }

  // ── BOM / Konsumsi (READ-ONLY) ───────────────────────────────────────────────
  // Baris BOM di sini hanya ditampilkan; penambahan/perubahan dilakukan lewat
  // modul BOM Recipe. Handler di bawah tetap ada karena dipakai sbg props
  // BomRowItem, tapi tidak pernah terpanggil selama canSave={false}.

  function removeBomRow(id: number) {
    setBomRows((prev) => prev.filter((r) => r.id !== id))
  }

  function setBomProduk(id: number, produk: ProdukResult) {
    const opts: SatuanOption[] = []
    if (produk.satuan_pakai_id && produk.satuan_pakai_nama)
      opts.push({ value: String(produk.satuan_pakai_id), label: `${produk.satuan_pakai_nama} (Pakai)` })
    if (produk.satuan_beli_id && produk.satuan_beli_nama &&
        String(produk.satuan_beli_id) !== String(produk.satuan_pakai_id))
      opts.push({ value: String(produk.satuan_beli_id), label: `${produk.satuan_beli_nama} (Beli)` })
    const firstSatuan = opts[0]
    setBomRows((prev) => prev.map((r) => r.id !== id ? r : {
      ...r,
      produk_id:     produk.value,
      produk_nama:   produk.label,
      satuan_id:     firstSatuan?.value ?? '',
      satuan_nama:   firstSatuan?.label ?? '',
      satuanOptions: opts,
    }))
  }

  function setBomField(id: number, field: 'satuan_id' | 'qty' | 'gudang_kode', value: string) {
    setBomRows((prev) => prev.map((r) => {
      if (r.id !== id) return r
      if (field === 'satuan_id') {
        const sat = r.satuanOptions.find((s) => s.value === value)
        return { ...r, satuan_id: value, satuan_nama: sat?.label ?? '' }
      }
      return { ...r, [field]: value }
    }))
  }

  function handleCabangChange(cabang: string) {
    setSelectedCabang(cabang)
  }

  // ── Validate ────────────────────────────────────────────────────────────────

  function validate(): boolean {
    const e: Partial<Record<keyof FormState, string>> = {}
    if (!form.rawat_nama.trim())    e.rawat_nama     = 'Nama wajib diisi'
    if (!form.rawat_group)          e.rawat_group    = 'Group 1 wajib dipilih'
    if (!form.rawat_jenis)          e.rawat_jenis    = 'Group 2 wajib dipilih'
    if (!form.rawat_kategori)       e.rawat_kategori = 'Kategori wajib dipilih'
    setErrors(e)

    if (hargaRows.length === 0) {
      setHargaErr('Minimal satu harga cabang wajib diisi')
      setHargaVisible(true)
      return false
    }
    let hargaOk = true
    for (const r of hargaRows) {
      if (!r.cabang_kode || !r.harga) { hargaOk = false; break }
    }
    if (!hargaOk) { setHargaErr('Pilih cabang dan isi harga untuk setiap baris'); setHargaVisible(true); return false }
    setHargaErr('')

    return Object.keys(e).length === 0
  }

  // ── Submit ──────────────────────────────────────────────────────────────────

  function handleSubmit() {
    if (!validate()) return
    setConfirmOpen(true)
  }

  async function doSubmit() {
    setConfirmOpen(false)
    setSaving(true)
    setSavingStatus('saving')
    setSavingMsg(isEdit ? 'Menyimpan perubahan...' : 'Menyimpan data perawatan...')

    try {
      // bom_rows sengaja TIDAK dikirim lagi — resep/konsumsi bahan dikelola
      // lewat modul BOM Recipe (backend Perawatan juga sudah mengabaikannya),
      // supaya tiap perubahan resep punya jejak isi di riwayat modul tsb.
      const payload: Record<string, string> = {
        rawat_nama:     form.rawat_nama.trim(),
        rawat_group:    form.rawat_group,
        rawat_jenis:    form.rawat_jenis,
        rawat_kategori: form.rawat_kategori,
        rawat_durasi:   form.rawat_durasi || '0',
        rawat_ins_ref:  form.rawat_ins_ref  || '0',
        rawat_ins_asst: form.rawat_ins_asst || '0',
        rawat_aktif:    form.rawat_aktif,
        harga_rows: JSON.stringify(
          hargaRows.map((r) => ({ cabang_kode: r.cabang_kode, harga: String(parseCurrency(r.harga)) }))
        ),
        cabang_kode: selectedCabang,
      }

      let url: string
      if (isEdit) {
        payload.rawat_id = editId!
        url = API.perawatanUpdate
      } else {
        payload.rawat_kode      = form.rawat_kode.trim()
        payload.rawat_kode_lama = form.rawat_kode_lama.trim()
        url = API.perawatanCreate
      }

      const res = await apiFetch<{ success: boolean; message?: string }>(url, {
        method: 'POST',
        body: toFormBody(payload),
      })

      if (!res.success) throw new Error(res.message ?? 'Gagal menyimpan')

      setSavingStatus('success')
      setSavingMsg(`Perawatan "${form.rawat_nama}" berhasil ${isEdit ? 'diupdate' : 'ditambahkan'}`)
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

  // ── Render helpers ──────────────────────────────────────────────────────────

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

  const cabangUsed = new Set(hargaRows.map((r) => r.cabang_kode))

  // ── JSX ──────────────────────────────────────────────────────────────────────

  return (
    <>
      <SavingOverlay open={saving} message={savingMsg} status={savingStatus} />

      {/* ── Confirm Simpan Dialog ── */}
      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={doSubmit}
        title={isEdit ? 'Simpan Perubahan' : 'Simpan Perawatan'}
        confirmText="Ya, Simpan"
        variant="primary"
        message={
          <div className="space-y-2">
            <p>Pastikan data sudah benar sebelum disimpan.</p>
            <div className="bg-gray-50 rounded-md px-3 py-2.5 text-[12px] text-gray-700 space-y-1">
              <div className="flex gap-2"><span className="text-gray-400 w-28 shrink-0">Nama</span><span className="font-medium">{form.rawat_nama}</span></div>
              <div className="flex gap-2"><span className="text-gray-400 w-28 shrink-0">Harga Cabang</span><span>{hargaRows.length} cabang</span></div>
              <div className="flex gap-2"><span className="text-gray-400 w-28 shrink-0">BOM</span><span>{bomRows.filter(r => r.produk_id && r.qty).length} item</span></div>
            </div>
          </div>
        }
      />

      {/* ── Set Price to All Cabang Modal ── */}
      {setPriceOpen && createPortal(
        <div className="fixed inset-0 z-[200000] flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-lg shadow-2xl w-[340px] overflow-hidden">
            <div className="px-4 py-3 bg-[#4a5568] text-white">
              <p className="text-[14px] font-semibold">Set Price — Semua Cabang</p>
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
                  <p className="text-[11px] text-gray-400 mt-1 text-right">
                    Rp {setPriceInput}
                  </p>
                )}
              </div>
              <p className="text-[11px] text-gray-500 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                Baris yang sudah ada akan diperbarui harganya. Baris baru akan ditambahkan untuk cabang yang belum ada.
              </p>
            </div>
            <div className="flex justify-end gap-2 px-4 py-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setSetPriceOpen(false)}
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
        title={isEdit ? 'Edit Perawatan' : 'Tambah Perawatan'}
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
              {canSave ? 'Batal' : 'Tutup'}
            </button>
            {canSave && (
              <Button size="sm" onClick={handleSubmit} disabled={loadingDetail || loadOpts}>
                {loadingDetail ? 'Memuat...' : 'Simpan'}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-0">

          {/* ═══ 1. Identitas ═══ */}
          <Section title="Identitas">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              {field('Kode Baru', false, 'rawat_kode',
                <input
                  className={inputCls(errors.rawat_kode) + (isEdit ? ' bg-gray-50 text-gray-400' : '')}
                  value={form.rawat_kode}
                  onChange={(e) => !isEdit && set('rawat_kode', e.target.value)}
                  placeholder={isEdit ? '(tidak dapat diubah)' : 'Contoh: RWT-001'}
                  maxLength={20}
                  readOnly={isEdit || !canSave}
                />
              )}
              {field('Kode Lama', false, 'rawat_kode_lama',
                <input
                  className={inputCls() + (isEdit ? ' bg-gray-50 text-gray-400' : '')}
                  value={form.rawat_kode_lama}
                  onChange={(e) => !isEdit && set('rawat_kode_lama', e.target.value)}
                  placeholder="Kode lama (opsional)"
                  maxLength={20}
                  readOnly={isEdit || !canSave}
                />
              )}
              <div className="col-span-2">
                {field('Nama Perawatan', true, 'rawat_nama',
                  <input
                    className={inputCls(errors.rawat_nama)}
                    value={form.rawat_nama}
                    onChange={(e) => set('rawat_nama', e.target.value)}
                    placeholder="Nama lengkap perawatan"
                    readOnly={!canSave}
                  />
                )}
              </div>
            </div>
          </Section>

          {/* ═══ 2. Klasifikasi ═══ */}
          <Section title="Klasifikasi">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              {field('Group 1', true, 'rawat_group',
                <SearchSelect
                  options={groups}
                  value={form.rawat_group}
                  onChange={(v) => set('rawat_group', v)}
                  placeholder="— Pilih Group 1 —"
                  disabled={loadOpts || !canSave}
                  error={errors.rawat_group}
                />
              )}
              {field('Group 2', true, 'rawat_jenis',
                <SearchSelect
                  options={jenisList}
                  value={form.rawat_jenis}
                  onChange={(v) => set('rawat_jenis', v)}
                  placeholder="— Pilih Group 2 —"
                  disabled={loadOpts || !canSave}
                  error={errors.rawat_jenis}
                />
              )}
              {field('Kategori', true, 'rawat_kategori',
                <SearchSelect
                  options={kategoriList}
                  value={form.rawat_kategori}
                  onChange={(v) => set('rawat_kategori', v)}
                  placeholder="— Pilih Kategori —"
                  disabled={loadOpts || !canSave}
                  error={errors.rawat_kategori}
                />
              )}
              {field('Durasi (menit)', false, undefined,
                <input
                  type="number"
                  className={inputCls()}
                  value={form.rawat_durasi}
                  onChange={(e) => set('rawat_durasi', e.target.value)}
                  placeholder="0"
                  min={0}
                  readOnly={!canSave}
                />
              )}
            </div>
          </Section>

          {/* ═══ 3. Keuangan ═══ */}
          <Section title="Keuangan">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              {field('Ins Ref (Rp)', false, undefined,
                <input
                  type="number"
                  className={inputCls()}
                  value={form.rawat_ins_ref}
                  onChange={(e) => set('rawat_ins_ref', e.target.value)}
                  placeholder="0"
                  min={0}
                  readOnly={!canSave}
                />
              )}
              {field('Ins Asisten (Rp)', false, undefined,
                <input
                  type="number"
                  className={inputCls()}
                  value={form.rawat_ins_asst}
                  onChange={(e) => set('rawat_ins_asst', e.target.value)}
                  placeholder="0"
                  min={0}
                  readOnly={!canSave}
                />
              )}
            </div>
          </Section>

          {/* ═══ 4. Lainnya ═══ */}
          <Section title="Lainnya">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              {field('Status', false, undefined,
                <select
                  className="h-8 px-2 text-[13px] border border-gray-300 rounded-md outline-none w-full bg-white focus:border-brand-400 transition-colors"
                  value={form.rawat_aktif}
                  onChange={(e) => set('rawat_aktif', e.target.value)}
                  disabled={!canSave}
                >
                  <option value="Aktif">Aktif</option>
                  <option value="Tidak Aktif">Tidak Aktif</option>
                </select>
              )}
            </div>
          </Section>

          {/* ═══ 5. Harga per Cabang ═══ */}
          <Section title="Harga per Cabang" action={
            <div className="flex items-center gap-1.5">
              {hargaVisible && canSave && <>
                <button
                  type="button"
                  onClick={() => { setSetPriceInput(''); setSetPriceOpen(true) }}
                  className="inline-flex items-center gap-1 h-6 px-2.5 text-[12px] font-medium text-brand-600 border border-brand-300 bg-brand-50 rounded hover:bg-brand-100 transition-colors"
                >
                  <Tag className="w-3 h-3" strokeWidth={2.5} />
                  Set All Price
                </button>
                <button
                  type="button"
                  onClick={addHargaRow}
                  className="inline-flex items-center gap-1 h-6 px-2.5 text-[12px] font-medium text-white bg-gray-800 rounded hover:bg-black transition-colors"
                >
                  <Plus className="w-3 h-3" strokeWidth={2.5} />
                  Tambah
                </button>
              </>}
              <button
                type="button"
                onClick={() => setHargaVisible((v) => !v)}
                className="inline-flex items-center gap-1 h-6 px-2 text-[12px] text-gray-500 hover:text-gray-700 border border-gray-200 rounded hover:bg-gray-50 transition-colors"
              >
                {hargaVisible ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                {hargaVisible ? 'Sembunyikan' : `Tampilkan (${hargaRows.length})`}
              </button>
            </div>
          }>
          {hargaVisible && (
            <div className="border border-gray-200 rounded-lg overflow-hidden -mt-1">
              {hargaRows.length === 0 ? (
                <p className="py-5 text-center text-[12px] text-gray-400">
                  {canSave ? <>Belum ada harga. Klik <strong>Tambah</strong> untuk menambahkan.</> : 'Belum ada harga.'}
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
                    {hargaRows.map((row) => (
                      <tr key={row.id} className="border-b border-gray-100 last:border-b-0">
                        <td className="px-2 py-1.5">
                          <select
                            className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none bg-white focus:border-brand-400"
                            value={row.cabang_kode}
                            onChange={(e) => setHargaField(row.id, 'cabang_kode', e.target.value)}
                            disabled={!canSave}
                          >
                            <option value="">— Pilih Cabang —</option>
                            {cabangList
                              .filter((c) => c.cabang_kode === row.cabang_kode || !cabangUsed.has(c.cabang_kode))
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
                              onChange={(e) => setHargaField(row.id, 'harga', e.target.value)}
                              placeholder="0"
                              readOnly={!canSave}
                            />
                          </div>
                        </td>
                        <td className="px-1.5 py-1.5 text-center">
                          {canSave && (
                            <button
                              type="button"
                              onClick={() => removeHargaRow(row.id)}
                              className="p-1 text-gray-400 hover:text-red-500 transition-colors rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {hargaErr && (
                <p className="px-3 py-1.5 text-[11px] text-red-500 border-t border-gray-100">{hargaErr}</p>
              )}
            </div>
          )}
          </Section>

          {/* ═══ 6. Konsumsi / BOM ═══ (READ-ONLY — kelola lewat menu BOM Recipe) */}
          <Section title="Konsumsi Perawatan (BOM)" action={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBomVisible((v) => !v)}
                className="inline-flex items-center gap-1 h-6 px-2 text-[12px] text-gray-500 hover:text-gray-700 border border-gray-200 rounded hover:bg-gray-50 transition-colors"
              >
                {bomVisible ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                {bomVisible ? 'Sembunyikan' : `Tampilkan (${bomRows.length})`}
              </button>
            </div>
          }>
          {bomVisible && (
            <div className="-mt-1 space-y-2">
              {/* Resep/konsumsi bahan sekarang HANYA bisa diubah lewat modul BOM
                  Recipe, supaya tiap perubahan tercatat lengkap di riwayatnya.
                  Di sini isinya ditampilkan read-only sbg referensi. */}
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                Konsumsi bahan hanya bisa <strong>dilihat</strong> di sini. Untuk menambah/mengubahnya, buka menu{' '}
                <strong>Inventory → BOM Recipe</strong> — supaya tiap perubahan resep tercatat lengkap (bahan, qty, cabang) di riwayatnya.
              </p>
              <div className="flex items-center gap-2">
                <label className="text-[12px] text-gray-500 w-16 shrink-0">Cabang</label>
                <select
                  className="h-7 px-2 text-[12px] border border-gray-300 rounded outline-none bg-white focus:border-brand-400 w-48"
                  value={selectedCabang}
                  onChange={(e) => handleCabangChange(e.target.value)}
                >
                  <option value="">— Pilih Cabang —</option>
                  <option value="ALL">Semua Cabang</option>
                  {cabangList.map((c) => (
                    <option key={c.cabang_kode} value={c.cabang_kode}>{c.cabang_nama}</option>
                  ))}
                </select>
              </div>
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              {bomRows.length === 0 ? (
                <p className="py-5 text-center text-[12px] text-gray-400">
                  Belum ada bahan untuk cabang ini. Tambahkan lewat menu Inventory → BOM Recipe.
                </p>
              ) : (
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50/60">
                      <th className="text-left px-3 py-1.5 font-medium text-gray-600">Produk</th>
                      <th className="text-left px-3 py-1.5 font-medium text-gray-600 w-[130px]">Satuan</th>
                      <th className="text-left px-3 py-1.5 font-medium text-gray-600 w-[150px]">Gudang</th>
                      <th className="text-right px-3 py-1.5 font-medium text-gray-600 w-[90px]">Qty</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody>
                    {bomRows.map((row) => (
                      <BomRowItem
                        key={row.id}
                        row={row}
                        gudangList={gudangList}
                        onProdukChange={(p) => setBomProduk(row.id, p)}
                        onFieldChange={(f, v) => setBomField(row.id, f, v)}
                        onRemove={() => removeBomRow(row.id)}
                        /* Selalu read-only: resep dikelola di menu BOM Recipe. */
                        canSave={false}
                      />
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            </div>
          )}
          </Section>

        </div>
      </Modal>
    </>
  )
}
