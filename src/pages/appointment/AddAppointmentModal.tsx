import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Select } from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { TreatmentSelect } from '@/components/ui/treatment-select'
import { PatientSearchAppointment, type PatientAppValue } from '@/components/ui/patient-search-appointment'
import { DatePicker } from '@/components/ui/date-picker'
import NewLeadModal from './NewLeadModal'
import CheckResourceModal from './CheckResourceModal'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'

// ─── Types ────────────────────────────────────────────────────────────────────
interface OptionItem { value: string; label: string }

type PatientValue = PatientAppValue

interface Props {
  open: boolean
  onClose: () => void
  onSaved: () => void
  defaultDate?: string        // YYYY-MM-DD
  defaultTime?: string        // HH:MM
  defaultResourceId?: string
  defaultResourceName?: string
  defaultUserPool?: string    // user_pool from resource row = Type
  cabangkode?: string
  cabangNama?: string
}

// ─── Duration options (like screenshot) ───────────────────────────────────────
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

// ─── Styles ───────────────────────────────────────────────────────────────────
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
    <fieldset className="border border-blue-300 rounded px-4 pb-3 pt-0 flex flex-col gap-2">
      <legend className="px-1.5 text-[11px] font-semibold text-blue-600 uppercase tracking-wide">
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

// ─── Main Modal ───────────────────────────────────────────────────────────────
export default function AddAppointmentModal({
  open, onClose, onSaved,
  defaultDate, defaultTime,
  defaultResourceId, defaultResourceName, defaultUserPool,
  cabangkode, cabangNama,
}: Props) {
  // Form fields
  const [source,    setSource]    = useState('Lainnya')
  const [channel,   setChannel]   = useState('Phone Call')
  const [campaign,  setCampaign]  = useState('')
  const [patient,   setPatient]   = useState<PatientValue | null>(null)
  const [newLeadOpen,       setNewLeadOpen]       = useState(false)
  const [checkResOpen,      setCheckResOpen]      = useState(false)
  const [duration,  setDuration]  = useState('30')
  const [treatment, setTreatment] = useState('')
  const [catatan,   setCatatan]   = useState('')

  // Options
  const [sourceOpts,    setSourceOpts]    = useState<OptionItem[]>([])
  const [channelOpts,   setChannelOpts]   = useState<OptionItem[]>([])
  const [campaignOpts,  setCampaignOpts]  = useState<OptionItem[]>([])

  // UI state
  const [confirming, setConfirming] = useState(false)
  const [saving,     setSaving]     = useState(false)

  // Derive type from user_pool
  const appType = defaultUserPool || 'Medical'

  // Reset on open
  useEffect(() => {
    if (!open) return
    setPatient(null)
    setSource('Lainnya')
    setChannel('Phone Call')
    setCampaign('0')
    setDuration('30')
    setTreatment('')
    setCatatan('')
    setConfirming(false)
  }, [open])

  // Load source, channel, campaign on open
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


  async function handleSave() {
    setConfirming(false)
    setSaving(true)

    const body: Record<string, string> = {
      app_date:      defaultDate  || '',
      app_time:      defaultTime  || '',
      app_type:      appType,
      app_resource:  defaultResourceId || '',
      app_status:    'Reservasi',
      app_treatment: treatment,
      app_cabang:    cabangkode   || '',
      app_catatan:   catatan,
      app_source:    source,
      app_channel:   channel,
      app_duration:  duration,
      app_event:     campaign,
      app_customer:  patient?.cust_no ?? '',
      client_datetime: clientDatetime(),
    }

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
    ? 'Pasien harus dipilih'
    : !treatment?.trim()
    ? 'Treatment harus dipilih'
    : !source?.trim()
    ? 'Source harus dipilih'
    : !channel?.trim()
    ? 'Channel harus dipilih'
    : !defaultDate?.trim()
    ? 'Tanggal tidak valid'
    : !defaultTime?.trim()
    ? 'Waktu tidak valid'
    : null


  return (
    <>
      <Modal
        open={open}
        onClose={saving ? () => {} : onClose}
        title="Add Appointment"
        width={520}
        centered
        zoom={1}
        maxHeight="97vh"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={saving ? undefined : onClose} disabled={saving}>
              Tutup
            </Button>
            <Button
              variant="primary"
              loading={saving}
              title={validationError ?? undefined}
              onClick={() => {
                if (validationError) { toast.warning(validationError); return }
                setConfirming(true)
              }}
            >
              Save Appointment
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-2.5" style={{ zoom: '92%' }}>

          {/* ── Top fields ── */}
          <Row label="Cabang">
            <Input value={cabangNama || cabangkode || ''} readOnly disabled />
          </Row>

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
            <Input value={appType} readOnly disabled />
          </Row>

          <div className="flex items-center gap-3 min-h-[36px]">
            <span className={labelCls}>Pasien:</span>
            <div className="flex-1 min-w-0">
              <PatientSearchAppointment
                value={patient}
                onChange={setPatient}
                disabled={saving}
                cabangkode={cabangkode}
              />
            </div>
            <Button variant="primary" size="sm" disabled={saving} className="flex-shrink-0"
              onClick={() => setNewLeadOpen(true)}>
              + Pasien Baru
            </Button>
          </div>

          {/* ── Informasi section ── */}
          <SectionBox title="Informasi">

            <div className="flex items-center gap-3 min-h-[36px]">
              <span className={labelCls}>Date:</span>
              <div className="flex-1 min-w-0">
                <DatePicker value={defaultDate || ''} onChange={() => {}} disabled />
              </div>
              <span className="flex-shrink-0 text-sm text-gray-600">Time:</span>
              <div className="w-[120px] flex-shrink-0">
                <Input type="time" value={defaultTime || ''} readOnly disabled />
              </div>
            </div>

            <div className="flex items-center gap-3 min-h-[36px]">
              <span className={labelCls}>Resource:</span>
              <div className="flex-1 min-w-0">
                <Input value={defaultResourceName || defaultResourceId || ''} readOnly disabled />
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
                onChange={setTreatment}
                disabled={saving}
              />
            </Row>

            <Row label="Catatan Tambahan">
              <Input
                placeholder="Catatan tambahan..."
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                disabled={saving}
              />
            </Row>

            <Row label="Status">
              <Input value="Reservasi" readOnly disabled />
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
            <span className="font-semibold">{defaultDate} {defaultTime}</span> akan disimpan.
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
        tanggal={defaultDate || ''}
        cabang={cabangkode || ''}
        role={appType === 'Aesthetic' ? 'Terapis' : 'Dokter'}
      />
    </>
  )
}
