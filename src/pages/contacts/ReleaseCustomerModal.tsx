import { useState } from 'react'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import SavingOverlay from '@/components/ui/saving-overlay'

interface Props {
  open: boolean
  onClose: () => void
  onReleased: () => void
  custNo: string
  custNama: string
}

const RELATION_OPTIONS = ['Customer', 'Karyawan']

export default function ReleaseCustomerModal({ open, onClose, onReleased, custNo, custNama }: Props) {
  const { user } = useAuth()
  const [relationshipType, setRelationshipType] = useState('Customer')
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savingMsg, setSavingMsg] = useState('')
  const [savingStatus, setSavingStatus] = useState<'saving' | 'success' | 'error'>('saving')

  function handleRelease() {
    setConfirming(true)
  }

  async function handleConfirm() {
    setConfirming(false)
    setSaving(true)
    setSavingStatus('saving')
    setSavingMsg(`Memproses release customer ${custNama}...`)

    try {
      const res = await apiFetch<{ success: boolean; message?: string }>(API.releaseCustomer, {
        method: 'POST',
        body: toFormBody({
          cust_no:          custNo,
          cabangkode:       user?.user_cabang ?? '',
          relationshiptype: relationshipType,
          client_datetime:  clientDatetime(),
        }),
      })

      if (!res.success) throw new Error(res.message ?? 'Gagal merelease customer')

      setSavingStatus('success')
      setSavingMsg(`Customer ${custNama} berhasil direlease`)
      await new Promise((r) => setTimeout(r, 1200))
      setSaving(false)
      onReleased()
      onClose()
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'
      setSavingStatus('error')
      setSavingMsg(msg)
      await new Promise((r) => setTimeout(r, 2000))
      setSaving(false)
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={saving ? () => {} : onClose}
        title="Release Customer"
        width={420}
        centered
        zoom={0.95}
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>
              Batal
            </Button>
            <Button variant="primary" onClick={handleRelease} disabled={saving}>
              Release
            </Button>
          </div>
        }
      >
        <div className="px-5 py-5 flex flex-col gap-4">
          <div className="rounded-lg bg-gray-50 border border-gray-200 px-4 py-3">
            <p className="text-[11px] text-gray-500 mb-0.5">Customer</p>
            <p className="text-sm font-semibold text-gray-800">{custNama}</p>
            <p className="text-xs text-gray-500 mt-0.5">{custNo}</p>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              Relationship Type <span className="text-red-500">*</span>
            </label>
            <Select
              value={relationshipType}
              options={RELATION_OPTIONS.map((o) => ({ value: o, label: o }))}
              onChange={setRelationshipType}
              disabled={saving}
              className="h-10 rounded-lg border-gray-300 px-3 text-gray-800"
            />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={handleConfirm}
        title="Release Customer?"
        message={
          <>
            Customer <span className="font-semibold">{custNama}</span> akan direlease ke cabang ini
            sebagai <span className="font-semibold">{relationshipType}</span>.
          </>
        }
        confirmText="Ya, Release"
        cancelText="Batal"
        variant="primary"
      />

      <SavingOverlay open={saving} message={savingMsg} status={savingStatus} />
    </>
  )
}
