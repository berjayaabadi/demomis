import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, ChevronDown, Check, Trash2, Save, History, Link2, Download, Upload, FileDown, Shuffle } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/context/PermissionContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider, ToolbarSearch } from '@/components/ui/page-layout'
import { Button, DeleteButton } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { type Cabang, useAllCabangList } from '@/components/ui/cabang-select'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'

// ─── BOM Recipe — resep produk racikan (produk_racikan) ATAU konsumsi bahan
// perawatan (perawatan_konsumsi), digabung 1 layar. Tulis LANGSUNG ke tabel
// sumbernya (tanpa Draft/Approval workflow) — gate akses murni permission
// RCUDS user group (menu 'inventory/bom-recipe'), sama seperti modul CRUD
// lain di sistem ini.

// ─── Types ────────────────────────────────────────────────────────────────────
const MENU_LINK = '/inventory/bom-recipe'

interface CabangListResponse { success: boolean; results: Cabang[] }
interface SearchOption { value: string; label: string; produk_id?: string; produk_kode?: string; produk_satuan_pakai?: string; produk_satuan_beli?: string; produk_racikan?: number | string }

type MasterType = 'Produk' | 'Perawatan'

interface RecipeRow {
  master_kode: string; master_type: MasterType; master_nama: string; bom_kode: string | null
  cabang: string; komponen_count: number
}
// Baris tidak punya id numerik tunggal — kuncinya komposit (master_type,
// master_kode, cabang), dipakai sbg rowKey tabel & sbg elemen array `ids`
// yang dikirim ke DELETE (BomRecipe::delete() parse balik dgn explode('|')).
function rowKey(r: RecipeRow) { return `${r.master_type}|${r.master_kode}|${r.cabang}` }

interface DetailLine {
  line_id: string; produk_id: string; produk_kode: string; produk_nama: string | null
  qty_per_unit: number | string; satuan: string | null; gudang: string | null
  substitusi_count?: number
}

// Bahan pengganti — dipakai kalau bahan utama kosong. Sifatnya INFORMASIONAL:
// sistem tidak pernah menukar bahan otomatis, hanya menampilkan pilihannya.
interface SubstitusiRow {
  key: number; ganti_kode: string; ganti_nama: string
  rasio: string; satuan: string; aktif: 'Y' | 'N'; keterangan: string
  stok_pengganti?: number
}

interface FormLine { key: number; produk_id: string; produk_kode: string; produk_nama: string; satuan: string; gudang_kode: string; qty_per_unit: string; is_racikan?: boolean; substitusi_count?: number }

// Where-used — bahan ini dipakai di resep apa saja (utk menilai dampak
// sebelum menghentikan bahan / saat harganya naik).
interface WhereUsedRow {
  master_type: MasterType; master_kode: string; master_nama: string
  cabang_list: string; cabang_count: number; qty: string | number; satuan: string | null
}

// Badge kecil "Racikan" — komponen yang dirinya sendiri produk racikan
// (punya resep sendiri, multi-level) harus sudah di-assemble dulu via BOM
// Journal terpisah sebelum dipakai sbg komponen di sini; badge ini murni
// informasional (lihat juga pesan guard stok di BomJournal::checkPostable()).
function RacikanBadge() {
  return <span className="px-1 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700 flex-shrink-0">Racikan</span>
}

// ─── Search input (dipakai utk master & komponen) ────────────────────────────
function SearchInput({ value, onPick, placeholder, endpoint, extraParams, isRacikan }: { value: string; onPick: (o: SearchOption) => void; placeholder: string; endpoint: string; extraParams?: Record<string, string>; isRacikan?: boolean }) {
  const [q, setQ] = useState(value)
  const [results, setResults] = useState<SearchOption[]>([])
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => { setQ(value) }, [value])
  useEffect(() => { if (!open) return; function h(e: MouseEvent) { if (wrapRef.current?.contains(e.target as Node)) return; setOpen(false) } document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h) }, [open])
  function search(val: string) {
    setQ(val); clearTimeout(timerRef.current)
    if (!val.trim()) { setResults([]); setOpen(false); return }
    timerRef.current = setTimeout(async () => {
      const params = new URLSearchParams({ query: val, ...extraParams })
      const r = await apiFetch<{ success: boolean; results: SearchOption[] }>(`${endpoint}?${params.toString()}`)
      setResults(r.results ?? []); setOpen((r.results ?? []).length > 0)
    }, 200)
  }
  return (
    <div ref={wrapRef} className="relative flex items-center gap-1">
      <input type="text" value={q} onChange={e => search(e.target.value)} onFocus={() => { if (q && results.length) setOpen(true) }}
        placeholder={placeholder} className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400" />
      {isRacikan && <RacikanBadge />}
      {open && results.length > 0 && createPortal(
        <div style={{ position: 'fixed', zIndex: 300000, top: (wrapRef.current?.getBoundingClientRect().bottom ?? 0) + 2, left: wrapRef.current?.getBoundingClientRect().left ?? 0, width: Math.max(300, wrapRef.current?.getBoundingClientRect().width ?? 300) }}
          className="bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto">
          {results.map(o => (
            <button key={o.value} type="button" onMouseDown={() => { onPick(o); setOpen(false) }}
              className="w-full flex items-center gap-1.5 text-left px-3 py-1.5 text-[12px] border-b border-gray-50 last:border-b-0 hover:bg-brand-50 hover:text-brand-700 transition-colors">
              <span className="text-gray-400 mr-1.5">[{o.value}]</span><span className="font-medium">{o.label}</span>
              {Number(o.produk_racikan) === 1 && <RacikanBadge />}
            </button>
          ))}
        </div>, document.body)}
    </div>
  )
}

// ─── Satuan select (komponen) — dropdown tervalidasi, bukan lagi teks bebas.
// Endpoint bom-journal/satuan-list dipakai bersama (data satuan generic per produk).
interface SatuanOption { value: string; label: string }
function SatuanSelect({ produkId, value, onChange }: { produkId: string; value: string; onChange: (v: string) => void }) {
  const [options, setOptions] = useState<SatuanOption[]>([])
  useEffect(() => {
    if (!produkId) { setOptions([]); return }
    let cancelled = false
    apiFetch<{ success: boolean; results: SatuanOption[] }>(`${API.bomJournalSatuanList}?produk_id=${encodeURIComponent(produkId)}`)
      .then(r => { if (!cancelled) setOptions(r.results ?? []) }).catch(() => { if (!cancelled) setOptions([]) })
    return () => { cancelled = true }
  }, [produkId])
  const hasValue = value !== '' && options.some(o => o.value === value)
  return (
    <select value={value} onChange={e => onChange(e.target.value)} disabled={!produkId}
      className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none bg-white focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-400">
      <option value="">— Satuan —</option>
      {!hasValue && value !== '' && <option value={value}>{value} (?)</option>}
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

// ─── Gudang select (komponen) — dropdown dari tabel gudang milik cabang
// acuan (cabang pertama yang tercentang), bukan teks bebas. Opsi di-fetch
// SEKALI per form (di parent) lalu dibagi ke semua baris komponen.
//
// Saat TERTUTUP hanya kode gudang yang tampil (mis. "TH2") supaya kolomnya
// ringkas; daftar dropdown-nya tetap "KODE — Nama" agar mudah dipilih.
// <select> native selalu menampilkan teks <option> terpilih, jadi teks
// select-nya dibuat transparan lalu kodenya di-overlay di atasnya.
interface GudangOption { value: string; label: string }
function GudangSelect({ options, value, onChange }: { options: GudangOption[]; value: string; onChange: (v: string) => void }) {
  const hasValue = value !== '' && options.some(o => o.value === value)
  return (
    <div className="relative">
      <select value={value} onChange={e => onChange(e.target.value)}
        className="h-7 w-full pl-2 pr-6 text-[12px] border border-gray-300 rounded outline-none bg-white focus:border-brand-400 text-transparent">
        <option value="" className="text-gray-500">— Gudang —</option>
        {/* Nilai lama yang tidak ada di daftar (mis. gudang cabang lain / sudah
            nonaktif) tetap ditampilkan supaya tidak diam-diam hilang saat edit. */}
        {!hasValue && value !== '' && <option value={value} className="text-gray-700">{value} (?)</option>}
        {options.map(o => <option key={o.value} value={o.value} className="text-gray-700">{o.value} — {o.label}</option>)}
      </select>
      <span className="pointer-events-none absolute inset-y-0 left-2 right-6 flex items-center text-[12px] truncate">
        {value === ''
          ? <span className="text-gray-400">— Gudang —</span>
          : <span className="text-gray-700">{value}{!hasValue && ' (?)'}</span>}
      </span>
    </div>
  )
}

// ─── Page ───────────────────────────────────────────────────────────────────────
export default function BomRecipePage() {
  const { user } = useAuth()
  const { canDo } = usePermissions()
  const canCreate = canDo(MENU_LINK, 'C')
  const canUpdate = canDo(MENU_LINK, 'U')
  const canDelete = canDo(MENU_LINK, 'D')

  const [data, setData] = useState<RecipeRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const tableContainerRef = useRef<HTMLDivElement>(null)

  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState(user?.user_cabang ?? '')
  const [cabangOpen, setCabangOpen] = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // Form Add/Edit
  const [formOpen, setFormOpen] = useState(false)
  const [formSaving, setFormSaving] = useState(false)
  const [formIsEdit, setFormIsEdit] = useState(false)
  // Baris asal saat edit (utk Hapus & Riwayat di footer form) — null saat Tambah.
  const [formOriginRow, setFormOriginRow] = useState<RecipeRow | null>(null)
  const [formMasterType, setFormMasterType] = useState<MasterType>('Produk')
  const [formMasterKode, setFormMasterKode] = useState('')
  const [formMasterNama, setFormMasterNama] = useState('')
  // Checklist multi-cabang — ['ALL'] kalau "Semua Cabang" dicentang (menang
  // atas cabang individual manapun), atau daftar kode cabang tercentang.
  const [formCabangList, setFormCabangList] = useState<string[]>([])
  // Cabang tempat BOM ini SUDAH terpublish saat form dibuka (mode edit) —
  // pembanding utk tahu cabang mana yang akan dilepas kalau user uncheck.
  const [formPublishedCabang, setFormPublishedCabang] = useState<string[]>([])
  const [unpublishConfirm, setUnpublishConfirm] = useState(false)
  const [formLines, setFormLines] = useState<FormLine[]>([])
  const keyRef = useRef(0)
  const { allOptions: formCabangOptions } = useAllCabangList()
  // Gudang untuk dropdown komponen — diambil dari cabang ACUAN, yaitu cabang
  // pertama yang tercentang ('ALL' → backend pakai cabang user login). Saat
  // publish ke >1 cabang, backend memetakan kode ini ke gudang padanan di
  // tiap cabang tujuan (lihat BomRecipe::resolveGudangForCabang()).
  const gudangRefCabang = formCabangList.find(c => c !== 'ALL') ?? (formCabangList.includes('ALL') ? 'ALL' : '')
  // Cabang yang tadinya terpublish tapi kini tidak dicentang → akan DILEPAS
  // saat simpan. 'ALL' mencakup semua cabang, jadi tidak ada yang dilepas.
  const willUnpublish = formIsEdit && !formCabangList.includes('ALL')
    ? formPublishedCabang.filter(c => c !== 'ALL' && !formCabangList.includes(c))
    : []
  const [gudangOptions, setGudangOptions] = useState<GudangOption[]>([])
  useEffect(() => {
    if (!formOpen) return
    let cancelled = false
    apiFetch<{ success: boolean; results: GudangOption[] }>(`${API.bomRecipeGudangList}?cabang=${encodeURIComponent(gudangRefCabang)}`)
      .then(r => { if (!cancelled) setGudangOptions(r.results ?? []) })
      .catch(() => { if (!cancelled) setGudangOptions([]) })
    return () => { cancelled = true }
  }, [formOpen, gudangRefCabang])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds] = useState<string[]>([])
  const [deleting, setDeleting] = useState(false)

  const [auditOpen, setAuditOpen] = useState(false)
  const [auditTarget, setAuditTarget] = useState<string | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  // Where-used: cek 1 bahan dipakai di resep apa saja.
  const [whereUsedOpen, setWhereUsedOpen] = useState(false)
  const [whereUsedLoading, setWhereUsedLoading] = useState(false)
  const [whereUsedProduk, setWhereUsedProduk] = useState<{ kode: string; nama: string } | null>(null)
  const [whereUsedRows, setWhereUsedRows] = useState<WhereUsedRow[]>([])

  // ── Bahan pengganti ─────────────────────────────────────────────────────
  const [subOpen, setSubOpen] = useState(false)
  const [subSaving, setSubSaving] = useState(false)
  const [subLoading, setSubLoading] = useState(false)
  const [subTarget, setSubTarget] = useState<{ kode: string; nama: string } | null>(null)
  const [subRows, setSubRows] = useState<SubstitusiRow[]>([])
  const subKeyRef = useRef(0)

  async function openSubstitusi(ln: FormLine) {
    if (!formMasterKode) { toast.error('Simpan resepnya dulu sebelum mengatur bahan pengganti.'); return }
    if (!gudangRefCabang || gudangRefCabang === 'ALL') {
      toast.error('Pilih satu cabang spesifik dulu — daftar pengganti disimpan per cabang.')
      return
    }
    setSubTarget({ kode: ln.produk_kode, nama: ln.produk_nama })
    setSubOpen(true); setSubLoading(true); setSubRows([])
    try {
      const p = new URLSearchParams({
        master_type: formMasterType, master_kode: formMasterKode,
        cabang: gudangRefCabang, produk_kode: ln.produk_kode,
      })
      const r = await apiFetch<{ success: boolean; results: {
        sub_ganti_kode: string; ganti_nama: string | null; sub_rasio: string
        sub_satuan: string | null; sub_aktif: 'Y' | 'N'; sub_keterangan: string | null; stok_pengganti: number
      }[] }>(`${API.bomRecipeSubstitusiList}?${p.toString()}`)
      if (!r.success) { toast.error('Gagal memuat bahan pengganti.'); return }
      setSubRows((r.results ?? []).map(s => ({
        key: ++subKeyRef.current,
        ganti_kode: s.sub_ganti_kode, ganti_nama: s.ganti_nama ?? s.sub_ganti_kode,
        rasio: String(Number(s.sub_rasio) || 1), satuan: s.sub_satuan ?? '',
        aktif: s.sub_aktif, keterangan: s.sub_keterangan ?? '', stok_pengganti: s.stok_pengganti,
      })))
    } catch { toast.error('Gagal memuat bahan pengganti.') }
    finally { setSubLoading(false) }
  }

  async function handleSubSave() {
    if (!subTarget) return
    setSubSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bomRecipeSubstitusiSave, {
        method: 'POST',
        body: toFormBody({
          master_type: formMasterType, master_kode: formMasterKode,
          produk_kode: subTarget.kode, cabang: JSON.stringify(formCabangList),
          rows: JSON.stringify(subRows.map(s => ({
            ganti_kode: s.ganti_kode, rasio: s.rasio, satuan: s.satuan,
            aktif: s.aktif, keterangan: s.keterangan,
          }))),
        }),
      })
      if (!r.success) { toast.error(r.message); return }
      toast.success(r.message)
      setSubOpen(false)
      // Muat ulang detail supaya badge jumlah pengganti ikut terbarui.
      if (formOriginRow) openEdit(formOriginRow)
    } catch { toast.error('Gagal menyimpan bahan pengganti.') }
    finally { setSubSaving(false) }
  }

  // ── Import / Export massal ──────────────────────────────────────────────
  const [busyFile, setBusyFile] = useState<'export' | 'sample' | 'import' | null>(null)
  const importInputRef = useRef<HTMLInputElement>(null)
  // Hasil import yang gagal — ditampilkan sbg daftar, bukan cuma toast, karena
  // pesannya bisa banyak dan perlu dibaca satu per satu untuk memperbaiki file.
  const [importErrors, setImportErrors] = useState<string[] | null>(null)

  async function downloadFile(url: string, filename: string, key: 'export' | 'sample') {
    setBusyFile(key)
    try {
      const res = await fetch(url, { credentials: 'include' })
      if (!res.ok) { toast.error('Gagal mengunduh file.'); return }
      const blob = await res.blob()
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href; a.download = filename
      document.body.appendChild(a); a.click(); document.body.removeChild(a)
      URL.revokeObjectURL(href)
    } catch { toast.error('Tidak dapat terhubung ke server.') }
    finally { setBusyFile(null) }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''            // reset supaya file yg sama bisa dipilih lagi
    if (!file) return

    setBusyFile('import'); setImportErrors(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      // Sengaja TIDAK lewat apiFetch(): status non-2xx (mis. 403 hak akses,
      // 500 gagal simpan) dilempar sbg Error di sana, sehingga row_errors yang
      // justru paling dibutuhkan user ikut hilang.
      const res = await fetch(API.bomRecipeImport, { method: 'POST', body: fd, credentials: 'include' })
      const r = await res.json() as { success: boolean; message: string; row_errors?: string[] }

      if (!r.success) {
        toast.error(r.message)
        if (r.row_errors?.length) setImportErrors(r.row_errors)
        return
      }
      toast.success(r.message)
      fetchData(selectedCabang, search, page, limit)
    } catch { toast.error('Gagal mengimport file.') }
    finally { setBusyFile(null) }
  }

  async function loadWhereUsed(produkKode: string) {
    setWhereUsedOpen(true); setWhereUsedLoading(true); setWhereUsedRows([])
    try {
      const r = await apiFetch<{ success: boolean; produk_kode: string; produk_nama: string; results: WhereUsedRow[] }>(
        `${API.bomRecipeWhereUsed}?produk_kode=${encodeURIComponent(produkKode)}`
      )
      if (!r.success) { toast.error('Gagal memuat data pemakaian.'); return }
      setWhereUsedProduk({ kode: r.produk_kode, nama: r.produk_nama }); setWhereUsedRows(r.results ?? [])
    } catch { toast.error('Gagal memuat data pemakaian.') } finally { setWhereUsedLoading(false) }
  }

  // ── Cabang ──
  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
    if (user.user_groupid === '1') apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll).then(r => setCabangList((r.results ?? []).filter(c => c.cabang_kode !== 'ALL'))).catch(() => {})
    else apiFetch<CabangListResponse>(API.cabangList).then(r => { if (r.success) setCabangList(r.results ?? []) }).catch(() => {})
  }, [user])
  useEffect(() => { if (!cabangOpen) return; function h(e: MouseEvent) { if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false) } document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h) }, [cabangOpen])
  const selectedCabangNama = cabangList.find(c => c.cabang_kode === selectedCabang)?.cabang_nama || user?.user_cabangnama || '—'

  // ── List ──
  const fetchData = useCallback(async (cab: string, q: string, pg: number, lim: number) => {
    setLoading(true); setError(null)
    try {
      const r = await apiFetch<{ success: boolean; results: RecipeRow[]; total: number }>(API.bomRecipeList, {
        method: 'POST', body: toFormBody({ cabang: cab, query: q, start: String((pg - 1) * lim), limit: String(lim) }),
      })
      if (r.success) { setData(r.results ?? []); setTotal(r.total ?? 0) } else setError('Gagal memuat data.')
    } catch { setError('Gagal memuat data.') } finally { setLoading(false) }
  }, [])
  useEffect(() => { if (selectedCabang) fetchData(selectedCabang, search, page, limit) }, [selectedCabang, search, page, limit, fetchData])
  useEffect(() => {
    const el = tableContainerRef.current
    if (!el) return
    const observer = new ResizeObserver(entries => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight
      const rows = calcPageLimit(h)
      setLimit(prev => { if (prev === rows) return prev; setPage(1); return rows })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setPage(1) }

  function toggleSelect(id: string) { setSelectedIds(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next }) }
  function toggleSelectAll() { setSelectedIds(selectedIds.size === data.length && data.length > 0 ? new Set() : new Set(data.map(rowKey))) }
  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true) }

  // ── Form ──
  function newLine(): FormLine { return { key: ++keyRef.current, produk_id: '', produk_kode: '', produk_nama: '', satuan: '', gudang_kode: '', qty_per_unit: '' } }

  function openCreate() {
    setFormIsEdit(false); setFormOriginRow(null); setFormMasterType('Produk'); setFormMasterKode(''); setFormMasterNama('')
    setFormCabangList(selectedCabang ? [selectedCabang] : []); setFormPublishedCabang([])
    setFormLines([newLine()]); setFormOpen(true)
  }

  // Klik baris existing → langsung ke form edit, terisi otomatis. Master
  // dikunci (read-only); cabang & komponen tetap bisa diubah, termasuk
  // menambah cabang baru sekaligus (publish ke cabang lain). Hapus & Riwayat
  // dipindah ke sini (footer form), tidak lagi jadi tombol per-baris di tabel.
  async function openEdit(row: RecipeRow) {
    const params = new URLSearchParams({ master_type: row.master_type, master_kode: row.master_kode, cabang: row.cabang })
    const r = await apiFetch<{ success: boolean; header: { master_nama: string; published_cabang?: string[] }; lines: DetailLine[] }>(`${API.bomRecipeDetail}?${params.toString()}`)
    if (!r.success) { toast.error('Gagal memuat detail.'); return }
    setFormIsEdit(true); setFormOriginRow(row)
    setFormMasterType(row.master_type)
    setFormMasterKode(row.master_kode); setFormMasterNama(r.header.master_nama ?? row.master_nama)
    // Centang SEMUA cabang tempat BOM ini sudah terpublish (bukan cuma cabang
    // baris yang diklik), supaya checklist mencerminkan keadaan sebenarnya.
    const published = r.header.published_cabang?.length ? r.header.published_cabang : [row.cabang]
    setFormCabangList(published); setFormPublishedCabang(published)
    setFormLines((r.lines ?? []).map(l => ({ key: ++keyRef.current, produk_id: String(l.produk_id), produk_kode: l.produk_kode, produk_nama: l.produk_nama ?? l.produk_kode, satuan: l.satuan ?? '', gudang_kode: l.gudang ?? '', qty_per_unit: String(Number(l.qty_per_unit) || 0), substitusi_count: l.substitusi_count ?? 0 })))
    setFormOpen(true)
  }

  function updateLine(li: number, patch: Partial<FormLine>) { setFormLines(prev => { const n = [...prev]; n[li] = { ...n[li], ...patch }; return n }) }
  function addLine() { setFormLines(prev => [...prev, newLine()]) }
  function removeLine(li: number) { setFormLines(prev => prev.filter((_, i) => i !== li)) }

  async function handleSave(skipUnpublishConfirm = false) {
    if (!formMasterKode) { toast.error(formMasterType === 'Perawatan' ? 'Pilih perawatan master.' : 'Pilih produk master (racikan).'); return }
    if (!formCabangList.length) { toast.error('Pilih minimal satu cabang.'); return }
    const valid = formLines.filter(l => l.produk_id && l.qty_per_unit !== '' && Number(l.qty_per_unit) > 0)
    if (!valid.length) { toast.error('Tambahkan minimal satu komponen dengan qty valid.'); return }
    for (const l of valid) if (l.produk_kode === formMasterKode) { toast.error('Master tidak boleh menjadi komponen dirinya sendiri.'); return }

    // Kalau ada cabang yang tadinya terpublish tapi kini tidak dicentang,
    // konfirmasi dulu — simpan akan MELEPAS BOM dari cabang tsb.
    if (!skipUnpublishConfirm && willUnpublish.length > 0) { setUnpublishConfirm(true); return }

    setFormSaving(true)
    try {
      const body = {
        master_type: formMasterType, master_kode: formMasterKode,
        cabang: JSON.stringify(formCabangList),
        lines: JSON.stringify(valid.map(l => ({ produk_id: l.produk_id, satuan: l.satuan, gudang_kode: l.gudang_kode, qty_per_unit: l.qty_per_unit }))),
        // Hanya mode edit yang boleh melepas cabang; create tidak pernah menghapus.
        sync_unpublish: formIsEdit ? '1' : '',
      }
      const r = await apiFetch<{ success: boolean; message: string }>(API.bomRecipeSave, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { toast.error(r.message); return }
      toast.success(r.message)
      setFormOpen(false); setUnpublishConfirm(false)
      fetchData(selectedCabang, search, page, limit)
    } catch { toast.error('Gagal menyimpan BOM.') } finally { setFormSaving(false) }
  }

  async function handleDelete() {
    if (!deleteIds.length) return
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.bomRecipeDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (!r.success) { toast.error(r.message); return }
      toast.success(r.message); setSelectedIds(new Set()); setFormOpen(false)
      fetchData(selectedCabang, search, page, limit)
    } catch { toast.error('Gagal menghapus BOM.') }
    finally { setDeleting(false); setDeleteConfirm(false) }
  }

  // ─── Render ───
  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'BOM Recipe' }]}
        title={<span>BOM Recipe</span>}
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
            <span className="hidden sm:inline">Cabang :</span>
            <button type="button" onClick={() => setCabangOpen(v => !v)} className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors">
              <span className="truncate">{selectedCabangNama}</span><ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />
            </button>
            {cabangOpen && (
              <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                {cabangList.map(c => { const active = c.cabang_kode === selectedCabang; return (
                  <button key={c.cabang_id} type="button" onClick={() => { setSelectedCabang(c.cabang_kode); setCabangOpen(false) }}
                    className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors', active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}>
                    <span className="flex-1 truncate">{c.cabang_nama}<span className="text-gray-400 font-normal"> - {c.cabang_kode}</span></span>{active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                  </button>) })}
              </div>
            )}
          </div>
        }
      />

      <Toolbar className="border-gray-300">
        {canCreate && <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openCreate} style={{ zoom: '90%' }}>Tambah BOM</Button>}
        {canDelete && <DeleteButton count={selectedIds.size} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }} />}
        <ToolbarDivider />
        <ToolbarSearch value={searchInput} onChange={e => setSearchInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSearch()} placeholder="Cari produk/perawatan master…" />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}><span className="hidden sm:inline">Reset</span></ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}><span className="hidden sm:inline">Audit Trail</span></ToolbarGhostButton>
        <ToolbarDivider />
        {/* Export mengikuti filter cabang & pencarian yang sedang aktif —
            file hasilnya berformat sama dgn file import, jadi bisa diedit
            lalu dimasukkan kembali. */}
        <ToolbarGhostButton
          icon={<Download className="w-3.5 h-3.5 text-emerald-600" />}
          onClick={() => downloadFile(
            `${API.bomRecipeExport}?cabang=${encodeURIComponent(selectedCabang)}&query=${encodeURIComponent(search)}`,
            `bom_recipe_${selectedCabang || 'semua'}.xlsx`, 'export',
          )}
        >
          <span className="hidden sm:inline">{busyFile === 'export' ? 'Mengunduh…' : 'Export'}</span>
        </ToolbarGhostButton>
        {canCreate && (
          <>
            <ToolbarGhostButton
              icon={<Upload className="w-3.5 h-3.5 text-blue-600" />}
              onClick={() => importInputRef.current?.click()}
            >
              <span className="hidden sm:inline">{busyFile === 'import' ? 'Mengimport…' : 'Import'}</span>
            </ToolbarGhostButton>
            <ToolbarGhostButton
              icon={<FileDown className="w-3.5 h-3.5 text-gray-500" />}
              onClick={() => downloadFile(API.bomRecipeImportSample, 'bom_recipe_import_sample.xlsx', 'sample')}
            >
              <span className="hidden sm:inline">{busyFile === 'sample' ? 'Mengunduh…' : 'Contoh'}</span>
            </ToolbarGhostButton>
            <input ref={importInputRef} type="file" accept=".xlsx,.xlsm" className="hidden" onChange={handleImportFile} />
          </>
        )}
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<RecipeRow>
          className="border-t-0" rowHeight={TABLE_ROW_HEIGHT} fontSize={TABLE_FONT_SIZE}
          loading={loading} error={error} data={data} rowKey={rowKey}
          onRowClick={row => openEdit(row)}
          rowClassName={r => selectedIds.has(rowKey(r)) ? 'bg-blue-50' : undefined}
          columns={[
            ...(canDelete ? [{
              key: '_check',
              header: (<input type="checkbox" checked={allSelected} ref={(el: HTMLInputElement | null) => { if (el) el.indeterminate = someSelected }} onChange={toggleSelectAll} className="cursor-pointer" />),
              className: 'w-[36px]', align: 'center' as const,
              cell: (r: RecipeRow) => (<input type="checkbox" checked={selectedIds.has(rowKey(r))} onChange={() => toggleSelect(rowKey(r))} onClick={e => e.stopPropagation()} className="cursor-pointer" />),
            }] : []),
            { key: 'bom_kode', header: 'Kode BOM', className: 'w-[110px]', cell: r => <span className="font-mono text-gray-600">{r.bom_kode ?? '-'}</span> },
            {
              key: 'master_kode', header: 'Master', className: 'w-[240px]',
              cell: r => (
                <span className="font-medium text-brand-600">
                  <span className="font-mono text-gray-400 text-[11px] mr-1.5">{r.master_kode}</span>{r.master_nama}
                </span>
              ),
            },
            { key: 'master_type', header: 'Tipe', className: 'w-[90px]', cell: r => <span className="text-gray-600">{r.master_type === 'Perawatan' ? 'Perawatan' : 'Produk'}</span> },
            { key: 'cabang', header: 'Cabang', className: 'w-[110px]', cell: r => <span>{r.cabang === 'ALL' ? 'Semua Cabang' : r.cabang}</span> },
            { key: 'komponen_count', header: 'Komponen', className: 'w-[90px]', cell: r => <span className="text-gray-600">{r.komponen_count}</span> },
          ]}
        />
        <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage} onRefresh={() => fetchData(selectedCabang, search, page, limit)} />
      </div>

      {/* ── Form Modal ── */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={formIsEdit ? 'Edit BOM Recipe' : 'Tambah BOM Recipe'} width={880} centered bodyPadding={false}
        headerActions={formIsEdit && formOriginRow ? <AuditIconButton onClick={() => { setAuditTarget(formOriginRow.master_kode); setAuditOpen(true) }} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            {(formIsEdit ? canUpdate : canCreate) && (
              <Button variant="primary" size="sm" onClick={() => handleSave()} disabled={formSaving} className="gap-1.5">
                <Save size={14} /> {formSaving ? 'Menyimpan...' : 'Simpan & Publish'}
              </Button>
            )}
          </div>
        }>
        <div className="flex flex-col">
          <div className="px-5 py-4 grid grid-cols-2 gap-4 border-b border-gray-200">
            {!formIsEdit && (
              <div className="col-span-2">
                <label className="block text-xs font-medium text-gray-600 mb-1">Tipe Master <span className="text-red-500">*</span></label>
                <div className="flex items-center gap-4 h-8">
                  {(['Produk', 'Perawatan'] as MasterType[]).map(t => (
                    <label key={t} className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
                      <input type="radio" name="master_type" checked={formMasterType === t}
                        onChange={() => { setFormMasterType(t); setFormMasterKode(''); setFormMasterNama('') }} />
                      {t === 'Produk' ? 'Produk Racikan' : 'Perawatan'}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-600 mb-1">{formMasterType === 'Perawatan' ? 'Perawatan Master' : 'Produk Master (Racikan)'} <span className="text-red-500">*</span></label>
              {formIsEdit ? (
                <div className="h-8 px-2 flex items-center text-sm text-gray-700 bg-gray-100 rounded border border-gray-200">
                  <span className="font-mono text-gray-400 text-[11px] mr-1.5">{formMasterKode}</span>{formMasterNama}
                </div>
              ) : (
                <SearchInput value={formMasterNama} endpoint={API.bomRecipeMasterSearch} extraParams={{ master_type: formMasterType }}
                  placeholder={formMasterType === 'Perawatan' ? 'Cari perawatan…' : 'Cari produk racikan…'}
                  onPick={o => { setFormMasterKode(o.value); setFormMasterNama(o.label) }} />
              )}
            </div>
          </div>

          <div className="px-5 py-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Komponen</span>
              <button type="button" onClick={addLine} className="inline-flex items-center gap-1 h-6 px-2.5 text-[11px] font-medium text-brand-600 border border-brand-200 bg-brand-50 rounded hover:bg-brand-100 transition-colors"><Plus className="w-3 h-3" strokeWidth={2.5} /> Tambah Komponen</button>
            </div>
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-100 text-[11px] font-medium text-gray-500">
                  <th className="text-center px-2 py-1 w-7">#</th>
                  <th className="text-left px-2 py-1">Komponen (Produk)</th>
                  <th className="text-left px-2 py-1 w-[130px]">Satuan</th>
                  <th className="text-left px-2 py-1 w-[100px]">Gudang</th>
                  <th className="text-right px-2 py-1 w-[100px]">Qty / Unit</th>
                  <th className="w-20" />
                </tr>
              </thead>
              <tbody>
                {formLines.map((ln, li) => (
                  <tr key={ln.key} className="border-b border-gray-50 last:border-b-0">
                    <td className="px-2 py-1 text-center text-[11px] text-gray-400">{li + 1}</td>
                    <td className="px-2 py-1">
                      <SearchInput value={ln.produk_nama} endpoint={API.bomRecipeProdukSearch} placeholder="Cari komponen…" isRacikan={ln.is_racikan}
                        onPick={o => updateLine(li, { produk_id: String(o.produk_id ?? ''), produk_kode: o.value, produk_nama: o.label, satuan: ln.satuan || o.produk_satuan_pakai || o.produk_satuan_beli || '', is_racikan: Number(o.produk_racikan) === 1 })} />
                    </td>
                    <td className="px-2 py-1"><SatuanSelect produkId={ln.produk_id} value={ln.satuan} onChange={v => updateLine(li, { satuan: v })} /></td>
                    <td className="px-2 py-1"><GudangSelect options={gudangOptions} value={ln.gudang_kode} onChange={v => updateLine(li, { gudang_kode: v })} /></td>
                    <td className="px-2 py-1"><input type="number" min={0} step="any" value={ln.qty_per_unit} onChange={e => { const n = parseFloat(e.target.value); updateLine(li, { qty_per_unit: e.target.value === '' ? '' : (isNaN(n) || n < 0 ? '0' : e.target.value) }) }} placeholder="0" className="h-7 w-full px-2 text-[12px] text-right border border-gray-300 rounded outline-none focus:border-brand-400" /></td>
                    <td className="px-1 py-1">
                      <div className="flex items-center justify-center gap-0.5">
                        {/* Cek bahan ini dipakai di resep lain mana saja — berguna
                            sebelum mengganti/menghentikan bahan. */}
                        {ln.produk_kode && (
                          <button type="button" onClick={() => loadWhereUsed(ln.produk_kode)} title="Dipakai di resep apa saja?"
                            className="p-1 text-gray-400 hover:text-brand-600"><Link2 className="w-3.5 h-3.5" /></button>
                        )}
                        {/* Bahan pengganti — angka kecil = jumlah alternatif terdaftar */}
                        {ln.produk_kode && formIsEdit && (
                          <button type="button" onClick={() => openSubstitusi(ln)} title="Bahan pengganti"
                            className={cn('p-1 relative', ln.substitusi_count ? 'text-amber-600 hover:text-amber-700' : 'text-gray-400 hover:text-amber-600')}>
                            <Shuffle className="w-3.5 h-3.5" />
                            {!!ln.substitusi_count && (
                              <span className="absolute -top-0.5 -right-0.5 text-[9px] font-bold leading-none px-1 py-px rounded-full bg-amber-500 text-white">
                                {ln.substitusi_count}
                              </span>
                            )}
                          </button>
                        )}
                        <button type="button" onClick={() => removeLine(li)} title="Hapus baris"
                          className="p-1 text-gray-400 hover:text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-1 pb-1 pt-3 text-[11px] text-gray-400">
              Master tidak boleh menjadi komponen dirinya sendiri. Simpan langsung berlaku (publish) tanpa proses approval.
              {gudangRefCabang && (
                <> Pilihan gudang mengikuti cabang <strong className="text-gray-500">{gudangRefCabang === 'ALL' ? 'default Anda' : gudangRefCabang}</strong>
                  {formCabangList.length > 1 || formCabangList.includes('ALL')
                    ? ' — saat publish ke cabang lain, gudang otomatis dipetakan ke padanannya di cabang tersebut (mis. TH2 → CL2).'
                    : '.'}
                </>
              )}
            </p>
          </div>

          {/* ── Publish ke Cabang — checklist multi-select ── */}
          <div className="px-5 py-3 border-t border-gray-200">
            <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Publish ke Cabang <span className="text-red-500">*</span></span>
            <div className="mt-2 grid grid-cols-3 sm:grid-cols-4 gap-x-3 gap-y-1.5 max-h-[180px] overflow-y-auto border border-gray-200 rounded-md p-3">
              <label className="flex items-center gap-1.5 text-sm font-medium text-gray-800 cursor-pointer col-span-3 sm:col-span-4 pb-1.5 mb-1 border-b border-gray-100">
                <input type="checkbox" checked={formCabangList.includes('ALL')}
                  onChange={e => setFormCabangList(e.target.checked ? ['ALL'] : [])} />
                Semua Cabang (All)
              </label>
              {formCabangOptions.filter(c => c.cabang_kode !== 'ALL').map(c => {
                const isPublished = formPublishedCabang.includes(c.cabang_kode)
                return (
                  <label key={c.cabang_kode} className={cn('flex items-center gap-1.5 text-[12px] cursor-pointer', formCabangList.includes('ALL') ? 'text-gray-300 cursor-not-allowed' : 'text-gray-700')}>
                    <input type="checkbox" disabled={formCabangList.includes('ALL')}
                      checked={formCabangList.includes(c.cabang_kode)}
                      onChange={e => setFormCabangList(prev => e.target.checked ? [...prev, c.cabang_kode] : prev.filter(x => x !== c.cabang_kode))} />
                    <span className="truncate">{c.cabang_nama}</span>
                    {/* Titik hijau = cabang ini memang sudah terpublish saat form dibuka. */}
                    {isPublished && <span className="w-1.5 h-1.5 rounded-full bg-green-500 flex-shrink-0" title="Sudah terpublish" />}
                  </label>
                )
              })}
            </div>
            {willUnpublish.length > 0 && (
              <p className="mt-2 text-[11px] text-red-600 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                BOM akan <strong>dilepas dari {willUnpublish.length} cabang</strong> yang tidak lagi dicentang: {willUnpublish.join(', ')}.
              </p>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog open={deleteConfirm} onClose={() => setDeleteConfirm(false)} onConfirm={handleDelete}
        title="Hapus BOM Recipe"
        message={deleteIds.length === 1 ? 'Hapus 1 BOM Recipe? Tindakan ini tidak bisa dibatalkan.' : `Hapus ${deleteIds.length} BOM Recipe terpilih? Tindakan ini tidak bisa dibatalkan.`}
        confirmText="Hapus" variant="danger" loading={deleting} />

      <ConfirmDialog open={unpublishConfirm} onClose={() => setUnpublishConfirm(false)} onConfirm={() => handleSave(true)}
        title="Lepas BOM dari Cabang"
        message={`BOM ini akan DIHAPUS dari ${willUnpublish.length} cabang yang tidak lagi dicentang: ${willUnpublish.join(', ')}. Cabang yang tercentang tetap disimpan/diperbarui. Lanjutkan?`}
        confirmText="Ya, Simpan" variant="danger" loading={formSaving} />

      <AuditTrailModal open={auditOpen} onClose={() => setAuditOpen(false)} title="Riwayat Perubahan BOM Recipe" refLabel={auditTarget ?? ''} endpoint={`${API.bomRecipeAuditTrail}?master_kode=${encodeURIComponent(auditTarget ?? '')}`} />
      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="BomRecipe" />

      {/* ── Bahan pengganti untuk 1 komponen ── */}
      <Modal open={subOpen} onClose={() => setSubOpen(false)} width={760} centered bodyPadding={false}
        title={`Bahan Pengganti: ${subTarget?.kode ?? ''}`}
        subtitle={subTarget?.nama}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setSubOpen(false)} disabled={subSaving}>Batal</Button>
            {canUpdate && (
              <Button variant="primary" size="sm" onClick={handleSubSave} disabled={subSaving} className="gap-1.5">
                <Save size={14} /> {subSaving ? 'Menyimpan…' : 'Simpan Pengganti'}
              </Button>
            )}
          </div>
        }>
        <div className="px-5 py-4">
          <p className="text-[11px] text-gray-500 bg-gray-50 border border-gray-200 rounded px-2.5 py-1.5 mb-3">
            Dipakai kalau bahan utama kosong. Sistem <strong>tidak menukar bahan otomatis</strong> — daftar ini
            hanya jadi acuan; saat stok utama kurang, modul pemakai menampilkannya sebagai pilihan.
            Urutan baris = prioritas (paling atas dicoba lebih dulu).
            <br />Disimpan untuk cabang: <strong className="text-gray-700">{formCabangList.includes('ALL') ? 'Semua Cabang' : formCabangList.join(', ')}</strong>
          </p>

          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Daftar Pengganti</span>
            <button type="button"
              onClick={() => setSubRows(prev => [...prev, { key: ++subKeyRef.current, ganti_kode: '', ganti_nama: '', rasio: '1', satuan: '', aktif: 'Y', keterangan: '' }])}
              className="inline-flex items-center gap-1 h-6 px-2.5 text-[11px] font-medium text-brand-600 border border-brand-200 bg-brand-50 rounded hover:bg-brand-100 transition-colors">
              <Plus className="w-3 h-3" strokeWidth={2.5} /> Tambah Pengganti
            </button>
          </div>

          {subLoading ? (
            <p className="py-6 text-center text-sm text-gray-400">Memuat…</p>
          ) : subRows.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">Belum ada bahan pengganti. Klik <strong>Tambah Pengganti</strong>.</p>
          ) : (
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-100 text-[11px] font-medium text-gray-500">
                  <th className="text-center px-2 py-1 w-7">#</th>
                  <th className="text-left px-2 py-1">Bahan Pengganti</th>
                  <th className="text-right px-2 py-1 w-[90px]">Rasio</th>
                  <th className="text-right px-2 py-1 w-[80px]">Stok</th>
                  <th className="text-left px-2 py-1 w-[140px]">Keterangan</th>
                  <th className="text-center px-2 py-1 w-[60px]">Aktif</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {subRows.map((s, si) => (
                  <tr key={s.key} className="border-b border-gray-50 last:border-b-0">
                    <td className="px-2 py-1 text-center text-[11px] text-gray-400">{si + 1}</td>
                    <td className="px-2 py-1">
                      <SearchInput value={s.ganti_nama} endpoint={API.bomRecipeProdukSearch} placeholder="Cari bahan pengganti…"
                        onPick={o => setSubRows(prev => { const n = [...prev]; n[si] = { ...n[si], ganti_kode: o.value, ganti_nama: o.label, satuan: n[si].satuan || o.produk_satuan_pakai || '' }; return n })} />
                    </td>
                    <td className="px-2 py-1">
                      <input type="number" min={0} step="any" value={s.rasio}
                        onChange={e => setSubRows(prev => { const n = [...prev]; n[si] = { ...n[si], rasio: e.target.value }; return n })}
                        title="Berapa unit pengganti untuk 1 unit bahan utama"
                        className="h-7 w-full px-2 text-[12px] text-right border border-gray-300 rounded outline-none focus:border-brand-400" />
                    </td>
                    <td className="px-2 py-1 text-right text-[12px]">
                      {s.stok_pengganti === undefined
                        ? <span className="text-gray-300">—</span>
                        : <span className={s.stok_pengganti > 0 ? 'text-gray-700' : 'text-red-500'}>{s.stok_pengganti}</span>}
                    </td>
                    <td className="px-2 py-1">
                      <input type="text" value={s.keterangan}
                        onChange={e => setSubRows(prev => { const n = [...prev]; n[si] = { ...n[si], keterangan: e.target.value }; return n })}
                        placeholder="opsional"
                        className="h-7 w-full px-2 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400" />
                    </td>
                    <td className="px-2 py-1 text-center">
                      <input type="checkbox" checked={s.aktif === 'Y'}
                        onChange={e => setSubRows(prev => { const n = [...prev]; n[si] = { ...n[si], aktif: e.target.checked ? 'Y' : 'N' }; return n })} />
                    </td>
                    <td className="px-1 py-1 text-center">
                      <button type="button" onClick={() => setSubRows(prev => prev.filter((_, i) => i !== si))}
                        className="p-1 text-gray-400 hover:text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Modal>

      {/* ── Hasil import gagal — daftar masalah per baris ── */}
      <Modal open={!!importErrors} onClose={() => setImportErrors(null)} width={640} centered bodyPadding={false}
        title="Import Dibatalkan"
        subtitle="Tidak ada data yang disimpan — perbaiki file lalu import ulang"
        footer={<div className="flex justify-end px-5 py-3"><Button variant="ghost" size="sm" onClick={() => setImportErrors(null)}>Tutup</Button></div>}>
        <div className="px-5 py-4">
          <p className="text-[12px] text-gray-500 mb-2">{importErrors?.length} masalah ditemukan:</p>
          <ul className="space-y-1 max-h-[320px] overflow-y-auto">
            {importErrors?.map((e, i) => (
              <li key={i} className="text-[12px] text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">{e}</li>
            ))}
          </ul>
        </div>
      </Modal>

      {/* ── Where-used: bahan ini dipakai di resep apa saja ── */}
      <Modal open={whereUsedOpen} onClose={() => setWhereUsedOpen(false)} width={720} centered bodyPadding={false}
        title={`Pemakaian Bahan: ${whereUsedProduk?.kode ?? ''}`}
        subtitle={whereUsedProduk?.nama}
        footer={<div className="flex justify-end px-5 py-3"><Button variant="ghost" size="sm" onClick={() => setWhereUsedOpen(false)}>Tutup</Button></div>}>
        <div className="px-5 py-4">
          {whereUsedLoading ? (
            <p className="py-6 text-center text-sm text-gray-400">Memuat…</p>
          ) : whereUsedRows.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">Bahan ini belum dipakai di resep manapun.</p>
          ) : (
            <>
              <p className="text-[12px] text-gray-500 mb-2">
                Dipakai di <strong className="text-gray-700">{whereUsedRows.length} resep</strong>. Mengubah/menghentikan bahan ini akan berdampak ke resep berikut:
              </p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 text-gray-500 text-xs uppercase tracking-wide">
                    <th className="text-left py-1.5 px-2">Master</th>
                    <th className="text-left py-1.5 px-2 w-[90px]">Tipe</th>
                    <th className="text-right py-1.5 px-2 w-[110px]">Qty/Unit</th>
                    <th className="text-left py-1.5 px-2 w-[190px]">Cabang</th>
                  </tr>
                </thead>
                <tbody>
                  {whereUsedRows.map(r => (
                    <tr key={`${r.master_type}|${r.master_kode}`} className="border-b border-gray-50 last:border-b-0">
                      <td className="py-1.5 px-2">
                        <span className="font-mono text-gray-400 text-[11px] mr-1.5">{r.master_kode}</span>
                        <span className="text-gray-800">{r.master_nama}</span>
                      </td>
                      <td className="py-1.5 px-2 text-gray-600">{r.master_type}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums text-gray-700">
                        {r.qty}{r.satuan ? ` ${r.satuan}` : ''}
                      </td>
                      <td className="py-1.5 px-2 text-gray-600 text-[12px]">
                        <span title={r.cabang_list}>{r.cabang_count} cabang</span>
                        <span className="text-gray-400 block truncate max-w-[180px]">{r.cabang_list}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </Modal>
    </div>
  )
}
