import { useEffect, useState, useCallback } from 'react'
import { RefreshCw } from 'lucide-react'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { AddonButton } from '@/components/ui/addon-button'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'

interface CatatanRow {
  note_id: string
  note_customer: string
  note_detail: string
  note_creator: string
  note_cabang: string
  cabang_nama: string
  note_date?: string
  note_created_at?: string
}

interface ApiResponse {
  success: boolean
  results: CatatanRow[]
  message?: string
}

interface Props {
  custNo: string
  loadToken: number
}

export default function CatatanTab({ custNo, loadToken }: Props) {
  const [allRows, setAllRows] = useState<CatatanRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')

  const fetchData = useCallback(async (q: string) => {
    if (!custNo) return
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch<ApiResponse>(API.getCustomerNotes, {
        method: 'POST',
        body: toFormBody({ cust_no: custNo, search: q }),
      })
      if (res.success) { setAllRows(res.results ?? []) }
      else { setError(res.message ?? 'Gagal memuat data'); setAllRows([]) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [custNo])

  useEffect(() => { setSearch(''); setSearchInput('') }, [loadToken])
  useEffect(() => { fetchData(search) }, [fetchData, search, loadToken])

  function handleSearch() { setSearch(searchInput) }
  function handleReset() { setSearchInput(''); setSearch('') }

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="flex items-center gap-2 px-3 py-2 bg-gray-50 border-x border-t border-gray-300 rounded-t-lg flex-shrink-0">
        <label className="text-theme-sm text-gray-600 flex items-center gap-2">
          <span>Cari:</span>
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            placeholder="Catatan, pembuat, cabang..."
            className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[220px]"
          />
        </label>
        <AddonButton onClick={handleReset} icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}>
          Reset
        </AddonButton>
      </div>

      <DataTable<CatatanRow>
        stickyHeader={false}
        rowHeight={TABLE_ROW_HEIGHT}
        fontSize={TABLE_FONT_SIZE}
        loading={loading}
        error={error}
        data={allRows}
        rowKey={(r, i) => `${r.note_id ?? i}`}
        emptyMessage="Belum ada catatan customer"
        columns={[
          { key: 'note_created_at', header: 'Tanggal', sortable: true, cell: (r) => formatDate(r.note_created_at ?? r.note_date) },
          { key: 'note_detail', header: 'Catatan', sortable: false, nowrap: false, className: 'max-w-[400px]', cell: (r) => (
            <span className="block truncate max-w-[400px]" title={r.note_detail || ''}>{r.note_detail || '-'}</span>
          )},
          { key: 'cabang_nama', header: 'Cabang', sortable: true, cell: (r) => r.cabang_nama || '-' },
          { key: 'note_creator', header: 'Dibuat Oleh', sortable: true, cell: (r) => r.note_creator || '-' },
        ]}
      />
    </div>
  )
}
