import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Plus, RefreshCw, Check, Link2, FileText, User, History, ChevronDown, Phone, Search, DatabaseBackup, Loader2, Wallet, Download } from 'lucide-react'

import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/context/PermissionContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import BusinessUnitRelationModal from './BusinessUnitRelationModal'
import CatatanCustomerModal from './CatatanCustomerModal'
import HistoryPasienModal from './HistoryPasienModal'
import AddCourtesyModal from './AddCourtesyModal'
import CustomerPickerModal from './CustomerPickerModal'
import AdvSearchModal, { type AdvSearchParams, EMPTY_ADV } from './AdvSearchModal'
import DetailCustomerModal from './DetailCustomerModal'
import AuditTrailModal from '@/components/ui/audit-trail-modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { type Cabang } from '@/components/ui/cabang-select'

interface CabangListResponse { success: boolean; results: Cabang[] }

interface Customer {
  cust_no: string
  cust_nama: string
  cust_hp: string
  cust_no_identitas: string
  cust_tgllahir: string
  cust_alamat: string
  cust_kota: string
  cust_kelamin: string
  bur_custaccount: string
  bur_datecreated?: string
  bur_lasttrans?: string | null
  bur_klasifikasi?: string
  bur_piramida?: string
  cust_title?: string
  cust_panggilan?: string
  cust_jns_identitas?: string
  cust_referensi?: string
  cust_referalmember?: string
  cust_refname?: string | null
  cust_rfmcode?: string
  cust_rfmdesc?: string
  usia_thennow?: string
  has_note?: number
  screening_file?: string
}

interface ApiResponse {
  success: boolean
  total: number
  results: Customer[]
  message?: string
}


const CUSTOMER_FETCH_LIMIT = 2500
const CUSTOMER_FETCH_CONCURRENCY = 6
const COURTESY_LOAD_TOAST_ID = 'courtesy-load-customers'

// Tombol "Sync Live → Dummy" disembunyikan dari toolbar. Handler & dialognya
// sengaja dipertahankan supaya mudah diaktifkan kembali — ubah ke false.
const HIDE_SYNC_LIVE_TO_DUMMY = true

type MinimalCustomer = { cust_no: string; bur_custaccount: string }

interface MinimalApiResponse {
  success: boolean
  total?: number
  results: MinimalCustomer[]
  message?: string
}

const PAGE_PATH = '/contacts/customers'

export default function CustomersPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { canDo } = usePermissions()
  const canCreate = canDo(PAGE_PATH, 'C')
  const canAddToCourtesy = canDo('/followup/courtesy', 'C')

  const [data, setData] = useState<Customer[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(16)
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  // Filter cabang (lokal, tidak mengubah session)
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen] = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  // Ref untuk container tabel — dipakai untuk menghitung dynamic page limit
  const tableContainerRef = useRef<HTMLDivElement>(null)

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

  // Context menu state
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: Customer } | null>(null)

  // Business Unit Relation modal
  const [burModal, setBurModal] = useState<{ open: boolean; custNo: string; custNama: string }>({
    open: false, custNo: '', custNama: '',
  })

  // Catatan Customer modal
  const [noteModal, setNoteModal] = useState<{ open: boolean; custNo: string; custNama: string }>({
    open: false, custNo: '', custNama: '',
  })

  // History Pasien modal
  const [historyModal, setHistoryModal] = useState<{ open: boolean; custNo: string; custNama: string; custHp: string }>({
    open: false, custNo: '', custNama: '', custHp: '',
  })

  // Add to Courtesy modal
  const [courtesyModal, setCourtesyModal] = useState(false)
  const [courtesyCustomers, setCourtesyCustomers] = useState<MinimalCustomer[]>([])
  const [loadingCourtesy, setLoadingCourtesy] = useState(false)
  const [addToOpen, setAddToOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const addToRef = useRef<HTMLButtonElement>(null)

  // Sort state — diteruskan ke server (sort_field/sort_dir), DataTable dipakai
  // externallySorted sehingga tidak sort ulang in-memory (lihat fetchData & JSX DataTable)
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>({ field: 'cust_no', dir: 'desc' })

  // Advanced search
  const [advSearchOpen, setAdvSearchOpen] = useState(false)
  const [advParams, setAdvParams] = useState<AdvSearchParams>(EMPTY_ADV)

  // Detail Customer modal
  const [detailModal, setDetailModal] = useState<{ open: boolean; custNo: string; custNama: string }>({
    open: false, custNo: '', custNama: '',
  })

  // Audit Trail modal
  const [auditModal, setAuditModal] = useState<{ open: boolean; custNo: string; custAccount: string; custNama: string }>({
    open: false, custNo: '', custAccount: '', custNama: '',
  })

  // Sync Live → Dummy (endpoint eksternal, hanya berfungsi di server)
  const [syncConfirmOpen, setSyncConfirmOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)

  // Initial cabang & selectedCabang dari session user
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
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) {
        setCabangOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  // Close addTo dropdown on outside click — use mousedown with delay so
  // dropdown's own onMouseDown(stopPropagation) fires first
  useEffect(() => {
    if (!addToOpen) return
    function handler() { setAddToOpen(false) }
    // Defer so the button's own toggle click doesn't immediately close it
    const tid = setTimeout(() => document.addEventListener('mousedown', handler), 0)
    return () => { clearTimeout(tid); document.removeEventListener('mousedown', handler) }
  }, [addToOpen])

  // Close context menu on outside click / scroll / escape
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

  function handleRowContextMenu(e: React.MouseEvent, row: Customer) {
    e.preventDefault()
    // Clamp posisi agar menu tetap di viewport
    const menuW = 240
    const menuH = 168
    const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
    const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
    setCtxMenu({ x, y, row })
  }

  function handleMenuAction(action: string, row: Customer) {
    setCtxMenu(null)
    switch (action) {
      case 'check_bu':
        setBurModal({ open: true, custNo: row.cust_no, custNama: row.cust_nama })
        break
      case 'note':
        setNoteModal({ open: true, custNo: row.cust_no, custNama: row.cust_nama })
        break
      case 'history':
        setHistoryModal({ open: true, custNo: row.cust_no, custNama: row.cust_nama, custHp: row.cust_hp ?? '' })
        break
      case 'detail':
        setDetailModal({ open: true, custNo: row.cust_no, custNama: row.cust_nama })
        break
      case 'audit_trail':
        setAuditModal({ open: true, custNo: row.cust_no, custAccount: row.bur_custaccount ?? '', custNama: row.cust_nama })
        break
      case 'transactions':
        navigate(
          `/contacts/customers/transactions?cust_no=${encodeURIComponent(row.cust_no)}` +
          `&acc=${encodeURIComponent(row.bur_custaccount ?? '')}&nama=${encodeURIComponent(row.cust_nama)}` +
          `&cabang=${encodeURIComponent(selectedCabang)}`
        )
        break
    }
  }

  const fetchData = useCallback(async (
    pg: number, q: string, cabangkode: string, lim: number,
    adv?: AdvSearchParams,
    srt?: { field: string; dir: SortDir } | null,
  ) => {
    if (!cabangkode) return
    setLoading(true)
    setError(null)
    try {
      const start = (pg - 1) * lim
      const body: Record<string, string> = {
        cabangkode,
        start: String(start),
        limit: String(lim),
      }
      if (q) body.query = q

      if (adv) {
        const keys = Object.keys(adv) as (keyof AdvSearchParams)[]
        for (const k of keys) {
          const v = adv[k]
          if (v) body[k] = v
        }
      }

      // Sorting dilakukan di server — kalau hanya di client, halaman ke-2 dst.
      // akan mengurutkan ulang baris halaman itu saja, bukan seluruh data.
      if (srt) {
        body.sort_field = srt.field
        body.sort_dir = srt.dir ?? 'asc'
      }

      const res = await apiFetch<ApiResponse>(API.customerList, {
        method: 'POST',
        body: toFormBody(body),
      })
      if (!res.success) {
        setError(res.message ?? 'Gagal memuat data dari server.')
        setData([])
        setTotal(0)
      } else {
        setData(res.results ?? [])
        setTotal(res.total ?? 0)
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'
      setError(`Gagal memuat data: ${msg}`)
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchAllCustomersMinimal = useCallback(async (
    q: string,
    cabangkode: string,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<MinimalCustomer[]> => {
    if (!cabangkode) return []

    const makeBody = (start: number, lim: number, withTotal = false) => {
      const body: Record<string, string> = {
        cabangkode,
        start: String(start),
        limit: String(lim),
      }
      if (q) body.query = q
      if (withTotal) body.with_total = '1'
      return body
    }

    // First request: also returns total so we can plan parallel chunks.
    const first = await apiFetch<MinimalApiResponse>(API.customerListMinimal, {
      method: 'POST',
      body: toFormBody(makeBody(0, CUSTOMER_FETCH_LIMIT, true)),
    })

    if (!first.success) throw new Error(first.message ?? 'Gagal memuat data customer')

    const all = [...(first.results ?? [])]
    const targetTotal = first.total ?? all.length
    onProgress?.(all.length, targetTotal)
    if (all.length === 0 || all.length >= targetTotal) return all.slice(0, targetTotal)

    const chunkStep = CUSTOMER_FETCH_LIMIT
    const starts: number[] = []
    for (let start = all.length; start < targetTotal; start += chunkStep) {
      starts.push(start)
    }

    let cursor = 0
    let loaded = all.length
    const workers = Array.from(
      { length: Math.min(CUSTOMER_FETCH_CONCURRENCY, starts.length) },
      async () => {
        const chunks: MinimalCustomer[] = []
        while (cursor < starts.length) {
          const start = starts[cursor++]
          const res = await apiFetch<MinimalApiResponse>(API.customerListMinimal, {
            method: 'POST',
            body: toFormBody(makeBody(start, chunkStep)),
          })
          if (!res.success) throw new Error(res.message ?? 'Gagal memuat data customer')
          const rows = res.results ?? []
          chunks.push(...rows)
          loaded += rows.length
          onProgress?.(Math.min(loaded, targetTotal), targetTotal)
        }
        return chunks
      }
    )

    const chunkResults = await Promise.all(workers)
    for (const rows of chunkResults) all.push(...rows)

    return all.slice(0, targetTotal)
  }, [])

  // Export ke Excel — file .xls berisi tabel HTML (format lama Excel mengenali
  // <table> sbg worksheet, TIDAK perlu library SheetJS/xlsx tambahan), dipilih
  // alih-alih .xlsx/.csv supaya tetap bisa dibuka Office versi lama. Header &
  // tipe data kolom mengikuti persis kolom grid (angka tetap dikenali Excel
  // sbg angka lewat mso-number-format, bukan teks seperti hasil CSV).
  //
  // Body request PERSIS sama dgn fetchData() (search biasa MAUPUN advanced
  // search aktif) — backend (PublicFunction::customerListAccountExport())
  // memakai filter WHERE yang identik dgn grid (buildCustomerListFilter()),
  // jadi yang diekspor SELALU hasil pencarian yang sedang aktif di layar,
  // bukan seluruh data customer.
  async function runExport() {
    if (!selectedCabang) return
    setExporting(true)
    try {
      const body: Record<string, string> = { cabangkode: selectedCabang }
      if (search) body.query = search
      const keys = Object.keys(advParams) as (keyof AdvSearchParams)[]
      for (const k of keys) {
        const v = advParams[k]
        if (v) body[k] = v
      }

      const res = await apiFetch<{ success: boolean; results: Record<string, unknown>[]; total: number; truncated: boolean; message?: string }>(
        API.customerListExport,
        { method: 'POST', body: toFormBody(body) })
      if (!res.success || !res.results?.length) { toast.error(res.message ?? 'Tidak ada data untuk diekspor.'); return }

      // kolom: [key, header, tipe] — tipe menentukan format & alignment sel di Excel.
      const kolom: [string, string, 'text' | 'number' | 'date'][] = [
        ['bur_custaccount', 'Account', 'text'], ['cust_no', 'Party ID', 'text'],
        ['cust_title', 'Title', 'text'], ['cust_nama', 'Full Name', 'text'], ['cust_kelamin', 'L/P', 'text'],
        ['usia_thennow', 'Age', 'number'], ['cust_alamat', 'Alamat', 'text'], ['cust_kota', 'Kota', 'text'],
        ['cust_hp', 'Phone', 'text'], ['cust_jns_identitas', 'ID Type', 'text'], ['cust_no_identitas', 'ID Number', 'text'],
        ['cust_tgllahir', 'Tgl Lahir', 'date'], ['bur_lasttrans', 'Last Trans', 'date'],
        ['cust_referensi', 'Referensi', 'text'], ['cust_refname', 'Referal', 'text'],
        ['bur_klasifikasi', 'Klasifikasi', 'text'], ['bur_piramida', 'Piramida', 'text'],
        ['bur_datecreated', 'Released', 'date'],
      ]
      const escHtml = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v)
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      }
      // Angka & tanggal ditandai mso-number-format spy Excel tidak menyimpannya
      // sbg teks (angka rata kiri / tanggal tak bisa diurut) — Phone/ID Number
      // SENGAJA tetap 'text' walau berupa digit (leading zero harus tidak hilang).
      const tdAttr = (tipe: 'text' | 'number' | 'date') =>
        tipe === 'number' ? ' style="mso-number-format:General" align="right"'
        : tipe === 'date' ? ' style="mso-number-format:\\@"'
        : ' style="mso-number-format:\\@"'
      const theadHtml = `<tr>${kolom.map(([, h]) => `<th>${escHtml(h)}</th>`).join('')}</tr>`
      const rowsHtml = res.results.map(r =>
        `<tr>${kolom.map(([key, , tipe]) => `<td${tdAttr(tipe)}>${escHtml(r[key])}</td>`).join('')}</tr>`
      ).join('')
      const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8">
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>
<x:Name>Customers</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
<style>td,th{mso-number-format:\\@;} th{font-weight:bold;background:#f0f0f0;}</style>
</head><body><table border="1">${theadHtml}${rowsHtml}</table></body></html>`

      const blob = new Blob([html], { type: 'application/vnd.ms-excel' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `customers_${new Date().toISOString().slice(0, 10)}.xls`
      a.click()
      URL.revokeObjectURL(url)

      toast.success(`${res.total} baris diekspor.${res.truncated ? ' Dibatasi 10.000 baris pertama — persempit pencarian untuk data lengkap.' : ''}`)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengekspor.')
    } finally { setExporting(false) }
  }

  useEffect(() => {
    if (selectedCabang) fetchData(page, search, selectedCabang, limit, advParams, sort)
  }, [fetchData, page, search, selectedCabang, limit, advParams, sort])

  function handleSearch() {
    setSearch(searchInput)
    setPage(1)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter') handleSearch()
  }

  function handleReset() {
    setSearchInput('')
    setSearch('')
    setAdvParams(EMPTY_ADV)
    setPage(1)
  }

  function handleSelectCabang(c: Cabang) {
    setSelectedCabang(c.cabang_kode)
    setCabangOpen(false)
    setPage(1)
  }

  /**
   * Jalankan sync Live → Dummy (customer + business_unit_relation).
   * Endpoint berada di host terpisah dan hanya dapat dijangkau dari server —
   * dari localhost request akan gagal, karena itu ada konfirmasi lebih dulu.
   */
  async function handleRunSync() {
    setSyncConfirmOpen(false)
    setSyncing(true)
    try {
      const res = await fetch(API.syncLiveToDummy, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': import.meta.env.VITE_SYNC_API_KEY ?? '',
        },
        body: JSON.stringify({ limit: 500 }),
      })

      if (!res.ok) throw new Error(`HTTP ${res.status}`)

      const data = await res.json() as {
        success: boolean
        msg?: string
        total_inserted?: number
        total_remaining?: number
      }

      if (data.success) {
        toast.success(data.msg ?? 'Sync selesai.')
        fetchData(page, search, selectedCabang, limit, advParams, sort)
      } else {
        toast.error(data.msg ?? 'Sync gagal.')
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      toast.error(`Gagal menjalankan sync: ${msg}. Pastikan dijalankan dari server.`)
    } finally {
      setSyncing(false)
    }
  }

  async function handleOpenCourtesyModal() {
    setAddToOpen(false)
    setLoadingCourtesy(true)
    setError(null)

    const work = fetchAllCustomersMinimal(search, selectedCabang, (loaded, total) => {
      toast.loading(
        total > 0
          ? `Memuat customer... ${loaded.toLocaleString('id-ID')} / ${total.toLocaleString('id-ID')}`
          : 'Memuat customer untuk Courtesy Call...',
        { id: COURTESY_LOAD_TOAST_ID },
      )
    })

    try {
      const rows = await work
      // Loading toast dismissed begitu data siap — modal langsung muncul,
      // jadi tidak perlu success toast tambahan.
      toast.dismiss(COURTESY_LOAD_TOAST_ID)
      setCourtesyCustomers(rows)
      setCourtesyModal(true)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Tidak dapat memuat semua customer'
      toast.error(`Gagal memuat customer: ${msg}`, { id: COURTESY_LOAD_TOAST_ID, duration: 4000 })
      setError(`Gagal memuat semua customer untuk Courtesy Call: ${msg}`)
    } finally {
      setLoadingCourtesy(false)
    }
  }

  const selectedCabangNama = cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama
    || user?.user_cabangnama
    || '—'

  // Cluster dot: kuning kalau ada note, abu-abu kalau tidak
  const clusterDot = (hasNote?: number) =>
    hasNote && hasNote > 0 ? 'bg-yellow-400' : 'bg-gray-300'


  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">

      {/* Page header */}
      <PageHeader
        breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Customers' }]}
        title="Customers"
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
                      onClick={() => handleSelectCabang(c)}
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

      {/* Toolbar */}
      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button
            size="sm"
            icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
            onClick={() => setPickerOpen(true)}
            style={{ zoom: '90%' }}
          >
            New Customers
          </Button>
        )}

        <ToolbarDivider />

        <ToolbarSearch
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Cari data..."
        />

        <ToolbarGhostButton
          icon={<Search className="w-3.5 h-3.5 text-gray-500" />}
          onClick={() => setAdvSearchOpen(true)}
        >
          <span className="hidden sm:inline">Adv Search</span>
        </ToolbarGhostButton>

        <ToolbarGhostButton
          icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}
          onClick={handleReset}
        >
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>

        <ToolbarGhostButton
          icon={<Download className="w-3.5 h-3.5 text-emerald-600" />}
          onClick={runExport}
          disabled={exporting || !selectedCabang}
          title="Export ke Excel (.xls) sesuai pencarian aktif (search / Adv Search)"
        >
          <span className="hidden sm:inline">{exporting ? 'Mengekspor...' : 'Export Excel'}</span>
        </ToolbarGhostButton>

        {!HIDE_SYNC_LIVE_TO_DUMMY && canCreate && (
          <>
            <ToolbarDivider />
            <ToolbarGhostButton
              icon={<DatabaseBackup className="w-3.5 h-3.5 text-emerald-600" />}
              onClick={() => setSyncConfirmOpen(true)}
              disabled={syncing}
            >
              <span className="hidden sm:inline">Sync Live → Dummy</span>
            </ToolbarGhostButton>
          </>
        )}

        {canAddToCourtesy && (
          <>
            <ToolbarDivider />
            <div className="relative flex-shrink-0">
              <ToolbarGhostButton
                ref={addToRef}
                icon={
                  <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 flex-shrink-0" fill="none">
                    <path d="M1.5 4.5C1.5 3.67 2.17 3 3 3h3l1.5 1.5H13c.83 0 1.5.67 1.5 1.5v6c0 .83-.67 1.5-1.5 1.5H3c-.83 0-1.5-.67-1.5-1.5v-7.5z" fill="#c08850" stroke="#8b5e3c" strokeWidth="0.8"/>
                  </svg>
                }
                onClick={() => setAddToOpen((v) => !v)}
              >
                <span className="hidden sm:inline">Add to</span>
                <ChevronDown className={cn('w-3 h-3 text-gray-400 transition-transform duration-150', addToOpen && 'rotate-180')} />
              </ToolbarGhostButton>
              {addToOpen && (() => {
                const rect = addToRef.current?.getBoundingClientRect()
                const zoom = 1.08
                const top = (rect?.bottom ?? 0) + 4
                const left = (rect?.left ?? 0)
                return (
                  <div
                    onMouseDown={(e) => e.stopPropagation()}
                    style={{ position: 'fixed', top: top / zoom, left: left / zoom, zoom }}
                    className="w-[200px] bg-white border border-gray-200 rounded-xl shadow-theme-lg py-1 z-[9999]"
                  >
                    <button
                      onMouseDown={(e) => { e.stopPropagation(); setAddToOpen(false); handleOpenCourtesyModal() }}
                      disabled={loadingCourtesy}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-theme-sm text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left disabled:opacity-50"
                    >
                      <Phone className="w-4 h-4 text-green-500 flex-shrink-0" />
                      {loadingCourtesy ? 'Memuat...' : 'Add to Courtesy Call'}
                    </button>
                  </div>
                )
              })()}
            </div>
          </>
        )}
      </Toolbar>

      {/* Table */}
      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<Customer>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.cust_no}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          onRowContextMenu={handleRowContextMenu}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.cust_no === r.cust_no ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : undefined}
          columns={[
            { key: 'bur_custaccount', header: 'Account', sortable: true, cell: (r) => r.bur_custaccount || '-' },
            { key: 'cust_no', header: 'Party ID', sortable: true, cell: (r) => r.cust_no || '-' },
            { key: 'cluster', header: 'Cluster', align: 'center', cell: (r) => (
              <span className={cn('inline-block w-2.5 h-2.5 rounded-full', clusterDot(r.has_note))} />
            )},
            { key: 'screening_file', header: 'Doc', align: 'center', cell: (r) => r.screening_file ? (
              <button
                type="button"
                title="Buka Patient Screening Form"
                onClick={() => window.open(`${API.serveScreeningPdf}?file=${encodeURIComponent(r.screening_file!)}`, '_blank')}
                className="inline-flex items-center justify-center text-blue-500 hover:text-blue-700 transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
              </button>
            ) : <span className="text-gray-300">-</span> },
            { key: 'cust_title', header: 'Title', sortable: true, cell: (r) => r.cust_title || '-' },
            { key: 'cust_nama', header: 'Full Name', sortable: true, cell: (r) => (
              <span className={cn(r.has_note && r.has_note > 0 ? 'font-semibold' : '')}>
                {r.cust_nama || '-'}
              </span>
            )},
            { key: 'cust_kelamin', header: 'L/P', sortable: true, cell: (r) => r.cust_kelamin || '-' },
            { key: 'usia_thennow', header: 'Age', cell: (r) => r.usia_thennow || '-' },
            { key: 'cust_alamat', header: 'Alamat', sortable: true, nowrap: false, className: 'max-w-[160px] truncate', cell: (r) => (
              <span title={r.cust_alamat}>{r.cust_alamat || '-'}</span>
            )},
            { key: 'cust_hp', header: 'Phone', sortable: true, cell: (r) => r.cust_hp || '-' },
            { key: 'cust_jns_identitas', header: 'ID Type', sortable: true, cell: (r) => r.cust_jns_identitas || '-' },
            { key: 'cust_no_identitas', header: 'ID Number', sortable: true, cell: (r) => r.cust_no_identitas || '-' },
            { key: 'cust_tgllahir', header: 'Tgl Lahir', sortable: true, cell: (r) => formatDate(r.cust_tgllahir) },
            { key: 'bur_lasttrans', header: 'Last Trans', sortable: true, cell: (r) => formatDate(r.bur_lasttrans) },
            { key: 'cust_referensi', header: 'Referensi', sortable: true, cell: (r) => r.cust_referensi || '-' },
            { key: 'cust_refname', header: 'Referal', sortable: true, cell: (r) => r.cust_refname || '-' },
            { key: 'bur_klasifikasi', header: 'Klasifikasi', sortable: true, cell: (r) => r.bur_klasifikasi || '-' },
            { key: 'bur_piramida', header: 'Piramida', sortable: true, cell: (r) => r.bur_piramida || '-' },
            { key: 'bur_datecreated', header: 'Released', sortable: true, cell: (r) => formatDate(r.bur_datecreated) },
          ]}
        />
      </div>

      {/* Footer pagination — pakai komponen reusable */}
      <Pagination
        page={page}
        total={total}
        limit={limit}
        loading={loading}
        onPageChange={setPage}
        onRefresh={() => fetchData(page, search, selectedCabang, limit, advParams, sort)}
      />

      {/* Context menu */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[260px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700" 
          >
            <div className="px-3 py-2 border-b border-gray-100 mb-1">
              <p className="text-[12px] font-semibold text-gray-800 truncate">{ctxMenu.row.cust_no} — {ctxMenu.row.cust_nama}</p>
            </div>
            <button
              onClick={() => handleMenuAction('check_bu', ctxMenu.row)}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left"
            >
              <Link2 className="w-4 h-4 text-amber-600 flex-shrink-0" />
              <span>Check Business Unit Relation</span>
            </button>
            {/* Menu SELALU tampil — daftar catatan boleh dibaca. Yang dibatasi hak C
                adalah tombol "Simpan Catatan" di dalam modalnya. */}
            <button
              onClick={() => handleMenuAction('note', ctxMenu.row)}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left"
            >
              <FileText className="w-4 h-4 text-yellow-500 flex-shrink-0" />
              <span>Catatan Customer</span>
            </button>
            <button
              onClick={() => handleMenuAction('detail', ctxMenu.row)}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left"
            >
              <User className="w-4 h-4 text-blue-500 flex-shrink-0" />
              <span>Detail Customer</span>
            </button>
            <div className="h-px bg-gray-200 my-1" />
            <button
              onClick={() => handleMenuAction('history', ctxMenu.row)}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left font-medium"
            >
              <History className="w-4 h-4 text-brand-600 flex-shrink-0" />
              <span>History Pasien</span>
            </button>
            <button
              onClick={() => handleMenuAction('audit_trail', ctxMenu.row)}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left"
            >
              <History className="w-4 h-4 text-purple-500 flex-shrink-0" />
              <span>Audit Trail</span>
            </button>
            <button
              onClick={() => handleMenuAction('transactions', ctxMenu.row)}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-brand-50 hover:text-brand-700 transition-colors text-left"
            >
              <Wallet className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>Transactions</span>
            </button>
          </div>
        </>
      )}

      {/* Business Unit Relation modal */}
      <BusinessUnitRelationModal
        open={burModal.open}
        custNo={burModal.custNo}
        custNama={burModal.custNama}
        onClose={() => setBurModal((m) => ({ ...m, open: false }))}
      />

      {/* Catatan Customer modal */}
      <CatatanCustomerModal
        open={noteModal.open}
        custNo={noteModal.custNo}
        custNama={noteModal.custNama}
        onClose={() => setNoteModal((m) => ({ ...m, open: false }))}
        onSaved={() => fetchData(page, search, selectedCabang, limit, advParams, sort)}
      />

      {/* History Pasien modal */}
      <HistoryPasienModal
        open={historyModal.open}
        custNo={historyModal.custNo}
        custNama={historyModal.custNama}
        custHp={historyModal.custHp}
        onClose={() => setHistoryModal((m) => ({ ...m, open: false }))}
      />

      {/* Add to Courtesy Call modal */}
      <AddCourtesyModal
        open={courtesyModal}
        onClose={() => setCourtesyModal(false)}
        cabang={selectedCabang}
        customers={courtesyCustomers}
        onSaved={() => fetchData(page, search, selectedCabang, limit, advParams, sort)}
      />

      <CustomerPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        cabangkode={selectedCabang}
        onSelect={() => {}}
      />

      <DetailCustomerModal
        open={detailModal.open}
        custNo={detailModal.custNo}
        custNama={detailModal.custNama}
        cabangkode={selectedCabang}
        onClose={() => setDetailModal((m) => ({ ...m, open: false }))}
      />

      <AuditTrailModal
        open={auditModal.open}
        onClose={() => setAuditModal((m) => ({ ...m, open: false }))}
        refLabel={`${auditModal.custNo}${auditModal.custAccount ? ` · ${auditModal.custAccount}` : ''} — ${auditModal.custNama}`}
        endpoint={`${API.customerAuditTrail}?cust_no=${encodeURIComponent(auditModal.custNo)}&cust_account=${encodeURIComponent(auditModal.custAccount)}`}
      />

      <AdvSearchModal
        open={advSearchOpen}
        onClose={() => setAdvSearchOpen(false)}
        initialParams={advParams}
        onSearch={(params) => {
          setAdvParams(params)
          setSearch('')
          setSearchInput('')
          setPage(1)
        }}
      />

      {/* Konfirmasi sebelum sync — endpoint hanya dapat dijangkau dari server */}
      <ConfirmDialog
        open={syncConfirmOpen}
        onClose={() => setSyncConfirmOpen(false)}
        onConfirm={handleRunSync}
        title="Jalankan Sync Live → Dummy?"
        confirmText="Ya, jalankan"
        message={
          <div className="flex flex-col gap-2.5">
            <p className="font-semibold text-warning-600">
              Proses ini hanya berjalan di Server.
            </p>
            <p>
              Bila dijalankan dari komputer lokal, koneksi ke endpoint sync tidak
              tersedia dan proses akan gagal.
            </p>
            <p>
              Data <strong>customer</strong> dan <strong>business_unit_relation</strong> yang
              belum ada di database dummy akan disalin dari database live.
              Data yang sudah ada dilewati.
            </p>
          </div>
        }
      />

      {/* Loading overlay selama sync berjalan */}
      {syncing && (
        <div className="fixed inset-0 z-[100020] flex items-center justify-center bg-gray-900/50">
          <div className="flex flex-col items-center gap-3 rounded-xl bg-white px-8 py-6 shadow-theme-lg">
            <Loader2 className="w-7 h-7 text-brand-500 animate-spin" />
            <p className="text-[14px] font-semibold text-gray-800">Menjalankan sync…</p>
            <p className="text-[12px] text-gray-500">Mohon tunggu, jangan tutup halaman ini.</p>
          </div>
        </div>
      )}
    </div>
  )
}
