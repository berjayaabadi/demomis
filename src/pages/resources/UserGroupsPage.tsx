import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Trash2, History, ChevronDown } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermissions } from '@/context/PermissionContext'
import DataTable, { calcPageLimit, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider } from '@/components/ui/page-layout'
import Modal from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import AuditTrailModal from '@/components/ui/audit-trail-modal'

interface GroupRow {
  group_id: string
  group_name: string
  group_desc: string
  group_active: string
  /** menu_id default page — '' / '0' / null bila tidak diset. */
  group_default_menu?: string | null
  default_menu_title?: string | null
  default_menu_link?: string | null
}

interface ListResponse {
  total: string | number
  results: GroupRow[]
}

const ROW_HEIGHT          = 32
const TABLE_HEADER_HEIGHT = 33
const PAGE_LIMIT_MIN      = 5
const STATUS_OPTIONS = ['Aktif', 'Tidak Aktif']

// ── Permission types ─────────────────────────────────────────────────────────
interface PermissionRow {
  menu_id: number
  menu_parent: number
  menu_sub_parent: number
  menu_position: number
  menu_title: string
  menu_link: string
  depth: number
  is_group: number
  has_link: boolean
  perm_priv: string
  perm_read: number
  perm_create: number
  perm_update: number
  perm_delete: number
  perm_special: number
}

interface PermissionResponse {
  success: boolean
  msg?: string
  group_id?: number
  results: PermissionRow[]
}

type PrivKey = 'R' | 'C' | 'U' | 'D' | 'S'
const PRIV_KEYS: PrivKey[] = ['R', 'C', 'U', 'D', 'S']

function buildPriv(state: Record<PrivKey, boolean>): string {
  return PRIV_KEYS.filter((k) => state[k]).join('')
}

// Partition the flat DFS-ordered menu list into sections, each led by an
// `is_group` header row followed by its child menu rows (until the next header).
interface PermSection { header: PermissionRow; children: PermissionRow[] }
function groupSections(rows: PermissionRow[]): PermSection[] {
  const sections: PermSection[] = []
  let current: PermSection | null = null
  for (const r of rows) {
    if (r.is_group) {
      current = { header: r, children: [] }
      sections.push(current)
    } else if (current) {
      current.children.push(r)
    }
  }
  return sections
}

// ── Add/Edit Modal ────────────────────────────────────────────────────────────
function GroupModal({ open, onClose, onSaved, editRow, canSave }: {
  open: boolean; onClose: () => void; onSaved: () => void; editRow: GroupRow | null
  /**
   * false = mode baca saja. WAJIB dipatuhi: modal ini memuat matrix hak akses,
   * jadi tanpa penjagaan user ber-hak R saja bisa mencentang semua privilege
   * lalu menyimpannya (privilege escalation).
   */
  canSave: boolean
}) {
  const [name, setName]       = useState('')
  const [desc, setDesc]       = useState('')
  const [status, setStatus]   = useState('Aktif')
  const [defaultMenu, setDefaultMenu] = useState('0')
  const [saving, setSaving]   = useState(false)
  const [confirm, setConfirm] = useState(false)

  // Permission state — keyed by menu_id, each value is a CRUD checkbox map.
  const [permMenus, setPermMenus] = useState<PermissionRow[]>([])
  const [permState, setPermState] = useState<Record<number, Record<PrivKey, boolean>>>({})
  const [allPriv, setAllPriv] = useState(false)
  const [permLoading, setPermLoading] = useState(false)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<number>>(new Set())

  function toggleGroupCollapse(menuId: number) {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      next.has(menuId) ? next.delete(menuId) : next.add(menuId)
      return next
    })
  }

  useEffect(() => {
    if (!open) return
    setName(editRow?.group_name ?? '')
    setDesc(editRow?.group_desc ?? '')
    setStatus(editRow?.group_active ?? 'Aktif')
    setDefaultMenu(String(editRow?.group_default_menu ?? '0') || '0')
    setPermMenus([])
    setPermState({})
    setAllPriv(false)
    setCollapsedGroups(new Set())

    if (editRow) {
      setPermLoading(true)
      apiFetch<PermissionResponse>(API.usergroupsGetPermission, {
        method: 'POST',
        body: toFormBody({ group_id: editRow.group_id }),
      })
        .then((res) => {
          if (!res.success) { toast.error(res.msg ?? 'Gagal memuat permission'); return }
          const rows = res.results || []
          setPermMenus(rows)
          const state: Record<number, Record<PrivKey, boolean>> = {}
          rows.forEach((r) => {
            if (r.is_group) return // skip menu group titles
            state[r.menu_id] = {
              R: !!r.perm_read, C: !!r.perm_create, U: !!r.perm_update, D: !!r.perm_delete, S: !!r.perm_special,
            }
          })
          setPermState(state)
          // Default semua group hak akses dalam kondisi tertutup (collapsed).
          setCollapsedGroups(new Set(rows.filter((r) => r.is_group).map((r) => r.menu_id)))
        })
        .catch(() => toast.error('Tidak dapat memuat permission'))
        .finally(() => setPermLoading(false))
    }
  }, [open, editRow])

  function togglePriv(menuId: number, key: PrivKey) {
    if (!canSave) return
    setPermState((prev) => {
      const cur = prev[menuId] ?? { R: false, C: false, U: false, D: false, S: false }
      const next = { ...cur, [key]: !cur[key] }
      // Centang priv lain otomatis butuh R: kalau C/U/D/S dicentang, set R=true juga.
      if (key !== 'R' && next[key]) next.R = true

      const updated: Record<number, Record<PrivKey, boolean>> = { ...prev, [menuId]: next }

      // Propagate Read upward: jika sub-sub menu dapat priv apa saja (R/C/U/D/S true),
      // parent (sub menu) otomatis tercentang minimal Read.
      if (next.R || next.C || next.U || next.D || next.S) {
        const me = permMenus.find((m) => m.menu_id === menuId)
        if (me) {
          const parentId = me.menu_sub_parent !== 0 ? me.menu_sub_parent : me.menu_parent
          const parent = permMenus.find((m) => m.menu_id === parentId)
          if (parent && !parent.is_group) {
            const parentCur = updated[parentId] ?? { R: false, C: false, U: false, D: false, S: false }
            if (!parentCur.R) updated[parentId] = { ...parentCur, R: true }
          }
        }
      }
      return updated
    })
    setAllPriv(false)
  }

  function toggleAllPriv() {
    if (!canSave) return
    const next = !allPriv
    setAllPriv(next)
    setPermState(() => {
      const state: Record<number, Record<PrivKey, boolean>> = {}
      permMenus.forEach((m) => {
        if (m.is_group) return // skip menu group titles
        state[m.menu_id] = next
          ? { R: true, C: true, U: true, D: true, S: true }
          : { R: false, C: false, U: false, D: false, S: false }
      })
      return state
    })
  }

  // Pilihan Default Page = menu yang PUNYA halaman (has_link) dan saat ini
  // tercentang Read. Diambil dari state centangan, bukan dari DB, supaya user
  // bisa menambah hak R lalu langsung memilihnya sebagai default page dalam
  // satu kali simpan.
  const defaultPageOptions = [
    { value: '0', label: '— Tidak diset (pakai halaman pertama yang boleh) —' },
    ...permMenus
      .filter((m) => !m.is_group && m.has_link && permState[m.menu_id]?.R)
      .map((m) => ({ value: String(m.menu_id), label: m.menu_title }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ]

  // Bila hak R menu yang terpilih dilepas, setelan tidak boleh menggantung.
  const defaultMenuValid = defaultMenu === '0' || defaultPageOptions.some((o) => o.value === defaultMenu)

  function handleSubmit() {
    if (!canSave) return
    if (!name.trim()) { toast.error('Nama group wajib diisi'); return }
    if (!defaultMenuValid) {
      toast.error('Default Page menunjuk menu yang tidak lagi punya hak Read. Pilih ulang.')
      return
    }
    setConfirm(true)
  }

  async function handleConfirm() {
    setSaving(true)
    try {
      // 1. Save group info
      const body: Record<string, string> = {
        group_name: name.trim(),
        group_desc: desc.trim(),
        group_active: status,
      }
      body.group_default_menu = defaultMenu
      if (editRow) body.group_id = editRow.group_id

      const saveRes = await apiFetch<{ success: boolean; msg?: string; group_id?: string }>(API.usergroupsSave, {
        method: 'POST',
        body: toFormBody(body),
      })
      if (!saveRes.success) { toast.error(saveRes.msg ?? 'Gagal menyimpan data'); return }

      // 2. Save permissions (only when editing existing group with loaded menus)
      if (editRow) {
        const menuIds: number[] = []
        const privs: string[] = []
        permMenus.forEach((m) => {
          const st = permState[m.menu_id]
          if (!st) return
          const priv = buildPriv(st)
          if (priv) { menuIds.push(m.menu_id); privs.push(priv) }
        })

        const permRes = await apiFetch<{ success: boolean; msg?: string }>(
          API.usergroupsPermissionInsert,
          {
            method: 'POST',
            body: toFormBody({
              menu_group: editRow.group_id,
              menu_id: JSON.stringify(menuIds),
              menu_priv: JSON.stringify(privs),
            }),
          }
        )
        if (!permRes.success) {
          toast.error(permRes.msg ?? 'Gagal menyimpan permission')
          return
        }
      }

      toast.success('Data berhasil disimpan')
      setConfirm(false); onSaved()
    } catch { toast.error('Tidak dapat terhubung ke server') }
    finally { setSaving(false) }
  }

  return (
    <>
      <Modal open={open} onClose={onClose} title={editRow ? 'Edit User Group' : 'Add User Group'}
        width={editRow ? 980 : 440} centered zoom={1} maxHeight="94vh"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onClose}>{canSave ? 'Batal' : 'Tutup'}</Button>
            {canSave && <Button variant="primary" onClick={handleSubmit} loading={saving}>Simpan</Button>}
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4" style={{ zoom: '90%' }}>
          {/* ── Group fields ── */}
          <div className="grid grid-cols-1 gap-3">
            <label className="flex items-center gap-3">
              <span className="text-[13px] font-medium text-gray-700 w-28 flex-shrink-0">Nama Group <span className="text-red-500">*</span></span>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Masukkan nama group" autoFocus
                readOnly={!canSave}
                className="flex-1 h-9 px-3 border border-gray-300 rounded text-sm text-gray-800 outline-none focus:border-brand-400 bg-white read-only:bg-gray-50 read-only:text-gray-500"
              />
            </label>
            <label className="flex items-start gap-3">
              <span className="text-[13px] font-medium text-gray-700 w-28 flex-shrink-0 pt-2">Keterangan</span>
              <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2}
                placeholder="Keterangan (opsional)"
                readOnly={!canSave}
                className="flex-1 px-3 py-2 border border-gray-300 rounded text-sm text-gray-800 outline-none focus:border-brand-400 bg-white resize-none read-only:bg-gray-50 read-only:text-gray-500"
              />
            </label>
            <div className="flex items-center gap-3">
              <span className="text-[13px] font-medium text-gray-700 w-28 flex-shrink-0">Aktif</span>
              <Select
                value={status}
                options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
                onChange={setStatus}
                disabled={!canSave}
                className="w-44 h-9 px-3 rounded border-gray-300 text-sm text-gray-800"
              />

              {editRow && (
                <>
                  <span className="text-[13px] font-medium text-gray-700 ml-6 flex-shrink-0">Permission</span>
                  <label className="flex items-center gap-2 text-[13px] text-gray-700 cursor-pointer">
                    <span>All Privileges ?</span>
                    <input type="checkbox" checked={allPriv} onChange={toggleAllPriv}
                      disabled={!canSave}
                      className="w-4 h-4 accent-brand-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                    />
                  </label>
                </>
              )}
            </div>
            {editRow && (
              <label className="flex items-center gap-3">
                <span className="text-[13px] font-medium text-gray-700 w-28 flex-shrink-0">Default Page</span>
                <div className="flex-1 min-w-0">
                  <Select
                    value={defaultMenu}
                    options={defaultPageOptions}
                    onChange={setDefaultMenu}
                    disabled={!canSave}
                    className="w-full h-9 px-3 rounded border-gray-300 text-sm text-gray-800"
                  />
                  <p className="mt-1 text-[11px] text-gray-500">
                    Halaman yang dibuka otomatis setelah user group ini login. Hanya menu
                    yang tercentang <span className="font-medium">Read</span> di bawah yang bisa dipilih.
                  </p>
                </div>
              </label>
            )}
          </div>

          {/* ── Permission table (edit-only) ── */}
          {editRow && (
            <div className="border border-gray-200 rounded">
              <div className="px-3 py-2 bg-gray-50 border-b border-gray-200">
                <span className="text-[13px] font-semibold text-gray-700">Daftar Hak Akses</span>
              </div>
              <div className="max-h-[420px] overflow-auto px-4">
                <table className="w-full text-[13px]">
                  <thead className="sticky top-0 bg-white border-b border-gray-200">
                    <tr>
                      <th className="text-left py-2 font-medium text-gray-700">Menu</th>
                      <th className="w-16 text-center py-2 font-medium text-gray-700">Read</th>
                      <th className="w-16 text-center py-2 font-medium text-gray-700">Create</th>
                      <th className="w-16 text-center py-2 font-medium text-gray-700">Update</th>
                      <th className="w-16 text-center py-2 font-medium text-gray-700">Delete</th>
                      <th className="w-16 text-center py-2 font-medium text-gray-700">Special</th>
                    </tr>
                  </thead>
                  <tbody>
                    {permLoading && (
                      <tr><td colSpan={6} className="py-4 text-center text-gray-400">Memuat permission…</td></tr>
                    )}
                    {!permLoading && permMenus.length === 0 && (
                      <tr><td colSpan={6} className="py-4 text-center text-gray-400">Tidak ada menu</td></tr>
                    )}
                    {!permLoading && groupSections(permMenus).map((section) => {
                      const isCollapsed = collapsedGroups.has(section.header.menu_id)
                      return (
                        <>
                          <tr key={section.header.menu_id}
                            className="border-b border-gray-100 last:border-b-0 bg-gray-50 cursor-pointer select-none hover:bg-gray-100 transition-colors"
                            onClick={() => toggleGroupCollapse(section.header.menu_id)}>
                            <td colSpan={6} className="py-1.5 font-semibold text-gray-800"
                                style={{ paddingLeft: 4 + section.header.depth * 18 }}>
                              <span className="inline-flex items-center gap-1.5">
                                <ChevronDown
                                  size={14}
                                  className={`text-gray-400 transition-transform duration-200 ease-out ${isCollapsed ? '-rotate-90' : 'rotate-0'}`}
                                />
                                {section.header.menu_title}
                              </span>
                            </td>
                          </tr>
                          <tr key={`body-${section.header.menu_id}`}>
                            <td colSpan={6} className="p-0">
                              <div
                                className="grid transition-[grid-template-rows] duration-200 ease-out"
                                style={{ gridTemplateRows: isCollapsed ? '0fr' : '1fr' }}>
                                <div className="overflow-hidden min-h-0">
                                  <table className="w-full text-[13px]" style={{ tableLayout: 'fixed' }}>
                                    <colgroup>
                                      <col />
                                      <col style={{ width: 64 }} />
                                      <col style={{ width: 64 }} />
                                      <col style={{ width: 64 }} />
                                      <col style={{ width: 64 }} />
                                      <col style={{ width: 64 }} />
                                    </colgroup>
                                    <tbody>
                                      {section.children.map((m) => {
                                        const st = permState[m.menu_id] ?? { R: false, C: false, U: false, D: false, S: false }
                                        return (
                                          <tr key={m.menu_id} className="border-b border-gray-100 last:border-b-0">
                                            <td className="py-1.5 text-gray-700"
                                                style={{ paddingLeft: 4 + m.depth * 18 }}>
                                              {m.menu_title}
                                            </td>
                                            {PRIV_KEYS.map((k) => (
                                              <td key={k} className="text-center py-1.5">
                                                <input type="checkbox" checked={st[k]}
                                                  onChange={() => togglePriv(m.menu_id, k)}
                                                  disabled={!canSave}
                                                  className="w-3.5 h-3.5 accent-brand-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                                                />
                                              </td>
                                            ))}
                                          </tr>
                                        )
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        </>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </Modal>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={handleConfirm}
        title={editRow ? 'Simpan Perubahan?' : 'Tambah User Group Baru?'}
        message={editRow
          ? <>Perubahan pada group <span className="font-semibold">{name}</span> (termasuk hak akses menu) akan disimpan.</>
          : <>User group <span className="font-semibold">{name}</span> akan ditambahkan.</>}
        confirmText="Ya, Simpan" cancelText="Batal" variant="primary" loading={saving}
      />
    </>
  )
}

const PAGE_PATH = '/resources/usergroups'

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function UserGroupsPage() {
  const { canDo } = usePermissions()
  const canCreate = canDo(PAGE_PATH, 'C')
  const canUpdate = canDo(PAGE_PATH, 'U')
  const canDelete = canDo(PAGE_PATH, 'D')

  const [rows, setRows]         = useState<GroupRow[]>([])
  const [total, setTotal]       = useState(0)
  const [page, setPage]         = useState(1)
  const [limit, setLimit]       = useState(20)
  const [loading, setLoading]   = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]     = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editRow, setEditRow]   = useState<GroupRow | null>(null)
  const [ctxMenu, setCtxMenu]   = useState<{ x: number; y: number; row: GroupRow } | null>(null)
  const [auditModal, setAuditModal] = useState<{ open: boolean; groupId: string; groupName: string }>({ open: false, groupId: '', groupName: '' })

  const inputRef        = useRef<HTMLInputElement>(null)
  const tableContainerRef = useRef<HTMLDivElement>(null)
  const ctxRef          = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h, { rowHeight: ROW_HEIGHT, headerHeight: TABLE_HEADER_HEIGHT, minRows: PAGE_LIMIT_MIN })
      setLimit((prev) => { if (prev === rows) return prev; setPage(1); return rows })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!ctxMenu) return
    function close(e: MouseEvent) {
      if (ctxRef.current?.contains(e.target as Node)) return
      setCtxMenu(null)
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
  }, [ctxMenu])

  const fetchData = useCallback(async (p: number, q: string, lim: number) => {
    setLoading(true)
    try {
      const res = await apiFetch<ListResponse>(API.usergroupsGetList, {
        method: 'POST',
        body: toFormBody({ query: q, start: String((p - 1) * lim), limit: String(lim) }),
      })
      setRows(Array.isArray(res.results) ? res.results : [])
      setTotal(Number(res.total) || 0)
      setSelected(new Set())
    } catch { toast.error('Gagal memuat data user groups'); setRows([]); setTotal(0) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchData(page, search, limit) }, [page, search, limit, fetchData])

  function handleSearch() { setPage(1); setSearch(searchInput) }
  function handleReset() { setSearchInput(''); setSearch(''); setPage(1) }


  const allIds = rows.map((r) => r.group_id)
  const allChecked = allIds.length > 0 && allIds.every((id) => selected.has(id))
  const someChecked = allIds.some((id) => selected.has(id))

  function toggleAll() {
    if (allChecked) setSelected((s) => { const n = new Set(s); allIds.forEach((id) => n.delete(id)); return n })
    else setSelected((s) => { const n = new Set(s); allIds.forEach((id) => n.add(id)); return n })
  }
  function toggleOne(id: string) {
    setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.usergroupsDelete, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify([...selected].map(String)) }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal menghapus data'); return }
      toast.success(`${selected.size} user group berhasil dihapus`)
      setDeleteConfirm(false)
      fetchData(page, search, limit)
    } catch { toast.error('Tidak dapat terhubung ke server') }
    finally { setDeleting(false) }
  }

  const columns: DataTableColumn<GroupRow>[] = [
    // Checkbox hanya dipakai untuk aksi hapus — tanpa hak D kolomnya sia-sia.
    ...(canDelete ? [{
      key: '_check', align: 'center' as const,
      header: (
        <input type="checkbox" checked={allChecked}
          ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked }}
          onChange={toggleAll} className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
      cell: (r: GroupRow) => (
        <input type="checkbox" checked={selected.has(r.group_id)}
          onChange={() => toggleOne(r.group_id)} onClick={(e) => e.stopPropagation()}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
    }] : []),
    {
      key: 'group_name', header: 'Nama Group', sortable: true,
      // Tanpa hak U modal tetap bisa dibuka (isinya read-only) — link tetap
      // berguna untuk MELIHAT hak akses group, tapi tidak lagi tampak seperti
      // tombol edit.
      cell: (r) => canUpdate
        ? (
          <button onClick={(e) => { e.stopPropagation(); setEditRow(r); setModalOpen(true) }}
            className="text-brand-600 hover:underline font-medium text-left"
          >
            {r.group_name}
          </button>
        )
        : (
          <button onClick={(e) => { e.stopPropagation(); setEditRow(r); setModalOpen(true) }}
            title="Lihat hak akses group (read-only)"
            className="text-gray-700 hover:underline text-left"
          >
            {r.group_name}
          </button>
        ),
    },
    { key: 'group_desc',   header: 'Keterangan', sortable: true, cell: (r) => r.group_desc || '-' },
    {
      key: 'default_menu_title', header: 'Default Page', sortable: true,
      cell: (r) => r.default_menu_title
        ? <span className="text-gray-700">{r.default_menu_title}</span>
        : <span className="text-gray-400">-</span>,
    },
    {
      key: 'group_active', header: 'Status', align: 'center', sortable: true,
      cell: (r) => (
        <span className={cn(
          'inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium',
          r.group_active === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
        )}>{r.group_active || '-'}</span>
      ),
    },
  ]

  return (
    <div className="p-4 h-full flex flex-col">

      {/* ── Page header ── */}
      <PageHeader
        breadcrumbs={[{ label: 'Settings', href: '#' }, { label: 'User Groups' }]}
        title="User Groups"
      />

      {/* ── Toolbar ── */}
      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={() => { setEditRow(null); setModalOpen(true) }} style={{ zoom: '90%' }}>
            Add
          </Button>
        )}
        {canDelete && (
          <ToolbarGhostButton icon={<Trash2 className="w-3.5 h-3.5 text-red-500" strokeWidth={2} />} disabled={selected.size === 0} onClick={() => { if (selected.size > 0) setDeleteConfirm(true) }}>
            Delete{selected.size > 0 ? ` (${selected.size})` : ''}
          </ToolbarGhostButton>
        )}
        {(canCreate || canDelete) && <ToolbarDivider />}
        <label className="text-[13px] text-gray-600 flex items-center gap-2 flex-shrink-0">
          <span>Search :</span>
          <input ref={inputRef} type="text" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari data..." className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[180px]" />
        </label>
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>Reset</ToolbarGhostButton>
      </Toolbar>

      {/* ── Table ── */}
      <div ref={tableContainerRef} className="flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<GroupRow>
          columns={columns}
          data={rows}
          rowKey={(r) => r.group_id}
          loading={loading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage="Tidak ada data user group ditemukan"
          stickyHeader
          className="border-t-0 rounded-none"
          rowClassName={(r) => ctxMenu?.row.group_id === r.group_id ? '!bg-blue-100 hover:!bg-blue-100' : undefined}
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 200, menuH = 100
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
        />
        <Pagination
          page={page} total={total} limit={limit} loading={loading}
          onPageChange={setPage} onRefresh={() => fetchData(page, search, limit)}
        />
      </div>

      {/* ── Context Menu ── */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[999998]" onMouseDown={() => setCtxMenu(null)} />
          <div
            ref={ctxRef}
            className="fixed z-[999999] bg-white border border-gray-200 rounded-xl shadow-theme-lg py-1 w-[220px] text-[12px]"
            style={{ top: ctxMenu.y, left: ctxMenu.x, zoom: '115%' }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-2 border-b border-gray-100 mb-1">
              <p className="text-[12px] font-semibold text-gray-800 truncate">{ctxMenu.row.group_name}</p>
            </div>
            <button
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-purple-50 hover:text-purple-700 transition-colors text-left"
              onClick={() => { setCtxMenu(null); setAuditModal({ open: true, groupId: ctxMenu.row.group_id, groupName: ctxMenu.row.group_name }) }}
            >
              <History className="w-4 h-4 text-purple-500 flex-shrink-0" />
              <span>Audit Trail</span>
            </button>
          </div>
        </>
      )}

      {/* ── Add/Edit Modal ── */}
      <GroupModal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setEditRow(null) }}
        onSaved={() => { setModalOpen(false); setEditRow(null); setPage(1); fetchData(1, search, limit) }}
        editRow={editRow}
        canSave={editRow ? canUpdate : canCreate}
      />

      {/* ── Delete Confirm ── */}
      <ConfirmDialog
        open={deleteConfirm} onClose={() => setDeleteConfirm(false)} onConfirm={handleDelete}
        title="Hapus User Group?"
        message={<>Anda akan menghapus <span className="font-semibold">{selected.size} user group</span>. Data tidak dapat dikembalikan.</>}
        confirmText="Ya, Hapus" cancelText="Batal" variant="danger" loading={deleting}
      />

      {/* ── Audit Trail Modal ── */}
      <AuditTrailModal
        open={auditModal.open}
        onClose={() => setAuditModal((m) => ({ ...m, open: false }))}
        refLabel={auditModal.groupName}
        endpoint={`${API.auditTrailSearch}?modul=UserGroups&activity_id=${encodeURIComponent(auditModal.groupId)}`}
      />

    </div>
  )
}
