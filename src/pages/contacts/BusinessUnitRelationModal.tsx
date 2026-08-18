import { useEffect, useState } from 'react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'

interface BurRow {
  bur_id: string
  bur_partyid: string
  bur_bu: string
  bur_custaccount: string
  bur_klasifikasi: string
  bur_piramida: string
  bur_datecreated: string
  bur_lasttrans: string | null
  bur_aktif: string
  cabang_nama: string
}

interface ApiResponse {
  success: boolean
  total: number
  data: BurRow[]
  message?: string
}

interface Props {
  open: boolean
  onClose: () => void
  custNo: string
  custNama: string
}

export default function BusinessUnitRelationModal({ open, onClose, custNo, custNama }: Props) {
  const [rows, setRows] = useState<BurRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !custNo) return
    let aborted = false
    setLoading(true)
    setError(null)
    apiFetch<ApiResponse>(API.getBurByCustomer, {
      method: 'POST',
      body: toFormBody({ cust_no: custNo }),
    })
      .then((res) => {
        if (aborted) return
        if (res.success) setRows(res.data ?? [])
        else setError(res.message ?? 'Gagal memuat data')
      })
      .catch((e: unknown) => {
        if (aborted) return
        const msg = e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'
        setError(msg)
      })
      .finally(() => { if (!aborted) setLoading(false) })
    return () => { aborted = true }
  }, [open, custNo])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Business Unit Relation - Customer"
      subtitle={`${custNo} - ${custNama}`}
      width={780}
      centered
      footer={
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="flex flex-col px-5 py-4" style={{ minHeight: 260, zoom: '90%' }}>
        <DataTable<BurRow>
          stickyHeader={false}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={rows}
          rowKey={(r) => r.bur_id}
          emptyMessage="Belum ada relasi business unit"
          columns={[
            { key: 'cabang_nama', header: 'Cabang', sortable: true, cell: (r) => r.cabang_nama || '-' },
            { key: 'bur_datecreated', header: 'Released Date', sortable: true, cell: (r) => formatDate(r.bur_datecreated) },
            { key: 'bur_custaccount', header: 'Account', sortable: true, cell: (r) => r.bur_custaccount || '-' },
            { key: 'bur_klasifikasi', header: 'Klasifikasi', sortable: true, cell: (r) => r.bur_klasifikasi || '-' },
            { key: 'bur_piramida', header: 'Piramida', sortable: true, cell: (r) => r.bur_piramida || '-' },
            { key: 'bur_lasttrans', header: 'Last Transaction', sortable: true, cell: (r) => r.bur_lasttrans ? formatDate(r.bur_lasttrans) : '-' },
          ]}
        />
      </div>
    </Modal>
  )
}
