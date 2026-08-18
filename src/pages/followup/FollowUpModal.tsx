import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import { Button } from '@/components/ui/button'

interface Props {
  open: boolean
  onClose: () => void
  onSaved: () => void
  fuId: string
  custNama: string
}

const labelCls = 'w-[130px] flex-shrink-0 text-sm text-gray-600'

function Row({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
  return (
    <div className="flex items-start gap-3 min-h-[36px]">
      <span className={`${labelCls} pt-2`}>
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}:
      </span>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

export default function FollowUpModal({ open, onClose, onSaved, fuId, custNama }: Props) {
  const [note,       setNote]       = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saving,     setSaving]     = useState(false)

  useEffect(() => {
    if (!open) return
    setNote(''); setConfirming(false); setSaving(false)
  }, [open])

  const canSave = note.trim()

  async function handleSave() {
    setConfirming(false)
    setSaving(true)

    const savePromise = apiFetch<{ success: boolean; msg?: string }>(API.fulistUpdateFollowup, {
      method: 'POST',
      body: toFormBody({
        fu_id:           fuId,
        fu_status:       'Contacted',
        fu_notes:        note.trim(),
        client_datetime: clientDatetime(),
      }),
    }).then((res) => {
      if (!res.success) throw new Error(res.msg ?? 'Gagal menyimpan follow up')
      return res
    })

    toast.promise(savePromise, {
      loading: 'Menyimpan follow up...',
      success: 'Follow up berhasil disimpan',
      error: (e: unknown) => e instanceof Error ? e.message : 'Tidak dapat terhubung ke server',
    })

    try {
      await savePromise
      onSaved()
      onClose()
    } catch {
      // shown by toast
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={saving ? () => {} : onClose}
        title="Follow Up"
        subtitle={custNama}
        width={460}
        centered
        zoom={1}
        maxHeight="90vh"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setConfirming(true)} disabled={!canSave} loading={saving}>
              Save
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3" style={{ zoom: '90%' }}>
          <Row label="Note" required>
            <textarea
              className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors disabled:bg-gray-100 resize-none"
              rows={4}
              placeholder="Catatan follow up..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={saving}
            />
          </Row>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={handleSave}
        title="Simpan Follow Up?"
        message={<>Follow up untuk <span className="font-semibold">{custNama}</span> akan disimpan.</>}
        confirmText="Ya, Simpan"
        cancelText="Batal"
        variant="primary"
      />
    </>
  )
}
