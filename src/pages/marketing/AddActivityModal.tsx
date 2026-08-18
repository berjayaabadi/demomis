import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Select } from '@/components/ui/select'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { Button } from '@/components/ui/button'

interface Props {
  open: boolean
  onClose: () => void
  onSaved: () => void
  leadId: string
  cabang: string
  leadNama: string
}

const STATUS_OPTIONS = ['Contacted', 'Cancel', 'Not Interested']

const selectTriggerCls = 'h-9 rounded border border-gray-300 px-3 text-sm text-gray-800'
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

export default function AddActivityModal({ open, onClose, onSaved, leadId, cabang, leadNama }: Props) {
  const [status,        setStatus]        = useState('Contacted')
  const [questionGroup, setQuestionGroup] = useState('')
  const [note,          setNote]          = useState('')

  const [groupOpts, setGroupOpts] = useState<{ leadf_id: string; leadf_name: string }[]>([])
  const [confirming, setConfirming] = useState(false)
  const [saving,     setSaving]     = useState(false)

  const isContacted = status === 'Contacted'

  useEffect(() => {
    if (!open) return
    setStatus('Contacted'); setQuestionGroup(''); setNote('')
    setConfirming(false); setSaving(false)
  }, [open])

  // Reset question group when status changes away from Contacted
  useEffect(() => {
    if (!isContacted) setQuestionGroup('')
  }, [isContacted])

  useEffect(() => {
    if (!open) return
    apiFetch<{ success: boolean; results: { leadf_id: string; leadf_name: string }[] }>(API.leadsFunnellingList)
      .then((r) => setGroupOpts(r.results ?? []))
      .catch(() => {})
  }, [open])

  const canSave = status.trim() && note.trim() && (!isContacted || questionGroup.trim())

  function buildNote() {
    if (isContacted) {
      return `Status : ${status} | Question Group : ${questionGroup} | Note : ${note.trim()}`
    }
    return `Status : ${status} | Note : ${note.trim()}`
  }

  async function handleSave() {
    setConfirming(false)
    setSaving(true)

    const composedNote = buildNote()

    const savePromise = apiFetch<{ success: boolean; msg?: string }>(API.leadsActivityCreate, {
      method: 'POST',
      body: toFormBody({
        lead_id: leadId,
        cabang,
        activitylead_status:  status,
        activity_pertanyaan:  questionGroup,
        activity_note:        composedNote,
      }),
    }).then((res) => {
      if (!res.success) throw new Error(res.msg ?? 'Gagal menyimpan activity')
      return res
    })

    toast.promise(savePromise, {
      loading: 'Menyimpan activity...',
      success: 'Activity berhasil disimpan',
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
        title="Add Activity"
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
          <Row label="Status" required>
            <Select
              className={selectTriggerCls}
              value={status}
              options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
              onChange={setStatus}
              disabled={saving}
            />
          </Row>
          {isContacted && (
            <Row label="Question Group" required>
              <Select
                className={selectTriggerCls}
                value={questionGroup}
                options={groupOpts.map((g) => ({ value: g.leadf_name, label: g.leadf_name }))}
                onChange={setQuestionGroup}
                disabled={saving}
                placeholder="— Pilih Question Group —"
              />
            </Row>
          )}
          <Row label="Note" required>
            <textarea
              className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors disabled:bg-gray-100 resize-none"
              rows={4}
              placeholder="Catatan activity..."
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
        title="Simpan Activity?"
        message={<>Activity untuk <span className="font-semibold">{leadNama}</span> akan disimpan dengan status <span className="font-semibold">{status}</span>.</>}
        confirmText="Ya, Simpan"
        cancelText="Batal"
        variant="primary"
      />
    </>
  )
}
