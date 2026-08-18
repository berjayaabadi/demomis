import { useEffect, useState, useCallback } from 'react'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'

interface BurRow {
  bur_id: string
  bur_partyid: string
  bur_custaccount: string
  bur_bu: string
  cabang_nama: string
  bur_klasifikasi: string
  bur_piramida: string
  bur_datecreated: string
  bur_lasttrans: string
  [key: string]: string
}

interface ApiResponse {
  success: boolean
  total: number
  data: BurRow[]
  message?: string
}

interface Props {
  custNo: string
  loadToken: number
}

export default function BurTab({ custNo, loadToken }: Props) {
  const [rows, setRows] = useState<BurRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    if (!custNo) return
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch<ApiResponse>(API.getBurByCustomer, {
        method: 'POST',
        body: toFormBody({ cust_no: custNo }),
      })
      if (res.success) { setRows(res.data ?? []) }
      else { setError(res.message ?? 'Gagal memuat data'); setRows([]) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [custNo])

  useEffect(() => { fetchData() }, [fetchData, loadToken])

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <DataTable<BurRow>
        stickyHeader={false}
        rowHeight={TABLE_ROW_HEIGHT}
        fontSize={TABLE_FONT_SIZE}
        loading={loading}
        error={error}
        data={rows}
        rowKey={(r, i) => `${r.bur_id ?? i}`}
        emptyMessage="Belum ada business unit relation"
        columns={[
          { key: 'cabang_nama', header: 'Cabang', sortable: true, cell: (r) => r.cabang_nama || '-' },
          { key: 'bur_custaccount', header: 'Account', sortable: true, cell: (r) => r.bur_custaccount || '-' },
          { key: 'bur_klasifikasi', header: 'Klasifikasi', sortable: true, cell: (r) => r.bur_klasifikasi || '-' },
          { key: 'bur_piramida', header: 'Piramida', sortable: true, cell: (r) => r.bur_piramida || '-' },
          { key: 'bur_datecreated', header: 'Released Date', sortable: true, cell: (r) => formatDate(r.bur_datecreated) },
          { key: 'bur_lasttrans', header: 'Last Trans', sortable: true, cell: (r) => formatDate(r.bur_lasttrans) },
        ]}
      />
    </div>
  )
}
