import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, ChevronDown, Check, Trash2, Pencil, History } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input } from '@/components/ui/input'
import Pagination from '@/components/ui/pagination'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { type Cabang } from '@/components/ui/cabang-select'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { TABLE_FONT_SIZE, TABLE_ROW_HEIGHT, TABLE_HEADER_HEIGHT } from '@/components/ui/data-table'

// ─── Types ────────────────────────────────────────────────────────────────────

interface CabangListResponse { success: boolean; results: Cabang[] }
type BomSource = 'Racikan' | 'Perawatan'

interface BomLine {
  id:            number
  komponen_kode: string
  komponen_nama: string
  satuan:        string
  jumlah:        number
  gudang:        string
}
// Baris list = 1 BOM (header). Komponen diambil saat detail/edit.
interface BomRow {
  source:         BomSource
  bom_kode:       string
  master_kode:    string
  master_nama:    string
  cabang:         string
  komponen_count: number
}

interface SearchOption { value: string; label: string; produk_kode?: string; produk_satuan_pakai?: string; produk_satuan_beli?: string }

interface FormLine {
  key:           number
  komponen_kode: string
  komponen_nama: string
  satuan:        string
  jumlah:        string
}

const SOURCE_BADGE: Record<string, string> = {
  Racikan:   'bg-purple-50 text-purple-700',
  Perawatan: 'bg-teal-50 text-teal-700',
}


// ─── Master search (produk racikan / perawatan) ─────────────────────────────────

function MasterSearch({ source, value, label, onPick, disabled }: {
  source: BomSource; value: string; label: string
  onPick: (v: SearchOption) => void; disabled?: boolean
}) {
  const [q, setQ] = useState(label)
  const [results, setResults] = useState<SearchOption[]>([])
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => { setQ(label) }, [label])
  useEffect(() => {
    if (!open) return
    function h(e: MouseEvent) { if (wrapRef.current?.contains(e.target as Node)) return; setOpen(false) }
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [open])

  function search(val: string) {
    setQ(val); clearTimeout(timerRef.current)
    if (!val.trim()) { setResults([]); setOpen(false); return }
    timerRef.current = setTimeout(async () => {
      const r = await apiFetch<{ success: boolean; results: SearchOption[] }>(
        `${API.bomMasterSearch}?source=${source}&query=${encodeURIComponent(val)}`)
      setResults(r.results ?? []); setOpen((r.results ?? []).length > 0)
    }, 200)
  }

  return (
    <div ref={wrapRef} className="relative">
      <input type="text" value={open ? q : (label || q)} disabled={disabled}
        onChange={e => search(e.target.value)} onFocus={() => { if (q && results.length) setOpen(true) }}
        placeholder={source === 'Perawatan' ? 'Cari perawatan…' : 'Cari produk racikan…'}
        className="w-full h-8 border border-gray-300 rounded px-2.5 text-sm text-gray-700 focus:outline-none focus:border-brand-400 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed" />
      {value && <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-gray-400">{value}</span>}
      {open && results.length > 0 && createPortal(
        <div style={{ position: 'fixed', zIndex: 300000,
          top: (wrapRef.current?.getBoundingClientRect().bottom ?? 0) + 2,
          left: wrapRef.current?.getBoundingClientRect().left ?? 0,
          width: Math.max(320, wrapRef.current?.getBoundingClientRect().width ?? 320) }}
          className="bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto">
          {results.map(o => (
            <button key={o.value} type="button" onMouseDown={() => { onPick(o); setOpen(false) }}
              className="w-full text-left px-3 py-1.5 text-[12px] border-b border-gray-50 last:border-b-0 hover:bg-brand-50 hover:text-brand-700 transition-colors">
              <span className="text-gray-400 mr-1.5">[{o.value}]</span><span className="font-medium">{o.label}</span>
            </button>
          ))}
        </div>, document.body)}
    </div>
  )
}

// ─── Komponen row (form) ────────────────────────────────────────────────────────

function ComponentRow({ idx, row, onChange, onRemove }: {
  idx: number; row: FormLine
  onChange: (idx: number, patch: Partial<FormLine>) => void
  onRemove: (idx: number) => void
}) {
  const [q, setQ] = useState(row.komponen_nama ?? '')
  const [results, setResults] = useState<SearchOption[]>([])
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => { setQ(row.komponen_nama ?? '') }, [row.komponen_nama])
  useEffect(() => {
    if (!open) return
    function h(e: MouseEvent) { if (wrapRef.current?.contains(e.target as Node)) return; setOpen(false) }
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [open])

  function search(val: string) {
    setQ(val); clearTimeout(timerRef.current)
    if (!val.trim()) { setResults([]); setOpen(false); return }
    timerRef.current = setTimeout(async () => {
      const r = await apiFetch<{ success: boolean; results: SearchOption[] }>(
        `${API.bomProdukSearch}?query=${encodeURIComponent(val)}`)
      setResults(r.results ?? []); setOpen((r.results ?? []).length > 0)
    }, 200)
  }
  function pick(o: SearchOption) {
    setQ(o.label); setOpen(false)
    onChange(idx, {
      komponen_kode: o.value, komponen_nama: o.label,
      satuan: row.satuan || o.produk_satuan_pakai || o.produk_satuan_beli || '',
    })
  }

  return (
    <tr className="border-b border-gray-100 last:border-b-0 align-middle">
      <td className="px-2 py-1.5 w-7 text-center text-[11px] text-gray-400 select-none">{idx + 1}</td>
      <td className="px-2 py-1.5">
        <div ref={wrapRef} className="relative">
          <input type="text" value={q} onChange={e => search(e.target.value)}
            onFocus={() => { if (q && results.length) setOpen(true) }}
            placeholder="Cari komponen (produk)…"
            className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400" />
          {open && results.length > 0 && createPortal(
            <div style={{ position: 'fixed', zIndex: 300000,
              top: (wrapRef.current?.getBoundingClientRect().bottom ?? 0) + 2,
              left: wrapRef.current?.getBoundingClientRect().left ?? 0,
              width: Math.max(300, wrapRef.current?.getBoundingClientRect().width ?? 300) }}
              className="bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto">
              {results.map(o => (
                <button key={o.value} type="button" onMouseDown={() => pick(o)}
                  className="w-full text-left px-3 py-1.5 text-[12px] border-b border-gray-50 last:border-b-0 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                  <span className="text-gray-400 mr-1.5">[{o.value}]</span><span className="font-medium">{o.label}</span>
                </button>
              ))}
            </div>, document.body)}
        </div>
      </td>
      <td className="px-2 py-1.5 w-[110px]">
        <input type="text" value={row.satuan} onChange={e => onChange(idx, { satuan: e.target.value })}
          placeholder="satuan"
          className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400" />
      </td>
      <td className="px-2 py-1.5 w-[110px]">
        <input type="number" min={0} step="any" value={row.jumlah}
          onChange={e => { const n = parseFloat(e.target.value); onChange(idx, { jumlah: e.target.value === '' ? '' : (isNaN(n) || n < 0 ? '0' : e.target.value) }) }}
          placeholder="0"
          className="h-7 w-full px-2 text-[12px] text-right border border-gray-300 rounded outline-none focus:border-brand-400" />
      </td>
      <td className="px-1.5 py-1.5 text-center w-10">
        <button type="button" onClick={() => onRemove(idx)} className="p-1 text-gray-400 hover:text-red-500 transition-colors">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </td>
    </tr>
  )
}

// ─── Page ───────────────────────────────────────────────────────────────────────

export default function BillOfMaterialsPage() {
  const { user } = useAuth()

  const [rows, setRows]       = useState<BomRow[]>([])
  const [loading, setLoading] = useState(false)

  const [page, setPage]   = useState(1)
  const [total, setTotal] = useState(0)
  const [limit] = useState(20)

  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch]           = useState('')
  const [filterSource, setFilterSource] = useState('')

  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState('')
  const [cabangOpen, setCabangOpen] = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // Form modal
  const [formOpen, setFormOpen]     = useState(false)
  const [formSaving, setFormSaving] = useState(false)
  const [formEditKode, setFormEditKode] = useState<string | null>(null)
  const [formSource, setFormSource] = useState<BomSource>('Racikan')
  const [formMasterKode, setFormMasterKode] = useState('')
  const [formMasterNama, setFormMasterNama] = useState('')
  const [formGudang, setFormGudang] = useState('')
  const [formLines, setFormLines]   = useState<FormLine[]>([])
  const lineKeyRef = useRef(0)

  // Delete + audit
  const [delTarget, setDelTarget] = useState<BomRow | null>(null)
  const [deleting, setDeleting]   = useState(false)
  const [auditOpen, setAuditOpen] = useState(false)
  const [auditKode, setAuditKode] = useState<string | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // ── Cabang ──
  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then(r => setCabangList((r.results ?? []).filter(c => c.cabang_kode !== 'ALL'))).catch(() => {})
    } else {
      apiFetch<CabangListResponse>(API.cabangList)
        .then(r => { if (r.success) setCabangList(r.results ?? []) }).catch(() => {})
    }
  }, [user])

  useEffect(() => {
    if (!cabangOpen) return
    function h(e: MouseEvent) { if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false) }
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [cabangOpen])

  const selectedCabangNama = cabangList.find(c => c.cabang_kode === selectedCabang)?.cabang_nama || user?.user_cabangnama || '—'

  // ── Load (paginasi per BOM) ──
  const loadList = useCallback(async () => {
    if (!selectedCabang) return
    setLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: BomRow[]; total: number }>(API.bomList, {
        method: 'POST',
        body: toFormBody({
          cabang: selectedCabang, query: search, source: filterSource,
          start: String((page - 1) * limit), limit: String(limit),
        }),
      })
      if (r.success) { setRows(r.results ?? []); setTotal(r.total ?? 0) }
    } catch { toast.error('Gagal memuat data BOM.') }
    finally { setLoading(false) }
  }, [selectedCabang, search, filterSource, page, limit])

  useEffect(() => { loadList() }, [loadList])

  // Reset ke halaman 1 saat filter/cabang berubah.
  useEffect(() => { setPage(1) }, [selectedCabang, search, filterSource])

  // ── Form helpers ──
  function newLine(): FormLine { return { key: ++lineKeyRef.current, komponen_kode: '', komponen_nama: '', satuan: '', jumlah: '' } }

  function openCreate() {
    setFormEditKode(null); setAuditKode(null)
    // Racikan dipensiunkan dari layar ini (lihat menu BOM Recipe) — default &
    // satu-satunya pilihan yang tersedia saat membuat baru adalah Perawatan.
    setFormSource('Perawatan'); setFormMasterKode(''); setFormMasterNama(''); setFormGudang('')
    setFormLines([newLine()]); setFormOpen(true)
  }

  async function openEdit(g: BomRow) {
    if (g.source === 'Racikan') {
      toast.info('Pengelolaan BOM Racikan sudah dipindah ke menu BOM Recipe. Baris ini ditampilkan sebagai riwayat saja.')
      return
    }
    const r = await apiFetch<{ success: boolean; header: BomRow; lines: BomLine[] }>(
      `${API.bomDetail}?source=${g.source}&bom_kode=${encodeURIComponent(g.bom_kode)}&cabang=${encodeURIComponent(selectedCabang)}`)
    if (!r.success) { toast.error('Gagal memuat detail BOM.'); return }
    setFormEditKode(r.header.bom_kode)
    setAuditKode(r.header.bom_kode)
    setFormSource(r.header.source)
    setFormMasterKode(r.header.master_kode)
    setFormMasterNama(r.header.master_nama)
    setFormGudang(r.lines[0]?.gudang ?? '')
    setFormLines(r.lines.length ? r.lines.map(l => ({
      key: ++lineKeyRef.current, komponen_kode: l.komponen_kode, komponen_nama: l.komponen_nama,
      satuan: l.satuan, jumlah: String(l.jumlah),
    })) : [newLine()])
    setFormOpen(true)
  }

  function handleLineChange(idx: number, patch: Partial<FormLine>) {
    setFormLines(prev => { const n = [...prev]; n[idx] = { ...n[idx], ...patch }; return n })
  }
  function removeLine(idx: number) { setFormLines(prev => prev.filter((_, i) => i !== idx)) }

  async function handleSave() {
    if (!formMasterKode) { toast.error('Pilih master (produk/perawatan).'); return }
    if (!selectedCabang) { toast.error('Cabang wajib diisi.'); return }
    const valid = formLines.filter(l => l.komponen_kode && l.jumlah !== '' && Number(l.jumlah) > 0)
    if (!valid.length) { toast.error('Minimal satu komponen dengan qty valid.'); return }
    for (const l of valid) if (!l.satuan) { toast.error('Satuan komponen wajib diisi.'); return }

    const linesPayload = JSON.stringify(valid.map(l => ({ komponen_kode: l.komponen_kode, satuan: l.satuan, jumlah: l.jumlah })))
    setFormSaving(true)
    try {
      const body = { source: formSource, bom_kode: formEditKode ?? '', master_kode: formMasterKode, cabang: selectedCabang, gudang: formGudang, lines: linesPayload }
      const r = await apiFetch<{ success: boolean; message: string }>(
        formEditKode ? API.bomUpdate : API.bomCreate, { method: 'POST', body: toFormBody(body) })
      if (r.success) { toast.success(r.message); setFormOpen(false); loadList() }
      else toast.error(r.message)
    } catch { toast.error('Gagal menyimpan BOM.') }
    finally { setFormSaving(false) }
  }

  async function handleDelete() {
    if (!delTarget) return
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bomDelete, {
        method: 'POST', body: toFormBody({ source: delTarget.source, bom_kode: delTarget.bom_kode, cabang: selectedCabang }),
      })
      if (r.success) { toast.success(r.message); loadList() } else toast.error(r.message)
    } catch { toast.error('Gagal menghapus BOM.') }
    finally { setDeleting(false); setDelTarget(null) }
  }

  // ─── Render ───
  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Bill of Materials' }]}
        title={<span>Bill of Materials</span>}
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button type="button" onClick={() => setCabangOpen(v => !v)}
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors">
              <span className="truncate">{selectedCabangNama}</span>
              <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                {cabangList.map(c => {
                  const active = c.cabang_kode === selectedCabang
                  return (
                    <button key={c.cabang_id} type="button"
                      onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false) }}
                      className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                        active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}>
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
        <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openCreate} style={{ zoom: '90%' }}>Baru</Button>
        <ToolbarDivider />
        <select value={filterSource} onChange={e => setFilterSource(e.target.value)} style={{ zoom: '90%' }}
          className="h-8 px-2 border border-gray-300 rounded text-[12px] bg-white text-gray-700 outline-none hover:border-brand-400 focus:border-brand-400">
          <option value="">Semua Tipe</option>
          <option value="Racikan">Racikan</option>
          <option value="Perawatan">Perawatan</option>
        </select>
        <ToolbarDivider />
        <ToolbarSearch value={searchDraft} onChange={e => setSearchDraft((e.target as HTMLInputElement).value)}
          onKeyDown={e => { if (e.key === 'Enter') setSearch(searchDraft) }} placeholder="Cari kode BOM / master / komponen…" />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={() => setSearch(searchDraft)} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={loadList}><span className="hidden sm:inline">Refresh</span></ToolbarGhostButton>
        <div className="ml-auto">
          <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}><span className="hidden sm:inline">Audit Trail</span></ToolbarGhostButton>
        </div>
      </Toolbar>

      {/* Table — satu baris per BOM; komponen dilihat saat Edit/Detail. Fill & scroll dinamis. */}
      <div className="relative z-10 flex-1 min-h-0 min-w-0 overflow-auto scrollbar-thin mt-2 border border-gray-300 rounded-lg bg-white">
        <table className="w-full border-collapse" style={{ minWidth: 720, fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
          <thead className="sticky top-0 z-10 bg-white border-b border-gray-200">
            <tr style={{ height: TABLE_HEADER_HEIGHT }}>
              <th className="px-3 text-left font-semibold text-gray-600 w-[140px]">Kode BOM</th>
              <th className="px-3 text-left font-semibold text-gray-600 w-[100px]">Tipe</th>
              <th className="px-3 text-left font-semibold text-gray-600">Master (Produk Jadi / Perawatan)</th>
              <th className="px-3 text-right font-semibold text-gray-600 w-[120px]">Komponen</th>
              <th className="px-3 text-center font-semibold text-gray-600 w-[110px]">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} className="text-center py-16 text-gray-400 text-sm">Memuat data...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={5} className="text-center py-16 text-gray-400 text-sm">Tidak ada BOM untuk cabang ini.</td></tr>
            ) : (
              rows.map(r => (
                <tr key={`${r.source}|${r.bom_kode}`} style={{ height: TABLE_ROW_HEIGHT }}
                  className="border-b border-gray-100 hover:bg-gray-50/60 transition-colors cursor-pointer"
                  onClick={() => openEdit(r)}>
                  <td className="px-3 font-medium text-brand-600">{r.bom_kode}</td>
                  <td className="px-3">
                    <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-medium ${SOURCE_BADGE[r.source] ?? 'bg-gray-100 text-gray-600'}`}>{r.source}</span>
                  </td>
                  <td className="px-3 text-gray-800 truncate" title={r.master_nama}>
                    <span className="font-mono text-gray-400 text-[11px] mr-1.5">{r.master_kode}</span>{r.master_nama}
                  </td>
                  <td className="px-3 text-right text-gray-500">{r.komponen_count} item</td>
                  <td className="px-3" onClick={e => e.stopPropagation()}>
                    <div className="flex items-center justify-center gap-1">
                      <button title={r.source === 'Racikan' ? 'Kelola resep ini di menu BOM Recipe' : 'Edit / Detail'} onClick={() => openEdit(r)} className="p-1 rounded hover:bg-brand-100 text-brand-600"><Pencil className="w-3.5 h-3.5" /></button>
                      {r.source !== 'Racikan' && (
                        <button title="Hapus" onClick={() => setDelTarget(r)} className="p-1 rounded hover:bg-red-100 text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                      <button title="Audit Trail" onClick={() => { setAuditKode(r.bom_kode); setAuditOpen(true) }} className="p-1 rounded hover:bg-gray-100 text-gray-500"><History className="w-3.5 h-3.5" /></button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading}
        onPageChange={setPage} onRefresh={loadList} />

      {/* ── Create / Edit Modal ── */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={formEditKode ? `Edit BOM: ${formEditKode}` : 'Buat Bill of Materials'}
        width={900}
        centered
        bodyPadding={false}
        headerActions={formEditKode && auditKode ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            <Button variant="primary" size="sm" onClick={handleSave} disabled={formSaving}>{formSaving ? 'Menyimpan...' : 'Simpan'}</Button>
          </div>
        }
      >
        <div className="flex flex-col">
          <div className="px-5 py-4 grid grid-cols-2 gap-4 border-b border-gray-200">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tipe BOM <span className="text-red-500">*</span></label>
              <select value={formSource} disabled className="w-full h-8 border border-gray-300 rounded px-2 text-sm text-gray-700 focus:outline-none focus:border-brand-400 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed">
                <option value="Perawatan">Perawatan</option>
              </select>
              <p className="text-[11px] text-gray-400 mt-1">BOM Racikan sekarang dikelola di menu BOM Recipe.</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Gudang</label>
              <Input value={formGudang} onChange={e => setFormGudang(e.target.value)} placeholder="Kode gudang (opsional)" />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-600 mb-1">Master ({formSource === 'Perawatan' ? 'Perawatan' : 'Produk Jadi'}) <span className="text-red-500">*</span></label>
              <MasterSearch source={formSource} value={formMasterKode} label={formMasterNama} disabled={!!formEditKode}
                onPick={o => { setFormMasterKode(o.value); setFormMasterNama(o.label) }} />
            </div>
          </div>

          <div className="px-5 py-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Komponen</span>
              <button type="button" onClick={() => setFormLines(p => [...p, newLine()])}
                className="inline-flex items-center gap-1 h-6 px-2.5 text-[12px] font-medium text-white bg-gray-800 rounded hover:bg-black transition-colors">
                <Plus className="w-3 h-3" strokeWidth={2.5} /> Tambah Komponen
              </button>
            </div>
            {formLines.length === 0 ? (
              <p className="py-4 text-center text-[12px] border border-dashed border-gray-200 rounded-lg text-gray-400">Klik <strong className="text-gray-600">Tambah Komponen</strong>.</p>
            ) : (
              <div className="border border-gray-200 rounded-lg overflow-hidden">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50/60 text-[11px] font-medium text-gray-600">
                      <th className="text-center px-2 py-1.5 w-7">#</th>
                      <th className="text-left px-2 py-1.5">Komponen (Produk)</th>
                      <th className="text-left px-2 py-1.5 w-[110px]">Satuan</th>
                      <th className="text-right px-2 py-1.5 w-[110px]">Jumlah</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {formLines.map((ln, idx) => (
                      <ComponentRow key={ln.key} idx={idx} row={ln} onChange={handleLineChange} onRemove={removeLine} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="px-1 pb-1 pt-2 text-[11px] text-gray-400">
              BOM {formSource}: daftar komponen bahan + qty untuk 1 master. Disimpan ke tabel {formSource === 'Racikan' ? 'produk_racikan' : 'perawatan_konsumsi'} sesuai cabang terpilih.
            </p>
          </div>
        </div>
      </Modal>

      {/* ── Delete confirm ── */}
      <ConfirmDialog
        open={!!delTarget}
        onClose={() => setDelTarget(null)}
        onConfirm={handleDelete}
        title="Hapus BOM"
        message={`Hapus BOM ${delTarget?.bom_kode} (${delTarget?.master_nama})? Seluruh komponennya akan dihapus. Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus" variant="danger" loading={deleting}
      />

      {/* ── Per-BOM audit trail ── */}
      {auditKode && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan BOM"
          refLabel={auditKode}
          endpoint={`${API.bomAuditTrail}?bom_kode=${encodeURIComponent(auditKode)}`}
        />
      )}

      {/* ── Module-level audit trail ── */}
      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="BillOfMaterials" />
    </div>
  )
}
