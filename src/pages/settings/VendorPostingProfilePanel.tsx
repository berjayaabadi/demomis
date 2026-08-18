import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2, RefreshCw } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { Toolbar, ToolbarGhostButton, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SmallSelect, type SmallSelectOption } from '@/components/ui/small-select'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { cn } from '@/lib/utils'
import { usePermissions } from '@/context/PermissionContext'

// Panel ini hidup di Settings > Vendor — hak akses menumpang menu Vendor
// Posting Profile yang sudah dikonfigurasi di menus_new/permissions_new.
const MENU_LINK = 'finance/vendor-posting-profile'

// ── Types ────────────────────────────────────────────────────────────────────

interface ProfileRow {
  profile_id:    string
  profile_kode:  string
  profile_nama:  string
  profile_aktif: string
}

interface DetailRow {
  detail_id:         string
  profile_id:        string
  account_code:      'Table' | 'Group' | 'All'
  supplier_id:        string | null
  vendor_group_id:    string | null
  akun_kode_summary:  string
  supplier_nama?:      string | null
  supplier_kode?:      string | null
  group_nama?:          string | null
  group_kode?:          string | null
  akun_nama?:           string | null
}

const ACCOUNT_CODE_OPTS: SmallSelectOption[] = [
  { value: 'Table', label: 'Table' },
  { value: 'Group', label: 'Group' },
  { value: 'All',   label: 'All' },
]

const EMPTY_PROFILE = { profile_id: '', profile_kode: '', profile_nama: '', profile_aktif: 'Aktif' }

function accountRefLabel(row: DetailRow): string {
  if (row.account_code === 'Table') return row.supplier_kode ? `${row.supplier_kode} - ${row.supplier_nama ?? ''}` : (row.supplier_nama ?? '')
  if (row.account_code === 'Group') return row.group_kode ? `${row.group_kode} - ${row.group_nama ?? ''}` : (row.group_nama ?? '')
  return '—'
}

export default function VendorPostingProfilePanel() {
  const { canDo } = usePermissions()
  const canCreate = canDo(MENU_LINK, 'C')
  const canUpdate = canDo(MENU_LINK, 'U')
  const canDelete = canDo(MENU_LINK, 'D')

  const [profiles, setProfiles]           = useState<ProfileRow[]>([])
  const [profilesLoading, setProfilesLoading] = useState(false)
  const [profileSearch, setProfileSearch] = useState('')
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null)

  const [profileFormOpen, setProfileFormOpen] = useState(false)
  const [profileForm, setProfileForm]         = useState(EMPTY_PROFILE)
  const [profileSaving, setProfileSaving]     = useState(false)

  const [deleteProfileConfirm, setDeleteProfileConfirm] = useState(false)
  const [deletingProfile, setDeletingProfile]           = useState(false)

  const [details, setDetails]           = useState<DetailRow[]>([])
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [selectedDetailId, setSelectedDetailId] = useState<string | null>(null)

  const [detailForm, setDetailForm] = useState<{
    detail_id: string
    account_code: 'Table' | 'Group' | 'All'
    supplier_id: string
    vendor_group_id: string
    akun_kode_summary: string
  } | null>(null)
  const [detailSaving, setDetailSaving] = useState(false)

  const [deleteDetailConfirm, setDeleteDetailConfirm] = useState(false)
  const [deletingDetail, setDeletingDetail]           = useState(false)

  const [supplierOpts, setSupplierOpts] = useState<SelectSearchOption[]>([])
  const [groupOpts, setGroupOpts]       = useState<SelectSearchOption[]>([])
  const [akunOpts, setAkunOpts]         = useState<SelectSearchOption[]>([])

  const selectedProfile = profiles.find((p) => p.profile_id === selectedProfileId) ?? null

  // ── Load profile list ────────────────────────────────────────────────────
  const fetchProfiles = useCallback(async (q: string) => {
    setProfilesLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: ProfileRow[] }>(API.vendorPostingProfileList, {
        method: 'POST',
        body: toFormBody(q ? { query: q } : {}),
      })
      if (r.success) {
        setProfiles(r.results ?? [])
        setSelectedProfileId((prev) => {
          if (prev && r.results.some((p) => p.profile_id === prev)) return prev
          return r.results[0]?.profile_id ?? null
        })
      }
    } catch {
      toast.error('Gagal memuat daftar posting profile.')
    } finally {
      setProfilesLoading(false)
    }
  }, [])

  useEffect(() => { fetchProfiles(profileSearch) }, [fetchProfiles, profileSearch])

  // ── Load vendor group dropdown once ──────────────────────────────────────
  useEffect(() => {
    apiFetch<{ success: boolean; results: { value: string; label: string; group_kode: string }[] }>(API.vendorGroupDropdown)
      .then((r) => {
        if (r.success) setGroupOpts(r.results.map((g) => ({ value: g.value, label: g.label, code: g.group_kode })))
      })
      .catch(() => {})
  }, [])

  // ── Load detail rows when profile selection changes ─────────────────────
  const fetchDetails = useCallback(async (profileId: string | null) => {
    if (!profileId) { setDetails([]); return }
    setDetailsLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: DetailRow[] }>(`${API.vendorPostingProfileDetail}?profile_id=${profileId}`)
      if (r.success) setDetails(r.results ?? [])
    } catch {
      toast.error('Gagal memuat baris Setup.')
    } finally {
      setDetailsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchDetails(selectedProfileId)
    setSelectedDetailId(null)
    setDetailForm(null)
  }, [selectedProfileId, fetchDetails])

  // ── Supplier / akun search (server-side, debounced by SelectSearch) ─────
  async function searchSupplier(query: string) {
    try {
      const r = await apiFetch<{ success: boolean; results: { value: string; label: string; supplier_kode: string }[] }>(
        `${API.vendorPostingProfileSupplierSearch}?query=${encodeURIComponent(query)}`,
      )
      if (r.success) setSupplierOpts(r.results.map((s) => ({ value: s.value, label: s.label, code: s.supplier_kode })))
    } catch { /* ignore */ }
  }

  async function searchAkun(query: string) {
    try {
      const r = await apiFetch<{ success: boolean; results: { value: string; label: string; akun_kode: string }[] }>(
        `${API.vendorPostingProfileAkunSearch}?query=${encodeURIComponent(query)}`,
      )
      if (r.success) setAkunOpts(r.results.map((a) => ({ value: a.value, label: a.label, code: a.akun_kode })))
    } catch { /* ignore */ }
  }

  useEffect(() => { searchSupplier(''); searchAkun('') }, [])

  // ── Profile CRUD ──────────────────────────────────────────────────────────
  function openAddProfile() {
    setProfileForm(EMPTY_PROFILE)
    setProfileFormOpen(true)
  }

  function openEditProfile(row: ProfileRow) {
    setProfileForm({ profile_id: row.profile_id, profile_kode: row.profile_kode, profile_nama: row.profile_nama, profile_aktif: row.profile_aktif })
    setProfileFormOpen(true)
  }

  async function saveProfile() {
    if (!profileForm.profile_kode.trim()) { toast.error('Posting profile wajib diisi.'); return }
    if (!profileForm.profile_nama.trim()) { toast.error('Description wajib diisi.'); return }
    setProfileSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; profile_id?: number }>(API.vendorPostingProfileSave, {
        method: 'POST',
        body: toFormBody(profileForm),
      })
      if (r.success) {
        toast.success(r.message)
        setProfileFormOpen(false)
        await fetchProfiles(profileSearch)
        if (r.profile_id) setSelectedProfileId(String(r.profile_id))
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menyimpan posting profile.')
    } finally {
      setProfileSaving(false)
    }
  }

  async function deleteProfile() {
    if (!selectedProfileId) return
    setDeletingProfile(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.vendorPostingProfileDelete, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify([selectedProfileId]) }),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedProfileId(null)
        fetchProfiles(profileSearch)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menghapus posting profile.')
    } finally {
      setDeletingProfile(false)
      setDeleteProfileConfirm(false)
    }
  }

  // ── Detail (Setup grid) CRUD ─────────────────────────────────────────────
  function addDetailRow() {
    if (!selectedProfileId) return
    setSelectedDetailId(null)
    setDetailForm({ detail_id: '', account_code: 'Table', supplier_id: '', vendor_group_id: '', akun_kode_summary: '' })
  }

  function selectDetailRow(row: DetailRow) {
    setSelectedDetailId(row.detail_id)
    // Baris tersimpan bisa menunjuk akun/vendor di luar 20 hasil pencarian
    // default. Suntikkan opsinya dari data baris supaya trigger menampilkan
    // nilai tersimpan, bukan placeholder (terbaca seolah gagal tersimpan).
    if (row.akun_kode_summary) {
      setAkunOpts((prev) => prev.some((o) => o.value === row.akun_kode_summary) ? prev : [
        { value: row.akun_kode_summary, label: row.akun_nama ?? row.akun_kode_summary, code: row.akun_kode_summary },
        ...prev,
      ])
    }
    if (row.supplier_id) {
      setSupplierOpts((prev) => prev.some((o) => o.value === row.supplier_id) ? prev : [
        { value: row.supplier_id!, label: row.supplier_nama ?? '', code: row.supplier_kode ?? undefined },
        ...prev,
      ])
    }
    setDetailForm({
      detail_id: row.detail_id,
      account_code: row.account_code,
      supplier_id: row.supplier_id ?? '',
      vendor_group_id: row.vendor_group_id ?? '',
      akun_kode_summary: row.akun_kode_summary,
    })
  }

  async function saveDetail() {
    if (!detailForm || !selectedProfileId) return
    if (detailForm.account_code === 'Table' && !detailForm.supplier_id) { toast.error('Pilih vendor (Table) terlebih dahulu.'); return }
    if (detailForm.account_code === 'Group' && !detailForm.vendor_group_id) { toast.error('Pilih vendor group terlebih dahulu.'); return }
    if (!detailForm.akun_kode_summary) { toast.error('Summary account wajib dipilih.'); return }

    setDetailSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.vendorPostingProfileDetailSave, {
        method: 'POST',
        body: toFormBody({
          detail_id: detailForm.detail_id,
          profile_id: selectedProfileId,
          account_code: detailForm.account_code,
          supplier_id: detailForm.account_code === 'Table' ? detailForm.supplier_id : '',
          vendor_group_id: detailForm.account_code === 'Group' ? detailForm.vendor_group_id : '',
          akun_kode_summary: detailForm.akun_kode_summary,
        }),
      })
      if (r.success) {
        toast.success(r.message)
        await fetchDetails(selectedProfileId)
        setSelectedDetailId(null)
        setDetailForm(null)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menyimpan baris Setup.')
    } finally {
      setDetailSaving(false)
    }
  }

  async function deleteDetail() {
    if (!selectedDetailId) return
    setDeletingDetail(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.vendorPostingProfileDetailDelete, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify([selectedDetailId]) }),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedDetailId(null)
        setDetailForm(null)
        fetchDetails(selectedProfileId)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menghapus baris Setup.')
    } finally {
      setDeletingDetail(false)
      setDeleteDetailConfirm(false)
    }
  }

  return (
    <div className="h-full flex flex-col min-w-0">
      <h2 className="text-[17px] font-bold text-gray-900">Vendor Posting Profiles</h2>
      <p className="text-[13px] text-gray-500 mb-4">Pemetaan Summary account (akun hutang) per Table/Group/All, dipakai saat posting jurnal pembelian &amp; pembayaran vendor</p>

      <div className="flex-1 min-h-0 flex gap-3">
        {/* ── Left: Profile list ─────────────────────────────────────────── */}
        <div className="w-[260px] flex-shrink-0 flex flex-col border border-gray-200 rounded-lg bg-white overflow-hidden">
          <Toolbar className="border-gray-200 !rounded-none">
            {canCreate && (
              <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAddProfile} style={{ zoom: '90%' }}>
                New
              </Button>
            )}
            <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={() => fetchProfiles(profileSearch)} />
          </Toolbar>
          <div className="px-2 py-1.5 border-b border-gray-100">
            <ToolbarSearch
              value={profileSearch}
              onChange={(e) => setProfileSearch(e.target.value)}
              placeholder="Filter..."
              className="w-full"
            />
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin">
            {profilesLoading && <p className="px-3 py-3 text-xs text-gray-400">Memuat...</p>}
            {!profilesLoading && profiles.length === 0 && (
              <p className="px-3 py-3 text-xs text-gray-400">Belum ada posting profile.</p>
            )}
            {profiles.map((p) => (
              <button
                key={p.profile_id}
                type="button"
                onClick={() => setSelectedProfileId(p.profile_id)}
                onDoubleClick={() => openEditProfile(p)}
                className={cn(
                  'w-full text-left px-3 py-2 border-b border-gray-50 transition-colors',
                  selectedProfileId === p.profile_id ? 'bg-brand-50' : 'hover:bg-gray-50',
                )}
              >
                <div className="flex items-center gap-2">
                  <span className={cn('font-mono font-semibold text-sm', selectedProfileId === p.profile_id ? 'text-brand-700' : 'text-gray-800')}>
                    {p.profile_kode}
                  </span>
                  {p.profile_aktif !== 'Aktif' && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-500">Tidak Aktif</span>
                  )}
                </div>
                <p className="text-xs text-gray-500 truncate">{p.profile_nama}</p>
              </button>
            ))}
          </div>
        </div>

        {/* ── Right: Setup grid + detail form ──────────────────────────────── */}
        <div className="flex-1 min-w-0 flex flex-col border border-gray-200 rounded-lg bg-white overflow-hidden">
          {!selectedProfile ? (
            <div className="flex-1 flex items-center justify-center text-sm text-gray-400">
              Pilih atau buat posting profile di sebelah kiri.
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-400">Posting profile</p>
                  <p className="font-mono font-semibold text-gray-800">{selectedProfile.profile_kode}</p>
                </div>
                <div className="flex items-center gap-2">
                  {canUpdate && (
                    <Button size="sm" variant="outline" onClick={() => openEditProfile(selectedProfile)} style={{ zoom: '90%' }}>
                      Edit Profile
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      size="sm"
                      variant="outline-danger"
                      icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      onClick={() => setDeleteProfileConfirm(true)}
                      style={{ zoom: '90%' }}
                    >
                      Hapus Profile
                    </Button>
                  )}
                </div>
              </div>

              <div className="flex-1 min-h-0 flex">
                {/* Setup rows */}
                <div className="w-[400px] flex-shrink-0 flex flex-col border-r border-gray-200">
                  <div className="px-3 py-2 border-b border-gray-100 flex items-center justify-between">
                    <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Setup</span>
                    <div className="flex items-center gap-1">
                      {canCreate && (
                        <ToolbarGhostButton icon={<Plus className="w-3.5 h-3.5 text-brand-600" />} onClick={addDetailRow} />
                      )}
                      {canDelete && (
                        <ToolbarGhostButton
                          icon={<Trash2 className="w-3.5 h-3.5 text-red-500" />}
                          onClick={() => selectedDetailId && setDeleteDetailConfirm(true)}
                          disabled={!selectedDetailId}
                        />
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin">
                    {detailsLoading && <p className="px-3 py-3 text-xs text-gray-400">Memuat...</p>}
                    {!detailsLoading && details.length === 0 && (
                      <p className="px-3 py-3 text-xs text-gray-400">Belum ada baris Setup.</p>
                    )}
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-gray-50 text-gray-500">
                        <tr>
                          <th className="text-left font-medium px-3 py-1.5 border-b border-gray-100">Account code</th>
                          <th className="text-left font-medium px-3 py-1.5 border-b border-gray-100">Account/Group no.</th>
                          <th className="text-left font-medium px-3 py-1.5 border-b border-gray-100">Summary</th>
                        </tr>
                      </thead>
                      <tbody>
                        {details.map((row) => (
                          <tr
                            key={row.detail_id}
                            onClick={() => selectDetailRow(row)}
                            className={cn(
                              'cursor-pointer border-b border-gray-50',
                              selectedDetailId === row.detail_id ? 'bg-brand-50' : 'hover:bg-gray-50',
                            )}
                          >
                            <td className="px-3 py-1.5 text-gray-700">{row.account_code}</td>
                            <td className="px-3 py-1.5 font-mono text-gray-600">{accountRefLabel(row)}</td>
                            <td className="px-3 py-1.5 font-mono text-gray-600" title={row.akun_nama ?? ''}>{row.akun_kode_summary}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Detail edit form */}
                <div className="flex-1 min-w-0 p-4">
                  {!detailForm ? (
                    <p className="text-sm text-gray-400">Pilih baris Setup di kiri, atau tekan + untuk menambah baris baru.</p>
                  ) : (
                    <div className="max-w-md flex flex-col gap-3">
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">Account code</label>
                        <SmallSelect
                          value={detailForm.account_code}
                          onChange={(v) => setDetailForm((f) => f && { ...f, account_code: v as 'Table' | 'Group' | 'All', supplier_id: '', vendor_group_id: '' })}
                          options={ACCOUNT_CODE_OPTS}
                        />
                      </div>

                      {detailForm.account_code === 'Table' && (
                        <div>
                          <label className="block text-xs font-medium text-gray-600 mb-1">Account/Group number</label>
                          <SelectSearch
                            value={detailForm.supplier_id}
                            onChange={(v) => setDetailForm((f) => f && { ...f, supplier_id: v })}
                            options={supplierOpts}
                            onSearch={searchSupplier}
                            placeholder="— Pilih Vendor —"
                            searchPlaceholder="Cari vendor..."
                          />
                        </div>
                      )}
                      {detailForm.account_code === 'Group' && (
                        <div>
                          <label className="block text-xs font-medium text-gray-600 mb-1">Account/Group number</label>
                          <SelectSearch
                            value={detailForm.vendor_group_id}
                            onChange={(v) => setDetailForm((f) => f && { ...f, vendor_group_id: v })}
                            options={groupOpts}
                            placeholder="— Pilih Vendor Group —"
                            searchPlaceholder="Cari vendor group..."
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">Summary account</label>
                        <SelectSearch
                          value={detailForm.akun_kode_summary}
                          onChange={(v) => setDetailForm((f) => f && { ...f, akun_kode_summary: v })}
                          options={akunOpts}
                          onSearch={searchAkun}
                          placeholder="— Pilih Akun —"
                          searchPlaceholder="Cari akun..."
                        />
                      </div>

                      <div className="flex justify-end gap-2 pt-2">
                        <Button variant="ghost" size="sm" onClick={() => { setDetailForm(null); setSelectedDetailId(null) }} disabled={detailSaving}>
                          Batal
                        </Button>
                        <Button variant="primary" size="sm" onClick={saveDetail} disabled={detailSaving}>
                          {detailSaving ? 'Menyimpan...' : 'Simpan'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Add / Edit profile — lightweight inline panel, no full modal needed */}
      {profileFormOpen && (
        <>
          <div className="fixed inset-0 z-[99998] bg-black/30" onMouseDown={() => setProfileFormOpen(false)} />
          <div className="fixed z-[99999] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[420px] bg-white rounded-lg shadow-theme-lg border border-gray-200">
            <div className="px-5 py-3 border-b border-gray-100">
              <h3 className="font-semibold text-gray-800">{profileForm.profile_id ? 'Edit Posting Profile' : 'New Posting Profile'}</h3>
            </div>
            <div className="px-5 py-4 flex flex-col gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Posting profile <span className="text-red-500">*</span>
                </label>
                <Input
                  value={profileForm.profile_kode}
                  onChange={(e) => setProfileForm((f) => ({ ...f, profile_kode: e.target.value.toUpperCase() }))}
                  placeholder="mis. GEN"
                  className="font-mono"
                  disabled={!!profileForm.profile_id}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Description <span className="text-red-500">*</span>
                </label>
                <Input
                  value={profileForm.profile_nama}
                  onChange={(e) => setProfileForm((f) => ({ ...f, profile_nama: e.target.value }))}
                  placeholder="mis. General"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
                <SmallSelect
                  value={profileForm.profile_aktif}
                  onChange={(v) => setProfileForm((f) => ({ ...f, profile_aktif: v }))}
                  options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-100">
              <Button variant="ghost" size="sm" onClick={() => setProfileFormOpen(false)} disabled={profileSaving}>
                Batal
              </Button>
              <Button variant="primary" size="sm" onClick={saveProfile} disabled={profileSaving}>
                {profileSaving ? 'Menyimpan...' : 'Simpan'}
              </Button>
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={deleteProfileConfirm}
        onClose={() => setDeleteProfileConfirm(false)}
        onConfirm={deleteProfile}
        title="Hapus Posting Profile"
        message={`Yakin ingin menghapus posting profile "${selectedProfile?.profile_kode ?? ''}" beserta seluruh baris Setup-nya? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deletingProfile}
      />

      <ConfirmDialog
        open={deleteDetailConfirm}
        onClose={() => setDeleteDetailConfirm(false)}
        onConfirm={deleteDetail}
        title="Hapus Baris Setup"
        message="Yakin ingin menghapus baris Setup ini? Tindakan ini tidak dapat dibatalkan."
        confirmText="Hapus"
        variant="danger"
        loading={deletingDetail}
      />
    </div>
  )
}
