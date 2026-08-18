import { useEffect, useMemo, useState, useCallback } from 'react'
import { toast } from 'sonner'
import { Save } from 'lucide-react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import { usePagePerm } from '@/hooks/usePagePerm'

const PAGE_LIMIT = 5

interface CustomerNote {
  note_id: string
  note_customer: string
  note_detail: string
  note_creator: string
  note_date_create: string
  note_cabang: string
  cabang_nama: string | null
}

interface ListResponse {
  success: boolean
  results: CustomerNote[]
  message?: string
}

interface SaveResponse {
  success: boolean
  message?: string
}

interface Props {
  open: boolean
  onClose: () => void
  custNo: string
  custNama: string
  /** Dipanggil setelah save sukses agar parent bisa refresh tabel utama */
  onSaved?: () => void
}

const formatDateTime = (val?: string | null) => {
  if (!val || val === '0000-00-00 00:00:00') return '-'
  const d = new Date(val.replace(' ', 'T'))
  if (isNaN(d.getTime())) return val
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${dd}-${mm}-${yyyy} ${hh}:${mi}`
}

export default function CatatanCustomerModal({ open, onClose, custNo, custNama, onSaved }: Props) {
  // Hak dihitung dari HALAMAN yang sedang dibuka (modal ini dipakai di
  // Customers, Customer Picker, & Courtesy Call) — jadi tiap halaman memakai
  // permission-nya sendiri tanpa perlu meneruskan prop.
  const { canCreate } = usePagePerm()
  const [notes, setNotes] = useState<CustomerNote[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [detail, setDetail] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [page, setPage] = useState(1)

  // Paginasi client-side
  const pagedNotes = useMemo(() => {
    const start = (page - 1) * PAGE_LIMIT
    return notes.slice(start, start + PAGE_LIMIT)
  }, [notes, page])

  const fetchNotes = useCallback(async () => {
    if (!custNo) return
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch<ListResponse>(API.getCustomerNotes, {
        method: 'POST',
        body: toFormBody({ cust_no: custNo }),
      })
      if (res.success) setNotes(res.results ?? [])
      else setError(res.message ?? 'Gagal memuat catatan')
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'
      setError(msg)
    } finally {
      setLoading(false)
    }
  }, [custNo])

  useEffect(() => {
    if (open) {
      setDetail('')
      setPage(1)
      fetchNotes()
    }
  }, [open, fetchNotes])

  function handleAskSave() {
    if (!detail.trim()) {
      toast.error('Detail catatan tidak boleh kosong')
      return
    }
    setConfirmOpen(true)
  }

  async function handleConfirmSave() {
    setSaving(true)
    try {
      const res = await apiFetch<SaveResponse>(API.saveCustomerNote, {
        method: 'POST',
        body: toFormBody({ note_customer: custNo, note_detail: detail.trim(), client_datetime: clientDatetime() }),
      })
      if (res.success) {
        toast.success(res.message ?? 'Catatan berhasil disimpan')
        setDetail('')
        setConfirmOpen(false)
        setPage(1) // catatan baru ada di urutan pertama (ORDER BY note_id DESC)
        await fetchNotes()
        onSaved?.()
      } else {
        toast.error(res.message ?? 'Gagal menyimpan catatan')
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Catatan Customer"
        subtitle={`${custNo} - ${custNama}`}
        width={920}
        centered
        footer={
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        }
      >
        <div className="grid grid-cols-12 gap-4 px-5 py-4" style={{ minHeight: 320, zoom: '90%' }}>
          {/* Left pane — form input */}
          <div className="col-span-12 md:col-span-4 flex flex-col gap-3">
            <div className="border border-gray-200 rounded-lg p-3 bg-white">
              <label className="block text-theme-sm font-semibold text-gray-700 mb-2">
                Detail Catatan:
              </label>
              <textarea
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                rows={4}
                disabled={!canCreate}
                placeholder={canCreate ? 'Tulis catatan untuk customer...' : 'Hanya bisa membaca — butuh hak Create (C) untuk menambah catatan.'}
                className="w-full px-2.5 py-2 text-theme-sm text-gray-700 placeholder:text-gray-400 border border-gray-300 rounded-md outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-500/15 resize-none transition-colors disabled:bg-gray-50 disabled:text-gray-400"
              />
            </div>
            <div className="flex justify-start">
              <Button
                variant="primary"
                onClick={handleAskSave}
                loading={saving}
                disabled={!canCreate}
                title={canCreate ? undefined : 'Butuh hak akses Create (C) untuk menambah catatan. Daftar catatan tetap bisa dibaca.'}
                icon={<Save className="w-4 h-4" />}
                style={{ zoom: 0.85 }}
              >
                Simpan Catatan
              </Button>
            </div>
          </div>

          {/* Right pane — list */}
          <div className="col-span-12 md:col-span-8 flex flex-col min-h-0" style={{ minHeight: 280 }}>
            <DataTable<CustomerNote>
              stickyHeader={false}
              rowHeight={TABLE_ROW_HEIGHT}
              fontSize={TABLE_FONT_SIZE}
              loading={loading}
              error={error}
              data={pagedNotes}
              rowKey={(r) => r.note_id}
              emptyMessage="Belum ada catatan untuk customer ini"
              columns={[
                { key: 'note_date_create', header: 'Date', sortable: true, cell: (r) => formatDateTime(r.note_date_create) },
                { key: 'cabang_nama', header: 'Cabang', sortable: true, cell: (r) => r.cabang_nama || '-' },
                { key: 'note_detail', header: 'Catatan', sortable: true, nowrap: false, className: 'whitespace-pre-wrap', cell: (r) => r.note_detail || '-' },
                { key: 'note_creator', header: 'Creator', sortable: true, cell: (r) => r.note_creator || '-' },
              ]}
            />
            <Pagination
              page={page}
              total={notes.length}
              limit={PAGE_LIMIT}
              loading={loading}
              onPageChange={setPage}
              onRefresh={fetchNotes}
            />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => !saving && setConfirmOpen(false)}
        onConfirm={handleConfirmSave}
        loading={saving}
        title="Simpan Catatan"
        message={<>Simpan catatan untuk customer <span className="font-semibold text-gray-900">{custNama}</span>?</>}
        confirmText="Simpan"
      />
    </>
  )
}
