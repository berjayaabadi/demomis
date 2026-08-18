import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Select } from '@/components/ui/select'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { Button } from '@/components/ui/button'

interface OptionItem { value: string; label: string }

interface Props {
  open: boolean
  onClose: () => void
  onCreated: (custNo: string) => void
  lgroupId: string
  cabang: string
}

const inputCls = 'h-9 w-full rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors disabled:bg-gray-100 disabled:cursor-not-allowed'
const selectTriggerCls = 'h-9 rounded border border-gray-300 px-3 text-sm text-gray-800'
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

export default function AddLeadModal({ open, onClose, onCreated, lgroupId, cabang }: Props) {
  const [nama,        setNama]        = useState('')
  const [source,      setSource]      = useState('')
  const [channel,     setChannel]     = useState('')
  const [campaign,    setCampaign]    = useState('')
  const [hp,          setHp]          = useState('')
  const [noIdentitas, setNoIdentitas] = useState('')
  const [instagram,   setInstagram]   = useState('')
  const [email,       setEmail]       = useState('')
  const [groupId,     setGroupId]     = useState('')

  const [sourceOpts,   setSourceOpts]   = useState<OptionItem[]>([])
  const [channelOpts,  setChannelOpts]  = useState<OptionItem[]>([])
  const [campaignOpts, setCampaignOpts] = useState<OptionItem[]>([])
  const [groupOpts,    setGroupOpts]    = useState<OptionItem[]>([])

  const [confirming, setConfirming] = useState(false)
  const [saving,     setSaving]     = useState(false)

  // When lgroupId is not provided (opened from All Leads toolbar), let user pick a group
  const needGroupPick = !lgroupId

  useEffect(() => {
    if (!open) return
    setNama(''); setSource(''); setChannel(''); setCampaign('')
    setHp(''); setNoIdentitas(''); setInstagram(''); setEmail(''); setGroupId('')
    setConfirming(false); setSaving(false)
  }, [open])

  // Load lead groups when picking a group is needed
  useEffect(() => {
    if (!open || !needGroupPick || !cabang) return
    apiFetch<{ success: boolean; results: { lgroup_id: string; lgroup_name: string }[] }>(
      API.leadsGroupList, { method: 'POST', body: toFormBody({ cabang }) }
    )
      .then((r) => setGroupOpts(r.results?.map((g) => ({ value: String(g.lgroup_id), label: g.lgroup_name })) ?? []))
      .catch(() => setGroupOpts([]))
  }, [open, needGroupPick, cabang])

  useEffect(() => {
    if (!open) return
    apiFetch<{ success: boolean; results: { value: string }[] }>(API.getAppSource)
      .then((r) => {
        const opts = r.results?.map((x) => ({ value: x.value, label: x.value })) ?? []
        setSourceOpts(opts)
        setSource(opts.some((o) => o.value === 'Billboard') ? 'Billboard' : (opts[0]?.value ?? ''))
      })
      .catch(() => {})
    apiFetch<{ success: boolean; results: { value: string }[] }>(API.getAppChannel)
      .then((r) => {
        const opts = r.results?.map((x) => ({ value: x.value, label: x.value })) ?? []
        setChannelOpts(opts)
        setChannel(opts.some((o) => o.value === 'Whatsapp') ? 'Whatsapp' : (opts[0]?.value ?? ''))
      })
      .catch(() => {})
    apiFetch<{ success: boolean; results: { event_name: string; event_id: string }[] }>(
      API.eventListActive, { method: 'POST', body: toFormBody({ cabang }) }
    )
      .then((r) => setCampaignOpts([
        { value: '', label: 'Regular' },
        ...(r.results?.filter((x) => x.event_id !== '0').map((x) => ({ value: x.event_id, label: x.event_name })) ?? []),
      ]))
      .catch(() => { setCampaignOpts([{ value: '', label: 'Regular' }]) })
  }, [open, cabang])

  const hasOneIdentitas = hp.trim() || noIdentitas.trim() || instagram.trim() || email.trim()
  const effectiveGroup = needGroupPick ? groupId : lgroupId
  const canSave = nama.trim() && hasOneIdentitas && (!needGroupPick || groupId)

  async function handleSave() {
    setConfirming(false)
    setSaving(true)

    const savePromise = apiFetch<{ success: boolean; msg?: string; cust_no?: string }>(API.leadsCreate, {
      method: 'POST',
      body: toFormBody({
        lead_name:            nama.trim(),
        alllead_source:       source,
        alllead_channel:      channel,
        alllead_event_id:     campaign,
        alllead_hp:           hp.trim(),
        alllead_no_identitas: noIdentitas.trim(),
        alllead_instagram:    instagram.trim(),
        alllead_email:        email.trim(),
        cabang,
        lead_group:           effectiveGroup,
      }),
    }).then((res) => {
      if (!res.success) throw new Error(res.msg ?? 'Gagal menyimpan lead')
      return res
    })

    toast.promise(savePromise, {
      loading: 'Menyimpan lead...',
      success: 'Lead berhasil ditambahkan',
      error: (e: unknown) => e instanceof Error ? e.message : 'Tidak dapat terhubung ke server',
    })

    try {
      const res = await savePromise
      onCreated(res.cust_no ?? '')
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
        title="Tambah Lead"
        width={480}
        centered
        zoom={1}
        maxHeight="90vh"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>
              Tutup
            </Button>
            <Button variant="primary" onClick={() => setConfirming(true)} disabled={!canSave} loading={saving}>
              Simpan Lead
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-2.5" style={{ zoom: '90%' }}>
          {needGroupPick && (
            <Row label="Lead Group" required>
              <Select className={selectTriggerCls} value={groupId} options={groupOpts} onChange={setGroupId} disabled={saving} placeholder="— Pilih Group —" />
            </Row>
          )}
          <Row label="Source">
            <Select className={selectTriggerCls} value={source} options={sourceOpts} onChange={setSource} disabled={saving} placeholder="— Pilih Source —" />
          </Row>
          <Row label="Channel">
            <Select className={selectTriggerCls} value={channel} options={channelOpts} onChange={setChannel} disabled={saving} placeholder="— Pilih Channel —" />
          </Row>
          <Row label="Campaign">
            <Select className={selectTriggerCls} value={campaign} options={campaignOpts} onChange={setCampaign} disabled={saving} />
          </Row>
          <Row label="Nama" required>
            <input
              className={inputCls}
              placeholder="Nama lengkap"
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              disabled={saving}
            />
          </Row>

          <SectionBox title="Wajib Diisi Salah Satu">
            <Row label="No HP">
              <input className={inputCls} placeholder="Nomor HP" value={hp} onChange={(e) => setHp(e.target.value)} disabled={saving} />
            </Row>
            <Row label="No Identitas">
              <input className={inputCls} placeholder="No KTP / Identitas" value={noIdentitas} onChange={(e) => setNoIdentitas(e.target.value)} disabled={saving} />
            </Row>
            <Row label="Instagram">
              <input className={inputCls} placeholder="@username" value={instagram} onChange={(e) => setInstagram(e.target.value)} disabled={saving} />
            </Row>
            <Row label="Email">
              <input className={inputCls} placeholder="email@example.com" value={email} onChange={(e) => setEmail(e.target.value)} disabled={saving} />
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
        title="Simpan Lead Baru?"
        message={<>Lead <span className="font-semibold">{nama}</span> akan ditambahkan ke group ini.</>}
        confirmText="Ya, Simpan"
        cancelText="Batal"
        variant="primary"
      />
    </>
  )
}
