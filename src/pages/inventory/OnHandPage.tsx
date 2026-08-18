import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { RefreshCw, Search, ChevronDown, Check, X, ArrowLeftRight, ListTree } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { type Cabang } from '@/components/ui/cabang-select'
import InvTransactionsModal from '@/components/ui/inv-transactions-modal'
import StockReservationModal from '@/components/ui/stock-reservation-modal'

interface CabangListResponse { success: boolean; results: Cabang[] }

interface StokRow {
  stok_id:          string
  stok_produk:      string
  produk_kode:      string
  produk_nama:      string
  stok_gudang:      string
  gudang_nama:      string | null
  satuan_nama:      string | null
  stok_jumlah:      number | string | null
  stok_reserved:    number | string | null
  stok_available:   number | string | null
  stok_ordered:     number | string | null
  stok_cabang:      string
  stok_date_update: string | null
}

interface ApiResponse { success: boolean; total: number; results: StokRow[] }

interface ProdukOption { value: string; produk_kode: string; label: string }

function fmtNum(v: number | string | null | undefined) {
  if (v == null || v === '') return '-'
  const n = parseFloat(String(v))
  if (isNaN(n)) return '-'
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '')
}

export default function OnHandPage() {
  const { user } = useAuth()

  const [data, setData]   = useState<StokRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  // Row context menu → Inv. Transactions / Trace Reserved & On Order
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: StokRow } | null>(null)
  const [invTrxProduk, setInvTrxProduk] = useState<{ id: string; nama: string } | null>(null)
  const [traceRow, setTraceRow] = useState<StokRow | null>(null)

  // Cabang filter
  const [cabangList, setCabangList]         = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen]         = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // Produk filter (select-search)
  const [produkQuery, setProdukQuery]       = useState('')
  const [produkOptions, setProdukOptions]   = useState<ProdukOption[]>([])
  const [produkSelected, setProdukSelected] = useState<ProdukOption | null>(null)
  const [produkOpen, setProdukOpen]         = useState(false)
  const [produkLoading, setProdukLoading]   = useState(false)
  const [produkDropdownPos, setProdukDropdownPos] = useState({ top: 0, left: 0, width: 0 })
  const produkRef        = useRef<HTMLDivElement>(null)
  const produkBtnRef     = useRef<HTMLButtonElement>(null)
  const produkPortalRef  = useRef<HTMLDivElement>(null)
  const produkTimer      = useRef<ReturnType<typeof setTimeout> | null>(null)

  const tableContainerRef = useRef<HTMLDivElement>(null)

  // Dynamic page limit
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

  // Close context menu on outside click / scroll / resize / escape
  useEffect(() => {
    if (!ctxMenu) return
    function close() { setCtxMenu(null) }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setCtxMenu(null) }
    document.addEventListener('mousedown', close)
    document.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [ctxMenu])

  // Load cabang list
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

  // Close cabang dropdown on outside click
  useEffect(() => {
    if (!cabangOpen) return
    function handler(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  // Close produk dropdown on outside click
  useEffect(() => {
    if (!produkOpen) return
    function handler(e: MouseEvent) {
      const t = e.target as Node
      const inBtn    = produkRef.current?.contains(t)
      const inPortal = produkPortalRef.current?.contains(t)
      if (!inBtn && !inPortal) setProdukOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [produkOpen])

  function searchProduk(q: string) {
    if (produkTimer.current) clearTimeout(produkTimer.current)
    produkTimer.current = setTimeout(() => {
      setProdukLoading(true)
      apiFetch<{ success: boolean; results: ProdukOption[] }>(API.stokProdukSearch, {
        method: 'POST',
        body: toFormBody({ query: q, limit: '30' }),
      })
        .then((r) => setProdukOptions(r.results ?? []))
        .catch(() => {})
        .finally(() => setProdukLoading(false))
    }, 250)
  }

  // Produk search debounce saat query berubah
  useEffect(() => {
    if (!produkOpen) return
    searchProduk(produkQuery)
    return () => { if (produkTimer.current) clearTimeout(produkTimer.current) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produkQuery])

  const fetchData = useCallback(async (
    pg: number, cab: string, q: string, lim: number, produkId: string,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    if (!cab) return
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = {
        start:  String((pg - 1) * lim),
        limit:  String(lim),
        cabang: cab,
      }
      if (q)        body.query     = q
      if (produkId) body.produk_id = produkId
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang batch baris halaman itu saja, bukan seluruh data.
      if (srt) {
        body.sort_field = srt.field
        body.sort_dir   = srt.dir ?? 'asc'
      }
      const r = await apiFetch<ApiResponse>(API.stokList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData(page, selectedCabang, search, limit, produkSelected?.value ?? '', sort)
  }, [fetchData, page, selectedCabang, search, limit, produkSelected, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset()  {
    setSearchInput(''); setSearch('')
    setProdukSelected(null); setProdukQuery('')
    setPage(1)
  }

  const selectedCabangNama = cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama
    || user?.user_cabangnama || '—'

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'On Hand List' }]}
        title="On Hand List"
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
                {cabangList.length === 0 && (
                  <p className="px-3 py-3 text-center text-theme-xs text-gray-400">Tidak ada cabang</p>
                )}
                {cabangList.map((c) => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button
                      key={c.cabang_id}
                      type="button"
                      onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false); setPage(1) }}
                      className={cn(
                        'w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                        active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                      )}
                    >
                      <span className="flex-1 truncate">
                        {c.cabang_nama}
                        <span className="text-gray-400 font-normal"> - {c.cabang_kode}</span>
                      </span>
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

        {/* Produk select-search */}
        <div className="relative" ref={produkRef}>
          <button
            ref={produkBtnRef}
            type="button"
            onClick={() => {
              const btn = produkBtnRef.current
              if (btn) {
                // Toolbar pakai zoom:108% — ambil posisi dari offsetParent untuk akurasi
                let top = 0, left = 0
                let el: HTMLElement | null = btn
                while (el) {
                  top  += el.offsetTop
                  left += el.offsetLeft
                  el    = el.offsetParent as HTMLElement | null
                }
                const h = btn.offsetHeight
                setProdukDropdownPos({ top: top + h + 4, left, width: Math.max(btn.offsetWidth, 280) })
              }
              if (!produkOpen) {
                setProdukQuery('')
                setProdukOpen(true)
                searchProduk('')
              } else {
                setProdukOpen(false)
              }
            }}
            style={{ zoom: '90%' }}
            className={cn(
              'h-8 w-[220px] px-2.5 border rounded text-[12px] flex items-center justify-between gap-1 bg-white transition-colors',
              produkSelected ? 'border-brand-400 text-gray-800' : 'border-gray-300 text-gray-400',
              'hover:border-brand-400'
            )}
          >
            <span className="truncate flex-1 text-left">
              {produkSelected ? produkSelected.label : 'Filter Produk...'}
            </span>
            {produkSelected
              ? <X className="w-3 h-3 text-gray-400 flex-shrink-0" onClick={(e) => { e.stopPropagation(); setProdukSelected(null); setPage(1) }} />
              : <ChevronDown className={cn('w-3 h-3 text-gray-400 flex-shrink-0 transition-transform', produkOpen && 'rotate-180')} />
            }
          </button>
          {produkOpen && createPortal(
            <div
              ref={produkPortalRef}
              style={{ position: 'fixed', top: produkDropdownPos.top, left: produkDropdownPos.left, width: produkDropdownPos.width, zIndex: 99999 }}
              className="bg-white border border-gray-300 rounded shadow-theme-md"
            >
              <div className="p-2 border-b border-gray-100">
                <input
                  autoFocus
                  type="text"
                  value={produkQuery}
                  onChange={(e) => { setProdukQuery(e.target.value); searchProduk(e.target.value) }}
                  placeholder="Cari nama / kode produk..."
                  className="w-full h-7 px-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400"
                />
              </div>
              <div className="max-h-[220px] overflow-y-auto scrollbar-hide">
                {produkLoading && (
                  <p className="px-3 py-2 text-[12px] text-gray-400">Memuat...</p>
                )}
                {!produkLoading && produkOptions.length === 0 && (
                  <p className="px-3 py-2 text-[12px] text-gray-400">Tidak ada hasil</p>
                )}
                {!produkLoading && produkOptions.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => { setProdukSelected(p); setProdukOpen(false); setPage(1) }}
                    className={cn(
                      'w-full text-left px-3 py-1.5 text-[12px] hover:bg-gray-50 transition-colors',
                      produkSelected?.value === p.value && 'bg-brand-50 text-brand-600'
                    )}
                  >
                    <span className="font-medium">{p.label}</span>
                    <span className="text-gray-400 ml-1.5 text-[11px]">{p.produk_kode}</span>
                  </button>
                ))}
              </div>
            </div>,
            document.body
          )}
        </div>

        <ToolbarDivider />

        <ToolbarSearch
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Cari nama / kode / gudang..."
        />

        <ToolbarGhostButton
          icon={<Search className="w-3.5 h-3.5 text-gray-500" />}
          onClick={handleSearch}
        />

        <ToolbarGhostButton
          icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}
          onClick={handleReset}
        >
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>

      </Toolbar>

      <div ref={tableContainerRef} className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<StokRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={14}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.stok_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 190, menuH = 44
            // Anchor the menu just below the "Kode Produk" cell (first td of the row)
            // instead of the cursor, so it always drops from the same spot.
            const tr = (e.target as HTMLElement).closest('tr')
            const firstCell = tr?.querySelector('td')
            let x: number, y: number
            if (firstCell) {
              const rect = firstCell.getBoundingClientRect()
              x = Math.min(rect.left, window.innerWidth - menuW - 4)
              y = Math.min(rect.bottom + 2, window.innerHeight - menuH - 4)
            } else {
              x = Math.min(e.clientX, window.innerWidth - menuW - 4)
              y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            }
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.stok_id === r.stok_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : undefined
          }
          columns={[
            {
              key: 'produk_kode',
              header: 'Kode Produk',
              sortable: true,
              className: 'w-[120px]',
              cell: (r) => <span className="text-brand-600 font-medium text-xs">{r.produk_kode || '-'}</span>,
            },
            {
              key: 'produk_nama',
              header: 'Nama Produk',
              sortable: true,
              cell: (r) => <span className="font-medium">{r.produk_nama || '-'}</span>,
            },
            {
              key: 'stok_gudang',
              header: 'Gudang',
              sortable: true,
              className: 'w-[160px]',
              cell: (r) => (
                <span className="text-gray-700">
                  {r.gudang_nama || r.stok_gudang || '-'}
                </span>
              ),
            },
            {
              key: 'stok_jumlah',
              header: 'Physical',
              sortable: true,
              className: 'w-[80px]',
              align: 'right',
              cell: (r) => (
                <span className={cn('font-medium', parseFloat(String(r.stok_jumlah ?? 0)) <= 0 && 'text-red-500')}>
                  {fmtNum(r.stok_jumlah)}
                </span>
              ),
            },
            {
              key: 'stok_reserved',
              header: 'Reserved',
              sortable: true,
              className: 'w-[80px]',
              align: 'right',
              cell: (r) => {
                const v = parseFloat(String(r.stok_reserved ?? 0))
                return (
                  <span className={cn('font-medium', v > 0 ? 'text-orange-600' : 'text-gray-400')}>
                    {fmtNum(r.stok_reserved)}
                  </span>
                )
              },
            },
            {
              key: 'stok_available',
              header: 'Available',
              sortable: true,
              className: 'w-[80px]',
              align: 'right',
              cell: (r) => (
                <span className={cn('font-semibold', parseFloat(String(r.stok_available ?? 0)) <= 0 && 'text-red-500')}>
                  {fmtNum(r.stok_available)}
                </span>
              ),
            },
            {
              key: 'stok_ordered',
              header: 'On Order',
              sortable: true,
              className: 'w-[80px]',
              align: 'right',
              cell: (r) => {
                const v = parseFloat(String(r.stok_ordered ?? 0))
                return (
                  <span className={cn('font-medium', v > 0 ? 'text-blue-600' : 'text-gray-400')}>
                    {fmtNum(r.stok_ordered)}
                  </span>
                )
              },
            },
            {
              key: 'satuan_nama',
              header: 'Satuan',
              className: 'w-[90px]',
              cell: (r) => <span className="text-gray-600">{r.satuan_nama || '-'}</span>,
            },
            {
              key: 'stok_date_update',
              header: 'Update Terakhir',
              className: 'w-[140px]',
              cell: (r) => <span className="text-gray-400 text-xs">{formatDateTime(r.stok_date_update)}</span>,
            },
          ]}
        />
      </div>

      <Pagination
        page={page}
        total={total}
        limit={limit}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, selectedCabang, search, limit, produkSelected?.value ?? '', sort)}
      />

      {/* Context menu */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[210px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
              onClick={() => {
                setInvTrxProduk({ id: ctxMenu.row.stok_produk, nama: ctxMenu.row.produk_nama })
                setCtxMenu(null)
              }}
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-gray-500" /> Inv. Transactions
            </button>
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
              onClick={() => {
                setTraceRow(ctxMenu.row)
                setCtxMenu(null)
              }}
            >
              <ListTree className="w-3.5 h-3.5 text-gray-500" /> Trace Reserved / On Order
            </button>
          </div>
        </>
      )}

      <InvTransactionsModal
        open={!!invTrxProduk}
        onClose={() => setInvTrxProduk(null)}
        produkId={invTrxProduk?.id ?? ''}
        produkNama={invTrxProduk?.nama ?? ''}
      />

      <StockReservationModal
        open={!!traceRow}
        onClose={() => setTraceRow(null)}
        produkId={traceRow?.stok_produk ?? ''}
        produkNama={traceRow?.produk_nama ?? ''}
        gudang={traceRow?.stok_gudang ?? ''}
        gudangNama={traceRow?.gudang_nama}
        cabang={traceRow?.stok_cabang ?? ''}
      />

    </div>
  )
}
