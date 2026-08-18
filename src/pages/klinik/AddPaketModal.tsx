import React, { useState, useEffect, useRef } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import SavingOverlay from '@/components/ui/saving-overlay'
import { Button } from '@/components/ui/button'
import { API, apiFetch, toFormBody } from '@/lib/api'

// ─── Types ───────────────────────────────────────────────────────────────────

interface DropdownOption { value: string; label: string }

interface IsiPerawatanRow {
  perawatan_id: number
  rpaket_perawatan_kode: string
  rawat_nama: string
  rpaket_jumlah: number
  rpaket_diskon: string
}

interface FormState {
  paket_kode:      string
  paket_kodelama:  string
  paket_nama:      string
  paket_group:     string
  paket_kategori:  string
  paket_harga:     string
  paket_jmlisi:    string
  paket_expired:   string
  paket_toleransi: string
  paket_aktif:     string
}

const EMPTY: FormState = {
  paket_kode: '', paket_kodelama: '', paket_nama: '',
  paket_group: '', paket_kategori: '', paket_harga: '',
  paket_jmlisi: '', paket_expired: '', paket_toleransi: '', paket_aktif: 'Aktif',
}

interface Props {
  open:    boolean
  onClose: () => void
  onSaved: () => void
  editId?: string | null
  /** Hak tulis dikirim dari halaman induk (C utk tambah, U utk edit) —
   *  modal tidak membaca permission sendiri agar tetap komponen murni. */
  canSave: boolean
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatCurrency(val: string): string {
  const digits = val.replace(/\D/g, '')
  if (!digits) return ''
  return parseInt(digits, 10).toLocaleString('id-ID')
}

function parseCurrency(val: string): number {
  return parseFloat(val.replace(/\./g, '').replace(',', '.')) || 0
}

function formatCurrencyStatic(val: number | string): string {
  const n = Number(String(val).replace(/\./g, '').replace(',', '.'))
  if (!n) return ''
  return Math.round(n).toLocaleString('id-ID')
}

// ─── SearchSelect ─────────────────────────────────────────────────────────────

interface SearchSelectProps {
  options:     DropdownOption[]
  value:       string
  onChange:    (v: string) => void
  placeholder: string
  disabled?:   boolean
  error?:      string
}

function SearchSelect({ options, value, onChange, placeholder, disabled, error }: SearchSelectProps) {
  const [open,  setOpen]  = useState(false)
  const [query, setQuery] = useState('')
  const wrapRef  = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const filtered = query ? options.filter((o) => o.label.toLowerCase().includes(query.toLowerCase())) : options
  const label    = options.find((o) => o.value === value)?.label ?? ''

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
    setOpen(true); setQuery('')
    setTimeout(() => inputRef.current?.focus(), 30)
  }

  const triggerCls =
    `h-8 w-full flex items-center justify-between gap-1.5 px-2.5 text-[13px] border rounded-md outline-none transition-colors cursor-pointer bg-white ` +
    (disabled ? 'opacity-50 cursor-not-allowed ' : '') +
    (error ? 'border-red-400' : open ? 'border-brand-400' : 'border-gray-300 hover:border-gray-400')

  return (
    <div ref={wrapRef} className="relative">
      <button type="button" disabled={disabled} onClick={() => open ? setOpen(false) : openPanel()} className={triggerCls}>
        <span className={`truncate ${value ? 'text-gray-800' : 'text-gray-400'}`}>{label || placeholder}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-gray-400 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+3px)] z-[9999] bg-white border border-gray-200 rounded-md shadow-xl flex flex-col overflow-hidden" style={{ maxHeight: 240 }}>
          <div className="p-1.5 border-b border-gray-100 flex-shrink-0">
            <input ref={inputRef} type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari..." className="w-full h-7 px-2 text-[12px] border border-gray-200 rounded outline-none focus:border-brand-400" />
          </div>
          <div className="overflow-y-auto flex-1">
            {filtered.length === 0
              ? <p className="py-4 text-center text-[12px] text-gray-400">Tidak ditemukan</p>
              : filtered.map((o) => (
                <button key={o.value} type="button" onMouseDown={() => { onChange(o.value); setOpen(false) }}
                  className={`w-full text-left px-3 py-1.5 text-[12px] border-b border-gray-50 last:border-b-0 transition-colors ${value === o.value ? 'bg-brand-50 text-brand-700 font-medium' : 'text-gray-800 hover:bg-gray-50'}`}>
                  {o.label}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Section grouping ─────────────────────────────────────────────────────────

function Section({ title, action, children, collapsible, collapsed, onToggle }: {
  title: string; action?: React.ReactNode; children: React.ReactNode
  collapsible?: boolean; collapsed?: boolean; onToggle?: () => void
}) {
  return (
    <div className="mb-1">
      <div className="flex items-center gap-3 px-1 mb-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 whitespace-nowrap flex-shrink-0">{title}</span>
        <div className="flex-1 h-px bg-gray-200" />
        {action && <div className="flex-shrink-0">{action}</div>}
        {collapsible && (
          <button type="button" onClick={onToggle} className="flex-shrink-0 text-gray-400 hover:text-gray-600">
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>
      {!collapsed && <div className="px-1 pb-4">{children}</div>}
    </div>
  )
}

// ─── Main Modal ───────────────────────────────────────────────────────────────

export default function AddPaketModal({ open, onClose, onSaved, editId, canSave }: Props) {
  const isEdit = !!editId

  const [form, setForm]     = useState<FormState>(EMPTY)
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({})
  const [saving, setSaving] = useState(false)
  const [savingMsg, setSavingMsg]       = useState('')
  const [savingStatus, setSavingStatus] = useState<'saving' | 'success' | 'error'>('saving')
  const [confirmOpen, setConfirmOpen]   = useState(false)
  const [loadingDetail, setLoadingDetail] = useState(false)

  const [groupOptions,    setGroupOptions]    = useState<DropdownOption[]>([])
  const [kategoriOptions, setKategoriOptions] = useState<DropdownOption[]>([])
  const optsLoaded = useRef(false)

  const [isiPerawatan,    setIsiPerawatan]    = useState<IsiPerawatanRow[]>([])
  const [perawatanVisible, setPerawatanVisible] = useState(true)

  // ── Load on open ─────────────────────────────────────────────────────────

  useEffect(() => {
    if (!open) return
    setForm(EMPTY); setErrors({})
    setIsiPerawatan([])

    const optsPromise = optsLoaded.current
      ? Promise.resolve(null)
      : Promise.allSettled([
          apiFetch<{ results: DropdownOption[] }>(API.paketGroupDropdown,    { method: 'POST' }),
          apiFetch<{ results: DropdownOption[] }>(API.paketKategoriDropdown, { method: 'POST' }),
        ]).then(([g, k]) => {
          if (g.status === 'fulfilled') setGroupOptions(g.value.results ?? [])
          if (k.status === 'fulfilled') setKategoriOptions(k.value.results ?? [])
          optsLoaded.current = true
        })

    if (editId) {
      setLoadingDetail(true)
      Promise.all([optsPromise, apiFetch<{
        success: boolean
        paket: Record<string, string>
        isi_perawatan: { perawatan_id: number; rpaket_perawatan_kode: string; rawat_nama: string; rpaket_jumlah: number; rpaket_diskon: string }[]
      }>(`${API.paketDetail}?paket_id=${editId}`)]).then(([, res]) => {
        if (!res.success) return
        const p = res.paket
        setForm({
          paket_kode:      p.paket_kode      ?? '',
          paket_kodelama:  p.paket_kodelama  ?? '',
          paket_nama:      p.paket_nama      ?? '',
          paket_group:     String(p.paket_group     ?? ''),
          paket_kategori:  String(p.paket_kategori  ?? ''),
          paket_harga:     p.paket_harga     ? formatCurrencyStatic(p.paket_harga) : '',
          paket_jmlisi:    p.paket_jmlisi    ?? '',
          paket_expired:   p.paket_expired   ?? '',
          paket_toleransi: p.paket_toleransi ?? '',
          paket_aktif:     p.paket_aktif     ?? 'Aktif',
        })
        setIsiPerawatan(res.isi_perawatan ?? [])
      }).finally(() => setLoadingDetail(false))
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editId])

  function set(field: keyof FormState, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => ({ ...prev, [field]: '' }))
  }

  // ── Validate & Submit ────────────────────────────────────────────────────

  function validate(): boolean {
    const e: Partial<Record<keyof FormState, string>> = {}
    if (!form.paket_nama.trim())  e.paket_nama  = 'Nama paket wajib diisi'
    if (!form.paket_group)        e.paket_group = 'Group wajib dipilih'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function handleSubmit() {
    if (!validate()) return
    setConfirmOpen(true)
  }

  async function doSubmit() {
    setConfirmOpen(false)
    setSaving(true); setSavingStatus('saving')
    setSavingMsg(isEdit ? 'Menyimpan perubahan...' : 'Menyimpan data paket...')
    try {
      const payload: Record<string, string> = {
        paket_kode:      form.paket_kode.trim(),
        paket_kodelama:  form.paket_kodelama.trim(),
        paket_nama:      form.paket_nama.trim(),
        paket_group:     form.paket_group,
        paket_kategori:  form.paket_kategori,
        paket_harga:     String(parseCurrency(form.paket_harga)),
        paket_jmlisi:    form.paket_jmlisi  || '0',
        paket_expired:   form.paket_expired || '0',
        paket_toleransi: form.paket_toleransi || '0',
        paket_aktif:     form.paket_aktif,
        isi_perawatan: JSON.stringify(isiPerawatan.filter((r) => r.perawatan_id).map((r) => ({
          perawatan_id: r.perawatan_id, perawatan_kode: r.rpaket_perawatan_kode, jumlah: r.rpaket_jumlah, diskon: r.rpaket_diskon,
        }))),
      }
      if (isEdit) payload.paket_id = editId!
      const url = isEdit ? API.paketUpdate : API.paketCreate
      const res = await apiFetch<{ success: boolean; message?: string }>(url, { method: 'POST', body: toFormBody(payload) })
      if (!res.success) throw new Error(res.message ?? 'Gagal menyimpan')
      setSavingStatus('success')
      setSavingMsg(`Paket "${form.paket_nama}" berhasil ${isEdit ? 'diupdate' : 'ditambahkan'}`)
      await new Promise((r) => setTimeout(r, 1400))
      setSaving(false); onSaved(); onClose()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan'
      setSavingStatus('error'); setSavingMsg(msg)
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

  // ── JSX ───────────────────────────────────────────────────────────────────

  return (
    <>
      <SavingOverlay open={saving} message={savingMsg} status={savingStatus} />

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={doSubmit}
        title={isEdit ? 'Simpan Perubahan' : 'Simpan Paket'}
        confirmText="Ya, Simpan"
        variant="primary"
        message={
          <div className="space-y-2">
            <p>Pastikan data sudah benar sebelum disimpan.</p>
            <div className="bg-gray-50 rounded-md px-3 py-2.5 text-[12px] text-gray-700 space-y-1">
              <div className="flex gap-2"><span className="text-gray-400 w-28 shrink-0">Nama</span><span className="font-medium">{form.paket_nama}</span></div>
              <div className="flex gap-2"><span className="text-gray-400 w-28 shrink-0">Isi Perawatan</span><span>{isiPerawatan.filter(r => r.perawatan_id).length} item</span></div>
            </div>
          </div>
        }
      />

      <Modal
        open={open}
        onClose={saving ? () => {} : onClose}
        title={isEdit ? 'Edit Paket' : 'Tambah Paket'}
        width={820}
        bodyPadding
        zoom={1}
        centered
        maxHeight="92vh"
        footer={
          <div className="flex justify-between items-center">
            <span className="text-[12px] text-gray-400">
              {isiPerawatan.filter(r => r.perawatan_id).length} perawatan
            </span>
            <div className="flex gap-2">
              {/* Tanpa hak tulis modal jadi mode baca, jadi "Batal" tak lagi tepat. */}
              <Button variant="outline" onClick={onClose} disabled={saving}>{canSave ? 'Batal' : 'Tutup'}</Button>
              {canSave && (
                <Button onClick={handleSubmit} loading={saving}>{isEdit ? 'Simpan Perubahan' : 'Simpan'}</Button>
              )}
            </div>
          </div>
        }
      >
        {loadingDetail && <SavingOverlay open message="Memuat data..." status="saving" />}

        <div className="space-y-1 pb-2">

          {/* ── Informasi ── */}
          <Section title="Informasi Paket">
            <div className="grid grid-cols-2 gap-x-6 gap-y-3">
              {field('Kode Paket', false, 'paket_kode',
                <input className={inputCls()} value={form.paket_kode} onChange={(e) => set('paket_kode', e.target.value)} placeholder="Otomatis jika kosong"
                  readOnly={isEdit || !canSave} style={isEdit ? { background: '#f5f5f5', cursor: 'not-allowed' } : {}} />
              )}
              {field('Kode Lama', false, 'paket_kodelama',
                <input className={inputCls()} value={form.paket_kodelama} onChange={(e) => set('paket_kodelama', e.target.value)} readOnly={!canSave} />
              )}
              <div className="col-span-2">
                {field('Nama Paket', true, 'paket_nama',
                  <input className={inputCls(errors.paket_nama)} value={form.paket_nama} onChange={(e) => set('paket_nama', e.target.value)} readOnly={!canSave} />
                )}
              </div>
              {field('Group', true, 'paket_group',
                <SearchSelect options={groupOptions} value={form.paket_group} onChange={(v) => { set('paket_group', v) }} placeholder="Pilih Group" error={errors.paket_group} disabled={!canSave} />
              )}
              {field('Kategori', false, 'paket_kategori',
                <SearchSelect options={kategoriOptions} value={form.paket_kategori} onChange={(v) => set('paket_kategori', v)} placeholder="Pilih Kategori" disabled={!canSave} />
              )}
              {field('Harga Default (Rp)', false, 'paket_harga',
                <input className={inputCls()} value={form.paket_harga} onChange={(e) => set('paket_harga', formatCurrency(e.target.value))} placeholder="0" readOnly={!canSave} />
              )}
              {field('Jumlah Isi', false, 'paket_jmlisi',
                <input className={inputCls()} type="number" min="0" value={form.paket_jmlisi} onChange={(e) => set('paket_jmlisi', e.target.value)} placeholder="0" readOnly={!canSave} />
              )}
              {field('Expired (hari)', false, 'paket_expired',
                <input className={inputCls()} type="number" min="0" value={form.paket_expired} onChange={(e) => set('paket_expired', e.target.value)} placeholder="365" readOnly={!canSave} />
              )}
              {field('Toleransi (hari)', false, 'paket_toleransi',
                <input className={inputCls()} type="number" min="0" value={form.paket_toleransi} onChange={(e) => set('paket_toleransi', e.target.value)} placeholder="0" readOnly={!canSave} />
              )}
              {field('Status', false, 'paket_aktif',
                <select className={inputCls()} value={form.paket_aktif} onChange={(e) => set('paket_aktif', e.target.value)} disabled={!canSave}>
                  <option value="Aktif">Aktif</option>
                  <option value="Tidak Aktif">Tidak Aktif</option>
                </select>
              )}
            </div>
          </Section>

          {/* ── Isi Perawatan (read-only) ── */}
          <Section
            title={`Isi Perawatan (${isiPerawatan.length})`}
            collapsible collapsed={!perawatanVisible} onToggle={() => setPerawatanVisible((v) => !v)}
          >
            <div className="border border-gray-200 rounded-md overflow-hidden">
              <table className="w-full text-[13px] border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200">
                    <th className="text-left px-3 py-1.5 font-medium text-gray-600 w-[100px]">Kode</th>
                    <th className="text-left px-3 py-1.5 font-medium text-gray-600">Nama Perawatan</th>
                    <th className="text-center px-3 py-1.5 font-medium text-gray-600 w-[60px]">Jml</th>
                  </tr>
                </thead>
                <tbody>
                  {isiPerawatan.length === 0
                    ? <tr><td colSpan={3} className="text-center py-5 text-[12px] text-gray-400">Tidak ada isi perawatan</td></tr>
                    : isiPerawatan.map((r, i) => (
                      <tr key={i} className="border-b border-gray-100 last:border-b-0">
                        <td className="px-3 py-1.5 text-gray-500 font-mono text-[12px]">{r.rpaket_perawatan_kode || '-'}</td>
                        <td className="px-3 py-1.5 text-gray-800">{r.rawat_nama || '-'}</td>
                        <td className="px-3 py-1.5 text-center text-gray-700">{r.rpaket_jumlah}</td>
                      </tr>
                    ))
                  }
                </tbody>
              </table>
            </div>
          </Section>

        </div>
      </Modal>
    </>
  )
}
