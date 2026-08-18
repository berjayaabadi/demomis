import { useState, useEffect, useRef } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import SavingOverlay from '@/components/ui/saving-overlay'
import { Button } from '@/components/ui/button'
import { SmallSelect, type SmallSelectOption } from '@/components/ui/small-select'
import { API, apiFetch, toFormBody } from '@/lib/api'

// ─── Types ────────────────────────────────────────────────────────────────────

interface FormState {
  supplier_kode:        string
  supplier_nama:        string
  supplier_kategori:    string
  supplier_group_id:    string
  supplier_alamat:      string
  supplier_kota:        string
  supplier_kodepos:     string
  supplier_propinsi:    string
  supplier_negara:      string
  supplier_notelp:      string
  supplier_notelp2:     string
  supplier_nofax:       string
  supplier_email:       string
  supplier_npwp:        string
  supplier_pkp:         string
  supplier_syarat_bayar: string
  supplier_website:     string
  supplier_cp:          string
  supplier_contact_cp:  string
  supplier_keterangan:  string
  supplier_penagih:     string
  supplier_ppn:         string
  supplier_aktif:       string
  // Rekening 1
  supplier_namarek:     string
  supplier_norek:       string
  supplier_bank:        string
  supplier_cabang_rek:  string
  // Rekening 2
  supplier_namarek2:    string
  supplier_norek2:      string
  supplier_bank2:       string
  supplier_cabang2_rek: string
}

const EMPTY: FormState = {
  supplier_kode: '', supplier_nama: '', supplier_kategori: '', supplier_group_id: '',
  supplier_alamat: '', supplier_kota: '', supplier_kodepos: '',
  supplier_propinsi: '', supplier_negara: 'Indonesia',
  supplier_notelp: '', supplier_notelp2: '', supplier_nofax: '',
  supplier_email: '', supplier_npwp: '', supplier_pkp: 'False',
  supplier_syarat_bayar: '', supplier_website: '',
  supplier_cp: '', supplier_contact_cp: '',
  supplier_keterangan: '', supplier_penagih: '',
  supplier_ppn: '11', supplier_aktif: 'Aktif',
  supplier_namarek: '', supplier_norek: '', supplier_bank: '', supplier_cabang_rek: '',
  supplier_namarek2: '', supplier_norek2: '', supplier_bank2: '', supplier_cabang2_rek: '',
}

interface Props {
  open:    boolean
  onClose: () => void
  onSaved: () => void
  editId?: string | null
}

// ─── Section ─────────────────────────────────────────────────────────────────

function Section({ title, children, collapsible, collapsed, onToggle }: {
  title: string; children: React.ReactNode
  collapsible?: boolean; collapsed?: boolean; onToggle?: () => void
}) {
  return (
    <div className="mb-1">
      <div className="flex items-center gap-3 px-1 mb-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 whitespace-nowrap flex-shrink-0">{title}</span>
        <div className="flex-1 h-px bg-gray-200" />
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

export default function AddVendorModal({ open, onClose, onSaved, editId }: Props) {
  const isEdit = !!editId

  const [form, setForm]     = useState<FormState>(EMPTY)
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({})
  const [saving, setSaving] = useState(false)
  const [savingMsg, setSavingMsg]       = useState('')
  const [savingStatus, setSavingStatus] = useState<'saving' | 'success' | 'error'>('saving')
  const [confirmOpen, setConfirmOpen]   = useState(false)
  const [loadingDetail, setLoadingDetail] = useState(false)

  const [rekeningVisible, setRekeningVisible] = useState(false)
  const [lainnyaVisible,  setLainnyaVisible]  = useState(false)
  const [groupOpts, setGroupOpts] = useState<SmallSelectOption[]>([])

  const didLoad = useRef(false)

  useEffect(() => {
    if (!open) { didLoad.current = false; return }
    setForm(EMPTY); setErrors({})
    setRekeningVisible(false); setLainnyaVisible(false)

    apiFetch<{ success: boolean; results: { value: string; label: string; group_kode: string }[] }>(API.vendorGroupDropdown)
      .then((r) => {
        if (r.success) setGroupOpts(r.results.map((g) => ({ value: g.value, label: `${g.group_kode} — ${g.label}` })))
      })
      .catch(() => {})

    if (editId) {
      setLoadingDetail(true)
      apiFetch<{ success: boolean; supplier: Record<string, string> }>(`${API.supplierDetail}?supplier_id=${editId}`)
        .then((res) => {
          if (!res.success) return
          const s = res.supplier
          setForm({
            supplier_kode:         s.supplier_kode         ?? '',
            supplier_nama:         s.supplier_nama         ?? '',
            supplier_kategori:     s.supplier_kategori     ?? '',
            supplier_group_id:     s.supplier_group_id     ?? '',
            supplier_alamat:       s.supplier_alamat       ?? '',
            supplier_kota:         s.supplier_kota         ?? '',
            supplier_kodepos:      s.supplier_kodepos      ?? '',
            supplier_propinsi:     s.supplier_propinsi     ?? '',
            supplier_negara:       s.supplier_negara       ?? 'Indonesia',
            supplier_notelp:       s.supplier_notelp       ?? '',
            supplier_notelp2:      s.supplier_notelp2      ?? '',
            supplier_nofax:        s.supplier_nofax        ?? '',
            supplier_email:        s.supplier_email        ?? '',
            supplier_npwp:         s.supplier_npwp         ?? '',
            supplier_pkp:          s.supplier_pkp          ?? 'False',
            supplier_syarat_bayar: s.supplier_syarat_bayar ?? '',
            supplier_website:      s.supplier_website      ?? '',
            supplier_cp:           s.supplier_cp           ?? '',
            supplier_contact_cp:   s.supplier_contact_cp   ?? '',
            supplier_keterangan:   s.supplier_keterangan   ?? '',
            supplier_penagih:      s.supplier_penagih      ?? '',
            supplier_ppn:          s.supplier_ppn          ?? '11',
            supplier_aktif:        s.supplier_aktif        ?? 'Aktif',
            supplier_namarek:      s.supplier_namarek      ?? '',
            supplier_norek:        s.supplier_norek        ?? '',
            supplier_bank:         s.supplier_bank         ?? '',
            supplier_cabang_rek:   s.supplier_cabang_rek   ?? '',
            supplier_namarek2:     s.supplier_namarek2     ?? '',
            supplier_norek2:       s.supplier_norek2       ?? '',
            supplier_bank2:        s.supplier_bank2        ?? '',
            supplier_cabang2_rek:  s.supplier_cabang2_rek  ?? '',
          })
          // Buka rekening kalau ada data
          if (s.supplier_norek || s.supplier_norek2) setRekeningVisible(true)
        })
        .finally(() => setLoadingDetail(false))
    }
  }, [open, editId])

  function set(f: keyof FormState, v: string) {
    setForm((prev) => ({ ...prev, [f]: v }))
    setErrors((prev) => ({ ...prev, [f]: '' }))
  }

  function validate(): boolean {
    const e: Partial<Record<keyof FormState, string>> = {}
    if (!form.supplier_nama.trim()) e.supplier_nama = 'Nama vendor wajib diisi'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function handleSubmit() { if (!validate()) return; setConfirmOpen(true) }

  async function doSubmit() {
    setConfirmOpen(false)
    setSaving(true); setSavingStatus('saving')
    setSavingMsg(isEdit ? 'Menyimpan perubahan...' : 'Menyimpan data vendor...')
    try {
      const payload: Record<string, string> = { ...form }
      if (isEdit) payload.supplier_id = editId!
      const url = isEdit ? API.supplierUpdate : API.supplierCreate
      const res = await apiFetch<{ success: boolean; message?: string }>(url, { method: 'POST', body: toFormBody(payload) })
      if (!res.success) throw new Error(res.message ?? 'Gagal menyimpan')
      setSavingStatus('success')
      setSavingMsg(`Vendor "${form.supplier_nama}" berhasil ${isEdit ? 'diupdate' : 'ditambahkan'}`)
      await new Promise((r) => setTimeout(r, 1400))
      setSaving(false); onSaved(); onClose()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan'
      setSavingStatus('error'); setSavingMsg(msg)
      await new Promise((r) => setTimeout(r, 2000))
      setSaving(false)
    }
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  const inputCls = (err?: string) =>
    `h-8 px-3 text-[13px] border rounded-md outline-none w-full transition-colors ` +
    (err ? 'border-red-400 focus:border-red-500' : 'border-gray-300 focus:border-brand-400')

  const selectCls = `h-8 px-2 text-[13px] border border-gray-300 rounded-md outline-none w-full bg-white focus:border-brand-400`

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

  // ─── JSX ─────────────────────────────────────────────────────────────────

  return (
    <>
      <SavingOverlay open={saving} message={savingMsg} status={savingStatus} />

      <ConfirmDialog
        open={confirmOpen} onClose={() => setConfirmOpen(false)} onConfirm={doSubmit}
        title={isEdit ? 'Simpan Perubahan' : 'Simpan Vendor'} confirmText="Ya, Simpan" variant="primary"
        message={
          <div className="space-y-2">
            <p>Pastikan data sudah benar sebelum disimpan.</p>
            <div className="bg-gray-50 rounded-md px-3 py-2.5 text-[12px] text-gray-700 space-y-1">
              <div className="flex gap-2"><span className="text-gray-400 w-24 shrink-0">Nama</span><span className="font-medium">{form.supplier_nama}</span></div>
              <div className="flex gap-2"><span className="text-gray-400 w-24 shrink-0">Kota</span><span>{form.supplier_kota || '-'}</span></div>
              <div className="flex gap-2"><span className="text-gray-400 w-24 shrink-0">Status</span><span>{form.supplier_aktif}</span></div>
            </div>
          </div>
        }
      />

      <Modal
        open={open} onClose={saving ? () => {} : onClose}
        title={isEdit ? 'Edit Vendor' : 'Tambah Vendor'}
        width={800} bodyPadding zoom={1} centered maxHeight="92vh"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>Batal</Button>
            <Button onClick={handleSubmit} loading={saving}>{isEdit ? 'Simpan Perubahan' : 'Simpan'}</Button>
          </div>
        }
      >
        {loadingDetail && <SavingOverlay open message="Memuat data..." status="saving" />}

        <div className="flex flex-col gap-0">

          {/* ── Identitas ── */}
          <Section title="Identitas">
            <div className="grid grid-cols-2 gap-x-6 gap-y-3">
              {field('Kode', false, 'supplier_kode',
                <input className={inputCls()} value={form.supplier_kode} onChange={(e) => set('supplier_kode', e.target.value)}
                  placeholder="Otomatis jika kosong"
                  readOnly={isEdit} style={isEdit ? { background: '#f5f5f5', cursor: 'not-allowed' } : {}} />
              )}
              {field('Kategori', false, 'supplier_kategori',
                <input className={inputCls()} value={form.supplier_kategori} onChange={(e) => set('supplier_kategori', e.target.value)} placeholder="Contoh: Kosmetik, Alat Medis" />
              )}
              {field('Vendor Group', false, 'supplier_group_id',
                <SmallSelect
                  value={form.supplier_group_id}
                  onChange={(v) => set('supplier_group_id', v)}
                  options={groupOpts}
                  placeholder="— Tanpa Group —"
                />
              )}
              <div className="col-span-2">
                {field('Nama Vendor', true, 'supplier_nama',
                  <input className={inputCls(errors.supplier_nama)} value={form.supplier_nama} onChange={(e) => set('supplier_nama', e.target.value)} />
                )}
              </div>
              <div className="col-span-2">
                {field('Alamat', false, 'supplier_alamat',
                  <input className={inputCls()} value={form.supplier_alamat} onChange={(e) => set('supplier_alamat', e.target.value)} />
                )}
              </div>
              {field('Kota', false, 'supplier_kota',
                <input className={inputCls()} value={form.supplier_kota} onChange={(e) => set('supplier_kota', e.target.value)} />
              )}
              {field('Kode Pos', false, 'supplier_kodepos',
                <input className={inputCls()} value={form.supplier_kodepos} onChange={(e) => set('supplier_kodepos', e.target.value)} maxLength={5} />
              )}
              {field('Propinsi', false, 'supplier_propinsi',
                <input className={inputCls()} value={form.supplier_propinsi} onChange={(e) => set('supplier_propinsi', e.target.value)} />
              )}
              {field('Negara', false, 'supplier_negara',
                <input className={inputCls()} value={form.supplier_negara} onChange={(e) => set('supplier_negara', e.target.value)} />
              )}
            </div>
          </Section>

          {/* ── Kontak ── */}
          <Section title="Kontak">
            <div className="grid grid-cols-2 gap-x-6 gap-y-3">
              {field('No. Telp', false, 'supplier_notelp',
                <input className={inputCls()} value={form.supplier_notelp} onChange={(e) => set('supplier_notelp', e.target.value)} />
              )}
              {field('No. Telp 2', false, 'supplier_notelp2',
                <input className={inputCls()} value={form.supplier_notelp2} onChange={(e) => set('supplier_notelp2', e.target.value)} />
              )}
              {field('No. Fax', false, 'supplier_nofax',
                <input className={inputCls()} value={form.supplier_nofax} onChange={(e) => set('supplier_nofax', e.target.value)} />
              )}
              {field('Email', false, 'supplier_email',
                <input className={inputCls()} type="email" value={form.supplier_email} onChange={(e) => set('supplier_email', e.target.value)} />
              )}
              {field('Website', false, 'supplier_website',
                <input className={inputCls()} value={form.supplier_website} onChange={(e) => set('supplier_website', e.target.value)} placeholder="https://" />
              )}
              {field('Contact Person', false, 'supplier_cp',
                <input className={inputCls()} value={form.supplier_cp} onChange={(e) => set('supplier_cp', e.target.value)} />
              )}
              {field('No. HP CP', false, 'supplier_contact_cp',
                <input className={inputCls()} value={form.supplier_contact_cp} onChange={(e) => set('supplier_contact_cp', e.target.value)} />
              )}
              {field('Penagih', false, 'supplier_penagih',
                <input className={inputCls()} value={form.supplier_penagih} onChange={(e) => set('supplier_penagih', e.target.value)} />
              )}
            </div>
          </Section>

          {/* ── Keuangan ── */}
          <Section title="Keuangan">
            <div className="grid grid-cols-2 gap-x-6 gap-y-3">
              {field('NPWP', false, 'supplier_npwp',
                <input className={inputCls()} value={form.supplier_npwp} onChange={(e) => set('supplier_npwp', e.target.value)} />
              )}
              {field('PKP', false, 'supplier_pkp',
                <select className={selectCls} value={form.supplier_pkp} onChange={(e) => set('supplier_pkp', e.target.value)}>
                  <option value="False">Tidak</option>
                  <option value="True">Ya (PKP)</option>
                </select>
              )}
              {field('PPN (%)', false, 'supplier_ppn',
                <input className={inputCls()} type="number" min="0" max="100" value={form.supplier_ppn} onChange={(e) => set('supplier_ppn', e.target.value)} />
              )}
              {field('Syarat Bayar', false, 'supplier_syarat_bayar',
                <input className={inputCls()} value={form.supplier_syarat_bayar} onChange={(e) => set('supplier_syarat_bayar', e.target.value)} placeholder="Contoh: Net 30" />
              )}
            </div>
          </Section>

          {/* ── Rekening (collapsible) ── */}
          <Section title="Rekening Bank" collapsible collapsed={!rekeningVisible} onToggle={() => setRekeningVisible((v) => !v)}>
            <div className="grid grid-cols-2 gap-x-6 gap-y-3">
              <div className="col-span-2 text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Rekening 1</div>
              {field('Atas Nama', false, 'supplier_namarek',
                <input className={inputCls()} value={form.supplier_namarek} onChange={(e) => set('supplier_namarek', e.target.value)} />
              )}
              {field('No. Rekening', false, 'supplier_norek',
                <input className={inputCls()} value={form.supplier_norek} onChange={(e) => set('supplier_norek', e.target.value)} />
              )}
              {field('Bank', false, 'supplier_bank',
                <input className={inputCls()} value={form.supplier_bank} onChange={(e) => set('supplier_bank', e.target.value)} placeholder="BCA, Mandiri, BRI..." />
              )}
              {field('Cabang Bank', false, 'supplier_cabang_rek',
                <input className={inputCls()} value={form.supplier_cabang_rek} onChange={(e) => set('supplier_cabang_rek', e.target.value)} />
              )}

              <div className="col-span-2 mt-2 text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Rekening 2</div>
              {field('Atas Nama', false, 'supplier_namarek2',
                <input className={inputCls()} value={form.supplier_namarek2} onChange={(e) => set('supplier_namarek2', e.target.value)} />
              )}
              {field('No. Rekening', false, 'supplier_norek2',
                <input className={inputCls()} value={form.supplier_norek2} onChange={(e) => set('supplier_norek2', e.target.value)} />
              )}
              {field('Bank', false, 'supplier_bank2',
                <input className={inputCls()} value={form.supplier_bank2} onChange={(e) => set('supplier_bank2', e.target.value)} placeholder="BCA, Mandiri, BRI..." />
              )}
              {field('Cabang Bank', false, 'supplier_cabang2_rek',
                <input className={inputCls()} value={form.supplier_cabang2_rek} onChange={(e) => set('supplier_cabang2_rek', e.target.value)} />
              )}
            </div>
          </Section>

          {/* ── Lainnya (collapsible) ── */}
          <Section title="Lainnya" collapsible collapsed={!lainnyaVisible} onToggle={() => setLainnyaVisible((v) => !v)}>
            <div className="grid grid-cols-2 gap-x-6 gap-y-3">
              <div className="col-span-2">
                {field('Keterangan', false, 'supplier_keterangan',
                  <textarea className="px-3 py-2 text-[13px] border border-gray-300 rounded-md outline-none w-full focus:border-brand-400 resize-none"
                    rows={3} value={form.supplier_keterangan} onChange={(e) => set('supplier_keterangan', e.target.value)} />
                )}
              </div>
              {field('Status', false, 'supplier_aktif',
                <select className={selectCls} value={form.supplier_aktif} onChange={(e) => set('supplier_aktif', e.target.value)}>
                  <option value="Aktif">Aktif</option>
                  <option value="Tidak Aktif">Tidak Aktif</option>
                </select>
              )}
            </div>
          </Section>

        </div>
      </Modal>
    </>
  )
}
