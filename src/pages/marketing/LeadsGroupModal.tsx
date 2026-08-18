import { useState, useEffect, useRef } from 'react'
import { X, Plus, Trash2, List } from 'lucide-react'
import { toast } from 'sonner'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'

interface LeadsGroup {
  lgroup_id: string
  lgroup_name: string
  lgroup_cabang: string
}

interface Props {
  open: boolean
  onClose: () => void
  cabang: string
  onChanged?: () => void
}

export default function LeadsGroupModal({ open, onClose, cabang, onChanged }: Props) {
  const [groups, setGroups] = useState<LeadsGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [inputName, setInputName] = useState('')
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<LeadsGroup | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    loadGroups()
    setTimeout(() => inputRef.current?.focus(), 100)
  }, [open, cabang])

  async function loadGroups() {
    setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; results: LeadsGroup[] }>(API.leadsGroupList, {
        method: 'POST',
        body: toFormBody({ cabang }),
      })
      if (res.success) setGroups(res.results ?? [])
    } catch {
      toast.error('Gagal memuat data group')
    } finally {
      setLoading(false)
    }
  }

  async function handleAdd() {
    const name = inputName.trim()
    if (!name) { toast.error('Nama group tidak boleh kosong'); return }
    setSaving(true)
    try {
      const res = await apiFetch<{ success: boolean; msg: string; lgroup_id: string }>(API.leadsGroupInsert, {
        method: 'POST',
        body: toFormBody({ lgroup_name: name, lgroup_cabang: cabang }),
      })
      if (res.success) {
        setInputName('')
        setGroups((prev) => [...prev, { lgroup_id: res.lgroup_id, lgroup_name: name, lgroup_cabang: cabang }]
          .sort((a, b) => a.lgroup_name.localeCompare(b.lgroup_name)))
        toast.success(res.msg || 'Group ditambahkan')
        onChanged?.()
        inputRef.current?.focus()
      } else {
        toast.error(res.msg || 'Gagal menambahkan group')
      }
    } catch {
      toast.error('Gagal menambahkan group')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    setDeletingId(deleteTarget.lgroup_id)
    try {
      const res = await apiFetch<{ success: boolean; msg: string }>(API.leadsGroupDelete, {
        method: 'POST',
        body: toFormBody({ lgroup_id: deleteTarget.lgroup_id }),
      })
      if (res.success) {
        setGroups((prev) => prev.filter((g) => g.lgroup_id !== deleteTarget.lgroup_id))
        toast.success(res.msg || 'Group dihapus')
        onChanged?.()
      } else {
        toast.error(res.msg || 'Gagal menghapus group')
      }
    } catch {
      toast.error('Gagal menghapus group')
    } finally {
      setDeletingId(null)
      setDeleteTarget(null)
    }
  }

  const columns: DataTableColumn<LeadsGroup>[] = [
    {
      key: 'lgroup_name',
      header: 'Nama Group',
      cell: (row) => row.lgroup_name,
    },
    {
      key: '_action',
      header: '',
      align: 'center',
      className: 'w-10',
      cell: (row) => (
        <button
          onClick={() => setDeleteTarget(row)}
          disabled={deletingId === row.lgroup_id}
          className="flex items-center justify-center w-6 h-6 rounded hover:bg-red-50 text-gray-400 hover:text-red-500 transition-colors disabled:opacity-40"
          title="Hapus"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      ),
    },
  ]

  if (!open) return null

  return (
    <>
      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Hapus Group?"
        message={<>Anda akan menghapus group <span className="font-semibold">{deleteTarget?.lgroup_name}</span>. Data tidak dapat dikembalikan.</>}
        confirmText="Ya, Hapus"
        cancelText="Batal"
        variant="danger"
        loading={!!deletingId}
      />
      <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/40">
        <div className="bg-white rounded-lg shadow-xl flex flex-col" style={{ width: 560, maxHeight: '80vh', zoom: '110%' }}>
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200">
            <div className="flex items-center gap-2 font-semibold text-gray-800 text-[15px]">
              <List className="w-4 h-4 text-brand-500" />
              Leads Group
              {cabang && <span className="text-[13px] font-normal text-gray-400 ml-1">— {cabang}</span>}
            </div>
            <button onClick={onClose} className="p-1 rounded hover:bg-gray-100 transition-colors">
              <X className="w-4 h-4 text-gray-500" />
            </button>
          </div>

          {/* Body */}
          <div className="flex gap-4 p-5 flex-1 min-h-0">
            {/* Left: input tambah */}
            <div className="flex flex-col gap-2 w-[180px] flex-shrink-0">
              <label className="text-[13px] font-medium text-gray-700">Nama Group</label>
              <input
                ref={inputRef}
                type="text"
                value={inputName}
                onChange={(e) => setInputName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
                placeholder="Nama group baru..."
                className="h-8 px-2.5 border border-gray-300 rounded text-[13px] text-gray-800 focus:outline-none focus:border-brand-400 w-full"
              />
              <Button
                variant="primary"
                onClick={handleAdd}
                disabled={saving || !inputName.trim()}
                loading={saving}
                icon={<Plus className="w-3.5 h-3.5" />}
              >
                {saving ? 'Menyimpan...' : 'Tambah'}
              </Button>
            </div>

            {/* Right: tabel */}
            <div className="flex-1 flex flex-col min-h-0">
              <DataTable
                columns={columns}
                data={groups}
                rowKey={(row) => row.lgroup_id}
                fontSize={TABLE_FONT_SIZE}
                rowHeight={TABLE_ROW_HEIGHT}
                loading={loading}
                emptyMessage="Belum ada group untuk cabang ini"
                stickyHeader
              />
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
