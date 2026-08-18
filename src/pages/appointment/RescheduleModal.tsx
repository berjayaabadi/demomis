import { useState, useEffect } from 'react'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'

interface Resource {
  user_id: string
  user_name: string
  user_nama: string
}

interface Props {
  open: boolean
  onClose: () => void
  onConfirm: (data: { newDate: string; newTime: string; newResourceId: string; alasan: string }) => void
  appNumber: string
  custNama: string
  defaultDate: string
  resources: Resource[]
  loading?: boolean
}

const TIME_SLOTS: string[] = []
for (let h = 8; h <= 21; h++) {
  for (const m of [0, 30]) {
    TIME_SLOTS.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`)
  }
}

const inputCls = 'h-9 w-full rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors disabled:bg-gray-100 disabled:cursor-not-allowed'
// Local trigger sizing for the shared Select (keeps the compact h-9 look).
const selectTriggerCls = 'h-9 rounded border-gray-300 px-3'
const labelCls = 'w-[90px] flex-shrink-0 text-sm text-gray-500'

function Row({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
  return (
    <div className="flex items-start gap-3 min-h-[34px]">
      <span className={`${labelCls} pt-2`}>
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}:
      </span>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

export default function RescheduleModal({ open, onClose, onConfirm, appNumber, custNama, defaultDate, resources, loading = false }: Props) {
  const [newDate,       setNewDate]       = useState('')
  const [newTime,       setNewTime]       = useState('08:00')
  const [newResourceId, setNewResourceId] = useState('')
  const [alasan,        setAlasan]        = useState('')
  const [confirming,    setConfirming]    = useState(false)

  useEffect(() => {
    if (!open) return
    setNewDate(defaultDate)
    setNewTime('08:00')
    setNewResourceId(resources[0]?.user_id ?? '')
    setAlasan('')
    setConfirming(false)
  }, [open, defaultDate, resources])

  const canSave = newDate && newTime && newResourceId && alasan.trim()

  function handleSubmit() {
    if (!canSave) return
    setConfirming(true)
  }

  function handleConfirm() {
    setConfirming(false)
    onConfirm({ newDate, newTime, newResourceId, alasan: alasan.trim() })
  }

  const selectedResource = resources.find((r) => r.user_id === newResourceId)
  const timeOpts = TIME_SLOTS.map((t) => ({ value: t, label: t }))
  const resourceOpts = resources.map((r) => ({ value: r.user_id, label: r.user_nama }))

  return (
    <>
      <Modal
        open={open}
        onClose={loading ? () => {} : onClose}
        title="Jadwal Ulang Appointment"
        subtitle={`${appNumber} — ${custNama}`}
        width={420}
        centered
        zoom={1}
        maxHeight="90vh"
        footer={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={loading ? undefined : onClose}
              disabled={loading}
            >
              Batal
            </Button>
            <Button
              variant="primary"
              onClick={handleSubmit}
              disabled={loading || !canSave}
              loading={loading}
            >
              Simpan
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-2.5" style={{ zoom: '90%' }}>
          <Row label="Tanggal" required>
            <input
              type="date"
              className={inputCls}
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              disabled={loading}
            />
          </Row>

          <Row label="Jam" required>
            <Select
              className={selectTriggerCls}
              value={newTime}
              options={timeOpts}
              onChange={setNewTime}
              disabled={loading}
            />
          </Row>

          <Row label="Resource" required>
            <Select
              className={selectTriggerCls}
              value={newResourceId}
              options={resourceOpts}
              onChange={setNewResourceId}
              disabled={loading}
              placeholder="— Pilih Resource —"
            />
          </Row>

          <Row label="Alasan" required>
            <textarea
              className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors resize-none disabled:bg-gray-50"
              rows={3}
              placeholder="Tulis alasan jadwal ulang..."
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              disabled={loading}
            />
          </Row>

          {!canSave && (
            <p className="text-[11px] text-amber-600">* Semua field wajib diisi</p>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={handleConfirm}
        title="Jadwal Ulang Appointment?"
        message={
          <>
            Appointment <span className="font-semibold">{appNumber}</span> ({custNama}) akan dijadwal ulang ke{' '}
            <span className="font-semibold">{newDate} {newTime}</span> — {selectedResource?.user_nama}.
            <br />
            <span className="text-xs text-gray-500">
              Appointment asli tetap dengan status <span className="font-medium text-yellow-700">"Jadwal Ulang"</span>.
              Salinan baru dibuat dengan status <span className="font-medium text-blue-700">"Reservasi"</span>.
            </span>
          </>
        }
        confirmText="Ya, Jadwal Ulang"
        cancelText="Batal"
        variant="primary"
      />
    </>
  )
}
