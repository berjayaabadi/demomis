import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { RefreshCw, Search, ChevronDown, Check, Plus, Trash2, Printer, History } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/context/PermissionContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import { DatePicker } from '@/components/ui/date-picker'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { type Cabang } from '@/components/ui/cabang-select'
import {
  type CountingHeader,
  COUNTING_STATUS_BADGE, COUNTING_STATUS_LABEL, COUNTING_STATUS_OPTS,
  fmtNum, varianceColor, fetchAndPrintBlankCount,
} from './counting-shared'

interface CabangListResponse { success: boolean; results: Cabang[] }
interface ApiListResponse { success: boolean; total: number; results: CountingHeader[] }
interface ProdukOption { value: string; produk_kode: string; label: string }
interface DepartemenOption { value: string; label: string }

type GenScope = 'all' | 'group' | 'produk'

const MENU_LINK = '/inventory/counting'

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function CountingPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { canDo } = usePermissions()
  const canCreate = canDo(MENU_LINK, 'C')
  const canDelete = canDo(MENU_LINK, 'D')

  const [data, setData]   = useState<CountingHeader[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [deleteConfirm, setDeleteConfirm] = useState(false)

  // ── Generate worksheet modal ──────────────────────────────────────────────
  const [genOpen, setGenOpen] = useState(false)
  const [genSaving, setGenSaving] = useState(false)
  const [journalNames, setJournalNames] = useState<SelectSearchOption[]>([])
  const [genNameId, setGenNameId] = useState('')
  const [genDate, setGenDate] = useState(today())
  const [genDesc, setGenDesc] = useState('')
  // Financial dimension opsional, level dokumen — sama pola dgn Movement
  // (lihat gap #4: selisih opname sebelumnya selalu masuk "Tanpa Departemen").
  const [genDepartemenId, setGenDepartemenId] = useState('')
  const [departemenOpts, setDepartemenOpts] = useState<DepartemenOption[]>([])

  // Cakupan worksheet: semua produk (default) / 1 kategori / daftar produk pilihan.
  const [genScope, setGenScope]           = useState<GenScope>('all')
  const [groupOptions, setGroupOptions]   = useState<SelectSearchOption[]>([])
  const [genGroupId, setGenGroupId]       = useState('')
  const [produkQuery, setProdukQuery]     = useState('')
  const [produkOptions, setProdukOptions] = useState<ProdukOption[]>([])
  const [produkLoading, setProdukLoading] = useState(false)
  const [selectedProduk, setSelectedProduk] = useState<ProdukOption[]>([])
  const produkSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h)
      setLimit((prev) => { if (prev === rows) return prev; setPage(1); return rows })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<CabangListResponse>(API.cabangList)
        .then((res) => { if (res.success) setCabangList(res.results ?? []) })
        .catch(() => {})
    }
  }, [user])

  useEffect(() => {
    if (!cabangOpen) return
    function handler(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  const fetchData = useCallback(async (
    pg: number, cab: string, q: string, st: string, lim: number,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    if (!cab) return
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim), cabang: cab }
      if (q) body.query = q
      if (st) body.status = st
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<ApiListResponse>(API.countingList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    fetchData(page, selectedCabang, search, statusFilter, limit, sort)
  }, [fetchData, page, selectedCabang, search, statusFilter, limit, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setStatusFilter(''); setPage(1) }

  const selectedCabangNama = cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama
    || user?.user_cabangnama || '—'

  // ── Generate worksheet ────────────────────────────────────────────────────

  function openGenerate() {
    setGenNameId(''); setGenDate(today()); setGenDesc(''); setGenDepartemenId('')
    setGenScope('all'); setGenGroupId(''); setSelectedProduk([]); setProdukQuery(''); setProdukOptions([])
    setGenOpen(true)
    apiFetch<{ success: boolean; results: { value: string; label: string; name: string }[] }>(
      `${API.countingJournalNames}?journal_type=Counting&branch=${selectedCabang}`
    ).then((r) => setJournalNames((r.results ?? []).map((n) => ({ value: String(n.value), label: n.label }))))
      .catch(() => setJournalNames([]))
    apiFetch<{ success: boolean; results: { value: string; label: string }[] }>(API.produkGroupDropdown, { method: 'POST' })
      .then((r) => setGroupOptions((r.results ?? []).map((g) => ({ value: String(g.value), label: g.label }))))
      .catch(() => setGroupOptions([]))
    apiFetch<{ success: boolean; results: DepartemenOption[] }>(API.inventoryJournalDepartemenList)
      .then((r) => { if (r.success) setDepartemenOpts(r.results ?? []) })
      .catch(() => {})
  }

  function searchProduk(q: string) {
    if (produkSearchTimer.current) clearTimeout(produkSearchTimer.current)
    produkSearchTimer.current = setTimeout(() => {
      setProdukLoading(true)
      apiFetch<{ success: boolean; results: ProdukOption[] }>(API.stokProdukSearch, {
        method: 'POST', body: toFormBody({ query: q, limit: '30' }),
      }).then((r) => setProdukOptions(r.results ?? []))
        .catch(() => setProdukOptions([]))
        .finally(() => setProdukLoading(false))
    }, 250)
  }

  function toggleProduk(p: ProdukOption) {
    setSelectedProduk((prev) => prev.some((x) => x.value === p.value)
      ? prev.filter((x) => x.value !== p.value)
      : [...prev, p])
  }

  async function submitGenerate() {
    if (!genNameId) { toast.error('Journal Name wajib dipilih.'); return }
    if (!genDesc.trim()) { toast.error('Deskripsi wajib diisi.'); return }
    if (genScope === 'group' && !genGroupId) { toast.error('Kategori produk wajib dipilih.'); return }
    if (genScope === 'produk' && selectedProduk.length === 0) { toast.error('Pilih minimal 1 produk.'); return }

    setGenSaving(true)
    try {
      const body: Record<string, string> = {
        journal_name_id: genNameId, cabang: selectedCabang,
        counting_date: genDate, description: genDesc, departemen_id: genDepartemenId,
      }
      if (genScope === 'group') body.produk_group = genGroupId
      if (genScope === 'produk') body.produk_ids = JSON.stringify(selectedProduk.map((p) => p.value))

      const r = await apiFetch<{ success: boolean; message?: string; counting_id?: string; counting_no?: string }>(
        API.countingGenerateWorksheet,
        { method: 'POST', body: toFormBody(body) }
      )
      if (!r.success) { toast.error(r.message || 'Gagal membuat worksheet.'); return }
      toast.success(r.message || 'Worksheet berhasil dibuat.')
      setGenOpen(false)
      if (r.counting_id) navigate(`/inventory/counting/detail?counting_id=${r.counting_id}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setGenSaving(false) }
  }

  // ── Delete ─────────────────────────────────────────────────────────────────

  async function confirmDelete() {
    if (selectedIds.size === 0) return
    try {
      const r = await apiFetch<{ success: boolean; message?: string }>(
        API.countingDelete, { method: 'POST', body: toFormBody({ ids: JSON.stringify(Array.from(selectedIds)) }) }
      )
      if (!r.success) { toast.error(r.message || 'Gagal menghapus.'); return }
      toast.success(r.message || 'Berhasil dihapus.')
      setSelectedIds(new Set())
      fetchData(page, selectedCabang, search, statusFilter, limit, sort)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setDeleteConfirm(false) }
  }

  const selectableRows = data.filter((r) => r.status !== 'Posted' && r.status !== 'Reversed')

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Counting' }]}
        title="Counting (Stock Opname)"
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button
              type="button"
              onClick={() => setCabangOpen((v) => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
            >
              <span className="truncate">{selectedCabangNama}</span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button
                      key={c.cabang_id}
                      type="button"
                      onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false); setPage(1) }}
                      className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                        active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}
                    >
                      <span className="flex-1 truncate">{c.cabang_nama}<span className="text-gray-400 font-normal"> - {c.cabang_kode}</span></span>
                      {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        }
      />

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openGenerate}>
            Buat Worksheet
          </Button>
        )}
        {canDelete && (
          <ToolbarGhostButton
            icon={<Trash2 className="w-3.5 h-3.5 text-red-500" />}
            onClick={() => setDeleteConfirm(true)}
            disabled={selectedIds.size === 0}
          >
            Hapus
          </ToolbarGhostButton>
        )}

        <ToolbarDivider />

        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1) }}
          className="h-8 px-2 border border-gray-300 rounded text-[12px] text-gray-700 bg-white"
          style={{ zoom: '90%' }}
        >
          {COUNTING_STATUS_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>

        <ToolbarSearch
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Cari No. Counting / deskripsi..."
        />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>

        <ToolbarDivider />

        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-gray-500" />} onClick={() => navigate('/inventory/counting/history')}>
          <span className="hidden sm:inline">Riwayat per Gudang</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<CountingHeader>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.counting_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowClick={(r) => navigate(`/inventory/counting/detail?counting_id=${r.counting_id}`)}
          rowClassName={(r) => selectedIds.has(r.counting_id) ? 'bg-blue-50' : undefined}
          columns={[
            {
              key: '_check',
              header: (
                <input
                  type="checkbox"
                  checked={selectableRows.length > 0 && selectedIds.size === selectableRows.length}
                  ref={(el) => { if (el) el.indeterminate = selectedIds.size > 0 && selectedIds.size < selectableRows.length }}
                  onChange={() => {
                    setSelectedIds((prev) => prev.size === selectableRows.length
                      ? new Set()
                      : new Set(selectableRows.map((r) => r.counting_id)))
                  }}
                  className="cursor-pointer"
                />
              ),
              className: 'w-[36px]', align: 'center',
              cell: (r) => (
                <input
                  type="checkbox"
                  checked={selectedIds.has(r.counting_id)}
                  disabled={r.status === 'Posted' || r.status === 'Reversed'}
                  title={r.status === 'Posted' || r.status === 'Reversed' ? 'Counting berstatus Posted/Reversed tidak bisa dihapus' : undefined}
                  onChange={() => {
                    setSelectedIds((prev) => {
                      const next = new Set(prev)
                      if (next.has(r.counting_id)) next.delete(r.counting_id); else next.add(r.counting_id)
                      return next
                    })
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-30"
                />
              ),
            },
            { key: 'counting_no', header: 'No. Counting', sortable: true, className: 'w-[160px]', cell: (r) => <span className="text-brand-600 font-medium text-xs">{r.counting_no}</span> },
            { key: 'counting_date', header: 'Tanggal', sortable: true, className: 'w-[100px]', cell: (r) => <span className="text-gray-700">{r.counting_date}</span> },
            { key: 'description', header: 'Deskripsi', cell: (r) => <span className="text-gray-700">{r.description || '-'}</span> },
            { key: 'total_lines', header: 'Baris', className: 'w-[70px]', align: 'right', cell: (r) => <span className="text-gray-600">{r.total_lines}</span> },
            {
              key: 'total_variance_qty', header: 'Selisih Qty', className: 'w-[100px]', align: 'right',
              cell: (r) => <span className={cn('font-medium tabular-nums', varianceColor(r.total_variance_qty))}>{fmtNum(r.total_variance_qty)}</span>,
            },
            {
              key: 'total_variance_value', header: 'Selisih Nilai', className: 'w-[120px]', align: 'right',
              cell: (r) => <span className={cn('font-medium tabular-nums', varianceColor(r.total_variance_value))}>{fmtNum(r.total_variance_value)}</span>,
            },
            {
              key: 'status', header: 'Status', className: 'w-[100px]',
              cell: (r) => <span className={cn('px-2 py-0.5 rounded text-[11px] font-medium', COUNTING_STATUS_BADGE[r.status])}>{COUNTING_STATUS_LABEL[r.status]}</span>,
            },
            {
              key: 'movement_no', header: 'Movement Journal', className: 'w-[150px]',
              cell: (r) => r.movement_no ? <span className="font-mono text-xs text-gray-600">{r.movement_no}</span> : <span className="text-gray-300">-</span>,
            },
            { key: 'created_by', header: 'Dibuat oleh', className: 'w-[120px]', cell: (r) => <span className="text-gray-600 text-xs">{r.created_by || '-'}</span> },
            {
              key: 'actions', header: '', className: 'w-[70px]',
              cell: (r) => (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); fetchAndPrintBlankCount(r.counting_id) }}
                  className="p-1 text-gray-400 hover:text-gray-700"
                  title="Cetak Blanko Hitung"
                >
                  <Printer className="w-3.5 h-3.5" />
                </button>
              ),
            },
          ]}
        />
      </div>

      <Pagination
        page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, selectedCabang, search, statusFilter, limit, sort)}
      />

      {/* ── Generate Worksheet modal ─────────────────────────────────────── */}
      <Modal open={genOpen} onClose={() => !genSaving && setGenOpen(false)} title="Buat Worksheet Counting" width={560} bodyPadding centered zoom={0.9}
        footer={
          <div className="flex items-center gap-2" style={{ zoom: '95%' }}>
            <Button variant="outline" onClick={() => setGenOpen(false)} disabled={genSaving}>Batal</Button>
            <Button onClick={submitGenerate} loading={genSaving}>Buat Worksheet</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3 text-theme-sm">
          <div>
            <label className="block text-gray-600 mb-1">Journal Name (tipe Counting)</label>
            <SelectSearch
              value={genNameId}
              onChange={setGenNameId}
              options={journalNames}
              placeholder="Pilih Journal Name..."
            />
            {journalNames.length === 0 && (
              <p className="text-[11px] text-red-500 mt-1">
                Belum ada Journal Name bertipe Counting untuk cabang ini. Buat dulu di menu Journal Name.
              </p>
            )}
          </div>
          <div>
            <label className="block text-gray-600 mb-1">Tanggal</label>
            <DatePicker value={genDate} onChange={setGenDate} />
          </div>
          <div>
            <label className="block text-gray-600 mb-1">Deskripsi</label>
            <Input value={genDesc} onChange={(e) => setGenDesc(e.target.value)} placeholder="mis. Opname Bulanan Agustus 2026" />
          </div>
          <div>
            <label className="block text-gray-600 mb-1">Departemen <span className="text-gray-400 font-normal">(opsional)</span></label>
            <select value={genDepartemenId} onChange={(e) => setGenDepartemenId(e.target.value)}
              className="w-full h-8 border border-gray-300 rounded px-2 text-sm text-gray-700 bg-white focus:outline-none focus:border-brand-400">
              <option value="">— Tidak ada —</option>
              {departemenOpts.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-gray-600 mb-1">Cakupan Produk</label>
            <div className="flex items-center gap-4 mb-2">
              {([
                { value: 'all',    label: 'Semua Produk' },
                { value: 'group',  label: 'Kategori Tertentu' },
                { value: 'produk', label: 'Produk Tertentu' },
              ] as { value: GenScope; label: string }[]).map((opt) => (
                <label key={opt.value} className="flex items-center gap-1.5 cursor-pointer text-gray-700">
                  <input
                    type="radio"
                    name="genScope"
                    checked={genScope === opt.value}
                    onChange={() => setGenScope(opt.value)}
                    className="cursor-pointer"
                  />
                  {opt.label}
                </label>
              ))}
            </div>

            {genScope === 'group' && (
              <SelectSearch
                value={genGroupId}
                onChange={setGenGroupId}
                options={groupOptions}
                placeholder="Pilih kategori produk..."
              />
            )}

            {genScope === 'produk' && (
              <div className="border border-gray-300 rounded">
                <input
                  type="text"
                  value={produkQuery}
                  onChange={(e) => { setProdukQuery(e.target.value); searchProduk(e.target.value) }}
                  onFocus={() => searchProduk(produkQuery)}
                  placeholder="Cari nama / kode produk..."
                  className="w-full h-8 px-2.5 text-[12px] border-b border-gray-200 outline-none focus:border-brand-400"
                />
                {selectedProduk.length > 0 && (
                  <div className="flex flex-wrap gap-1 px-2 py-1.5 border-b border-gray-100">
                    {selectedProduk.map((p) => (
                      <span key={p.value} className="inline-flex items-center gap-1 bg-brand-50 text-brand-600 text-[11px] px-1.5 py-0.5 rounded">
                        {p.produk_kode}
                        <button type="button" onClick={() => toggleProduk(p)} className="hover:text-brand-800">×</button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="max-h-[160px] overflow-y-auto scrollbar-hide">
                  {produkLoading && <p className="px-3 py-2 text-[12px] text-gray-400">Memuat...</p>}
                  {!produkLoading && produkOptions.length === 0 && (
                    <p className="px-3 py-2 text-[12px] text-gray-400">Ketik untuk mencari produk...</p>
                  )}
                  {!produkLoading && produkOptions.map((p) => {
                    const checked = selectedProduk.some((x) => x.value === p.value)
                    return (
                      <button
                        key={p.value}
                        type="button"
                        onClick={() => toggleProduk(p)}
                        className={cn('w-full text-left px-2.5 py-1.5 text-[12px] hover:bg-gray-50 flex items-center gap-2', checked && 'bg-brand-50')}
                      >
                        <input type="checkbox" checked={checked} readOnly className="cursor-pointer" />
                        <span className="font-medium">{p.label}</span>
                        <span className="text-gray-400 text-[11px]">{p.produk_kode}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          <p className="text-[11px] text-gray-400">
            Worksheet akan berisi produk sesuai cakupan di atas (aktif, punya baris stok) di SEMUA
            gudang cabang ini sekaligus, dengan qty sistem diambil (snapshot) saat ini juga.
          </p>
        </div>
      </Modal>

      {/* ── Delete confirm ───────────────────────────────────────────────── */}
      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={confirmDelete}
        variant="danger"
        title="Hapus Counting?"
        message={`${selectedIds.size} Counting yang dipilih akan dihapus permanen. Counting berstatus Posted/Reversed tidak bisa dihapus.`}
      />
    </div>
  )
}
