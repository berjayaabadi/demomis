import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { RefreshCw, Send, Ban, X, Lock, ChevronDown, Paperclip, Printer, Download, CheckCircle2, AlertCircle, Undo2, ShieldCheck } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/context/PermissionContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/lib/date'
import DataTable, { type DataTableColumn, type SortDir, TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import ItemGrid, { GridSearchTrigger, cellInputCls, type GridSearchOption } from '@/components/ui/item-grid'
import Pagination from '@/components/ui/pagination'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarSearch, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { AuditIconButton } from '@/components/ui/audit-trail-modal'
import UserAuditTrailModal from '@/pages/resources/UserAuditTrailModal'
import { type Cabang } from '@/components/ui/cabang-select'

// ─── Types ────────────────────────────────────────────────────────────────────
interface PickingRow {
  cabin_numb: string; tanggal: string; cabang: string; status: string
  createdby: string | null; jumlah_item: number; total_qty: string; jumlah_tindakan: number
  treatment_kode: string | null; treatment_nama: string | null
  /** Sales Order (Reff) tempat PRJ menempel (dari pos_invoice_line.posline_cabin_numb)
   *  — kosong sampai PRJ ini benar-benar dibawa ke transaksi POS & dibayar. */
  so_no: string | null; so_cust_nama: string | null
  /** Customer account, nama pasien & nomor rekam medis (cabin_dtindakan → rekam
   *  medis) — SELALU tersedia sejak PRJ dibuat, dipakai sbg fallback tampilan
   *  saat so_no masih kosong (SO belum ada), dan sbg jejak tracking balik ke
   *  rekam medis asal PRJ ini terlepas dari sudah/belum ada SO. */
  rm_cust_acc: string | null; rm_cust_nama: string | null; rm_no: string | null
  /** Jejak pembalikan: dokumen ini dibalik oleh / merupakan pembalik dari. */
  reversed_by: string | null; reverse_of: string | null
  /** Dibalik lewat retur POS (bukan reverse manual) — lihat cabin_pos_reverse_ref. */
  pos_reverse_ref: string | null
}
interface DetailRow {
  cabin_id: string; cabin_dtindakan: string; cabin_rawat: string; cabin_produk: string
  /** Nomor baris TERSIMPAN (1,2,3...) per tindakan — bukan posisi array. */
  cabin_line_number: number | string | null
  cabin_satuan: string | null; cabin_jumlah: string; cabin_gudang: string | null; cabin_cabang: string | null
  /** Qty STANDAR dari BOM — dikunci saat PRJ dibuat, tidak ikut berubah saat diedit. */
  cabin_jumlah_proposal: string | null
  cabin_status: string; cabin_alternatif: string | null; cabin_tampil: string | null
  cabin_tanggal_posting: string | null
  cabin_reversed_by: string | null; cabin_reverse_of: string | null
  cabin_date_create: string | null; cabin_createdby: string | null; cabin_date_update: string | null; cabin_update: string | null
  produk_kode: string | null; produk_nama: string | null; satuan_kode: string | null; satuan_nama: string | null
  cabin_gudang_nama: string | null
  /** On-hand − reservasi dokumen lain. Dihitung server, dipakai untuk peringatan stok. */
  available_physical: number; on_hand: number
}
/** Header detail — identitas dokumen + tanggal posting yang dapat diedit. */
interface DetailHeader {
  cabin_numb: string; cabang: string
  treatment_kode: string; treatment_nama: string
  pasien_nama: string | null; rekam_medis_no: string | null; rekam_medis_tgl: string | null
  tanggal_posting: string | null; tanggal_default: string
  locked_date: string | null
  status: string; editable: boolean
  /** Sales Order induk */
  so_no: string | null; so_tanggal: string | null; so_status: string | null; so_cust_nama: string | null
  /** Reverse / un-post */
  reversed_by: string | null; reverse_of: string | null; can_reverse: boolean
  /** Reversal dari retur POS (Pos::reversePickingBahan) — jalur terpisah dari
   *  reverse manual di atas: PRJ kembali 'open', tidak ada dokumen pembalik. */
  pos_reverse_ref: string | null; pos_reversed_at: string | null; pos_reversed_by: string | null
  /** Pembatalan: siapa, kapan, kenapa */
  cancel_reason: string | null; canceled_by: string | null; canceled_at: string | null
  /** Approval */
  approval_aktif: boolean
  approval_requested_by: string | null; approval_requested_at: string | null
  approved_by: string | null; approved_at: string | null
  dibuat_oleh: string | null; dibuat_pada: string | null
  diubah_oleh: string | null; diubah_pada: string | null
}
interface AttachmentRow {
  attachment_id: string; file_name: string; file_size: number | null
  file_path: string; uploaded_by: string | null; uploaded_at: string | null
}
/**
 * Balasan endpoint Post/Validate. `baris_kurang` berisi cabin_id baris yang
 * bahannya tidak mencukupi — dipakai menandai baris dgn latar merah, jadi user
 * langsung melihat baris mana yang harus dibenahi tanpa membaca ulang pesan.
 */
interface PostResult {
  success: boolean; message: string; total_hpp?: number
  /** cabin_id — MySQL mengirimnya sebagai ANGKA, jadi jangan diasumsikan string. */
  baris_kurang?: Array<string | number>
  /** Dampak ke stok bila dokumen benar-benar diposting (hanya diisi saat Validasi). */
  preview?: ValidatePreviewLine[] | null
}

/** Satu baris preview stok pada panel hasil Validasi — mengikuti pola panel
 *  Validate di Movement Journal & Transfer. Diakumulasi per (produk, gudang),
 *  jadi dua baris bahan yang sama tampil sebagai satu baris di sini. */
interface ValidatePreviewLine {
  produk_kode:  string
  produk_nama:  string
  gudang:       string
  qty_base:     number | string
  satuan_dasar: string
  stok_before:  number | string
  stok_after:   number | string
  cukup:        boolean
}

/** Hasil Validasi yang ditampilkan sbg panel menetap (bukan sekadar toast yang
 *  hilang sendiri). `snapshot` = sidik jari baris saat validasi dijalankan;
 *  begitu user mengubah qty/gudang/centang, panel disembunyikan supaya hasil
 *  lama tidak pernah terbaca sebagai penilaian atas data yang sudah berubah. */
interface ValidateResult {
  ok:       boolean
  message:  string
  hpp:      number
  lines:    ValidatePreviewLine[]
  snapshot: string
}

/** Set cabin_id dari balasan server, dinormalkan ke string agar cocok saat
 *  dibandingkan dengan DetailRow.cabin_id (yang bertipe string). */
function toCabinIdSet(ids: Array<string | number> | undefined): Set<string> {
  return new Set((ids ?? []).map(String))
}

/** Sidik jari baris bahan: berubah begitu qty/gudang/centang "Pakai" diubah,
 *  atau ada baris baru yang belum tersimpan. Dipakai menyembunyikan panel hasil
 *  Validasi yang sudah tidak lagi menggambarkan isi layar. */
function linesFingerprint(
  rows: DetailRow[],
  edits: Record<string, { jumlah: string; gudang: string; dipakai: boolean }>,
  newLines: NewLine[],
): string {
  return JSON.stringify([
    rows.map(r => {
      const ed = edits[r.cabin_id]
      return [
        r.cabin_id,
        Number(ed?.jumlah ?? r.cabin_jumlah) || 0,
        ed?.gudang ?? r.cabin_gudang ?? '',
        ed?.dipakai ?? (r.cabin_alternatif !== 'true'),
      ]
    }),
    newLines.length,
  ])
}

interface TindakanGroup { cabinDtindakan: string; lines: DetailRow[] }
interface GudangOption { value: string; label: string }
interface ProdukOption {
  value: string; label: string; produk_kode: string
  produk_satuan_pakai: string | null; satuan_id: string | null; satuan_kode: string | null
}
/** Baris bahan yang ditambahkan lewat Add line — belum punya cabin_id sampai disimpan. */
interface NewLine {
  key: string; cabinDtindakan: string
  produk_id: string; produk_kode: string; produk_nama: string
  satuan_id: string; satuan_kode: string
  jumlah: string; gudang: string; dipakai: boolean
}

function groupByTindakan(rows: DetailRow[]): TindakanGroup[] {
  const map = new Map<string, DetailRow[]>()
  for (const r of rows) { const k = r.cabin_dtindakan; if (!map.has(k)) map.set(k, []); map.get(k)!.push(r) }
  return Array.from(map.entries()).map(([cabinDtindakan, lines]) => ({ cabinDtindakan, lines }))
}

const STATUS_COLOR: Record<string, string> = {
  open: 'bg-blue-100 text-blue-700', posted: 'bg-green-100 text-green-700', canceled: 'bg-red-100 text-red-700',
  waiting_approval: 'bg-amber-100 text-amber-700',
}
const STATUS_LABEL: Record<string, string> = {
  open: 'open', posted: 'posted', canceled: 'batal', waiting_approval: 'menunggu approval',
}

// menu_link modul ini di menus_new — dipakai canDo() untuk cek privilege.
// Harus sama persis dengan PickingList::MENU_LINK di backend.
const MENU_LINK = '/inventory/picking-list'

// Kolom grid detail — samakan bentuknya dengan lines item Order Pembelian.
// # | Pakai | Produk | Gudang | Satuan | Proposal | Actual | Selisih | Tersedia | Status | aksi
const DETAIL_GRID_COLS = '28px 46px 2fr 1.2fr 74px 84px 92px 74px 84px 84px 28px'

/** Tanggal (YYYY-MM-DD) + 1 hari — batas minimum date picker saat periode terkunci. */
function nextDay(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00`)
  d.setDate(d.getDate() + 1)
  return d.toISOString().slice(0, 10)
}

// Basis URL backend — file lampiran disajikan sebagai file statis dari public/,
// jadi path-nya digabung ke basis yang sama dengan endpoint API.
const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

/** Escape teks yang disisipkan ke HTML cetak (nama pasien/produk dari DB). */
function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

/**
 * Gap 6.5 — buka jendela cetak berisi dokumen Picking List.
 * Dirender sebagai HTML print-friendly (bukan PDF server) supaya tidak
 * menambah dependensi dan gaya cetaknya mudah disesuaikan.
 */
function openPrintWindow(h: DetailHeader & { cabang_nama?: string; total_hpp?: number }, rows: DetailRow[]) {
  const w = window.open('', '_blank', 'width=900,height=700')
  if (!w) { toast.error('Popup diblokir browser. Izinkan popup untuk mencetak.'); return }

  const baris = rows.map((r, i) => {
    const prop = Number(r.cabin_jumlah_proposal ?? 0)
    const act = Number(r.cabin_jumlah)
    const selisih = act - prop
    return `<tr${r.cabin_alternatif === 'true' ? ' class="alt"' : ''}>
      <td class="c">${Number(r.cabin_line_number) || i + 1}</td>
      <td class="c">${r.cabin_alternatif === 'true' ? '☐' : '☑'}</td>
      <td><span class="kode">${esc(r.produk_kode)}</span> ${esc(r.produk_nama)}</td>
      <td>${esc(r.cabin_gudang_nama ?? r.cabin_gudang)}</td>
      <td class="c">${esc(r.satuan_kode)}</td>
      <td class="r">${prop || '-'}</td>
      <td class="r b">${act}</td>
      <td class="r${selisih > 0 ? ' neg' : selisih < 0 ? ' pos' : ''}">${selisih === 0 ? '—' : (selisih > 0 ? '+' : '') + selisih}</td>
    </tr>`
  }).join('')

  w.document.write(`<!doctype html><html><head><meta charset="utf-8">
<title>Picking List ${esc(h.cabin_numb)}</title>
<style>
  *{box-sizing:border-box} body{font:12px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif;color:#111;margin:24px}
  h1{font-size:17px;margin:0 0 2px} .sub{color:#666;font-size:11px;margin-bottom:14px}
  .meta{display:grid;grid-template-columns:repeat(4,1fr);gap:8px 14px;margin-bottom:14px;
        border:1px solid #ddd;border-radius:5px;padding:10px}
  .meta div{min-width:0} .meta label{display:block;font-size:9.5px;text-transform:uppercase;
        letter-spacing:.4px;color:#888;margin-bottom:1px} .meta span{font-size:12px;font-weight:500}
  table{width:100%;border-collapse:collapse;margin-bottom:14px}
  th,td{border:1px solid #ccc;padding:4px 6px;font-size:11px;vertical-align:top}
  th{background:#f2f2f2;font-size:9.5px;text-transform:uppercase;letter-spacing:.3px;text-align:left}
  .c{text-align:center} .r{text-align:right} .b{font-weight:600}
  .kode{color:#888;font-family:ui-monospace,monospace;font-size:10px}
  .neg{color:#c00} .pos{color:#080} tr.alt td{color:#999;background:#fafafa}
  .ttd{display:grid;grid-template-columns:repeat(3,1fr);gap:26px;margin-top:34px;text-align:center}
  .ttd div{padding-top:52px;border-top:1px solid #999;font-size:11px}
  .foot{margin-top:16px;font-size:10px;color:#888}
  @media print{body{margin:12mm} .noprint{display:none}}
</style></head><body>
<h1>PICKING LIST</h1>
<div class="sub">${esc(h.cabang_nama ?? h.cabang)} &middot; dicetak ${new Date().toLocaleString('id-ID')}</div>
<div class="meta">
  <div><label>No. Picking</label><span>${esc(h.cabin_numb)}</span></div>
  <div><label>Sales Order</label><span>${esc(h.so_no ?? '—')}</span></div>
  <div><label>Pasien</label><span>${esc(h.pasien_nama ?? '—')}</span></div>
  <div><label>No. Rekam Medis</label><span>${esc(h.rekam_medis_no ?? '—')}</span></div>
  <div style="grid-column:span 2"><label>Treatment</label><span>${esc(h.treatment_kode)} ${esc(h.treatment_nama)}</span></div>
  <div><label>Tanggal Posting</label><span>${esc(h.tanggal_posting ?? h.tanggal_default)}</span></div>
  <div><label>Status</label><span>${esc(STATUS_LABEL[h.status] ?? h.status)}</span></div>
  ${h.reverse_of ? `<div><label>Pembalik Dari</label><span>${esc(h.reverse_of)}</span></div>` : ''}
  ${h.reversed_by ? `<div><label>Dibalik Oleh</label><span>${esc(h.reversed_by)}</span></div>` : ''}
  ${h.pos_reverse_ref ? `<div><label>Dibalik oleh Retur POS</label><span>${esc(h.pos_reverse_ref)}</span></div>` : ''}
</div>
<table>
  <thead><tr>
    <th style="width:26px">#</th><th style="width:32px">Pakai</th><th>Produk</th><th style="width:110px">Gudang</th>
    <th style="width:52px">Satuan</th><th style="width:58px">Proposal</th><th style="width:58px">Actual</th><th style="width:54px">Selisih</th>
  </tr></thead>
  <tbody>${baris}</tbody>
</table>
${Number(h.total_hpp ?? 0) > 0
  ? `<div style="text-align:right;font-size:12px"><b>Total HPP: Rp ${Number(h.total_hpp).toLocaleString('id-ID')}</b></div>` : ''}
<div class="ttd"><div>Disiapkan</div><div>Diperiksa</div><div>Disetujui</div></div>
<div class="foot">Dibuat oleh ${esc(h.dibuat_oleh ?? '-')}${h.approved_by ? ` &middot; disetujui ${esc(h.approved_by)}` : ''}</div>
${'<scr' + 'ipt>window.onload=function(){window.print()}</scr' + 'ipt>'}
</body></html>`)
  w.document.close()
}

export default function PickingListPage() {
  const { user } = useAuth()
  const isAdmin = user?.user_groupid === '1'
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  // Hak akses modul (gap: tombol aksi sebelumnya tampil untuk semua orang).
  // 'U' = boleh menyimpan perubahan, 'S' = boleh Post/Batal/Approve/Reverse.
  // Server sudah menolak lewat userCan(); ini hanya menyembunyikan tombolnya
  // agar user tidak menemui error 403 setelah terlanjur mengisi form.
  const { canDo } = usePermissions()
  const canUpdate = canDo(MENU_LINK, 'U')
  const canPost   = canDo(MENU_LINK, 'S')

  // List
  const [rows, setRows] = useState<PickingRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [limit] = useState(20)
  const [search, setSearch] = useState('')
  const [searchDraft, setSearchDraft] = useState('')
  const [selectedCabang, setSelectedCabang] = useState(user?.user_cabang ?? '')
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [filterStatus, setFilterStatus] = useState('open')  // default: hanya yang belum diposting
  const [filterFrom, setFilterFrom] = useState('')
  const [filterTo, setFilterTo] = useState('')
  const [sort, setSort] = useState<{ field: string; dir: SortDir } | null>(null)
  const tableContainerRef = useRef<HTMLDivElement>(null)

  // Multi-select (per cabin_numb) untuk Post/Batal
  const [selectedNumbs, setSelectedNumbs] = useState<Set<string>>(new Set())

  // Detail modal
  const [showDetail, setShowDetail] = useState(false)
  const [detailNumb, setDetailNumb] = useState('')
  const [detailRows, setDetailRows] = useState<DetailRow[]>([])
  const [detailLoading, setDetailLoading] = useState(false)
  const [gudangOpts, setGudangOpts] = useState<GudangOption[]>([])
  // Edit lokal di expand: cabin_id → { jumlah, gudang_kode, dipakai }
  const [edits, setEdits] = useState<Record<string, { jumlah: string; gudang: string; dipakai: boolean }>>({})
  // Baris bahan baru per grup tindakan, belum tersimpan ke server.
  const [newLines, setNewLines] = useState<NewLine[]>([])
  const [selectedLine, setSelectedLine] = useState<string>('')
  const [savingLines, setSavingLines] = useState(false)
  // cabin_id baris yang stoknya kurang menurut Validasi/Post terakhir.
  const [barisKurang, setBarisKurang] = useState<Set<string>>(new Set())
  // Hasil Validasi terakhir — ditampilkan sbg panel menetap di bawah grid bahan
  // (pola Movement Journal / Transfer), bukan hanya toast yang lekas hilang.
  const [validateResult, setValidateResult] = useState<ValidateResult | null>(null)
  // Header detail + tanggal posting (backdate) yang sedang diedit.
  const [detailHeader, setDetailHeader] = useState<DetailHeader | null>(null)
  const [tanggalPosting, setTanggalPosting] = useState('')
  // Panel informasi default TERTUTUP agar grid bahan mendapat ruang lebih.
  const [headerOpen, setHeaderOpen] = useState(false)

  // Post / Batal
  const [confirmPost, setConfirmPost] = useState(false)
  const [confirmPostDetail, setConfirmPostDetail] = useState(false)
  const [confirmApprove, setConfirmApprove] = useState(false)
  const [confirmReject, setConfirmReject] = useState(false)
  const [confirmReverse, setConfirmReverse] = useState(false)
  const [rejectNote, setRejectNote] = useState('')
  const [validating, setValidating] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [attachments, setAttachments] = useState<AttachmentRow[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [confirmBatal, setConfirmBatal] = useState(false)
  const [batalAlasan, setBatalAlasan] = useState('')
  const [posting, setPosting] = useState(false)
  const [canceling, setCanceling] = useState(false)

  const [auditOpen, setAuditOpen] = useState(false)

  // ── Load list ──
  const loadList = useCallback(async (pg = page, lim = limit, q = search, srt: { field: string; dir: SortDir } | null = sort) => {
    setLoading(true)
    try {
      const body: Record<string, string> = { start: String((pg - 1) * lim), limit: String(lim), query: q, cabang: selectedCabang, status: filterStatus, date_from: filterFrom, date_to: filterTo }
      if (srt) { body.sort_field = srt.field; body.sort_dir = srt.dir }
      const res = await apiFetch<{ success: boolean; total: number; results: PickingRow[] }>(API.pickingListList,
        { method: 'POST', body: toFormBody(body) })
      if (res.success) { setRows(res.results); setTotal(res.total) }
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal memuat data.') }
    finally { setLoading(false) }
  }, [page, limit, search, selectedCabang, filterStatus, filterFrom, filterTo, sort])
  useEffect(() => { loadList() }, [loadList])
  useEffect(() => { setSelectedNumbs(new Set()) }, [rows])

  // ── Load cabang list untuk filter header (admin → semua; non-admin → miliknya) ──
  useEffect(() => {
    if (!user) return
    if (String(user.user_groupid) === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then(r => setCabangList((r.results ?? []).filter(c => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<{ success: boolean; results: Cabang[] }>(API.cabangList)
        .then(r => { if (r.success) setCabangList(r.results ?? []) })
        .catch(() => {})
    }
  }, [user])

  // ── Detail ──
  // Mengembalikan baris yang BARU dimuat (bukan hanya menaruhnya di state),
  // supaya pemanggil yang butuh data segar seketika — mis. runValidate() saat
  // menghitung sidik jari panel hasil — tidak perlu menunggu render berikutnya.
  async function fetchDetail(cabinNumb: string): Promise<DetailRow[]> {
    setDetailLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; results: DetailRow[]; header?: DetailHeader; message?: string }>(`${API.pickingListDetail}?cabin_numb=${encodeURIComponent(cabinNumb)}`)
      if (res.success) {
        setDetailRows(res.results)
        setDetailHeader(res.header ?? null)
        setTanggalPosting(res.header?.tanggal_default ?? '')
        // init edits lokal dari nilai server. cabin_alternatif='true' berarti
        // baris di-skip saat Post, jadi checkbox "Pakai" adalah kebalikannya.
        const e: Record<string, { jumlah: string; gudang: string; dipakai: boolean }> = {}
        for (const r of res.results) {
          e[r.cabin_id] = { jumlah: r.cabin_jumlah, gudang: r.cabin_gudang ?? '', dipakai: r.cabin_alternatif !== 'true' }
        }
        setEdits(e)
        setNewLines([])
        return res.results
      } else { toast.error(res.message ?? 'Data tidak ditemukan.'); setDetailRows([]); setDetailHeader(null) }
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal memuat detail.'); setDetailRows([]); setDetailHeader(null) }
    finally { setDetailLoading(false) }
    return []
  }

  // Memuat isi modal detail. Dipisah dari openDetail() supaya bisa dipakai
  // ulang saat modal dipulihkan dari URL (kembali dari Inventory 360).
  const loadDetailBundle = useCallback(async (cabinNumb: string, cabang: string) => {
    setDetailNumb(cabinNumb); setShowDetail(true)
    setNewLines([]); setSelectedLine(''); setDetailHeader(null); setTanggalPosting('')
    setHeaderOpen(false)   // selalu mulai tertutup, jangan warisi state dokumen sebelumnya
    setAttachments([]); setRejectNote('')
    setBarisKurang(new Set())   // tanda merah milik dokumen sebelumnya
    setValidateResult(null)     // hasil Validasi milik dokumen sebelumnya
    await fetchDetail(cabinNumb)
    loadAttachments(cabinNumb)
    apiFetch<{ success: boolean; results: GudangOption[] }>(`${API.pickingListGudangDropdown}?cabang=${encodeURIComponent(cabang)}`)
      .then(r => { if (r.success) setGudangOpts(r.results) }).catch(() => {})
  }, [])

  // Detail dibuka dari tabel → catat dokumen yang terbuka di URL. Dengan begitu
  // navigasi ke Inventory 360 lalu Kembali (history.back) memulihkan modal ini
  // apa adanya, bukan mendarat di tabel utama dengan modal tertutup.
  async function openDetail(row: PickingRow) {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.set('doc', row.cabin_numb)
      next.set('doc_cabang', row.cabang)
      return next
    }, { replace: true })
    await loadDetailBundle(row.cabin_numb, row.cabang)
  }

  // Tutup modal = buang jejaknya dari URL, supaya refresh/berbagi link tidak
  // membuka dokumen yang sudah ditutup.
  const closeDetail = useCallback(() => {
    setShowDetail(false)
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.delete('doc'); next.delete('doc_cabang')
      return next
    }, { replace: true })
  }, [setSearchParams])

  // Pulihkan modal saat halaman dimuat dengan ?doc= — inilah yang membuat
  // tombol Kembali di Inventory 360 mendarat kembali di detail PRJ yang tadi
  // dibuka, bukan di tabel utama.
  //
  // Dijaga ref supaya hanya jalan SEKALI: tanpa itu, menutup modal (yang juga
  // menghapus ?doc dari URL) atau perubahan query lain bisa membukanya lagi.
  const docParam       = searchParams.get('doc') ?? ''
  const docCabangParam = searchParams.get('doc_cabang') ?? ''
  const restoredRef    = useRef(false)
  useEffect(() => {
    if (restoredRef.current || !docParam) return
    restoredRef.current = true
    void loadDetailBundle(docParam, docCabangParam)
  }, [docParam, docCabangParam, loadDetailBundle])

  function setEdit(cabinId: string, patch: Partial<{ jumlah: string; gudang: string; dipakai: boolean }>) {
    setEdits(prev => ({ ...prev, [cabinId]: { ...prev[cabinId], ...patch } }))
  }

  // ── Baris bahan baru (Add line) ──
  const newLineSeq = useRef(0)
  function addNewLine(cabinDtindakan: string) {
    const key = `new-${++newLineSeq.current}`
    setNewLines(prev => [...prev, {
      key, cabinDtindakan,
      produk_id: '', produk_kode: '', produk_nama: '',
      satuan_id: '', satuan_kode: '',
      jumlah: '1', gudang: '', dipakai: true,
    }])
    setSelectedLine(key)
  }
  function setNewLine(key: string, patch: Partial<NewLine>) {
    setNewLines(prev => prev.map(l => (l.key === key ? { ...l, ...patch } : l)))
  }
  function removeNewLine(key: string) {
    setNewLines(prev => prev.filter(l => l.key !== key))
  }
  async function searchProduk(q: string): Promise<GridSearchOption<ProdukOption>[]> {
    const res = await apiFetch<{ success: boolean; results: ProdukOption[] }>(
      API.pickingListProdukSearch, { method: 'POST', body: toFormBody({ query: q }) })
    return (res.results ?? []).map(opt => ({
      value: opt.value, label: opt.label, code: opt.produk_kode,
      sublabel: opt.satuan_kode ? `Satuan pakai: ${opt.satuan_kode}` : 'Satuan pakai belum diset',
      data: opt,
    }))
  }

  /**
   * Inti penyimpanan dipakai bersama oleh tombol Simpan dan Validasi (yang
   * meng-auto-save dulu supaya hasilnya mencerminkan layar, bukan data lama
   * di server). `silent` menekan toast sukses — Validasi punya toast sendiri.
   *
   * Tanggal disimpan lebih dulu karena baris baru mewarisi cabin_tanggal_posting
   * dari dokumen; kalau urutannya dibalik, bahan yang baru ditambahkan akan
   * memakai tanggal lama.
   *
   * Mengembalikan true bila berhasil (atau memang tidak ada perubahan untuk
   * disimpan), false bila validasi/pengiriman gagal — pemanggil menghentikan
   * alurnya (mis. Validasi tidak lanjut memanggil server) saat false.
   */
  async function persistPendingChanges(opts: { silent?: boolean } = {}): Promise<boolean> {
    const openRowsAll = detailRows.filter(l => l.cabin_status === 'open')
    const payload = openRowsAll.map(l => ({
      cabin_id: l.cabin_id,
      jumlah: Number(edits[l.cabin_id]?.jumlah ?? l.cabin_jumlah) || 0,
      gudang_kode: edits[l.cabin_id]?.gudang ?? '',
      dipakai: edits[l.cabin_id]?.dipakai ?? true,
    }))

    // ── Validasi seluruh dokumen sebelum satu pun request dikirim ──
    // Tanggal ada di panel yang default tertutup — buka otomatis supaya user
    // melihat field yang bermasalah, bukan sekadar toast tanpa konteks.
    if (detailHeader?.editable && !tanggalPosting) {
      setHeaderOpen(true); toast.error('Tanggal posting wajib diisi.'); return false
    }
    if (payload.some(p => p.jumlah <= 0)) { toast.error('Qty harus lebih dari 0.'); return false }
    if (payload.some(p => !p.gudang_kode)) { toast.error('Gudang wajib dipilih.'); return false }
    if (newLines.some(l => !l.produk_id)) { toast.error('Bahan baru: produk wajib dipilih.'); return false }
    if (newLines.some(l => !(Number(l.jumlah) > 0))) { toast.error('Bahan baru: qty harus lebih dari 0.'); return false }
    if (newLines.some(l => !l.gudang)) { toast.error('Bahan baru: gudang wajib dipilih.'); return false }

    const tanggalBerubah = !!detailHeader?.editable && tanggalPosting !== detailHeader.tanggal_posting
    if (!payload.length && !newLines.length && !tanggalBerubah) {
      if (!opts.silent) toast.error('Tidak ada perubahan untuk disimpan.')
      return true
    }

    const newPayload = newLines.map(l => ({
      cabin_numb: detailNumb, cabin_dtindakan: l.cabinDtindakan,
      produk_id: l.produk_id, satuan_id: l.satuan_id,
      jumlah: Number(l.jumlah) || 0, gudang_kode: l.gudang, dipakai: l.dipakai,
    }))

    setSavingLines(true)
    try {
      // 1) Tanggal posting — dihentikan di sini bila periodenya sudah ditutup,
      //    supaya baris tidak terlanjur tersimpan dengan tanggal yang ditolak.
      if (tanggalBerubah) {
        const resH = await apiFetch<{ success: boolean; message: string }>(API.pickingListUpdateHeader,
          { method: 'POST', body: toFormBody({ cabin_numb: detailNumb, tanggal_posting: tanggalPosting }) })
        if (!resH.success) { setHeaderOpen(true); toast.error(resH.message); return false }
      }

      // 2) Baris + bahan baru
      if (payload.length || newPayload.length) {
        const res = await apiFetch<{ success: boolean; message: string }>(API.pickingListSaveLines, {
          method: 'POST',
          body: toFormBody({ lines: JSON.stringify(payload), new_lines: JSON.stringify(newPayload) }),
        })
        if (!res.success) { toast.error(res.message); return false }
        if (!opts.silent) toast.success(tanggalBerubah ? `${res.message} Tanggal posting ${tanggalPosting}.` : res.message)
      } else if (!opts.silent) {
        toast.success(`Tanggal posting disimpan (${tanggalPosting}).`)
      }

      // Baris sudah berubah (qty/gudang bisa saja sudah dibenahi), jadi tanda
      // merah lama tidak lagi berlaku sampai Validasi/Post dijalankan lagi.
      setBarisKurang(new Set())
      // Hasil Validasi lama juga gugur. Perlu dibuang EKSPLISIT: fetchDetail()
      // di bawah me-reset edits & newLines ke nilai server, sehingga sidik jari
      // baris kembali sama dengan saat validasi dijalankan — panel akan tampil
      // lagi seolah masih berlaku padahal datanya baru saja diubah.
      // (Aman untuk runValidate: ia memanggil fungsi ini DULU, lalu memasang
      // hasil yang baru sesudahnya.)
      setValidateResult(null)
      await fetchDetail(detailNumb); loadList()
      return true
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal menyimpan.'); return false }
    finally { setSavingLines(false) }
  }

  async function saveAll() { await persistPendingChanges() }

  // ── Multi-select ──
  function toggleNumb(numb: string) { setSelectedNumbs(prev => { const n = new Set(prev); n.has(numb) ? n.delete(numb) : n.add(numb); return n }) }
  const openRows = rows.filter(r => r.status === 'open')
  const allOpenSelected = openRows.length > 0 && openRows.every(r => selectedNumbs.has(r.cabin_numb))
  function toggleSelectAll() {
    if (allOpenSelected) setSelectedNumbs(new Set())
    else setSelectedNumbs(new Set(openRows.map(r => r.cabin_numb)))
  }
  // Cabang dari baris terpilih (untuk post; asumsikan satu cabang aktif)
  const selectedCabangForAction = selectedCabang || rows.find(r => selectedNumbs.has(r.cabin_numb))?.cabang || ''

  // ── Post multi ──
  async function executePost() {
    setConfirmPost(false); setPosting(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(API.pickingListPost,
        { method: 'POST', body: toFormBody({ cabin_numb_list: JSON.stringify(Array.from(selectedNumbs)), cabang: selectedCabangForAction }) })
      if (res.success) { toast.success(res.message); setSelectedNumbs(new Set()); loadList() } else toast.error(res.message)
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal memposting.') }
    finally { setPosting(false) }
  }

  // ── Gap 5.1: Validate before post (dry-run) ──
  // Menjalankan seluruh proses Post di server lalu di-rollback, jadi user tahu
  // pasti dokumen bisa diposting tanpa mengubah data apa pun.
  //
  // Server memvalidasi DATA TERSIMPAN, bukan qty/gudang/centang yang sedang
  // diketik user — jadi perubahan pending disimpan dulu (senyap) di sini.
  // Tanpa ini, baris yang baru dicentang "Pakai" dengan stok 0 tidak pernah
  // benar-benar dicek: cabin_alternatif di DB masih 'true' (belum dipakai)
  // sehingga backend melewatinya sepenuhnya dari pengecekan stok, dan
  // Validasi bisa "lolos" padahal baris itu jelas kurang stok.
  async function runValidate() {
    setValidating(true)
    try {
      if (unsavedChanges) {
        const saved = await persistPendingChanges({ silent: true })
        if (!saved) return
      }
      const res = await apiFetch<PostResult>(API.pickingListValidate,
        { method: 'POST', body: toFormBody({ cabin_numb_list: JSON.stringify([detailNumb]), cabang: detailHeader?.cabang ?? '' }) })

      // Muat ulang detail SEBELUM panel dipasang. Stok/available_physical hanya
      // datang lewat endpoint detail, jadi tanpa ini kolom "Tersedia" tetap
      // memakai angka saat modal dibuka — dokumen yang stoknya baru saja diisi
      // akan terus terlihat kurang sampai modal ditutup & dibuka lagi.
      // Aman: perubahan pending sudah disimpan di atas, sehingga memuat ulang
      // edits dari server tidak membuang apa pun yang diketik user.
      const freshRows = await fetchDetail(detailNumb)

      setBarisKurang(res.success ? new Set() : toCabinIdSet(res.baris_kurang))
      setValidateResult({
        ok: res.success,
        message: res.message,
        hpp: Number(res.total_hpp ?? 0),
        lines: res.preview ?? [],
        // Sidik jari dihitung dari baris yang BARU dimuat (edits di-reset ke
        // nilai server oleh fetchDetail, newLines dikosongkan) — memakai state
        // lama akan membuat panel langsung dianggap kedaluwarsa & tak pernah tampil.
        snapshot: linesFingerprint(freshRows, {}, []),
      })
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal memvalidasi.') }
    finally { setValidating(false) }
  }

  // ── Gap 6.1: Approve / Reject ──
  async function runApprove() {
    setConfirmApprove(false); setPosting(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(API.pickingListApprove,
        { method: 'POST', body: toFormBody({ cabin_numb: detailNumb }) })
      if (res.success) { toast.success(res.message); closeDetail(); loadList() } else toast.error(res.message)
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal menyetujui.') }
    finally { setPosting(false) }
  }
  async function runReject() {
    setConfirmReject(false); setPosting(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(API.pickingListReject,
        { method: 'POST', body: toFormBody({ cabin_numb: detailNumb, catatan: rejectNote }) })
      if (res.success) { toast.success(res.message); setRejectNote(''); fetchDetail(detailNumb); loadList() } else toast.error(res.message)
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal menolak.') }
    finally { setPosting(false) }
  }

  // ── Gap 5.4: Reverse / un-post ──
  async function runReverse() {
    setConfirmReverse(false); setPosting(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(API.pickingListReverse,
        { method: 'POST', body: toFormBody({ cabin_numb: detailNumb }) })
      if (res.success) { toast.success(res.message); closeDetail(); loadList() } else toast.error(res.message)
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal membalik dokumen.') }
    finally { setPosting(false) }
  }

  // ── Gap 6.6: Attachment ──
  async function loadAttachments(numb: string) {
    try {
      const res = await apiFetch<{ success: boolean; results: AttachmentRow[] }>(
        `${API.pickingListAttachmentList}?cabin_numb=${encodeURIComponent(numb)}`)
      if (res.success) setAttachments(res.results ?? [])
    } catch { /* daftar lampiran opsional — jangan ganggu alur utama */ }
  }
  async function uploadAttachment(file: File) {
    const fd = new FormData()
    fd.append('cabin_numb', detailNumb)
    fd.append('file', file)
    setUploading(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(API.pickingListAttachmentUpload,
        { method: 'POST', body: fd })
      if (res.success) { toast.success(res.message); loadAttachments(detailNumb) } else toast.error(res.message)
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal mengupload.') }
    finally { setUploading(false) }
  }
  async function deleteAttachment(id: string) {
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(API.pickingListAttachmentDelete,
        { method: 'POST', body: toFormBody({ attachment_id: id }) })
      if (res.success) { toast.success(res.message); loadAttachments(detailNumb) } else toast.error(res.message)
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal menghapus lampiran.') }
  }

  // ── Gap 6.5: Print dokumen ──
  async function runPrint() {
    try {
      const res = await apiFetch<{ success: boolean; header: DetailHeader & { cabang_nama?: string; total_hpp?: number }; results: DetailRow[]; message?: string }>(
        `${API.pickingListPrintData}?cabin_numb=${encodeURIComponent(detailNumb)}`)
      if (!res.success) { toast.error(res.message ?? 'Gagal memuat data cetak.'); return }
      openPrintWindow(res.header, res.results)
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal mencetak.') }
  }

  // ── Gap 7.3: Export ──
  // CSV dengan BOM UTF-8 — dibuka langsung oleh Excel tanpa perlu library
  // tambahan di frontend, dan mengikuti filter yang sedang aktif di layar.
  async function runExport() {
    setExporting(true)
    try {
      const res = await apiFetch<{ success: boolean; results: Record<string, unknown>[]; total: number; truncated: boolean }>(
        API.pickingListExport,
        { method: 'POST', body: toFormBody({ query: search, cabang: selectedCabang, status: filterStatus, date_from: filterFrom, date_to: filterTo }) })
      if (!res.success || !res.results?.length) { toast.error('Tidak ada data untuk diekspor.'); return }

      const kolom: [string, string][] = [
        ['cabin_numb', 'No. Picking'], ['rm_no', 'No. RM'], ['rm_cust_acc', 'Customer Account'],
        ['rm_cust_nama', 'Pasien'], ['so_no', 'Reff (Sales Order)'],
        ['cabin_date_create', 'Tanggal Dibuat'], ['cabin_tanggal_posting', 'Tanggal Posting'],
        ['cabin_cabang', 'Cabang'], ['cabin_status', 'Status'],
        ['rmt_treatmentkode', 'Kode Treatment'], ['rmt_treatmentname', 'Nama Treatment'],
        ['produk_kode', 'Kode Produk'], ['produk_nama', 'Nama Produk'], ['satuan_kode', 'Satuan'],
        ['gudang_nama', 'Gudang'],
        ['cabin_jumlah_proposal', 'Qty Proposal'], ['cabin_jumlah', 'Qty Actual'],
        ['cabin_alternatif', 'Alternatif'], ['cabin_createdby', 'Dibuat Oleh'],
        ['cabin_approved_by', 'Disetujui Oleh'],
        ['cabin_reversed_by', 'Dibalik Oleh'], ['cabin_reverse_of', 'Pembalik Dari'],
        ['cabin_pos_reverse_ref', 'Dibalik oleh Retur POS'],
      ]
      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v)
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
      }
      const baris = [
        kolom.map(k => esc(k[1])).join(';'),
        ...res.results.map(r => kolom.map(k => {
          if (k[0] === 'cabin_jumlah' || k[0] === 'cabin_jumlah_proposal') {
            // Koma desimal supaya Excel lokal Indonesia membacanya sebagai angka
            return esc(String(r[k[0]] ?? '').replace('.', ','))
          }
          return esc(r[k[0]])
        }).join(';')),
      ]
      // U+FEFF (BOM) di awal file. Tanpa ini Excel salah membaca
      // karakter non-ASCII (nama produk/pasien) sebagai mojibake.
      const blob = new Blob([String.fromCharCode(0xFEFF) + baris.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `picking_list_${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)

      toast.success(`${res.total} baris diekspor.${res.truncated ? ' Dibatasi 10.000 baris pertama — persempit filter untuk data lengkap.' : ''}`)
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal mengekspor.') }
    finally { setExporting(false) }
  }

  // ── Post 1 dokumen dari modal detail ──
  // Memakai endpoint yang sama dengan Post multi; server memproses seluruh
  // tindakan open di cabin_numb ini: konsumsi FIFO cost layer, catat pemakaian
  // bahan, kurangi stok gudang, bentuk jurnal COGS, lalu lepas reservasinya.
  async function executePostDetail() {
    setConfirmPostDetail(false); setPosting(true)
    try {
      const res = await apiFetch<PostResult>(API.pickingListPost,
        { method: 'POST', body: toFormBody({ cabin_numb_list: JSON.stringify([detailNumb]), cabang: detailHeader?.cabang ?? '' }) })
      if (res.success) {
        toast.success(res.message)
        closeDetail()
        loadList()
      } else {
        // Gagal → modal tetap terbuka & baris bermasalah ditandai merah.
        setBarisKurang(toCabinIdSet(res.baris_kurang))
        toast.error(res.message)
      }
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal memposting.') }
    finally { setPosting(false) }
  }

  // ── Batal multi ── alasan WAJIB diisi, dicatat ke cabin_cancel_reason
  // untuk seluruh dokumen terpilih (1 alasan berlaku untuk semuanya).
  async function executeBatal() {
    if (!batalAlasan.trim()) { toast.error('Alasan pembatalan wajib diisi.'); return }
    setCanceling(true)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(API.pickingListBatal,
        { method: 'POST', body: toFormBody({ cabin_numb_list: JSON.stringify(Array.from(selectedNumbs)), alasan: batalAlasan.trim() }) })
      if (res.success) {
        toast.success(res.message); setSelectedNumbs(new Set()); setConfirmBatal(false); setBatalAlasan(''); loadList()
      } else toast.error(res.message)
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'Gagal membatalkan.') }
    finally { setCanceling(false) }
  }

  // Post/Batal hanya berlaku untuk yg terpilih & masih open.
  const selectedOpenCount = rows.filter(r => selectedNumbs.has(r.cabin_numb) && r.status === 'open').length

  // ── Columns ──
  const tableColumns: DataTableColumn<PickingRow>[] = [
    {
      key: '_check', header: (
        <input type="checkbox" checked={allOpenSelected} onChange={toggleSelectAll} disabled={openRows.length === 0} className="cursor-pointer" />
      ), className: 'w-[36px]', align: 'center',
      cell: r => (
        <input type="checkbox" disabled={r.status !== 'open'} checked={selectedNumbs.has(r.cabin_numb)}
          onChange={() => toggleNumb(r.cabin_numb)} onClick={e => e.stopPropagation()}
          className={cn('cursor-pointer', r.status !== 'open' && 'opacity-30 cursor-not-allowed')} />
      ),
    },
    {
      key: 'cabin_numb', header: 'No. Picking', sortable: true,
      cell: r => (
        <span className="font-mono text-brand-600">
          {r.cabin_numb}
          {r.reverse_of && <span className="ml-1 px-1 py-0.5 rounded bg-purple-100 text-purple-700 text-[10px] font-sans" title={`Pembalik dari ${r.reverse_of}`}>pembalik</span>}
          {r.reversed_by && <span className="ml-1 px-1 py-0.5 rounded bg-gray-200 text-gray-600 text-[10px] font-sans" title={`Sudah dibalik oleh ${r.reversed_by}`}>dibalik</span>}
          {r.pos_reverse_ref && <span className="ml-1 px-1 py-0.5 rounded bg-pink-100 text-pink-700 text-[10px] font-sans" title={`Dibalik oleh retur POS ${r.pos_reverse_ref} — status kembali open, bisa di-picking ulang`}>retur POS</span>}
        </span>
      ),
    },
    {
      // No. Rekam Medis — SELALU terisi sejak PRJ dibuat (dari cabin_dtindakan
      // → rmt_master → master_rekam_medis), kolom tracking terpisah dari Reff
      // (SO) supaya PRJ tetap bisa ditelusuri balik ke rekam medis asalnya
      // meski belum/tidak pernah dibawa ke transaksi POS.
      key: 'rm_no', header: 'No. RM',
      cell: r => r.rm_no
        ? <span className="font-mono text-gray-600">{r.rm_no}</span>
        : <span className="text-gray-300">—</span>,
    },
    {
      // Pasien — SELALU terisi sejak PRJ dibuat (dari rekam medis, cabin_dtindakan
      // → rmt_master → master_rekam_medis), TIDAK menunggu SO. Fallback ke
      // so_cust_nama kalau info rekam medis kosong tapi SO sudah ada (edge case
      // PRJ dibuat lewat POS langsung, tanpa rmt_master).
      key: 'pasien', header: 'Pasien',
      cell: r => {
        const nama = r.rm_cust_nama || r.so_cust_nama
        const acc  = r.rm_cust_acc
        return nama || acc
          ? <span className="text-gray-700">{nama || '-'}{acc && <span className="block text-[11px] text-gray-400 font-mono">{acc}</span>}</span>
          : <span className="text-gray-300">—</span>
      },
    },
    {
      // Reff (Sales Order) — kosong sampai PRJ ini benar-benar dibawa ke
      // transaksi POS & DIBAYAR (posline_cabin_numb terisi & faktur ter-post).
      // Bukan bug: PRJ bisa dibuat dari rekam medis jauh sebelum kasir
      // memproses transaksinya, jadi Reff memang belum ada di titik itu.
      key: 'so_no', header: 'Reff',
      cell: r => r.so_no
        ? <span className="font-mono text-brand-600">{r.so_no}</span>
        : <span className="text-gray-300" title="Belum dibayar di POS">—</span>,
    },
    {
      key: 'treatment', header: 'Treatment',
      cell: r => r.treatment_nama
        ? <span className="text-gray-700"><span className="font-mono text-gray-400 text-[11px]">{r.treatment_kode}</span> {r.treatment_nama}</span>
        : <span className="text-gray-300">—</span>,
    },
    { key: 'tanggal', header: 'Tanggal', sortable: true, cell: r => formatDateTime(r.tanggal) },
    { key: 'cabang', header: 'Cabang', sortable: true },
    { key: 'status', header: 'Status', sortable: true, cell: r => <span className={cn('px-1.5 py-0.5 rounded text-[11px] font-medium', STATUS_COLOR[r.status] ?? 'bg-gray-100 text-gray-600')}>{STATUS_LABEL[r.status] ?? r.status}</span> },
    { key: 'jumlah_tindakan', header: 'Jml Tindakan', align: 'right', cell: r => r.jumlah_tindakan },
    { key: 'jumlah_item', header: 'Jml Item', align: 'right', cell: r => r.jumlah_item },
    { key: 'total_qty', header: 'Total Qty', align: 'right', cell: r => Number(r.total_qty).toLocaleString('id-ID') },
    { key: 'createdby', header: 'Dibuat', cell: r => r.createdby ?? '-' },
  ]

  const detailGroups = groupByTindakan(detailRows)

  // ── Ringkasan untuk dialog konfirmasi Post ──
  // Hanya baris open + bercentang "Pakai" yang benar-benar dikonsumsi saat Post
  // (baris cabin_alternatif='true' dilewati server).
  const detailOpenRows = detailRows.filter(l => l.cabin_status === 'open')
  const detailPakaiRows = detailOpenRows.filter(l => edits[l.cabin_id]?.dipakai ?? l.cabin_alternatif !== 'true')
  const detailPakaiCount = detailPakaiRows.length
  const detailQtyTotal = detailPakaiRows
    .reduce((s, l) => s + (Number(edits[l.cabin_id]?.jumlah ?? l.cabin_jumlah) || 0), 0)
    .toLocaleString('id-ID')

  // Post membaca DATA TERSIMPAN, bukan nilai di layar. Kalau user mengubah qty/
  // gudang/centang lalu langsung Post tanpa Simpan, hasilnya akan berbeda dari
  // yang dilihat — jadi kondisi ini diperingatkan di dialog konfirmasi.
  const unsavedChanges =
    newLines.length > 0
    || (!!detailHeader?.editable && tanggalPosting !== detailHeader.tanggal_posting)
    || detailOpenRows.some(l => {
      const ed = edits[l.cabin_id]
      if (!ed) return false
      return Number(ed.jumlah) !== Number(l.cabin_jumlah)
        || ed.gudang !== (l.cabin_gudang ?? '')
        || ed.dipakai !== (l.cabin_alternatif !== 'true')
    })

  // Panel hasil Validasi hanya ditampilkan selama baris belum berubah sejak
  // validasi dijalankan. Diturunkan saat render (bukan di-reset lewat effect),
  // jadi tidak ada jalur perubahan — edit qty, ganti gudang, lepas centang,
  // tambah baris — yang bisa terlewat & menyisakan hasil usang di layar.
  const validateShown =
    validateResult && validateResult.snapshot === linesFingerprint(detailRows, edits, newLines)
      ? validateResult : null

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory' }, { label: 'Picking List' }]}
        title="Picking List"
        right={
          <div className="text-theme-sm text-gray-600 flex items-center gap-2">
            <span className="hidden sm:inline">Cabang :</span>
            <select
              className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] outline-none focus:border-brand-400"
              value={selectedCabang}
              onChange={e => { setSelectedCabang(e.target.value); setPage(1) }}
            >
              {isAdmin && <option value="">Semua Cabang</option>}
              {cabangList.map(c => (
                <option key={c.cabang_kode} value={c.cabang_kode}>{c.cabang_nama} - {c.cabang_kode}</option>
              ))}
            </select>
          </div>
        }
      />

      <Toolbar>
        {/* Post & Batal multi — hanya untuk user berprivilege 'S' */}
        {canPost && (
          <>
            <Button size="sm" onClick={() => setConfirmPost(true)} disabled={selectedOpenCount === 0 || posting} className="gap-1.5" style={{ zoom: '90%' }}>
              <Send size={14} /> Post{selectedOpenCount > 0 ? ` (${selectedOpenCount})` : ''}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setConfirmBatal(true)} disabled={selectedOpenCount === 0 || canceling} style={{ zoom: '90%' }}
              className={cn('gap-1.5', selectedOpenCount > 0 && 'border-red-300 text-red-600 hover:bg-red-50 hover:border-red-400')}>
              <Ban size={14} /> Batal
            </Button>
            <ToolbarDivider />
          </>
        )}

        <select className="border border-gray-300 rounded px-2 py-1 text-sm" value={filterStatus} onChange={e => { setFilterStatus(e.target.value); setPage(1) }}>
          <option value="">Semua Status</option>
          <option value="open">Open</option>
          <option value="waiting_approval">Menunggu Approval</option>
          <option value="posted">Posted</option>
          <option value="canceled">Batal</option>
        </select>
        <input type="date" className="border border-gray-300 rounded px-2 py-1 text-sm" value={filterFrom} onChange={e => { setFilterFrom(e.target.value); setPage(1) }} />
        <span className="text-gray-400 text-sm">s/d</span>
        <input type="date" className="border border-gray-300 rounded px-2 py-1 text-sm" value={filterTo} onChange={e => { setFilterTo(e.target.value); setPage(1) }} />
        <ToolbarDivider />
        <ToolbarGhostButton onClick={() => loadList()} title="Refresh"><RefreshCw size={14} /></ToolbarGhostButton>
        <ToolbarGhostButton onClick={runExport} title="Export ke Excel (CSV) sesuai filter aktif" disabled={exporting}>
          <Download size={14} />
        </ToolbarGhostButton>
        <AuditIconButton onClick={() => setAuditOpen(true)} />
        <div className="ml-auto">
          <ToolbarSearch value={searchDraft} onChange={e => setSearchDraft((e.target as HTMLInputElement).value)}
            onKeyDown={e => { if (e.key === 'Enter') { setSearch(searchDraft); setPage(1) } }} placeholder="Cari no. picking..." />
        </div>
      </Toolbar>

      <div ref={tableContainerRef} className="flex-1 min-h-0 overflow-auto mt-2">
        <DataTable<PickingRow> columns={tableColumns} data={rows} rowKey={r => r.cabin_numb} loading={loading}
          rowHeight={TABLE_ROW_HEIGHT} fontSize={TABLE_FONT_SIZE} onRowClick={row => openDetail(row)}
          sort={sort} onSortChange={(s) => { setSort(s); setPage(1) }} externallySorted />
      </div>

      <Pagination page={page} total={total} limit={limit}
        onPageChange={p => { setPage(p); loadList(p, limit, search, sort) }} />

      {/* ── Detail Modal (expand + Simpan per grup) ── */}
      <Modal open={showDetail} onClose={closeDetail} title={`Detail Picking List — ${detailNumb}`} width={1080}
        maxHeight="107vh"
        footer={
          <div className="flex items-center gap-2 w-full">
            {/* Cetak selalu tersedia, apa pun statusnya */}
            <Button size="sm" variant="outline" onClick={runPrint} className="h-8 px-3 text-[13px] gap-1.5">
              <Printer size={14} /> Print
            </Button>

            {/* Reverse hanya untuk dokumen yang sudah diposting & belum pernah
                dibalik — dan hanya bagi user berprivilege 'S'. */}
            {detailHeader?.can_reverse && canPost && (
              <Button size="sm" variant="outline" onClick={() => setConfirmReverse(true)} disabled={posting}
                className="h-8 px-3 text-[13px] gap-1.5 border-purple-300 text-purple-700 hover:bg-purple-50">
                <Undo2 size={14} /> Reverse
              </Button>
            )}

            <div className="ml-auto flex items-center gap-2">
              <button type="button" onClick={closeDetail}
                className="h-8 px-4 text-[13px] text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors">
                Tutup
              </button>

              {/* Menunggu approval → tombolnya Tolak / Setujui, bukan Simpan/Post.
                  Keputusan approval butuh privilege 'S'; tanpa itu tombolnya
                  tidak ditampilkan (server juga menolaknya dengan 403). */}
              {detailHeader?.status === 'waiting_approval' && canPost && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setConfirmReject(true)} disabled={posting}
                    className="h-8 px-3 text-[13px] gap-1.5 border-red-300 text-red-600 hover:bg-red-50">
                    <Ban size={14} /> Tolak
                  </Button>
                  <Button size="sm" onClick={() => setConfirmApprove(true)} disabled={posting}
                    className="h-8 px-4 text-[13px] gap-1.5">
                    <ShieldCheck size={14} /> {posting ? 'Memproses...' : 'Setujui & Post'}
                  </Button>
                </>
              )}

              {/* Satu tombol Simpan untuk seluruh dokumen: tanggal posting + semua
                  baris & bahan baru. Simpan/Validasi butuh 'U', Post butuh 'S' —
                  keduanya bisa dimiliki terpisah, jadi digating sendiri-sendiri. */}
              {detailHeader?.editable && (
                <>
                  {canUpdate && (
                    <>
                      <Button size="sm" variant="outline" onClick={runValidate} disabled={validating || posting || savingLines}
                        className="h-8 px-3 text-[13px] gap-1.5" title="Uji coba posting tanpa mengubah data">
                        <CheckCircle2 size={14} /> {validating ? 'Memeriksa...' : 'Validasi'}
                      </Button>
                      <Button size="sm" variant="outline" onClick={saveAll} disabled={savingLines || posting}
                        className="h-8 px-4 text-[13px]">
                        {savingLines ? 'Menyimpan...' : 'Simpan'}
                      </Button>
                    </>
                  )}
                  {canPost && (
                    <Button size="sm" onClick={() => setConfirmPostDetail(true)} disabled={posting || savingLines}
                      className="h-8 px-4 text-[13px] gap-1.5">
                      <Send size={14} /> {posting ? 'Memproses...' : (detailHeader.approval_aktif ? 'Ajukan Approval' : 'Post')}
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        }>
        {detailLoading ? (
          <div className="flex items-center justify-center h-40 text-gray-400">Memuat...</div>
        ) : detailGroups.length === 0 ? (
          <div className="flex items-center justify-center h-40 text-gray-400">Tidak ada data.</div>
        ) : (
          <div className="px-5 py-4 flex flex-col gap-4">
            {/* ── Header dokumen: identitas + tanggal posting (backdate) ──
                Collapsible, default tertutup supaya grid bahan dapat ruang lebih.
                Ringkasan (pasien · treatment · tanggal) tetap tampil saat tertutup
                agar dokumen bisa dikenali tanpa perlu membuka panel. */}
            {detailHeader && (
              <div className="border border-gray-300 rounded-md overflow-hidden">
                <button type="button" onClick={() => setHeaderOpen(o => !o)}
                  aria-expanded={headerOpen}
                  className="w-full px-3 py-1.5 bg-gray-100 border-b border-gray-300 flex items-center gap-2 text-left hover:bg-gray-200/70 transition-colors">
                  <ChevronDown size={14}
                    className={cn('text-gray-500 flex-shrink-0 transition-transform duration-300', !headerOpen && '-rotate-90')} />
                  <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Informasi Picking List</span>
                  {/* Ringkasan hanya saat tertutup — hindari info ganda ketika terbuka */}
                  <span className={cn(
                    'ml-auto text-[11px] text-gray-500 truncate transition-opacity duration-200',
                    headerOpen ? 'opacity-0' : 'opacity-100',
                  )}>
                    {[detailHeader.pasien_nama, detailHeader.treatment_kode || null, tanggalPosting]
                      .filter(Boolean).join(' · ')}
                  </span>
                </button>

                {/* grid-template-rows 0fr→1fr: animasi tinggi yang mulus tanpa
                    perlu mengukur tinggi konten secara manual. */}
                <div className={cn(
                  'grid transition-all duration-300 ease-in-out',
                  headerOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                )}>
                  <div className="overflow-hidden">
                <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">No. Picking</label>
                    <p className="text-[13px] font-mono text-brand-600">{detailHeader.cabin_numb}</p>
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">Treatment</label>
                    <p className="text-[13px] text-gray-700">
                      {detailHeader.treatment_nama
                        ? <><span className="text-gray-400 text-[11px] font-mono mr-1">[{detailHeader.treatment_kode}]</span>{detailHeader.treatment_nama}</>
                        : <span className="text-gray-300">—</span>}
                    </p>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">Nama Pasien</label>
                    <p className="text-[13px] text-gray-700">
                      {detailHeader.pasien_nama ?? <span className="text-gray-300">—</span>}
                      {detailHeader.rekam_medis_no && (
                        <span className="block text-[11px] text-gray-400 font-mono">{detailHeader.rekam_medis_no}</span>
                      )}
                    </p>
                  </div>

                  {/* Sales Order induk — PRJ pada dasarnya menempel di sebuah SO */}
                  <div>
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">Sales Order</label>
                    <p className="text-[13px] text-gray-700">
                      {detailHeader.so_no
                        ? <><span className="font-mono text-brand-600">{detailHeader.so_no}</span>
                            <span className="block text-[11px] text-gray-400">{detailHeader.so_status}{detailHeader.so_tanggal ? ` · ${detailHeader.so_tanggal}` : ''}</span></>
                        : <span className="text-gray-300">— belum tertaut SO</span>}
                    </p>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">Status</label>
                    <p className="text-[13px]">
                      <span className={cn('px-1.5 py-0.5 rounded text-[11px] font-medium', STATUS_COLOR[detailHeader.status] ?? 'bg-gray-100 text-gray-600')}>
                        {STATUS_LABEL[detailHeader.status] ?? detailHeader.status}
                      </span>
                      {detailHeader.approval_aktif && detailHeader.status === 'open' && (
                        <span className="block text-[11px] text-amber-600 mt-0.5">Perlu approval sebelum posting</span>
                      )}
                    </p>
                  </div>

                  {/* Jejak pembalikan (gap 5.4) */}
                  {(detailHeader.reversed_by || detailHeader.reverse_of) && (
                    <div className="lg:col-span-2">
                      <label className="block text-[11px] font-medium text-gray-500 mb-1">Pembalikan</label>
                      <p className="text-[13px] text-gray-700">
                        {detailHeader.reverse_of && <>Pembalik dari <span className="font-mono text-purple-700">{detailHeader.reverse_of}</span></>}
                        {detailHeader.reversed_by && <>Sudah dibalik oleh <span className="font-mono text-purple-700">{detailHeader.reversed_by}</span></>}
                      </p>
                    </div>
                  )}

                  {/* Jejak reversal dari retur POS — jalur terpisah dari reverse
                      manual di atas: PRJ kembali 'open' (bisa di-picking ulang),
                      tidak ada dokumen pembalik, tapi retur yang membalikkannya
                      tetap harus tampak (gap traceability, checklist §4). */}
                  {detailHeader.pos_reverse_ref && (
                    <div className="lg:col-span-2">
                      <label className="block text-[11px] font-medium text-gray-500 mb-1">Dibalik oleh Retur POS</label>
                      <p className="text-[13px] text-gray-700">
                        Retur <span className="font-mono text-pink-700">{detailHeader.pos_reverse_ref}</span>
                        {detailHeader.pos_reversed_by && <> oleh {detailHeader.pos_reversed_by}</>}
                        {detailHeader.pos_reversed_at && <> — {detailHeader.pos_reversed_at}</>}
                        {detailHeader.status === 'open' && <span className="text-gray-400"> (kembali terbuka, bisa di-picking ulang)</span>}
                      </p>
                    </div>
                  )}

                  {/* Jejak approval (gap 6.1) */}
                  {(detailHeader.approval_requested_by || detailHeader.approved_by) && (
                    <div className="lg:col-span-2">
                      <label className="block text-[11px] font-medium text-gray-500 mb-1">Approval</label>
                      <p className="text-[12px] text-gray-600">
                        {detailHeader.approval_requested_by && <>Diajukan {detailHeader.approval_requested_by}{detailHeader.approval_requested_at ? ` · ${formatDateTime(detailHeader.approval_requested_at)}` : ''}</>}
                        {detailHeader.approved_by && <span className="block text-emerald-700">Disetujui {detailHeader.approved_by}{detailHeader.approved_at ? ` · ${formatDateTime(detailHeader.approved_at)}` : ''}</span>}
                      </p>
                    </div>
                  )}

                  {/* Tanggal posting — boleh backdate, ditolak server bila periodenya sudah ditutup */}
                  <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-end gap-2 pt-1 border-t border-gray-100">
                    <div>
                      <label className="block text-[11px] font-medium text-gray-500 mb-1 mt-2">
                        Tanggal Posting {detailHeader.editable && canUpdate && <span className="text-red-500">*</span>}
                      </label>
                      <input type="date" value={tanggalPosting} disabled={!detailHeader.editable || !canUpdate}
                        min={detailHeader.locked_date ? nextDay(detailHeader.locked_date) : undefined}
                        onChange={e => setTanggalPosting(e.target.value)}
                        className="h-8 border border-gray-300 rounded px-2 text-[13px] text-gray-700 focus:outline-none focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-400" />
                    </div>
                    <p className="text-[11px] text-gray-400 ml-auto">
                      {detailHeader.locked_date
                        ? <>Periode terkunci s/d <span className="font-medium text-gray-500">{detailHeader.locked_date}</span> — tanggal harus setelahnya.</>
                        : 'Kosongkan perubahan untuk memposting dengan tanggal hari ini.'}
                    </p>
                  </div>
                </div>
                  </div>
                </div>
              </div>
            )}

            {detailGroups.map((grp, gi) => {
              // Tombol "Add line" ikut hak Ubah — menambah bahan adalah
              // perubahan dokumen, sama seperti mengedit qty/gudang.
              const groupOpen = grp.lines.some(l => l.cabin_status === 'open') && canUpdate
              const grpNew = newLines.filter(l => l.cabinDtindakan === grp.cabinDtindakan)
              return (
                <div key={grp.cabinDtindakan}>
                  <ItemGrid.Toolbar
                    title={`Tindakan #${gi + 1} — Bahan`}
                    editable={groupOpen}
                    onAddLine={() => addNewLine(grp.cabinDtindakan)}
                    addLabel="Add line"
                    right={
                      <span className="text-[11px] text-gray-400">
                        id: {grp.cabinDtindakan} · {grp.lines.length + grpNew.length} item
                      </span>
                    }
                  />

                  <ItemGrid.Root>
                    <ItemGrid.Table
                      gridCols={DETAIL_GRID_COLS}
                      emptyMessage={<>Belum ada bahan. Klik <span className="font-medium text-brand-600">Add line</span> untuk menambahkan.</>}
                      header={
                        <>
                          <ItemGrid.Th />
                          <ItemGrid.Th>Pakai</ItemGrid.Th>
                          <ItemGrid.Th>Produk</ItemGrid.Th>
                          <ItemGrid.Th>Gudang</ItemGrid.Th>
                          <ItemGrid.Th>Satuan</ItemGrid.Th>
                          <ItemGrid.Th align="right">Proposal</ItemGrid.Th>
                          <ItemGrid.Th align="right">Actual</ItemGrid.Th>
                          <ItemGrid.Th align="right">Selisih</ItemGrid.Th>
                          <ItemGrid.Th align="right">Tersedia</ItemGrid.Th>
                          <ItemGrid.Th>Status</ItemGrid.Th>
                          <ItemGrid.Th />
                        </>
                      }
                    >
                      {/* Baris tersimpan — produk tidak dapat diubah, hanya gudang & jumlah */}
                      {grp.lines.map((d, i) => {
                        // Tanpa privilege 'U' baris ditampilkan read-only —
                        // percuma membiarkan user mengetik kalau Simpan-nya
                        // akan ditolak server dengan 403.
                        const editable = d.cabin_status === 'open' && canUpdate
                        const ed = edits[d.cabin_id] ?? { jumlah: d.cabin_jumlah, gudang: d.cabin_gudang ?? '', dipakai: d.cabin_alternatif !== 'true' }
                        // Ditandai Validasi/Post terakhir sebagai stok tidak cukup.
                        // Begitu centang "Pakai" dilepas, baris tidak lagi
                        // dikonsumsi saat Post (server pun melewatinya), jadi
                        // tandanya langsung hilang tanpa menunggu Validasi ulang.
                        const stokKurang = barisKurang.has(String(d.cabin_id)) && ed.dipakai
                        // Tanda merah LIVE — dihitung langsung dari stok tersedia
                        // di layar, tanpa menunggu klik Validasi/Post. Sama dengan
                        // kondisi "Tersedia" di kolom bawah, supaya baris yang baru
                        // dicentang "Pakai" dengan stok 0 langsung kelihatan.
                        const stokKurangLive = editable && ed.dipakai && Number(d.available_physical) < Number(ed.jumlah)
                        const tandaMerah = stokKurang || stokKurangLive
                        return (
                          <ItemGrid.Row key={d.cabin_id} gridCols={DETAIL_GRID_COLS}
                            selected={selectedLine === d.cabin_id} onSelect={() => setSelectedLine(d.cabin_id)}
                            // Latar merah menang atas gaya selected/hover bawaan Row
                            // (className disisipkan paling akhir), tapi baris terpilih
                            // tetap dibedakan lewat rona yang sedikit lebih pekat.
                            className={cn(tandaMerah && (selectedLine === d.cabin_id
                              ? 'bg-red-100 hover:bg-red-100'
                              : 'bg-red-50 hover:bg-red-100'))}>
                            {/* Nomor baris TERSIMPAN (cabin_line_number), bukan posisi
                                array — supaya nomornya tetap sama tiap dokumen dibuka
                                dan cocok dengan hasil cetak. Fallback ke posisi hanya
                                untuk data lama yang belum ter-backfill. */}
                            <ItemGrid.Cell className="text-[11px] text-gray-400 justify-center select-none">
                              {Number(d.cabin_line_number) || i + 1}
                            </ItemGrid.Cell>

                            {/* Pakai — tercentang = bahan dikonsumsi saat Post (cabin_alternatif='false') */}
                            <ItemGrid.Cell className="justify-center" onMouseDown={e => e.stopPropagation()}>
                              <input type="checkbox" checked={ed.dipakai} disabled={!editable}
                                onChange={e => setEdit(d.cabin_id, { dipakai: e.target.checked })}
                                title={ed.dipakai ? 'Bahan dipakai — ikut mengurangi stok saat Post' : 'Bahan tidak dipakai — dilewati saat Post'}
                                className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600 focus:ring-brand-400 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed" />
                            </ItemGrid.Cell>

                            {/* Produk — readonly, tidak dapat diganti pada baris tersimpan.
                                Kode item dapat diklik → Inventory 360 (kartu average
                                cost & on-hand). Modal detail ini tercatat di URL (?doc=),
                                jadi tombol Kembali di sana memulihkan modal apa adanya. */}
                            <ItemGrid.Cell className="min-w-0">
                              <span className="truncate">
                                {d.produk_kode && (
                                  <button type="button"
                                    onMouseDown={e => e.stopPropagation()}
                                    onClick={e => {
                                      e.stopPropagation()
                                      navigate(`/inventory/detail?produk_id=${d.cabin_produk}`
                                        + `&kode=${encodeURIComponent(d.produk_kode ?? '')}`
                                        + `&nama=${encodeURIComponent(d.produk_nama ?? '')}`
                                        + `&cabang=${encodeURIComponent(d.cabin_cabang ?? detailHeader?.cabang ?? '')}`)
                                    }}
                                    className="text-brand-600 text-[11px] font-mono mr-1 hover:underline"
                                    title="Lihat Inventory 360 (kartu average cost & on-hand)">
                                    [{d.produk_kode}]
                                  </button>
                                )}
                                {d.produk_nama ?? '-'}
                              </span>
                            </ItemGrid.Cell>

                            {/* Gudang */}
                            {editable ? (
                              <select value={ed.gudang} onChange={e => setEdit(d.cabin_id, { gudang: e.target.value })}
                                className={cn(cellInputCls, 'border-r border-gray-300 pl-1.5 pr-5')}>
                                <option value="">— Pilih —</option>
                                {gudangOpts.map(g => (<option key={g.value} value={g.value}>{g.label}</option>))}
                                {ed.gudang && !gudangOpts.some(g => g.value === ed.gudang) && <option value={ed.gudang}>{d.cabin_gudang_nama ?? ed.gudang}</option>}
                              </select>
                            ) : (
                              <ItemGrid.Cell className="text-gray-500">{d.cabin_gudang_nama ?? d.cabin_gudang ?? '-'}</ItemGrid.Cell>
                            )}

                            {/* Satuan — mengikuti produk, readonly */}
                            <ItemGrid.Cell className="text-gray-500">{d.satuan_kode ?? '-'}</ItemGrid.Cell>

                            {/* Proposal — qty standar dari BOM, TIDAK dapat diedit */}
                            <ItemGrid.Cell align="right" className="text-gray-400">
                              <span title="Qty standar dari resep (BOM). Dikunci saat PRJ dibuat.">
                                {d.cabin_jumlah_proposal ?? '-'}
                              </span>
                            </ItemGrid.Cell>

                            {/* Actual — qty yang benar-benar dipakai */}
                            {editable ? (
                              <input type="number" min={0} step="any" value={ed.jumlah}
                                onChange={e => { const n = parseFloat(e.target.value); setEdit(d.cabin_id, { jumlah: e.target.value === '' ? '' : (isNaN(n) || n < 0 ? '0' : e.target.value) }) }}
                                className={cn(cellInputCls, 'border-r border-gray-300 text-right')} />
                            ) : (
                              <ItemGrid.Cell align="right" className="text-gray-500">{d.cabin_jumlah}</ItemGrid.Cell>
                            )}

                            {/* Selisih actual − proposal: merah kalau boros, hijau kalau hemat */}
                            {(() => {
                              const prop = Number(d.cabin_jumlah_proposal ?? 0)
                              const act = Number(editable ? (ed.jumlah || 0) : d.cabin_jumlah)
                              const selisih = act - prop
                              return (
                                <ItemGrid.Cell align="right" className={cn(
                                  'text-[12px]',
                                  Math.abs(selisih) < 1e-9 ? 'text-gray-300'
                                    : selisih > 0 ? 'text-red-600 font-medium' : 'text-emerald-600',
                                )}>
                                  <span title={selisih > 0 ? 'Pemakaian melebihi standar BOM' : selisih < 0 ? 'Pemakaian di bawah standar BOM' : 'Sesuai standar BOM'}>
                                    {Math.abs(selisih) < 1e-9 ? '—' : (selisih > 0 ? '+' : '') + selisih.toLocaleString('id-ID')}
                                  </span>
                                </ItemGrid.Cell>
                              )
                            })()}

                            {/* Tersedia = on-hand − reservasi dokumen LAIN.
                                Merah  : stok ditahan dokumen lain → Simpan ditolak.
                                Amber  : stok fisik memang belum ada → Simpan boleh,
                                         tapi Post akan gagal sampai barang diterima. */}
                            {(() => {
                              const avail = Number(d.available_physical)
                              const onHand = Number(d.on_hand)
                              const reservedLain = onHand - avail
                              const kurang = stokKurangLive
                              const diblokir = kurang && reservedLain > 0
                              return (
                                <ItemGrid.Cell align="right" className={cn(
                                  'text-[12px]',
                                  stokKurang || diblokir ? 'text-red-600 font-medium' : kurang ? 'text-amber-600' : 'text-gray-500',
                                )}>
                                  <span title={
                                    // Verdict server (Validasi/Post) didahulukan: itu hasil
                                    // pengecekan yang sebenarnya, bukan perkiraan di layar.
                                    stokKurang
                                      ? 'Validasi/Post terakhir: stok bahan ini tidak mencukupi. Kurangi qty, ganti gudang, atau lepas centang Pakai.'
                                      : diblokir
                                        ? `Stok fisik ${onHand}, ${reservedLain} ditahan dokumen lain → tersedia ${avail}. Simpan akan ditolak.`
                                        : kurang
                                          ? `Stok fisik ${onHand} belum mencukupi. Baris tetap dapat disimpan, tetapi Post akan gagal sampai barang diterima.`
                                          : `Stok fisik ${onHand} · tersedia setelah reservasi dokumen lain ${avail}`
                                  }>
                                    {avail.toLocaleString('id-ID')}
                                  </span>
                                </ItemGrid.Cell>
                              )
                            })()}

                            <ItemGrid.Cell>
                              <span className={cn('px-1.5 py-0.5 rounded text-[11px] font-medium', STATUS_COLOR[d.cabin_status] ?? 'bg-gray-100 text-gray-600')}>{d.cabin_status}</span>
                            </ItemGrid.Cell>

                            {/* Baris tersimpan tidak dapat dihapus — cukup lepas centang Pakai */}
                            <span className="flex items-center justify-center" title="Baris tersimpan tidak dapat dihapus. Lepas centang Pakai agar tidak dikonsumsi saat Post.">
                              <Lock className="w-3.5 h-3.5 text-gray-300" />
                            </span>
                          </ItemGrid.Row>
                        )
                      })}

                      {/* Baris bahan baru — produk masih dapat dipilih & baris dapat dibuang */}
                      {grpNew.map((l, i) => (
                        <ItemGrid.Row key={l.key} gridCols={DETAIL_GRID_COLS}
                          selected={selectedLine === l.key} onSelect={() => setSelectedLine(l.key)}>
                          {/* Baris baru melanjutkan nomor TERTINGGI yang tersimpan —
                              sama dengan nomor yang nanti diberikan server saat
                              disimpan, jadi angkanya tidak berubah setelah Simpan. */}
                          <ItemGrid.Cell className="text-[11px] text-gray-400 justify-center select-none">
                            {grp.lines.reduce((m, r) => Math.max(m, Number(r.cabin_line_number) || 0), grp.lines.length) + i + 1}
                          </ItemGrid.Cell>

                          <ItemGrid.Cell className="justify-center" onMouseDown={e => e.stopPropagation()}>
                            <input type="checkbox" checked={l.dipakai}
                              onChange={e => setNewLine(l.key, { dipakai: e.target.checked })}
                              className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600 focus:ring-brand-400 cursor-pointer" />
                          </ItemGrid.Cell>

                          <GridSearchTrigger<ProdukOption>
                            displayValue={l.produk_nama}
                            placeholder="Ketik atau cari bahan..."
                            searchPlaceholder="Ketik nama / kode produk..."
                            onSearch={searchProduk}
                            onSelect={picked => {
                              const opt = picked.data
                              if (!opt) return
                              setNewLine(l.key, {
                                produk_id: opt.value, produk_kode: opt.produk_kode, produk_nama: opt.label,
                                satuan_id: opt.satuan_id ?? '', satuan_kode: opt.satuan_kode ?? '',
                              })
                            }}
                            className="border-r border-gray-300"
                          />

                          <select value={l.gudang} onChange={e => setNewLine(l.key, { gudang: e.target.value })}
                            className={cn(cellInputCls, 'border-r border-gray-300 pl-1.5 pr-5')}>
                            <option value="">— Pilih —</option>
                            {gudangOpts.map(g => (<option key={g.value} value={g.value}>{g.label}</option>))}
                          </select>

                          <ItemGrid.Cell className="text-gray-500">{l.satuan_kode || '-'}</ItemGrid.Cell>

                          {/* Bahan di luar BOM tidak punya proposal standar */}
                          <ItemGrid.Cell align="right" className="text-gray-300">
                            <span title="Bahan tambahan di luar BOM">—</span>
                          </ItemGrid.Cell>

                          <input type="number" min={0} step="any" value={l.jumlah}
                            onChange={e => setNewLine(l.key, { jumlah: e.target.value })}
                            className={cn(cellInputCls, 'border-r border-gray-300 text-right')} />

                          <ItemGrid.Cell align="right" className="text-gray-300 text-[12px]">—</ItemGrid.Cell>

                          {/* Tersedia baru diketahui setelah baris tersimpan & dicek server */}
                          <ItemGrid.Cell align="right" className="text-gray-300 text-[12px]">—</ItemGrid.Cell>

                          <ItemGrid.Cell>
                            <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-amber-100 text-amber-700">baru</span>
                          </ItemGrid.Cell>

                          <button type="button" onClick={() => removeNewLine(l.key)}
                            title="Buang baris ini"
                            className="text-gray-400 hover:text-red-500 transition-colors flex items-center justify-center">
                            <X className="w-4 h-4" />
                          </button>
                        </ItemGrid.Row>
                      ))}
                    </ItemGrid.Table>
                  </ItemGrid.Root>
                </div>
              )
            })}

            {/* ── Hasil Validasi (pola Movement Journal / Transfer) ──
                Panel menetap, bukan toast: hasilnya tetap terbaca sambil user
                membenahi baris. Otomatis hilang begitu ada baris yang diubah
                (lihat validateShown), supaya tidak pernah ada verdict lama yang
                terbaca sebagai penilaian atas data yang sudah berbeda. */}
            {validateShown && (
              <div className={cn('border rounded-lg overflow-hidden',
                validateShown.ok ? 'border-emerald-200 bg-emerald-50/40' : 'border-red-200 bg-red-50/40')}>
                <div className="flex items-start gap-2 px-3 py-2">
                  {validateShown.ok
                    ? <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                    : <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />}
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-[13px] font-medium', validateShown.ok ? 'text-emerald-800' : 'text-red-700')}>
                      {validateShown.message}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {validateShown.ok
                        ? <>Uji coba saja — belum ada data yang berubah. Klik <strong>Post</strong> untuk memposting sungguhan.
                            {validateShown.hpp > 0 && <> Estimasi HPP <strong>Rp {validateShown.hpp.toLocaleString('id-ID')}</strong>.</>}</>
                        : <>Belum ada data yang berubah. Perbaiki baris bertanda merah lalu jalankan <strong>Validasi</strong> lagi.</>}
                    </p>
                  </div>
                  <button type="button" onClick={() => setValidateResult(null)}
                    title="Tutup hasil validasi"
                    className="text-gray-400 hover:text-gray-600 flex-shrink-0">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {validateShown.lines.length > 0 && (
                  <div className={cn('border-t bg-white/70 overflow-x-auto',
                    validateShown.ok ? 'border-emerald-200' : 'border-red-200')}>
                    <table className="w-full text-[12px]">
                      <thead>
                        <tr className="text-gray-500 text-[11px] uppercase tracking-wide border-b border-gray-200">
                          <th className="text-left px-3 py-1.5 whitespace-nowrap">Bahan</th>
                          <th className="text-right px-3 py-1.5 whitespace-nowrap">Qty</th>
                          <th className="text-left px-3 py-1.5 whitespace-nowrap">Gudang</th>
                          <th className="text-right px-3 py-1.5 whitespace-nowrap">Stok</th>
                        </tr>
                      </thead>
                      <tbody>
                        {validateShown.lines.map((l, i) => {
                          const after = Number(l.stok_after)
                          return (
                            <tr key={i} className="border-b border-gray-100 last:border-b-0">
                              <td className="px-3 py-1.5">
                                <span className="text-gray-800">{l.produk_nama}</span>
                                {l.produk_kode && <span className="text-gray-400 ml-1.5 font-mono text-[11px]">{l.produk_kode}</span>}
                              </td>
                              {/* Picking List selalu MENGURANGI stok → tanda minus. */}
                              <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                                <span className="text-red-600">-{Number(l.qty_base).toLocaleString('id-ID')}</span>
                                {l.satuan_dasar && <span className="text-gray-400 ml-1">{l.satuan_dasar}</span>}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-gray-600 whitespace-nowrap">{l.gudang}</td>
                              <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                                <span className="text-gray-400">{Number(l.stok_before).toLocaleString('id-ID')}</span>
                                <span className="text-gray-400 mx-1">→</span>
                                <span className={cn('font-medium', !l.cukup || after < 0 ? 'text-red-600' : 'text-gray-800')}>
                                  {after.toLocaleString('id-ID')}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ── Gap 6.6: Lampiran ── */}
            <div>
              <ItemGrid.Toolbar
                title="Lampiran"
                editable={canUpdate}
                onAddLine={() => fileInputRef.current?.click()}
                addLabel={uploading ? 'Mengupload...' : 'Upload file'}
                addLineDisabled={uploading}
                right={<span className="text-[11px] text-gray-400">JPG, PNG, WEBP, atau PDF · maks 5 MB</span>}
              />
              <input ref={fileInputRef} type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0]
                  if (f) uploadAttachment(f)
                  e.target.value = ''   // izinkan pilih file yang sama lagi
                }} />

              <ItemGrid.Root>
                <div className="divide-y divide-gray-200">
                  {attachments.length === 0 ? (
                    <p className="py-5 text-center text-[12px] text-gray-400">Belum ada lampiran.</p>
                  ) : attachments.map(a => (
                    <div key={a.attachment_id} className="flex items-center gap-2 px-2.5 py-1.5 text-[12.5px]">
                      <Paperclip size={13} className="text-gray-400 flex-shrink-0" />
                      <a href={`${API_ORIGIN}/${a.file_path}`} target="_blank" rel="noreferrer"
                        className="text-brand-600 hover:underline truncate flex-1">{a.file_name}</a>
                      <span className="text-[11px] text-gray-400 flex-shrink-0">
                        {a.file_size ? `${(a.file_size / 1024).toFixed(0)} KB` : ''}
                        {a.uploaded_by ? ` · ${a.uploaded_by}` : ''}
                      </span>
                      {canUpdate && (
                        <button type="button" onClick={() => deleteAttachment(a.attachment_id)}
                          title="Hapus lampiran"
                          className="text-gray-400 hover:text-red-500 transition-colors flex-shrink-0">
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </ItemGrid.Root>
            </div>

            {/* Jejak pembatalan — siapa, kapan, kenapa. */}
            {detailHeader?.status === 'canceled' && detailHeader.cancel_reason && (
              <div className="border border-red-200 bg-red-50 rounded-md px-3 py-2">
                <p className="text-[12px] text-red-700">
                  <span className="font-medium">Dibatalkan oleh {detailHeader.canceled_by ?? '-'}</span>
                  {detailHeader.canceled_at && <> pada {formatDateTime(detailHeader.canceled_at)}</>}
                </p>
                <p className="text-[12px] text-red-600 mt-0.5">Alasan: {detailHeader.cancel_reason}</p>
              </div>
            )}

            {detailHeader && (
              <p className="text-[11px] text-gray-400">
                Dibuat oleh {detailHeader.dibuat_oleh ?? '-'} pada {formatDateTime(detailHeader.dibuat_pada)}
                {detailHeader.diubah_oleh && (<> · Terakhir diubah oleh {detailHeader.diubah_oleh} pada {formatDateTime(detailHeader.diubah_pada)}</>)}
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* ── Confirm Post ── */}
      <ConfirmDialog open={confirmPost} onClose={() => setConfirmPost(false)} onConfirm={executePost}
        title="Post Picking List"
        message={`Post ${selectedOpenCount} picking list terpilih? Stok gudang berkurang (FIFO), pemakaian bahan & jurnal COGS dicatat, status → Posted. Tidak dapat dibatalkan.`}
        confirmText="Post" loading={posting} />

      {/* ── Confirm Post dari modal detail ──
          Rinci efeknya karena Post tidak dapat dibatalkan: bahan terpotong,
          jurnal terbentuk, dan status baris berubah permanen. */}
      <ConfirmDialog open={confirmPostDetail} onClose={() => setConfirmPostDetail(false)} onConfirm={executePostDetail}
        title={`${detailHeader?.approval_aktif ? 'Ajukan Approval' : 'Post Picking List'} — ${detailNumb}`}
        message={
          <div className="flex flex-col gap-2">
            {detailHeader?.approval_aktif ? (
              <p>
                Ajukan <span className="font-medium">{detailPakaiCount} bahan</span> (total qty {detailQtyTotal}) untuk
                disetujui? Dokumen <span className="font-medium">belum diposting</span> sampai approver menyetujui —
                stok belum berkurang sama sekali.
              </p>
            ) : (
              <p>
                Post <span className="font-medium">{detailPakaiCount} bahan</span> (total qty {detailQtyTotal}) dengan
                tanggal <span className="font-medium">{tanggalPosting || 'hari ini'}</span>?
              </p>
            )}
            <ul className="list-disc pl-4 space-y-0.5 text-[12.5px] text-gray-600">
              <li>Stok gudang berkurang, layer FIFO dikonsumsi</li>
              <li>Pemakaian bahan &amp; HPP dicatat per layer</li>
              <li>Jurnal COGS dibentuk (Dr Work in Process / Cr Inventory)</li>
              <li>Reservasi stok dilepas, status baris → Posted</li>
            </ul>
            {unsavedChanges && (
              <p className="text-[12.5px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                Ada perubahan yang belum disimpan. Post memakai data tersimpan, bukan yang tampil di layar —
                klik Simpan dulu bila perubahan itu ingin ikut diposting.
              </p>
            )}
            <p className="text-[12.5px] text-gray-500">Tindakan ini tidak dapat dibatalkan.</p>
          </div>
        }
        confirmText="Post" loading={posting} />

      {/* ── Gap 6.1: Confirm Approve ── */}
      <ConfirmDialog open={confirmApprove} onClose={() => setConfirmApprove(false)} onConfirm={runApprove}
        title={`Setujui & Post — ${detailNumb}`}
        message={
          <div className="flex flex-col gap-2">
            <p>Setujui pengajuan ini? Dokumen akan <span className="font-medium">langsung diposting</span> setelah disetujui.</p>
            <ul className="list-disc pl-4 space-y-0.5 text-[12.5px] text-gray-600">
              <li>Stok berkurang & layer FIFO dikonsumsi</li>
              <li>Jurnal COGS dibentuk, reservasi dilepas</li>
            </ul>
            <p className="text-[12.5px] text-gray-500">Tindakan ini tidak dapat dibatalkan.</p>
          </div>
        }
        confirmText="Setujui & Post" loading={posting} />

      {/* ── Gap 6.1: Confirm Reject ── */}
      <ConfirmDialog open={confirmReject} onClose={() => setConfirmReject(false)} onConfirm={runReject}
        title={`Tolak Pengajuan — ${detailNumb}`}
        message={
          <div className="flex flex-col gap-2">
            <p>Tolak pengajuan ini? Status kembali ke <span className="font-medium">Open</span> agar pengaju dapat memperbaiki.</p>
            <label className="block">
              <span className="block text-[11px] font-medium text-gray-500 mb-1">Alasan (opsional)</span>
              <textarea value={rejectNote} onChange={e => setRejectNote(e.target.value)} rows={2}
                placeholder="mis. qty tidak sesuai pemakaian"
                className="w-full border border-gray-300 rounded px-2 py-1.5 text-[13px] resize-none focus:outline-none focus:border-brand-400" />
            </label>
          </div>
        }
        confirmText="Tolak" variant="danger" loading={posting} />

      {/* ── Gap 5.4: Confirm Reverse ── */}
      <ConfirmDialog open={confirmReverse} onClose={() => setConfirmReverse(false)} onConfirm={runReverse}
        title={`Reverse — ${detailNumb}`}
        message={
          <div className="flex flex-col gap-2">
            <p>Buat dokumen <span className="font-medium">PRJ pembalik</span> untuk membatalkan posting ini?</p>
            <ul className="list-disc pl-4 space-y-0.5 text-[12.5px] text-gray-600">
              <li>PRJ baru dibuat dan langsung diposting sebagai pembalik</li>
              <li>Stok dikembalikan, layer FIFO diisi ulang</li>
              <li>Jurnal balik dibentuk (arah dibalik dari jurnal asal)</li>
              <li>Dokumen asli <span className="font-medium">tetap utuh</span> — hanya ditandai sudah dibalik</li>
            </ul>
            <p className="text-[12.5px] text-gray-500">Setiap dokumen hanya dapat dibalik satu kali.</p>
          </div>
        }
        confirmText="Buat Pembalik" loading={posting} />

      {/* ── Confirm Batal — alasan WAJIB diisi (gap: dulu bisa batal tanpa
          alasan & tanpa jejak siapa/kenapa). Satu alasan berlaku untuk
          semua dokumen terpilih, baik batal 1 dokumen maupun massal. ── */}
      <ConfirmDialog
        open={confirmBatal}
        onClose={() => { setConfirmBatal(false); setBatalAlasan('') }}
        onConfirm={executeBatal}
        title="Batalkan Picking List"
        message={
          <div className="flex flex-col gap-2">
            <p>
              Batalkan <span className="font-medium">{selectedOpenCount} picking list</span> terpilih? Status baris open
              menjadi Batal. Hanya berlaku untuk yang belum diposting.
            </p>
            <label className="block">
              <span className="block text-[11px] font-medium text-gray-500 mb-1">
                Alasan pembatalan <span className="text-red-500">*</span>
              </span>
              <textarea value={batalAlasan} onChange={e => setBatalAlasan(e.target.value)} rows={2} autoFocus
                placeholder="mis. salah input treatment, permintaan dokter dibatalkan"
                className="w-full border border-gray-300 rounded px-2 py-1.5 text-[13px] resize-none focus:outline-none focus:border-brand-400" />
            </label>
          </div>
        }
        confirmText="Batalkan" variant="danger" loading={canceling}
        confirmDisabled={!batalAlasan.trim()} />

      <UserAuditTrailModal open={auditOpen} onClose={() => setAuditOpen(false)} modul="PickingList" />
    </div>
  )
}
