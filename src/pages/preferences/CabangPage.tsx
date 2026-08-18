import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Search, Plus, History, Trash2 } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import DataTable, { calcPageLimit, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import { SelectSearch } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePagePerm } from '@/hooks/usePagePerm'

// ─── Master Cabang ───────────────────────────────────────────────────────────
// cabang_kode adalah kunci yang dipakai hampir seluruh modul (POS, inventory,
// diskon, harga per-cabang). Identitas perusahaan di sini (cabang_pt, alamat,
// NPWP, telepon, fax) dipakai sebagai kop faktur cetak POS.

interface CabangRow {
  cabang_id:        string
  cabang_kode:      string
  cabang_nama:      string
  cabang_type:      string | null
  cabang_pt:        string | null
  cabang_alamat:    string | null
  cabang_kota:      string | null
  cabang_propinsi:  string | null
  cabang_kodepos:   string | null
  cabang_phone:     string | null
  cabang_fax:       string | null
  cabang_whatsapp:  string | null
  cabang_npwp:      string | null
  cabang_ppn:       string | null
  cabang_aktif:     string
  // Akun cabang (tabel cabang_akun) — di-join oleh backend.
  akun_kas_id:       string | null
  akun_piutang_id:   string | null
  akun_hutang_id:    string | null
  akun_kas_kode:     string | null
  akun_kas_nama:     string | null
  akun_piutang_kode: string | null
  akun_piutang_nama: string | null
  akun_hutang_kode:  string | null
  akun_hutang_nama:  string | null
}

interface AkunOpt { value: string; label: string; code?: string }

interface ApiResponse { success: boolean; total: number; results: CabangRow[] }

const STATUS_OPTS = [
  { value: '',            label: 'Semua Status' },
  { value: 'Aktif',       label: 'Aktif' },
  { value: 'Tidak Aktif', label: 'Tidak Aktif' },
]
const AKTIF_OPTS = [
  { value: 'Aktif',       label: 'Aktif' },
  { value: 'Tidak Aktif', label: 'Tidak Aktif' },
]
const PPN_OPTS = [
  { value: 'PPN',    label: 'PPN' },
  { value: 'NO PPN', label: 'NO PPN' },
]
const TYPE_OPTS = [
  { value: '',         label: '—' },
  { value: 'Miracle',  label: 'Miracle' },
  { value: 'Ultimate', label: 'Ultimate' },
]

const EMPTY_FORM = {
  cabang_id: '', cabang_kode: '', cabang_nama: '', cabang_type: '',
  cabang_pt: '', cabang_alamat: '', cabang_kota: '', cabang_propinsi: '',
  cabang_kodepos: '', cabang_phone: '', cabang_fax: '', cabang_whatsapp: '',
  cabang_npwp: '', cabang_ppn: 'PPN', cabang_aktif: 'Aktif',
  akun_kas_id: '', akun_piutang_id: '', akun_hutang_id: '',
}

export default function CabangPage() {
  // Hak akses halaman ini (RCUDS) — tombol aksi disembunyikan bila tak berhak.
  const { canCreate, canUpdate, canDelete } = usePagePerm()
  const tableContainerRef = useRef<HTMLDivElement>(null)

  const [rows, setRows]       = useState<CabangRow[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [limit, setLimit]     = useState(20)
  const [loading, setLoading] = useState(false)

  const [searchInput, setSearchInput]   = useState('')
  const [search, setSearch]             = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const [selected, setSelected] = useState<Set<string>>(new Set())

  const [formOpen, setFormOpen]     = useState(false)
  const [form, setForm]             = useState(EMPTY_FORM)
  const [formSaving, setFormSaving] = useState(false)

  // Opsi lookup akun (dipakai 3 field: kas, piutang, hutang).
  const [akunOpts, setAkunOpts] = useState<AkunOpt[]>([])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleting, setDeleting]           = useState(false)
  const [auditOpen, setAuditOpen]         = useState(false)

  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const r = calcPageLimit(h)
      setLimit((prev) => { if (prev === r) return prev; setPage(1); return r })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const fetchData = useCallback(async (pg: number, q: string, status: string, lim: number) => {
    setLoading(true)
    try {
      const r = await apiFetch<ApiResponse>(API.cabangList2, {
        method: 'POST',
        body: toFormBody({
          start: String((pg - 1) * lim), limit: String(lim),
          query: q, filter_aktif: status,
        }),
      })
      if (r.success) { setRows(r.results ?? []); setTotal(Number(r.total) || 0); setSelected(new Set()) }
    } catch {
      toast.error('Gagal memuat data cabang.')
      setRows([]); setTotal(0)
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchData(page, search, statusFilter, limit) }, [fetchData, page, search, statusFilter, limit])

  function handleSearch() { setPage(1); setSearch(searchInput) }
  function handleReset()  { setSearchInput(''); setSearch(''); setStatusFilter(''); setPage(1) }

  function openAdd() { setForm(EMPTY_FORM); setAkunOpts([]); setFormOpen(true) }

  // Lookup akun — dipakai bersama oleh ketiga field akun.
  const searchAkun = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: { akun_id: string; akun_kode: string; akun_nama: string }[] }>(
      `${API.appSettingAkunSearch}?q=${encodeURIComponent(q)}`
    ).then((r) => {
      if (!r.success) return
      setAkunOpts((r.results ?? []).map((a) => ({
        value: String(a.akun_id), label: `${a.akun_kode} - ${a.akun_nama}`, code: a.akun_kode,
      })))
    }).catch(() => {})
  }, [])

  function openEdit(row: CabangRow) {
    setForm({
      cabang_id: row.cabang_id, cabang_kode: row.cabang_kode, cabang_nama: row.cabang_nama,
      cabang_type: row.cabang_type ?? '', cabang_pt: row.cabang_pt ?? '',
      cabang_alamat: row.cabang_alamat ?? '', cabang_kota: row.cabang_kota ?? '',
      cabang_propinsi: row.cabang_propinsi ?? '', cabang_kodepos: row.cabang_kodepos ?? '',
      cabang_phone: row.cabang_phone ?? '', cabang_fax: row.cabang_fax ?? '',
      cabang_whatsapp: row.cabang_whatsapp ?? '', cabang_npwp: row.cabang_npwp ?? '',
      cabang_ppn: row.cabang_ppn ?? 'PPN', cabang_aktif: row.cabang_aktif ?? 'Aktif',
      akun_kas_id:     row.akun_kas_id     ?? '',
      akun_piutang_id: row.akun_piutang_id ?? '',
      akun_hutang_id:  row.akun_hutang_id  ?? '',
    })
    // Sticky option: SelectSearch hanya menampilkan label bila value ada di
    // options — tanpa ini akun tersimpan tampak kosong sebelum user mengetik.
    setAkunOpts([
      ...(row.akun_kas_id     ? [{ value: row.akun_kas_id,     label: `${row.akun_kas_kode ?? ''} - ${row.akun_kas_nama ?? ''}` }] : []),
      ...(row.akun_piutang_id ? [{ value: row.akun_piutang_id, label: `${row.akun_piutang_kode ?? ''} - ${row.akun_piutang_nama ?? ''}` }] : []),
      ...(row.akun_hutang_id  ? [{ value: row.akun_hutang_id,  label: `${row.akun_hutang_kode ?? ''} - ${row.akun_hutang_nama ?? ''}` }] : []),
    ])
    setFormOpen(true)
  }

  function setVal(k: keyof typeof EMPTY_FORM, v: string) { setForm((f) => ({ ...f, [k]: v })) }

  async function handleSave() {
    if (!form.cabang_kode.trim()) { toast.error('Kode cabang wajib diisi.'); return }
    if (!form.cabang_nama.trim()) { toast.error('Nama cabang wajib diisi.'); return }
    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.cabangSave, {
        method: 'POST', body: toFormBody({ ...form }),
      })
      if (r.success) {
        toast.success(r.message)
        setFormOpen(false)
        fetchData(page, search, statusFilter, limit)
      } else toast.error(r.message)
    } catch { toast.error('Gagal menyimpan cabang.') }
    finally { setFormSaving(false) }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.cabangDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify([...selected]) }),
      })
      if (r.success) { toast.success(r.message); setDeleteConfirm(false); fetchData(page, search, statusFilter, limit) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menghapus cabang.') }
    finally { setDeleting(false) }
  }

  const allIds     = rows.map((r) => r.cabang_id)
  const allChecked = allIds.length > 0 && allIds.every((id) => selected.has(id))
  const someChecked = allIds.some((id) => selected.has(id))

  const columns: DataTableColumn<CabangRow>[] = [
    {
      key: '_check', align: 'center',
      header: (
        <input type="checkbox" checked={allChecked}
          ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked }}
          onChange={() => setSelected(allChecked ? new Set() : new Set(allIds))}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer" />
      ),
      cell: (r) => (
        <input type="checkbox" checked={selected.has(r.cabang_id)}
          onChange={() => setSelected((s) => {
            const n = new Set(s)
            n.has(r.cabang_id) ? n.delete(r.cabang_id) : n.add(r.cabang_id)
            return n
          })}
          onClick={(e) => e.stopPropagation()}
          className="w-3.5 h-3.5 accent-brand-600 cursor-pointer" />
      ),
    },
    {
      key: 'cabang_kode', header: 'Kode', sortable: true, className: 'w-[80px]',
      // Tanpa hak Update, kode tidak lagi tampak seperti tombol edit — modal
      // masih bisa dibuka untuk MELIHAT (tombol Simpan-nya sudah disabled),
      // tapi warna brand-nya menjanjikan aksi yang tidak dimiliki user.
      cell: (r) => canUpdate
        ? (
          <button onClick={() => openEdit(r)} className="font-mono text-brand-600 hover:underline font-medium">
            {r.cabang_kode}
          </button>
        )
        : (
          <button onClick={() => openEdit(r)} title="Lihat detail cabang (read-only)"
            className="font-mono text-gray-700 hover:underline">
            {r.cabang_kode}
          </button>
        ),
    },
    { key: 'cabang_nama', header: 'Nama Cabang', sortable: true, cell: (r) => <span className="text-gray-700">{r.cabang_nama}</span> },
    { key: 'cabang_pt',   header: 'Badan Usaha', className: 'w-[200px]', cell: (r) => <span className="text-gray-600 truncate">{r.cabang_pt || '-'}</span> },
    { key: 'cabang_kota', header: 'Kota', className: 'w-[130px]', cell: (r) => <span className="text-gray-600">{r.cabang_kota || '-'}</span> },
    { key: 'cabang_phone', header: 'Telepon', className: 'w-[120px]', cell: (r) => <span className="text-gray-600">{r.cabang_phone || '-'}</span> },
    {
      key: 'akun_kas_kode', header: 'Akun Kas', className: 'w-[110px]',
      cell: (r) => r.akun_kas_kode
        ? <span className="font-mono text-gray-600" title={r.akun_kas_nama ?? ''}>{r.akun_kas_kode}</span>
        : <span className="text-gray-300">—</span>,
    },
    {
      key: 'cabang_ppn', header: 'PPN', className: 'w-[90px]', align: 'center',
      cell: (r) => (
        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.cabang_ppn === 'NO PPN' ? 'bg-gray-100 text-gray-600' : 'bg-blue-50 text-blue-700'}`}>
          {r.cabang_ppn || 'PPN'}
        </span>
      ),
    },
    {
      key: 'cabang_aktif', header: 'Status', className: 'w-[100px]',
      cell: (r) => (
        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.cabang_aktif === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
          {r.cabang_aktif}
        </span>
      ),
    },
  ]

  const lbl = 'block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1'

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Preferences' }, { label: 'Cabang' }]}
        title="Cabang"
      />

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>New</Button>
        )}
        {canDelete && (
          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" />} style={{ zoom: '90%' }}
            disabled={selected.size === 0} onClick={() => setDeleteConfirm(true)}>Delete</Button>
        )}

        <ToolbarDivider />

        <div style={{ zoom: '90%' }}>
          <SmallSelect value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1) }} options={STATUS_OPTS} />
        </div>

        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSearch() }} placeholder="Cari kode / nama / kota..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />

        <ToolbarDivider />

        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>Reset</ToolbarGhostButton>
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setAuditOpen(true)}>Audit Trail</ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<CabangRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          data={rows}
          rowKey={(r) => r.cabang_id}
          columns={columns}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage} onRefresh={() => fetchData(page, search, statusFilter, limit)} />

      {/* ── Form Tambah / Edit ── */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={form.cabang_id ? 'Edit Cabang' : 'Tambah Cabang'}
        width={720}
        centered
        bodyPadding
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            {/* TAMBAH butuh C, EDIT butuh U — syarat menyesuaikan mode modal. */}
            <Button variant="primary" size="sm" onClick={handleSave}
              disabled={formSaving || !(form.cabang_id ? canUpdate : canCreate)}
              title={(form.cabang_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${form.cabang_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-3">
              <label className={lbl}>Kode <span className="text-red-500">*</span></label>
              <Input value={form.cabang_kode} maxLength={3}
                onChange={(e) => setVal('cabang_kode', e.target.value.toUpperCase())} placeholder="mis. TH" />
            </div>
            <div className="col-span-6">
              <label className={lbl}>Nama Cabang <span className="text-red-500">*</span></label>
              <Input value={form.cabang_nama} onChange={(e) => setVal('cabang_nama', e.target.value)} placeholder="Miracle ..." />
            </div>
            <div className="col-span-3">
              <label className={lbl}>Tipe</label>
              <SmallSelect value={form.cabang_type} onChange={(v) => setVal('cabang_type', v)} options={TYPE_OPTS} />
            </div>
          </div>

          <div>
            <label className={lbl}>Badan Usaha (kop faktur)</label>
            <Input value={form.cabang_pt} onChange={(e) => setVal('cabang_pt', e.target.value)} placeholder="PT ..." />
          </div>

          <div>
            <label className={lbl}>Alamat</label>
            <textarea value={form.cabang_alamat} onChange={(e) => setVal('cabang_alamat', e.target.value)} rows={2}
              className="w-full px-2.5 py-2 text-[13px] border border-gray-300 rounded outline-none focus:border-brand-400 resize-y"
              placeholder="Alamat lengkap..." />
          </div>

          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-4">
              <label className={lbl}>Kota</label>
              <Input value={form.cabang_kota} onChange={(e) => setVal('cabang_kota', e.target.value)} />
            </div>
            <div className="col-span-5">
              <label className={lbl}>Propinsi</label>
              <Input value={form.cabang_propinsi} onChange={(e) => setVal('cabang_propinsi', e.target.value)} />
            </div>
            <div className="col-span-3">
              <label className={lbl}>Kode Pos</label>
              <Input value={form.cabang_kodepos} maxLength={5} onChange={(e) => setVal('cabang_kodepos', e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-4">
              <label className={lbl}>Telepon</label>
              <Input value={form.cabang_phone} onChange={(e) => setVal('cabang_phone', e.target.value)} />
            </div>
            <div className="col-span-4">
              <label className={lbl}>Fax</label>
              <Input value={form.cabang_fax} onChange={(e) => setVal('cabang_fax', e.target.value)} />
            </div>
            <div className="col-span-4">
              <label className={lbl}>WhatsApp</label>
              <Input value={form.cabang_whatsapp} onChange={(e) => setVal('cabang_whatsapp', e.target.value)} />
            </div>
          </div>

          <div>
            <label className={lbl}>NPWP</label>
            <Input value={form.cabang_npwp} onChange={(e) => setVal('cabang_npwp', e.target.value)} />
          </div>

          {/* ── Akun Cabang (disimpan di tabel cabang_akun) ──
              Tiga akun default yang dipakai jurnal per cabang. Semua lookup ke
              master `akun`, disimpan sebagai akun_id. */}
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <div className="bg-gray-50/70 px-3 py-2">
              <span className="text-xs font-semibold text-gray-600">Akun Cabang</span>
            </div>
            <div className="px-3 py-3 flex flex-col gap-3">
              <div>
                <label className={lbl}>Kode Akun (Kas / Bank)</label>
                <SelectSearch
                  value={form.akun_kas_id}
                  options={akunOpts}
                  onChange={(v) => setVal('akun_kas_id', v)}
                  onSearch={searchAkun}
                  placeholder="Cari kode / nama akun..."
                  searchPlaceholder="Ketik kode / nama akun..."
                />
              </div>
              <div>
                <label className={lbl}>Akun Piutang</label>
                <SelectSearch
                  value={form.akun_piutang_id}
                  options={akunOpts}
                  onChange={(v) => setVal('akun_piutang_id', v)}
                  onSearch={searchAkun}
                  placeholder="Cari kode / nama akun..."
                  searchPlaceholder="Ketik kode / nama akun..."
                />
              </div>
              <div>
                <label className={lbl}>Akun Hutang</label>
                <SelectSearch
                  value={form.akun_hutang_id}
                  options={akunOpts}
                  onChange={(v) => setVal('akun_hutang_id', v)}
                  onSearch={searchAkun}
                  placeholder="Cari kode / nama akun..."
                  searchPlaceholder="Ketik kode / nama akun..."
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-6">
              <label className={lbl}>PPN</label>
              <SmallSelect value={form.cabang_ppn} onChange={(v) => setVal('cabang_ppn', v)} options={PPN_OPTS} />
              <p className="text-[11px] text-gray-400 mt-1">Menentukan apakah transaksi di cabang ini dikenakan PPN.</p>
            </div>
            <div className="col-span-6">
              <label className={lbl}>Status</label>
              <SmallSelect value={form.cabang_aktif} onChange={(v) => setVal('cabang_aktif', v)} options={AKTIF_OPTS} />
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Hapus Cabang"
        message={`Hapus ${selected.size} cabang terpilih? Cabang yang sudah dipakai transaksi tidak bisa dihapus — non-aktifkan saja.`}
        confirmText="Hapus"
        variant="danger"
      />

      <UserAuditTrailModal open={auditOpen} onClose={() => setAuditOpen(false)} modul="Cabang" />
    </div>
  )
}
