import { useState, useCallback, useEffect } from 'react'
import { Search, RefreshCw, Printer } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { PageHeader, Toolbar, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { SmallSelect } from '@/components/ui/small-select'
import { CabangSelect, useCabangList } from '@/components/ui/cabang-select'
import { formatDate } from '@/lib/date'

// ── Types ────────────────────────────────────────────────────────────────────

interface MutasiRow {
  no:          number
  produk_kode: string
  produk_nama: string
  unit:        string | null
  stock_awal:  number
  masuk:       number
  keluar:      number
  stock_akhir: number
}

interface ApiSummaryResponse { success: boolean; message?: string; total: number; results: MutasiRow[] }
interface GudangOption { value: string; label: string }
interface ProdukGroupRow { group_id: string; group_kode: string; group_nama: string }

function fmtNum(v: number | string | null | undefined): string {
  if (v == null || v === '') return '-'
  const n = typeof v === 'number' ? v : parseFloat(v)
  if (isNaN(n)) return '-'
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

// Bulan berjalan (1 s.d. hari ini) sebagai default periode saat halaman dibuka —
// laporan sendiri tetap TIDAK auto-load (lihat `searched` state), ini cuma nilai
// awal input supaya user tidak mulai dari field tanggal kosong.
function defaultDateRange(): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` }
}

export default function MutasiProdukPage() {
  // Filter cabang di header — default ke cabang aktif user (useCabangList),
  // konsisten dengan pola PageHeader di modul lain.
  const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()

  const initRange = defaultDateRange()
  const [dateFrom, setDateFrom] = useState(initRange.from)
  const [dateTo, setDateTo]     = useState(initRange.to)
  const [gudang, setGudang]     = useState('')
  const [group, setGroup]       = useState('')
  const [queryInput, setQueryInput] = useState('')

  const [gudangOpts, setGudangOpts] = useState<GudangOption[]>([])
  const [groupOpts, setGroupOpts]   = useState<GudangOption[]>([])

  const [data, setData]       = useState<MutasiRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  // Belum pernah klik "Cari" → tabel tidak menampilkan apa pun (bukan cuma
  // kosong karena hasil nihil). Dibedakan dari `data.length === 0` post-search.
  const [searched, setSearched] = useState(false)

  // Reload daftar gudang tiap kali cabang berubah (gudang milik cabang lain tidak relevan).
  useEffect(() => {
    if (!selectedCabang) { setGudangOpts([]); return }
    apiFetch<{ success: boolean; results: GudangOption[] }>(`${API.mutasiProdukGudangDropdown}?cabang=${encodeURIComponent(selectedCabang)}`)
      .then((r) => { if (r.success) setGudangOpts(r.results ?? []) })
      .catch(() => setGudangOpts([]))
    setGudang('') // cabang ganti → filter gudang lama sudah tidak relevan
  }, [selectedCabang])

  // Load daftar Item Group sekali (tidak bergantung cabang).
  useEffect(() => {
    apiFetch<{ success: boolean; results: ProdukGroupRow[] }>(API.produkGroupList, {
      method: 'POST', body: toFormBody({ start: '0', limit: '1000' }),
    })
      .then((r) => { if (r.success) setGroupOpts(r.results.map((g) => ({ value: g.group_id, label: `${g.group_nama} (${g.group_kode})` }))) })
      .catch(() => setGroupOpts([]))
  }, [])

  const runSearch = useCallback(async () => {
    if (!dateFrom || !dateTo) { setError('Tanggal dari & sampai wajib diisi.'); return }
    if (dateFrom > dateTo) { setError('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    if (!selectedCabang) { setError('Cabang wajib dipilih.'); return }

    setLoading(true); setError(null); setSearched(true)
    try {
      const body: Record<string, string> = { date_from: dateFrom, date_to: dateTo, cabang: selectedCabang }
      if (gudang) body.gudang = gudang
      if (group)  body.produk_group = group
      if (queryInput.trim()) body.query = queryInput.trim()
      const r = await apiFetch<ApiSummaryResponse>(API.mutasiProdukSummary, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError(r.message || 'Gagal memuat laporan.'); setData([]) }
      else setData(r.results ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      setData([])
    } finally { setLoading(false) }
  }, [dateFrom, dateTo, selectedCabang, gudang, group, queryInput])

  function handleReset() {
    const r = defaultDateRange()
    setDateFrom(r.from); setDateTo(r.to)
    setGudang(''); setGroup(''); setQueryInput('')
    setData([]); setError(null); setSearched(false)
  }

  const selectedGudangLabel = gudang ? (gudangOpts.find((g) => g.value === gudang)?.label ?? gudang) : 'Semua Gudang'
  const selectedGroupLabel  = group  ? (groupOpts.find((g) => g.value === group)?.label ?? group)   : 'ALL'

  // Totals baris terakhir (opsional, membantu verifikasi cepat — tidak dicetak di gambar
  // referensi tapi berguna on-screen; tetap dalam struktur tabel, bukan footer terpisah).
  const totalMasuk  = data.reduce((s, r) => s + Number(r.masuk || 0), 0)
  const totalKeluar = data.reduce((s, r) => s + Number(r.keluar || 0), 0)

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Laporan Mutasi Produk' }]}
        title="Laporan Mutasi Produk"
        right={
          <CabangSelect
            cabangList={cabangList}
            selectedCabang={selectedCabang}
            selectedCabangNama={selectedCabangNama}
            onChange={(kode) => setSelectedCabang(kode)}
          />
        }
      />

      <Toolbar className="border-gray-300">
        <div className="flex items-center gap-1.5" style={{ zoom: '90%' }}>
          <span className="text-[12px] text-gray-500 whitespace-nowrap">Dari</span>
          <div className="w-[150px]">
            <DatePicker value={dateFrom} onChange={setDateFrom} placeholder="dd-mm-yyyy" />
          </div>
          <span className="text-[12px] text-gray-500 whitespace-nowrap">s/d</span>
          <div className="w-[150px]">
            <DatePicker value={dateTo} onChange={setDateTo} placeholder="dd-mm-yyyy" />
          </div>
        </div>
        <ToolbarDivider />
        <div style={{ zoom: '90%' }} className="w-[190px]">
          <SmallSelect value={gudang} onChange={setGudang}
            options={[{ value: '', label: 'Semua Gudang' }, ...gudangOpts]} placeholder="Semua Gudang" />
        </div>
        <div style={{ zoom: '90%' }} className="w-[190px]">
          <SmallSelect value={group} onChange={setGroup}
            options={[{ value: '', label: 'Semua Item Group' }, ...groupOpts]} placeholder="Semua Item Group" />
        </div>
        <ToolbarDivider />
        <input
          type="text"
          value={queryInput}
          onChange={(e) => setQueryInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && runSearch()}
          placeholder="Cari kode / nama produk..."
          style={{ zoom: '90%' }}
          className="h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700 placeholder:text-gray-400 outline-none focus:border-brand-400 rounded-sm w-[200px]"
        />
        <Button size="sm" icon={<Search className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={runSearch} disabled={loading} style={{ zoom: '90%' }}>
          {loading ? 'Mencari...' : 'Cari'}
        </Button>
        <Button variant="outline" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={handleReset} style={{ zoom: '90%' }}>
          Reset
        </Button>
        {searched && data.length > 0 && (
          <Button variant="outline" size="sm" icon={<Printer className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={() => window.print()} style={{ zoom: '90%' }}>
            Cetak
          </Button>
        )}
      </Toolbar>

      {/* Ringkasan filter aktif — mirror gambar referensi ("Item Group : ALL", "Warehouse:") */}
      {searched && (
        <div className="flex items-center justify-between px-1 py-1.5 text-[12px] text-gray-500 flex-shrink-0">
          <span>
            Item Group : <span className="font-medium text-gray-700">{selectedGroupLabel}</span>
            <span className="mx-2 text-gray-300">|</span>
            Periode: <span className="font-medium text-gray-700">{formatDate(dateFrom)} - {formatDate(dateTo)}</span>
          </span>
          <span>Warehouse: <span className="font-medium text-gray-700">{selectedGudangLabel}</span></span>
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<MutasiRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={searched ? data : []}
          rowKey={(r) => r.produk_kode}
          emptyMessage={searched ? 'Tidak ada data mutasi pada periode & filter ini.' : 'Pilih periode & filter, lalu klik "Cari" untuk menampilkan laporan.'}
          columns={[
            { key: 'no', header: 'No', className: 'w-[50px]', align: 'center', cell: (r) => <span className="text-gray-500 tabular-nums">{r.no}</span> },
            { key: 'produk_kode', header: 'Kode Product', className: 'w-[130px]', cell: (r) => <span className="font-mono text-gray-700">{r.produk_kode}</span> },
            { key: 'produk_nama', header: 'Nama Product', cell: (r) => <span className="text-gray-800">{r.produk_nama}</span> },
            { key: 'unit', header: 'Unit', className: 'w-[80px]', cell: (r) => <span className="text-gray-600">{r.unit || '-'}</span> },
            { key: 'stock_awal', header: 'Stock Awal', className: 'w-[110px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-gray-700">{fmtNum(r.stock_awal)}</span> },
            { key: 'masuk', header: 'Masuk', className: 'w-[110px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-emerald-600">{fmtNum(r.masuk)}</span> },
            { key: 'keluar', header: 'Keluar', className: 'w-[110px] text-right', align: 'right', cell: (r) => <span className="tabular-nums text-red-500">{fmtNum(r.keluar)}</span> },
            { key: 'stock_akhir', header: 'Akhir', className: 'w-[110px] text-right', align: 'right', cell: (r) => <span className="tabular-nums font-semibold text-gray-900">{fmtNum(r.stock_akhir)}</span> },
          ]}
        />
      </div>

      {searched && data.length > 0 && (
        <div className="flex items-center justify-end gap-6 px-3 py-2 border border-t-0 border-gray-200 rounded-b-lg bg-gray-50 text-[12px] text-gray-600 flex-shrink-0">
          <span>Total Produk: <span className="font-medium text-gray-800">{data.length}</span></span>
          <span>Total Masuk: <span className="font-medium text-emerald-600">{fmtNum(totalMasuk)}</span></span>
          <span>Total Keluar: <span className="font-medium text-red-500">{fmtNum(totalKeluar)}</span></span>
        </div>
      )}
    </div>
  )
}
