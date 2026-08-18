import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, History } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'

interface UnitConversionRow {
  produk_id:      string
  produk_kode:    string
  produk_nama:    string | null
  konversi_id:    string | null
  to_unit:        string | null
  to_satuan_id:   string | null
  from_unit:      string | null
  from_satuan_id: string | null
  from_nilai:     string | null
}

interface ApiResponse {
  success: boolean
  total: number
  results: UnitConversionRow[]
}

interface ProdukOption {
  value: string; produk_kode: string; label: string
  produk_satuan_pakai: string; produk_satuan_beli: string
}

interface SatuanOption { value: string; label: string; satuan_nama: string }

const EMPTY_FORM = {
  konversi_id:    '',
  produk_id:      '',
  produk_kode:    '',
  produk_nama:    '',
  from_satuan_id: '',
  to_satuan_id:   '',
  from_nilai:     '',
}

function definitionText(r: UnitConversionRow) {
  if (!r.from_unit || !r.to_unit) return '-'
  return `1 ${r.from_unit} = ${r.from_nilai ?? '-'} ${r.to_unit}`
}

export default function UnitConversionPage() {
  const [data, setData]   = useState<UnitConversionRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')

  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: UnitConversionRow } | null>(null)

  const [formOpen, setFormOpen]     = useState(false)
  const [formData, setFormData]     = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)

  // Produk search (autocomplete) — hanya aktif saat Tambah
  const [produkQuery, setProdukQuery]     = useState('')
  const [produkResults, setProdukResults] = useState<ProdukOption[]>([])
  const [produkOpen, setProdukOpen]       = useState(false)
  const produkRef = useRef<HTMLDivElement>(null)
  const produkTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [satuanOpts, setSatuanOpts] = useState<SatuanOption[]>([])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<UnitConversionRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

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

  // Load satuan list sekali
  useEffect(() => {
    apiFetch<{ success: boolean; results: SatuanOption[] }>(API.unitConversionSatuanList)
      .then(r => { if (r.success) setSatuanOpts(r.results ?? []) })
      .catch(() => {})
  }, [])

  // Close ctx menu on outside click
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

  // Close produk dropdown on outside click
  useEffect(() => {
    if (!produkOpen) return
    function close(e: MouseEvent) {
      if (produkRef.current && !produkRef.current.contains(e.target as Node)) setProdukOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [produkOpen])

  const fetchData = useCallback(async (
    pg: number,
    q: string,
    lim: number,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    setLoading(true)
    setError(null)
    try {
      const body: Record<string, string> = {
        start: String((pg - 1) * lim),
        limit: String(lim),
      }
      if (q) body.query = q
      if (srt) {
        body.sort_field = srt.field
        body.sort_dir   = srt.dir
      }

      const r = await apiFetch<ApiResponse>(API.unitConversionList, {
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
    fetchData(page, search, limit, sort)
  }, [fetchData, page, search, limit, sort])

  function handleSearch() {
    setSearch(searchInput)
    setPage(1)
  }

  function handleReset() {
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  function openAdd() {
    setFormData(EMPTY_FORM)
    setProdukQuery('')
    setAuditRow(null)
    setFormOpen(true)
  }

  function openEdit(row: UnitConversionRow) {
    setFormData({
      konversi_id:    row.konversi_id ?? '',
      produk_id:      row.produk_id,
      produk_kode:    row.produk_kode,
      produk_nama:    row.produk_nama ?? '',
      from_satuan_id: row.from_satuan_id ?? '',
      to_satuan_id:   row.to_satuan_id ?? '',
      from_nilai:     row.from_nilai ?? '',
    })
    setProdukQuery(`${row.produk_kode} - ${row.produk_nama ?? ''}`)
    setAuditRow(row)
    setFormOpen(true)
    setCtxMenu(null)
  }

  // Produk search debounced (hanya untuk Tambah)
  function handleProdukInput(val: string) {
    setProdukQuery(val)
    if (produkTimer.current) clearTimeout(produkTimer.current)
    if (!val.trim()) { setProdukResults([]); setProdukOpen(false); return }
    produkTimer.current = setTimeout(async () => {
      try {
        const r = await apiFetch<{ success: boolean; results: ProdukOption[] }>(
          API.unitConversionProdukSearch, { method: 'POST', body: toFormBody({ query: val }) })
        if (r.success) { setProdukResults(r.results ?? []); setProdukOpen(true) }
      } catch { /* silent */ }
    }, 250)
  }

  function selectProduk(p: ProdukOption) {
    setProdukQuery(`${p.produk_kode} - ${p.label}`)
    setProdukOpen(false)
    setProdukResults([])
    setFormData(f => ({ ...f, produk_id: p.value, produk_kode: p.produk_kode, produk_nama: p.label }))
  }

  async function handleSave() {
    if (!formData.produk_id) { toast.error('Produk wajib dipilih.'); return }
    if (!formData.from_satuan_id) { toast.error('From unit wajib dipilih.'); return }
    if (!formData.to_satuan_id) { toast.error('To unit wajib dipilih.'); return }
    if (formData.from_satuan_id === formData.to_satuan_id) { toast.error('From unit dan To unit tidak boleh sama.'); return }
    if (!formData.from_nilai || Number(formData.from_nilai) <= 0) { toast.error('Nilai konversi harus lebih besar dari 0.'); return }

    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.unitConversionSave, {
        method: 'POST',
        body: toFormBody({
          konversi_id:    formData.konversi_id,
          produk_id:      formData.produk_id,
          from_satuan_id: formData.from_satuan_id,
          to_satuan_id:   formData.to_satuan_id,
          from_nilai:     formData.from_nilai,
        }),
      })
      if (r.success) {
        toast.success(r.message)
        setFormOpen(false)
        fetchData(page, search, limit, sort)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menyimpan data.')
    } finally {
      setFormSaving(false)
    }
  }

  function promptDelete(ids: string[]) {
    setDeleteIds(ids)
    setDeleteConfirm(true)
    setCtxMenu(null)
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.unitConversionDelete, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedIds(new Set())
        fetchData(page, search, limit, sort)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menghapus data.')
    } finally {
      setDeleting(false)
      setDeleteConfirm(false)
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAll() {
    if (selectedIds.size === data.length && data.length > 0) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(data.map((r) => r.produk_kode)))
    }
  }

  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  const satuanSelectOpts = satuanOpts.map(s => ({ value: s.value, label: `${s.label} — ${s.satuan_nama}` }))

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Unit Conversion' }]}
        title="Unit Conversion"
      />

      <Toolbar className="border-gray-300">
        <Button
          size="sm"
          icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
          onClick={openAdd}
          style={{ zoom: '90%' }}
        >
          New
        </Button>

        <Button
          size="sm"
          variant="danger"
          icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
          disabled={selectedIds.size === 0}
          onClick={() => promptDelete(Array.from(selectedIds))}
          style={{ zoom: '90%' }}
        >
          Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
        </Button>

        <ToolbarDivider />

        <ToolbarSearch
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="Cari kode / nama produk..."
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

        <ToolbarDivider />

        <ToolbarGhostButton
          icon={<History className="w-3.5 h-3.5 text-purple-500" />}
          onClick={() => setModuleAuditOpen(true)}
        >
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      {/* Table */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<UnitConversionRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.produk_kode}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 180, menuH = 80
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.produk_kode === r.produk_kode ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.produk_kode) ? 'bg-blue-50' : undefined
          }
          columns={[
            {
              key: '_check',
              header: (
                <input
                  type="checkbox"
                  checked={allSelected}
                  ref={(el) => { if (el) el.indeterminate = someSelected }}
                  onChange={toggleSelectAll}
                  className="cursor-pointer"
                />
              ),
              className: 'w-[36px]',
              align: 'center',
              cell: (r) => (
                <input
                  type="checkbox"
                  checked={selectedIds.has(r.produk_kode)}
                  onChange={() => toggleSelect(r.produk_kode)}
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer"
                />
              ),
            },
            {
              key: 'produk_kode',
              header: 'Product',
              sortable: true,
              className: 'w-[140px]',
              cell: (r) => (
                <button
                  type="button"
                  className="font-mono font-medium text-brand-600 hover:underline text-left"
                  onClick={() => openEdit(r)}
                >
                  {r.produk_kode}
                </button>
              ),
            },
            {
              key: 'produk_nama',
              header: 'Nama Produk',
              sortable: true,
              cell: (r) => <span className="text-gray-700 truncate">{r.produk_nama || '-'}</span>,
            },
            {
              key: 'definition',
              header: 'Definition',
              className: 'w-[180px]',
              cell: (r) => <span className="text-gray-700">{definitionText(r)}</span>,
            },
            {
              key: 'from_unit',
              header: 'From unit',
              sortable: true,
              className: 'w-[100px]',
              cell: (r) => <span className="text-gray-700">{r.from_unit || '-'}</span>,
            },
            {
              key: 'to_unit',
              header: 'To unit',
              sortable: true,
              className: 'w-[100px]',
              cell: (r) => <span className="text-gray-700">{r.to_unit || '-'}</span>,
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
        onRefresh={() => fetchData(page, search, limit, sort)}
      />

      {/* Context menu */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[180px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700"
          >
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
              onClick={() => openEdit(ctxMenu.row)}
            >
              <Pencil className="w-3.5 h-3.5 text-gray-500" />
              Edit
            </button>
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left"
              onClick={() => promptDelete([ctxMenu.row.produk_kode])}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus
            </button>
          </div>
        </>
      )}

      {/* Add / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formData.konversi_id ? 'Edit Unit Conversion' : 'Tambah Unit Conversion'}
        width={480}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>
              Batal
            </Button>
            <Button variant="primary" size="sm" onClick={handleSave} disabled={formSaving}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Produk <span className="text-red-500">*</span>
            </label>
            {formData.konversi_id ? (
              <div className="h-9 px-3 flex items-center text-[13px] bg-gray-50 border border-gray-200 rounded text-gray-500 truncate">
                {formData.produk_kode} - {formData.produk_nama}
              </div>
            ) : (
              <div ref={produkRef} className="relative">
                <Input
                  value={produkQuery}
                  onChange={(e) => handleProdukInput(e.target.value)}
                  onFocus={() => { if (produkResults.length > 0) setProdukOpen(true) }}
                  placeholder="Cari kode / nama produk..."
                />
                {produkOpen && produkResults.length > 0 && (
                  <div className="absolute z-50 top-full left-0 mt-1 w-full min-w-[320px] bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto">
                    {produkResults.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        onMouseDown={() => selectProduk(p)}
                        className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
                      >
                        <span className="font-mono text-xs text-gray-800 w-[90px] flex-shrink-0">{p.produk_kode}</span>
                        <span className="text-xs text-gray-500 truncate">{p.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                From unit <span className="text-red-500">*</span>
              </label>
              <SmallSelect
                value={formData.from_satuan_id}
                onChange={(v) => setFormData((f) => ({ ...f, from_satuan_id: v }))}
                options={satuanSelectOpts}
                placeholder="— Pilih satuan —"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                To unit <span className="text-red-500">*</span>
              </label>
              <SmallSelect
                value={formData.to_satuan_id}
                onChange={(v) => setFormData((f) => ({ ...f, to_satuan_id: v }))}
                options={satuanSelectOpts}
                placeholder="— Pilih satuan —"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Nilai Konversi <span className="text-red-500">*</span>
              <span className="ml-1 text-gray-400 font-normal">(1 From unit = berapa To unit)</span>
            </label>
            <Input
              type="number"
              value={formData.from_nilai}
              onChange={(e) => setFormData((f) => ({ ...f, from_nilai: e.target.value }))}
              placeholder="Contoh: 100"
            />
          </div>

          {formData.from_satuan_id && formData.to_satuan_id && formData.from_nilai && (
            <p className="text-xs text-gray-500 font-mono">
              Preview: 1 {satuanOpts.find(s => s.value === formData.from_satuan_id)?.label} = {formData.from_nilai} {satuanOpts.find(s => s.value === formData.to_satuan_id)?.label}
            </p>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Unit Conversion"
        message={`Yakin ingin menghapus ${deleteIds.length} unit conversion? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Unit Conversion"
          refLabel={auditRow.produk_kode}
          endpoint={`${API.unitConversionAuditTrail}?produk_kode=${auditRow.produk_kode}`}
        />
      )}

      <UserAuditTrailModal
        open={moduleAuditOpen}
        onClose={() => setModuleAuditOpen(false)}
        modul="UnitConversion"
      />
    </div>
  )
}
