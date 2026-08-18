import { useEffect, useState, useRef, useCallback } from 'react'
import { toast } from 'sonner'
import { Trash2, Star, Building2 } from 'lucide-react'
import Modal from '@/components/ui/modal'
import DataTable, { TABLE_ROW_HEIGHT } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { AddonButton } from '@/components/ui/addon-button'
import { SelectSearch } from '@/components/ui/select-search'
import { useAllCabangList } from '@/components/ui/cabang-select'

interface BuRow {
  usergroupbu_id: string
  cabang_nama: string
  cabang_kode: string
  usergroupbu_default: string
}

interface BuResponse {
  success: boolean
  results: BuRow[]
  total?: number
}

interface Props {
  open: boolean
  onClose: () => void
  userId: string
  userName: string
  /**
   * Hak akses diteruskan dari halaman pemanggil (AllResourcesPage), bukan
   * dibaca ulang di sini — supaya modal ini bisa dipakai ulang dari halaman
   * lain dengan PAGE_PATH berbeda tanpa salah menilai hak.
   */
  canCreate?: boolean
  canUpdate?: boolean
  canDelete?: boolean
}

interface BuCtxMenu { x: number; y: number; row: BuRow }

export default function AssignBUModal({
  open, onClose, userId, userName,
  canCreate = false, canUpdate = false, canDelete = false,
}: Props) {
  // Assign menambah baris usergroups_bu; Set Default mengubahnya.
  const canAssign     = canCreate || canUpdate
  const canSetDefault = canUpdate
  const { allOptions } = useAllCabangList()
  const [selectedCabang, setSelectedCabang] = useState('')

  const [buRows, setBuRows]   = useState<BuRow[]>([])
  const [buLoading, setBuLoading] = useState(false)
  const [buPage, setBuPage]   = useState(1)
  const BU_PAGE_SIZE = 6

  const [selectedBu, setSelectedBu] = useState<Set<string>>(new Set())

  const [assigning, setAssigning]         = useState(false)
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false)
  const [confirmDelete, setConfirmDelete]   = useState(false)
  const [deleting, setDeleting]             = useState(false)

  // Set Default BU
  const [buCtxMenu, setBuCtxMenu]             = useState<BuCtxMenu | null>(null)
  const [confirmSetDefault, setConfirmSetDefault] = useState(false)
  const [setDefaultTarget, setSetDefaultTarget]   = useState<BuRow | null>(null)
  const [settingDefault, setSettingDefault]       = useState(false)
  const buCtxRef = useRef<HTMLDivElement>(null)

  // Build SelectSearch options from allOptions
  const cabangSearchOptions = allOptions.map((c) => ({
    value: c.cabang_kode,
    label: c.cabang_nama,
    code: c.cabang_kode === 'ALL' ? undefined : c.cabang_kode,
  }))

  // Reset on open
  useEffect(() => {
    if (!open) return
    setSelectedCabang('')
    setSelectedBu(new Set())
  }, [open])

  // Load BU table
  const loadBu = useCallback(async () => {
    if (!userId) return
    setBuLoading(true)
    try {
      const res = await apiFetch<BuResponse>(API.getUsergroupsBu, {
        method: 'POST',
        body: toFormBody({ user_id: userId }),
      })
      setBuRows(res.results ?? [])
      setSelectedBu(new Set())
      setBuPage(1)
    } catch {
      toast.error('Gagal memuat assigned BU')
    } finally {
      setBuLoading(false)
    }
  }, [userId])

  useEffect(() => {
    if (open && userId) loadBu()
  }, [open, userId, loadBu])

  // Close BU context menu on outside click — defer listener so it doesn't fire on the same event
  useEffect(() => {
    if (!buCtxMenu) return
    function close(e: MouseEvent) {
      if (buCtxRef.current && buCtxRef.current.contains(e.target as Node)) return
      setBuCtxMenu(null)
    }
    const tid = window.setTimeout(() => {
      document.addEventListener('mousedown', close)
      document.addEventListener('scroll', close as unknown as EventListener, true)
    }, 0)
    return () => {
      window.clearTimeout(tid)
      document.removeEventListener('mousedown', close)
      document.removeEventListener('scroll', close as unknown as EventListener, true)
    }
  }, [buCtxMenu])

  async function handleSetDefault() {
    if (!setDefaultTarget) return
    setSettingDefault(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.setDefaultBu, {
        method: 'POST',
        body: toFormBody({ user_id: userId, usergroupbu_id: setDefaultTarget.usergroupbu_id }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal set default BU'); return }
      toast.success(`${setDefaultTarget.cabang_nama} diset sebagai default BU`)
      setConfirmSetDefault(false)
      setSetDefaultTarget(null)
      loadBu()
    } catch {
      toast.error('Tidak dapat terhubung ke server')
    } finally {
      setSettingDefault(false)
    }
  }

  async function handleAssign() {
    if (!selectedCabang) { toast.error('Pilih cabang terlebih dahulu'); return }
    setAssigning(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.assignCabangToUsergroup, {
        method: 'POST',
        body: toFormBody({ user_id: userId, cabang_kode: selectedCabang }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal assign cabang'); return }
      if (selectedCabang === 'ALL') {
        toast.success('Semua cabang berhasil di-assign. Satu cabang dipilih secara acak sebagai default BU.')
      } else {
        toast.success('Cabang berhasil di-assign')
      }
      loadBu()
    } catch {
      toast.error('Tidak dapat terhubung ke server')
    } finally {
      setAssigning(false)
    }
  }

  async function handleDeleteAll() {
    setDeleting(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.deleteAllUsergroupsBu, {
        method: 'POST',
        body: toFormBody({ user_id: userId }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal hapus semua BU'); return }
      toast.success('Semua assigned BU berhasil dihapus')
      setConfirmDeleteAll(false)
      loadBu()
    } catch {
      toast.error('Tidak dapat terhubung ke server')
    } finally {
      setDeleting(false)
    }
  }

  async function handleDeleteSelected() {
    setDeleting(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.deleteUsergroupsBu, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify([...selectedBu]) }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal hapus BU'); return }
      toast.success(`${selectedBu.size} BU berhasil dihapus`)
      setConfirmDelete(false)
      loadBu()
    } catch {
      toast.error('Tidak dapat terhubung ke server')
    } finally {
      setDeleting(false)
    }
  }

  // Pagination (client-side)
  const pagedBuRows = buRows.slice((buPage - 1) * BU_PAGE_SIZE, buPage * BU_PAGE_SIZE)

  // Checkbox helpers — operate on current page rows only
  const allBuIds = pagedBuRows.map((r) => r.usergroupbu_id)
  const allBuChecked = allBuIds.length > 0 && allBuIds.every((id) => selectedBu.has(id))
  const someBuChecked = allBuIds.some((id) => selectedBu.has(id))

  function toggleAllBu() {
    if (allBuChecked) {
      setSelectedBu(new Set())
    } else {
      setSelectedBu(new Set(allBuIds))
    }
  }

  function toggleOneBu(id: string) {
    setSelectedBu((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  const buColumns: DataTableColumn<BuRow>[] = [
    {
      key: '_check',
      header: (
        <input
          type="checkbox"
          checked={allBuChecked}
          ref={(el) => { if (el) el.indeterminate = someBuChecked && !allBuChecked }}
          onChange={toggleAllBu}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
      align: 'center',
      className: 'w-8',
      cell: (r) => (
        <input
          type="checkbox"
          checked={selectedBu.has(r.usergroupbu_id)}
          onChange={() => toggleOneBu(r.usergroupbu_id)}
          onClick={(e) => e.stopPropagation()}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
    },
    { key: 'cabang_nama', header: 'Cabang', cell: (r) => r.cabang_nama },
    { key: 'cabang_kode', header: 'Cabang Kode', cell: (r) => r.cabang_kode },
    {
      key: 'usergroupbu_default',
      header: 'Default',
      align: 'center',
      cell: (r) => (
        r.usergroupbu_default === 'Y' && (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-green-100 text-green-700">Y</span>
        )
      ),
    },
  ]

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={`Assigned Business Unit — ${userName}`}
        width={860}
        centered
        zoom={1}
        maxHeight="85vh"
        footer={
          <Button variant="outline" onClick={onClose}>Cancel</Button>
        }
      >
        <div className="px-5 py-4 flex gap-5" style={{ zoom: '90%' }}>

          {/* ── Left: Assign panel ── */}
          <div className="w-[260px] flex-shrink-0 flex flex-col gap-3">
            {canAssign && (
            <fieldset className="rounded border border-blue-300 px-4 pt-2 pb-4">
              <legend className="px-2 text-[13px] font-semibold text-blue-800">Assigned Business Unit</legend>

              <div className="flex flex-col gap-3 mt-1">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Pilih Cabang:</label>
                  <SelectSearch
                    value={selectedCabang}
                    options={cabangSearchOptions}
                    onChange={setSelectedCabang}
                    placeholder="Pilih cabang..."
                    searchPlaceholder="Cari cabang..."
                    clearable={false}
                  />
                </div>

                <Button
                  variant="primary"
                  icon={<Building2 className="w-3.5 h-3.5" />}
                  onClick={handleAssign}
                  disabled={assigning || !selectedCabang}
                  loading={assigning}
                >
                  Assign Cabang
                </Button>
              </div>
            </fieldset>
            )}
            {!canAssign && (
              <p className="rounded border border-gray-200 bg-gray-50 px-3 py-2 text-[12px] text-gray-500">
                Anda tidak memiliki hak untuk mengubah Business Unit user ini.
              </p>
            )}
          </div>

          {/* ── Right: BU table ── */}
          <div className="flex-1 flex flex-col min-w-0">
            <div className="bg-[#4a5568] text-white text-sm font-semibold px-3 py-2 rounded-t flex items-center gap-3">
              <span>Assigned Business Unit</span>
            </div>

            {/* Toolbar */}
            {(canDelete || canSetDefault) && (
            <div className="flex items-center gap-2 px-2 py-1.5 border-x border-gray-300 bg-gray-50">
              {canDelete && (
                <>
                  <AddonButton
                    onClick={() => { if (selectedBu.size > 0) setConfirmDelete(true) }}
                    disabled={selectedBu.size === 0}
                    icon={<Trash2 className="w-3.5 h-3.5 text-red-500" strokeWidth={2} />}
                  >
                    Delete{selectedBu.size > 0 ? ` (${selectedBu.size})` : ''}
                  </AddonButton>
                  <div className="h-5 w-px bg-gray-300 mx-1" />
                  <AddonButton
                    onClick={() => { if (buRows.length > 0) setConfirmDeleteAll(true) }}
                    disabled={buRows.length === 0}
                    icon={<Trash2 className="w-3.5 h-3.5 text-red-500" strokeWidth={2} />}
                  >
                    Delete All
                  </AddonButton>
                </>
              )}
              {canDelete && canSetDefault && <div className="h-5 w-px bg-gray-300 mx-1" />}
              {canSetDefault && (
                <AddonButton
                  onClick={() => {
                    if (selectedBu.size !== 1) return
                    const id = [...selectedBu][0]
                    const row = buRows.find((r) => r.usergroupbu_id === id)
                    if (!row) return
                    setSetDefaultTarget(row)
                    setConfirmSetDefault(true)
                  }}
                  disabled={selectedBu.size !== 1}
                  icon={<Star className="w-3.5 h-3.5 text-yellow-500" strokeWidth={2} />}
                >
                  Set Default BU
                </AddonButton>
              )}
            </div>
            )}

            {/* Table */}
            <DataTable<BuRow>
              columns={buColumns}
              data={pagedBuRows}
              rowKey={(r) => r.usergroupbu_id}
              loading={buLoading}
              rowHeight={TABLE_ROW_HEIGHT}
              emptyMessage="Data tidak ditemukan"
              className="rounded-none min-h-[180px]"
              onRowContextMenu={(e, r) => {
                e.preventDefault()
                if (!canDelete && !canSetDefault) return
                setBuCtxMenu({ x: e.clientX, y: e.clientY, row: r })
              }}
              rowClassName={(r) => buCtxMenu
                ? buCtxMenu.row.usergroupbu_id === r.usergroupbu_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
                : selectedBu.has(r.usergroupbu_id) ? '!bg-blue-50' : undefined}
            />
            <Pagination
              page={buPage}
              total={buRows.length}
              limit={BU_PAGE_SIZE}
              loading={buLoading}
              onPageChange={setBuPage}
            />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDeleteAll}
        onClose={() => setConfirmDeleteAll(false)}
        onConfirm={handleDeleteAll}
        title="Hapus Semua BU?"
        message={<>Semua assigned business unit untuk user <span className="font-semibold">{userName}</span> akan dihapus.</>}
        confirmText="Ya, Hapus Semua"
        cancelText="Batal"
        variant="danger"
        loading={deleting}
      />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={handleDeleteSelected}
        title="Hapus BU Terpilih?"
        message={<>Anda akan menghapus <span className="font-semibold">{selectedBu.size} BU</span> yang dipilih.</>}
        confirmText="Ya, Hapus"
        cancelText="Batal"
        variant="danger"
        loading={deleting}
      />

      <ConfirmDialog
        open={confirmSetDefault}
        onClose={() => { setConfirmSetDefault(false); setSetDefaultTarget(null) }}
        onConfirm={handleSetDefault}
        title="Set Default BU?"
        message={<>Set <span className="font-semibold">{setDefaultTarget?.cabang_nama}</span> sebagai default Business Unit?</>}
        confirmText="Ya, Set Default"
        cancelText="Batal"
        variant="primary"
        loading={settingDefault}
      />

      {/* BU context menu */}
      {buCtxMenu && (
        <div
          ref={buCtxRef}
          onMouseDown={(e) => e.stopPropagation()}
          style={{ position: 'fixed', top: buCtxMenu.y, left: buCtxMenu.x, zIndex: 200000 }}
          className="min-w-[200px] bg-white border border-gray-200 rounded shadow-lg py-1 text-[13px]"
        >
          <div className="px-3 py-1.5 text-[11px] font-semibold text-gray-400 uppercase tracking-wide border-b border-gray-100 mb-1">
            Data Terpilih
          </div>
          {canSetDefault && (
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-yellow-50 transition-colors"
              onClick={() => {
                setBuCtxMenu(null)
                setSetDefaultTarget(buCtxMenu.row)
                setConfirmSetDefault(true)
              }}
            >
              <Star className="w-3.5 h-3.5 text-yellow-500" />
              Set Default BU
            </button>
          )}
          {canDelete && (
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 text-red-600 hover:bg-red-50 transition-colors"
              onClick={() => {
                setSelectedBu(new Set([buCtxMenu.row.usergroupbu_id]))
                setBuCtxMenu(null)
                setConfirmDelete(true)
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}
        </div>
      )}
    </>
  )
}
