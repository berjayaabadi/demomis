import { useState, useEffect, useCallback, useRef } from 'react'
import { Search, RefreshCw, History } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDateTime } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

interface AvgCostRow {
  iac_id:           string
  iac_produk_id:    string
  iac_produk_kode:  string
  iac_produk_nama:  string | null
  iac_stok:         string | number
  iac_cost_amount:  string | number
  iac_cabang:       string
  iac_datecreated:  string | null
  iac_createdby:    string | null
  iac_dateupdated:  string | null
  iac_updatedby:    string | null
}

interface ApiResponse { success: boolean; total: number; results: AvgCostRow[] }

interface HistoryRow {
  iach_id:          string
  iach_cost_old:    string | number
  iach_cost_new:    string | number
  iach_stok:        string | number
  iach_source_type: string | null
  iach_source_ref:  string | null
  iach_keterangan:  string | null
  iach_datecreated: string | null
  iach_createdby:   string | null
}

interface ApiHistoryResponse { success: boolean; results: HistoryRow[] }

function fmtRp(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 0 })
}

function fmtQty(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  // Buang trailing ,0000 tapi tetap tampilkan pecahan kalau ada.
  return n.toLocaleString('id-ID', { maximumFractionDigits: 4 })
}

export default function InventoryAvgCostPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const [data, setData]   = useState<AvgCostRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [histOpen, setHistOpen]       = useState(false)
  const [histRow, setHistRow]         = useState<AvgCostRow | null>(null)
  const [histData, setHistData]       = useState<HistoryRow[]>([])
  const [histLoading, setHistLoading] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  // Dynamic page limit
  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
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

  const fetchData = useCallback(async (pg: number, cab: string, q: string, lim: number) => {
    if (!cab) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = {
        cabang: cab,
        start:  String((pg - 1) * lim),
        limit:  String(lim),
      }
      if (q) body.query = q

      const r = await apiFetch<ApiResponse>(API.inventoryAvgCostList, {
        method: 'POST',
        body: toFormBody(body),
      })
      if (!r.success) {
        setError('Gagal memuat data.')
        setData([])
        setTotal(0)
      } else {
        setData(r.results ?? [])
        setTotal(r.total ?? 0)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selectedCabang) fetchData(page, selectedCabang, search, limit)
  }, [fetchData, page, selectedCabang, search, limit])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setPage(1) }

  async function openHistory(row: AvgCostRow) {
    setHistRow(row)
    setHistOpen(true)
    setHistData([])
    setHistLoading(true)
    try {
      const r = await apiFetch<ApiHistoryResponse>(`${API.inventoryAvgCostHistory}?iac_id=${row.iac_id}`, { cache: 'no-store' })
      if (r.success) setHistData(r.results ?? [])
    } catch { /* ignore */ }
    finally { setHistLoading(false) }
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Average Cost' }]}
        title="Inventory Average Cost"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => { setSelectedCabang(kode); setPage(1) }}
          />
        }
      />

      <Toolbar className="border-gray-300">
        <ToolbarSearch
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Cari kode / nama produk..."
        />
        <Button size="sm" icon={<Search className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={handleSearch} style={{ zoom: '90%' }}>
          Cari
        </Button>
        <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={handleReset} style={{ zoom: '90%' }}>
          Reset
        </Button>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<AvgCostRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.iac_id}
          emptyMessage={selectedCabang ? 'Tidak ada data pada cabang ini.' : 'Pilih cabang untuk menampilkan data.'}
          onRowClick={(r) => openHistory(r)}
          columns={[
            { key: 'iac_produk_kode', header: 'Kode Produk', className: 'w-[120px]', cell: (r) => <span className="font-mono text-brand-600">{r.iac_produk_kode}</span> },
            { key: 'iac_produk_nama', header: 'Nama Produk', nowrap: false, cell: (r) => <span className="text-gray-800">{r.iac_produk_nama || '-'}</span> },
            { key: 'iac_stok', header: 'Stok', className: 'w-[100px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtQty(r.iac_stok)}</span> },
            { key: 'iac_cost_amount', header: 'Cost Amount', className: 'w-[130px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{fmtRp(r.iac_cost_amount)}</span> },
            { key: 'iac_cabang', header: 'Cabang', className: 'w-[80px]', align: 'center', cell: (r) => <span className="font-mono text-gray-600">{r.iac_cabang}</span> },
            { key: 'iac_datecreated', header: 'Date Created', className: 'w-[140px]', cell: (r) => <span className="text-gray-500 text-xs">{formatDateTime(r.iac_datecreated)}</span> },
            { key: 'iac_createdby', header: 'Created By', className: 'w-[120px]', cell: (r) => <span className="text-gray-400 text-xs">{r.iac_createdby || '-'}</span> },
            { key: 'iac_dateupdated', header: 'Date Updated', className: 'w-[140px]', cell: (r) => <span className="text-gray-500 text-xs">{r.iac_dateupdated ? formatDateTime(r.iac_dateupdated) : '-'}</span> },
            { key: 'iac_updatedby', header: 'Updated By', className: 'w-[120px]', cell: (r) => <span className="text-gray-400 text-xs">{r.iac_updatedby || '-'}</span> },
          ]}
        />
      </div>

      <Pagination
        page={page}
        total={total}
        limit={limit}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, selectedCabang, search, limit)}
      />

      <Modal
        open={histOpen}
        onClose={() => setHistOpen(false)}
        title="Riwayat Average Cost"
        subtitle={histRow ? `${histRow.iac_produk_kode} - ${histRow.iac_produk_nama ?? ''}` : undefined}
        width={860}
        centered
        bodyPadding={false}
      >
        <div className="px-5 pt-4 pb-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
            <History className="w-3.5 h-3.5 text-brand-500" /> Perubahan Cost (terbaru di atas)
          </div>
        </div>
        {histLoading && <div className="text-center text-gray-400 text-[12px] pb-4">Memuat...</div>}
        {!histLoading && histData.length === 0 && (
          <div className="text-center text-gray-400 text-[12px] pb-4">Belum ada riwayat perubahan cost.</div>
        )}
        {!histLoading && histData.length > 0 && (
          <div className="border-t border-gray-200 overflow-x-auto">
            <table className="w-full text-[12px] table-fixed">
              <colgroup>
                <col className="w-[140px]" />
                <col className="w-[110px]" />
                <col className="w-[110px]" />
                <col className="w-[90px]" />
                <col className="w-[120px]" />
                <col className="w-[120px]" />
                <col />
                <col className="w-[110px]" />
              </colgroup>
              <thead className="bg-gray-50/70">
                <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                  <th className="px-3 py-1.5 font-semibold">Tanggal</th>
                  <th className="px-3 py-1.5 font-semibold text-right">Cost Lama</th>
                  <th className="px-3 py-1.5 font-semibold text-right">Cost Baru</th>
                  <th className="px-3 py-1.5 font-semibold text-right">Stok</th>
                  <th className="px-3 py-1.5 font-semibold">Sumber</th>
                  <th className="px-3 py-1.5 font-semibold">Ref</th>
                  <th className="px-3 py-1.5 font-semibold">Keterangan</th>
                  <th className="px-3 py-1.5 font-semibold">Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {histData.map((h) => (
                  <tr key={h.iach_id}>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDateTime(h.iach_datecreated)}</td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-500 text-right">{fmtRp(h.iach_cost_old)}</td>
                    <td className="px-3 py-1.5 tabular-nums font-semibold text-gray-900 text-right">{fmtRp(h.iach_cost_new)}</td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600 text-right">{fmtQty(h.iach_stok)}</td>
                    <td className="px-3 py-1.5 text-gray-700 truncate" title={h.iach_source_type || '-'}>{h.iach_source_type || '-'}</td>
                    <td className="px-3 py-1.5 font-mono text-gray-600 truncate" title={h.iach_source_ref || '-'}>{h.iach_source_ref || '-'}</td>
                    <td className="px-3 py-1.5 text-gray-600 truncate" title={h.iach_keterangan || '-'}>{h.iach_keterangan || '-'}</td>
                    <td className="px-3 py-1.5 text-gray-500 truncate" title={h.iach_createdby || '-'}>{h.iach_createdby || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  )
}
