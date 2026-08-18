import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'

interface OptionItem { value: string; label: string }

interface Props {
  open: boolean
  onClose: () => void
  /** Called with the new lead's cust_no and display name on success */
  onCreated: (custNo: string, nama: string) => void
  cabangkode?: string
  /** Pre-filled source / channel / campaign from parent form */
  defaultSource?: string
  defaultChannel?: string
  defaultCampaign?: string
}

const inputCls = 'h-9 w-full rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors disabled:bg-gray-100 disabled:cursor-not-allowed'
const selectTriggerCls = 'h-9 rounded border-gray-300 px-3'
const labelCls = 'w-[110px] flex-shrink-0 text-sm text-gray-600'

function Row({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
  return (
    <div className="flex items-center gap-3 min-h-[36px]">
      <span className={labelCls}>
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}:
      </span>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

function SectionBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border border-blue-400 rounded px-4 pb-3 pt-0 flex flex-col gap-2">
      <legend className="px-1.5 text-[11px] font-bold text-blue-600 uppercase tracking-wide">
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

export default function NewLeadModal({
  open, onClose, onCreated,
  cabangkode, defaultSource, defaultChannel, defaultCampaign,
}: Props) {
  const [nama,        setNama]        = useState('')
  const [source,      setSource]      = useState('')
  const [channel,     setChannel]     = useState('')
  const [campaign,    setCampaign]    = useState('')
  const [hp,          setHp]          = useState('')
  const [noIdentitas, setNoIdentitas] = useState('')
  const [instagram,   setInstagram]   = useState('')
  const [email,       setEmail]       = useState('')

  const [sourceOpts,  setSourceOpts]  = useState<OptionItem[]>([])
  const [channelOpts, setChannelOpts] = useState<OptionItem[]>([])
  const [campaignOpts,setCampaignOpts]= useState<OptionItem[]>([])

  const [confirming, setConfirming] = useState(false)
  const [saving,     setSaving]     = useState(false)

  // Reset + pre-fill on open
  useEffect(() => {
    if (!open) return
    setNama('')
    setHp('')
    setNoIdentitas('')
    setInstagram('')
    setEmail('')
    setSource(defaultSource || '')
    setChannel(defaultChannel || '')
    setCampaign(defaultCampaign || '')
    setConfirming(false)
    setSaving(false)
  }, [open, defaultSource, defaultChannel, defaultCampaign])

  // Load dropdowns on open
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
        { value: '', label: 'Regular' },
        ...(r.results?.map((x) => ({ value: x.event_id, label: x.event_name })) ?? []),
      ]))
      .catch(() => { setCampaignOpts([{ value: '', label: 'Regular' }]) })
  }, [open])

  const hasOneIdentitas = hp.trim() || noIdentitas.trim() || instagram.trim() || email.trim()
  const canSave = nama.trim() && channel.trim() && hasOneIdentitas

  async function handleSave() {
    setConfirming(false)
    setSaving(true)

    const body: Record<string, string> = {
      lead_nama:            nama.trim(),
      lead_source:          source,
      lead_source_display:  source,
      lead_channel:         channel,
      lead_channel_display: channel,
      lead_campaign:        campaign,
      lead_hp:              hp.trim(),
      lead_no_identitas:    noIdentitas.trim(),
      lead_instagram:       instagram.trim(),
      lead_email:           email.trim(),
      cabang:               cabangkode || '',
      client_datetime:      clientDatetime(),
    }

    const savePromise = apiFetch<{ success: boolean; msg?: string; cust_no?: string }>(
      API.createNewLead, {
        method: 'POST',
        body: toFormBody(body),
      }
    ).then((res) => {
      if (!res.success) throw new Error(res.msg ?? 'Gagal menyimpan lead')
      return res
    })

    toast.promise(savePromise, {
      loading: 'Menyimpan lead baru...',
      success: 'Lead berhasil disimpan',
      error: (e: unknown) => e instanceof Error ? e.message : 'Tidak dapat terhubung ke server',
    })

    try {
      const res = await savePromise
      onCreated(res.cust_no ?? '', nama.trim())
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
        title="Pasien Baru (Lead)"
        width={480}
        centered
        zoom={1}
        maxHeight="90vh"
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
              onClick={() => setConfirming(true)}
              disabled={saving || !canSave}
              loading={saving}
            >
              Simpan dan Pilih Lead
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-2.5" style={{ zoom: '90%' }}>
          {/* Source */}
          <Row label="Source">
            <Select
              className={selectTriggerCls}
              value={source}
              options={sourceOpts}
              onChange={setSource}
              disabled={saving}
              placeholder="— Pilih Source —"
            />
          </Row>

          {/* Channel */}
          <Row label="Channel" required>
            <Select
              className={selectTriggerCls}
              value={channel}
              options={channelOpts}
              onChange={setChannel}
              disabled={saving}
              placeholder="— Pilih Channel —"
            />
          </Row>

          {/* Campaign */}
          <Row label="Campaign">
            <Select
              className={selectTriggerCls}
              value={campaign}
              options={campaignOpts}
              onChange={setCampaign}
              disabled={saving}
            />
          </Row>

          {/* Nama */}
          <Row label="Nama" required>
            <input
              className={inputCls}
              placeholder="Nama lengkap pasien"
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              disabled={saving}
            />
          </Row>

          {/* Wajib Diisi Salah Satu */}
          <SectionBox title="Wajib Diisi Salah Satu">
            <Row label="No HP">
              <input
                className={inputCls}
                placeholder="Nomor HP"
                value={hp}
                onChange={(e) => setHp(e.target.value)}
                disabled={saving}
              />
            </Row>
            <Row label="No Identitas">
              <input
                className={inputCls}
                placeholder="No KTP / Identitas"
                value={noIdentitas}
                onChange={(e) => setNoIdentitas(e.target.value)}
                disabled={saving}
              />
            </Row>
            <Row label="Instagram">
              <input
                className={inputCls}
                placeholder="@username"
                value={instagram}
                onChange={(e) => setInstagram(e.target.value)}
                disabled={saving}
              />
            </Row>
            <Row label="Email">
              <input
                className={inputCls}
                placeholder="email@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={saving}
              />
            </Row>
          </SectionBox>

          {!hasOneIdentitas && (
            <p className="text-xs text-amber-600">* Minimal satu identitas harus diisi (No HP / No Identitas / Instagram / Email)</p>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={handleSave}
        title="Simpan dan Pilih Lead?"
        message={
          <>
            Lead baru <span className="font-semibold">{nama}</span> akan disimpan dan dipilih sebagai pasien untuk appointment ini.
          </>
        }
        confirmText="Ya, Simpan"
        cancelText="Batal"
        variant="primary"
      />
    </>
  )
}
