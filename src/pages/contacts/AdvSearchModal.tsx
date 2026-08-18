import { useState, useCallback } from 'react'
import Modal from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Field, FieldGroup, FormTextarea, iCls } from '@/components/ui/form-field'

// ─── Types ────────────────────────────────────────────────────────────────────
export interface AdvSearchParams {
  tgl_from: string
  tgl_to: string
  relationship_type: string
  party_id: string
  client_card: string
  nama_lengkap: string
  huruf_from: string
  huruf_to: string
  nama_panggilan: string
  alamat: string
  kota: string
  propinsi: string
  negara: string
  telp: string
  nohp: string
  email: string
  warga_asing: string
  jenis_kelamin: string
  tempat_lahir: string
  tgllahir_from: string
  tgllahir_to: string
  umur_from: string
  umur_to: string
  agama: string
  pendidikan: string
  profesi: string
  status_pernikahan: string
  kodereferal: string
  search_cust_referensi: string
  referensi_lain: string
  catatan_permanen: string
  klasifikasi: string
  piramida: string
  keppaket: string
  status: string
  hobi_baca: string
  hobi_olah: string
  hobi_masak: string
  hobi_travel: string
  hobi_foto: string
  hobi_lukis: string
  hobi_nari: string
  hobi_lain: string
}

export const EMPTY_ADV: AdvSearchParams = {
  tgl_from: '', tgl_to: '',
  relationship_type: '',
  party_id: '', client_card: '',
  nama_lengkap: '', huruf_from: '', huruf_to: '',
  nama_panggilan: '',
  alamat: '', kota: '', propinsi: '', negara: '',
  telp: '', nohp: '', email: '',
  warga_asing: '',
  jenis_kelamin: '',
  tempat_lahir: '',
  tgllahir_from: '', tgllahir_to: '',
  umur_from: '', umur_to: '',
  agama: '', pendidikan: '', profesi: '', status_pernikahan: '',
  kodereferal: '', search_cust_referensi: '',
  referensi_lain: '', catatan_permanen: '',
  klasifikasi: '', piramida: '', keppaket: '', status: '',
  hobi_baca: '', hobi_olah: '', hobi_masak: '', hobi_travel: '',
  hobi_foto: '', hobi_lukis: '', hobi_nari: '', hobi_lain: '',
}

interface Props {
  open: boolean
  onClose: () => void
  onSearch: (params: AdvSearchParams) => void
  initialParams?: AdvSearchParams
}

const sCls = 'h-9 w-full px-3 border-gray-300 rounded-md text-sm text-gray-800'

// ─── Main ─────────────────────────────────────────────────────────────────────
export default function AdvSearchModal({ open, onClose, onSearch, initialParams }: Props) {
  const [p, setP] = useState<AdvSearchParams>(initialParams ?? EMPTY_ADV)

  function set<K extends keyof AdvSearchParams>(k: K, v: string) {
    setP((prev) => ({ ...prev, [k]: v }))
  }

  function toggleHobi(k: keyof AdvSearchParams) {
    setP((prev) => ({ ...prev, [k]: prev[k] === '1' ? '' : '1' }))
  }

  function handleReset() {
    setP(EMPTY_ADV)
  }

  function handleSearch() {
    onSearch(p)
    onClose()
  }

  const cb = useCallback((k: keyof AdvSearchParams) => p[k] === '1', [p])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Advanced Search — Customer"
      width="96vw"
      centered
      zoom={0.9}
      maxHeight="96vh"
      footer={
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleReset}>
            Reset
          </Button>
          <Button variant="outline" size="sm" onClick={onClose}>
            Batal
          </Button>
          <Button variant="primary" size="sm" onClick={handleSearch}>
            Search
          </Button>
        </div>
      }
    >
      <div className="px-4 sm:px-6 py-5 grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-4">

        {/* ── LEFT COLUMN ── */}
        <div className="flex flex-col gap-4">

          <FieldGroup title="Identitas">
            <Field label="Tgl Terdaftar">
              <div className="flex items-center gap-2">
                <input type="date" value={p.tgl_from} onChange={(e) => set('tgl_from', e.target.value)} className={iCls()} />
                <span className="text-[11px] text-gray-500 flex-shrink-0">s/d</span>
                <input type="date" value={p.tgl_to} onChange={(e) => set('tgl_to', e.target.value)} className={iCls()} />
              </div>
            </Field>
            <Field label="Relationship Type">
              <Select value={p.relationship_type} options={['Customer','Grooming','Karyawan'].map((v) => ({ value: v, label: v }))} onChange={(v) => set('relationship_type', v)} placeholder="-- Semua --" className={sCls} />
            </Field>
            <Field label="Party ID">
              <input value={p.party_id} onChange={(e) => set('party_id', e.target.value)} className={iCls()} placeholder="Party ID" />
            </Field>
            <Field label="Cust. Account">
              <input value={p.client_card} onChange={(e) => set('client_card', e.target.value)} className={iCls()} placeholder="Account number" />
            </Field>
            <Field label="Nama Lengkap">
              <input value={p.nama_lengkap} onChange={(e) => set('nama_lengkap', e.target.value)} className={iCls()} placeholder="Nama customer" />
            </Field>
            <Field label="Huruf Depan">
              <div className="flex items-center gap-2">
                <input value={p.huruf_from} onChange={(e) => set('huruf_from', e.target.value.toUpperCase())} maxLength={1} className={`${iCls()} w-14 text-center`} placeholder="A" />
                <span className="text-[11px] text-gray-500 flex-shrink-0">s/d</span>
                <input value={p.huruf_to} onChange={(e) => set('huruf_to', e.target.value.toUpperCase())} maxLength={1} className={`${iCls()} w-14 text-center`} placeholder="Z" />
              </div>
            </Field>
            <Field label="Nama Panggilan">
              <input value={p.nama_panggilan} onChange={(e) => set('nama_panggilan', e.target.value)} className={iCls()} placeholder="Nama panggilan" />
            </Field>
          </FieldGroup>

          <FieldGroup title="Alamat">
            <Field label="Alamat"><input value={p.alamat} onChange={(e) => set('alamat', e.target.value)} className={iCls()} placeholder="Alamat" /></Field>
            <Field label="Kota"><input value={p.kota} onChange={(e) => set('kota', e.target.value)} className={iCls()} placeholder="Kota" /></Field>
            <Field label="Propinsi"><input value={p.propinsi} onChange={(e) => set('propinsi', e.target.value)} className={iCls()} placeholder="Propinsi" /></Field>
            <Field label="Negara"><input value={p.negara} onChange={(e) => set('negara', e.target.value)} className={iCls()} placeholder="Negara" /></Field>
          </FieldGroup>

          <FieldGroup title="Kontak">
            <Field label="Telp"><input value={p.telp} onChange={(e) => set('telp', e.target.value)} className={iCls()} placeholder="021xxxxxxx" /></Field>
            <Field label="Handphone"><input value={p.nohp} onChange={(e) => set('nohp', e.target.value)} className={iCls()} placeholder="08xxxxxxxxxx" /></Field>
            <Field label="Email"><input value={p.email} onChange={(e) => set('email', e.target.value)} className={iCls()} type="email" placeholder="email@domain.com" /></Field>
          </FieldGroup>

        </div>

        {/* ── RIGHT COLUMN ── */}
        <div className="flex flex-col gap-4">

          <FieldGroup title="Personal Data">
            <Field label="Warga Asing">
              <Select value={p.warga_asing} options={[{ value: 'Y', label: 'Ya' }, { value: 'N', label: 'Tidak' }]} onChange={(v) => set('warga_asing', v)} placeholder="-- Semua --" className={sCls} />
            </Field>
            <Field label="Jenis Kelamin">
              <Select value={p.jenis_kelamin} options={[{ value: 'P', label: 'Perempuan' }, { value: 'L', label: 'Laki-laki' }]} onChange={(v) => set('jenis_kelamin', v)} placeholder="-- Semua --" className={sCls} />
            </Field>
            <Field label="Tempat Lahir">
              <input value={p.tempat_lahir} onChange={(e) => set('tempat_lahir', e.target.value)} className={iCls()} placeholder="Kota kelahiran" />
            </Field>
            <Field label="Tanggal Lahir">
              <div className="flex items-center gap-2">
                <input type="date" value={p.tgllahir_from} onChange={(e) => set('tgllahir_from', e.target.value)} className={iCls()} />
                <span className="text-[11px] text-gray-500 flex-shrink-0">s/d</span>
                <input type="date" value={p.tgllahir_to} onChange={(e) => set('tgllahir_to', e.target.value)} className={iCls()} />
              </div>
            </Field>
            <Field label="Umur">
              <div className="flex items-center gap-2">
                <input type="number" min={0} value={p.umur_from} onChange={(e) => set('umur_from', e.target.value)} className={`${iCls()} w-20`} placeholder="0" />
                <span className="text-[11px] text-gray-500 flex-shrink-0">s/d</span>
                <input type="number" min={0} value={p.umur_to} onChange={(e) => set('umur_to', e.target.value)} className={`${iCls()} w-20`} placeholder="99" />
                <span className="text-[11px] text-gray-500 flex-shrink-0">tahun</span>
              </div>
            </Field>
            <Field label="Agama">
              <Select value={p.agama} options={['Islam','Kristen','Katolik','Hindu','Buddha','Konghucu','Lainnya'].map((v) => ({ value: v, label: v }))} onChange={(v) => set('agama', v)} placeholder="-- Semua --" className={sCls} />
            </Field>
            <Field label="Pendidikan">
              <Select value={p.pendidikan} options={['SD','SMP','SMA','D1','D2','D3','S1','S2','S3'].map((v) => ({ value: v, label: v }))} onChange={(v) => set('pendidikan', v)} placeholder="-- Semua --" className={sCls} />
            </Field>
            <Field label="Profesi">
              <input value={p.profesi} onChange={(e) => set('profesi', e.target.value)} className={iCls()} placeholder="Pekerjaan" />
            </Field>
            <Field label="Status Pernikahan">
              <Select value={p.status_pernikahan} options={['lainnya','single','menikah','cerai'].map((v) => ({ value: v, label: v }))} onChange={(v) => set('status_pernikahan', v)} placeholder="-- Semua --" className={sCls} />
            </Field>
          </FieldGroup>

          <FieldGroup title="Hobi">
            <Field label="Hobbies">
              <div className="flex flex-wrap gap-x-4 gap-y-2 pt-0.5">
                {([
                  ['hobi_foto',   'Fotografi'],
                  ['hobi_travel', 'Travelling'],
                  ['hobi_olah',   'Olahraga'],
                  ['hobi_baca',   'Membaca'],
                  ['hobi_masak',  'Memasak'],
                  ['hobi_lukis',  'Melukis'],
                  ['hobi_nari',   'Menari'],
                  ['hobi_lain',   'Lain-lain'],
                ] as [keyof AdvSearchParams, string][]).map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-1.5 cursor-pointer select-none text-sm text-gray-700">
                    <input type="checkbox" checked={cb(k)} onChange={() => toggleHobi(k)} className="w-3.5 h-3.5 accent-brand-600" />
                    {lbl}
                  </label>
                ))}
              </div>
            </Field>
          </FieldGroup>

          <FieldGroup title="Lainnya">
            <Field label="Kode Referal">
              <input value={p.kodereferal} onChange={(e) => set('kodereferal', e.target.value)} className={iCls()} placeholder="Kode referral" />
            </Field>
            <Field label="Referal Member">
              <input value={p.search_cust_referensi} onChange={(e) => set('search_cust_referensi', e.target.value)} className={iCls()} placeholder="Nama referal member" />
            </Field>
            <Field label="Catatan Permanen">
              <FormTextarea value={p.catatan_permanen} onChange={(e) => set('catatan_permanen', e.target.value)} rows={2} placeholder="Catatan permanen customer" />
            </Field>
            <Field label="Klasifikasi">
              <Select value={p.klasifikasi} options={['A','B','C','D'].map((v) => ({ value: v, label: v }))} onChange={(v) => set('klasifikasi', v)} placeholder="-- Semua --" className={sCls} />
            </Field>
            <Field label="Piramida">
              <Select value={p.piramida} options={['Diamond','Platinum','Gold','Silver','Bronze'].map((v) => ({ value: v, label: v }))} onChange={(v) => set('piramida', v)} placeholder="-- Semua --" className={sCls} />
            </Field>
            <Field label="Kepemilikan Paket">
              <Select value={p.keppaket} options={[{ value: 'Y', label: 'Punya Paket' }, { value: 'N', label: 'Tidak Punya' }]} onChange={(v) => set('keppaket', v)} placeholder="-- Semua --" className={sCls} />
            </Field>
            <Field label="Status">
              <Select value={p.status} options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]} onChange={(v) => set('status', v)} placeholder="-- Semua --" className={sCls} />
            </Field>
          </FieldGroup>

        </div>
      </div>
    </Modal>
  )
}
