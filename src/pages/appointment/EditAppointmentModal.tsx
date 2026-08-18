import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import ConvertToCustomerModal from './ConvertToCustomerModal'

// Statuses that are fully read-only — no edits, no action buttons
const LOCKED_STATUSES = new Set([
  'Jadwal Ulang',
  'Datang', 'Selesai', 'Tidak Datang',
  'Batal: Sakit', 'Batal: Keluar Kota',
  'Batal: No Feedback', 'Batal: Salah Input',
])

// All allowed target statuses (no Jadwal Ulang)
const BASE_TARGET_STATUSES = [
  'Reservasi', 'Confirmed', 'Datang',
  'Tidak Datang',
  'Batal: Sakit', 'Batal: Keluar Kota', 'Batal: No Feedback', 'Batal: Salah Input',
]

function getTargetStatuses(isLeads: boolean) {
  // Leads (cust_no starts with 'L') cannot be set to 'Datang'
  return isLeads ? BASE_TARGET_STATUSES.filter((s) => s !== 'Datang') : BASE_TARGET_STATUSES
}

interface AppointmentData {
  app_id: string
  app_number: string
  app_date: string
  app_time: string
  app_endtime: string | null
  app_duration: string
  app_status: string
  app_catatan: string
  app_resource: string
  app_cabang: string
  cust_no: string
  cust_nama: string
  cust_hp: string
  cust_keterangan: string
  rawat_nama: string
  event_name: string | null
  app_createdby: string | null
  app_datecreated: string | null
  app_updateby: string | null
  app_dateupdate: string | null
}

interface Resource {
  user_id: string
  user_name: string
  user_nama: string
}

interface Props {
  open: boolean
  onClose: () => void
  onSaved: () => void
  appointment: AppointmentData | null
  resources: Resource[]
  onDatang?: (appointment: AppointmentData) => void
}

const TIME_SLOTS: string[] = []
for (let h = 8; h <= 21; h++) {
  for (const m of [0, 30]) {
    TIME_SLOTS.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`)
  }
}

const DURATION_OPTS = [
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

const inputCls = 'h-9 w-full rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors disabled:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-500'
const selectTriggerCls = 'h-9 rounded border-gray-300 px-3'
const labelCls = 'w-[120px] flex-shrink-0 text-sm text-gray-500'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 min-h-[34px]">
      <span className={labelCls}>{label}:</span>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex items-start gap-3 min-h-[24px]">
      <span className={labelCls + ' text-gray-400'}>{label}:</span>
      <span className="text-sm text-gray-800">{value?.trim() || '-'}</span>
    </div>
  )
}

export default function EditAppointmentModal({ open, onClose, onSaved, appointment, resources, onDatang }: Props) {
  const [status,    setStatus]   = useState('')
  const [catatan,   setCatatan]  = useState('')
  const [date,      setDate]     = useState('')
  const [time,      setTime]     = useState('')
  const [duration,  setDuration] = useState('60')
  const [resourceId, setResourceId] = useState('')

  const [confirming,       setConfirming]       = useState(false)
  const [saving,           setSaving]           = useState(false)
  const [convertOpen,      setConvertOpen]      = useState(false)
  const [auditOpen,        setAuditOpen]        = useState(false)

  // Tracks post-convert state (so modal stays open with updated patient info)
  const [convertedCustNo,      setConvertedCustNo]      = useState<string | null>(null)
  const [convertedCustAccount, setConvertedCustAccount] = useState<string | null>(null)

  const isLocked  = appointment ? LOCKED_STATUSES.has(appointment.app_status) : false
  // After a successful convert the patient is no longer a lead
  const isLeads   = convertedCustNo ? false : (appointment ? appointment.cust_no.startsWith('L') : false)
  const targetStatuses = getTargetStatuses(isLeads)

  useEffect(() => {
    if (!open || !appointment) return
    setStatus(appointment.app_status)
    setCatatan(appointment.app_catatan || '')
    setDate(appointment.app_date || '')
    setTime(appointment.app_time?.slice(0, 5) || '')
    setDuration(appointment.app_duration || '60')
    setResourceId(appointment.app_resource || '')
    setConfirming(false)
    setConvertedCustNo(null)
    setConvertedCustAccount(null)
  }, [open, appointment])

  async function handleSave() {
    if (!appointment) return
    setConfirming(false)
    setSaving(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string; message?: string }>(API.updateStatus, {
        method: 'POST',
        body: toFormBody({
          app_number:      appointment.app_number,
          new_cabang:      appointment.app_cabang,
          new_status:      status,
          new_catatan:     catatan,
          new_date:        date,
          new_time:        time,
          new_duration:    duration,
          new_resource:    resourceId,
          new_pasien:      convertedCustNo ?? appointment.cust_no,
          client_datetime: clientDatetime(),
        }),
      })
      if (!res.success) throw new Error(res.msg ?? res.message ?? 'Gagal menyimpan')
      toast.success('Appointment berhasil diperbarui')
      onSaved()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setSaving(false)
    }
  }

  function handleStatusChange(newStatus: string) {
    setStatus(newStatus)
  }

  function handleUpdate() {
    if (!appointment) return
    if (status === 'Datang' && onDatang) {
      onDatang({
        ...appointment,
        cust_no:      convertedCustNo ?? appointment.cust_no,
        app_time:     time,
        app_date:     date,
        app_duration: duration,
        app_resource: resourceId,
        app_catatan:  catatan,
      })
      onClose()
      return
    }
    setConfirming(true)
  }

  if (!appointment) return null

  const selectedResource = resources.find((r) => r.user_id === resourceId)

  return (
    <>
      <Modal
        open={open}
        onClose={saving ? () => {} : onClose}
        title={isLocked ? 'Detail Appointment' : 'Edit Appointment'}
        subtitle={appointment.app_number}
        width={480}
        centered
        zoom={1}
        maxHeight="90vh"
        headerActions={<AuditIconButton onClick={() => setAuditOpen(true)} />}
        footer={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={saving ? undefined : onClose}
              disabled={saving}
            >
              Tutup
            </Button>
            {!isLocked && isLeads && (
              <Button
                variant="outline"
                onClick={() => setConvertOpen(true)}
                disabled={saving}
              >
                Convert to Customer
              </Button>
            )}
            {!isLocked && (
              <Button
                variant="primary"
                onClick={handleUpdate}
                disabled={saving}
                loading={saving}
              >
                Update
              </Button>
            )}
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-2" style={{ zoom: '90%' }}>

          {/* Read-only info section */}
          <div className="bg-gray-50 rounded-lg px-4 py-3 flex flex-col gap-1.5 border border-gray-100">
            <InfoRow label="No. Appointment" value={appointment.app_number} />
            <InfoRow label="Event"           value={appointment.event_name} />
            <InfoRow label="No HP"           value={appointment.cust_hp} />
            <InfoRow label="Cat. Permanen"   value={appointment.cust_keterangan} />
            {convertedCustAccount && (
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-xs text-green-700 bg-green-50 border border-green-200 rounded px-2 py-0.5 font-medium">
                  ✓ Converted → {convertedCustAccount}
                </span>
              </div>
            )}
          </div>

          {/* Divider */}
          <div className="h-px bg-gray-100 my-1" />

          {/* Editable fields */}
          <Row label="Status Baru">
            {isLocked ? (
              <input className={inputCls} value={status} disabled />
            ) : (
              <Select
                className={selectTriggerCls}
                value={status}
                options={targetStatuses.map((s) => ({ value: s, label: s }))}
                onChange={handleStatusChange}
                disabled={saving}
              />
            )}
          </Row>

          <Row label="Pasien">
            <input className={inputCls} value={appointment.cust_nama} disabled />
          </Row>

          <Row label="Catatan">
            <input
              className={inputCls}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              disabled={saving || isLocked}
              placeholder="Catatan..."
            />
          </Row>

          {/* Tanggal & Jam — readonly */}
          <div className="flex items-center gap-3 min-h-[34px]">
            <span className={labelCls}>Tanggal:</span>
            <div className="flex-1 min-w-0">
              <input
                type="date"
                className={inputCls}
                value={date}
                disabled
              />
            </div>
            <span className="flex-shrink-0 text-sm text-gray-500">Jam:</span>
            <div className="w-[110px] flex-shrink-0">
              <input
                className={inputCls}
                value={time}
                disabled
              />
            </div>
          </div>

          <div className="flex items-center gap-3 min-h-[34px]">
            <span className={labelCls}>Duration:</span>
            <div className="w-[150px]">
              <Select
                className={selectTriggerCls}
                value={duration}
                options={DURATION_OPTS}
                onChange={setDuration}
                disabled={saving || isLocked}
              />
            </div>
          </div>

          <Row label="Resource">
            {isLocked ? (
              <input className={inputCls} value={selectedResource?.user_nama || resourceId} disabled />
            ) : (
              <Select
                className={selectTriggerCls}
                value={resourceId}
                options={resources.map((r) => ({ value: r.user_id, label: r.user_nama }))}
                onChange={setResourceId}
                disabled={saving}
              />
            )}
          </Row>

          {/* Divider */}
          <div className="h-px bg-gray-100 my-1" />

          {/* Audit info */}
          <div className="flex flex-col gap-1.5">
            <InfoRow label="Created By" value={appointment.app_createdby} />
            <InfoRow label="Created at" value={(() => {
              const v = appointment.app_datecreated
              if (!v) return null
              const d = new Date(v)
              if (isNaN(d.getTime())) return v
              const dd = String(d.getDate()).padStart(2, '0')
              const mm = String(d.getMonth() + 1).padStart(2, '0')
              return `${dd}-${mm}-${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
            })()} />
            <InfoRow label="Updated By" value={appointment.app_updateby} />
            <InfoRow label="Updated at" value={(() => {
              const v = appointment.app_dateupdate
              if (!v) return null
              const d = new Date(v)
              if (isNaN(d.getTime())) return v
              const dd = String(d.getDate()).padStart(2, '0')
              const mm = String(d.getMonth() + 1).padStart(2, '0')
              return `${dd}-${mm}-${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
            })()} />
          </div>

          {isLocked && (
            <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded px-3 py-2 mt-1">
              Appointment dengan status <strong>{appointment.app_status}</strong> hanya dapat dilihat.
            </p>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={handleSave}
        title="Update Appointment?"
        message={
          <>
            Perbarui appointment <span className="font-semibold">{appointment.app_number}</span>
            {' '}({appointment.cust_nama})?
            {status !== appointment.app_status && (
              <><br /><span className="text-xs text-gray-500">Status: <strong>{appointment.app_status}</strong> → <strong>{status}</strong></span></>
            )}
          </>
        }
        confirmText="Ya, Update"
        cancelText="Batal"
        variant="primary"
        loading={saving}
      />

      {(isLeads || convertedCustNo === null) && appointment.cust_no.startsWith('L') && (
        <ConvertToCustomerModal
          open={convertOpen}
          onClose={() => setConvertOpen(false)}
          onSaved={(newCustNo, burCustaccount) => {
            setConvertOpen(false)
            setConvertedCustNo(newCustNo ?? null)
            setConvertedCustAccount(burCustaccount ?? newCustNo ?? null)
            toast.success(`Lead berhasil dikonversi ke customer${burCustaccount ? ` — Account: ${burCustaccount}` : newCustNo ? ` (${newCustNo})` : ''}`)
            onSaved()
          }}
          custNo={appointment.cust_no}
          cabangkode={appointment.app_cabang}
          appNumber={appointment.app_number}
          appCabang={appointment.app_cabang}
        />
      )}

      <AuditTrailModal
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        refLabel={appointment.app_number}
        endpoint={`${API.appointmentAuditTrail}?app_number=${encodeURIComponent(appointment.app_number)}`}
      />
    </>
  )
}
