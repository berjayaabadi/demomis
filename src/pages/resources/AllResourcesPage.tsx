import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Plus, Trash2, Building2, History } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { calcPageLimit, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import AddUserModal, { type EditUserRow } from './AddUserModal'
import AssignBUModal from './AssignBUModal'
import AuditTrailModal from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from './UserAuditTrailModal'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider } from '@/components/ui/page-layout'
import { usePermissions } from '@/context/PermissionContext'

interface CtxMenu { x: number; y: number; triggerRowId: string }

interface ResourceRow {
  user_id: string
  user_name: string
  user_nama: string
  user_aktif: string
  cabang_nama: string | null
  group_name: string | null
  cabang_kode?: string | null
}

interface ApiResponse {
  total: string
  results: ResourceRow[]
}

const PAGE_PATH = '/resources/all'

export default function AllResourcesPage() {
  const { canDo } = usePermissions()
  const canCreate = canDo(PAGE_PATH, 'C')
  const canUpdate = canDo(PAGE_PATH, 'U')
  const canDelete = canDo(PAGE_PATH, 'D')


  const [rows, setRows]           = useState<ResourceRow[]>([])
  const [total, setTotal]         = useState(0)
  const [page, setPage]           = useState(1)
  const [limit, setLimit]         = useState(20)
  const [loading, setLoading]     = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]       = useState('')

  const tableContainerRef = useRef<HTMLDivElement>(null)

  // Selection
  const [selected, setSelected] = useState<Set<string>>(new Set())

  // Delete confirm
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleting, setDeleting]           = useState(false)

  // Add / Edit modal
  const [addOpen, setAddOpen]     = useState(false)
  const [editRow, setEditRow]     = useState<EditUserRow | null>(null)

  // Assign BU modal
  const [assignBU, setAssignBU] = useState<{ userId: string; userName: string } | null>(null)

  // Audit Trail modal (per-user via context menu)
  const [auditModal, setAuditModal] = useState<{ open: boolean; userName: string }>({ open: false, userName: '' })

  // User Audit Trail modal (global search)
  const [userAuditOpen, setUserAuditOpen] = useState(false)

  // Context menu
  const [ctxMenu, setCtxMenu] = useState<CtxMenu | null>(null)
  const ctxRef = useRef<HTMLDivElement>(null)

  const inputRef = useRef<HTMLInputElement>(null)

  // Dynamic page limit based on table container height
  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      // Tanpa opsi → pakai default calcPageLimit (rowHeight 28 = TABLE_ROW_HEIGHT
      // yang dipakai DataTable). Sebelumnya dioverride 32 sehingga baris yang muat
      // dihitung terlalu sedikit & menyisakan ruang kosong di bawah tabel.
      const rows = calcPageLimit(h)
      setLimit((prev) => {
        if (prev === rows) return prev
        setPage(1)
        return rows
      })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Close context menu on outside click — defer so the triggering event doesn't immediately close it
  useEffect(() => {
    if (!ctxMenu) return
    function close(e: MouseEvent) {
      if (ctxRef.current && ctxRef.current.contains(e.target as Node)) return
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
      const res = await apiFetch<ApiResponse>(API.allResources, {
        method: 'POST',
        body: toFormBody({
          query: q,
          start: String((p - 1) * lim),
          limit: String(lim),
        }),
      })
      setRows(res.results ?? [])
      setTotal(Number(res.total) || 0)
      setSelected(new Set())
    } catch {
      toast.error('Gagal memuat data resources')
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData(page, search, limit)
  }, [page, search, limit, fetchData])

  function handleSearch() {
    setPage(1)
    setSearch(searchInput)
  }

  function handleReset() {
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  // Checkbox helpers
  const allIds = rows.map((r) => r.user_id)
  const allChecked = allIds.length > 0 && allIds.every((id) => selected.has(id))
  const someChecked = allIds.some((id) => selected.has(id))

  function toggleAll() {
    if (allChecked) {
      setSelected((s) => { const n = new Set(s); allIds.forEach((id) => n.delete(id)); return n })
    } else {
      setSelected((s) => { const n = new Set(s); allIds.forEach((id) => n.add(id)); return n })
    }
  }

  function toggleOne(id: string) {
    setSelected((s) => {
      const n = new Set(s)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.deleteUsers, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify([...selected]) }),
      })
      if (!res.success) {
        toast.error(res.msg ?? 'Gagal menghapus data')
        return
      }
      toast.success(`${selected.size} user berhasil dihapus`)
      setDeleteConfirm(false)
      fetchData(page, search, limit)
    } catch {
      toast.error('Tidak dapat terhubung ke server')
    } finally {
      setDeleting(false)
    }
  }

  // Rows targeted by context menu: selection ∪ right-clicked row
  const ctxTargetRows = ctxMenu
    ? rows.filter((r) => selected.has(r.user_id) || r.user_id === ctxMenu.triggerRowId)
    : []

  const columns: DataTableColumn<ResourceRow>[] = [
    {
      key: '_check',
      header: (
        <input
          type="checkbox"
          checked={allChecked}
          ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked }}
          onChange={toggleAll}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
      align: 'center',
      cell: (r) => (
        <input
          type="checkbox"
          checked={selected.has(r.user_id)}
          onChange={() => toggleOne(r.user_id)}
          onClick={(e) => e.stopPropagation()}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer"
        />
      ),
    },
    {
      key: 'user_name',
      header: 'Username',
      sortable: true,
      cell: (r) => canUpdate
        ? (
          <button
            onClick={() => setEditRow({ user_id: r.user_id, user_name: r.user_name, user_nama: r.user_nama, user_aktif: r.user_aktif, group_name: r.group_name })}
            className="text-brand-600 hover:underline font-medium text-left"
          >
            {r.user_name}
          </button>
        )
        : <span className="text-gray-700">{r.user_name}</span>,
    },
    { key: 'user_nama',    header: 'Nama',      sortable: true,  cell: (r) => r.user_nama || '-' },
    { key: 'group_name',   header: 'Group',     sortable: true,  cell: (r) => r.group_name || '-' },
    { key: 'cabang_nama',  header: 'Cabang',    sortable: true,  cell: (r) => r.cabang_nama || '-' },
    { key: 'user_aktif',   header: 'Status',    align: 'center', sortable: true, cell: (r) => (
      <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
        r.user_aktif === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'
      }`}>
        {r.user_aktif || '-'}
      </span>
    )},
  ]

  return (
    <div className="p-4 h-full flex flex-col">

      {/* ── Page header ── */}
      <PageHeader
        breadcrumbs={[
          { label: 'Klinik', href: '#' },
          { label: 'Users', href: '#' },
          { label: 'All Users' },
        ]}
        title="All Users"
      />

      {/* ── Toolbar ── */}
      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={() => setAddOpen(true)} style={{ zoom: '90%' }}>
            New User
          </Button>
        )}
        {canDelete && (
          <ToolbarGhostButton
            icon={<Trash2 className="w-3.5 h-3.5 text-red-500" strokeWidth={2} />}
            disabled={selected.size === 0}
            onClick={() => { if (selected.size > 0) setDeleteConfirm(true) }}
          >
            Delete{selected.size > 0 ? ` (${selected.size})` : ''}
          </ToolbarGhostButton>
        )}
        {/* Assign BU menulis ke usergroups_bu — butuh hak ubah. */}
        {(canCreate || canUpdate) && (
          <ToolbarGhostButton
            icon={<Building2 className="w-3.5 h-3.5 text-blue-500" strokeWidth={2} />}
            disabled={selected.size === 0}
            onClick={() => {
              if (selected.size === 1) {
                const id = [...selected][0]
                const row = rows.find((r) => r.user_id === id)
                if (row) setAssignBU({ userId: id, userName: row.user_name })
              } else {
                toast.error('Pilih tepat 1 user untuk assign BU')
              }
            }}
          >
            Assign BU
          </ToolbarGhostButton>
        )}
        <ToolbarDivider />
        <label className="text-[13px] text-gray-600 flex items-center gap-2 flex-shrink-0">
          <span className="whitespace-nowrap">Cari:</span>
          <input
            ref={inputRef}
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            placeholder="Username atau nama..."
            className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[240px]"
          />
        </label>
        <ToolbarGhostButton
          icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}
          onClick={handleReset}
        >
          Reset
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton
          icon={<History className="w-3.5 h-3.5 text-purple-500" />}
          onClick={() => setUserAuditOpen(true)}
        >
          User Audit Trail
        </ToolbarGhostButton>
      </Toolbar>

      {/* ── Table ── */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<ResourceRow>
          columns={columns}
          data={rows}
          rowKey={(r) => r.user_id}
          loading={loading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          emptyMessage="Tidak ada data resource ditemukan"
          stickyHeader
          className="border-t-0 rounded-none"
          rowClassName={(r) => ctxMenu
            ? ctxMenu.triggerRowId === r.user_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : undefined}
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            setCtxMenu({ x: e.clientX, y: e.clientY, triggerRowId: row.user_id })
          }}
        />

        {/* ── Pagination ── */}
        <Pagination
          page={page}
          total={total}
          limit={limit}
          loading={loading}
          onPageChange={setPage}
          onRefresh={() => fetchData(page, search, limit)}
        />
      </div>

      {/* ── Add / Edit Modal ── */}
      <AddUserModal
        open={addOpen || !!editRow}
        onClose={() => { setAddOpen(false); setEditRow(null) }}
        onSaved={() => { setPage(1); fetchData(1, search, limit) }}
        cabang=""
        editRow={editRow}
      />

      {/* ── Delete Confirm ── */}
      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus User?"
        message={<>Anda akan menghapus <span className="font-semibold">{selected.size} user</span>. Data tidak dapat dikembalikan.</>}
        confirmText="Ya, Hapus"
        cancelText="Batal"
        variant="danger"
        loading={deleting}
      />

      {/* ── Assign BU Modal ── */}
      {assignBU && (
        <AssignBUModal
          open={!!assignBU}
          onClose={() => setAssignBU(null)}
          userId={assignBU.userId}
          userName={assignBU.userName}
          canCreate={canCreate}
          canUpdate={canUpdate}
          canDelete={canDelete}
        />
      )}

      {/* ── Context Menu ── */}
      {ctxMenu && (
        <div
          ref={ctxRef}
          onMouseDown={(e) => e.stopPropagation()}
          style={{ position: 'fixed', top: ctxMenu.y, left: ctxMenu.x, zIndex: 9999, zoom: '110%' }}
          className="min-w-[200px] bg-white border border-gray-200 rounded shadow-lg py-1 text-[13px]"
        >
          <div className="px-3 py-1.5 text-[11px] font-semibold text-gray-400 uppercase tracking-wide border-b border-gray-100 mb-1">
            Data Terpilih ({ctxTargetRows.length})
          </div>
          {(canCreate || canUpdate) && (
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-blue-50 transition-colors"
              onClick={() => {
                setCtxMenu(null)
                if (ctxTargetRows.length !== 1) {
                  toast.error('Pilih tepat 1 user untuk assign BU')
                  return
                }
                const r = ctxTargetRows[0]
                setAssignBU({ userId: r.user_id, userName: r.user_name })
              }}
            >
              <Building2 className="w-3.5 h-3.5 text-blue-500" />
              Assign BU
            </button>
          )}
          <button
            className="w-full flex items-center gap-2 px-3 py-1.5 text-gray-700 hover:bg-purple-50 transition-colors"
            onClick={() => {
              if (ctxTargetRows.length !== 1) { toast.error('Pilih tepat 1 user untuk melihat audit trail'); return }
              setCtxMenu(null)
              setAuditModal({ open: true, userName: ctxTargetRows[0].user_name })
            }}
          >
            <History className="w-3.5 h-3.5 text-purple-500" />
            Audit Trail
          </button>
          {canDelete && (
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 text-red-600 hover:bg-red-50 transition-colors"
              onClick={() => {
                setCtxMenu(null)
                setSelected(new Set(ctxTargetRows.map((r) => r.user_id)))
                setDeleteConfirm(true)
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete ({ctxTargetRows.length})
            </button>
          )}
        </div>
      )}
      <AuditTrailModal
        open={auditModal.open}
        onClose={() => setAuditModal((m) => ({ ...m, open: false }))}
        refLabel={auditModal.userName}
        endpoint={`${API.auditTrailByUsername}?username=${encodeURIComponent(auditModal.userName)}`}
      />

      <UserAuditTrailModal
        open={userAuditOpen}
        onClose={() => setUserAuditOpen(false)}
      />
    </div>
  )
}
