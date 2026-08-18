import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, RefreshCw, Search, Trash2, Pencil, X, ChevronDown, ChevronRight, Ticket, Layers, Clock, MapPin, User } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/date'
import DataTable, { type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE, calcPageLimit } from '@/components/ui/data-table'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button, DeleteButton } from '@/components/ui/button'
import { usePermissions } from '@/context/PermissionContext'
import Modal from '@/components/ui/modal'
import { Input, CurrencyInput } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import { SelectSearch } from '@/components/ui/select-search'
import { DatePicker } from '@/components/ui/date-picker'
import { useAllCabangList } from '@/components/ui/cabang-select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal, { AuditIconButton } from '@/components/ui/audit-trail-modal'
import { useAuth } from '@/context/AuthContext'

// ── Types ────────────────────────────────────────────────────────────────────

// Tipe voucher — SEKARANG per-line (bukan per-header): satu voucher header bisa
// punya campuran serial Nominal dan Diskon Persen sekaligus.
type VclTipe = 'Nominal' | 'Diskon Persen'
type VchStatus = 'Aktif' | 'Tidak Aktif'
type VchBeban = 'Operasional' | 'Lainnya'
type VclStatus = 'Belum Terbit' | 'Aktif' | 'Redeemed' | 'Expired' | 'Void'

interface VoucherRow {
  vch_id:          string
  vch_no:          string
  vch_nama:        string
  /** CSV kode cabang tempat redeem diizinkan (dari list()); kosong/null = tidak dibatasi. */
  cabang_list:     string | null
  vch_keterangan:  string | null
  vch_status:      VchStatus
  vch_beban:       VchBeban
  /** Kode COA — hanya relevan/terisi bila vch_beban = 'Lainnya'. */
  vch_beban_akun:  string | null
  beban_akun_nama: string | null
  vch_createdby:   string | null
  vch_datecreated: string | null
  vch_updateby:    string | null
  vch_dateupdate:  string | null
  line_count:      string
  line_aktif:      string
  line_redeemed:   string
}

interface VoucherLine {
  vcl_id:          string
  vcl_master:      string
  vcl_serial:      string
  vcl_tipe:        VclTipe
  vcl_tgl_terbit:  string | null
  vcl_tgl_expired: string | null
  vcl_nominal:     string
  vcl_status:      VclStatus
  vcl_redeem_date: string | null
}

// Baris form line — string kosong dulu dipakai untuk field angka/tanggal biar input enak diketik.
interface LineForm {
  uid:             number
  vcl_id:          string | null
  vcl_serial:      string
  vcl_tipe:        VclTipe
  vcl_tgl_terbit:  string
  vcl_tgl_expired: string
  vcl_nominal:     number
  vcl_status:      VclStatus
  vcl_redeem_date: string
}

interface ApiListResponse { success: boolean; total: number; results: VoucherRow[] }
interface CabangDetailRow { vc_cabang: string; cabang_nama: string | null }
interface ApiDetailResponse {
  success: boolean
  master: Omit<VoucherRow, 'cabang_list' | 'line_count' | 'line_aktif' | 'line_redeemed'> & { cabang_list: string[] }
  cabang: CabangDetailRow[]
  lines: VoucherLine[]
}
interface RedeemHistoryRow {
  vrh_id:          string
  vrh_serial:      string
  vrh_redeem_date: string
  vrh_redeemed_by: string | null
  vrh_cabang:      string | null
  cabang_nama:     string | null
  vrh_keterangan:  string | null
}

const TIPE_OPTS = [
  { value: 'Nominal',       label: 'Nominal (Rp)' },
  { value: 'Diskon Persen', label: 'Diskon Persen (%)' },
]
const STATUS_HEADER_OPTS = [
  { value: 'Aktif',        label: 'Aktif' },
  { value: 'Tidak Aktif',  label: 'Tidak Aktif' },
]
const BEBAN_OPTS = [
  { value: 'Operasional', label: 'Operasional' },
  { value: 'Lainnya',     label: 'Lainnya' },
]
const STATUS_LINE_OPTS = [
  { value: 'Belum Terbit', label: 'Belum Terbit' },
  { value: 'Aktif',        label: 'Aktif' },
  { value: 'Redeemed',     label: 'Redeemed' },
  { value: 'Expired',      label: 'Expired' },
  { value: 'Void',         label: 'Void' },
]

const tipeBadge: Record<VclTipe, string> = {
  'Nominal':       'bg-blue-50 text-blue-700',
  'Diskon Persen': 'bg-purple-50 text-purple-700',
}
const statusHeaderBadge: Record<VchStatus, string> = {
  'Aktif':       'bg-green-100 text-green-700',
  'Tidak Aktif': 'bg-gray-100 text-gray-500',
}
const statusLineBadge: Record<VclStatus, string> = {
  'Belum Terbit': 'bg-gray-100 text-gray-500',
  'Aktif':        'bg-green-100 text-green-700',
  'Redeemed':     'bg-blue-100 text-blue-700',
  'Expired':      'bg-amber-100 text-amber-700',
  'Void':         'bg-red-100 text-red-700',
}

function formatRupiah(n: number | string): string {
  return Number(n || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 })
}

let uidSeq = 1
const newLine = (over: Partial<LineForm> = {}): LineForm => ({
  uid: uidSeq++, vcl_id: null, vcl_serial: '', vcl_tipe: 'Nominal', vcl_tgl_terbit: '', vcl_tgl_expired: '',
  vcl_nominal: 0, vcl_status: 'Aktif', vcl_redeem_date: '', ...over,
})

const EMPTY_MASTER = {
  vch_id: '', vch_nama: '',
  vch_keterangan: '', vch_status: 'Aktif' as VchStatus,
  vch_beban: 'Operasional' as VchBeban,
  /** Kode COA — hanya wajib & terpakai bila vch_beban = 'Lainnya'. */
  vch_beban_akun: '',
  /** Kode cabang tempat redeem diizinkan. Array kosong = tidak dibatasi (semua cabang). */
  cabangSelected: [] as string[],
}

// Path halaman ini — acuan cek privilege (RCUDS) dari permission user group.
const PAGE_PATH = '/finance/vouchers'

export default function VouchersPage() {
  // Cabang aktif user login — dipakai sebagai "cabang tempat redeem terjadi" saat
  // menyimpan transisi status ke Redeemed.
  const { user } = useAuth()
  // Hak akses per aksi: R saja → hanya bisa melihat, tombol New/Hapus/Edit
  // disembunyikan. Sebelumnya halaman ini tidak mengecek privilege sama sekali.
  const { canDo } = usePermissions()
  const canCreate = canDo(PAGE_PATH, 'C')
  const canUpdate = canDo(PAGE_PATH, 'U')
  const canDelete = canDo(PAGE_PATH, 'D')

  const [data, setData]   = useState<VoucherRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage]   = useState(1)
  const [limit, setLimit] = useState(16)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch]           = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)

  // Daftar LENGKAP semua cabang (bukan hanya cabang milik role user) — dipakai untuk
  // checkbox "Cabang Tempat Redeem" di form voucher, karena admin/staff perlu bisa
  // mengizinkan voucher di-redeem di cabang manapun, bukan cuma cabangnya sendiri.
  // (Tidak ada lagi filter cabang di PageHeader — list() menampilkan semua voucher.)
  const { cabangList: allCabangList } = useAllCabangList()

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: VoucherRow } | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [expandLines, setExpandLines] = useState<Record<string, VoucherLine[]>>({})
  const [expandLoading, setExpandLoading] = useState<Set<string>>(new Set())

  // Form
  const [formOpen, setFormOpen]     = useState(false)
  const [master, setMaster]         = useState(EMPTY_MASTER)
  // Hak untuk MENGUBAH isi form/serial: voucher baru butuh C, voucher lama
  // butuh U. Dipakai bersama oleh tombol Simpan dan serial builder.
  const canEditForm = master.vch_id ? canUpdate : canCreate
  const [lines, setLines]           = useState<LineForm[]>([])
  const [formSaving, setFormSaving] = useState(false)
  const [genSerialLoading, setGenSerialLoading] = useState(false)
  // COA (akun) search — async options untuk field Akun Beban (hanya saat vch_beban = 'Lainnya')
  const [akunOpts, setAkunOpts] = useState<{ value: string; label: string }[]>([])

  // Bulk generate serial
  const [bulkOpen, setBulkOpen]         = useState(false)
  const [bulkTipe, setBulkTipe]         = useState<VclTipe>('Nominal')
  const [bulkTerbit, setBulkTerbit]     = useState('')
  const [bulkExpired, setBulkExpired]   = useState('')
  const [bulkNominal, setBulkNominal]   = useState(0)
  const [bulkJumlah, setBulkJumlah]     = useState(10)
  const [bulkGenerating, setBulkGenerating] = useState(false)

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteIds, setDeleteIds]         = useState<string[]>([])
  const [deleting, setDeleting]           = useState(false)

  const [auditOpen, setAuditOpen] = useState(false)
  const [auditRow, setAuditRow]   = useState<VoucherRow | null>(null)

  const [redeemOpen, setRedeemOpen]     = useState(false)
  const [redeemRow, setRedeemRow]       = useState<VoucherRow | null>(null)
  const [redeemRows, setRedeemRows]     = useState<RedeemHistoryRow[]>([])
  const [redeemTotal, setRedeemTotal]   = useState(0)
  const [redeemPage, setRedeemPage]     = useState(1)
  const [redeemLoading, setRedeemLoading] = useState(false)

  // Detail redeem 1 serial (klik ikon jam di baris Redeemed dalam form) — kapan
  // & di cabang mana serial itu di-redeem. Berbeda dari modal Riwayat Redeem di
  // atas (yang menampilkan SEMUA serial milik 1 voucher header).
  const [lineRedeemOpen, setLineRedeemOpen] = useState(false)
  const [lineRedeemLoading, setLineRedeemLoading] = useState(false)
  const [lineRedeemInfo, setLineRedeemInfo] = useState<RedeemHistoryRow | null>(null)
  const [lineRedeemSerial, setLineRedeemSerial] = useState('')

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

  const fetchData = useCallback(async (pg: number, q: string, status: string, lim: number, srt: { field: string; dir: SortDir } | null) => {
    setLoading(true); setError(null)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim) }
      if (q) body.query = q
      if (status) body.status = status
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir }
      const r = await apiFetch<ApiListResponse>(API.vouchersList, { method: 'POST', body: toFormBody(body) })
      if (!r.success) { setError('Gagal memuat data.'); setData([]); setTotal(0) }
      else { setData(r.results ?? []); setTotal(r.total ?? 0) }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchData(page, search, statusFilter, limit, sort) }, [fetchData, page, search, statusFilter, limit, sort])

  const searchAkun = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: { value: string; akun_kode: string; label: string }[] }>(`${API.vouchersAkunSearch}?query=${encodeURIComponent(q)}`)
      .then((r) => { if (r.success) setAkunOpts(r.results.map((a) => ({ value: a.akun_kode, label: `${a.akun_kode} — ${a.label}` }))) })
      .catch(() => {})
  }, [])

  function handleSearch() { setSearch(searchInput); setPage(1) }
  function handleReset() { setSearchInput(''); setSearch(''); setStatusFilter(''); setPage(1) }

  // ── Expand row (lihat serial voucher inline tanpa buka modal) ──
  async function toggleExpand(row: VoucherRow) {
    const id = row.vch_id
    if (expandedId === id) { setExpandedId(null); return }
    setExpandedId(id)
    // Selalu ambil data serial terbaru — status bisa berubah (mis. Redeemed dari POS)
    // sejak terakhir dibuka, jadi jangan andalkan cache.
    setExpandLoading((prev) => new Set(prev).add(id))
    try {
      const r = await apiFetch<ApiDetailResponse>(`${API.vouchersDetail}?id=${id}`, { cache: 'no-store' })
      if (r.success) setExpandLines((prev) => ({ ...prev, [id]: r.lines }))
    } catch { /* ignore */ }
    finally { setExpandLoading((prev) => { const n = new Set(prev); n.delete(id); return n }) }
  }

  // ── Form ──
  function openAdd() {
    setMaster(EMPTY_MASTER)
    setLines([newLine()])
    setAuditRow(null)
    setAkunOpts([])
    setFormOpen(true)
  }

  async function openEdit(row: VoucherRow) {
    setCtxMenu(null)
    setMaster({
      vch_id: row.vch_id, vch_nama: row.vch_nama,
      vch_keterangan: row.vch_keterangan || '', vch_status: row.vch_status,
      vch_beban: row.vch_beban || 'Operasional', vch_beban_akun: row.vch_beban_akun || '',
      cabangSelected: (row.cabang_list || '').split(',').filter(Boolean),
    })
    // Seed opsi COA dengan akun terpilih agar labelnya langsung tampil (sebelum user cari lagi).
    setAkunOpts(row.vch_beban_akun ? [{ value: row.vch_beban_akun, label: `${row.vch_beban_akun} — ${row.beban_akun_nama ?? ''}` }] : [])
    setAuditRow(row)
    setLines([])
    setFormOpen(true)
    try {
      const r = await apiFetch<ApiDetailResponse>(`${API.vouchersDetail}?id=${row.vch_id}`, { cache: 'no-store' })
      if (!r.success) return
      // Cabang dari detail() lebih akurat (array persis) — timpa tebakan dari CSV list().
      setMaster((m) => ({ ...m, cabangSelected: r.master.cabang_list ?? [] }))
      setLines(r.lines.map((l) => newLine({
        vcl_id: l.vcl_id, vcl_serial: l.vcl_serial, vcl_tipe: l.vcl_tipe,
        vcl_tgl_terbit: (l.vcl_tgl_terbit || '').slice(0, 10),
        vcl_tgl_expired: (l.vcl_tgl_expired || '').slice(0, 10),
        vcl_nominal: Number(l.vcl_nominal || 0), vcl_status: l.vcl_status,
        vcl_redeem_date: (l.vcl_redeem_date || '').slice(0, 16),
      })))
    } catch { toast.error('Gagal memuat detail voucher.') }
  }

  function patchLine(uid: number, patch: Partial<LineForm>) {
    setLines((prev) => prev.map((l) => l.uid === uid ? { ...l, ...patch } : l))
  }
  // Server usul 1 nomor berdasarkan data TERSIMPAN saja — kalau user sudah klik
  // "Tambah Serial" beberapa kali sebelum Simpan, baris2 itu belum ada di DB, jadi
  // server akan mengusulkan nomor yang sama berulang. Bandingkan dengan seq
  // tertinggi yang SUDAH ada di form (belum tersimpan) dan ambil yang lebih besar.
  async function addLine() {
    setGenSerialLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; serial: string }>(API.vouchersGenerateSerial)
      let serial = r.success ? r.serial : ''
      const m = /^(.*-)(\d+)$/.exec(serial)
      if (m) {
        const prefix = m[1]
        let maxSeq = Number(m[2])
        for (const l of lines) {
          const lm = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`).exec(l.vcl_serial)
          if (lm) maxSeq = Math.max(maxSeq, Number(lm[1]) + 1)
        }
        serial = `${prefix}${String(maxSeq).padStart(m[2].length, '0')}`
      }
      setLines((prev) => [...prev, newLine({ vcl_serial: serial })])
    } catch {
      setLines((prev) => [...prev, newLine()])
    } finally { setGenSerialLoading(false) }
  }
  function removeLine(uid: number) {
    const target = lines.find((l) => l.uid === uid)
    if (target?.vcl_status === 'Redeemed') { toast.error('Serial yang sudah Redeemed tidak dapat dihapus.'); return }
    setLines((prev) => prev.filter((l) => l.uid !== uid))
  }

  // ── Tambah Bulk: user isi tipe/terbit/expired/nominal/jumlah sekali → generate N baris serial ──
  function openBulk() {
    setBulkTipe('Nominal'); setBulkTerbit(''); setBulkExpired(''); setBulkNominal(0); setBulkJumlah(10)
    setBulkOpen(true)
  }
  async function handleBulkGenerate() {
    if (bulkJumlah < 1) { toast.error('Jumlah voucher minimal 1.'); return }
    if (bulkJumlah > 500) { toast.error('Jumlah voucher maksimal 500 sekaligus.'); return }
    if (bulkTerbit && bulkExpired && bulkTerbit > bulkExpired) { toast.error('Tanggal terbit tidak boleh melewati tanggal expired.'); return }
    if (bulkTipe === 'Diskon Persen' && bulkNominal > 100) { toast.error('Diskon persen tidak boleh lebih dari 100.'); return }

    setBulkGenerating(true)
    try {
      const r = await apiFetch<{ success: boolean; message?: string; serials: string[] }>(`${API.vouchersBulkGenerate}?jumlah=${bulkJumlah}`)
      if (!r.success) { toast.error(r.message || 'Gagal generate serial.'); return }
      const newLines = r.serials.map((serial) => newLine({
        vcl_serial: serial, vcl_tipe: bulkTipe, vcl_tgl_terbit: bulkTerbit, vcl_tgl_expired: bulkExpired, vcl_nominal: bulkNominal,
      }))
      setLines((prev) => [...prev, ...newLines])
      toast.success(`${r.serials.length} serial voucher berhasil ditambahkan.`)
      setBulkOpen(false)
    } catch { toast.error('Gagal generate serial voucher.') }
    finally { setBulkGenerating(false) }
  }

  // ── Redeem History ──
  // Bisa dipanggil dari DALAM modal edit (tanpa argumen → pakai auditRow) maupun
  // dari LUAR (menu konteks daftar) dgn row yang diklik. Riwayat redeem hanya
  // BACAAN, jadi user ber-hak R pun boleh membukanya tanpa masuk form edit.
  async function openRedeemHistory(row?: VoucherRow) {
    const target = row ?? auditRow
    if (!target) return
    setRedeemRow(target)
    setRedeemOpen(true)
    setRedeemPage(1)
    loadRedeemHistory(target.vch_id, 1)
  }
  async function loadRedeemHistory(vchId: string, pg: number) {
    setRedeemLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; data: RedeemHistoryRow[]; total: number }>(
        `${API.vouchersRedeemHistory}?id=${vchId}&page=${pg}&limit=20`
      )
      setRedeemRows(r.data ?? []); setRedeemTotal(r.total ?? 0)
    } catch { setRedeemRows([]); setRedeemTotal(0) }
    finally { setRedeemLoading(false) }
  }

  // Klik ikon jam pada 1 baris serial berstatus Redeemed — tampilkan kapan &
  // di cabang mana serial itu di-redeem (baris tanpa vcl_id belum tersimpan,
  // jadi tidak mungkin sudah Redeemed; guard vcl_id di sini untuk TypeScript saja).
  async function openLineRedeemInfo(l: LineForm) {
    if (!l.vcl_id) return
    setLineRedeemSerial(l.vcl_serial)
    setLineRedeemInfo(null)
    setLineRedeemOpen(true)
    setLineRedeemLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; data: RedeemHistoryRow[] }>(
        `${API.vouchersRedeemHistory}?line_id=${l.vcl_id}&page=1&limit=1`
      )
      setLineRedeemInfo(r.data?.[0] ?? null)
    } catch { setLineRedeemInfo(null) }
    finally { setLineRedeemLoading(false) }
  }

  async function handleSave() {
    if (!master.vch_nama.trim()) { toast.error('Nama voucher wajib diisi.'); return }
    if (master.vch_beban === 'Lainnya' && !master.vch_beban_akun) { toast.error('Akun beban (COA) wajib dipilih bila Beban = Lainnya.'); return }
    if (lines.length === 0) { toast.error('Minimal 1 serial voucher.'); return }
    if (lines.some((l) => !l.vcl_serial.trim())) { toast.error('Ada baris serial voucher yang kosong.'); return }
    const serials = lines.map((l) => l.vcl_serial.trim())
    if (new Set(serials).size !== serials.length) { toast.error('Ada serial voucher duplikat di form ini.'); return }
    const overLimit = lines.find((l) => l.vcl_tipe === 'Diskon Persen' && l.vcl_nominal > 100)
    if (overLimit) { toast.error(`Serial '${overLimit.vcl_serial}': diskon persen tidak boleh lebih dari 100.`); return }

    setFormSaving(true)
    try {
      const payloadLines = lines.map((l) => ({
        vcl_id: l.vcl_id, vcl_serial: l.vcl_serial.trim(), vcl_tipe: l.vcl_tipe,
        vcl_tgl_terbit: l.vcl_tgl_terbit, vcl_tgl_expired: l.vcl_tgl_expired,
        vcl_nominal: l.vcl_nominal, vcl_status: l.vcl_status, vcl_redeem_date: l.vcl_redeem_date,
      }))
      const r = await apiFetch<{ success: boolean; message: string }>(API.vouchersSave, {
        method: 'POST',
        body: toFormBody({
          vch_id: master.vch_id, vch_nama: master.vch_nama.trim(),
          vch_keterangan: master.vch_keterangan, vch_status: master.vch_status,
          vch_beban: master.vch_beban, vch_beban_akun: master.vch_beban === 'Lainnya' ? master.vch_beban_akun : '',
          cabang_list: JSON.stringify(master.cabangSelected),
          redeem_cabang: user?.user_cabang ?? '',
          lines: JSON.stringify(payloadLines),
        }),
      })
      if (r.success) {
        toast.success(r.message); setFormOpen(false)
        setExpandLines({})
        fetchData(page, search, statusFilter, limit, sort)
      } else toast.error(r.message)
    } catch { toast.error('Gagal menyimpan voucher.') }
    finally { setFormSaving(false) }
  }

  // ── Delete ──
  function promptDelete(ids: string[]) { setDeleteIds(ids); setDeleteConfirm(true); setCtxMenu(null) }
  async function handleDelete() {
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.vouchersDelete, {
        method: 'POST', body: toFormBody({ ids: JSON.stringify(deleteIds) }),
      })
      if (r.success) {
        toast.success(r.message); setSelectedIds(new Set()); setExpandLines({})
        fetchData(page, search, statusFilter, limit, sort)
      } else toast.error(r.message)
    } catch { toast.error('Gagal menghapus data.') }
    finally { setDeleting(false); setDeleteConfirm(false) }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  function toggleSelectAll() {
    if (selectedIds.size === data.length && data.length > 0) setSelectedIds(new Set())
    else setSelectedIds(new Set(data.map((r) => r.vch_id)))
  }
  const allSelected  = data.length > 0 && selectedIds.size === data.length
  const someSelected = selectedIds.size > 0 && selectedIds.size < data.length

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Vouchers' }]}
        title="Vouchers"
      />

      <Toolbar className="border-gray-300">
        {canCreate && (
          <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAdd} style={{ zoom: '90%' }}>New</Button>
        )}
        {canDelete && (
          <DeleteButton count={selectedIds.size} onClick={() => promptDelete(Array.from(selectedIds))} style={{ zoom: '90%' }} />
        )}
        <ToolbarDivider />
        <div style={{ zoom: '90%' }} className="w-[150px]">
          <SmallSelect value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1) }}
            options={[{ value: '', label: 'Semua Status' }, ...STATUS_HEADER_OPTS]} />
        </div>
        <ToolbarSearch value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()} placeholder="Cari no / nama voucher..." />
        <ToolbarGhostButton icon={<Search className="w-3.5 h-3.5 text-gray-500" />} onClick={handleSearch} />
        <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={handleReset}>
          <span className="hidden sm:inline">Reset</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div ref={tableContainerRef} className="relative z-10 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<VoucherRow>
          className="border-t-0"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          error={error}
          data={data}
          rowKey={(r) => r.vch_id}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1) }}
          externallySorted
          isRowExpanded={(r) => expandedId === r.vch_id}
          onRowContextMenu={(e, row) => {
            e.preventDefault()
            const menuW = 200, menuH = 100
            const x = Math.min(e.clientX, window.innerWidth - menuW - 4)
            const y = Math.min(e.clientY, window.innerHeight - menuH - 4)
            setCtxMenu({ x, y, row })
          }}
          rowClassName={(r) => ctxMenu
            ? ctxMenu.row.vch_id === r.vch_id ? '!bg-blue-100 hover:!bg-blue-100' : 'hover:!bg-transparent'
            : selectedIds.has(r.vch_id) ? 'bg-blue-50' : undefined}
          columns={[
            // Checkbox HANYA dipakai utk hapus massal → tanpa hak D kolomnya
            // disembunyikan supaya tidak ada seleksi yang tak bisa ditindaklanjuti.
            ...(canDelete ? [{
              key: '_check',
              header: (<input type="checkbox" checked={allSelected} ref={(el: HTMLInputElement | null) => { if (el) el.indeterminate = someSelected }} onChange={toggleSelectAll} className="cursor-pointer" />),
              className: 'w-[36px]', align: 'center' as const,
              cell: (r: VoucherRow) => (<input type="checkbox" checked={selectedIds.has(r.vch_id)} onChange={() => toggleSelect(r.vch_id)} onClick={(e) => e.stopPropagation()} className="cursor-pointer" />),
            }] : []),
            {
              key: '_expand', header: '', className: 'w-[28px]', align: 'center',
              cell: (r) => (
                <button type="button" onClick={(e) => { e.stopPropagation(); toggleExpand(r) }} className="text-gray-400 hover:text-gray-700">
                  {expandedId === r.vch_id ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
              ),
            },
            {
              key: 'vch_no', header: 'No Voucher', sortable: true, className: 'w-[130px]',
              // Tanpa hak U, nomor voucher tetap TERBACA tapi tidak bisa diklik —
              // openEdit membuka form yang bisa disimpan, jadi jangan dibuka.
              cell: (r) => canUpdate
                ? (<button type="button" className="font-mono font-medium text-brand-600 hover:underline text-left" onClick={() => openEdit(r)}>{r.vch_no}</button>)
                : (<span className="font-mono font-medium text-gray-700">{r.vch_no}</span>),
            },
            { key: 'vch_nama', header: 'Nama Voucher', cell: (r) => <span className="text-gray-700 truncate">{r.vch_nama}</span> },
            {
              key: 'cabang_list', header: 'Cabang Redeem', className: 'w-[160px]',
              cell: (r) => {
                const kodes = (r.cabang_list || '').split(',').filter(Boolean)
                if (kodes.length === 0) return <span className="text-gray-300">Semua Cabang</span>
                return (
                  <div className="flex flex-wrap gap-0.5">
                    {kodes.map((k) => (
                      <span key={k} className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-gray-100 text-gray-600">{k}</span>
                    ))}
                  </div>
                )
              },
            },
            {
              key: 'line_count', header: 'Serial', className: 'w-[150px]', align: 'center',
              cell: (r) => (
                <span className="inline-flex items-center gap-1 text-[11px]">
                  <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 tabular-nums" title="Total serial">{r.line_count}</span>
                  <span className="px-1.5 py-0.5 rounded bg-green-50 text-green-700 tabular-nums" title="Aktif">{r.line_aktif} aktif</span>
                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 tabular-nums" title="Redeemed">{r.line_redeemed} redeem</span>
                </span>
              ),
            },
            {
              key: 'vch_status', header: 'Status', className: 'w-[100px]',
              cell: (r) => (<span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${statusHeaderBadge[r.vch_status]}`}>{r.vch_status}</span>),
            },
            {
              key: 'vch_beban', header: 'Beban', className: 'w-[160px]',
              cell: (r) => r.vch_beban === 'Lainnya'
                ? <span className="text-gray-700"><span className="font-mono">{r.vch_beban_akun}</span>{r.beban_akun_nama && <span className="text-gray-400"> · {r.beban_akun_nama}</span>}</span>
                : <span className="text-gray-600">Operasional</span>,
            },
            {
              key: 'vch_createdby', header: 'Dibuat', className: 'w-[150px]',
              cell: (r) => (
                <div className="leading-tight">
                  <div className="text-gray-700">{r.vch_createdby || '-'}</div>
                  <div className="text-[10px] text-gray-400">{formatDate(r.vch_datecreated)}</div>
                </div>
              ),
            },
            {
              key: 'vch_updateby', header: 'Diubah', className: 'w-[150px]',
              cell: (r) => (
                <div className="leading-tight">
                  <div className="text-gray-700">{r.vch_updateby || '-'}</div>
                  <div className="text-[10px] text-gray-400">{formatDate(r.vch_dateupdate)}</div>
                </div>
              ),
            },
            {
              // Ikon Riwayat Redeem di baris — read-only, jadi tersedia utk semua
              // user termasuk yang tidak bisa membuka form edit. Lebih mudah
              // ditemukan daripada harus klik kanan.
              key: '_redeem', header: '', className: 'w-[40px]', align: 'center',
              cell: (r) => (
                <button type="button" title={`Riwayat Redeem — ${r.vch_no}`}
                  onClick={(e) => { e.stopPropagation(); openRedeemHistory(r) }}
                  className="text-gray-400 hover:text-brand-600">
                  <Ticket className="w-3.5 h-3.5" />
                </button>
              ),
            },
          ]}
          expandedRowRender={(r) => {
            const rows = expandLines[r.vch_id]
            const isLoading = expandLoading.has(r.vch_id)
            return (
              <div className="bg-gray-50/60 px-4 py-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-2">
                  <Ticket className="w-3.5 h-3.5 text-brand-500" /> Serial Voucher — {r.vch_no}
                </div>
                {isLoading && <div className="text-center text-gray-400 text-[12px] py-4">Memuat...</div>}
                {!isLoading && rows && rows.length === 0 && <div className="text-center text-gray-400 text-[12px] py-4">Belum ada serial voucher.</div>}
                {!isLoading && rows && rows.length > 0 && (
                  <div className="border border-gray-200 rounded-lg overflow-hidden bg-white">
                    <table className="w-full text-[12px]">
                      <thead className="bg-gray-50/70">
                        <tr className="text-left text-gray-500 text-[10px] uppercase tracking-wide">
                          <th className="px-3 py-1.5 font-semibold">Serial</th>
                          <th className="px-3 py-1.5 font-semibold w-[110px]">Tipe</th>
                          <th className="px-3 py-1.5 font-semibold w-[110px]">Tgl Terbit</th>
                          <th className="px-3 py-1.5 font-semibold w-[110px]">Expired</th>
                          <th className="px-3 py-1.5 font-semibold w-[120px] text-right">Nominal</th>
                          <th className="px-3 py-1.5 font-semibold w-[100px]">Status</th>
                          <th className="px-3 py-1.5 font-semibold w-[140px]">Redeem Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {rows.map((l) => (
                          <tr key={l.vcl_id}>
                            <td className="px-3 py-1.5 font-mono text-gray-700">{l.vcl_serial}</td>
                            <td className="px-3 py-1.5"><span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${tipeBadge[l.vcl_tipe]}`}>{l.vcl_tipe}</span></td>
                            <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(l.vcl_tgl_terbit)}</td>
                            <td className="px-3 py-1.5 tabular-nums text-gray-600">{formatDate(l.vcl_tgl_expired)}</td>
                            <td className="px-3 py-1.5 tabular-nums text-gray-700 text-right">
                              {l.vcl_tipe === 'Nominal' ? `Rp ${formatRupiah(l.vcl_nominal)}` : `${Number(l.vcl_nominal)}%`}
                            </td>
                            <td className="px-3 py-1.5"><span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${statusLineBadge[l.vcl_status]}`}>{l.vcl_status}</span></td>
                            <td className="px-3 py-1.5 tabular-nums text-gray-600">{l.vcl_redeem_date ? formatDateTime(l.vcl_redeem_date) : '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )
          }}
        />
      </div>

      <Pagination page={page} total={total} limit={limit} loading={loading} onPageChange={setPage} onRefresh={() => fetchData(page, search, statusFilter, limit, sort)} />

      {/* Context menu */}
      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-[99998]" onMouseDown={() => setCtxMenu(null)} />
          <div onMouseDown={(e) => e.stopPropagation()} style={{ top: ctxMenu.y, left: ctxMenu.x }}
            className="fixed z-[99999] w-[200px] bg-white border border-gray-300 rounded-md shadow-theme-lg py-1 text-theme-sm text-gray-700">
            {/* Tanpa hak U/D, menu konteks hanya menyisakan info — jangan tampilkan
                aksi yang tidak boleh dilakukan user. */}
            {canUpdate && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left" onClick={() => openEdit(ctxMenu.row)}>
                <Pencil className="w-3.5 h-3.5 text-gray-500" /> Edit
              </button>
            )}
            {canDelete && (
              <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-50 text-red-600 text-left" onClick={() => promptDelete([ctxMenu.row.vch_id])}>
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            )}
            {/* Riwayat Redeem = read-only → SELALU tersedia, termasuk utk user
                yang hanya ber-hak R & tidak bisa membuka form edit. */}
            <button className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
              onClick={() => { const r = ctxMenu.row; setCtxMenu(null); openRedeemHistory(r) }}>
              <Ticket className="w-3.5 h-3.5 text-gray-500" /> Riwayat Redeem
            </button>
          </div>
        </>
      )}

      {/* ── Add / Edit Modal ── */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={master.vch_id ? 'Edit Voucher' : 'Tambah Voucher'}
        width={1120}
        centered
        bodyPadding
        headerActions={auditRow ? (
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => openRedeemHistory()}
              title="Riwayat Redeem"
              className="h-7 w-7 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors flex-shrink-0"
            >
              <Ticket className="w-4 h-4" />
            </button>
            <AuditIconButton onClick={() => setAuditOpen(true)} />
          </div>
        ) : undefined}
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setFormOpen(false)} disabled={formSaving}>Batal</Button>
            {/* TAMBAH butuh C, EDIT butuh U — syarat menyesuaikan mode modal. */}
            <Button variant="primary" size="sm" onClick={handleSave}
              disabled={formSaving || !(master.vch_id ? canUpdate : canCreate)}
              title={(master.vch_id ? canUpdate : canCreate) ? undefined : `Butuh hak akses ${master.vch_id ? 'Update (U)' : 'Create (C)'} pada menu ini.`}>
              {formSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4">
          {/* Header fields */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nama Voucher <span className="text-red-500">*</span></label>
              <Input value={master.vch_nama} onChange={(e) => setMaster((m) => ({ ...m, vch_nama: e.target.value }))} placeholder="Contoh: Voucher Ultah Pelanggan 100K" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
              <SmallSelect value={master.vch_status} onChange={(v) => setMaster((m) => ({ ...m, vch_status: v as VchStatus }))} options={STATUS_HEADER_OPTS} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Beban <span className="text-red-500">*</span></label>
              <SmallSelect
                value={master.vch_beban}
                onChange={(v) => setMaster((m) => ({ ...m, vch_beban: v as VchBeban, vch_beban_akun: v === 'Operasional' ? '' : m.vch_beban_akun }))}
                options={BEBAN_OPTS}
              />
            </div>
            {master.vch_beban === 'Lainnya' && (
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Akun Beban (COA) <span className="text-red-500">*</span></label>
                <SelectSearch
                  value={master.vch_beban_akun}
                  options={akunOpts}
                  onChange={(v) => setMaster((m) => ({ ...m, vch_beban_akun: v }))}
                  onSearch={searchAkun}
                  placeholder="Cari kode / nama akun..."
                  searchPlaceholder="Ketik kode / nama akun..."
                />
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-gray-600">Cabang Tempat Redeem</label>
              <span className="text-[11px] text-gray-400">
                {master.cabangSelected.length === 0 ? 'Tidak dibatasi — semua cabang' : `${master.cabangSelected.length} cabang dipilih`}
              </span>
            </div>
            <p className="text-[11px] text-gray-400 mb-1.5">Kosongkan semua untuk mengizinkan redeem di cabang manapun. Bila dicentang, serial di dalam voucher ini HANYA bisa di-redeem di cabang yang dipilih.</p>
            <div className="border border-gray-200 rounded-lg p-2 grid grid-cols-4 sm:grid-cols-6 gap-1 max-h-[140px] overflow-y-auto">
              {allCabangList.map((c) => {
                const checked = master.cabangSelected.includes(c.cabang_kode)
                return (
                  <label key={c.cabang_kode} className="flex items-center gap-1.5 px-1.5 py-1 rounded hover:bg-gray-50 cursor-pointer text-[12px]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => setMaster((m) => ({
                        ...m,
                        cabangSelected: checked ? m.cabangSelected.filter((k) => k !== c.cabang_kode) : [...m.cabangSelected, c.cabang_kode],
                      }))}
                      className="cursor-pointer"
                    />
                    <span className="font-mono text-gray-700">{c.cabang_kode}</span>
                  </label>
                )
              })}
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
            <textarea
              value={master.vch_keterangan}
              onChange={(e) => setMaster((m) => ({ ...m, vch_keterangan: e.target.value }))}
              rows={2}
              placeholder="Informasi pendukung / syarat &amp; ketentuan voucher..."
              className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-gray-800 outline-none transition-colors focus:border-brand-500 focus:ring-2 focus:ring-brand-100 placeholder:text-gray-400 text-[15px]"
            />
          </div>

          {/* Lines builder */}
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <div className="w-full bg-gray-50/70 px-3 py-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                <Ticket className="w-3.5 h-3.5 text-brand-500" />
                Serial Voucher
                <span className="ml-1 text-[10px] font-normal text-gray-400">({lines.length})</span>
              </span>
              {/* Serial builder mengubah isi voucher, jadi ikut hak modalnya:
                  voucher baru butuh C, voucher lama butuh U. */}
              {canEditForm && (
                <div className="flex gap-1.5">
                  <Button variant="outline" size="sm" icon={<Layers className="w-3 h-3" />} onClick={openBulk}>Tambah Bulk</Button>
                  <Button variant="outline" size="sm" icon={<Plus className="w-3 h-3" />} onClick={addLine} disabled={genSerialLoading}>
                    {genSerialLoading ? '...' : 'Tambah Serial'}
                  </Button>
                </div>
              )}
            </div>

            {lines.length > 0 && (
              <div className="px-3 py-1.5 flex items-center gap-2 bg-gray-50/40 border-t border-gray-100 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                <span className="flex-1 min-w-[130px]">Serial</span>
                <span className="w-[160px] shrink-0">Tipe</span>
                <span className="w-[150px] shrink-0">Tgl Terbit</span>
                <span className="w-[150px] shrink-0">Expired</span>
                <span className="w-[110px] shrink-0 text-right">Nominal</span>
                <span className="w-[130px] shrink-0">Status</span>
                <span className="w-[24px] shrink-0" />
              </div>
            )}

            <div className="max-h-[320px] overflow-auto divide-y divide-gray-100">
              {lines.length === 0 && <div className="py-6 text-center text-[12px] text-gray-400">Belum ada serial. Klik "Tambah Serial".</div>}
              {lines.map((l) => {
                const locked = l.vcl_status === 'Redeemed'
                return (
                <div key={l.uid} className="px-3 py-2 flex items-start gap-2">
                  <div className="flex-1 min-w-[130px]">
                    <Input value={l.vcl_serial} onChange={(e) => patchLine(l.uid, { vcl_serial: e.target.value })} placeholder="Kode serial..." className="font-mono" disabled={locked} />
                  </div>
                  <div className="w-[160px] shrink-0">
                    <SmallSelect value={l.vcl_tipe} onChange={(v) => patchLine(l.uid, { vcl_tipe: v as VclTipe })} options={TIPE_OPTS} disabled={locked} />
                  </div>
                  <div className="w-[150px] shrink-0">
                    <DatePicker value={l.vcl_tgl_terbit} onChange={(v) => patchLine(l.uid, { vcl_tgl_terbit: v })} placeholder="dd-mm-yyyy" disabled={locked} />
                  </div>
                  <div className="w-[150px] shrink-0">
                    <DatePicker value={l.vcl_tgl_expired} onChange={(v) => patchLine(l.uid, { vcl_tgl_expired: v })} placeholder="dd-mm-yyyy" disabled={locked} />
                  </div>
                  <div className="w-[110px] shrink-0">
                    {l.vcl_tipe === 'Nominal' ? (
                      <CurrencyInput value={l.vcl_nominal} onCommit={(n) => patchLine(l.uid, { vcl_nominal: Math.max(0, n) })} placeholder="0" disabled={locked} />
                    ) : (
                      <Input type="number" value={String(l.vcl_nominal)} onChange={(e) => patchLine(l.uid, { vcl_nominal: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} placeholder="0" disabled={locked} />
                    )}
                  </div>
                  <div className="w-[130px] shrink-0">
                    <SmallSelect value={l.vcl_status} onChange={(v) => patchLine(l.uid, { vcl_status: v as VclStatus })} options={STATUS_LINE_OPTS} disabled={locked} />
                  </div>
                  {locked ? (
                    <button
                      type="button"
                      className="mt-1.5 w-[24px] shrink-0 flex items-center justify-center text-blue-400 hover:text-blue-600"
                      onClick={() => openLineRedeemInfo(l)}
                      title="Lihat kapan & di cabang mana serial ini di-redeem"
                    >
                      <Clock className="w-4 h-4" />
                    </button>
                  ) : (
                    canEditForm ? (
                      <button type="button" className="mt-1.5 w-[24px] shrink-0 flex items-center justify-center text-gray-400 hover:text-red-500" onClick={() => removeLine(l.uid)} title="Hapus baris">
                        <X className="w-4 h-4" />
                      </button>
                    ) : <span className="mt-1.5 w-[24px] shrink-0" />
                  )}
                </div>
                )
              })}
            </div>
          </div>
        </div>
      </Modal>

      {/* ── Tambah Bulk Serial ──
          Nested di dalam modal Add/Edit Voucher (formOpen) — keduanya portal ke
          <body> dengan z-index dasar yang sama, jadi overlay-nya perlu dinaikkan
          eksplisit supaya modal Bulk (dan DatePicker di dalamnya) selalu tampil
          & bisa diklik di ATAS modal Voucher, bukan tertumpuk acak. */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Tambah Bulk Serial Voucher"
        width={480}
        centered
        bodyPadding
        overlayClassName="z-[100010]"
        footer={
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setBulkOpen(false)} disabled={bulkGenerating}>Batal</Button>
            {canEditForm && <Button variant="primary" size="sm" onClick={handleBulkGenerate} disabled={bulkGenerating}>{bulkGenerating ? 'Generate...' : 'Generate'}</Button>}
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Tipe Voucher</label>
            <SmallSelect value={bulkTipe} onChange={(v) => setBulkTipe(v as VclTipe)} options={TIPE_OPTS} panelClassName="z-[100011]" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tgl Terbit</label>
              <DatePicker value={bulkTerbit} onChange={setBulkTerbit} placeholder="dd-mm-yyyy" panelClassName="z-[100011]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tgl Expired</label>
              <DatePicker value={bulkExpired} onChange={setBulkExpired} placeholder="dd-mm-yyyy" panelClassName="z-[100011]" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nominal{bulkTipe === 'Diskon Persen' ? ' (%)' : ' (Rp)'}</label>
              {bulkTipe === 'Nominal' ? (
                <CurrencyInput value={bulkNominal} onCommit={(n) => setBulkNominal(Math.max(0, n))} placeholder="0" />
              ) : (
                <Input type="number" value={String(bulkNominal)} onChange={(e) => setBulkNominal(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} placeholder="0" />
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Jumlah Voucher <span className="text-red-500">*</span></label>
              <Input type="number" value={String(bulkJumlah)} onChange={(e) => setBulkJumlah(Math.max(1, Number(e.target.value) || 1))} placeholder="10" />
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Voucher"
        message={`Yakin ingin menghapus ${deleteIds.length} voucher? Semua serial di dalamnya ikut terhapus.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {auditRow && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Voucher"
          refLabel={auditRow.vch_no}
          endpoint={`${API.vouchersAuditTrail}?id=${auditRow.vch_id}`}
        />
      )}

      {/* ── Riwayat Redeem ── */}
      <Modal
        open={redeemOpen}
        onClose={() => setRedeemOpen(false)}
        title="Riwayat Redeem Voucher"
        subtitle={redeemRow?.vch_no}
        width={720}
        centered
      >
        <div className="flex flex-col">
          <DataTable<RedeemHistoryRow>
            columns={[
              { key: 'vrh_redeem_date', header: 'Waktu Redeem', className: 'w-[150px]', cell: (r) => formatDateTime(r.vrh_redeem_date) },
              { key: 'vrh_serial', header: 'Serial', className: 'w-[160px]', cell: (r) => <span className="font-mono">{r.vrh_serial}</span> },
              { key: 'vrh_redeemed_by', header: 'Oleh', className: 'w-[120px]', cell: (r) => r.vrh_redeemed_by || '-' },
              {
                key: 'vrh_cabang', header: 'Cabang', className: 'w-[130px]',
                cell: (r) => r.vrh_cabang ? <span><span className="font-mono">{r.vrh_cabang}</span>{r.cabang_nama && <span className="text-gray-400"> · {r.cabang_nama}</span>}</span> : '-',
              },
              { key: 'vrh_keterangan', header: 'Keterangan', nowrap: false, cell: (r) => r.vrh_keterangan || '-' },
            ]}
            data={redeemRows}
            rowKey={(r) => r.vrh_id}
            loading={redeemLoading}
            emptyMessage="Belum ada riwayat redeem."
            stickyHeader={false}
            rowHeight={32}
            fontSize={13}
            className="border-0 rounded-none border-t border-gray-100"
          />
          <Pagination
            page={redeemPage}
            total={redeemTotal}
            limit={20}
            loading={redeemLoading}
            onPageChange={(p) => { setRedeemPage(p); if (redeemRow) loadRedeemHistory(redeemRow.vch_id, p) }}
            onRefresh={() => redeemRow && loadRedeemHistory(redeemRow.vch_id, redeemPage)}
            className="rounded-none border-0 border-t-0"
          />
        </div>
      </Modal>

      {/* ── Detail Redeem 1 Serial — klik ikon jam di baris Redeemed dalam form.
          Nested di dalam modal Add/Edit Voucher, jadi overlay dinaikkan sama
          seperti modal Bulk supaya tampil & bisa diklik di atasnya. ── */}
      <Modal
        open={lineRedeemOpen}
        onClose={() => setLineRedeemOpen(false)}
        title="Detail Redeem Serial"
        subtitle={lineRedeemSerial}
        width={420}
        centered
        bodyPadding
        overlayClassName="z-[100010]"
        footer={
          <div className="flex justify-end px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => setLineRedeemOpen(false)}>Tutup</Button>
          </div>
        }
      >
        <div className="px-1 py-1">
          {lineRedeemLoading && <div className="text-center text-gray-400 text-[13px] py-6">Memuat...</div>}
          {!lineRedeemLoading && !lineRedeemInfo && (
            <div className="text-center text-gray-400 text-[13px] py-6">Riwayat redeem tidak ditemukan untuk serial ini.</div>
          )}
          {!lineRedeemLoading && lineRedeemInfo && (
            <div className="flex flex-col gap-3">
              <div className="flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-blue-500 mt-0.5 flex-shrink-0" />
                <div>
                  <div className="text-[11px] text-gray-400">Waktu Redeem</div>
                  <div className="text-[13px] text-gray-800 font-medium">{formatDateTime(lineRedeemInfo.vrh_redeem_date)}</div>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-blue-500 mt-0.5 flex-shrink-0" />
                <div>
                  <div className="text-[11px] text-gray-400">Cabang</div>
                  <div className="text-[13px] text-gray-800 font-medium">
                    {lineRedeemInfo.vrh_cabang ? (
                      <>
                        <span className="font-mono">{lineRedeemInfo.vrh_cabang}</span>
                        {lineRedeemInfo.cabang_nama && <span className="text-gray-400 font-normal"> · {lineRedeemInfo.cabang_nama}</span>}
                      </>
                    ) : '-'}
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <User className="w-4 h-4 text-blue-500 mt-0.5 flex-shrink-0" />
                <div>
                  <div className="text-[11px] text-gray-400">Oleh</div>
                  <div className="text-[13px] text-gray-800 font-medium">{lineRedeemInfo.vrh_redeemed_by || '-'}</div>
                </div>
              </div>
              {lineRedeemInfo.vrh_keterangan && (
                <div className="text-[12px] text-gray-500 bg-gray-50 rounded px-2.5 py-2">{lineRedeemInfo.vrh_keterangan}</div>
              )}
            </div>
          )}
        </div>
      </Modal>
    </div>
  )
}
