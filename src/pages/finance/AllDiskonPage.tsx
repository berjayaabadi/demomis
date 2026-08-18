import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, History, CalendarPlus, X, Link2, ChevronDown, CalendarClock, Check } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { Input, CurrencyInput } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import { SelectSearch } from '@/components/ui/select-search'
import { DatePicker } from '@/components/ui/date-picker'
import { type Cabang, useCabangList } from '@/components/ui/cabang-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { usePagePerm } from '@/hooks/usePagePerm'

type DiskonType = 'Simple Discount' | 'Quantity Discount' | 'Mix and Match' | 'Gift Voucher'
type Role = 'Produk' | 'Perawatan' | 'Paket' | 'Gift Voucher'
// Gift Voucher: nilai diskon bisa persen atau potongan rupiah. Tipe lain selalu persen.
type DiscMode = 'Persen' | 'Rupiah'

interface DiskonRow {
  adiskon_id:       string
  adiskon_no:       string
  adiskon_name:     string
  adiskon_type:     DiskonType
  adiskon_event:    string
  adiskon_group:    string | null
  dgroup_kode:      string | null
  dgroup_nama:      string | null
  adiskon_priority: string
  adiskon_status:   string
  event_name:       string | null
  item_count:       string
  cabang_count:     string
  cabang_total:     string
  cabang_nama_list: string | null
  // Trade Agreement yang me-reference diskon ini (reverse lookup) — bila ada,
  // diskon di-assign ke TA (bukan Price Group).
  ta_id?:           string | number | null
  ta_no?:           string | null
  ta_name?:         string | null
}

// Item baris di editor. `lines` menandai Header/Lines untuk Mix and Match.
// `header_ref` (index item Header di array) menyambungkan baris Lines ke Header-nya.
interface ItemForm {
  uid:        number
  role:       Role
  produk:     string
  produk_nama:string
  qty:        number     // Quantity Discount: ambang; Mix&Match Header: qty pemicu
  discount:   number     // % (atau rupiah bila disc_mode='Rupiah', khusus Gift Voucher)
  lines:      'Header' | 'Lines'
  header_ref: number | null   // uid item Header (untuk baris Lines)
  nominal:    number     // Gift Voucher: nominal GV pemicu (rupiah). Tipe lain: 0.
  disc_mode:  DiscMode   // Gift Voucher: cara baca `discount`. Tipe lain: 'Persen'.
}

interface ApiResponse { success: boolean; total: number; results: DiskonRow[] }
interface EventOpt { value: string; label: string }
interface ItemSearchRow { role: Role; kode: string; nama: string }
interface CabangDetailRow { adiskonc_id: string; adiskonc_cabang: string; cabang_nama: string | null; adiskonc_datefrom: string | null; adiskonc_dateto: string | null; lama_hari: string | null }

const TYPE_OPTS = [
  { value: 'Simple Discount',   label: 'Simple Discount' },
  { value: 'Quantity Discount', label: 'Quantity Discount' },
  { value: 'Mix and Match',     label: 'Mix and Match' },
  { value: 'Gift Voucher',      label: 'Gift Voucher' },
]
const DISC_MODE_OPTS = [
  { value: 'Persen', label: '%' },
  { value: 'Rupiah', label: 'Rp' },
]
const ROLE_OPTS = [
  { value: 'Produk',    label: 'Produk' },
  { value: 'Perawatan', label: 'Perawatan' },
  { value: 'Paket',     label: 'Paket' },
]
// Discount concurrency mode (AX D365):
//   Exclusive  → mengunci baris, tak bisa digabung diskon lain.
//   Best price → adu diskon terbesar untuk customer.

const typeBadge: Record<DiskonType, string> = {
  'Simple Discount':   'bg-blue-50 text-blue-700',
  'Quantity Discount': 'bg-amber-50 text-amber-700',
  'Mix and Match':     'bg-purple-50 text-purple-700',
  'Gift Voucher':      'bg-teal-50 text-teal-700',
}

let uidSeq = 1
const newItem = (over: Partial<ItemForm> = {}): ItemForm => ({
  uid: uidSeq++, role: 'Produk', produk: '', produk_nama: '', qty: 1, discount: 0, lines: 'Header', header_ref: null,
  nominal: 0, disc_mode: 'Persen', ...over,
})

// Tier Quantity Discount: minimum qty → diskon (%). Berlaku utk SEMUA item.
interface TierForm { uid: number; minqty: number; discount: number }
let tierSeq = 1
const newTier = (over: Partial<TierForm> = {}): TierForm => ({ uid: tierSeq++, minqty: 1, discount: 0, ...over })

// adiskon_coa_diskon: akun beban diskon, HANYA untuk tipe Gift Voucher —
// dipakai Pos::postGiftVoucher() menjurnal selisih "GV dijual di bawah nominal"
// (Dr akun ini | Cr Deposit Gift Card). Menggantikan app_setting global
// coa_diskon_gift_card supaya tiap program promo bisa punya akun sendiri.
// Wajib diisi: transaksi GV berdiskon DITOLAK server bila kolom ini kosong.
const EMPTY_MASTER = { adiskon_id: '', adiskon_name: '', adiskon_type: 'Simple Discount' as DiskonType, adiskon_event: '0', adiskon_group: '0', adiskon_priority: 'Best price', adiskon_status: 'Aktif', adiskon_akumulatif: 'N', adiskon_coa_diskon: '' }

export default function AllDiskonPage() {
  // Hak akses halaman ini (RCUDS) — tombol aksi disembunyikan bila tak berhak.
  const { canCreate, canUpdate, canDelete } = usePagePerm()
  // Cabang aktif (PageHeader, sama pola dgn modul Customers/Price Group) —
  // jadi acuan Price Group mana yg ditampilkan di dropdown form (Price Group
  // per-cabang, bukan satu daftar utk semua cabang).
  // Cabang aktif user — TIDAK dipakai memfilter daftar diskon (All Diskon lintas
  // cabang), hanya jadi acuan dropdown Price Group di form tambah/edit.
  const { selectedCabang, selectedCabangNama } = useCabangList()

  const [data, setData]   = useState<DiskonRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [typeFilter, setTypeFilter]   = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: DiskonRow } | null>(null)

  // Master form
  const [formOpen, setFormOpen]     = useState(false)
  const [master, setMaster]         = useState(EMPTY_MASTER)
  const [items, setItems]           = useState<ItemForm[]>([])
  // Tier Quantity Discount (minimum qty → diskon), berlaku utk semua item di list.
  const [tiers, setTiers]           = useState<TierForm[]>([])
  const [formSaving, setFormSaving] = useState(false)
  const [eventOpts, setEventOpts]   = useState<EventOpt[]>([])
  const [groupOpts, setGroupOpts]   = useState<EventOpt[]>([])
  // Opsi COA untuk field "COA Diskon" (khusus tipe Gift Voucher).
  const [akunOpts, setAkunOpts]     = useState<{ value: string; label: string; code?: string }[]>([])
  // Opsi Price Group existing dari baris yang sedang di-edit — dipertahankan
  // di dropdown meski cabang filter toolbar beda dari cabang group tsb, agar
  // group yg sudah ter-assign tetap terlihat & tidak "hilang" tanpa sengaja.
  const [editingGroupOpt, setEditingGroupOpt] = useState<EventOpt | null>(null)
  // Assign ke: 'group' (Price Group) | 'ta' (Trade Agreement) — eksklusif.
  const [assignMode, setAssignMode] = useState<'group' | 'ta'>('group')
  const [assignTaId, setAssignTaId] = useState('')
  const [taOpts, setTaOpts]         = useState<{ ta_id: string; ta_no: string; ta_name: string }[]>([])
  // TA existing dari baris yang sedang diedit — dipertahankan di dropdown meski
  // statusnya Tidak Aktif (di luar filter status=Aktif taOpts), supaya assignment
  // yang sudah ada tetap terlihat & tidak "hilang" tanpa sengaja.
  const [editingTaOpt, setEditingTaOpt] = useState<{ ta_id: string; ta_no: string; ta_name: string } | null>(null)
  // Opsi item-search per baris (di-cache per uid supaya label muncul).
  const [itemOptsByUid, setItemOptsByUid] = useState<Record<number, { value: string; label: string }[]>>({})

  // Toggle group di form
  const [itemOpen, setItemOpen]     = useState(true)
  const [cabOpen, setCabOpen]       = useState(false)
  // Periode & cabang aktif (inline di form) — bekerja pada master.adiskon_id.
  const [fCabang, setFCabang]       = useState('ALL')
  const [fFrom, setFFrom]           = useState('')
  const [fTo, setFTo]               = useState('')
  const [fPubSaving, setFPubSaving] = useState(false)
  const [fCabRows, setFCabRows]     = useState<CabangDetailRow[]>([])
  const [fCabLoading, setFCabLoading] = useState(false)
  // Edit inline periode 1 baris cabang: id yang sedang diedit + nilai sementara.
  const [editCabId, setEditCabId]   = useState<string | null>(null)
  const [editFrom, setEditFrom]     = useState('')
  const [editTo, setEditTo]         = useState('')
  const [editSaving, setEditSaving] = useState(false)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  // Publish periode/cabang
  const [pubOpen, setPubOpen]       = useState(false)
  const [pubRow, setPubRow]         = useState<DiskonRow | null>(null)
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [pubCabang, setPubCabang]   = useState('ALL')
  const [pubFrom, setPubFrom]       = useState('')
  const [pubTo, setPubTo]           = useState('')
  const [pubSaving, setPubSaving]   = useState(false)
  const [cabangRows, setCabangRows] = useState<CabangDetailRow[]>([])
  const [cabangLoading, setCabangLoading] = useState(false)

  const [auditOpen, setAuditOpen]             = useState(false)
  const [auditRow, setAuditRow]               = useState<DiskonRow | null>(null)
  const [moduleAuditOpen, setModuleAuditOpen] = useState(false)

  const tableContainerRef = useRef<HTMLDivElement>(null)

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

  // Daftar Trade Agreement aktif — utk assign Simple Discount ke TA. Di-refresh
  // tiap kali form Add/Edit dibuka (bukan cuma sekali saat mount), supaya TA yang
  // baru dibuat/diaktifkan di tab lain langsung muncul tanpa perlu reload halaman.
  const loadTaOpts = useCallback(() => {
    apiFetch<{ success: boolean; results: { ta_id: string; ta_no: string; ta_name: string }[] }>(API.tradeAgreementList, {
      method: 'POST', body: toFormBody({ start: '0', limit: '500', status: 'Aktif' }),
    })
      .then((r) => { if (r.success) setTaOpts(r.results ?? []) })
      .catch(() => {})
  }, [])

  // Load dropdowns sekali.
  useEffect(() => {
    apiFetch<{ success: boolean; results: EventOpt[] }>(API.allDiskonEventDropdown)
      .then((r) => { if (r.success) setEventOpts([{ value: '0', label: '— Tanpa Event —' }, ...r.results]) })
      .catch(() => setEventOpts([{ value: '0', label: '— Tanpa Event —' }]))
    // Semua cabang aktif (bukan hanya cabang milik user) — diskon bisa dipublish
    // ke cabang manapun. Buang baris sintetis 'ALL' karena opsi "Semua Cabang"
    // sudah disediakan sendiri di dropdown.
    apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
      .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL'))).catch(() => {})
    loadTaOpts()
  }, [loadTaOpts])

  // Price Group per-cabang — bukan satu daftar utk semua cabang (kalau tidak,
  // nama group yang sama di cabang berbeda tampil dobel tanpa keterangan asal
  // cabangnya). Refetch tiap selectedCabang berubah; kosong bila belum dipilih.
  useEffect(() => {
    // queueMicrotask: hindari setState sinkron di body effect (cascading render).
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled) return
      if (!selectedCabang) { setGroupOpts([{ value: '0', label: '— Tanpa Group (tidak aktif di POS) —' }]); return }
      apiFetch<{ success: boolean; results: { value: string; label: string; dgroup_kode: string; dgroup_is_default: string | number }[] }>(
        `${API.diskonGroupDropdown}?cabang=${encodeURIComponent(selectedCabang)}`
      )
        .then((r) => {
          if (cancelled || !r.success) return
          setGroupOpts([
            { value: '0', label: '— Tanpa Group (tidak aktif di POS) —' },
            ...r.results.map((g) => ({ value: g.value, label: `${g.label}${Number(g.dgroup_is_default) === 1 ? ' (Default)' : ''}` })),
          ])
        })
        .catch(() => { if (!cancelled) setGroupOpts([{ value: '0', label: '— Tanpa Group (tidak aktif di POS) —' }]) })
    })
    return () => { cancelled = true }
  }, [selectedCabang])

  const fetchData = useCallback(async (
    pg: number, q: string, type: string, lim: number,
    srt: { field: string; dir: SortDir } | null = null,
  ) => {
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (q) body.query = q
      if (type) body.type = type
      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir ?? 'asc' }
      const r = await apiFetch<ApiResponse>(API.allDiskonList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchData(page, search, typeFilter, limit, sort) }, [fetchData, page, search, typeFilter, limit, sort])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setTypeFilter(''); setPage(1) }

  // ── Master form ──
  function resetFormGroups() {
    setItemOpen(true); setCabOpen(false)
    setFCabang('ALL'); setFFrom(''); setFTo(''); setFCabRows([])
    setEditCabId(null); setEditFrom(''); setEditTo('')
  }
  function openAdd() {
    setMaster(EMPTY_MASTER)
    setItems([newItem()])
    setItemOptsByUid({})
    setAuditRow(null)
    setEditingGroupOpt(null)
    setEditingTaOpt(null)
    setAssignMode('group'); setAssignTaId('')
    resetFormGroups()
    loadTaOpts()
    setFormOpen(true)
  }

  async function openEdit(row: DiskonRow) {
    setCtxMenu(null)
    loadTaOpts()
    setMaster({
      adiskon_id: row.adiskon_id, adiskon_name: row.adiskon_name, adiskon_type: row.adiskon_type,
      adiskon_event: row.adiskon_event || '0', adiskon_group: row.adiskon_group || '0',
      adiskon_priority: row.adiskon_priority || 'Best price',
      adiskon_status: row.adiskon_status || 'Aktif',
      // Nilai sebenarnya diisi ulang dari response detail di bawah.
      adiskon_akumulatif: 'N',
      adiskon_coa_diskon: '',
    })
    // Pertahankan Price Group existing di dropdown (mis. milik cabang lain dari
    // filter toolbar saat ini) supaya tetap terlihat & tidak tertukar diam-diam.
    setEditingGroupOpt(
      row.adiskon_group && row.adiskon_group !== '0'
        ? { value: row.adiskon_group, label: `${row.dgroup_nama ?? ''}${row.dgroup_kode ? ` (${row.dgroup_kode})` : ''}` }
        : null
    )
    // Mode assign dari reverse lookup TA (ta_id ada → mode 'ta'). Pertahankan
    // opsi TA existing di dropdown walau tak lolos filter status=Aktif taOpts.
    if (row.ta_id) {
      setAssignMode('ta'); setAssignTaId(String(row.ta_id))
      setEditingTaOpt({ ta_id: String(row.ta_id), ta_no: row.ta_no ?? '', ta_name: row.ta_name ?? '' })
    } else {
      setAssignMode('group'); setAssignTaId('')
      setEditingTaOpt(null)
    }
    setAuditRow(row)
    resetFormGroups()
    loadFormCabRows(row.adiskon_id)
    setFormOpen(true)
    setItems([])
    setTiers([])
    // Muat detail (items).
    try {
      const r = await apiFetch<{ success: boolean; items: {
        adiskonit_id: string; adiskonit_produk: string; adiskonit_role: Role; adiskonit_qty: string
        adiskonit_lines: 'Header' | 'Lines'; adiskonit_discount: string; adiskonit_lineheader: string | null; item_nama: string | null
        adiskonit_nominal: string | null; adiskonit_disc_mode: string | null
      }[]; tiers?: { adiskontier_minqty: string | number; adiskontier_discount: string | number }[]
         master?: { adiskon_akumulatif?: string | null; adiskon_coa_diskon?: string | null } }>(`${API.allDiskonDetail}?id=${row.adiskon_id}`, { cache: 'no-store' })
      if (!r.success) return
      setMaster(m => ({
        ...m,
        adiskon_akumulatif: r.master?.adiskon_akumulatif === 'Y' ? 'Y' : 'N',
        adiskon_coa_diskon: r.master?.adiskon_coa_diskon ?? '',
      }))
      // Tier Quantity Discount dari server → form.
      setTiers((r.tiers ?? []).map(t => newTier({
        minqty: Math.max(1, Number(t.adiskontier_minqty) || 1),
        discount: Number(t.adiskontier_discount) || 0,
      })))
      // Bangun item form; header_ref dipetakan dari adiskonit_id → uid.
      const idToUid: Record<string, number> = {}
      const opts: Record<number, { value: string; label: string }[]> = {}
      const built: ItemForm[] = r.items.map((it) => {
        // Qty ambang (Quantity Discount, atau Header Mix&Match) minimal 1 supaya
        // yang ditampilkan sama dengan yang diuji resolver di POS. Item lain: apa adanya.
        const isQtyThreshold = row.adiskon_type === 'Quantity Discount'
          || (row.adiskon_type === 'Mix and Match' && it.adiskonit_lines === 'Header')
        const rawQty = Number(it.adiskonit_qty ?? 0)
        const u = newItem({
          role: it.adiskonit_role, produk: it.adiskonit_produk, produk_nama: it.item_nama ?? '',
          qty: isQtyThreshold ? Math.max(1, rawQty) : rawQty, discount: Number(it.adiskonit_discount ?? 0),
          lines: it.adiskonit_lines, header_ref: null,
          nominal: Number(it.adiskonit_nominal ?? 0),
          disc_mode: (it.adiskonit_disc_mode === 'Rupiah' ? 'Rupiah' : 'Persen') as DiscMode,
        })
        idToUid[it.adiskonit_id] = u.uid
        opts[u.uid] = [{ value: it.adiskonit_produk, label: `${it.adiskonit_produk} — ${it.item_nama ?? ''}` }]
        return u
      })
      // Pass 2: sambungkan header_ref (Lines → header uid).
      r.items.forEach((it, i) => {
        if (it.adiskonit_lines === 'Lines' && it.adiskonit_lineheader && idToUid[it.adiskonit_lineheader] != null) {
          built[i].header_ref = idToUid[it.adiskonit_lineheader]
        }
      })
      setItems(built)
      setItemOptsByUid(opts)
    } catch { toast.error('Gagal memuat detail diskon.') }
  }

  const searchItem = useCallback((uid: number, role: Role, q: string) => {
    apiFetch<{ success: boolean; results: ItemSearchRow[] }>(`${API.allDiskonItemSearch}?role=${encodeURIComponent(role)}&query=${encodeURIComponent(q)}`)
      .then((r) => {
        if (!r.success) return
        setItemOptsByUid((prev) => ({ ...prev, [uid]: r.results.map((x) => ({ value: x.kode, label: `${x.kode} — ${x.nama}` })) }))
      }).catch(() => {})
  }, [])

  // COA untuk field "COA Diskon" (tipe Gift Voucher). Value = akun_kode, sama
  // dgn yang disimpan di new_alldiskon.adiskon_coa_diskon dan dipakai bukubesar.
  const searchAkun = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: { value: string; akun_kode: string; label: string }[] }>(
      `${API.allDiskonAkunSearch}?query=${encodeURIComponent(q)}`)
      .then((r) => {
        if (!r.success) return
        setAkunOpts((r.results ?? []).map((a) => ({ value: a.value, label: a.label, code: a.akun_kode })))
      }).catch(() => {})
  }, [])

  function patchItem(uid: number, patch: Partial<ItemForm>) {
    setItems((prev) => prev.map((it) => it.uid === uid ? { ...it, ...patch } : it))
  }
  function addItem(lines: 'Header' | 'Lines' = 'Header') { setItems((prev) => [...prev, newItem({ lines })]) }
  function removeItem(uid: number) {
    setItems((prev) => prev.filter((it) => it.uid !== uid).map((it) => it.header_ref === uid ? { ...it, header_ref: null } : it))
  }

  // Ganti tipe → normalisasi struktur item.
  function changeType(t: DiskonType) {
    // COA Diskon hanya bermakna untuk Gift Voucher — dibersihkan saat pindah ke
    // tipe lain supaya tidak ada akun "menggantung" yang ikut tersimpan.
    setMaster((m) => ({ ...m, adiskon_type: t, adiskon_coa_diskon: t === 'Gift Voucher' ? m.adiskon_coa_diskon : '' }))
    setItems((prev) => prev.map((it) => {
      const base = t === 'Mix and Match' ? it : { ...it, lines: 'Header' as const, header_ref: null }
      // Ke Gift Voucher: buang produk/kategori (tidak dipakai) supaya tidak ada
      // sisa data tipe lama yang ikut tersimpan. Dari Gift Voucher ke tipe lain:
      // buang nominal & mode diskon, dan kembalikan role ke Produk.
      if (t === 'Gift Voucher') return { ...base, role: 'Gift Voucher' as Role, produk: 'GV', produk_nama: '' }
      return base.role === 'Gift Voucher'
        ? { ...base, role: 'Produk' as Role, produk: '', produk_nama: '', nominal: 0, disc_mode: 'Persen' as DiscMode }
        : base
    }))
  }

  const isMnM = master.adiskon_type === 'Mix and Match'
  const isQty = master.adiskon_type === 'Quantity Discount'
  const isSimple = master.adiskon_type === 'Simple Discount'
  // Gift Voucher: tidak pilih produk — pemicunya NOMINAL GV yang diinput kasir
  // di tab Gift Voucher POS. Hanya berlaku di tab itu.
  const isGv  = master.adiskon_type === 'Gift Voucher'
  const headerItems = items.filter((it) => it.lines === 'Header')

  // Muat daftar COA begitu form menampilkan tipe Gift Voucher, supaya dropdown
  // "COA Diskon" sudah berisi pilihan tanpa user harus mengetik lebih dulu.
  useEffect(() => {
    if (formOpen && isGv && akunOpts.length === 0) searchAkun('')
  }, [formOpen, isGv, akunOpts.length, searchAkun])

  // Return adiskon_id bila sukses, null bila gagal/validasi. keepOpen=true → modal
  // tetap terbuka (dipakai saat auto-save sebelum publish periode dari dalam form).
  async function handleSave(opts?: { keepOpen?: boolean }): Promise<string | null> {
    if (!master.adiskon_name.trim()) { toast.error('Nama diskon wajib diisi.'); return null }
    if (items.length === 0) { toast.error('Minimal 1 item diskon.'); return null }
    // Gift Voucher: tidak memilih produk sama sekali — pemicunya NOMINAL GV.
    // Validasinya sendiri (nominal & nilai diskon), sejajar dgn aturan backend.
    if (isGv) {
      if (items.some((it) => it.nominal <= 0)) { toast.error('Gift Voucher: nominal harus lebih dari 0 di tiap item.'); return null }
      const nominals = items.map((it) => it.nominal)
      const dup = nominals.find((n, i) => nominals.indexOf(n) !== i)
      if (dup != null) { toast.error(`Gift Voucher: nominal ${dup.toLocaleString('id-ID')} terdaftar lebih dari sekali.`); return null }
      if (items.some((it) => it.discount <= 0)) { toast.error('Gift Voucher: nilai diskon harus lebih dari 0.'); return null }
      if (items.some((it) => it.disc_mode === 'Persen' && it.discount > 100)) { toast.error('Gift Voucher: diskon persen tidak boleh lebih dari 100.'); return null }
      if (items.some((it) => it.disc_mode === 'Rupiah' && it.discount > it.nominal)) { toast.error('Gift Voucher: diskon rupiah tidak boleh melebihi nominal GV.'); return null }
      // Tanpa COA, jurnal diskon GV tidak punya akun beban dan POS akan menolak
      // transaksinya. Dicegat di sini supaya ketahuan saat setup, bukan saat kasir
      // sudah berhadapan dengan customer.
      if (!master.adiskon_coa_diskon) { toast.error('Gift Voucher: COA Diskon wajib dipilih.'); return null }
    } else {
      if (items.some((it) => !it.produk)) { toast.error('Ada item tanpa produk/perawatan/paket terpilih.'); return null }
    }
    if (isQty) {
      if (tiers.length === 0) { toast.error('Quantity Discount: minimal 1 tier (minimum qty → diskon).'); return null }
      if (tiers.some((t) => t.minqty < 1)) { toast.error('Quantity Discount: minimum quantity harus ≥ 1.'); return null }
      if (tiers.some((t) => t.discount <= 0)) { toast.error('Quantity Discount: diskon tier harus lebih dari 0.'); return null }
      const mins = tiers.map((t) => t.minqty)
      const dup = mins.find((n, i) => mins.indexOf(n) !== i)
      if (dup != null) { toast.error(`Quantity Discount: minimum quantity ${dup} terdaftar lebih dari sekali.`); return null }
    }
    if (isMnM) {
      if (!items.some((it) => it.lines === 'Header')) { toast.error('Mix and Match: minimal 1 item Header.'); return null }
      const lineItems = items.filter((it) => it.lines === 'Lines')
      if (lineItems.length === 0) { toast.error('Mix and Match: minimal 1 item Lines.'); return null }
      if (lineItems.some((it) => it.header_ref == null)) { toast.error('Setiap item Lines harus terhubung ke Header.'); return null }
    }
    // Assign ke Trade Agreement: hanya Simple Discount & wajib pilih TA.
    if (assignMode === 'ta') {
      if (!isSimple) { toast.error('Hanya Simple Discount yang bisa di-assign ke Trade Agreement.'); return null }
      if (!assignTaId) { toast.error('Pilih Trade Agreement tujuan.'); return null }
    }

    // Petakan uid header_ref → index array (backend memakai index).
    const uidToIndex = new Map<number, number>()
    items.forEach((it, i) => uidToIndex.set(it.uid, i))
    const payloadItems = items.map((it) => ({
      role: isGv ? 'Gift Voucher' : it.role, produk: isGv ? 'GV' : it.produk, qty: it.qty, discount: it.discount,
      lines: isMnM ? it.lines : 'Header',
      header_ref: isMnM && it.lines === 'Lines' && it.header_ref != null ? uidToIndex.get(it.header_ref) : undefined,
      // Gift Voucher: nominal pemicu + cara baca `discount` (persen/rupiah).
      nominal: isGv ? it.nominal : 0,
      disc_mode: isGv ? it.disc_mode : 'Persen',
    }))

    setFormSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; adiskon_id?: number | string }>(API.allDiskonSave, {
        method: 'POST',
        body: toFormBody({
          adiskon_id: master.adiskon_id, adiskon_name: master.adiskon_name.trim(), adiskon_type: master.adiskon_type,
          adiskon_event: master.adiskon_event, adiskon_group: master.adiskon_group, adiskon_priority: master.adiskon_priority, adiskon_status: master.adiskon_status,
          // Assign ke Price Group (group) atau Trade Agreement (ta) — eksklusif.
          assign_mode: assignMode, assign_ta_id: assignMode === 'ta' ? assignTaId : '',
          items: JSON.stringify(payloadItems),
          // Quantity Discount: tabel tier + flag akumulatif.
          tiers: JSON.stringify(isQty ? tiers.map(t => ({ minqty: t.minqty, discount: t.discount })) : []),
          adiskon_akumulatif: isQty ? master.adiskon_akumulatif : 'N',
          // COA beban diskon — hanya bermakna untuk tipe Gift Voucher; tipe lain
          // dikirim kosong supaya kolomnya ikut dibersihkan saat tipe diganti.
          adiskon_coa_diskon: isGv ? master.adiskon_coa_diskon : '',
        }),
      })
      if (r.success) {
        const newId = String(r.adiskon_id ?? master.adiskon_id)
        // Simpan id ke master supaya periode/cabang bisa langsung dipublish tanpa tutup modal.
        if (!master.adiskon_id && newId) setMaster((m) => ({ ...m, adiskon_id: newId }))
        fetchData(page, search, typeFilter, limit, sort)
        if (opts?.keepOpen) { toast.success(r.message); return newId }
        toast.success(r.message); setFormOpen(false)
        return newId
      }
      toast.error(r.message)
      return null
    } catch { toast.error('Gagal menyimpan diskon.'); return null }
    finally { setFormSaving(false) }
  }

  // ── Delete ──
  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }
  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.allDiskonDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) { toast.success(r.message); setSelectedIds(new Set()); fetchData(page, search, typeFilter, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menghapus data.') }
    finally { setDeleting(false); setDeleteConfirm(false) }
  }

  // ── Publish periode/cabang ──
  function openPublish(row: DiskonRow) {
    setPubRow(row); setPubCabang('ALL'); setPubFrom(''); setPubTo(''); setPubOpen(true); setCtxMenu(null)
    loadCabangRows(row.adiskon_id)
  }
  async function loadCabangRows(id: string) {
    setCabangLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; cabang: CabangDetailRow[] }>(`${API.allDiskonDetail}?id=${id}`, { cache: 'no-store' })
      if (r.success) setCabangRows(r.cabang ?? [])
    } catch { /* ignore */ } finally { setCabangLoading(false) }
  }
  async function handlePublish() {
    if (!canCreate) return
    if (!pubRow) return
    if (!pubFrom || !pubTo) { toast.error('Periode (dari & sampai) wajib diisi.'); return }
    if (pubFrom > pubTo) { toast.error('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    setPubSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.allDiskonPublish, {
        method: 'POST', body: toFormBody({ adiskon_id: pubRow.adiskon_id, cabang: pubCabang, date_from: pubFrom, date_to: pubTo }),
      })
      if (r.success) { toast.success(r.message); loadCabangRows(pubRow.adiskon_id); fetchData(page, search, typeFilter, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal publish.') }
    finally { setPubSaving(false) }
  }
  async function deleteCabangRow(id: string) {
    if (!canCreate) return
    if (!pubRow) return
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.allDiskonDeleteCabang, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify([id]) }),
      })
      if (r.success) { toast.success(r.message); loadCabangRows(pubRow.adiskon_id); fetchData(page, search, typeFilter, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menghapus periode cabang.') }
  }

  // ── Periode & cabang aktif — versi INLINE di dalam form add/edit ──
  // cache: 'no-store' WAJIB — tanpa ini browser mengembalikan respons GET yang
  // sudah di-cache, sehingga tabel periode tetap menampilkan tanggal LAMA
  // setelah update/publish/hapus berhasil (data di DB sebenarnya sudah berubah).
  async function loadFormCabRows(id: string) {
    setFCabLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; cabang: CabangDetailRow[] }>(`${API.allDiskonDetail}?id=${id}`, { cache: 'no-store' })
      if (r.success) setFCabRows(r.cabang ?? [])
    } catch { /* ignore */ } finally { setFCabLoading(false) }
  }
  async function handleFormPublish() {
    if (!canUpdate) return
    if (!fFrom || !fTo) { toast.error('Periode (dari & sampai) wajib diisi.'); return }
    if (fFrom > fTo) { toast.error('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    // Diskon harus tersimpan dulu agar punya id untuk dilink ke cabang.
    let id = master.adiskon_id
    if (!id) {
      const savedId = await handleSave({ keepOpen: true })
      if (!savedId) return
      id = savedId
    }
    setFPubSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.allDiskonPublish, {
        method: 'POST', body: toFormBody({ adiskon_id: id, cabang: fCabang, date_from: fFrom, date_to: fTo }),
      })
      if (r.success) { toast.success(r.message); setFFrom(''); setFTo(''); loadFormCabRows(id); fetchData(page, search, typeFilter, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal publish.') }
    finally { setFPubSaving(false) }
  }
  async function handleFormDeleteCab(id: string) {
    if (!canUpdate) return
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.allDiskonDeleteCabang, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify([id]) }),
      })
      if (r.success) { toast.success(r.message); if (master.adiskon_id) loadFormCabRows(master.adiskon_id); fetchData(page, search, typeFilter, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal menghapus periode cabang.') }
  }
  function startEditCab(c: CabangDetailRow) {
    setEditCabId(c.adiskonc_id)
    setEditFrom((c.adiskonc_datefrom ?? '').slice(0, 10))
    setEditTo((c.adiskonc_dateto ?? '').slice(0, 10))
  }
  function cancelEditCab() { setEditCabId(null); setEditFrom(''); setEditTo('') }
  async function saveEditCab() {
    if (!canUpdate) return
    if (!editCabId) return
    if (!editFrom || !editTo) { toast.error('Periode (dari & sampai) wajib diisi.'); return }
    if (editFrom > editTo) { toast.error('Tanggal dari tidak boleh melewati tanggal sampai.'); return }
    setEditSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.allDiskonUpdateCabangDates, {
        method: 'POST', body: toFormBody({ adiskonc_id: editCabId, date_from: editFrom, date_to: editTo }),
      })
      if (r.success) { toast.success(r.message); cancelEditCab(); if (master.adiskon_id) loadFormCabRows(master.adiskon_id); fetchData(page, search, typeFilter, limit, sort) }
      else toast.error(r.message)
    } catch { toast.error('Gagal memperbarui periode.') }
    finally { setEditSaving(false) }
  }

  // Opsi Price Group utk dropdown form: hasil fetch (sesuai cabang filter
  // toolbar) + opsi group existing dari baris yang sedang diedit (bila belum
  // ada di daftar), supaya assignment lama tidak "hilang" dari tampilan.
  const groupOptsForForm = useMemo(() => {
    if (!editingGroupOpt) return groupOpts
    if (groupOpts.some((g) => g.value === editingGroupOpt.value)) return groupOpts
    return [...groupOpts, editingGroupOpt]
  }, [groupOpts, editingGroupOpt])

  // Opsi Trade Agreement utk dropdown form: hasil fetch (status=Aktif) + TA
  // existing dari baris yang sedang diedit (bila Tidak Aktif / belum ke-refresh).
  const taOptsForForm = useMemo(() => {
    if (!editingTaOpt) return taOpts
    if (taOpts.some((t) => t.ta_id === editingTaOpt.ta_id)) return taOpts
    return [...taOpts, editingTaOpt]
  }, [taOpts, editingTaOpt])

  function toggleSelect(id: string) {
    setSelectedIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  function toggleSelectAll() {
    if (selectedIds.size === data.length && data.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(data.map((r) => r.adiskon_id)))
  }
  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      {/* Tanpa pemilih Cabang: All Diskon berlaku lintas cabang — daftarnya SELALU
          menampilkan semua diskon. Cabang mana yang aktif ditentukan di dalam
          diskon itu sendiri (Publish Cabang & Periode), bukan lewat filter ini.
          selectedCabang tetap dipakai internal utk dropdown Price Group di form. */}
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'All Diskon' }]}
        title="All Diskon"
      />

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>New</Button>
        )}
        {canDelete && (
          <Button size="sm" variant="danger" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
            disabled={selectedIds.size === 0} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }}>
            Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
        )}
        <ToolbarDivider />
        <div style={{ zoom: '90%' }} className="w-[170px]">
          <SmallSelect value={typeFilter} onChange={(v) => { setTypeFilter(v); setPage(1) }}
            options={[{ value: '', label: 'Semua Tipe' }, ...TYPE_OPTS]} />
        </div>
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari no / nama diskon..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
        <ToolbarDivider />
        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setModuleAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<DiskonRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.adiskon_id}
          sort={sort}
          externallySorted
          onSortChange={(s) => { setSort(s); setPage(1) }}
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            // Semua isi menu adalah aksi tulis — tanpa satu pun hak, menu tidak
            // dibuka supaya tidak muncul kotak kosong.
            if (!canUpdate && !canCreate && !canDelete) return
            const menuW = 200, menuH = 130
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.adiskon_id === r.adiskon_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.adiskon_id) ? 'bg-blue-50' : undefined}
          columns={[
            {
              key: '_check',
              header: (<input type="checkbox" checked={allSelected} ref={(el) => { if (el) el.indeterminate = someSelected }} onChange={toggleSelectAll} className="cursor-pointer" />),
              className: 'w-[36px]', align: 'center',
              cell: (r) => (<input type="checkbox" checked={selectedIds.has(r.adiskon_id)} onChange={() => toggleSelect(r.adiskon_id)} onClick={(e) => e.stopPropagation()} className="cursor-pointer" />),
            },
            {
              key: 'adiskon_no', header: 'No', sortable: true, className: 'w-[130px]',
              cell: (r) => (<button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left" onClick={() => openEdit(r)}>{r.adiskon_no}</button>),
            },
            { key: 'adiskon_name', header: 'Nama Diskon', sortable: true, cell: (r) => <span className="text-gray-700 truncate">{r.adiskon_name}</span> },
            {
              key: 'adiskon_type', header: 'Tipe', sortable: true, className: 'w-[150px]',
              cell: (r) => <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${typeBadge[r.adiskon_type] ?? 'bg-gray-100 text-gray-600'}`}>{r.adiskon_type}</span>,
            },
            { key: 'event_name', header: 'Event', sortable: true, className: 'w-[150px]', cell: (r) => <span className="text-gray-600 truncate">{r.event_name || '-'}</span> },
            {
              key: 'dgroup_nama', header: 'Assign ke', className: 'w-[190px]',
              cell: (r) => r.ta_id
                ? <span className="inline-flex items-center gap-1.5 min-w-0">
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-pink-50 text-pink-700 shrink-0">Trade Agreement</span>
                    <span className="text-gray-600 truncate">{r.ta_name}</span>
                  </span>
                : r.dgroup_nama
                  ? <span className="inline-flex items-center gap-1.5 min-w-0">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-700 shrink-0">Price Group</span>
                      <span className="text-gray-600 truncate">{r.dgroup_nama}</span>
                    </span>
                  : <span className="text-red-400 text-[11px]">Belum di-assign</span>,
            },
            { key: 'item_count', header: 'Item', sortable: true, className: 'w-[70px]', align: 'center', cell: (r) => <span className="tabular-nums text-gray-600">{r.item_count}</span> },
            {
              key: 'adiskon_status', header: 'Status', sortable: true, className: 'w-[100px]',
              cell: (r) => (<span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.adiskon_status === 'Aktif' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{r.adiskon_status}</span>),
            },
          ]}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage} onRefresh={() => fetchData(page, search, typeFilter, limit, sort)} />

      {/* Context menu */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[200px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            {canUpdate && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openEdit(ctxMenu.row)}>
                <Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit
              </button>
            )}
            {/* Publish = menambah baris cabang/periode baru → hak Create. */}
            {canCreate && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openPublish(ctxMenu.row)}>
                <CalendarPlus className="w-3.5 h-3.5 text-teal-600" /> Publish Cabang &amp; Periode
              </button>
            )}
            {canDelete && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left" onClick={() => promptDelete([ctxMenu.row.adiskon_id])}>
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            )}
          </div>
        </>
      )}

      {/* ── Add / Edit Modal ── */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={master.adiskon_id ? 'Edit Diskon' : 'Tambah Diskon'}
        width={980}
        centered
        bodyPadding
        headerActions={auditRow ? <AuditIconButton onClick={() => setAuditOpen(true)} /> : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            {/* Modal ini dipakai utk TAMBAH (butuh C) & EDIT (butuh U) —
                syaratnya menyesuaikan mode, bukan satu hak saja. */}
            <Button variant="primary" size="sm" onClick={() => handleSave()}
              disabled={formSaving || !(master.adiskon_id ? canUpdate : canCreate)}
              title={(master.adiskon_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${master.adiskon_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}</Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          {/* Master fields */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nama Diskon <span className="text-red-500">*</span></label>
              <Input value={master.adiskon_name} onChange={(e) => setMaster((m) => ({ ...m, adiskon_name: e.target.value }))} placeholder="Contoh: Promo Ultah 20%" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tipe Diskon <span className="text-red-500">*</span></label>
              <SmallSelect value={master.adiskon_type} onChange={(v) => changeType(v as DiskonType)} options={TYPE_OPTS} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Event</label>
              <SmallSelect value={master.adiskon_event} onChange={(v) => setMaster((m) => ({ ...m, adiskon_event: v }))} options={eventOpts} />
            </div>
            <div>
              <label className="flex items-center gap-2 text-xs font-medium text-gray-600 mb-1">
                Assign ke <span className="text-red-500">*</span>
                <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium',
                  assignMode === 'ta' ? 'bg-pink-50 text-pink-700' : 'bg-blue-50 text-blue-700')}>
                  {assignMode === 'ta' ? 'Trade Agreement' : 'Price Group'}
                </span>
              </label>
              {/* Toggle mode — hanya Simple Discount yg boleh ke Trade Agreement. */}
              {isSimple && (
                <div className="flex gap-1 mb-1.5">
                  {(['group', 'ta'] as const).map((mode) => (
                    <button key={mode} type="button"
                      onClick={() => { setAssignMode(mode); if (mode === 'ta') setMaster((m) => ({ ...m, adiskon_group: '0' })); else setAssignTaId('') }}
                      className={cn('flex-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors',
                        assignMode === mode ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-gray-200 text-gray-500 hover:border-gray-300')}>
                      {mode === 'group' ? 'Price Group' : 'Trade Agreement'}
                    </button>
                  ))}
                </div>
              )}
              {assignMode === 'ta' ? (
                <>
                  <SmallSelect value={assignTaId} onChange={setAssignTaId}
                    options={[{ value: '', label: '— Pilih Trade Agreement —' },
                      ...taOptsForForm.map((t) => ({ value: String(t.ta_id), label: `[${t.ta_no}] ${t.ta_name}` }))]} />
                  <p className="text-[11px] text-pink-500 mt-1">Diskon jadi sumber Birthday Discount. Cabang & periode diatur di Trade Agreement.</p>
                </>
              ) : (
                <>
                  <SmallSelect value={master.adiskon_group} onChange={(v) => setMaster((m) => ({ ...m, adiskon_group: v }))}
                    options={groupOptsForForm} disabled={!selectedCabang} />
                  <p className="text-[11px] text-gray-400 mt-1">Daftar Price Group mengikuti Cabang yang dipilih di kanan atas ({selectedCabangNama}).</p>
                </>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
              <SmallSelect value={master.adiskon_status} onChange={(v) => setMaster((m) => ({ ...m, adiskon_status: v }))}
                options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]} />
            </div>
          </div>

          {assignMode === 'group' && master.adiskon_group === '0' && (
            <p className="text-[11px] text-amber-600 bg-amber-50 rounded px-2 py-1.5 -mb-2">
              Belum di-assign ke Price Group manapun — diskon ini <strong>tidak akan pernah aktif</strong> di POS sampai dipilih Group-nya.
            </p>
          )}

          {/* ── Gift Voucher: COA beban diskon ──
              Saat GV dijual di bawah nominalnya, selisihnya dijurnal
              Dr akun ini | Cr Deposit Gift Card. Akunnya melekat di skema diskon
              ini (bukan setting global), jadi tiap program promo bisa dibebankan
              ke akun berbeda. Wajib: POS menolak transaksi GV berdiskon bila kosong. */}
          {isGv && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  COA Diskon <span className="text-red-500">*</span>
                </label>
                <SelectSearch
                  value={master.adiskon_coa_diskon}
                  options={akunOpts.length > 0 || !master.adiskon_coa_diskon
                    ? akunOpts
                    : [{ value: master.adiskon_coa_diskon, label: master.adiskon_coa_diskon }]}
                  onChange={(v) => setMaster((m) => ({ ...m, adiskon_coa_diskon: v }))}
                  onSearch={searchAkun}
                  placeholder="— Pilih Akun —"
                  searchPlaceholder="Cari kode / nama akun..."
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Akun beban untuk selisih GV yang dijual di bawah nominal
                  (Dr akun ini | Cr Deposit Gift Card). Wajib diisi — transaksi GV
                  berdiskon ditolak bila kosong.
                </p>
              </div>
            </div>
          )}

          {/* ── Quantity Discount: tabel TIER (minimum qty → diskon) ──
              Tier berlaku utk SEMUA item di list. Qty yang diuji = qty per item. */}
          {isQty && (
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <div className="bg-gray-50/70 px-3 py-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-600">
                  Tier Diskon <span className="font-normal text-gray-400">({tiers.length})</span>
                </span>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-[11px] text-gray-600 cursor-pointer select-none"
                    title="Ya: qty di ATAS ambang tetap dapat diskon tier tsb (mis. tier 3=25%, beli 4/5 tetap 25%) sampai ada tier lebih tinggi. Tidak: qty harus PERSIS sama dgn ambang, selain itu jatuh ke Simple Discount.">
                    <input type="checkbox" className="accent-brand-600"
                      checked={master.adiskon_akumulatif === 'Y'}
                      onChange={(e) => setMaster((m) => ({ ...m, adiskon_akumulatif: e.target.checked ? 'Y' : 'N' }))} />
                    Akumulatif
                  </label>
                  {/* Ubah isi diskon existing → cukup hak Update (lihat juga hapus tier). */}
                  {canUpdate && (
                    <Button variant="outline" size="sm" icon={<Plus className="w-3 h-3" />}
                      onClick={() => setTiers((prev) => [...prev, newTier({ minqty: (prev[prev.length - 1]?.minqty ?? 0) + 1 })])}>
                      Tier
                    </Button>
                  )}
                </div>
              </div>
              <div style={{ zoom: '85%' }}>
                {tiers.length > 0 && (
                  <div className="px-3 py-1.5 flex items-center gap-2 bg-gray-50/40 border-t border-gray-100 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                    <span className="w-[150px] shrink-0">Minimum Quantity</span>
                    <span className="w-[120px] shrink-0">Diskon (%)</span>
                    <span className="flex-1" />
                    <span className="w-[24px] shrink-0" />
                  </div>
                )}
                <div className="max-h-[200px] overflow-auto divide-y divide-gray-100">
                  {tiers.length === 0 && <div className="py-5 text-center text-[12px] text-gray-400">Belum ada tier. Klik "Tier".</div>}
                  {tiers.map((t) => (
                    <div key={t.uid} className="px-3 py-2 flex items-center gap-2">
                      <div className="w-[150px] shrink-0">
                        <Input type="number" min="1" value={String(t.minqty)}
                          onChange={(e) => setTiers((prev) => prev.map((x) => x.uid === t.uid ? { ...x, minqty: Math.max(1, Number(e.target.value) || 1) } : x))} />
                      </div>
                      <div className="w-[120px] shrink-0">
                        <Input type="number" min="0" max="100" value={String(t.discount)}
                          onChange={(e) => setTiers((prev) => prev.map((x) => x.uid === t.uid ? { ...x, discount: Math.min(100, Math.max(0, Number(e.target.value) || 0)) } : x))} placeholder="%" />
                      </div>
                      <span className="flex-1" />
                      {/* Slot 24px tetap dipesan (span kosong) agar kolom sejajar
                          dengan header meski tombolnya disembunyikan. */}
                      {canUpdate ? (
                        <button type="button" className="w-[24px] shrink-0 flex items-center justify-center text-gray-400 hover:text-red-500"
                          onClick={() => setTiers((prev) => prev.filter((x) => x.uid !== t.uid))} title="Hapus tier">
                          <X className="w-4 h-4" />
                        </button>
                      ) : <span className="w-[24px] shrink-0" />}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <p className="text-[11px] text-gray-400 -mb-2">
            {master.adiskon_type === 'Simple Discount' && 'Tiap item mendapat diskon (%) langsung saat dijual.'}
            {isQty && (master.adiskon_akumulatif === 'Y'
              ? 'Tier berlaku untuk SEMUA item di list. Qty di atas ambang tetap memakai tier tsb sampai ada tier lebih tinggi (mis. tier 3=25%, 6=35% → beli 3,4,5 dapat 25%; beli 6 ke atas dapat 35%).'
              : 'Tier berlaku untuk SEMUA item di list. Qty beli harus PERSIS sama dengan ambang tier; bila tidak, baris jatuh ke Simple Discount (bila ada).')}
            {isMnM && 'Item Header = pemicu (harus ada di keranjang). Item Lines = yang didiskon. Contoh Buy-1-Get-1: Header diskon 0, Lines diskon 100%.'}
            {isGv && 'Hanya berlaku di tab Gift Voucher POS. Bila nominal GV yang diinput kasir SAMA PERSIS dengan nominal di sini, baris itu otomatis didiskon sesuai nilai yang di-set (persen atau rupiah).'}
          </p>
          {/* Items builder — group toggle */}
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <button type="button" onClick={() => setItemOpen((v) => !v)}
              className="w-full bg-gray-50/70 px-3 py-2 flex items-center justify-between hover:bg-gray-100/70 transition-colors">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                <ChevronDown className={cn('w-3.5 h-3.5 text-gray-400 transition-transform', !itemOpen && '-rotate-90')} />
                Item Diskon
                <span className="ml-1 text-[10px] font-normal text-gray-400">({items.length})</span>
              </span>
              {/* Wrapper ikut di-gate supaya tidak menyisakan slot tombol kosong
                  di sebelah judul group. */}
              {canUpdate && (
                <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <Button variant="outline" size="sm" icon={<Plus className="w-3 h-3" />} onClick={() => { setItemOpen(true); addItem('Header') }}>
                    {isMnM ? 'Header' : 'Item'}
                  </Button>
                  {isMnM && (
                    <Button variant="outline" size="sm" icon={<Plus className="w-3 h-3" />} onClick={() => { setItemOpen(true); addItem('Lines') }}>Lines</Button>
                  )}
                </div>
              )}
            </button>

            {itemOpen && (<div style={{ zoom: '85%' }}>
            {/* Column headers — slot kolom sama persis dengan baris item di bawah */}
            {items.length > 0 && (
              <div className="px-3 py-1.5 flex items-center gap-2 bg-gray-50/40 border-t border-gray-100 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                {isMnM && <span className="w-[52px] shrink-0">Tipe</span>}
                {isGv ? (
                  <>
                    <span className="flex-1 min-w-0">Nominal Gift Voucher</span>
                    <span className="w-[70px] shrink-0 text-center">Tipe</span>
                    <span className="w-[110px] shrink-0 text-right">Nilai Diskon</span>
                  </>
                ) : (
                  <>
                    <span className="w-[110px] shrink-0">Kategori</span>
                    <span className="flex-1 min-w-0">Item</span>
                    {isMnM && <span className="w-[70px] shrink-0 text-right">Qty</span>}
                    {!isQty && <span className="w-[80px] shrink-0 text-right">Diskon %</span>}
                    {isMnM && <span className="w-[150px] shrink-0">Header</span>}
                  </>
                )}
                <span className="w-[24px] shrink-0" />
              </div>
            )}

            <div className="max-h-[320px] overflow-auto divide-y divide-gray-100">
              {items.length === 0 && <div className="py-6 text-center text-[12px] text-gray-400">Belum ada item. Klik “{isMnM ? 'Header' : 'Item'}”.</div>}
              {items.map((it) => (
                <div key={it.uid} className="px-3 py-2 flex items-start gap-2">
                  {/* Tipe: Header/Lines badge (Mix&Match) */}
                  {isMnM && (
                    <span className={`mt-1.5 w-[52px] shrink-0 text-center px-1 py-0.5 rounded text-[10px] font-medium ${it.lines === 'Header' ? 'bg-purple-100 text-purple-700' : 'bg-pink-50 text-pink-600'}`}>
                      {it.lines}
                    </span>
                  )}
                  {/* ── Gift Voucher: tidak pilih produk. Pemicu = NOMINAL GV,
                         nilai diskon bisa persen atau potongan rupiah. ── */}
                  {isGv ? (
                    <>
                      <div className="flex-1 min-w-0">
                        <CurrencyInput value={it.nominal} onCommit={(v) => patchItem(it.uid, { nominal: Math.max(0, v) })}
                          className="h-9 w-full px-2.5 text-[13px] text-right border border-gray-300 rounded outline-none focus:border-brand-400" />
                      </div>
                      <div className="w-[70px] shrink-0">
                        <SmallSelect value={it.disc_mode} onChange={(v) => patchItem(it.uid, { disc_mode: v as DiscMode })} options={DISC_MODE_OPTS} />
                      </div>
                      <div className="w-[110px] shrink-0">
                        {it.disc_mode === 'Rupiah' ? (
                          <CurrencyInput value={it.discount} onCommit={(v) => patchItem(it.uid, { discount: Math.max(0, v) })}
                            className="h-9 w-full px-2.5 text-[13px] text-right border border-gray-300 rounded outline-none focus:border-brand-400" />
                        ) : (
                          <Input type="number" value={String(it.discount)} onChange={(e) => patchItem(it.uid, { discount: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} placeholder="%" />
                        )}
                      </div>
                    </>
                  ) : (<>
                  {/* Kategori (role) */}
                  <div className="w-[110px] shrink-0">
                    <SmallSelect value={it.role} onChange={(v) => { patchItem(it.uid, { role: v as Role, produk: '', produk_nama: '' }); setItemOptsByUid((p) => ({ ...p, [it.uid]: [] })) }} options={ROLE_OPTS.filter(o => o.value !== 'Gift Voucher')} />
                  </div>
                  {/* Item search */}
                  <div className="flex-1 min-w-0">
                    <SelectSearch
                      value={it.produk}
                      options={itemOptsByUid[it.uid] ?? (it.produk ? [{ value: it.produk, label: `${it.produk} — ${it.produk_nama}` }] : [])}
                      onChange={(v) => {
                        const opt = (itemOptsByUid[it.uid] ?? []).find((o) => o.value === v)
                        patchItem(it.uid, { produk: v, produk_nama: opt ? opt.label.split(' — ').slice(1).join(' — ') : it.produk_nama })
                      }}
                      onSearch={(q) => searchItem(it.uid, it.role, q)}
                      placeholder="Cari kode / nama..."
                      searchPlaceholder="Ketik kode / nama item..."
                    />
                  </div>
                  {/* Qty ambang. Quantity Discount: tiap item. Mix&Match: Header (jumlah
                      pemicu) DAN Lines (jumlah item bonus) — dua-duanya harus PAS di POS. */}
                  {isMnM && (
                    <div className="w-[70px] shrink-0">
                      <Input type="number" value={String(it.qty)} onChange={(e) => patchItem(it.uid, { qty: Math.max(1, Number(e.target.value) || 1) })}
                        placeholder="Qty" title={isMnM ? (it.lines === 'Header' ? 'Jumlah item pemicu (harus pas)' : 'Jumlah item bonus (harus pas)') : 'Minimal qty'} />
                    </div>
                  )}
                  {/* Diskon % — Header Mix&Match = pemicu (tak didiskon), slot tetap dipesan. */}
                  {!isQty && <div className="w-[80px] shrink-0 relative">
                    {(isMnM && it.lines === 'Header') ? (
                      <div className="h-9 flex items-center justify-center text-gray-300 text-[11px]" title="Header = pemicu, tidak didiskon">—</div>
                    ) : (
                      <Input type="number" value={String(it.discount)} onChange={(e) => patchItem(it.uid, { discount: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} placeholder="%" />
                    )}
                  </div>}
                  {/* Header link (Lines Mix&Match). Header row: slot kosong agar sejajar. */}
                  {isMnM && (
                    <div className="w-[150px] shrink-0" title="Terhubung ke item Header">
                      {it.lines === 'Lines' ? (
                        <SmallSelect
                          value={it.header_ref != null ? String(it.header_ref) : ''}
                          onChange={(v) => patchItem(it.uid, { header_ref: v ? Number(v) : null })}
                          options={[{ value: '', label: '— Header —' }, ...headerItems.map((h) => ({ value: String(h.uid), label: h.produk || `Header ${h.uid}` }))]}
                        />
                      ) : (
                        <div className="h-9 flex items-center text-gray-300 text-[11px]">(pemicu)</div>
                      )}
                    </div>
                  )}
                  </>)}
                  {/* Slot 24px tetap dipesan agar kolom sejajar dgn header. */}
                  {canUpdate ? (
                    <button type="button" className="mt-1.5 w-[24px] shrink-0 flex items-center justify-center text-gray-400 hover:text-red-500" onClick={() => removeItem(it.uid)} title="Hapus item">
                      <X className="w-4 h-4" />
                    </button>
                  ) : <span className="mt-1.5 w-[24px] shrink-0" />}
                </div>
              ))}
            </div>

            {isMnM && (
              <p className="text-[11px] text-gray-400 flex items-center gap-1 px-3 py-2 border-t border-gray-100">
                <Link2 className="w-3 h-3" /> Hubungkan tiap item <strong>Lines</strong> ke item <strong>Header</strong>-nya lewat kolom “Header”.
              </p>
            )}
            </div>)}
          </div>

          {/* Periode & Cabang Aktif — group toggle. Disembunyikan bila diskon
              di-assign ke Trade Agreement (cabang & periode diatur di TA). */}
          {assignMode !== 'ta' && (
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <button type="button" onClick={() => setCabOpen((v) => !v)}
              className="w-full bg-gray-50/70 px-3 py-2 flex items-center justify-between hover:bg-gray-100/70 transition-colors">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                <ChevronDown className={cn('w-3.5 h-3.5 text-gray-400 transition-transform', !cabOpen && '-rotate-90')} />
                <CalendarClock className="w-3.5 h-3.5 text-teal-600" />
                Periode &amp; Cabang Aktif
                <span className="ml-1 text-[10px] font-normal text-gray-400">({fCabRows.length})</span>
              </span>
              <span className="text-[10px] font-normal text-gray-400">Diskon hanya berlaku di POS pada cabang &amp; periode ini</span>
            </button>

            {cabOpen && (
              <div className="px-3 py-3 flex flex-col gap-3 border-t border-gray-100">
                {!master.adiskon_id && (
                  <p className="text-[11px] text-amber-600 bg-amber-50 rounded px-2 py-1.5">
                    Diskon akan otomatis disimpan lebih dulu saat Anda menambah periode.
                  </p>
                )}
                {/* Seluruh baris input ikut disembunyikan: satu-satunya gunanya
                    adalah menekan "Tambah", jadi tanpa hak Update baris ini mati. */}
                {canUpdate && (
                  <div className="grid grid-cols-4 gap-2 items-end">
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">Cabang</label>
                      <SmallSelect value={fCabang} onChange={setFCabang}
                        options={[{ value: 'ALL', label: 'Semua Cabang' }, ...cabangList.map((c) => ({ value: c.cabang_kode, label: `${c.cabang_kode} — ${c.cabang_nama}` }))]} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">Dari <span className="text-red-500">*</span></label>
                      <DatePicker value={fFrom} onChange={setFFrom} placeholder="dd-mm-yyyy" />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">Sampai <span className="text-red-500">*</span></label>
                      <DatePicker value={fTo} onChange={setFTo} placeholder="dd-mm-yyyy" />
                    </div>
                    <Button variant="primary" size="sm" onClick={handleFormPublish} disabled={fPubSaving || formSaving}>
                      {fPubSaving ? '...' : 'Tambah'}
                    </Button>
                  </div>
                )}

                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="w-full text-[12px]">
                    <thead className="bg-gray-50/70">
                      <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                        <th className="px-3 py-1.5 font-semibold">Cabang</th>
                        <th className="px-3 py-1.5 font-semibold w-[150px]">Dari</th>
                        <th className="px-3 py-1.5 font-semibold w-[150px]">Sampai</th>
                        <th className="px-3 py-1.5 font-semibold w-[55px] text-center">Hari</th>
                        <th className="px-3 py-1.5 font-semibold w-[70px] text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {fCabLoading && <tr><td colSpan={5} className="py-4 text-center text-gray-400">Memuat...</td></tr>}
                      {!fCabLoading && fCabRows.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-gray-400">Belum ada periode/cabang aktif.</td></tr>}
                      {fCabRows.map((c) => {
                        const editing = editCabId === c.adiskonc_id
                        return (
                          <tr key={c.adiskonc_id} className={editing ? 'bg-brand-50/40' : undefined}>
                            <td className="px-3 py-1.5 text-gray-700"><span className="font-mono">{c.adiskonc_cabang}</span>{c.cabang_nama && <span className="text-gray-400"> · {c.cabang_nama}</span>}</td>
                            {editing ? (
                              <>
                                <td className="px-2 py-1.5"><DatePicker value={editFrom} onChange={setEditFrom} placeholder="dd-mm-yyyy" /></td>
                                <td className="px-2 py-1.5"><DatePicker value={editTo} onChange={setEditTo} placeholder="dd-mm-yyyy" /></td>
                                <td className="px-3 py-1.5 text-center tabular-nums text-gray-400">—</td>
                                <td className="px-2 py-1.5">
                                  <div className="flex items-center justify-center gap-1">
                                    <button type="button" disabled={editSaving} className="p-1 text-emerald-600 hover:text-emerald-700 disabled:opacity-50" onClick={saveEditCab} title="Simpan"><Check className="w-3.5 h-3.5" /></button>
                                    <button type="button" disabled={editSaving} className="p-1 text-gray-400 hover:text-gray-600 disabled:opacity-50" onClick={cancelEditCab} title="Batal"><X className="w-3.5 h-3.5" /></button>
                                  </div>
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(c.adiskonc_datefrom)}</td>
                                <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(c.adiskonc_dateto)}</td>
                                <td className="px-3 py-1.5 text-center tabular-nums text-gray-600">{c.lama_hari || '-'}</td>
                                <td className="px-2 py-1.5">
                                  {/* Kolom Aksi tetap dirender (em-dash) supaya lebar
                                      kolom tidak bergeser saat tombolnya disembunyikan. */}
                                  {canUpdate ? (
                                    <div className="flex items-center justify-center gap-1">
                                      <button type="button" className="p-1 text-gray-400 hover:text-brand-600" onClick={() => startEditCab(c)} title="Edit periode"><Pencil className="w-3.5 h-3.5" /></button>
                                      <button type="button" className="p-1 text-gray-400 hover:text-red-500" onClick={() => handleFormDeleteCab(c.adiskonc_id)} title="Hapus"><Trash2 className="w-3.5 h-3.5" /></button>
                                    </div>
                                  ) : <div className="text-center text-gray-300">—</div>}
                                </td>
                              </>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          )}
        </div>
      </Modal>

      {/* ── Publish Cabang & Periode ── */}
      <Modal
        open={pubOpen}
        onClose={() => setPubOpen(false)}
        title={pubRow ? `Publish — [${pubRow.adiskon_no}] ${pubRow.adiskon_name}` : 'Publish'}
        width={620}
        centered
        bodyPadding
        footer={<div className="flex justify-end gap-2 px-5 py-3"><Button variant="ghost" size="sm" onClick={() => setPubOpen(false)}>Tutup</Button></div>}
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          <div className="grid grid-cols-4 gap-2 items-end">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Cabang</label>
              <SmallSelect value={pubCabang} onChange={setPubCabang}
                options={[{ value: 'ALL', label: 'Semua Cabang' }, ...cabangList.map((c) => ({ value: c.cabang_kode, label: `${c.cabang_kode} — ${c.cabang_nama}` }))]} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Dari <span className="text-red-500">*</span></label>
              <DatePicker value={pubFrom} onChange={setPubFrom} placeholder="dd-mm-yyyy" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Sampai <span className="text-red-500">*</span></label>
              <DatePicker value={pubTo} onChange={setPubTo} placeholder="dd-mm-yyyy" />
            </div>
            <Button variant="primary" size="sm" onClick={handlePublish} disabled={pubSaving}>{pubSaving ? '...' : 'Publish'}</Button>
          </div>

          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <table className="w-full text-[12px]">
              <thead className="bg-gray-50/70">
                <tr className="text-left text-gray-600">
                  <th className="px-3 py-1.5 font-medium">Cabang</th>
                  <th className="px-3 py-1.5 font-medium w-[110px]">Dari</th>
                  <th className="px-3 py-1.5 font-medium w-[110px]">Sampai</th>
                  <th className="px-3 py-1.5 font-medium w-[70px] text-center">Hari</th>
                  <th className="px-3 py-1.5 font-medium w-[50px]" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {cabangLoading && <tr><td colSpan={5} className="py-4 text-center text-gray-400">Memuat...</td></tr>}
                {!cabangLoading && cabangRows.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-gray-400">Belum dipublish ke cabang manapun.</td></tr>}
                {cabangRows.map((c) => (
                  <tr key={c.adiskonc_id}>
                    <td className="px-3 py-1.5 text-gray-700"><span className="font-mono">{c.adiskonc_cabang}</span>{c.cabang_nama && <span className="text-gray-400"> · {c.cabang_nama}</span>}</td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(c.adiskonc_datefrom)}</td>
                    <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(c.adiskonc_dateto)}</td>
                    <td className="px-3 py-1.5 text-center tabular-nums text-gray-600">{c.lama_hari || '-'}</td>
                    <td className="px-3 py-1.5 text-center">
                      <button type="button" className="p-1 text-gray-400 hover:text-red-500" onClick={() => deleteCabangRow(c.adiskonc_id)} title="Hapus"><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Diskon"
        message={`Yakin ingin menghapus ${deleteIds.length} diskon? Item & periode cabangnya ikut terhapus.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Diskon"
          refLabel={auditRow.adiskon_no}
          endpoint={`${API.allDiskonAuditTrail}?id=${auditRow.adiskon_id}`}
        />
      )}

      <UserAuditTrailModal open={moduleAuditOpen} onClose={() => setModuleAuditOpen(false)} modul="AllDiskon" />
    </div>
  )
}
