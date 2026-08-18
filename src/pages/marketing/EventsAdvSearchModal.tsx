import { useEffect, useState } from 'react'
import Modal from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Field, FieldGroup, iCls } from '@/components/ui/form-field'
import { SelectSearch } from '@/components/ui/select-search'
import { useAllCabangList } from '@/components/ui/cabang-select'

/**
 * Parameter Advanced Search modul Events.
 *
 * `cabang` menerima KODE cabang (dari dropdown) maupun potongan NAMA yang
 * diketik bebas — backend mencocokkan keduanya, jadi user tidak perlu hafal
 * kode cabang.
 *
 * `ongoing` = '1' berarti hanya event yang periodenya mencakup hari ini.
 * Bila dikombinasikan dengan `cabang`, keduanya harus dipenuhi oleh baris
 * participant yang SAMA — artinya "event yang sedang berjalan DI cabang itu",
 * bukan "berjalan di cabang mana pun sementara cabang itu ikut terdaftar".
 */
export interface EventAdvParams {
  cabang: string
  ongoing: string
  status: string
  kode: string
  nama: string
  keterangan: string
  tgl_from: string
  tgl_to: string
}

export const EMPTY_EVENT_ADV: EventAdvParams = {
  cabang: '', ongoing: '', status: '', kode: '', nama: '', keterangan: '',
  tgl_from: '', tgl_to: '',
}

/** true bila minimal satu filter terisi — dipakai untuk badge di toolbar. */
export function hasEventAdv(p: EventAdvParams): boolean {
  return Object.values(p).some((v) => v !== '')
}

interface Props {
  open: boolean
  onClose: () => void
  onSearch: (params: EventAdvParams) => void
  initialParams?: EventAdvParams
}

const sCls = 'h-9 w-full px-3 border-gray-300 rounded-md text-sm text-gray-800'

export default function EventsAdvSearchModal({ open, onClose, onSearch, initialParams }: Props) {
  const { allOptions } = useAllCabangList()
  const [p, setP] = useState<EventAdvParams>(initialParams ?? EMPTY_EVENT_ADV)

  // Selalu buka dengan filter yang sedang aktif, bukan sisa isian sesi lalu.
  useEffect(() => {
    if (open) setP(initialParams ?? EMPTY_EVENT_ADV)
  }, [open, initialParams])

  function set<K extends keyof EventAdvParams>(k: K, v: string) {
    setP((prev) => ({ ...prev, [k]: v }))
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Advanced Search — Events"
      width={620}
      centered
      zoom={1}
      maxHeight="92vh"
      footer={
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setP(EMPTY_EVENT_ADV)}>Reset</Button>
          <Button variant="outline" size="sm" onClick={onClose}>Batal</Button>
          <Button variant="primary" size="sm" onClick={() => { onSearch(p); onClose() }}>Search</Button>
        </div>
      }
    >
      <div className="px-5 py-4 flex flex-col gap-4" style={{ zoom: '90%' }}>

        <FieldGroup title="Cabang & Periode">
          <Field label="Cabang">
            <SelectSearch
              value={p.cabang}
              options={allOptions.map((c) => ({
                value: c.cabang_kode,
                label: c.cabang_nama,
                code: c.cabang_kode === 'ALL' ? undefined : c.cabang_kode,
              }))}
              onChange={(v) => set('cabang', v === 'ALL' ? '' : v)}
              placeholder="Semua Cabang"
              searchPlaceholder="Cari cabang..."
              clearable
            />
            <p className="mt-1 text-[11px] text-gray-400">
              Pilih cabang untuk melihat semua event yang punya participant di cabang tersebut.
            </p>
          </Field>

          <Field label="Status Berjalan">
            <label className="flex items-start gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={p.ongoing === '1'}
                onChange={(e) => set('ongoing', e.target.checked ? '1' : '')}
                className="w-4 h-4 mt-0.5 accent-brand-600 cursor-pointer"
              />
              <span className="text-sm text-gray-700">
                Masih berjalan sampai hari ini
                <span className="block text-[11px] text-gray-400">
                  Hanya event yang periodenya mencakup tanggal hari ini. Bila Cabang juga diisi,
                  yang dicari adalah event yang sedang berjalan di cabang tersebut.
                </span>
              </span>
            </label>
          </Field>

          <Field label="Periode Event">
            <div className="flex items-center gap-2">
              <input type="date" value={p.tgl_from} onChange={(e) => set('tgl_from', e.target.value)} className={iCls()} />
              <span className="text-[11px] text-gray-500 flex-shrink-0">s/d</span>
              <input type="date" value={p.tgl_to} onChange={(e) => set('tgl_to', e.target.value)} className={iCls()} />
            </div>
            <p className="mt-1 text-[11px] text-gray-400">
              Event yang periodenya bersinggungan dengan rentang ini (tidak harus termuat seluruhnya).
            </p>
          </Field>
        </FieldGroup>

        <FieldGroup title="Data Event">
          <Field label="Kode Event">
            <input value={p.kode} onChange={(e) => set('kode', e.target.value.toUpperCase())} className={iCls()} placeholder="mis. MYF2026" />
          </Field>
          <Field label="Nama Event">
            <input value={p.nama} onChange={(e) => set('nama', e.target.value)} className={iCls()} placeholder="Nama event" />
          </Field>
          <Field label="Keterangan">
            <input value={p.keterangan} onChange={(e) => set('keterangan', e.target.value)} className={iCls()} placeholder="Cari di dalam keterangan" />
          </Field>
          <Field label="Status">
            <Select
              value={p.status}
              options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]}
              onChange={(v) => set('status', v)}
              placeholder="-- Semua --"
              className={sCls}
            />
          </Field>
        </FieldGroup>

      </div>
    </Modal>
  )
}
