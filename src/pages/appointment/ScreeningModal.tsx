import { useState, useEffect } from 'react'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import SavingOverlay from '@/components/ui/saving-overlay'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { SelectSearch } from '@/components/ui/select-search'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import { toast } from 'sonner'

interface Props {
  open: boolean
  onClose: () => void
  onSaved: () => void
  appNumber: string
  appCabang: string
  appDate: string
  appTime: string
  appDuration: string
  appResource: string
  custNo: string
  custNama: string
  newCatatan: string
}

type YaTidak = 'Ya' | 'Tidak'
type Hasil = 'Tidak berisiko' | 'Risiko rendah' | 'Risiko tinggi' | ''

interface UserOption { value: string; label: string }

const radioBase  = 'flex items-center gap-2 cursor-pointer text-[13px] text-gray-700'
const radioInput = 'w-4 h-4 accent-brand-600 cursor-pointer'
const selectCls  = 'h-9 rounded border-gray-300 px-3'

function RadioGroup({ label, value, onChange }: {
  label: string; value: YaTidak; onChange: (v: YaTidak) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[13px] text-gray-700">{label}</p>
      <div className="flex gap-5 pl-2">
        <label className={radioBase}>
          <input type="radio" className={radioInput} checked={value === 'Ya'} onChange={() => onChange('Ya')} />
          Ya
        </label>
        <label className={radioBase}>
          <input type="radio" className={radioInput} checked={value === 'Tidak'} onChange={() => onChange('Tidak')} />
          Tidak
        </label>
      </div>
    </div>
  )
}

export default function ScreeningModal({
  open, onClose, onSaved,
  appNumber, appCabang, appDate, appTime, appDuration, appResource,
  custNo, custNama, newCatatan,
}: Props) {
  const [jalan_a, setJalanA] = useState<YaTidak>('Tidak')
  const [jalan_b, setJalanB] = useState<YaTidak>('Tidak')
  const [duduk,   setDuduk]  = useState<YaTidak>('Tidak')
  const [hasil,   setHasil]  = useState<Hasil>('')
  const [petugasId, setPetugasId] = useState('')
  const [nurseId,   setNurseId]   = useState('')

  const [petugasOpts, setPetugasOpts] = useState<UserOption[]>([])
  const [nurseOpts,   setNurseOpts]   = useState<UserOption[]>([])

  const [confirming, setConfirming] = useState(false)
  const [saving,     setSaving]     = useState(false)
  const [savingMsg,    setSavingMsg]    = useState('')
  const [savingStatus, setSavingStatus] = useState<'saving' | 'success' | 'error'>('saving')

  useEffect(() => {
    if (!open) return
    setJalanA('Tidak'); setJalanB('Tidak'); setDuduk('Tidak'); setHasil('')
    setPetugasId(''); setNurseId('')
    setConfirming(false)

    // Load Screening Oleh (group 3); Di Handle Oleh dari resources schedule board (Dokter + Terapis)
    apiFetch<{ success: boolean; results: { user_name: string; user_nama: string }[] }>(
      API.getUsersByGroup, { method: 'POST', body: toFormBody({ group_id: '3', cabang_kode: appCabang }) }
    )
      .then((r) => setPetugasOpts(r.results?.map((u) => ({ value: u.user_name, label: u.user_nama })) ?? []))
      .catch(() => {})

    // app_date from DB is yyyy-mm-dd; API expects dd-mm-yyyy
    const [y, mo, d] = appDate.split('-')
    const tanggalFmt = `${d}-${mo}-${y}`
    const params = new URLSearchParams({
      role: 'Semua',
      resource: 'Semua',
      cabang: appCabang,
      tanggal: tanggalFmt,
      search: '',
    })
    Promise.all([
      fetch(`${API.getResourcesAndAppointments}?${params}`, { credentials: 'include' })
        .then((r) => r.json())
        .then((json: { resources?: { user_name: string; user_nama: string }[] }) =>
          (json.resources ?? []).map((u) => ({ value: u.user_name, label: u.user_nama }))
        )
        .catch(() => [] as UserOption[]),
      apiFetch<{ success: boolean; results: { user_name: string; user_nama: string }[] }>(
        API.getUsersByGroup, { method: 'POST', body: toFormBody({ group_id: '9', cabang_kode: appCabang }) }
      )
        .then((r) => (r.results ?? []).map((u) => ({ value: u.user_name, label: `${u.user_nama} (Nurse)` })))
        .catch(() => [] as UserOption[]),
    ]).then(([resourceOpts, nurseGroupOpts]) => {
      const seen = new Set<string>()
      const merged: UserOption[] = []
      for (const opt of [...resourceOpts, ...nurseGroupOpts]) {
        if (!seen.has(opt.value)) { seen.add(opt.value); merged.push(opt) }
      }
      merged.sort((a, b) => a.label.localeCompare(b.label))
      setNurseOpts(merged)
    })
  }, [open])

  function validate(): string | null {
    if (!hasil)     return 'Hasil screening (C) harus dipilih'
    if (!petugasId) return 'Screening Oleh wajib dipilih'
    if (!nurseId)   return 'Di Handle Oleh wajib dipilih'
    return null
  }

  async function handleSave() {
    setConfirming(false)
    setSaving(true)
    setSavingStatus('saving')
    setSavingMsg(`Mendatangkan ${custNama}...`)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string; message?: string }>(API.updateStatus, {
        method: 'POST',
        body: toFormBody({
          app_number:      appNumber,
          new_cabang:      appCabang,
          new_status:      'Datang',
          datang_time:     new Date().toTimeString().slice(0, 8),
          new_catatan:     newCatatan,
          new_date:        appDate,
          new_time:        appTime,
          new_duration:    appDuration,
          new_resource:    appResource,
          new_pasien:      custNo,
          eval_jalan_a:    jalan_a,
          eval_jalan_b:    jalan_b,
          eval_duduk:      duduk,
          hasil_screening: hasil,
          petugas_id:      petugasId,
          nurse_id:        nurseId,
          client_datetime: clientDatetime(),
        }),
      })
      if (!res.success) throw new Error(res.msg ?? res.message ?? 'Gagal menyimpan')
      setSavingStatus('success')
      setSavingMsg(`${custNama} berhasil didatangkan`)
      await new Promise((r) => setTimeout(r, 1200))
      setSaving(false)
      onSaved()
      onClose()
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'
      setSavingStatus('error')
      setSavingMsg(msg)
      await new Promise((r) => setTimeout(r, 2000))
      setSaving(false)
    }
  }

  const labelCls = 'w-[130px] flex-shrink-0 text-[13px] text-gray-700'

  return (
    <>
      <Modal
        open={open}
        onClose={saving ? () => {} : onClose}
        title="Skrining Risiko Jatuh"
        width={500}
        centered
        zoom={1}
        maxHeight="90vh"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={saving ? undefined : onClose} disabled={saving}>
              Batal
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const err = validate()
                if (err) { toast.warning(err); return }
                setConfirming(true)
              }}
              disabled={saving}
              loading={saving}
            >
              Simpan &amp; Datangkan
            </Button>
          </div>
        }
      >
        <div className="px-6 py-4 flex flex-col gap-5">

          {/* B. Evaluasi */}
          <div>
            <h3 className="text-[14px] font-bold text-gray-900 border-b border-gray-200 pb-1 mb-3">B. Evaluasi</h3>
            <div className="flex flex-col gap-4">
              <div>
                <p className="text-[13px] font-semibold text-gray-800 mb-2">1. Cara berjalan customer :</p>
                <div className="flex flex-col gap-3 pl-2">
                  <RadioGroup label="a. Tidak seimbang/sempoyongan/limbung" value={jalan_a} onChange={setJalanA} />
                  <RadioGroup label="b. Jalan dengan menggunakan alat bantu (kruk, tripot, kursi roda, orang lain)" value={jalan_b} onChange={setJalanB} />
                </div>
              </div>
              <div>
                <p className="text-[13px] font-semibold text-gray-800 mb-2">2. Menopang saat akan duduk:</p>
                <div className="pl-2">
                  <RadioGroup label="tampak memegang pinggiran kursi atau meja atau beda lain sebagai penopang saat akan duduk" value={duduk} onChange={setDuduk} />
                </div>
              </div>
            </div>
          </div>

          {/* C. Hasil */}
          <div>
            <h3 className="text-[14px] font-bold text-gray-900 border-b border-gray-200 pb-1 mb-3">C. Hasil</h3>
            <div className="flex flex-col gap-2 pl-2">
              {([
                { val: 'Tidak berisiko', desc: 'Tidak ditemukan 1 dan 2' },
                { val: 'Risiko rendah',  desc: 'Ditemukan salah satu dari 1 atau 2' },
                { val: 'Risiko tinggi',  desc: 'Ditemukan 1 dan 2' },
              ] as const).map(({ val, desc }) => (
                <label key={val} className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" className={radioInput} checked={hasil === val} onChange={() => setHasil(val)} />
                  <span className="text-[13px] text-gray-700">
                    {val} <span className="text-gray-400">— {desc}</span>
                  </span>
                </label>
              ))}
            </div>
            {!hasil && <p className="text-[11px] text-amber-600 mt-2 pl-2">* Wajib dipilih</p>}
          </div>

          {/* D. Petugas */}
          <div>
            <h3 className="text-[14px] font-bold text-gray-900 border-b border-gray-200 pb-1 mb-3">D. Petugas</h3>
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span className={labelCls}>Screening Oleh:<span className="text-red-500 ml-0.5">*</span></span>
                <div className="flex-1">
                  <Select
                    className={selectCls}
                    value={petugasId}
                    options={petugasOpts}
                    onChange={setPetugasId}
                    placeholder="Pilih karyawan..."
                    disabled={saving}
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className={labelCls}>Di Handle Oleh:<span className="text-red-500 ml-0.5">*</span></span>
                <div className="flex-1">
                  <SelectSearch
                    value={nurseId}
                    options={nurseOpts}
                    onChange={setNurseId}
                    placeholder="Pilih karyawan..."
                    searchPlaceholder="Cari nama..."
                    disabled={saving}
                    clearable={false}
                  />
                </div>
              </div>
            </div>
          </div>

        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={handleSave}
        title="Datangkan Pasien?"
        message={
          <>
            Tandai <span className="font-semibold">{custNama}</span> sebagai <span className="font-semibold text-green-700">Datang</span>?
            <br />
            <span className="text-xs text-gray-500">Hasil screening: {hasil}</span>
          </>
        }
        confirmText="Ya, Datangkan"
        cancelText="Batal"
        variant="primary"
        loading={saving}
      />

      {/* Loading modal di tengah — blokir interaksi sampai proses selesai */}
      <SavingOverlay open={saving} message={savingMsg} status={savingStatus} />
    </>
  )
}
