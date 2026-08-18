import { useState, useEffect } from 'react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Field, FieldGroup, iCls } from '@/components/ui/form-field'

export interface AppointmentFilterParams {
  dateFrom: string
  dateTo: string
  status: string
  appType: string
  resource: string
  search: string
}

interface Option { value: string; label: string }

interface Props {
  open: boolean
  onClose: () => void
  onApply: (params: AppointmentFilterParams) => void
  initial: AppointmentFilterParams
  statusOpts: Option[]
  typeOpts: Option[]
  resourceOpts: Option[]
  /** Nilai default (bulan berjalan, dst) — dipakai tombol "Reset" di dalam modal. */
  defaults: AppointmentFilterParams
}

// Semua filter Appointment List (tanggal, status, type, resource, search bebas
// teks) digabung ke satu modal — sebelumnya toolbar terlalu penuh sehingga
// tombol Export Excel ter-cover/tidak terlihat tanpa scroll horizontal.
// Toolbar utama kini hanya menampilkan tombol untuk membuka modal ini + ringkasan
// filter aktif; nilai default filter TIDAK berubah (tetap bulan berjalan saat
// halaman pertama dibuka), modal hanya memindahkan tempat mengubahnya.
export default function AppointmentFilterModal({ open, onClose, onApply, initial, statusOpts, typeOpts, resourceOpts, defaults }: Props) {
  const [p, setP] = useState<AppointmentFilterParams>(initial)

  // Sinkron ulang tiap modal dibuka — supaya selalu mencerminkan filter yang
  // sedang aktif di grid (bukan sisa draft dari kunjungan modal sebelumnya).
  useEffect(() => { if (open) setP(initial) }, [open, initial])

  function set<K extends keyof AppointmentFilterParams>(k: K, v: string) {
    setP((prev) => ({ ...prev, [k]: v }))
  }

  function handleReset() {
    setP(defaults)
  }

  function handleApply() {
    onApply(p)
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Filter Appointment"
      width={560}
      centered
      footer={
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleReset}>Reset</Button>
          <Button variant="outline" size="sm" onClick={onClose}>Batal</Button>
          <Button variant="primary" size="sm" onClick={handleApply}>Terapkan</Button>
        </div>
      }
    >
      <div className="px-4 sm:px-6 py-5 flex flex-col gap-4">
        <FieldGroup title="Periode" cols={1}>
          <Field label="Tanggal">
            <div className="flex items-center gap-2">
              <input type="date" value={p.dateFrom} onChange={(e) => set('dateFrom', e.target.value)} className={iCls()} />
              <span className="text-[11px] text-gray-500 flex-shrink-0">s/d</span>
              <input type="date" value={p.dateTo} onChange={(e) => set('dateTo', e.target.value)} className={iCls()} />
            </div>
          </Field>
        </FieldGroup>

        <FieldGroup title="Filter" cols={2}>
          <Field label="Status">
            <Select value={p.status} options={statusOpts} onChange={(v) => set('status', v)} />
          </Field>
          <Field label="Type">
            <Select value={p.appType} options={typeOpts} onChange={(v) => set('appType', v)} />
          </Field>
          <div className="col-span-2">
            <Field label="Resource">
              <Select value={p.resource} options={resourceOpts} onChange={(v) => set('resource', v)} />
            </Field>
          </div>
        </FieldGroup>

        <FieldGroup title="Pencarian" cols={1}>
          <Field label="Search">
            <input
              value={p.search}
              onChange={(e) => set('search', e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleApply() }}
              className={iCls()}
              placeholder="No App / Customer / Resource..."
            />
          </Field>
        </FieldGroup>
      </div>
    </Modal>
  )
}
