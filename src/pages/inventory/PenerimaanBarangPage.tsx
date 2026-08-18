import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import {
  Plus, RefreshCw, Eye
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import {
  PageHeader, Toolbar, ToolbarGhostButton,
  ToolbarSearch, ToolbarDivider
} from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { type Cabang } from '@/components/ui/cabang-select'
import { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'

// ─── Types ────────────────────────────────────────────────────────────────────

interface ReceiptRow {
  receipt_id:          string
  receipt_no:           string
  receipt_no_sj:        string | null
  receipt_date:         string
  receipt_status:       string
  receipt_keterangan:   string | null
  receipt_cabang:       string
  receipt_createdby:    string | null
  receipt_createdon:    string | null
  receipt_updatedby:    string | null
  receipt_updatedon:    string | null
  order_no:             string | null
  supplier_nama:        string | null
  receipt_total_qty:    string | null
  receipt_total_rp:     string | null
}

interface DetailItem {
  dterima_dorder?: number
  dterima_produk: number
  dterima_jumlah: number
  /** null/'' = baris dikosongi (di-skip); 0 = tidak diterima (Cancel); >0 = diterima */
  dterima_qty_received: number | null
  dterima_harga:  number
  dterima_keterangan: string
  batch_number: string
  exp_date: string
  produk_kode?:  string
  produk_nama?:  string
  satuan_nama?:  string
  gudang_kode?:  string
  gudang_nama?:  string
}

interface OrderOption {
  order_id:        string
  order_no:        string
  order_tanggal:   string
  order_bu:        string
  order_keterangan:string | null
  order_supplier:  string
  supplier_nama:   string | null
  cabang_nama:     string | null
}

// ─── Order Beli Search ────────────────────────────────────────────────────────

function OrderSearch({ value, label, options, onChange, disabled }: {
  value: number; label: string
  options: OrderOption[]
  onChange: (opt: OrderOption | null) => void
  disabled?: boolean
}) {
  const [query,   setQuery]   = useState(label)
  const [open,    setOpen]    = useState(false)
  const wrapRef  = useRef<HTMLDivElement>(null)

  useEffect(() => { setQuery(label) }, [label])

  useEffect(() => {
    if (!open) return
    function onMd(e: MouseEvent) {
      if (wrapRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [open])

  const results = query.trim()
    ? options.filter(o =>
        o.order_no.toLowerCase().includes(query.toLowerCase()) ||
        (o.supplier_nama ?? '').toLowerCase().includes(query.toLowerCase()))
    : options

  function handleInput(val: string) {
    setQuery(val)
    setOpen(true)
    if (!val.trim()) onChange(null)
  }

  return (
    <div ref={wrapRef} className="relative">
      <input
        disabled={disabled}
        className="w-full h-8 border border-gray-300 rounded px-2 text-sm text-gray-700 focus:outline-none focus:border-brand-400 disabled:bg-gray-50"
        placeholder="Cari No. Order Beli..."
        value={query}
        onChange={e => handleInput(e.target.value)}
        onFocus={() => setOpen(true)}
      />
      {open && results.length > 0 && (
        <ul className="absolute z-50 top-full left-0 mt-0.5 w-full max-h-56 overflow-y-auto bg-white border border-gray-200 rounded shadow-md text-sm">
          {results.map(o => (
            <li key={o.order_id}
              className={cn('px-3 py-1.5 hover:bg-blue-50 cursor-pointer', String(value) === o.order_id && 'bg-blue-50')}
              onMouseDown={() => { onChange(o); setQuery(o.order_no); setOpen(false) }}>
              <span className="font-medium">{o.order_no}</span>
              <span className="ml-2 text-gray-400 text-xs">{o.supplier_nama}</span>
            </li>
          ))}
        </ul>
      )}
      {open && query.trim() && results.length === 0 && (
        <ul className="absolute z-50 top-full left-0 mt-0.5 w-full bg-white border border-gray-200 rounded shadow-md text-sm">
          <li className="px-3 py-1.5 text-gray-400">Tidak ditemukan</li>
        </ul>
      )}
    </div>
  )
}

// ─── Status colors ────────────────────────────────────────────────────────────

const STATUS_COLOR: Record<string, string> = {
  Received: 'bg-green-100 text-green-700',
  Tertutup: 'bg-gray-100 text-gray-600',
  Batal:    'bg-red-100 text-red-700',
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function PenerimaanBarangPage() {
  const { user } = useAuth()

  // ── List state ──
  const [rows,       setRows]       = useState<ReceiptRow[]>([])
  const [total,      setTotal]      = useState(0)
  const [loading,    setLoading]    = useState(false)
  const [page,       setPage]       = useState(1)
  const [limit] = useState(20)
  const [search,     setSearch]     = useState('')
  const [searchDraft,setSearchDraft]= useState('')
  const [selectedCabang, setSelectedCabang] = useState(user?.user_cabang ?? '')
  const [filterStatus,   setFilterStatus]   = useState('')
  const [filterFrom,     setFilterFrom]     = useState('')
  const [filterTo,       setFilterTo]       = useState('')
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; row: ReceiptRow } | null>(null)

  // ── Dropdowns ──
  const [orderOpts,   setOrderOpts]   = useState<OrderOption[]>([])

  // ── Form state ──
  const [showForm,    setShowForm]    = useState(false)
  const [formTgl,     setFormTgl]     = useState(new Date().toISOString().slice(0, 10))
  const [formSupplierNama, setFormSupplierNama] = useState('')
  const [formCabangNama,   setFormCabangNama]   = useState('')
  const [formCabangKode,   setFormCabangKode]   = useState('')
  const [formOrderId,      setFormOrderId]      = useState(0)
  const [formSuratJalan, setFormSuratJalan] = useState('')
  const [formKeterangan, setFormKeterangan] = useState('')
  const [formItems,   setFormItems]   = useState<DetailItem[]>([])
  const [formSaving,  setFormSaving]  = useState(false)
  const [formLoading] = useState(false)

  // ── Bulk fill Batch Number / Expired Date — HIDE sementara bersama UI & applyBulkToAll() ──
  // const [bulkBatch,   setBulkBatch]   = useState('')
  // const [bulkExpDate, setBulkExpDate] = useState('')

  // ── View modal ──
  const [showView,    setShowView]    = useState(false)
  const [viewData,    setViewData]    = useState<{ master: ReceiptRow; details: DetailItem[] } | null>(null)

  // ── Confirm dialogs ──
  const [confirmSave,   setConfirmSave]   = useState(false)

  // ── Audit ──
  const [auditOpen, setAuditOpen] = useState(false)

  const isAdmin  = user?.user_groupid === '1'
  const itemsEditable = formOrderId > 0

  // ─── Load list ────────────────────────────────────────────────────────────

  const loadList = useCallback(async (pg = page, lim = limit, q = search) => {
    setLoading(true)
    try {
      const body: Record<string, string> = {
        start: String((pg - 1) * lim),
        limit: String(lim),
        query: q,
        cabang: selectedCabang,
        filter_status: filterStatus,
        filter_from:   filterFrom,
        filter_to:     filterTo,
      }
      const res = await apiFetch<{ success: boolean; total: number; results: ReceiptRow[] }>(
        API.pbList,
        { method: 'POST', body: toFormBody(body) }
      )
      if (res.success) { setRows(res.results); setTotal(res.total) }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal memuat data.')
    } finally { setLoading(false) }
  }, [page, limit, search, selectedCabang, filterStatus, filterFrom, filterTo])

  useEffect(() => { loadList() }, [loadList])

  // ─── Load order dropdown by cabang when form opens ───────────────────────

  useEffect(() => {
    if (!showForm) return
    apiFetch<{ success: boolean; results: OrderOption[] }>(
      `${API.pbOrderDropdown}?bu=${encodeURIComponent(selectedCabang)}`
    ).then(r => { if (r.success) setOrderOpts(r.results) }).catch(() => {})
  }, [showForm, selectedCabang])

  // ─── Load items from PO when order selected ───────────────────────────────

  async function loadOrderItems(orderId: number) {
    if (orderId === 0) { setFormItems([]); return }
    try {
      const res = await apiFetch<{ success: boolean; results: DetailItem[] }>(
        `${API.pbOrderItems}?order_id=${orderId}`
      )
      if (res.success && res.results.length > 0) {
        setFormItems(res.results.map(it => ({ ...it, dterima_qty_received: it.dterima_jumlah, batch_number: '', exp_date: '' })))
      } else setFormItems([])
    } catch { setFormItems([]) }
  }

  // ─── Open Add ─────────────────────────────────────────────────────────────

  function openAdd() {
    setFormTgl(new Date().toISOString().slice(0, 10))
    setFormSupplierNama('')
    setFormCabangNama('')
    setFormCabangKode('')
    setFormOrderId(0)
    setFormSuratJalan('')
    setFormKeterangan('')
    setFormItems([])
    setShowForm(true)
  }

  // applyBulkToAll() — HIDE sementara bersama UI bulk fill Batch Number/Expired
  // Date di atas. Dinonaktifkan (bukan dihapus) supaya gampang dikembalikan.
  // function applyBulkToAll() {
  //   setFormItems(prev => prev.map(it => ({
  //     ...it,
  //     batch_number: bulkBatch || it.batch_number,
  //     exp_date:     bulkExpDate || it.exp_date,
  //   })))
  // }

  // ─── Open View ────────────────────────────────────────────────────────────

  async function openView(id: string) {
    try {
      const res = await apiFetch<{ success: boolean; master: ReceiptRow; details: DetailItem[] }>(
        `${API.pbDetail}?receipt_id=${id}`
      )
      if (res.success) { setViewData({ master: res.master, details: res.details }); setShowView(true) }
    } catch {}
  }

  // ─── Validate & Save ──────────────────────────────────────────────────────

  // Baris terisi = qty_received bukan null (0 termasuk terisi -> tidak diterima/Cancel).
  function isFilled(it: DetailItem): boolean {
    return it.dterima_produk > 0 && it.dterima_qty_received !== null
  }

  function validateForm(): string | null {
    if (!formSuratJalan.trim()) return 'No. Surat Jalan wajib diisi.'
    if (!formOrderId)           return 'No. Order Beli wajib dipilih.'
    if (formItems.filter(isFilled).length === 0) return 'Isi minimal satu Qty Received (kosongkan baris yang belum diterima).'
    return null
  }

  function handleClickSimpan() {
    // Validasi Surat Jalan (dan lainnya) langsung saat klik Simpan, sebelum dialog konfirmasi muncul.
    const err = validateForm()
    if (err) { toast.error(err); return }
    setConfirmSave(true)
  }

  async function executeSave() {
    const validItems = formItems.filter(isFilled)
    const body = toFormBody({
      terima_order:       String(formOrderId),
      terima_cabang:      formCabangKode,
      terima_tanggal:     formTgl,
      terima_surat_jalan: formSuratJalan,
      terima_keterangan:  formKeterangan,
      details: JSON.stringify(validItems),
    })

    setFormSaving(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(
        API.pbCreate, { method: 'POST', body }
      )
      if (!res.success) { toast.error(res.message); return }
      toast.success(res.message)
      setShowForm(false)
      loadList(1, limit, search)
      setPage(1)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan.')
    } finally { setFormSaving(false) }
  }

  // ─── Item helpers ─────────────────────────────────────────────────────────

  function updateItem(idx: number, patch: Partial<DetailItem>) {
    setFormItems(prev => prev.map((it, i) => i === idx ? { ...it, ...patch } : it))
  }

  // ─── Context menu ─────────────────────────────────────────────────────────

  useEffect(() => {
    function onDoc() { setContextMenu(null) }
    document.addEventListener('click', onDoc)
    return () => document.removeEventListener('click', onDoc)
  }, [])

  // ─── Columns ─────────────────────────────────────────────────────────────

  const tableColumns: import('@/components/ui/data-table').DataTableColumn<ReceiptRow>[] = [
    { key: 'receipt_no',      header: 'No. Receipt',  sortable: true,  cell: r => <span className="font-mono">{r.receipt_no}</span> },
    { key: 'receipt_date',    header: 'Tanggal',       sortable: true,  cell: r => formatDate(r.receipt_date) },
    { key: 'supplier_nama',   header: 'Supplier',      sortable: true,  cell: r => r.supplier_nama ?? '-' },
    { key: 'order_no',        header: 'No. PO',                         cell: r => r.order_no ?? '-' },
    { key: 'receipt_no_sj',   header: 'Surat Jalan',                    cell: r => r.receipt_no_sj ?? '-' },
    { key: 'receipt_total_qty', header: 'Total Qty',   align: 'right',  cell: r => r.receipt_total_qty ?? '0' },
    {
      key: 'receipt_status', header: 'Status', sortable: true,
      cell: r => (
        <span className={cn('px-1.5 py-0.5 rounded text-[11px] font-medium', STATUS_COLOR[r.receipt_status] ?? 'bg-gray-100 text-gray-600')}>
          {r.receipt_status}
        </span>
      ),
    },
    { key: 'receipt_createdby',  header: 'Dibuat',     cell: r => r.receipt_createdby ?? '-' },
    { key: 'receipt_createdon',  header: 'Tgl Dibuat', cell: r => formatDateTime(r.receipt_createdon) },
  ]

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory' }, { label: 'Penerimaan Barang' }]}
        title="Penerimaan Barang"
        right={
          isAdmin ? (
            <select
              className="border border-gray-300 rounded px-2 py-1 text-sm"
              value={selectedCabang}
              onChange={e => { setSelectedCabang(e.target.value); setPage(1) }}>
              <option value="">Semua Cabang</option>
              {(user as unknown as { cabangList?: Cabang[] })?.cabangList?.map((c: Cabang) => (
                <option key={c.cabang_kode} value={c.cabang_kode}>{c.cabang_nama}</option>
              ))}
            </select>
          ) : undefined
        }
      />

      <Toolbar>
        <Button size="sm" onClick={openAdd} className="gap-1.5">
          <Plus size={14} /> Tambah
        </Button>

        <ToolbarDivider />

        {/* Status filter */}
        <select
          className="border border-gray-300 rounded px-2 py-1 text-sm"
          value={filterStatus}
          onChange={e => { setFilterStatus(e.target.value); setPage(1) }}>
          <option value="">Semua Status</option>
          <option value="Received">Received</option>
          <option value="Tertutup">Tertutup</option>
          <option value="Batal">Batal</option>
        </select>

        {/* Date range */}
        <input type="date" className="border border-gray-300 rounded px-2 py-1 text-sm"
          value={filterFrom} onChange={e => { setFilterFrom(e.target.value); setPage(1) }} />
        <span className="text-gray-400 text-sm">s/d</span>
        <input type="date" className="border border-gray-300 rounded px-2 py-1 text-sm"
          value={filterTo} onChange={e => { setFilterTo(e.target.value); setPage(1) }} />

        <ToolbarDivider />

        <ToolbarGhostButton onClick={() => loadList()} title="Refresh">
          <RefreshCw size={14} />
        </ToolbarGhostButton>

        <AuditIconButton onClick={() => setAuditOpen(true)} />

        <div className="ml-auto">
          <ToolbarSearch
            value={searchDraft}
            onChange={e => setSearchDraft((e.target as HTMLInputElement).value)}
            onKeyDown={e => { if (e.key === 'Enter') { setSearch(searchDraft); setPage(1) } }}
            placeholder="Cari no. receipt, surat jalan, supplier..."
          />
        </div>
      </Toolbar>

      {/* Table */}
      <div className="flex-1 min-h-0 overflow-auto mt-2">
        <DataTable
          columns={tableColumns}
          data={rows}
          rowKey={r => r.receipt_id}
          loading={loading}
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          onRowClick={row => openView(row.receipt_id)}
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            setContextMenu({ x: e.clientX, y: e.clientY, row })
          }}
        />
      </div>

      <Pagination
        page={page} total={total} limit={limit}
        onPageChange={p => { setPage(p); loadList(p, limit, search) }}
      />

      {/* Context menu */}
      {contextMenu && (
        <div
          className="fixed z-50 bg-white border border-gray-200 rounded shadow-lg py-1 min-w-[140px] text-sm"
          style={{ top: contextMenu.y, left: contextMenu.x }}
          onClick={e => e.stopPropagation()}>
          <button className="flex items-center gap-2 px-3 py-1.5 w-full hover:bg-gray-50"
            onClick={() => { openView(contextMenu.row.receipt_id); setContextMenu(null) }}>
            <Eye size={13} /> Detail
          </button>
        </div>
      )}

      {/* ── Form Modal ─────────────────────────────────────────────────────── */}
      <Modal
        open={showForm}
        onClose={() => { if (!formSaving) setShowForm(false) }}
        title="Tambah Penerimaan Barang"
        width={1300} centered bodyPadding={false}
        footer={
          <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-gray-200">
            <Button variant="ghost" size="sm" onClick={() => setShowForm(false)} disabled={formSaving}>
              Batal
            </Button>
            <Button size="sm" onClick={handleClickSimpan} disabled={formSaving || formLoading}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }>

        {formLoading ? (
          <div className="flex items-center justify-center h-40 text-gray-400">Memuat...</div>
        ) : (
          <div className="flex flex-col">
            {/* ── Grup 1: No. Order Beli + Tanggal + Surat Jalan ─────────── */}
            <div className="px-5 pt-4 pb-3 grid grid-cols-3 gap-4 border-b border-gray-200">
              <div className="col-span-3">
                <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-2">Purchase Order</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">No. Order Beli <span className="text-red-500">*</span></label>
                <OrderSearch
                  value={formOrderId}
                  label={orderOpts.find(o => Number(o.order_id) === formOrderId)?.order_no ?? ''}
                  options={orderOpts}
                  onChange={opt => {
                    const v = opt ? Number(opt.order_id) : 0
                    setFormOrderId(v)
                    if (opt) {
                      setFormSupplierNama(opt.supplier_nama ?? '')
                      setFormCabangNama(opt.cabang_nama ?? '')
                      setFormCabangKode(opt.order_bu ?? '')
                      setFormKeterangan(opt.order_keterangan ?? '')
                    } else {
                      setFormSupplierNama('')
                      setFormCabangNama('')
                      setFormCabangKode('')
                      setFormKeterangan('')
                    }
                    loadOrderItems(v)
                  }}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal Terima <span className="text-red-500">*</span></label>
                <input type="date" value={formTgl}
                  onChange={e => setFormTgl(e.target.value)}
                  className="w-full h-8 border border-gray-300 rounded px-2 text-sm text-gray-700 focus:outline-none focus:border-brand-400" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">No. Surat Jalan <span className="text-red-500">*</span></label>
                <Input value={formSuratJalan}
                  onChange={e => setFormSuratJalan(e.target.value)} placeholder="No. surat jalan..." className="h-8" />
              </div>
            </div>

            {/* ── Grup 2: Auto-filled dari PO (disabled) ──────────────────── */}
            <div className="px-5 pt-3 pb-4 grid grid-cols-3 gap-4 border-b border-gray-200">
              <div className="col-span-3">
                <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-2">Informasi Order</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Supplier</label>
                <Input value={formSupplierNama || '-'} readOnly className="bg-gray-50 text-gray-500 cursor-default h-8" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Cabang Pembuat</label>
                <Input value={formCabangNama || '-'} readOnly className="bg-gray-50 text-gray-500 cursor-default h-8" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan PO</label>
                <Input value={formKeterangan || '-'} readOnly className="bg-gray-50 text-gray-500 cursor-default h-8" />
              </div>
            </div>

            {/* ── Detail items ───────────────────────────────────────────── */}
            <div className="px-5 py-3">
              <div className="flex items-center justify-between mb-2 gap-3 flex-wrap">
                <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Item Produk</span>
                {!itemsEditable && (
                  <span className="text-[11px] text-gray-400">Pilih No. Order Beli untuk mengaktifkan tabel item.</span>
                )}
                {/* Bulk fill Batch Number/Expired Date — HIDE sementara (lihat state bulkBatch/bulkExpDate). */}
              </div>

              {formItems.length === 0 ? (
                <p className="py-4 text-center text-[12px] border border-dashed rounded-lg border-gray-200 text-gray-400">
                  {itemsEditable ? 'Tidak ada item tersisa untuk diterima pada PO ini.' : 'Pilih No. Order Beli untuk menampilkan item.'}
                </p>
              ) : (
                <div className={cn('border border-gray-200 rounded-lg overflow-hidden', !itemsEditable && 'opacity-50 pointer-events-none')}>
                  <div className="overflow-auto" style={{ maxHeight: 320 }}>
                    <table className="w-full text-[13px]" style={{ minWidth: 1100 }}>
                      <thead className="sticky top-0 z-10">
                        <tr className="border-b border-gray-200 bg-gray-50/60">
                          <th className="text-center px-2 py-1.5 font-medium text-gray-600 w-7">#</th>
                          <th className="text-left px-2 py-1.5 font-medium text-gray-600">Produk</th>
                          <th className="text-left px-2 py-1.5 font-medium text-gray-600 w-[100px]">Satuan</th>
                          <th className="text-left px-2 py-1.5 font-medium text-gray-600 w-[120px]">Warehouse</th>
                          <th className="text-right px-2 py-1.5 font-medium text-gray-600 w-[90px]">Order Qty</th>
                          <th className="text-right px-2 py-1.5 font-medium text-gray-600 w-[100px]">Qty Received</th>
                          <th className="text-right px-2 py-1.5 font-medium text-gray-600 w-[100px]">Harga</th>
                          {/* Kolom Batch Number/Expired Date — HIDE sementara. */}
                        </tr>
                      </thead>
                      <tbody>
                        {formItems.map((item, idx) => (
                          <tr key={idx} className="border-b border-gray-100 hover:bg-gray-50/60">
                            <td className="px-2 py-1.5 text-center text-gray-400 text-xs">{idx + 1}</td>
                            <td className="px-2 py-1.5">
                              {item.produk_nama ?? '-'}<span className="ml-1 text-gray-400 text-xs">{item.produk_kode}</span>
                            </td>
                            <td className="px-2 py-1.5 text-gray-700">
                              {item.satuan_nama ?? '-'}
                            </td>
                            <td className="px-2 py-1.5 text-gray-700">
                              {item.gudang_nama ?? '-'}
                            </td>
                            <td className="px-2 py-1.5 text-right text-gray-700">
                              {item.dterima_jumlah}
                            </td>
                            <td className="px-2 py-1.5 text-right">
                              <input type="number" min={0} step="any" disabled={!itemsEditable}
                                placeholder="kosong = skip"
                                className="w-full border border-gray-200 rounded px-1 py-1 text-[13px] text-right focus:outline-none focus:border-brand-400 disabled:bg-gray-100"
                                value={item.dterima_qty_received ?? ''}
                                onChange={e => {
                                  const v = e.target.value
                                  updateItem(idx, { dterima_qty_received: v === '' ? null : (parseFloat(v) || 0) })
                                }} />
                            </td>
                            <td className="px-2 py-1.5 text-right text-gray-700">
                              {Number(item.dterima_harga).toLocaleString('id-ID')}
                            </td>
                            {/* Input Batch Number/Expired Date — HIDE sementara (batch_number/exp_date tetap terkirim kosong ke backend). */}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* ── View Modal ─────────────────────────────────────────────────────── */}
      <Modal
        open={showView}
        onClose={() => setShowView(false)}
        title={`Detail Penerimaan — ${viewData?.master.receipt_no ?? ''}`}
        width={1100}
        footer={<Button variant="ghost" onClick={() => setShowView(false)}>Tutup</Button>}>
        {viewData && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div><span className="text-gray-500">Tanggal:</span> <strong>{formatDate(viewData.master.receipt_date)}</strong></div>
              <div><span className="text-gray-500">Status:</span> <span className={cn('px-1.5 py-0.5 rounded text-xs font-medium', STATUS_COLOR[viewData.master.receipt_status] ?? 'bg-gray-100 text-gray-600')}>{viewData.master.receipt_status}</span></div>
              <div><span className="text-gray-500">Supplier:</span> <strong>{viewData.master.supplier_nama ?? '-'}</strong></div>
              <div><span className="text-gray-500">No. PO:</span> <strong>{viewData.master.order_no ?? '-'}</strong></div>
              <div><span className="text-gray-500">Surat Jalan:</span> <strong>{viewData.master.receipt_no_sj ?? '-'}</strong></div>
              <div><span className="text-gray-500">Keterangan:</span> <strong>{viewData.master.receipt_keterangan ?? '-'}</strong></div>
            </div>
            <div className="border border-gray-200 rounded overflow-auto max-h-72">
              <table className="w-full text-xs border-collapse min-w-[900px]">
                <thead className="bg-gray-50 sticky top-0">
                  <tr className="border-b border-gray-200">
                    <th className="px-2 py-1.5 text-center w-8">#</th>
                    <th className="px-2 py-1.5 text-left">Produk</th>
                    <th className="px-2 py-1.5 text-left w-24">Satuan</th>
                    <th className="px-2 py-1.5 text-left w-24">Gudang</th>
                    <th className="px-2 py-1.5 text-right w-20">Jumlah</th>
                    <th className="px-2 py-1.5 text-right w-28">Harga</th>
                    {/* Kolom Batch/Exp. Date — HIDE sementara. */}
                  </tr>
                </thead>
                <tbody>
                  {viewData.details.map((d, i) => (
                    <tr key={i} className="border-b border-gray-100">
                      <td className="px-2 py-1.5 text-center text-gray-400">{i + 1}</td>
                      <td className="px-2 py-1.5">{d.produk_nama ?? '-'}<span className="ml-1 text-gray-400">{d.produk_kode}</span></td>
                      <td className="px-2 py-1.5">{d.satuan_nama ?? '-'}</td>
                      <td className="px-2 py-1.5">{d.gudang_nama ?? '-'}</td>
                      <td className="px-2 py-1.5 text-right">{d.dterima_jumlah}</td>
                      <td className="px-2 py-1.5 text-right">{Number(d.dterima_harga).toLocaleString('id-ID')}</td>
                      {/* Kolom Batch/Exp. Date — HIDE sementara. */}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* ── Confirm Save ──────────────────────────────────────────────────── */}
      <ConfirmDialog
        open={confirmSave}
        title="Simpan Penerimaan Barang"
        message="Data akan langsung diposting ke stok, buku besar, dan status Order Beli. Lanjutkan?"
        confirmText="Simpan"
        onConfirm={() => { setConfirmSave(false); executeSave() }}
        onClose={() => setConfirmSave(false)} />

      {/* ── Audit Trail ───────────────────────────────────────────────────── */}
      <UserAuditTrailModal
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        modul="PenerimaanBarang" />
    </div>
  )
}
