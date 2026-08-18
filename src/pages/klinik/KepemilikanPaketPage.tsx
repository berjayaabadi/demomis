import { useState, useEffect, useCallback, useRef } from 'react'
import { Search, RefreshCw, Package, Users, Trash2, History } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { SelectSearch } from '@/components/ui/select-search'
import AuditTrailModal from '@/components/ui/audit-trail-modal'
import EllipsisTooltip from '@/components/ui/ellipsis-tooltip'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { usePermissions } from '@/context/PermissionContext'
import { formatDate, formatDateTime } from '@/lib/date'
import { toast } from 'sonner'

// ── Types ────────────────────────────────────────────────────────────────────

const MENU_PATH = '/klinik/kepemilikan-paket'

interface KepemilikanRow {
  dpaket_id:          string
  dpaket_salesorder:  string | null
  dpaket_kadaluarsa:  string | null
  dpaket_status:      string
  dpaket_jumlah:      string
  dpaket_total:       string | number
  dpaket_date_create: string | null
  dpaket_date_update: string | null
  jpaket_custaccount: string | null
  jpaket_custno:      string | null
  jpaket_tanggal:     string | null
  paket_kode:         string | null
  paket_nama:         string | null
  cust_nama:          string | null
  sisa_qty:           number
  sisa_rupiah:        number
  total_qty:          number
  display_status:     string
}

interface ApiResponse { success: boolean; total: number; results: KepemilikanRow[] }

interface HeaderDetail {
  dpaket_id:         string
  dpaket_paket:      string
  paket_kode:        string | null
  paket_nama:        string | null
  dpaket_jumlah:     string
  dpaket_harga:      string
  dpaket_total:      string
  dpaket_status:     string
  dpaket_kadaluarsa: string | null
}

interface LineDetail {
  dpaket_id:          string
  dpaket_paket:       string
  rawat_nama:         string | null
  dpaket_jumlah:      string
  dpaket_harga:       string
  dpaket_total:       string
  dpaket_status:      string
  dpaket_kadaluarsa:  string | null
  dpaket_date_create: string | null
  dpaket_date_update: string | null
  dpaket_salesgroup:  string | null
}

interface ApiDetailResponse { success: boolean; header: HeaderDetail | null; lines: LineDetail[] }

interface PemakaiRow {
  pemakai_id:       number | null
  pemakai_cust_acc: string
  pemakai_party_id: string | null
  pemakai_nama:     string | null
  is_pembeli:       boolean
}

interface ApiPemakaiListResponse { success: boolean; message?: string; results: PemakaiRow[] }

interface CustSearchResult { cust_acc: string | null; party_id: string | null; cust_nama: string; cust_hp: string | null }

function fmtRp(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 0 })
}

const STATUS_BADGE: Record<string, string> = {
  Aktif:          'text-green-600 bg-green-50',
  'Tidak Aktif':  'text-red-600 bg-red-50',
  Open:           'text-blue-600 bg-blue-50',
  Invoiced:       'text-blue-600 bg-blue-50',
  Invoice:        'text-purple-600 bg-purple-50',
  Closed:         'text-gray-600 bg-gray-100',
  Batal:          'text-red-600 bg-red-50',
  'On Order':     'text-amber-600 bg-amber-50',
}

export default function KepemilikanPaketPage() {
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()
  const { canDo } = usePermissions()
  const canSeeRupiah = canDo(MENU_PATH, 'S')
  const [showRupiah, setShowRupiah] = useState(false)

  const [data, setData]   = useState<KepemilikanRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [detailOpen, setDetailOpen]       = useState(false)
  const [detailRow, setDetailRow]         = useState<KepemilikanRow | null>(null)
  const [detailHeader, setDetailHeader]   = useState<HeaderDetail | null>(null)
  const [detailLines, setDetailLines]     = useState<LineDetail[]>([])
  const [detailLoading, setDetailLoading] = useState(false)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selectedRow = data.find((r) => r.dpaket_id === selectedId) ?? null

  const [pemakaiOpen, setPemakaiOpen]       = useState(false)
  const [pemakaiRows, setPemakaiRows]       = useState<PemakaiRow[]>([])
  const [pemakaiLoading, setPemakaiLoading] = useState(false)
  const [pemakaiAddOpts, setPemakaiAddOpts] = useState<{ value: string; label: string; sublabel: string; party: string; nama: string }[]>([])
  const [pemakaiDeletingId, setPemakaiDeletingId] = useState<number | null>(null)
  const [pemakaiToDelete, setPemakaiToDelete]     = useState<PemakaiRow | null>(null)

  const [auditOpen, setAuditOpen] = useState(false)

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

      const r = await apiFetch<ApiResponse>(API.kepemilikanPaketList, {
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

  async function openDetail(row: KepemilikanRow) {
    setDetailRow(row)
    setDetailOpen(true)
    setDetailHeader(null)
    setDetailLines([])
    setDetailLoading(true)
    try {
      const r = await apiFetch<ApiDetailResponse>(`${API.kepemilikanPaketDetail}?dpaket_id=${row.dpaket_id}`, { cache: 'no-store' })
      if (r.success) {
        setDetailHeader(r.header)
        setDetailLines(r.lines ?? [])
      }
    } catch { /* ignore */ }
    finally { setDetailLoading(false) }
  }

  async function openPemakaiModal() {
    if (!selectedRow) return
    setPemakaiOpen(true)
    setPemakaiRows([])
    setPemakaiLoading(true)
    try {
      const r = await apiFetch<ApiPemakaiListResponse>(
        `${API.kepemilikanPaketPemakaiList}?dpaket_salesorder=${encodeURIComponent(selectedRow.dpaket_salesorder ?? '')}`,
        { cache: 'no-store' },
      )
      if (r.success) setPemakaiRows(r.results ?? [])
      else toast.error(r.message || 'Gagal memuat data pemakai.')
    } catch { toast.error('Tidak dapat terhubung ke server') }
    finally { setPemakaiLoading(false) }
  }

  const searchPemakaiAdd = useCallback((q: string) => {
    if (!selectedCabang) return
    apiFetch<{ success: boolean; results: CustSearchResult[] }>(`${API.posCustomerSearch}?cabang=${selectedCabang}&query=${encodeURIComponent(q)}`)
      .then((r) => {
        if (r.success) setPemakaiAddOpts(r.results.map((c) => ({
          value: c.cust_acc ?? '',
          label: `${c.cust_acc} — ${c.cust_nama}`,
          sublabel: `${c.cust_nama}${c.cust_hp ? ' · ' + c.cust_hp : ''} · Party ${c.party_id}`,
          party: c.party_id ?? '', nama: c.cust_nama,
        })))
      }).catch(() => {})
  }, [selectedCabang])

  async function addPemakai(custAccVal: string) {
    if (!custAccVal || !selectedRow) return
    if (pemakaiRows.some((p) => p.pemakai_cust_acc === custAccVal)) {
      toast.error('Customer ini sudah terdaftar sbg pemakai.')
      return
    }
    const o = pemakaiAddOpts.find((x) => x.value === custAccVal)
    try {
      const r = await apiFetch<{ success: boolean; message?: string }>(API.kepemilikanPaketPemakaiAdd, {
        method: 'POST',
        body: toFormBody({
          dpaket_salesorder: selectedRow.dpaket_salesorder ?? '',
          cust_acc: custAccVal,
          party_id: o?.party ?? '',
          nama: o?.nama ?? '',
        }),
      })
      if (r.success) {
        toast.success('Pemakai paket ditambahkan.')
        setPemakaiRows((prev) => [...prev, {
          pemakai_id: null, pemakai_cust_acc: custAccVal, pemakai_party_id: o?.party ?? null, pemakai_nama: o?.nama ?? null, is_pembeli: false,
        }])
      } else {
        toast.error(r.message || 'Gagal menambahkan pemakai.')
      }
    } catch { toast.error('Tidak dapat terhubung ke server') }
  }

  async function confirmRemovePemakai() {
    const p = pemakaiToDelete
    if (!p?.pemakai_id) return
    setPemakaiDeletingId(p.pemakai_id)
    try {
      const r = await apiFetch<{ success: boolean; message?: string }>(API.kepemilikanPaketPemakaiDelete, {
        method: 'POST',
        body: toFormBody({ pemakai_id: String(p.pemakai_id) }),
      })
      if (r.success) {
        toast.success('Pemakai paket dihapus.')
        setPemakaiRows((prev) => prev.filter((x) => x.pemakai_id !== p.pemakai_id))
        setPemakaiToDelete(null)
      } else {
        toast.error(r.message || 'Gagal menghapus pemakai.')
      }
    } catch { toast.error('Tidak dapat terhubung ke server') }
    finally { setPemakaiDeletingId(null) }
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Klinik', href: '#' }, { label: 'Kepemilikan Paket' }]}
        title="Kepemilikan Paket"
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
          placeholder="Cari nama/kode paket, no. customer, nama customer..."
        />
        <Button size="sm" icon={<Search className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={handleSearch} style={{ zoom: '90%' }}>
          Cari
        </Button>
        <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={handleReset} style={{ zoom: '90%' }}>
          Reset
        </Button>

        <ToolbarDivider />
        <Button
          size="sm"
          variant="outline"
          disabled={!selectedRow}
          icon={<Users className="w-3.5 h-3.5" strokeWidth={2.5} />}
          onClick={openPemakaiModal}
          style={{ zoom: '90%' }}
        >
          Pemakai Paket
        </Button>
        <Button
          size="sm"
          variant="outline"
          icon={<History className="w-3.5 h-3.5 text-purple-500" strokeWidth={2.5} />}
          onClick={() => setAuditOpen(true)}
          style={{ zoom: '90%' }}
        >
          Audit Trail
        </Button>

        {canSeeRupiah && (
          <>
            <ToolbarDivider />
            <label className="flex items-center gap-1.5 text-[12px] text-gray-600 cursor-pointer select-none" style={{ zoom: '90%' }}>
              <input
                type="checkbox"
                checked={showRupiah}
                onChange={(e) => setShowRupiah(e.target.checked)}
                className="cursor-pointer"
              />
              Tampilkan Rupiah
            </label>
          </>
        )}
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<KepemilikanRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.dpaket_id}
          emptyMessage={selectedCabang ? 'Tidak ada data kepemilikan paket pada cabang ini.' : 'Pilih cabang untuk menampilkan data.'}
          onRowClick={(r) => openDetail(r)}
          columns={[
            {
              key: '_select', header: '', className: 'w-[36px]', align: 'center',
              cell: (r) => (
                <input
                  type="checkbox"
                  checked={selectedId === r.dpaket_id}
                  onChange={() => setSelectedId((prev) => (prev === r.dpaket_id ? null : r.dpaket_id))}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer"
                />
              ),
            },
            { key: 'jpaket_custaccount', header: 'No. Customer', className: 'w-[110px] max-w-[110px]', cell: (r) => <EllipsisTooltip text={r.jpaket_custaccount || '-'} className="font-mono text-gray-600" /> },
            { key: 'cust_nama', header: 'Nama Customer', className: 'max-w-0', cell: (r) => <EllipsisTooltip text={r.cust_nama || '-'} className="text-gray-800" /> },
            { key: 'dpaket_salesorder', header: 'No. SO', cell: (r) => <span className="font-mono text-gray-600">{r.dpaket_salesorder || '-'}</span> },
            { key: 'paket_kode', header: 'Kode Paket', className: 'w-[100px] max-w-[100px]', cell: (r) => <EllipsisTooltip text={r.paket_kode || '-'} className="font-mono text-gray-600" /> },
            { key: 'paket_nama', header: 'Nama Paket', cell: (r) => <span className="font-medium text-brand-600">{r.paket_nama || '-'}</span> },
            {
              key: 'sisa_qty', header: 'Sisa', className: 'w-[90px] text-right', align: 'right',
              cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{r.sisa_qty} / {r.total_qty}</span>,
            },
            ...(canSeeRupiah && showRupiah ? [{
              key: 'sisa_rupiah', header: 'Sisa (Rp)', className: 'w-[130px] text-right', align: 'right' as const,
              cell: (r: KepemilikanRow) => <span className="tabular-nums font-semibold text-gray-900">{fmtRp(r.sisa_rupiah)}</span>,
            }] : []),
            { key: 'dpaket_kadaluarsa', header: 'Kadaluarsa', className: 'w-[100px]', cell: (r) => formatDate(r.dpaket_kadaluarsa) },
            {
              key: 'display_status', header: 'Status', className: 'w-[100px]', align: 'center',
              cell: (r) => (
                <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${STATUS_BADGE[r.display_status] ?? 'text-gray-600 bg-gray-100'}`}>
                  {r.display_status}
                </span>
              ),
            },
            { key: 'dpaket_date_update', header: 'Date Update', className: 'w-[140px]', cell: (r) => <span className="text-gray-500 text-xs">{r.dpaket_date_update ? formatDateTime(r.dpaket_date_update) : '-'}</span> },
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
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title="Isi Paket"
        subtitle={detailRow?.paket_nama ?? undefined}
        width={1080}
        maxHeight="80vh"
        centered
        bodyPadding={false}
      >
        <div className="px-5 pt-4 pb-2">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
              <Package className="w-3.5 h-3.5 text-brand-500" /> Daftar Treatment / Produk dalam Paket
            </div>
            {canSeeRupiah && (
              <label className="flex items-center gap-1.5 text-[11px] text-gray-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showRupiah}
                  onChange={(e) => setShowRupiah(e.target.checked)}
                  className="cursor-pointer"
                />
                Tampilkan Rupiah
              </label>
            )}
          </div>
          {detailLoading && <div className="text-center text-gray-400 text-[12px] py-6">Memuat...</div>}
          {!detailLoading && detailHeader && (
            <div className="mb-3 flex items-center gap-x-4 text-[12px] text-gray-600 whitespace-nowrap overflow-hidden">
              <span>No. SO: <span className="font-medium text-gray-800 font-mono">{detailRow?.dpaket_salesorder || '-'}</span></span>
              <span>Kode Paket: <span className="font-medium text-gray-800">{detailHeader.paket_kode}</span></span>
              <span>Qty: <span className="font-medium text-gray-800">{detailHeader.dpaket_jumlah}</span></span>
              {canSeeRupiah && showRupiah && (
                <span>Total: <span className="font-medium text-gray-800 font-mono">Rp {fmtRp(detailHeader.dpaket_total)}</span></span>
              )}
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${STATUS_BADGE[detailHeader.dpaket_status] ?? 'text-gray-600 bg-gray-100'}`}>
                {detailHeader.dpaket_status}
              </span>
            </div>
          )}
        </div>
        {!detailLoading && detailLines.length === 0 && (
          <div className="text-center text-gray-400 text-[12px] pb-4">Isi paket tidak ditemukan.</div>
        )}
        {!detailLoading && detailLines.length > 0 && (
          <div className="border-t border-gray-200 overflow-x-auto px-5 pb-5">
            <table className="w-full text-[12px] table-fixed">
              <colgroup>
                <col className="w-[90px]" />
                <col />
                <col className="w-[60px]" />
                {canSeeRupiah && showRupiah && <col className="w-[110px]" />}
                <col className="w-[160px]" />
                <col className="w-[100px]" />
                <col className="w-[110px]" />
                <col className="w-[140px]" />
              </colgroup>
              <thead className="bg-gray-50/70">
                <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                  <th className="px-3 py-1.5 font-semibold">Kode</th>
                  <th className="px-3 py-1.5 font-semibold">Nama Treatment</th>
                  <th className="px-3 py-1.5 font-semibold text-right">Qty</th>
                  {canSeeRupiah && showRupiah && <th className="px-3 py-1.5 font-semibold text-right">Harga</th>}
                  <th className="px-3 py-1.5 font-semibold">Sales Group</th>
                  <th className="px-3 py-1.5 font-semibold">Status</th>
                  <th className="px-3 py-1.5 font-semibold">Kadaluarsa</th>
                  <th className="px-3 py-1.5 font-semibold">Tgl Pemakaian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {detailLines.map((l) => (
                  <tr key={l.dpaket_id}>
                    <td className="px-3 py-1.5"><EllipsisTooltip text={l.dpaket_paket} className="font-mono text-gray-700" /></td>
                    <td className="px-3 py-1.5"><EllipsisTooltip text={l.rawat_nama || '-'} className="text-gray-700" /></td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600 text-right">{l.dpaket_jumlah}</td>
                    {canSeeRupiah && showRupiah && (
                      <td className="px-3 py-1.5 tabular-nums text-gray-700 text-right">{fmtRp(l.dpaket_harga)}</td>
                    )}
                    <td className="px-3 py-1.5"><EllipsisTooltip text={l.dpaket_salesgroup || '-'} className="text-gray-600" /></td>
                    <td className="px-3 py-1.5">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${STATUS_BADGE[l.dpaket_status] ?? 'text-gray-600 bg-gray-100'}`}>
                        {l.dpaket_status}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(l.dpaket_kadaluarsa)}</td>
                    {/* Open = belum dipakai; dpaket_date_update cuma stempel ubah baris,
                        jadi jangan ditampilkan sbg tgl pemakaian. */}
                    <td className="px-3 py-1.5 tabular-nums text-gray-600">
                      {l.dpaket_status === 'Open' || !l.dpaket_date_update ? '-' : formatDateTime(l.dpaket_date_update)}
                    </td>
                  </tr>
                ))}
              </tbody>
              {canSeeRupiah && showRupiah && (
                <tfoot>
                  <tr className="border-t border-gray-200">
                    <td className="px-3 py-1.5" />
                    <td className="px-3 py-1.5 text-right font-semibold text-gray-700">Total</td>
                    <td className="px-3 py-1.5" />
                    <td className="px-3 py-1.5 tabular-nums text-right font-semibold text-gray-900">
                      {fmtRp(detailLines.reduce((sum, l) => sum + (parseFloat(l.dpaket_harga) || 0), 0))}
                    </td>
                    <td className="px-3 py-1.5" />
                    <td className="px-3 py-1.5" />
                    <td className="px-3 py-1.5" />
                    <td className="px-3 py-1.5" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </Modal>

      <Modal
        open={pemakaiOpen}
        onClose={() => setPemakaiOpen(false)}
        title="Pemakai Paket"
        subtitle={selectedRow?.paket_nama ?? undefined}
        width={560}
        centered
        bodyPadding
        footer={
          <div className="flex items-center justify-end w-full">
            <Button variant="ghost" size="sm" onClick={() => setPemakaiOpen(false)}>Tutup</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-gray-500">
            Customer yang berhak memakai/redeem paket ini. Pembeli otomatis terdaftar; tambahkan pemakai lain bila paket ini boleh dipakai orang lain.
          </p>
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <SelectSearch
                value="" options={pemakaiAddOpts.filter((o) => !pemakaiRows.some((p) => p.pemakai_cust_acc === o.value))}
                onChange={addPemakai} onSearch={searchPemakaiAdd}
                placeholder="Cari customer utk ditambah sbg pemakai..." searchPlaceholder="Ketik no account / nama..."
              />
            </div>
          </div>
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <table className="w-full text-[13px]">
              <thead className="bg-gray-50/60">
                <tr className="border-b border-gray-200 text-left [&>th]:whitespace-nowrap">
                  <th className="px-2 py-1.5 font-medium text-gray-600 w-8">#</th>
                  <th className="px-2 py-1.5 font-medium text-gray-600">Customer</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {pemakaiLoading ? (
                  <tr><td colSpan={3} className="py-6 text-center text-[12px] text-gray-400">Memuat...</td></tr>
                ) : pemakaiRows.length === 0 ? (
                  <tr><td colSpan={3} className="py-6 text-center text-[12px] text-gray-400">Belum ada pemakai terdaftar.</td></tr>
                ) : pemakaiRows.map((p, idx) => (
                  <tr key={p.pemakai_id ?? p.pemakai_cust_acc} className="border-b border-gray-100 last:border-b-0">
                    <td className="px-2 py-1.5 text-gray-400 text-xs">{idx + 1}</td>
                    <td className="px-2 py-1.5 max-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <EllipsisTooltip
                          text={`${p.pemakai_nama || '—'} · ${p.pemakai_cust_acc}${p.pemakai_party_id ? ` · ${p.pemakai_party_id}` : ''}`}
                          className="flex-1 min-w-0"
                        >
                          <span className="font-medium text-gray-800">{p.pemakai_nama || '—'}</span>
                          <span className="text-gray-400 text-xs font-mono ml-1.5">
                            {p.pemakai_cust_acc}{p.pemakai_party_id ? ` · ${p.pemakai_party_id}` : ''}
                          </span>
                        </EllipsisTooltip>
                        {p.is_pembeli && (
                          <span className="flex-shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-brand-50 text-brand-600">Pembeli</span>
                        )}
                      </div>
                    </td>
                    <td className="px-1 py-1.5 text-center">
                      {!p.is_pembeli && (
                        <button
                          type="button"
                          onClick={() => setPemakaiToDelete(p)}
                          disabled={pemakaiDeletingId === p.pemakai_id}
                          title="Hapus pemakai"
                          className="p-1 text-gray-400 hover:text-red-500 disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      <AuditTrailModal
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        title="Audit Trail — Kepemilikan Paket"
        refLabel="Riwayat perubahan pemakai paket"
        endpoint={`${API.auditTrailSearch}?modul=KepemilikanPaket`}
        dualSearch
      />

      <ConfirmDialog
        open={!!pemakaiToDelete}
        onClose={() => setPemakaiToDelete(null)}
        onConfirm={confirmRemovePemakai}
        title="Hapus Pemakai Paket"
        message={<>Yakin ingin menghapus <strong>{pemakaiToDelete?.pemakai_nama || pemakaiToDelete?.pemakai_cust_acc}</strong> dari daftar pemakai paket ini?</>}
        confirmText="Ya, Hapus"
        variant="danger"
        loading={pemakaiDeletingId !== null}
      />
    </div>
  )
}
