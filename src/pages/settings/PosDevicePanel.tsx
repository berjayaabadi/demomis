import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, History, User } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import { SelectSearch } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { useCabangList, CabangSelect } from '@/components/ui/cabang-select'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/context/PermissionContext'
import type { PosDevice } from '@/pages/pos/pos-shift-shared'

interface ApiResponse { success: boolean; total: number; results: PosDevice[] }

interface AvailableUser {
  user_id: string
  user_name: string
  user_nama: string
  group_name: string | null
  user_aktif?: string | null
  /** Device lain yang sudah dipegang user ini — sekadar info di dropdown. */
  device_lain?: string
}

const EMPTY_FORM = {
  device_id: '', device_kode: '', device_nama: '', device_cabang: '',
  device_keterangan: '', device_aktif: 'Aktif', assign_user: '',
}

// Hak akses panel ini menumpang menu Settings (menus_new.menu_link).
const SETTINGS_MENU = 'settings/application'

/**
 * Master POS Device (Store / Register / Terminal) + Channel Deployment.
 *
 * Satu baris = satu mesin kasir di sebuah cabang, dipegang oleh SATU user
 * (1 device = 1 user; satu user boleh memegang beberapa device). User dipilih
 * langsung di form device — tidak perlu simpan dulu.
 *
 * COA kas tidak diinput di sini: diambil dari master Cabang (cabang_akun).
 */
export default function PosDevicePanel() {
  // Panel ini hidup di dalam halaman Settings, jadi hak aksesnya mengikuti
  // menu Settings (bukan menu sendiri — menu preferences/pos-device dihapus).
  const { canDo } = usePermissions()
  const canCreate = canDo(SETTINGS_MENU, 'C')
  const canUpdate = canDo(SETTINGS_MENU, 'U')
  const canDelete = canDo(SETTINGS_MENU, 'D')
  const { user } = useAuth()
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [data, setData]   = useState<PosDevice[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: PosDevice } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)
  const [userOpts, setUserOpts]     = useState<AvailableUser[]>([])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)
  // Penanda urutan request daftar user (anti race saat cabang diganti cepat).
  const userReqRef = useRef(0)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h)
      setLimit((prev) => { if (prev === rows) return prev; setPage(1); return rows })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!ctxMenu) return
    function close() { setCtxMenu(null) }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setCtxMenu(null) }
    document.addEventListener('mousedown', close)
    document.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [ctxMenu])

  const fetchData = useCallback(async (pg: number, q: string, lim: number, cab: string, srt: { field: string; dir: SortDir } | null) => {
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (q) body.query = q
      if (cab) body.cabang = cab
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir }
      const r = await apiFetch<ApiResponse>(API.posDeviceList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchData(page, search, limit, selectedCabang, sort) }, [fetchData, page, search, limit, selectedCabang, sort])

  /**
   * Daftar user yang bisa dipilih untuk device ini: SEMUA user yang sudah
   * di-assign BU ke cabang terpilih (tabel usergroups_bu), tanpa disaring
   * apakah sudah pegang device lain.
   *
   * Query dikirim kosong saat form dibuka supaya seluruh daftar tampil; kotak
   * pencarian di dalam dropdown hanya dipakai kalau daftarnya panjang.
   */
  const searchUsers = useCallback((q: string) => {
    const cab = formData.device_cabang
    if (!cab) { setUserOpts([]); return }
    // Tandai request terakhir — respons yang datang telat (mis. admin cepat
    // mengganti cabang dua kali) tidak boleh menimpa hasil yang benar.
    const reqId = ++userReqRef.current
    const params = new URLSearchParams({
      device_id: formData.device_id || '0',
      cabang: cab,
      query: q,
    })
    apiFetch<{ success: boolean; results: AvailableUser[] }>(`${API.posDeviceUserAvailable}?${params}`)
      .then(r => {
        if (reqId !== userReqRef.current) return
        if (r.success) setUserOpts(r.results ?? [])
      })
      .catch(() => {})
  }, [formData.device_cabang, formData.device_id])

  // Muat ulang daftar user tiap kali form dibuka atau cabang di form diganti
  // (searchUsers identitasnya ikut berubah saat device_cabang berubah).
  useEffect(() => { if (formOpen) searchUsers('') }, [formOpen, searchUsers])

  function openAdd() {
    // Filter toolbar bisa masih kosong saat halaman baru dimuat — jatuhkan ke
    // cabang user login supaya daftar user tidak tampil kosong.
    setFormData({ ...EMPTY_FORM, device_cabang: selectedCabang || user?.user_cabang || '' })
    setUserOpts([])
    setFormOpen(true)
  }

  async function openEdit(row: PosDevice) {
    setCtxMenu(null)
    setUserOpts([])
    setFormData({
      device_id: row.device_id,
      device_kode: row.device_kode,
      device_nama: row.device_nama,
      device_cabang: row.device_cabang,
      device_keterangan: row.device_keterangan ?? '',
      device_aktif: row.device_aktif ?? 'Aktif',
      assign_user: '',
    })
    setFormOpen(true)
    // Ambil user yang sedang memegang device ini agar dropdown terisi.
    try {
      const r = await apiFetch<{ success: boolean; results: { du_user: string; du_user_name: string | null; user_nama: string | null }[] }>(
        `${API.posDeviceUserList}?device_id=${encodeURIComponent(row.device_id)}`, { cache: 'no-store' })
      if (r.success && r.results?.length) {
        const cur = r.results[0]
        setFormData(f => ({ ...f, assign_user: String(cur.du_user) }))
        // Sisipkan user terpilih ke daftar opsi bila belum ada, supaya labelnya
        // langsung tampil tanpa menunggu daftar lengkap selesai dimuat.
        setUserOpts(prev => prev.some(u => u.user_id === String(cur.du_user)) ? prev : [
          {
            user_id: String(cur.du_user),
            user_name: cur.du_user_name ?? '',
            user_nama: cur.user_nama ?? cur.du_user_name ?? '',
            group_name: null,
          },
          ...prev,
        ])
      }
    } catch { /* biarkan kosong — admin bisa pilih ulang */ }
  }

  async function handleSave() {
    if (!formData.device_kode.trim()) { toast.error('Kode device wajib diisi.'); return }
    if (!formData.device_nama.trim()) { toast.error('Nama device wajib diisi.'); return }
    if (!formData.device_cabang)      { toast.error('Cabang wajib dipilih.'); return }
    setFormSaving(true)
    try {
      // assign_user selalu dikirim (termasuk '' = kosongkan) supaya backend tahu
      // field ini memang dikelola dari form ini.
      const r = await apiFetch<{ success: boolean; message?: string; warning?: boolean }>(
        API.posDeviceSave, { method: 'POST', body: toFormBody(formData as unknown as Record<string, string>) })
      if (!r.success) { toast.error(r.message || 'Gagal menyimpan.'); return }
      if (r.warning) toast.warning(r.message || 'Device tersimpan dengan catatan.')
      else toast.success(r.message || 'Device tersimpan.')
      setFormOpen(false)
      fetchData(page, search, limit, selectedCabang, sort)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan.')
    } finally { setFormSaving(false) }
  }

  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message?: string }>(
        API.posDeviceDelete, { method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }) })
      if (!r.success) { toast.error(r.message || 'Gagal menghapus.'); return }
      toast.success(r.message || 'Device dihapus.')
      setSelectedIds(new Set())
      setDeleteConfirm(false)
      fetchData(page, search, limit, selectedCabang, sort)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menghapus.')
    } finally { setDeleting(false) }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  function toggleSelectAll() {
    if (selectedIds.size === data.length && data.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(data.map((r) => r.device_id)))
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  const isEdit = !!formData.device_id

  return (
    // Panel di dalam Settings — tanpa PageHeader sendiri, mengikuti pola
    // ApprovalWorkflowPanel. Tinggi dibatasi agar tabel tetap punya area scroll.
    <div className="flex flex-col min-w-0 h-full">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="text-[17px] font-bold text-gray-900">POS Device (Register / Terminal)</h2>
          <p className="text-[13px] text-gray-500">
            Master mesin kasir per cabang. Satu device dipegang satu user; COA kas mengikuti master Cabang.
          </p>
        </div>
        {/* CabangSelect di luar Toolbar — panel dropdown-nya absolute, kalau di
            dalam Toolbar akan tertutup tabel. */}
        <CabangSelect cabangList={cabangList} selectedCabang={selectedCabang} selectedCabangNama={selectedCabangNama}
          onChange={(kode) => { setSelectedCabang(kode); setPage(1) }} />
      </div>

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>New</Button>
        )}
        {canDelete && (
          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }}>
            Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
        )}
        <ToolbarDivider />
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (setSearch(searchInput), setPage(1))} placeholder="Cari kode / nama device..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={() => { setSearch(searchInput); setPage(1) }} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}
          onClick={() => { setSearchInput(''); setSearch(''); setPage(1) }}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<PosDevice>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.device_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 190, menuH = 80
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.device_id === r.device_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.device_id) ? 'bg-blue-50' : undefined}
          columns={[
            {
              key: '_check',
              header: (<input type="checkbox" checked={allSelected} ref={(el) => { if (el) el.indeterminate = someSelected }} onChange={toggleSelectAll} className="cursor-pointer" />),
              className: 'w-[36px]', align: 'center',
              cell: (r) => (<input type="checkbox" checked={selectedIds.has(r.device_id)} onChange={() => toggleSelect(r.device_id)} onClick={(e) => e.stopPropagation()} className="cursor-pointer" />),
            },
            {
              key: 'device_kode', header: 'Kode', sortable: true, className: 'w-[120px]',
              cell: (r) => (<button type="button" className="font-medium text-brand-600 hover:underline text-left font-mono" onClick={() => openEdit(r)}>{r.device_kode}</button>),
            },
            { key: 'device_nama', header: 'Nama Device', sortable: true, cell: (r) => <span className="text-gray-800">{r.device_nama}</span> },
            { key: 'device_cabang', header: 'Cabang', className: 'w-[80px]', cell: (r) => <span className="font-mono text-gray-700">{r.device_cabang}</span> },
            {
              key: 'device_user_name', header: 'User', className: 'w-[170px]',
              cell: (r) => r.device_user_name
                ? (
                  <span className="inline-flex items-center gap-1 text-gray-700 truncate">
                    <User className="w-3 h-3 text-gray-400 shrink-0" />
                    <span className="truncate">{r.device_user_nama || r.device_user_name}</span>
                  </span>
                )
                : <span className="text-[11px] text-gray-400 italic">belum di-assign</span>,
            },
            {
              key: 'device_akun_kas', header: 'COA Kas', className: 'w-[100px]',
              cell: (r) => <span className="font-mono text-gray-500" title="Diambil dari master Cabang">{r.device_akun_kas || '-'}</span>,
            },
            {
              key: 'device_shift_open', header: 'Shift', className: 'w-[80px]', align: 'center',
              cell: (r) => Number(r.device_shift_open ?? 0) > 0
                ? <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700">Open</span>
                : <span className="text-[10px] text-gray-400">—</span>,
            },
            {
              key: 'device_aktif', header: 'Status', className: 'w-[100px]',
              cell: (r) => (<span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.device_aktif === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{r.device_aktif}</span>),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage}
        onRefresh={() => fetchData(page, search, limit, selectedCabang, sort)} />

      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[190px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openEdit(ctxMenu.row)}>
              <Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit
            </button>
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left" onClick={() => promptDelete([ctxMenu.row.device_id])}>
              <Trash2 className="w-3.5 h-3.5" /> Hapus
            </button>
          </div>
        </>
      )}

      {/* ── Form tambah/edit device (termasuk assign user) ── */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={isEdit ? 'Edit POS Device' : 'Tambah POS Device'}
        subtitle="Satu device dipegang oleh satu user. COA kas mengikuti master Cabang."
        width={520}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            <Button variant="primary" size="sm" onClick={handleSave}
              disabled={formSaving || !(isEdit ? canUpdate : canCreate)}
              title={(isEdit ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${isEdit ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Kode Device <span className="text-red-500">*</span></label>
              <Input value={formData.device_kode} onChange={(e) => setFormData((f) => ({ ...f, device_kode: e.target.value.toUpperCase() }))}
                placeholder="Contoh: KASIR-1" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Cabang <span className="text-red-500">*</span></label>
              <SmallSelect value={formData.device_cabang}
                onChange={(v) => {
                  // Ganti cabang → user pilihan direset & daftar dikosongkan
                  // dulu, lalu dimuat ulang untuk cabang baru (lihat searchUsers).
                  setUserOpts([])
                  setFormData((f) => ({ ...f, device_cabang: v, assign_user: '' }))
                }}
                options={cabangList.map(c => ({ value: c.cabang_kode, label: `${c.cabang_kode} — ${c.cabang_nama}` }))} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Nama Device <span className="text-red-500">*</span></label>
            <Input value={formData.device_nama} onChange={(e) => setFormData((f) => ({ ...f, device_nama: e.target.value }))}
              placeholder="Contoh: Kasir Depan 1" />
          </div>

          {/* ── Assign user langsung di form ── */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              User Pemegang Device <span className="text-gray-400 font-normal">(opsional — kosongkan bila belum ada)</span>
            </label>
            <SelectSearch value={formData.assign_user}
              options={userOpts.map(u => {
                const tags = [
                  u.group_name || null,
                  u.user_aktif && u.user_aktif !== 'Aktif' ? 'NON-AKTIF' : null,
                  u.device_lain ? `sudah pegang ${u.device_lain}` : null,
                ].filter(Boolean).join(' · ')
                return {
                  value: u.user_id,
                  label: `${u.user_nama} (${u.user_name})${tags ? ` — ${tags}` : ''}`,
                  keywords: `${u.user_name} ${u.user_nama} ${u.group_name ?? ''}`,
                }
              })}
              onChange={(v) => setFormData((f) => ({ ...f, assign_user: v }))}
              onSearch={searchUsers}
              placeholder={formData.device_cabang ? 'Pilih user...' : 'Pilih cabang dulu'}
              searchPlaceholder="Ketik nama / username..." />
            <p className="text-[11px] text-gray-400 mt-1">
              Semua user yang di-assign BU ke cabang {formData.device_cabang || '—'} ({userOpts.length} user).
              User grup Administrator selalu bisa memakai POS tanpa di-assign.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
              <SmallSelect value={formData.device_aktif} onChange={(v) => setFormData((f) => ({ ...f, device_aktif: v }))}
                options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan <span className="text-gray-400 font-normal">(opsional)</span></label>
              <Input value={formData.device_keterangan} onChange={(e) => setFormData((f) => ({ ...f, device_keterangan: e.target.value }))} />
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus POS Device"
        message={`Yakin ingin menghapus ${deleteIds.length} device? Device yang sudah punya riwayat shift tidak bisa dihapus.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="PosDevice" />
    </div>
  )
}
