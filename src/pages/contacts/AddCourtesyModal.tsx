import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import { Select } from '@/components/ui/select'

interface CroUser {
  id: string
  nama: string
}

interface EventItem {
  event_id: string
  event_name: string
}

type ApiRecord = Record<string, unknown>

interface MetaResponse {
  success?: boolean | string
  results?: ApiRecord[]
  data?: ApiRecord[]
  rows?: ApiRecord[]
  items?: ApiRecord[]
  message?: string
  msg?: string
}

const isSuccess = (res: MetaResponse) => res.success !== false && res.success !== 'false'

const getString = (row: ApiRecord, keys: string[]) => {
  for (const key of keys) {
    const val = row[key]
    if (val !== undefined && val !== null && String(val).trim() !== '') return String(val)
  }
  return ''
}

const getRows = (res: MetaResponse) => res.results ?? res.data ?? res.rows ?? res.items ?? []

const normalizeCro = (rows: ApiRecord[]): CroUser[] => rows
  .map((row) => ({
    id: getString(row, ['id', 'id_user', 'user_id', 'userid', 'users_id', 'user_kode', 'user_code', 'kode_user', 'cro_id', 'cro_user', 'karyawan_id', 'karyawan_kode', 'kry_kode', 'employee_id']),
    nama: getString(row, ['nama', 'nama_user', 'nama_lengkap', 'user_nama', 'user_namalengkap', 'user_nama_lengkap', 'user_fullname', 'user_full_name', 'user_realname', 'username', 'user_name', 'fullname', 'full_name', 'cro_nama', 'cro_name', 'karyawan_nama', 'kry_nama', 'employee_name', 'text']),
  }))
  .filter((row) => row.id && row.nama)

const normalizeEvents = (rows: ApiRecord[]): EventItem[] => rows
  .map((row) => ({
    event_id: getString(row, ['event_id', 'id', 'eventid', 'kode']) || '0',
    event_name: getString(row, ['event_name', 'nama', 'nama_event', 'event_nama', 'event_title', 'name', 'text']),
  }))
  .filter((row) => row.event_name)

interface Customer {
  cust_no: string
  bur_custaccount: string
}

interface Props {
  open: boolean
  onClose: () => void
  cabang: string
  customers: Customer[]
  onSaved: () => void
}

const SAVE_BATCH_SIZE = 500

const uniqueCustomers = (customers: Customer[]) => {
  const seen = new Set<string>()
  return customers.filter((customer) => {
    const key = `${customer.cust_no}-${customer.bur_custaccount}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export default function AddCourtesyModal({ open, onClose, cabang, customers, onSaved }: Props) {
  const [croList, setCroList] = useState<CroUser[]>([])
  const [eventList, setEventList] = useState<EventItem[]>([])
  const [selectedCro, setSelectedCro] = useState<string[]>([])
  const [eventId, setEventId] = useState<string>('0')
  const [keterangan, setKeterangan] = useState('')
  const [tglFrom, setTglFrom] = useState('')
  const [tglTo, setTglTo] = useState('')
  const [loadingMeta, setLoadingMeta] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!open || !cabang) return
    setSelectedCro([])
    setEventId('0')
    setKeterangan('')
    setTglFrom('')
    setTglTo('')
    setError(null)
    setConfirming(false)

    setLoadingMeta(true)
    const branchBody = toFormBody({ cabangkode: cabang, cabang })

    const loadEvents = async () => {
      try {
        const primary = await apiFetch<MetaResponse>(API.eventListActive, {
          method: 'POST',
          body: branchBody,
        })
        if (isSuccess(primary) && getRows(primary).length > 0) return primary
      } catch {
        // Fall back to the global campaign list below.
      }

      return apiFetch<MetaResponse>(API.eventListActive, {
        method: 'POST',
        body: '',
      })
    }

    Promise.allSettled([
      apiFetch<MetaResponse>(API.getCroUsers, {
        method: 'POST',
        body: branchBody,
      }),
      loadEvents(),
    ]).then(([croRes, evRes]) => {
      const errors: string[] = []

      if (croRes.status === 'fulfilled' && isSuccess(croRes.value)) {
        setCroList(normalizeCro(getRows(croRes.value)))
      } else {
        setCroList([])
        errors.push('Gagal memuat data CRO')
      }

      if (evRes.status === 'fulfilled' && isSuccess(evRes.value)) {
        const events = normalizeEvents(getRows(evRes.value))
        setEventList(events)
        setEventId(events[0]?.event_id ?? '0')
      } else {
        setEventList([{ event_id: '0', event_name: 'Regular' }])
        setEventId('0')
      }

      if (errors.length) setError(errors.join(', '))
    }).finally(() => setLoadingMeta(false))
  }, [open, cabang])

  function toggleCro(id: string) {
    setSelectedCro((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  function validate() {
    if (!tglFrom) return 'Tanggal mulai harus diisi'
    if (!tglTo) return 'Tanggal selesai harus diisi'
    if (tglTo < tglFrom) return 'Tanggal selesai tidak boleh sebelum tanggal mulai'
    if (selectedCro.length === 0) return 'Pilih minimal satu CRO'
    return null
  }

  function handleTambah() {
    const err = validate()
    if (err) {
      toast.error(err)
      return
    }
    setError(null)
    setConfirming(true)
  }

  async function handleConfirm() {
    setSaving(true)
    setError(null)
    try {
      const rows = uniqueCustomers(customers)
      const savePromise = (async () => {
        for (let start = 0; start < rows.length; start += SAVE_BATCH_SIZE) {
          const batch = rows.slice(start, start + SAVE_BATCH_SIZE)
          const payload = {
            tgl_from: tglFrom,
            tgl_to: tglTo,
            keterangan,
            event: eventId,
            cro_users: JSON.stringify(selectedCro),
            customers: JSON.stringify(
              batch.map((c) => ({ cust_no: c.cust_no, bur_custaccount: c.bur_custaccount }))
            ),
            client_datetime: clientDatetime(),
          }
          const res = await apiFetch<{ success: boolean; message?: string }>(API.saveCourtesyCall, {
            method: 'POST',
            body: toFormBody(payload),
          })
          if (!res.success) {
            const batchNo = Math.floor(start / SAVE_BATCH_SIZE) + 1
            throw new Error(res.message ?? `Gagal menyimpan batch ${batchNo}`)
          }
        }

        return rows.length
      })()

      toast.promise(savePromise, {
        loading: `Menyimpan ${rows.length} customer ke Courtesy Call...`,
        success: (count) => `${count} customer berhasil ditambahkan ke Courtesy Call`,
        error: (err) => err instanceof Error ? err.message : 'Gagal menyimpan Courtesy Call',
      })

      await savePromise

      setConfirming(false)
      onSaved()
      onClose()
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'
      setError(msg)
      setConfirming(false)
    } finally {
      setSaving(false)
    }
  }

  const inputCls = 'h-8 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 outline-none focus:border-brand-400 rounded w-full'
  const selectTriggerCls = 'h-8 px-2 rounded border-gray-300 text-theme-sm text-gray-700'

  return (
    <>
    <Modal
      open={open}
      onClose={onClose}
      title="Add to Courtesy Call"
      width="520px"
      bodyPadding
      footer={
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={onClose}>
            Batal
          </Button>
          <Button variant="primary" onClick={handleTambah}>
            Tambahkan
          </Button>
        </div>
      }
    >
      {loadingMeta ? (
        <div className="flex items-center justify-center py-10 gap-2 text-theme-sm text-gray-400">
          <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
          Memuat data...
        </div>
      ) : (
        <div className="flex flex-col gap-4 py-1">
          {/* Info jumlah customer */}
          <div className="px-3 py-2 bg-brand-50 border border-brand-200 rounded-lg text-theme-sm text-brand-700">
            <span className="font-semibold">{customers.length} customer</span> akan ditambahkan ke Courtesy Call
          </div>

          {error && (
            <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-theme-sm text-red-600">
              {error}
            </div>
          )}

          {/* Detail Courtesy */}
          <fieldset className="border border-gray-300 rounded-lg px-4 pt-2 pb-4">
            <legend className="px-1 text-theme-sm font-semibold text-brand-600">Detail Courtesy</legend>
            <div className="flex flex-col gap-3 mt-1">
              {/* Tanggal */}
              <div className="flex items-center gap-2">
                <label className="text-theme-sm text-gray-600 w-24 flex-shrink-0">Tanggal:</label>
                <input type="date" value={tglFrom} onChange={(e) => setTglFrom(e.target.value)} className={inputCls} />
                <span className="text-theme-sm text-gray-500 flex-shrink-0">s/d</span>
                <input type="date" value={tglTo} onChange={(e) => setTglTo(e.target.value)} className={inputCls} />
              </div>
              {/* Campaign */}
              <div className="flex items-center gap-2">
                <label className="text-theme-sm text-gray-600 w-24 flex-shrink-0">Campaign:</label>
                <Select
                  value={eventId}
                  options={eventList.map((ev) => ({ value: String(ev.event_id), label: ev.event_name }))}
                  onChange={setEventId}
                  disabled={eventList.length === 0}
                  placeholder="Tidak ada campaign"
                  className={`${selectTriggerCls} flex-1`}
                />
              </div>
              {/* Keterangan */}
              <div className="flex items-center gap-2">
                <label className="text-theme-sm text-gray-600 w-24 flex-shrink-0">Keterangan:</label>
                <input
                  type="text"
                  value={keterangan}
                  onChange={(e) => setKeterangan(e.target.value)}
                  placeholder="Tulis keterangan..."
                  className={inputCls}
                />
              </div>
            </div>
          </fieldset>

          {/* CRO */}
          <fieldset className="border border-gray-300 rounded-lg px-4 pt-2 pb-4">
            <legend className="px-1 text-theme-sm font-semibold text-brand-600">CRO</legend>
            {croList.length === 0 ? (
              <p className="text-theme-sm text-gray-400 py-2">Tidak ada CRO tersedia</p>
            ) : (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 mt-2">
                {croList.map((cro) => (
                  <label key={cro.id} className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={selectedCro.includes(cro.id)}
                      onChange={() => toggleCro(cro.id)}
                      className="w-4 h-4 rounded border-gray-300 accent-brand-600 cursor-pointer"
                    />
                    <span className="text-theme-sm text-gray-700">{cro.nama}</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        </div>
      )}
    </Modal>

    <ConfirmDialog
      open={confirming}
      onClose={() => setConfirming(false)}
      onConfirm={handleConfirm}
      title="Tambahkan ke Courtesy Call?"
      message={<>Tambahkan <span className="font-semibold">{customers.length} customer</span> ke Courtesy Call?</>}
      confirmText="Ya, Tambahkan"
      cancelText="Batal"
      variant="primary"
      loading={saving}
    />
    </>
  )
}
