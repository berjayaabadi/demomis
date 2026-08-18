import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { SelectSearch } from '@/components/ui/select-search'
import { TreatmentSelect } from '@/components/ui/treatment-select'
import { PatientSearchAppointment, type PatientAppValue } from '@/components/ui/patient-search-appointment'
import NewLeadModal from './NewLeadModal'
import CheckResourceModal from './CheckResourceModal'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'

// ─── Types ────────────────────────────────────────────────────────────────────
interface OptionItem { value: string; label: string }

type PatientValue = PatientAppValue


interface Resource {
  user_id: string
  user_name: string
  user_nama: string
  user_pool?: string
  schedule_type?: string
}

interface Props {
  open: boolean
  onClose: () => void
  onSaved: () => void
  cabangkode?: string
  cabangNama?: string
  resources: Resource[]
  defaultDate?: string      // YYYY-MM-DD
  defaultPatient?: PatientValue | null  // pre-filled patient, makes field read-only
  dcourtesy_id?: string     // link appointment back to courtesy call detail row
  fuId?: string             // follow up list id — backend will update fu_status + insert fu_activity
}

// ─── Constants ────────────────────────────────────────────────────────────────
const DURATION_OPTS: { value: string; label: string }[] = [
  { value: '30',  label: '30 Menit' },
  { value: '45',  label: '45 Menit' },
  { value: '60',  label: '1 Hour' },
  { value: '90',  label: '1.5 Hours' },
  { value: '120', label: '2 Hours' },
  { value: '150', label: '2.5 Hours' },
  { value: '180', label: '3 Hours' },
  { value: '210', label: '3.5 Hours' },
  { value: '240', label: '4 Hours' },
  { value: '270', label: '4.5 Hours' },
  { value: '300', label: '5 Hours' },
]

const TIME_SLOTS: string[] = []
for (let h = 8; h <= 21; h++) {
  for (const m of [0, 30]) {
    TIME_SLOTS.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`)
  }
}

const APP_TYPES = ['Medical', 'Medical MASC', 'Aesthetic']

// ─── Styles ───────────────────────────────────────────────────────────────────
const inputCls = 'h-9 w-full rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors disabled:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-500'
const selectTriggerCls = 'h-9 rounded border-gray-300 px-3'
const labelCls = 'w-[130px] flex-shrink-0 text-sm text-gray-600'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 min-h-[36px]">
      <span className={labelCls}>{label}:</span>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

function SectionBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border border-blue-300 rounded px-4 pb-3 pt-0 flex flex-col gap-2 min-w-0">
      <legend className="px-1.5 text-[11px] font-semibold text-blue-600 uppercase tracking-wide">
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

// ─── Main Modal ───────────────────────────────────────────────────────────────
export default function AddAppointmentFreeModal({
  open, onClose, onSaved,
  cabangkode, cabangNama,
  resources: _resources,
  defaultDate,
  defaultPatient,
  dcourtesy_id,
  fuId,
}: Props) {
  // Form fields — all editable
  const [date,      setDate]      = useState('')
  const [time,      setTime]      = useState('08:00')
  const [resourceId, setResourceId] = useState('')
  const [appType,   setAppType]   = useState('Medical')
  const [source,    setSource]    = useState('Lainnya')
  const [channel,   setChannel]   = useState('Phone Call')
  const [campaign,  setCampaign]  = useState('0')
  const [patient,   setPatient]   = useState<PatientValue | null>(null)
  const [duration,  setDuration]  = useState('30')
  const [treatment, setTreatment] = useState('')
  const [catatan,   setCatatan]   = useState('')

  const [newLeadOpen,  setNewLeadOpen]  = useState(false)
  const [checkResOpen, setCheckResOpen] = useState(false)

  const [sourceOpts,   setSourceOpts]   = useState<OptionItem[]>([])
  const [channelOpts,  setChannelOpts]  = useState<OptionItem[]>([])
  const [campaignOpts, setCampaignOpts] = useState<OptionItem[]>([])

  const [confirming, setConfirming] = useState(false)
  const [saving,     setSaving]     = useState(false)

  const [fetchedResources, setFetchedResources] = useState<Resource[]>([])
  const [loadingResources, setLoadingResources] = useState(false)

  // Reset on open
  useEffect(() => {
    if (!open) return
    const today = defaultDate || new Date().toISOString().slice(0, 10)
    setDate(today)
    setTime('08:00')
    setAppType('Medical')
    setResourceId('')
    setSource('Lainnya')
    setChannel('Phone Call')
    setCampaign('0')
    setPatient(defaultPatient ?? null)
    setDuration('30')
    setTreatment('')
    setCatatan('')
    setConfirming(false)
  }, [open])

  // Load dropdowns
  useEffect(() => {
    if (!open) return
    apiFetch<{ success: boolean; results: { value: string }[] }>(API.getAppSource)
      .then((r) => setSourceOpts(r.results?.map((x) => ({ value: x.value, label: x.value })) ?? []))
      .catch(() => {})
    apiFetch<{ success: boolean; results: { type: string; value: string }[] }>(API.getAppChannel)
      .then((r) => setChannelOpts(r.results?.map((x) => ({ value: x.value, label: x.value })) ?? []))
      .catch(() => {})
    apiFetch<{ success: boolean; results: { event_name: string; event_id: string }[] }>(API.eventListActive)
      .then((r) => setCampaignOpts([
        { value: '0', label: 'Regular' },
        ...(r.results?.map((x) => ({ value: x.event_id, label: x.event_name })) ?? []),
      ]))
      .catch(() => { setCampaignOpts([{ value: '0', label: 'Regular' }]) })
  }, [open])

  // Fetch resources from API when type or date changes
  useEffect(() => {
    if (!open || !date || !cabangkode) return
    const role = appType === 'Aesthetic' ? 'Terapis' : 'Dokter'
    const [y, m, d] = date.split('-')
    const tgl = `${d}-${m}-${y}`
    setLoadingResources(true)
    setResourceId('')
    apiFetch<{ success: boolean; results: Resource[] }>(API.getJadwalResource, {
      method: 'POST',
      body: toFormBody({ tgl, cabang: cabangkode, role, search: '', start: '0', limit: '100' }),
    })
      .then((r) => {
        const list = r.results ?? []
        setFetchedResources(list)
        setResourceId(list[0]?.user_id ?? '')
      })
      .catch(() => { setFetchedResources([]) })
      .finally(() => setLoadingResources(false))
  }, [open, appType, date])


  const selectedResource = fetchedResources.find((r) => r.user_id === resourceId)

  async function handleSave() {
    setConfirming(false)
    setSaving(true)
    // Backend save_appointment reads the prefixed fields with `ccapp_` when a
    // dcourtesy_id is present (Arrange Appointment from Courtesy Call), and with
    // `app_` otherwise. `app_customer` and `dcourtesy_id` are always unprefixed.
    const p = dcourtesy_id ? 'ccapp_' : 'app_'
    const body: Record<string, string> = {
      [`${p}date`]:      date,
      [`${p}time`]:      time,
      [`${p}type`]:      appType,
      [`${p}resource`]:  resourceId,
      [`${p}status`]:    'Reservasi',
      [`${p}treatment`]: treatment,
      [`${p}cabang`]:    cabangkode || '',
      [`${p}catatan`]:   catatan,
      [`${p}source`]:    source,
      [`${p}channel`]:   channel,
      [`${p}duration`]:  duration,
      [`${p}event`]:     campaign,
      app_customer:      patient?.cust_no ?? '',
    }
    if (dcourtesy_id) body.dcourtesy_id = dcourtesy_id
    if (fuId) body.app_fu_id = fuId
    body.client_datetime = clientDatetime()
    const savePromise = apiFetch<{ success: boolean; msg?: string }>(API.saveAppointment, {
      method: 'POST',
      body: toFormBody(body),
    }).then((res) => {
      if (!res.success) throw new Error(res.msg ?? 'Gagal menyimpan appointment')
      return res
    })
    toast.promise(savePromise, {
      loading: 'Menyimpan appointment...',
      success: 'Appointment berhasil disimpan',
      error: (e: unknown) => e instanceof Error ? e.message : 'Tidak dapat terhubung ke server',
    })
    try {
      await savePromise
      onSaved()
      onClose()
    } catch {
      // error shown by toast
    } finally {
      setSaving(false)
    }
  }

  const validationError = !patient?.cust_no
    ? `Pasien harus dipilih`
    : !treatment?.trim()
    ? 'Treatment harus dipilih'
    : !source?.trim()
    ? 'Source harus dipilih'
    : !channel?.trim()
    ? `Channel harus dipilih (val: "${channel}")`
    : !date?.trim()
    ? `Tanggal harus diisi (val: "${date}")`
    : !time?.trim()
    ? `Jam harus diisi (val: "${time}")`
    : !resourceId
    ? `Resource harus dipilih (val: "${resourceId}")`
    : null

  return (
    <>
      <Modal
        open={open}
        onClose={saving ? () => {} : onClose}
        title="Tambah Appointment"
        width={520}
        centered
        zoom={1}
        maxHeight="97vh"
        footer={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={saving ? undefined : onClose}
              disabled={saving}
            >
              Tutup
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (validationError) { toast.warning(validationError); return }
                setConfirming(true)
              }}
              disabled={saving}
              loading={saving}
            >
              Save Appointment
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-2.5 min-w-0" style={{ zoom: '92%' }}>

          <Row label="Cabang">
            <input className={inputCls} value={cabangNama || cabangkode || ''} readOnly disabled />
          </Row>

          {/* Source & Channel */}
          <div className="flex items-center gap-3 min-h-[36px]">
            <span className={labelCls}>Source:</span>
            <div className="flex-1 min-w-0">
              <Select
                className={selectTriggerCls}
                value={source}
                options={sourceOpts.length === 0 ? [{ value: 'Courtesy Call', label: 'Courtesy Call' }] : sourceOpts}
                onChange={setSource}
                disabled={saving}
              />
            </div>
            <span className="flex-shrink-0 text-sm text-gray-600">Channel:</span>
            <div className="flex-1 min-w-0">
              <Select
                className={selectTriggerCls}
                value={channel}
                options={channelOpts.length === 0 ? [{ value: 'Phone Call', label: 'Phone Call' }] : channelOpts}
                onChange={setChannel}
                disabled={saving}
              />
            </div>
          </div>

          <Row label="Campaign">
            <Select
              className={selectTriggerCls}
              value={campaign}
              options={campaignOpts.length === 0 ? [{ value: '0', label: 'Regular' }] : campaignOpts}
              onChange={setCampaign}
              disabled={saving}
            />
          </Row>

          <Row label="Type">
            <Select
              className={selectTriggerCls}
              value={appType}
              options={APP_TYPES.map((t) => ({ value: t, label: t }))}
              onChange={setAppType}
              disabled={saving}
            />
          </Row>

          {/* Pasien */}
          <div className="flex items-center gap-3 min-h-[36px]">
            <span className={labelCls}>Pasien:</span>
            <div className="flex-1 min-w-0">
              {defaultPatient ? (
                <input
                  className={inputCls}
                  value={`${defaultPatient.bur_custaccount || defaultPatient.cust_no} - ${defaultPatient.cust_nama}`}
                  readOnly
                  disabled
                />
              ) : (
                <PatientSearchAppointment
                  value={patient}
                  onChange={setPatient}
                  disabled={saving}
                  cabangkode={cabangkode}
                />
              )}
            </div>
            {!defaultPatient && (
              <Button
                variant="primary"
                size="sm"
                disabled={saving}
                onClick={() => setNewLeadOpen(true)}
              >
                + Pasien Baru
              </Button>
            )}
          </div>

          {/* Informasi section — all editable */}
          <SectionBox title="Informasi">

            {/* Date & Time */}
            <div className="flex items-center gap-3 min-h-[36px]">
              <span className={labelCls}>Date:</span>
              <div className="flex-1 min-w-0">
                <input
                  type="date"
                  className={inputCls}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  disabled={saving}
                />
              </div>
              <span className="flex-shrink-0 text-sm text-gray-600">Time:</span>
              <div className="w-[120px] flex-shrink-0">
                <Select
                  className={selectTriggerCls}
                  value={time}
                  options={TIME_SLOTS.map((t) => ({ value: t, label: t }))}
                  onChange={setTime}
                  disabled={saving}
                />
              </div>
            </div>

            {/* Resource */}
            <div className="flex items-center gap-3 min-h-[36px]">
              <span className={labelCls}>Resource:</span>
              <div className="flex-1 min-w-0">
                <SelectSearch
                  value={resourceId}
                  options={fetchedResources.map((r) => ({ value: r.user_id, label: r.user_nama }))}
                  onChange={setResourceId}
                  disabled={saving || loadingResources}
                  placeholder={loadingResources ? 'Memuat resource...' : '— Pilih Resource —'}
                  searchPlaceholder="Cari nama resource..."
                  clearable={false}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCheckResOpen(true)}
              >
                Check Available
              </Button>
            </div>

            <Row label="Duration">
              <Select
                className={selectTriggerCls}
                value={duration}
                options={DURATION_OPTS}
                onChange={setDuration}
                disabled={saving}
              />
            </Row>

            <Row label="Treatment">
              <TreatmentSelect
                value={treatment}
                onChange={(v) => setTreatment(v)}
                disabled={saving}
              />
            </Row>

            <Row label="Catatan">
              <input
                className={inputCls}
                placeholder="Catatan tambahan..."
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                disabled={saving}
              />
            </Row>

            <Row label="Status">
              <input className={inputCls} value="Reservasi" readOnly disabled />
            </Row>

          </SectionBox>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={handleSave}
        title="Simpan Appointment?"
        message={
          <>
            Appointment untuk <span className="font-semibold">{patient?.cust_nama}</span> pada{' '}
            <span className="font-semibold">{date} {time}</span>
            {selectedResource && <> dengan resource <span className="font-semibold">{selectedResource.user_nama}</span></>}
            {' '}akan disimpan.
          </>
        }
        confirmText="Ya, Simpan"
        cancelText="Batal"
        variant="primary"
      />

      <NewLeadModal
        open={newLeadOpen}
        onClose={() => setNewLeadOpen(false)}
        onCreated={(custNo, nama) => {
          setPatient({ cust_no: custNo, cust_nama: nama })
          setNewLeadOpen(false)
        }}
        cabangkode={cabangkode}
        defaultSource={source}
        defaultChannel={channel}
        defaultCampaign={campaign}
      />

      <CheckResourceModal
        open={checkResOpen}
        onClose={() => setCheckResOpen(false)}
        tanggal={date}
        cabang={cabangkode || ''}
        role={appType === 'Aesthetic' ? 'Terapis' : 'Dokter'}
      />
    </>
  )
}
