import { useEffect, useState, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { ChevronDown, Check, Plus, Trash2, Star, Building2 } from 'lucide-react'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { AddonButton } from '@/components/ui/addon-button'
import { SelectSearch } from '@/components/ui/select-search'
import { useAllCabangList } from '@/components/ui/cabang-select'

export interface EditUserRow {
  user_id: string
  user_name: string
  user_nama: string
  user_aktif: string
  user_str?: string
  group_name?: string | null
  group_id?: string
}

interface Props {
  open: boolean
  onClose: () => void
  onSaved: () => void
  cabang?: string
  editRow?: EditUserRow | null
}

interface UserGroup {
  group_id: string
  group_name: string
}

/** Baris BU yang sudah tersimpan (mode edit) — dari api/usergroups/bu-list. */
interface BuApiRow {
  usergroupbu_id: string
  cabang_nama: string
  cabang_kode: string
  usergroupbu_default: string
}

/**
 * Satu baris Business Unit di panel kanan. Belum ada di DB sampai Simpan
 * ditekan, jadi identitasnya cabang_kode (bukan usergroupbu_id).
 */
interface BuDraft {
  cabang_kode: string
  cabang_nama: string
}

interface FormState {
  user_nameField: string
  user_namaField: string
  user_passwdField: string
  user_strField: string
  user_groups: string
  user_aktifField: string
}

const EMPTY: FormState = {
  user_nameField: '',
  user_namaField: '',
  user_passwdField: '',
  user_strField: '',
  user_groups: '',
  user_aktifField: 'Aktif',
}

const STATUS_OPTIONS = ['Aktif', 'Tidak Aktif']

function validate(f: FormState, isEdit: boolean): Record<string, string> {
  const e: Record<string, string> = {}
  if (!f.user_nameField.trim()) e.user_nameField = 'Username wajib diisi'
  if (!f.user_namaField.trim()) e.user_namaField = 'Nama wajib diisi'
  if (!isEdit && !f.user_passwdField.trim()) e.user_passwdField = 'Password wajib diisi'
  if (!f.user_aktifField) e.user_aktifField = 'Status wajib dipilih'
  return e
}

const inputBase = 'h-[38px] w-full rounded-md border bg-transparent px-3 py-2 text-sm text-gray-800 outline-none transition-colors'
const inputNorm = `${inputBase} border-[#E2E8F0] focus:border-brand-500`
const inputErr  = `${inputBase} border-red-400 bg-red-50/30 focus:border-red-500`
const iCls = (err?: string) => err ? inputErr : inputNorm
const lblCls = 'mb-1 block text-sm font-medium text-gray-700'
const reqDot = <span className="text-red-500 ml-0.5">*</span>

function Field({ label, required, error, children, hint }: { label: string; required?: boolean; error?: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label className={lblCls}>{label}{required && reqDot}</label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-gray-400">{hint}</p>}
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  )
}

interface SelectOpt { value: string; label: string }

function CustomSelect({ value, options, onChange, error, placeholder = '-- Pilih --', disabled }: {
  value: string; options: SelectOpt[]; onChange: (v: string) => void
  error?: string; placeholder?: string; disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onMd(e: MouseEvent) {
      if (ref.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [open])

  const selected = options.find((o) => o.value === value)
  const cls = disabled
    ? `${inputBase} border-[#E2E8F0] bg-gray-50 text-gray-400 cursor-not-allowed`
    : error ? inputErr : inputNorm

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => { if (!disabled) setOpen((o) => !o) }}
        disabled={disabled}
        className={`${cls} flex items-center justify-between gap-2 text-left`}
      >
        <span className="truncate text-gray-800">{selected?.label ?? <span className="text-gray-400">{placeholder}</span>}</span>
        <ChevronDown className={`w-4 h-4 flex-shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-[100] bg-white border border-[#E2E8F0] rounded-md shadow-xl overflow-y-auto"
          style={{ maxHeight: `${options.length * 36 + 8}px` }}
        >
          {options.length === 0
            ? <p className="px-3 py-3 text-center text-xs text-gray-400">Tidak ada data</p>
            : options.map((o) => (
              <button key={o.value} type="button"
                onClick={() => { onChange(o.value); setOpen(false) }}
                className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between hover:bg-brand-50 transition-colors ${o.value === value ? 'bg-brand-50/60 text-brand-700 font-medium' : 'text-gray-700'}`}
              >
                <span className="truncate">{o.label}</span>
                {o.value === value && <Check className="w-3.5 h-3.5 text-brand-600 flex-shrink-0" />}
              </button>
            ))
          }
        </div>
      )}
    </div>
  )
}

export default function AddUserModal({ open, onClose, onSaved, cabang = '', editRow = null }: Props) {
  const isEdit = !!editRow

  const [form, setForm]         = useState<FormState>(EMPTY)
  const [errors, setErrors]     = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving]     = useState(false)
  const [groups, setGroups]     = useState<UserGroup[]>([])

  // ── Business Unit (panel kanan) ──
  // Semua perubahan ditahan di state; baru dikirim ke server saat Simpan,
  // supaya user tidak perlu membuat user dulu sebelum bisa assign BU.
  const { allOptions } = useAllCabangList()
  const [buRows, setBuRows]           = useState<BuDraft[]>([])
  const [buDefault, setBuDefault]     = useState('')      // cabang_kode
  const [buPick, setBuPick]           = useState('')      // pilihan di SelectSearch
  const [buSelected, setBuSelected]   = useState<Set<string>>(new Set())
  const [buLoading, setBuLoading]     = useState(false)

  // Muat BU yang sudah tersimpan (mode edit) / kosongkan panel (mode add).
  useEffect(() => {
    if (!open) return
    setBuPick('')
    setBuSelected(new Set())

    if (!editRow) { setBuRows([]); setBuDefault(''); return }

    setBuLoading(true)
    apiFetch<{ success: boolean; results: BuApiRow[] }>(API.getUsergroupsBu, {
      method: 'POST',
      body: toFormBody({ user_id: editRow.user_id }),
    })
      .then((r) => {
        const rows = r.results ?? []
        setBuRows(rows.map((b) => ({ cabang_kode: b.cabang_kode, cabang_nama: b.cabang_nama })))
        setBuDefault(rows.find((b) => b.usergroupbu_default === 'Y')?.cabang_kode ?? '')
      })
      .catch(() => toast.error('Gagal memuat Business Unit user ini'))
      .finally(() => setBuLoading(false))
  }, [open, editRow])

  useEffect(() => {
    if (!open) return
    setErrors({})
    setConfirming(false)

    apiFetch<{ total: number; results: UserGroup[] }>(API.getUsergroupsList)
      .then((r) => {
        const list = r.results ?? []
        setGroups(list)

        if (editRow) {
          // Try to match group by name if group_id not provided
          const matchedGroup = editRow.group_id
            ? editRow.group_id
            : list.find((g) => g.group_name === editRow.group_name)?.group_id ?? ''
          setForm({
            user_nameField:  editRow.user_name,
            user_namaField:  editRow.user_nama,
            user_passwdField: '',
            user_strField:   editRow.user_str ?? '',
            user_groups:     matchedGroup,
            user_aktifField: editRow.user_aktif,
          })
        } else {
          setForm(EMPTY)
        }
      })
      .catch(() => {
        if (editRow) {
          setForm({
            user_nameField:  editRow.user_name,
            user_namaField:  editRow.user_nama,
            user_passwdField: '',
            user_strField:   editRow.user_str ?? '',
            user_groups:     editRow.group_id ?? '',
            user_aktifField: editRow.user_aktif,
          })
        } else {
          setForm(EMPTY)
        }
      })
  }, [open, editRow])

  const set = useCallback(<K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }))
    setErrors((e) => { const n = { ...e }; delete n[k as string]; return n })
  }, [])

  // ── BU: tambah / hapus / set default (semua lokal, belum ke server) ──
  function addBu() {
    if (!buPick) { toast.error('Pilih cabang terlebih dahulu'); return }

    // 'ALL' = tambahkan semua cabang sekaligus.
    const picks = buPick === 'ALL'
      ? allOptions.filter((c) => c.cabang_kode !== 'ALL')
      : allOptions.filter((c) => c.cabang_kode === buPick)

    setBuRows((prev) => {
      const have = new Set(prev.map((b) => b.cabang_kode))
      const fresh = picks
        .filter((c) => !have.has(c.cabang_kode))
        .map((c) => ({ cabang_kode: c.cabang_kode, cabang_nama: c.cabang_nama }))
      if (fresh.length === 0) { toast.error('Cabang sudah ada di daftar'); return prev }
      const next = [...prev, ...fresh]
      // Baris pertama otomatis jadi default supaya user tidak pernah tanpa default BU.
      setBuDefault((d) => d || next[0].cabang_kode)
      return next
    })
    setBuPick('')
  }

  function removeSelectedBu() {
    if (buSelected.size === 0) return
    setBuRows((prev) => {
      const next = prev.filter((b) => !buSelected.has(b.cabang_kode))
      // Default ikut terhapus → pindahkan ke baris pertama yang tersisa.
      setBuDefault((d) => (buSelected.has(d) ? (next[0]?.cabang_kode ?? '') : d))
      return next
    })
    setBuSelected(new Set())
  }

  function removeAllBu() {
    setBuRows([])
    setBuDefault('')
    setBuSelected(new Set())
  }

  function setDefaultBuLocal() {
    if (buSelected.size !== 1) return
    setBuDefault([...buSelected][0])
    setBuSelected(new Set())
  }

  function toggleBu(kode: string) {
    setBuSelected((s) => { const n = new Set(s); n.has(kode) ? n.delete(kode) : n.add(kode); return n })
  }

  const allBuChecked  = buRows.length > 0 && buRows.every((b) => buSelected.has(b.cabang_kode))
  const someBuChecked = buRows.some((b) => buSelected.has(b.cabang_kode))

  function toggleAllBu() {
    setBuSelected(allBuChecked ? new Set() : new Set(buRows.map((b) => b.cabang_kode)))
  }

  function handleSimpan() {
    const errs = validate(form, isEdit)
    if (Object.keys(errs).length > 0) {
      setErrors(errs)
      toast.error('Mohon lengkapi field yang wajib diisi')
      return
    }
    setConfirming(true)
  }

  async function handleConfirm() {
    setConfirming(false)
    setSaving(true)
    try {
      const body: Record<string, string> = {
        user_nameField:   form.user_nameField,
        user_namaField:   form.user_namaField,
        user_passwdField: form.user_passwdField,
        user_strField:    form.user_strField,
        user_groups:      form.user_groups,
        user_aktifField:  form.user_aktifField,
        cabang_kode:      cabang,
        // Assign BU sekalian: backend menyelaraskan usergroups_bu dengan daftar
        // ini di transaksi yang sama seperti penyimpanan user.
        bu_list:          JSON.stringify(buRows.map((b) => b.cabang_kode)),
        bu_default:       buDefault,
        client_datetime:  clientDatetime(),
      }
      if (isEdit) body.user_idField = editRow!.user_id

      const res = await apiFetch<{ success: boolean; msg?: string }>(API.createUser, {
        method: 'POST',
        body: toFormBody(body),
      })
      if (!res.success) {
        toast.error(res.msg ?? 'Gagal menyimpan data')
        return
      }
      toast.success(isEdit
        ? `User ${form.user_namaField} berhasil diupdate`
        : `User ${form.user_namaField} berhasil ditambahkan`
      )
      onSaved()
      onClose()
    } catch {
      toast.error('Tidak dapat terhubung ke server')
    } finally {
      setSaving(false)
    }
  }

  const groupOpts  = groups.map((g) => ({ value: g.group_id, label: g.group_name }))
  const statusOpts = STATUS_OPTIONS.map((v) => ({ value: v, label: v }))

  return (
    <>
      <Modal
        open={open}
        onClose={saving ? () => {} : onClose}
        title={isEdit ? `Edit User — ${editRow?.user_name}` : 'Add User'}
        width={980}
        centered
        zoom={1}
        maxHeight="90vh"
        footer={
          <div className="flex items-center gap-3">
            <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button variant="primary" onClick={handleSimpan} loading={saving}>Save and Close</Button>
          </div>
        }
      >
        <div className="px-6 py-5 flex gap-6 items-start" style={{ zoom: '90%' }}>

        {/* ══ KIRI: data user ══ */}
        <div className="w-[420px] flex-shrink-0 flex flex-col gap-4">

          {/* User Name + Password — satu baris */}
          <div className="grid grid-cols-2 gap-4">
            <Field label="User Name" required error={errors.user_nameField}>
              <input
                value={form.user_nameField}
                onChange={(e) => set('user_nameField', e.target.value)}
                className={isEdit ? `${iCls(errors.user_nameField)} !bg-amber-50 !border-amber-200 text-amber-800 cursor-not-allowed` : iCls(errors.user_nameField)}
                placeholder="Username untuk login"
                autoComplete="off"
                readOnly={isEdit}
              />
            </Field>
            <Field
              label="Password"
              required={!isEdit}
              error={errors.user_passwdField}
              hint={isEdit ? 'Kosongkan jika tidak diubah' : undefined}
            >
              <input
                type="password"
                value={form.user_passwdField}
                onChange={(e) => set('user_passwdField', e.target.value)}
                className={iCls(errors.user_passwdField)}
                placeholder={isEdit ? 'Kosongkan jika tidak diubah' : 'Password'}
                autoComplete="new-password"
              />
            </Field>
          </div>

          <Field label="User Nama" required error={errors.user_namaField}>
            <input
              value={form.user_namaField}
              onChange={(e) => set('user_namaField', e.target.value)}
              className={iCls(errors.user_namaField)}
              placeholder="Nama lengkap user"
            />
          </Field>

          <Field label="STR">
            <input
              value={form.user_strField}
              onChange={(e) => set('user_strField', e.target.value)}
              className={iCls()}
              placeholder="Nomor STR (opsional)"
            />
          </Field>

          {/* Group + Status — satu baris */}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Group" required error={errors.user_groups}>
              <CustomSelect
                value={form.user_groups}
                options={groupOpts}
                onChange={(v) => set('user_groups', v)}
                error={errors.user_groups}
                placeholder="-- Pilih Group --"
              />
            </Field>
            <Field label="Status" required error={errors.user_aktifField}>
              <CustomSelect
                value={form.user_aktifField}
                options={statusOpts}
                onChange={(v) => set('user_aktifField', v)}
              />
            </Field>
          </div>

        </div>

        {/* ══ KANAN: Assign Business Unit ══ */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="bg-[#4a5568] text-white text-sm font-semibold px-3 py-2 rounded-t">
            Assigned Business Unit
          </div>

          {/* Pilih cabang + Tambah */}
          <div className="border-x border-gray-300 bg-gray-50 px-3 py-2.5 flex items-end gap-2">
            <div className="flex-1 min-w-0">
              <label className="mb-1 block text-xs font-medium text-gray-600">Pilih Cabang</label>
              <SelectSearch
                value={buPick}
                options={allOptions.map((c) => ({
                  value: c.cabang_kode,
                  label: c.cabang_nama,
                  code: c.cabang_kode === 'ALL' ? undefined : c.cabang_kode,
                }))}
                onChange={setBuPick}
                placeholder="Pilih cabang..."
                searchPlaceholder="Cari cabang..."
                clearable={false}
              />
            </div>
            <Button
              variant="primary"
              icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
              onClick={addBu}
              disabled={!buPick}
            >
              Tambah
            </Button>
          </div>

          {/* Toolbar */}
          <div className="flex items-center gap-2 px-2 py-1.5 border-x border-t border-gray-300 bg-gray-50">
            <AddonButton
              onClick={removeSelectedBu}
              disabled={buSelected.size === 0}
              icon={<Trash2 className="w-3.5 h-3.5 text-red-500" strokeWidth={2} />}
            >
              Delete{buSelected.size > 0 ? ` (${buSelected.size})` : ''}
            </AddonButton>
            <div className="h-5 w-px bg-gray-300 mx-1" />
            <AddonButton
              onClick={removeAllBu}
              disabled={buRows.length === 0}
              icon={<Trash2 className="w-3.5 h-3.5 text-red-500" strokeWidth={2} />}
            >
              Delete All
            </AddonButton>
            <div className="h-5 w-px bg-gray-300 mx-1" />
            <AddonButton
              onClick={setDefaultBuLocal}
              disabled={buSelected.size !== 1}
              icon={<Star className="w-3.5 h-3.5 text-yellow-500" strokeWidth={2} />}
            >
              Set Default BU
            </AddonButton>
          </div>

          {/* Tabel BU — tabel biasa (bukan DataTable) karena datanya lokal & tanpa paging */}
          <div className="border border-gray-300 rounded-b overflow-auto" style={{ maxHeight: 300, minHeight: 200 }}>
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-gray-100 border-b border-gray-300">
                <tr>
                  <th className="w-9 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={allBuChecked}
                      ref={(el) => { if (el) el.indeterminate = someBuChecked && !allBuChecked }}
                      onChange={toggleAllBu}
                      className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
                    />
                  </th>
                  <th className="py-1.5 px-2 text-left font-medium text-gray-700">Cabang</th>
                  <th className="py-1.5 px-2 text-left font-medium text-gray-700 w-28">Kode</th>
                  <th className="py-1.5 px-2 text-center font-medium text-gray-700 w-20">Default</th>
                </tr>
              </thead>
              <tbody>
                {buLoading && (
                  <tr><td colSpan={4} className="py-6 text-center text-gray-400">Memuat Business Unit…</td></tr>
                )}
                {!buLoading && buRows.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-gray-400">
                      <Building2 className="w-6 h-6 mx-auto mb-1.5 text-gray-300" />
                      Belum ada Business Unit.<br />
                      <span className="text-xs">Pilih cabang di atas lalu klik Tambah.</span>
                    </td>
                  </tr>
                )}
                {!buLoading && buRows.map((b) => (
                  <tr
                    key={b.cabang_kode}
                    onClick={() => toggleBu(b.cabang_kode)}
                    className={cn(
                      'border-b border-gray-100 last:border-b-0 cursor-pointer transition-colors',
                      buSelected.has(b.cabang_kode) ? 'bg-blue-50' : 'hover:bg-gray-50'
                    )}
                  >
                    <td className="py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={buSelected.has(b.cabang_kode)}
                        onChange={() => toggleBu(b.cabang_kode)}
                        onClick={(e) => e.stopPropagation()}
                        className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
                      />
                    </td>
                    <td className="py-1.5 px-2 text-gray-700">{b.cabang_nama}</td>
                    <td className="py-1.5 px-2 text-gray-500">{b.cabang_kode}</td>
                    <td className="py-1.5 px-2 text-center">
                      {buDefault === b.cabang_kode && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-green-100 text-green-700">Y</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-1.5 text-xs text-gray-400">
            {buRows.length > 0
              ? buRows.length + ' cabang — tersimpan bersamaan saat tombol Save ditekan.'
              : 'Tanpa Business Unit, user tidak dapat memilih cabang saat login.'}
          </p>
        </div>

        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={handleConfirm}
        title={isEdit ? 'Simpan Perubahan?' : 'Simpan User Baru?'}
        message={
          <>
            {isEdit
              ? <>Perubahan data user <span className="font-semibold">{form.user_namaField || '—'}</span> akan disimpan.</>
              : <>User <span className="font-semibold">{form.user_namaField || '—'}</span> akan ditambahkan ke sistem.</>}
            <br />
            {buRows.length > 0
              ? <>Business Unit: <span className="font-semibold">{buRows.map((b) => b.cabang_nama).join(', ')}</span>
                  {buDefault && <> (default: <span className="font-semibold">{buRows.find((b) => b.cabang_kode === buDefault)?.cabang_nama ?? buDefault}</span>)</>}.</>
              : <span className="text-amber-600">Tanpa Business Unit — user tidak akan bisa memilih cabang saat login.</span>}
          </>
        }
        confirmText="Ya, Simpan"
        cancelText="Batal"
        variant="primary"
        loading={saving}
      />
    </>
  )
}
