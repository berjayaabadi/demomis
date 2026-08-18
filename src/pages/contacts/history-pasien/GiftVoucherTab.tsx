import { useEffect, useState, useCallback } from 'react'
import { RefreshCw } from 'lucide-react'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { AddonButton } from '@/components/ui/addon-button'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'
import CabangDropdown from './CabangDropdown'

interface GvRow {
  gift_voucher_no: string
  gift_cabang: string
  gift_voucher_date_update: string
  /** Status agregat voucher (Open/Tertutup/Canceled) — bukan Issued/TopUp.
   *  Nama field mengikuti kolom DB, isinya di-override backend (getGv()). */
  gift_voucher_type: string
  /** Sisa saldo saat ini (SUM sisa lintas baris Issue+TopUp). */
  total_nilai: string
  /** Nilai saat terbit (SUM nilai) — pembanding utk tahu sudah terpakai berapa. */
  total_nilai_awal: string
  gift_voucher_keterangan: string
}

interface GvApiResponse {
  total: number
  results: GvRow[]
}

interface BurRow {
  bur_bu: string
  cabang_nama: string
}

interface BurApiResponse {
  success: boolean
  data: BurRow[]
}

interface Props {
  custNo: string
  loadToken: number
}

const PAGE_LIMIT = 10

const formatCurrency = (val?: string | number) => {
  const n = Number(val)
  if (!val || isNaN(n)) return '-'
  return new Intl.NumberFormat('id-ID').format(n)
}

export default function GiftVoucherTab({ custNo, loadToken }: Props) {
  const [cabangList, setCabangList] = useState<BurRow[]>([])
  const [cabangkode, setCabangkode] = useState('')
  const [rows, setRows] = useState<GvRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (!custNo) return
    apiFetch<BurApiResponse>(API.getBurByCustomer, {
      method: 'POST',
      body: toFormBody({ cust_no: custNo }),
    }).then((res) => {
      if (res.success && res.data?.length) {
        setCabangList(res.data)
        setCabangkode(res.data[0].bur_bu)
      } else {
        setCabangList([])
        setCabangkode('')
      }
    }).catch(() => { setCabangList([]); setCabangkode('') })
  }, [custNo, loadToken])

  const fetchData = useCallback(async (pg: number, q: string, cab: string) => {
    if (!custNo || !cab) return
    setLoading(true)
    setError(null)
    try {
      const res = await apiFetch<GvApiResponse>(API.getGv, {
        method: 'POST',
        body: toFormBody({ cust_no: custNo, cabangkode: cab, start: String((pg - 1) * PAGE_LIMIT), limit: String(PAGE_LIMIT), search: q }),
      })
      setRows(res.results ?? [])
      setTotal(res.total ?? 0)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [custNo])

  useEffect(() => { setPage(1); setSearch(''); setSearchInput('') }, [loadToken])
  useEffect(() => { if (cabangkode) fetchData(page, search, cabangkode) }, [fetchData, page, search, cabangkode, loadToken])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setPage(1) }

  const cabangOptions = cabangList.map((c) => ({ kode: c.bur_bu, nama: c.cabang_nama }))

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
            placeholder="No. voucher, tipe..."
            className="h-7 px-2 border border-gray-300 bg-white text-theme-sm text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[200px]"
          />
        </label>
        <span className="text-theme-sm text-gray-600">Cabang:</span>
        <CabangDropdown
          value={cabangkode}
          options={cabangOptions}
          onChange={(kode) => { setCabangkode(kode); setPage(1) }}
        />
        <AddonButton onClick={handleReset} icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}>
          Reset
        </AddonButton>
      </div>

      <DataTable<GvRow>
        stickyHeader={false}
        rowHeight={TABLE_ROW_HEIGHT}
        fontSize={TABLE_FONT_SIZE}
        loading={loading}
        error={error}
        data={rows}
        rowKey={(r, i) => `${r.gift_voucher_no}-${i}`}
        emptyMessage="Belum ada gift voucher"
        columns={[
          { key: 'gift_voucher_date_update', header: 'Tanggal', sortable: true, cell: (r) => formatDate(r.gift_voucher_date_update) },
          { key: 'gift_voucher_no', header: 'No. Voucher', sortable: true, cell: (r) => r.gift_voucher_no || '-' },
          { key: 'gift_voucher_type', header: 'Status', sortable: true, cell: (r) => r.gift_voucher_type || '-' },
          // Nilai Awal ditampilkan berdampingan dgn Sisa Saldo — tanpa ini
          // pasien/CS tidak bisa tahu GV sudah terpakai berapa (AllGiftCardPage
          // sudah punya keduanya, tab pasien sebelumnya hanya sisa).
          { key: 'total_nilai_awal', header: 'Nilai Awal', sortable: true, align: 'right', cell: (r) => formatCurrency(r.total_nilai_awal) },
          { key: 'total_nilai', header: 'Sisa Saldo', sortable: true, align: 'right', cell: (r) => formatCurrency(r.total_nilai) },
          { key: 'gift_voucher_keterangan', header: 'Keterangan', sortable: false, nowrap: false, className: 'max-w-[280px]', cell: (r) => (
            <span className="block truncate max-w-[280px]" title={r.gift_voucher_keterangan || ''}>{r.gift_voucher_keterangan || '-'}</span>
          )},
        ]}
      />

      <Pagination
        page={page}
        total={total}
        limit={PAGE_LIMIT}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, search, cabangkode)}
      />
    </div>
  )
}
