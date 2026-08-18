import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2, Search, Save, Send, Stethoscope, ShoppingCart, Package, CreditCard, Maximize2, RotateCcw, Percent, Users, FolderOpen, Ticket, X, Gift, Cake, ChevronDown, Loader2, StickyNote, ListChecks, Lock, User, BookOpen, History, PackageSearch, Keyboard, Tag, Receipt, ArrowLeftRight } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { usePermissions } from '@/context/PermissionContext'
import { cn } from '@/lib/utils'
import { PageHeader, Toolbar, ToolbarButton, ToolbarMenu, ToolbarMenuItem, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import PosReceiptModal from '@/components/ui/pos-receipt-modal'
import { SelectSearch } from '@/components/ui/select-search'
import ShiftModal from './ShiftModal'
import PosJournalModal from './PosJournalModal'
import PosShiftListModal from './PosShiftListModal'
import PosDiskonModal from './PosDiskonModal'
import PosGvKwitansiModal from './PosGvKwitansiModal'
import ExchangeSearchModal, { type ExchangeReturnPick } from './ExchangeSearchModal'
import PosStockModal from './PosStockModal'
import { deviceLabel, type MyAccess } from './pos-shift-shared'

// ─── Types ────────────────────────────────────────────────────────────────────

type SaleType = 'Retail' | 'Treatment' | 'Paket' | 'Gift Voucher'
type LineType = 'Treatment' | 'Produk' | 'Paket' | 'Gift Voucher'
type GvAction = 'Issued' | 'TopUp'
type DiskonType = 'None' | 'Rupiah' | 'Persen'
type PayType = 'Cash' | 'Card' | 'Transfer' | 'Gift Voucher' | 'Other'

interface PosLine {
  key:         number
  type:        LineType
  ref_id:      string
  kode:        string
  nama:        string
  satuan:      string
  gudang:      string
  kategori:    string
  qty:         string
  harga:       number
  diskon_type: DiskonType
  diskon_value:number
  diskon_ref:  string
  diskon_auto: boolean      // true → diskon di-set otomatis oleh mesin All Diskon (boleh dioverride kasir)
  diskon_ta:   boolean      // true → diskon di-set oleh Trade Agreement (Birthday Discount); mengunci baris dari All Diskon, tapi tetap bisa dioverride manual kasir
  diskon_ta_excluded: boolean // true → kasir sengaja "Remove Trade Agreement" dari baris ini; TA tidak akan diterapkan lagi ke baris ini sampai kode/qty berubah (reset saat updateLine kode/qty)
  sales_group: string
  sales_group2:string      // Sales Group 2 (opsional, default kosong)
  nurse:       string
  dtindakan:   string
  rmtm:        string
  cabin_numb:  string
  source:      'Manual' | 'RekamMedis'
  locked:      boolean
  selected:    boolean
  rmp_id:      string        // id rekam_medis_produk (utk flag dibeli/tidak saat post); '' bila bukan saran RM
  ppn:         string        // Paket: 'Yes'/'No' dari released_product_price (harga sudah termasuk PPN bila 'Yes')
  // Dikirim ke server sbg jejak baris, TAPI BUKAN sumber tarif PPN. Tarif diambil
  // dari app_setting 'ppn_penjualan_rate' (state `ppnRate`) baik di sini maupun di
  // backend; `ppn` ('Yes'/'No') yang menentukan baris kena PPN atau tidak.
  ppn_rate:    string
  sumber:      'S' | 'AP'    // Treatment: Satuan (ditagih normal) atau Ambil Paket (exclude dari tagihan)
  sumber_matched: string     // ringkasan: kpaket_salesorder paket pertama yg dialokasi (kompat lama); '' bila belum dipotong
  paket_alloc: PaketAlloc[]  // detail alokasi pemotongan paket per baris AP; total unit HARUS = qty. [] bila belum dipotong
  catatan:     string        // catatan bebas per baris (semua tipe & sumber); '' = tidak ada
  /** Tukar Barang: posline_id baris ASLI yang diretur (invoice lain, sudah
   * Invoiced). Hanya terisi di baris retur (qty negatif); undefined/0 di baris
   * jual biasa. Harga/diskon baris ini murni tampilan — server re-derive dari
   * baris asli saat Post (lihat Pos::validateExchangeLines()). */
  retur_of?:   number
}

// Satu alokasi = sekian unit dipotong dari satu kepemilikan paket customer.
interface PaketAlloc {
  salesorder: string        // kpaket_salesorder (identitas kepemilikan paket)
  paket_kode: string
  paket_nama: string
  unit: number              // jumlah unit dipotong dari paket ini
}

// Customer yang berhak memakai/redeem paket dari SO pembelian ini (tab Paket).
// Pembeli otomatis masuk sbg entri pertama; bisa ditambah pemakai lain manual.
interface PemakaiPaket {
  key: number
  cust_acc: string
  party_id: string
  nama: string
}

interface Payment {
  key: number
  method: string          // paymethod_kode terpilih
  type: PayType           // dari payment_method.paymethod_type
  amount: number
  ref: string
  // Detail per-type
  bank: string            // Card / Transfer — label rekening terpilih (histori)
  bank_account_id: string // Card / Transfer — FK bank_account.account_id (posting GL presisi)
  card_type: string       // Card: Debit / Credit
  no_kartu: string        // Card
  no_akun: string         // Transfer / Other
  vendor: string          // Other (payment_vendor)
  gv_no: string           // Gift Voucher
  atas_nama: string       // Gift Voucher (nama pemilik)
  gv_sisa: number         // Gift Voucher (info sisa)
}
interface PayMethodOpt { paymethod_id: string; paymethod_kode: string; paymethod_nama: string; paymethod_type: PayType; paymethod_akun: string | null; paymethod_vendor: string | null }
interface GvOption { gift_voucher_no: string; gift_voucher_sisa: string | number; atas_nama: string | null }
interface GvLookupResult { gift_voucher_no: string; gift_voucher_cust: string | null; gift_cabang: string | null; gift_voucher_sisa: string | number; gift_voucher_nilai: string | number; atas_nama: string | null }

interface UserOpt { value: string; label: string; user_pool: string }
interface PoolOpt { value: string; label: string }

interface RmRow {
  rmtm_id: string; rmtm_norm: string; rmtm_status: string
  cust_no: string | null; cust_nama: string | null; dokter_nama: string | null
}
interface RmMaster { rmtm_id: string; rmtm_norm: string; cust_no: string | null; cust_acc: string | null; cust_nama: string | null }
interface RmTindakan { rmt_id: string; rawat_id: string | null; rmt_treatmentkode: string | null; rmt_treatmentname: string | null; rmt_qty: string | null; rmt_price: string | null; rmt_resource: string | null; rmt_asistensi: string | null; asistensi_id: string | null; rpp_harga: string | null; rawat_kategori: string | null; rmt_sumber: string | null }
interface RmProduk { rmp_id: string; produk_id: string | null; rmp_kodeproduk: string | null; rmp_namaproduk: string | null; rmp_qty: string | null; rmp_referal: string | null; produk_satuan_pakai: string | null; rpp_harga: string | null }
interface RmCabin { cabin_numb: string; cabin_dtindakan: string; cabin_rawat: string; cabin_status: string }
interface CustResult { party_id: string; cust_nama: string; cust_acc: string | null; cust_hp: string | null }
interface ProdukResult { jenis: 'Produk' | 'Treatment'; item_id: string; item_kode: string; item_nama: string; satuan: string | null; kategori: string | null; harga: number | null }
interface PaketResult { item_id: string; item_kode: string; item_nama: string; harga: number | null; ppn: 'Yes' | 'No'; ppn_rate: number | null }
interface PoDetailRow { cabin_id: string; produk_kode: string | null; produk_nama: string | null; satuan_nama: string | null; cabin_jumlah: string; cabin_gudang: string | null; cabin_status: string }
interface RecallHeader {
  pos_id: string | number; pos_no: string; pos_type: string; pos_pool: string
  pos_rmtm: string | number | null; pos_rm_norm: string | null
  pos_price_group: string | number | null; pos_price_group_nama: string | null
  pos_cust_acc: string | null; pos_cust_no: string | null; pos_cust_nama: string | null
  pos_comment: string | null; pos_event: string | number | null
  pos_voucher_serial: string | null; pos_voucher_nama: string | null; pos_voucher_beban: string | number | null
  pos_gv_no: string | null; pos_gv_action: string | null
}
interface RecallPemakaiPaket { pemakai_cust_acc: string; pemakai_party_id: string | null; pemakai_nama: string | null }
interface RecallLine {
  posline_type: string; posline_pool: string | null; posline_ref_id: string | number | null
  posline_kode: string | null; posline_nama: string | null; posline_satuan: string | null
  posline_qty: string | number | null; posline_harga: string | number | null
  posline_diskon_value: string | number | null; posline_diskon_ref: string | null
  posline_diskon_source?: string | null; posline_ta_excluded?: string | null
  posline_sales_group: string | number | null; posline_sales_group2: string | number | null; posline_nurse: string | number | null
  posline_dtindakan: string | number | null; posline_cabin_numb: string | null
  posline_rmp_id: string | number | null; posline_source: string | null; posline_catatan: string | null
  posline_sumber?: string | null; posline_sumber_matched?: string | null
  posline_paket_alloc?: string | null
}

// Parse JSON alokasi paket tersimpan (dari recall) → PaketAlloc[]; toleran thd null/format rusak.
function parsePaketAlloc(raw: unknown): PaketAlloc[] {
  if (!raw || typeof raw !== 'string') return []
  try {
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr.map(a => ({
      salesorder: String(a?.salesorder ?? ''),
      paket_kode: String(a?.paket_kode ?? ''),
      paket_nama: String(a?.paket_nama ?? ''),
      unit: Number(a?.unit ?? 0) || 0,
    })).filter(a => a.salesorder && a.unit > 0)
  } catch { return [] }
}
interface RecallPayment {
  pay_method: string; pay_type: string | null; pay_amount: string | number | null; pay_ref: string | null
  pay_bank: string | null; pay_bank_account_id: string | number | null; pay_card_type: string | null; pay_no_kartu: string | null; pay_no_akun: string | null
  pay_vendor: string | null; pay_gv_no: string | null; pay_atas_nama: string | null
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function fmtRp(n: number): string { return n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) }
// Diskon: 0 bila tidak ada, (1.500) dengan kurung bila ada. Tukar Barang bisa
// membuat total diskon NET negatif (diskon baris retur > diskon baris jual
// pengganti) — tetap ditampilkan sbg magnitude (kurung tetap dipakai) supaya
// tidak menyembunyikan info diskon jadi "0" padahal ada nilai riil di kedua sisi.
function fmtDiskon(n: number): string { return n !== 0 ? `(${fmtRp(Math.abs(n))})` : '0' }
// Format tanggal yyyy-mm-dd → dd-mm-yyyy (untuk tampilan).
function fmtTglDMY(s: string | null): string {
  if (!s) return '-'
  const [y, m, d] = String(s).slice(0, 10).split('-')
  return (y && m && d) ? `${d}-${m}-${y}` : String(s)
}
function parseNum(s: string): number { return parseFloat(s.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '')) || 0 }
// Tampilkan pool tanpa prefix "Treatment " (mis. "Treatment Aesthetic" → "Aesthetic").
function poolLabel(label: string): string { return label.replace(/^Treatment\s+/i, '') }

// Tarif PPN penjualan sekarang berasal dari app_setting.ppn_penjualan_rate
// (Settings > Application Setting), dibaca ke state `ppnRate`. Konstanta ini
// hanya nilai sementara sebelum setting selesai dimuat.
const DEFAULT_PPN_RATE = 0.11

// Pilihan Tipe baris manual di tab Treatment (setting "Treatment Tanpa Rekam
// Medis" aktif). Menentukan jenis item yang dicari di kolom Item.
const LINE_TYPE_OPTS = [
  { value: 'Treatment', label: 'Treatment' },
  { value: 'Produk',    label: 'Produk' },
]

// Daftar pintasan kasir — sumber tunggal untuk handler & jendela bantuan (F1).
const SHORTCUTS: { key: string; label: string }[] = [
  { key: 'F1', label: 'Daftar pintasan ini' },
  { key: 'F2', label: 'Cek Stok Aktual' },
  { key: 'F3', label: 'Recall Order' },
  { key: 'F4', label: 'Bayar (buka pembayaran)' },
  { key: 'F6', label: 'Show Journal' },
  { key: 'F7', label: 'Daftar Shift' },
  { key: 'F8', label: 'Buka / Tutup Kas' },
  { key: 'F9', label: 'Clear (kosongkan form)' },
  { key: 'F10', label: 'Show Diskon' },
]

const SALE_TYPES: { value: SaleType; label: string; icon: React.ReactNode }[] = [
  { value: 'Retail',       label: 'Retail',       icon: <ShoppingCart className="w-3.5 h-3.5" /> },
  { value: 'Treatment',    label: 'Treatment',    icon: <Stethoscope className="w-3.5 h-3.5" /> },
  { value: 'Paket',        label: 'Paket',        icon: <Package className="w-3.5 h-3.5" /> },
  { value: 'Gift Voucher', label: 'Gift Voucher', icon: <Gift className="w-3.5 h-3.5" /> },
]

// ─── CurrencyInput ─────────────────────────────────────────────────────────────
// Input angka dengan pemisah ribuan yang di-format LIVE saat mengetik.
// Bagian bilangan bulat diberi titik ribuan, koma desimal dipertahankan.
function formatCurrencyTyping(raw: string): string {
  // Buang selain digit & koma; hanya satu koma diperbolehkan.
  let s = raw.replace(/[^\d,]/g, '')
  const firstComma = s.indexOf(',')
  if (firstComma !== -1) {
    s = s.slice(0, firstComma + 1) + s.slice(firstComma + 1).replace(/,/g, '')
  }
  const [intPart, decPart] = s.split(',')
  const intFmt = intPart ? Number(intPart).toLocaleString('id-ID') : ''
  if (s.includes(',')) return `${intFmt || '0'},${decPart ?? ''}`
  return intFmt
}

function CurrencyInput({ value, onCommit, disabled, className, placeholder, title }: {
  value: number
  onCommit: (n: number) => void
  disabled?: boolean
  className?: string
  placeholder?: string
  title?: string
}) {
  const [buf, setBuf] = useState<string | null>(null)
  const display = buf !== null ? buf : (value === 0 ? '' : value.toLocaleString('id-ID', { maximumFractionDigits: 2 }))
  return (
    <input
      type="text" inputMode="decimal" disabled={disabled} title={title}
      className={className}
      value={display}
      placeholder={placeholder}
      onFocus={() => setBuf(value === 0 ? '' : value.toLocaleString('id-ID', { maximumFractionDigits: 2 }))}
      onChange={e => setBuf(formatCurrencyTyping(e.target.value))}
      onBlur={() => {
        // Hanya commit bila nilai BENAR-BENAR berubah — sekadar focus lalu blur
        // tanpa mengetik apa pun (buf di-set sama dengan value saat onFocus)
        // tidak boleh memicu onCommit, karena pemanggil (kolom Diskon POS)
        // bisa mereset status "diskon otomatis" (Promo/Trade Agreement/M&M)
        // hanya karena commit yang sebenarnya tidak perlu ini.
        if (buf !== null) {
          const parsed = parseNum(buf)
          if (parsed !== value) onCommit(parsed)
        }
        setBuf(null)
      }}
    />
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

// Path halaman POS — acuan cek privilege dari permission user group.
const PAGE_PATH = '/pos'

export default function PosPage({ fullscreen = false }: { fullscreen?: boolean }) {
  const { user } = useAuth()
  const cabang = user?.user_cabang ?? ''
  // Hak C wajib untuk MEMBUAT transaksi: tambah baris, cari rekam medis,
  // simpan draft, dan bayar. Hak R saja → halaman hanya bisa dilihat.
  const { canDo } = usePermissions()
  const canCreate = canDo(PAGE_PATH, 'C')

  // ── Shift kasir (Store/Register/Terminal + buka-tutup kas) ──
  // access = device yg boleh dipakai user ini + shift yang sedang Open.
  // Dimuat sekali saat mount; di-refresh tiap buka/tutup shift dan tiap post.
  const [shiftAccess, setShiftAccess] = useState<MyAccess | null>(null)
  const [shiftModalOpen, setShiftModalOpen] = useState(false)

  // Dropdown "Action" di header (Show Journal / Shifts / Full Screen / Clear / Hapus).
  const [actionDropOpen, setActionDropOpen] = useState(false)
  const actionDropRef = useRef<HTMLDivElement>(null)
  const [journalOpen, setJournalOpen]     = useState(false)
  const [shiftListOpen, setShiftListOpen] = useState(false)
  const [diskonListOpen, setDiskonListOpen] = useState(false)
  const [gvKwitansiOpen, setGvKwitansiOpen] = useState(false)
  // true = customer terpilih punya GV dan/atau Kwitansi dengan sisa saldo — dipakai
  // supaya tombol "Cek GV/Kwitansi" menyala (outline brand) sebagai penanda visual.
  const [hasGvKwitansi, setHasGvKwitansi] = useState(false)
  const [exchangeSearchOpen, setExchangeSearchOpen] = useState(false)
  const [stockOpen, setStockOpen]         = useState(false)
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false)

  // Kunci idempotensi transaksi berjalan. Dibuat sekali, dipakai untuk SEMUA
  // percobaan simpan transaksi yang sama (termasuk retry karena jaringan), lalu
  // di-regenerate setelah transaksi benar-benar tersimpan / form direset.
  const newIdemKey = () =>
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const idemKeyRef = useRef<string>(newIdemKey())

  // Lama shift berjalan, di-tick tiap menit — jadi penanda halus kalau shift
  // kelamaan belum ditutup (mis. kasir lupa tutup kas semalaman).
  const [shiftOpenSince, setShiftOpenSince] = useState('')

  // Label device untuk breadcrumb. Prioritas: device dari shift yang sedang
  // berjalan; kalau belum buka shift tapi user cuma punya 1 device, pakai itu.
  const activeDeviceLabel = (() => {
    const os = shiftAccess?.open_shift
    if (os) return deviceLabel(os.shift_device_kode, os.shift_device_nama)
    const devs = shiftAccess?.devices ?? []
    if (devs.length === 1) return deviceLabel(devs[0].device_kode, devs[0].device_nama)
    return ''
  })()

  // Header
  const [posId, setPosId]       = useState(0)
  const [posNo, setPosNo]       = useState('')
  const [saleType, setSaleType] = useState<SaleType>('Retail')
  const [pool, setPool]         = useState('Retail')
  const [rmtm, setRmtm]         = useState('')
  const [rmNorm, setRmNorm]     = useState('')
  // Semua rmp_id produk saran dokter yang dimuat dari rekam medis (untuk deteksi
  // produk yang dihapus = tidak dibeli, saat post).
  const [rmSuggestedRmpIds, setRmSuggestedRmpIds] = useState<string[]>([])
  const [custAcc, setCustAcc]   = useState('')
  const [partyId, setPartyId]   = useState('')
  const [custNama, setCustNama] = useState('')
  const [comment, setComment]   = useState('')
  const [event, setEvent]       = useState('0')
  // Diskon Group ("rumah diskon") — auto-pilih Group Default saat load, kasir
  // tetap bisa pilih/ganti Group lain manual. '' = belum ada group aktif/default.
  const [diskonGroup, setDiskonGroup] = useState('')
  const [priceGroupModalOpen, setPriceGroupModalOpen] = useState(false)
  const [applyingGroup, setApplyingGroup] = useState(false)

  // Trade Agreement (Birthday Discount) — hasil resolve per baris (key → ta_no),
  // disimpan di ref (bukan state) karena hanya dipakai saat submit utk klaim,
  // tidak memengaruhi render. Direset tiap kali customer/cabang/cart berubah.
  const taAppliedRef = useRef<Map<number, string>>(new Map())
  // Kasir sudah pilih/lepas Price Group manual di transaksi ini → jangan
  // auto-apply Group Default lagi sampai transaksi di-reset (resetForm) atau
  // cabang berganti. Lihat effect auto-apply dekat applyPriceGroup.
  const autoDefaultOptedOutRef = useRef(false)
  // Diset saat draft di-recall: menahan reset opt-out oleh effect partyId, supaya
  // Price Group hasil recall tidak ditimpa Group Default.
  const recallRestoringRef = useRef(false)

  // ── Pemakai Paket (tab Paket): siapa saja berhak redeem paket dari SO ini ──
  // Reset & auto-insert pembeli setiap kali customer (pembeli) berganti.
  const pemakaiKey = useRef(0)
  const [pemakaiPaket, setPemakaiPaket] = useState<PemakaiPaket[]>([])
  const [pemakaiModalOpen, setPemakaiModalOpen] = useState(false)
  const [pemakaiAddOpts, setPemakaiAddOpts]     = useState<{ value: string; label: string; sublabel: string; party: string; nama: string }[]>([])

  // Gift Voucher (sale type ke-4): no. GV (manual/generate) + tipe Issued/TopUp.
  // TopUp: cari GV existing dulu (dasar top-up) → auto-fill gvNo & tampilkan saldo.
  const [gvNo, setGvNo]                 = useState('')
  const [gvAction, setGvAction]         = useState<GvAction>('Issued')
  const [gvGenBusy, setGvGenBusy]       = useState(false)
  const [gvLookupQuery, setGvLookupQuery] = useState('')
  const [gvLookupBusy, setGvLookupBusy] = useState(false)
  const [gvLookupResult, setGvLookupResult] = useState<GvLookupResult | null>(null)

  // Lines & payment
  const [lines, setLines]       = useState<PosLine[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const lineKey = useRef(1)
  const payKey  = useRef(1)

  // Dropdowns
  const [custOpts, setCustOpts]     = useState<{ value: string; label: string; sublabel: string; acc: string; party: string; nama: string; hp: string }[]>([])
  const [produkOpts, setProdukOpts] = useState<{ value: string; label: string; code: string; sublabel: string; jenis: 'Produk' | 'Treatment'; harga: string; kode: string; satuan: string; kategori: string }[]>([])
  const [paketOpts, setPaketOpts]   = useState<{ value: string; label: string; code: string; sublabel: string; kode: string; harga: string; ppn: string; ppn_rate: string }[]>([])
  const [salesUsers, setSalesUsers] = useState<UserOpt[]>([])
  const [poolOpts, setPoolOpts]     = useState<PoolOpt[]>([])
  // Setting global "Harga Sudah Termasuk PPN" (app_setting.price_include_ppn).
  // true  → harga Produk/Treatment sudah termasuk PPN: yang dibayar = net setelah
  //         diskon, DPP & PPN diekstrak dari nilai itu (sama pola dgn Paket).
  // false → PPN ditambahkan di atas net (perilaku lama).
  const [priceInclPpn, setPriceInclPpn] = useState(false)
  // Setting global "Voucher Diskon Menimpa Semua Diskon"
  // (app_setting.voucher_replace_all_diskon). true → begitu voucher dipakai,
  // SEMUA diskon lain (Price Group/All Diskon, Trade Agreement, manual) dilepas
  // dari seluruh baris & diganti diskon voucher; Price Group juga tidak akan
  // mengisi ulang selama voucher terpasang.
  const [voucherReplaceAll, setVoucherReplaceAll] = useState(false)
  // Setting global "Treatment Tanpa Rekam Medis"
  // (app_setting.pos_treatment_tanpa_rekam_medis). true → tombol "Tambah Baris"
  // di tab Treatment tidak dikunci walau rekam medis belum dimuat (kasus walk-in).
  const [treatmentTanpaRm, setTreatmentTanpaRm] = useState(false)
  // Tarif PPN penjualan (pecahan, mis. 0.11) dari app_setting.ppn_penjualan_rate.
  // SATU-SATUNYA sumber tarif — rpp_ppnvalue per item tidak dipakai lagi; rpp_ppn
  // hanya menentukan baris kena PPN atau tidak. Nilai awal DEFAULT_PPN_RATE cuma
  // dipakai selama setting belum selesai dimuat; server tetap menghitung ulang
  // dengan tarif dari setting saat post, jadi tampilan sementara tidak mengikat.
  const [ppnRate, setPpnRate] = useState(DEFAULT_PPN_RATE)
  const [eventOpts, setEventOpts]   = useState<{ value: string; label: string }[]>([{ value: '0', label: 'Regular' }])
  const [diskonGroupOpts, setDiskonGroupOpts] = useState<{ value: string; label: string; dgroup_is_default: string | number }[]>([])
  const [payMethodOpts, setPayMethodOpts] = useState<PayMethodOpt[]>([])
  const [bankOpts, setBankOpts]     = useState<{ value: string; label: string; group_nama: string; account_nama: string }[]>([])
  const [gvOpts, setGvOpts]         = useState<GvOption[]>([])

  // Modals
  const [rmOpen, setRmOpen]       = useState(false)
  const [rmResults, setRmResults] = useState<RmRow[]>([])
  const [rmQuery, setRmQuery]     = useState('')
  const [payOpen, setPayOpen]     = useState(false)

  // Production Order (picking list)
  const [poBusy, setPoBusy]       = useState<number | null>(null)
  const [poDetailOpen, setPoDetailOpen] = useState(false)
  const [poDetailNumb, setPoDetailNumb] = useState('')
  const [poDetailRows, setPoDetailRows] = useState<PoDetailRow[]>([])

  // Faktur / receipt cetak (pos_id yang di-print, null → tertutup)
  const [receiptId, setReceiptId] = useState<number | null>(null)

  // Bulk tools (diskon total & set all sales group)
  const [discTotalOpen, setDiscTotalOpen] = useState(false)
  const [discTotalMode, setDiscTotalMode] = useState<'Rupiah' | 'Persen'>('Rupiah')
  const [discTotalVal, setDiscTotalVal]   = useState(0)
  const [sgAllOpen, setSgAllOpen] = useState(false)
  const [sgAllVal, setSgAllVal]   = useState('')
  // Catatan per baris: modal isi/ubah catatan. catatanLineKey = null → mode massal
  // (semua baris tercentang), selain itu = 1 baris (klik ikon di kolom Catatan).
  const [catatanOpen, setCatatanOpen]       = useState(false)
  const [catatanVal, setCatatanVal]         = useState('')
  const [catatanLineKey, setCatatanLineKey] = useState<number | null>(null)
  // Diskon untuk baris terpilih (checkbox)
  const [discSelOpen, setDiscSelOpen] = useState(false)
  const [discSelMode, setDiscSelMode] = useState<'Rupiah' | 'Persen'>('Persen')
  const [discSelVal, setDiscSelVal]   = useState(0)

  // Voucher diskon: modal input kode + info voucher
  const [voucherOpen, setVoucherOpen]       = useState(false)
  const [voucherInput, setVoucherInput]     = useState('')
  const [voucherBusy, setVoucherBusy]       = useState(false)
  const [voucherInfo, setVoucherInfo]       = useState<{ serial: string; nama: string; tipe: string; nominal: number; tgl_expired: string | null; keterangan: string | null; cabang_list?: string; beban?: string; beban_akun?: string } | null>(null)
  // Voucher yang sudah di-apply ke transaksi (serial + nama dikirim saat post).
  const [appliedVoucher, setAppliedVoucher] = useState<string>('')
  const [appliedVoucherNama, setAppliedVoucherNama] = useState<string>('')
  // Beban voucher 'Lainnya' (marketing) — nilai rupiah yang mengurangi tagihan
  // tapi TIDAK mendiskon baris (revenue penuh). Dikirim saat post untuk jurnal beban.
  const [voucherBebanAmt, setVoucherBebanAmt] = useState<number>(0)

  // Save / post
  const [saving, setSaving]           = useState(false)
  const [confirmPost, setConfirmPost] = useState(false)
  const [confirmDraft, setConfirmDraft] = useState(false)
  // Hapus (cancel) draft order: simpan target {pos_id, pos_no} → tampilkan konfirmasi.
  const [deleteTarget, setDeleteTarget] = useState<{ pos_id: number; pos_no: string } | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Recall Order (draft belum dibayar per cabang)
  const [recallOpen, setRecallOpen]   = useState(false)
  const [recallList, setRecallList]   = useState<{ pos_id: number; pos_no: string; pos_cust_nama: string; pos_total: string; pos_tanggal: string; pos_pool: string }[]>([])
  const [recallLoading, setRecallLoading] = useState(false)
  const [recallQuery, setRecallQuery] = useState('')
  // true saat form berasal dari draft yang di-recall → kunci nama cust & pool.
  const [isRecalled, setIsRecalled]   = useState(false)

  const isTreatment   = saleType === 'Treatment'
  const isRetail      = saleType === 'Retail'
  const isGiftVoucher = saleType === 'Gift Voucher'
  const isPaket       = saleType === 'Paket'

  // ── Sales Group / Nurse: hanya user yang ter-assign ke CABANG aktif ──
  // Difilter lewat usergroups_bu (pola sama dgn resource Appointment), TANPA
  // batasan role — semua user cabang tsb muncul, bukan hanya dokter/terapis.
  // Refetch tiap cabang berganti, jadi tidak bisa digabung ke effect mount.
  useEffect(() => {
    if (!cabang) { setSalesUsers([]); return }
    apiFetch<{ success: boolean; results: UserOpt[] }>(
      `${API.posUsersDropdown}?cabang=${encodeURIComponent(cabang)}`, { cache: 'no-store' }
    ).then(r => { if (r.success) setSalesUsers(r.results ?? []) }).catch(() => {})
  }, [cabang])

  // ── Load pools + setting sekali di awal ──
  useEffect(() => {
    apiFetch<{ success: boolean; results: PoolOpt[] }>(API.posPoolList)
      .then(r => { if (r.success) { setPoolOpts(r.results); if (r.results[0] && saleType !== 'Retail') setPool(r.results[0].value) } }).catch(() => {})
    apiFetch<{ success: boolean; results: { appsett_name: string; appsett_value: string | number }[] }>(API.appSettingList)
      .then(r => {
        if (!r.success) return
        const row = (r.results ?? []).find(x => x.appsett_name === 'price_include_ppn')
        setPriceInclPpn(Number(row?.appsett_value ?? 0) === 1)
        const vr = (r.results ?? []).find(x => x.appsett_name === 'voucher_replace_all_diskon')
        setVoucherReplaceAll(Number(vr?.appsett_value ?? 0) === 1)
        // Tarif disimpan dalam PERSEN (11 = 11%). Nilai <= 0 dianggap belum
        // dikonfigurasi → pakai default, bukan PPN 0% diam-diam.
        const pr = Number((r.results ?? []).find(x => x.appsett_name === 'ppn_penjualan_rate')?.appsett_value ?? 0)
        setPpnRate(pr > 0 ? pr / 100 : DEFAULT_PPN_RATE)
        const trm = (r.results ?? []).find(x => x.appsett_name === 'pos_treatment_tanpa_rekam_medis')
        setTreatmentTanpaRm(Number(trm?.appsett_value ?? 0) === 1)
      }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Load akses Device + shift berjalan (Store/Register/Terminal) ──
  // Sumber kebenaran ada di server (PosDevice::myAccess) — frontend hanya
  // menampilkan. Gate Post yang sebenarnya tetap di Pos::doPost().
  const loadShiftAccess = useCallback(() => {
    apiFetch<MyAccess>(API.posDeviceMyAccess, { cache: 'no-store' })
      .then(r => { if (r.success) setShiftAccess(r) })
      .catch(() => {})
  }, [])

  useEffect(() => { loadShiftAccess() }, [loadShiftAccess, cabang])

  // Hitung lama shift berjalan ("2j 15m"), diperbarui tiap menit.
  useEffect(() => {
    const openAt = shiftAccess?.open_shift?.shift_open_at
    if (!openAt) { setShiftOpenSince(''); return }
    const tick = () => {
      // Format MySQL 'YYYY-MM-DD HH:MM:SS' → ganti spasi jadi 'T' agar Safari/iOS
      // ikut mem-parsing sebagai waktu lokal, bukan Invalid Date.
      const t0 = new Date(String(openAt).replace(' ', 'T')).getTime()
      if (isNaN(t0)) { setShiftOpenSince(''); return }
      const mins = Math.max(0, Math.floor((Date.now() - t0) / 60000))
      setShiftOpenSince(mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}j ${mins % 60}m`)
    }
    tick()
    const id = setInterval(tick, 60_000)
    return () => clearInterval(id)
  }, [shiftAccess?.open_shift?.shift_open_at])

  // ── Keyboard shortcut kasir (F-key) ──
  // Hanya tombol F2–F9: TIDAK menyentuh ketikan biasa, jadi aman dipakai saat
  // kasir sedang mengetik nama item / customer / nominal. Pengaman tambahan:
  //   - dilewati bila ada modifier (Ctrl/Alt/Shift/Meta) → biarkan shortcut OS
  //   - dilewati bila ada modal/dialog lain yang sedang terbuka, kecuali
  //     shortcut bantuan (F1) yang justru untuk menutup/membuka daftar
  // Sengaja tidak memakai huruf/angka supaya tidak pernah bentrok dgn input.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
      if (!/^F([1-9]|1[0-2])$/.test(e.key)) return

      // F1 = daftar shortcut; boleh dibuka/tutup kapan saja.
      if (e.key === 'F1') {
        e.preventDefault()
        setShortcutHelpOpen(v => !v)
        return
      }

      // Modal lain terbuka → jangan bajak F-key-nya (mis. F4 saat modal bayar).
      const anyModalOpen = payOpen || journalOpen || shiftListOpen || stockOpen || diskonListOpen
        || shiftModalOpen || shortcutHelpOpen || recallOpen || confirmPost || confirmDraft || gvKwitansiOpen
        || exchangeSearchOpen
      if (anyModalOpen) return

      switch (e.key) {
        case 'F2': e.preventDefault(); setStockOpen(true); break
        case 'F3': e.preventDefault(); openRecall(); break
        case 'F4': e.preventDefault(); void handleBayarClick(); break
        case 'F6': e.preventDefault(); setJournalOpen(true); break
        case 'F7': e.preventDefault(); setShiftListOpen(true); break
        case 'F8': e.preventDefault(); setShiftModalOpen(true); break
        case 'F9': e.preventDefault(); resetForm(); break
        case 'F10': e.preventDefault(); setDiskonListOpen(true); break
        default: break
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  // Tutup dropdown Action saat klik di luar / tekan Escape.
  useEffect(() => {
    if (!actionDropOpen) return
    const onDown = (e: MouseEvent) => {
      if (actionDropRef.current && !actionDropRef.current.contains(e.target as Node)) setActionDropOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setActionDropOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [actionDropOpen])

  // ── Load payment methods (per cabang) + bank + vendor ──
  useEffect(() => {
    if (!cabang) return
    apiFetch<{ success: boolean; results: PayMethodOpt[] }>(`${API.posPaymentMethods}?cabang=${encodeURIComponent(cabang)}`)
      .then(r => { if (r.success) setPayMethodOpts(r.results ?? []) }).catch(() => {})
    apiFetch<{ success: boolean; results: { value: string | number; label: string; group_nama: string | null }[] }>(
      `${API.bankAccountDropdown}?cabang=${encodeURIComponent(cabang)}`
    )
      .then(r => {
        if (!r.success) return
        const rows = r.results ?? []
        // Kasir hanya perlu tahu "bank apa" (grup), bukan nomor rekening —
        // itu urusan finance saat menjurnal pindah ke bank tujuan. Tampilkan
        // 1 baris per nama bank group DI CABANG INI. HANYA kalau dalam grup
        // itu ada >1 rekening aktif (mis. cabang MD punya 2 rekening BCA dgn
        // akun GL beda) baris dipecah lagi per rekening — supaya kasir tetap
        // bisa pilih yang benar & posting GL presisi tidak rusak.
        const countByGroup = new Map<string, number>()
        rows.forEach(b => {
          const g = b.group_nama || b.label
          countByGroup.set(g, (countByGroup.get(g) ?? 0) + 1)
        })
        setBankOpts(rows.map(b => {
          const g = b.group_nama || b.label
          // Satu-satunya rekening di grup ini → label cukup nama bank.
          // Lebih dari satu → tetap tampilkan nama rekening lengkap (biasanya
          // sudah memuat no. rek) supaya kasir bisa membedakan.
          const label = (countByGroup.get(g) ?? 0) <= 1 ? g : `${g} — ${b.label}`
          return { value: String(b.value), label, group_nama: g, account_nama: b.label }
        }))
      }).catch(() => {})
  }, [cabang])

  // ── Load events aktif (periode + cabang berjalan) — auto-pilih event aktif,
  //    jika tidak ada event yang cocok → default "Regular" (id 0). Sama seperti Appointment.
  useEffect(() => {
    apiFetch<{ success: boolean; results: { event_id: string | number; event_name: string }[] }>(
      `${API.eventListActive}?cabang=${encodeURIComponent(cabang)}`
    )
      .then(r => {
        const opts = (r.results ?? []).map(e => ({ value: String(e.event_id), label: e.event_name }))
        const list = opts.length ? opts : [{ value: '0', label: 'Regular' }]
        setEventOpts(list)
        const active = list.find(o => o.value !== '0')
        setEvent(active ? active.value : '0')
      })
      .catch(() => { setEventOpts([{ value: '0', label: 'Regular' }]); setEvent('0') })
  }, [cabang])

  // ── Load daftar Price Group aktif untuk cabang ini (utk modal "Price Group").
  //    Bila ada Group dengan dgroup_is_default=1, diskonnya di-apply OTOMATIS
  //    (lihat effect auto-apply di bawah, dekat applyPriceGroup) — kasir tetap
  //    bisa ganti/lepas manual kapan saja.
  useEffect(() => {
    apiFetch<{ success: boolean; results: { value: string; label: string; dgroup_is_default: string | number }[] }>(`${API.diskonGroupDropdown}?cabang=${encodeURIComponent(cabang)}`)
      .then(r => { setDiskonGroupOpts(r.results ?? []) })
      .catch(() => setDiskonGroupOpts([]))
    setDiskonGroup('')
    autoDefaultOptedOutRef.current = false
  }, [cabang])

  function resetForm() {
    // Form dikosongkan = mulai transaksi baru → kunci idempotensi baru juga,
    // supaya transaksi berikutnya tidak dianggap "permintaan ganda".
    idemKeyRef.current = newIdemKey()
    setPosId(0); setPosNo(''); setRmtm(''); setRmNorm('')
    setCustAcc(''); setPartyId(''); setCustNama(''); setComment('')
    setLines([]); setPayments([]); setIsRecalled(false); setRmSuggestedRmpIds([])
    setAppliedVoucher(''); setAppliedVoucherNama(''); setVoucherInfo(null); setVoucherBebanAmt(0)
    setGvNo(''); setGvAction('Issued'); setGvLookupQuery(''); setGvLookupResult(null)
    setPemakaiPaket([])
    setDiskonGroup('')
    autoDefaultOptedOutRef.current = false
    taAppliedRef.current = new Map()
  }

  // ── Pemakai Paket: clear lalu auto-insert pembeli setiap customer (pembeli) berganti.
  // Hanya relevan di tab Paket. Saat recall draft, pickRecall() me-restore daftar
  // pemakai dari backend & set skipPemakaiAutoInsert.current=true SEBELUM memanggil
  // setCustAcc — efek ini melihat flag itu dan tidak menimpa hasil restore.
  const skipPemakaiAutoInsert = useRef(false)
  useEffect(() => {
    if (skipPemakaiAutoInsert.current) { skipPemakaiAutoInsert.current = false; return }
    if (saleType !== 'Paket') return
    if (!custAcc) { setPemakaiPaket([]); return }
    setPemakaiPaket([{ key: pemakaiKey.current++, cust_acc: custAcc, party_id: partyId, nama: custNama }])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [custAcc, saleType])

  // ── Recall Order: daftar draft (belum dibayar) per cabang ──
  function openRecall() {
    setRecallOpen(true); setRecallLoading(true); setRecallQuery('')
    apiFetch<{ success: boolean; results: typeof recallList }>(
      API.posList, { method: 'POST', body: toFormBody({ cabang, status: 'Draft', limit: '200', start: '0' }) }
    )
      .then(r => { if (r.success) setRecallList(r.results ?? []) })
      .catch(() => toast.error('Gagal memuat daftar order.'))
      .finally(() => setRecallLoading(false))
  }

  // ── Hapus (cancel) draft order — dikonfirmasi via deleteTarget ──
  async function confirmDeleteDraft() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message?: string }>(
        API.posCancel, { method: 'POST', body: toFormBody({ pos_id: String(deleteTarget.pos_id) }) }
      )
      if (!r.success) { toast.error(r.message ?? 'Gagal menghapus order.'); return }
      toast.success(`Order ${deleteTarget.pos_no} dihapus.`)
      // Buang dari daftar recall.
      setRecallList(prev => prev.filter(o => o.pos_id !== deleteTarget.pos_id))
      // Jika draft yang dihapus sedang dimuat di form → kosongkan form.
      if (posId === deleteTarget.pos_id) resetForm()
      setDeleteTarget(null)
    } catch { toast.error('Gagal menghapus order.') }
    finally { setDeleting(false) }
  }

  // Recall satu draft → auto-fill semua field. `silent` menekan toast (dipakai saat
  // dipanggil otomatis dari jalur rekam medis).
  async function pickRecall(posIdSel: number, silent = false) {
    try {
      const r = await apiFetch<{ success: boolean; header: RecallHeader; lines: RecallLine[]; payments: RecallPayment[]; pemakai_paket?: RecallPemakaiPaket[] }>(
        `${API.posDetail}?pos_id=${posIdSel}`
      )
      if (!r.success) { toast.error('Gagal memuat order.'); return }
      const h = r.header
      setPosId(Number(h.pos_id)); setPosNo(h.pos_no)
      setSaleType((['Retail', 'Treatment', 'Paket', 'Gift Voucher'].includes(h.pos_type) ? h.pos_type : 'Retail') as SaleType)
      setPool(h.pos_pool || 'Retail')
      // Price Group draft dipulihkan apa adanya. autoDefaultOptedOutRef di-set
      // supaya effect auto-apply TIDAK menimpanya dgn Group Default & tidak
      // me-resolve ulang diskon baris yang sudah tersimpan di draft.
      setDiskonGroup(h.pos_price_group ? String(h.pos_price_group) : '')
      autoDefaultOptedOutRef.current = true
      recallRestoringRef.current = true
      setRmtm(h.pos_rmtm ? String(h.pos_rmtm) : ''); setRmNorm(h.pos_rm_norm ?? '')
      // Restore Pemakai Paket dari draft SEBELUM setCustAcc — flag ref mencegah
      // useEffect auto-insert (berbasis custAcc) menimpanya dgn hanya-pembeli.
      setPemakaiPaket((r.pemakai_paket ?? []).map(p => ({
        key: pemakaiKey.current++, cust_acc: p.pemakai_cust_acc, party_id: p.pemakai_party_id ?? '', nama: p.pemakai_nama ?? '',
      })))
      skipPemakaiAutoInsert.current = true
      setCustAcc(h.pos_cust_acc ?? ''); setPartyId(h.pos_cust_no ?? ''); setCustNama(h.pos_cust_nama ?? '')
      setComment(h.pos_comment ?? ''); setEvent(h.pos_event != null ? String(h.pos_event) : '0')
      setGvNo(h.pos_gv_no ?? ''); setGvAction((h.pos_gv_action === 'TopUp' ? 'TopUp' : 'Issued'))
      setGvLookupQuery(''); setGvLookupResult(null)
      // Pulihkan voucher yang sudah di-apply pada draft (serial, nama, nilai beban
      // untuk voucher marketing 'Lainnya' — Operasional bebannya 0, diskon di baris).
      if (h.pos_voucher_serial) {
        setAppliedVoucher(h.pos_voucher_serial)
        setAppliedVoucherNama(h.pos_voucher_nama ?? '')
        setVoucherBebanAmt(Number(h.pos_voucher_beban ?? 0))
      } else {
        setAppliedVoucher(''); setAppliedVoucherNama(''); setVoucherBebanAmt(0)
      }
      setLines((r.lines ?? []).map(l => {
        const gross = (parseFloat(String(l.posline_qty)) || 0) * Number(l.posline_harga ?? 0)
        const diskonRp = Number(l.posline_diskon_value ?? 0)
        const pct = gross > 0 ? Math.min(100, diskonRp / gross * 100) : 0
        const type = (['Treatment', 'Produk', 'Paket'].includes(l.posline_type) ? l.posline_type : 'Produk') as LineType
        // Restore sumber diskon PERSIS seperti sebelum draft disimpan — bukan
        // menebak dari nama diskon_ref. 'TradeAgreement' → diskon_ta=true (badge
        // pink + terkunci dari All Diskon lagi). ta_excluded dipulihkan apa adanya
        // supaya status "user sudah remove Trade Agreement" tidak reset/hilang
        // (kalau tidak, resolve TA berikutnya bisa "membalikkan" diskon ke TA lagi).
        const diskonSource = l.posline_diskon_source ?? 'None'
        const isTa = diskonSource === 'TradeAgreement'
        const isAutoSource = diskonSource === 'AllDiskon' || diskonSource === 'Voucher' || diskonSource === 'TradeAgreement'
        return {
          key: lineKey.current++, type, ref_id: String(l.posline_ref_id ?? ''),
          kode: l.posline_kode ?? '', nama: l.posline_nama ?? '', satuan: l.posline_satuan ?? '', gudang: '',
          kategori: l.posline_pool ?? h.pos_pool, qty: String(l.posline_qty ?? 1), harga: Number(l.posline_harga ?? 0),
          diskon_type: 'Persen', diskon_value: pct, diskon_ref: l.posline_diskon_ref ?? '',
          diskon_auto: isAutoSource, diskon_ta: isTa, diskon_ta_excluded: (l.posline_ta_excluded ?? 'N') === 'Y',
          sales_group: l.posline_sales_group ? String(l.posline_sales_group) : '', sales_group2: l.posline_sales_group2 ? String(l.posline_sales_group2) : '', nurse: l.posline_nurse ? String(l.posline_nurse) : '',
          dtindakan: l.posline_dtindakan ? String(l.posline_dtindakan) : '', rmtm: h.pos_rmtm ? String(h.pos_rmtm) : '',
          cabin_numb: l.posline_cabin_numb ?? '', source: 'Manual', locked: false, selected: false,
          // Pertahankan rmp_id supaya draft yang di-recall tetap bisa flag produk saran saat dibayar.
          rmp_id: l.posline_rmp_id != null && String(l.posline_rmp_id) !== '0' ? String(l.posline_rmp_id) : '',
          ppn: 'Yes', ppn_rate: '11',
          sumber: (l.posline_sumber === 'AP' ? 'AP' : 'S'), sumber_matched: l.posline_sumber_matched ? String(l.posline_sumber_matched) : '',
          paket_alloc: parsePaketAlloc(l.posline_paket_alloc),
          catatan: l.posline_catatan ?? '',
        } as PosLine
      }))
      // Rebuild daftar produk saran (rmp_id) dari lines yang di-recall.
      setRmSuggestedRmpIds((r.lines ?? []).map(l => (l.posline_rmp_id != null && String(l.posline_rmp_id) !== '0' ? String(l.posline_rmp_id) : '')).filter(Boolean))
      setPayments((r.payments ?? []).map(p => ({
        key: payKey.current++,
        method: p.pay_method ?? '',
        type: (['Cash', 'Card', 'Transfer', 'Gift Voucher', 'Other'].includes(p.pay_type ?? '') ? p.pay_type : 'Cash') as PayType,
        amount: Number(p.pay_amount ?? 0), ref: p.pay_ref ?? '',
        bank: p.pay_bank ?? '', bank_account_id: p.pay_bank_account_id != null ? String(p.pay_bank_account_id) : '', card_type: p.pay_card_type ?? 'Debit', no_kartu: p.pay_no_kartu ?? '',
        no_akun: p.pay_no_akun ?? '', vendor: p.pay_vendor ?? '', gv_no: p.pay_gv_no ?? '',
        atas_nama: p.pay_atas_nama ?? '', gv_sisa: 0,
      })))
      setIsRecalled(true)
      setRecallOpen(false)
      if (!silent) toast.success(`Order ${h.pos_no} dimuat.`)
    } catch { toast.error('Gagal memuat order.') }
  }

  // ── Searches ──
  const searchCustomer = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: CustResult[] }>(`${API.posCustomerSearch}?cabang=${cabang}&query=${encodeURIComponent(q)}`)
      .then(r => {
        if (r.success) setCustOpts(r.results.map(c => ({
          value: c.cust_acc ?? '',
          label: `${c.cust_acc} — ${c.cust_nama}`,
          sublabel: `${c.cust_nama}${c.cust_hp ? ' · ' + c.cust_hp : ''} · Party ${c.party_id}`,
          acc: c.cust_acc ?? '', party: c.party_id, nama: c.cust_nama, hp: c.cust_hp ?? '',
        })))
      }).catch(() => {})
  }, [cabang])

  // ── Pemakai Paket ──
  function openPemakaiModal() { setPemakaiModalOpen(true) }

  const searchPemakaiAdd = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: CustResult[] }>(`${API.posCustomerSearch}?cabang=${cabang}&query=${encodeURIComponent(q)}`)
      .then(r => {
        if (r.success) setPemakaiAddOpts(r.results.map(c => ({
          value: c.cust_acc ?? '',
          label: `${c.cust_acc} — ${c.cust_nama}`,
          sublabel: `${c.cust_nama}${c.cust_hp ? ' · ' + c.cust_hp : ''} · Party ${c.party_id}`,
          party: c.party_id, nama: c.cust_nama,
        })))
      }).catch(() => {})
  }, [cabang])

  function addPemakai(custAccVal: string) {
    if (!custAccVal) return
    if (pemakaiPaket.some(p => p.cust_acc === custAccVal)) { toast.error('Customer ini sudah terdaftar sbg pemakai.'); return }
    const o = pemakaiAddOpts.find(x => x.value === custAccVal)
    setPemakaiPaket(prev => [...prev, { key: pemakaiKey.current++, cust_acc: custAccVal, party_id: o?.party ?? '', nama: o?.nama ?? '' }])
  }

  function removePemakai(key: number) {
    // Pembeli (baris pertama, custAcc yg sama dgn header) tidak boleh dihapus —
    // hanya bisa diganti dgn mengganti field Customer utama.
    const target = pemakaiPaket.find(p => p.key === key)
    if (target && target.cust_acc === custAcc) { toast.error('Pembeli utama tidak bisa dihapus dari daftar pemakai.'); return }
    setPemakaiPaket(prev => prev.filter(p => p.key !== key))
  }

  const searchProduk = useCallback((q: string) => {
    // Tab Retail HANYA menjual produk fisik → batasi hasil ke jenis 'Produk'
    // (tanpa ini perawatan ikut muncul di daftar item). Tab lain tetap gabungan.
    const jenisParam = saleType === 'Retail' ? '&jenis=Produk' : ''
    apiFetch<{ success: boolean; results: ProdukResult[] }>(`${API.posProdukSearch}?cabang=${cabang}&query=${encodeURIComponent(q)}${jenisParam}`)
      .then(r => {
        if (r.success) setProdukOpts(r.results.map(p => ({
          value: `${p.jenis}:${p.item_id}`, label: p.item_nama, code: p.item_kode,
          sublabel: `${p.jenis} · Harga: Rp ${fmtRp(Number(p.harga ?? 0))}`,
          jenis: p.jenis, kode: p.item_kode,
          harga: String(p.harga ?? 0), satuan: p.satuan ?? '', kategori: p.kategori ?? '',
        })))
      }).catch(() => {})
  }, [cabang, saleType])

  // ── Treatment: toggle Satuan / Ambil Paket ──
  const [sumberCheckBusy, setSumberCheckBusy] = useState<number | null>(null)

  // Diskon baris DILEPAS setiap kali sumber berganti (S ↔ AP): diskon lama sudah
  // tidak relevan. AP → nanti diisi dari detail_jual_paket saat "Potongkan Paket";
  // S → effect Price Group yang mengisi ulang. Diskon manual kasir & voucher tidak
  // ikut dilepas (konsisten dgn resolver Price Group / Trade Agreement).
  const CLEAR_DISKON = { diskon_type: 'Persen' as DiskonType, diskon_value: 0, diskon_ref: '', diskon_auto: false, diskon_ta: false }
  function sumberPatch(l: PosLine, patch: Partial<PosLine>): Partial<PosLine> {
    const manual = !l.diskon_auto && !l.diskon_ta && (l.diskon_value > 0 || l.diskon_ref !== '')
    const voucher = l.diskon_ref?.startsWith('Voucher ') ?? false
    // Baris yang berubah jadi AP tidak boleh menyimpan catatan → buang catatan lama
    // supaya tidak ada catatan "yatim" yang ikut tersimpan padahal kolomnya mati.
    const dropCatatan = patch.sumber === 'AP' && l.catatan !== '' ? { catatan: '' } : {}
    return (manual || voucher)
      ? { ...patch, ...dropCatatan }
      : { ...patch, ...CLEAR_DISKON, ...dropCatatan }
  }

  async function setLineSumber(l: PosLine, sumber: 'S' | 'AP') {
    // Kembali ke Satuan → bersihkan alokasi paket & tagih normal lagi.
    // Baris yg SUDAH dipotong (paket_alloc terisi) minta konfirmasi dulu — supaya
    // klik badge tidak sengaja melepas marking paket yang sudah dipilih.
    if (sumber === 'S') {
      if (l.paket_alloc.length > 0) {
        const ok = window.confirm(`Baris "${l.nama || l.kode}" sudah dipotong dari paket (${l.paket_alloc.reduce((s, a) => s + a.unit, 0)} unit). Ubah ke Satuan akan MELEPAS marking paket ini. Lanjutkan?`)
        if (!ok) return
      }
      // Marking paket dilepas & diskon paket ikut lepas — effect Price Group akan
      // mengisi ulang diskon baris ini sesuai group yang aktif.
      updateLine(l.key, sumberPatch(l, { sumber: 'S', sumber_matched: '', paket_alloc: [] }))
      return
    }
    if (!partyId) { toast.error('Customer wajib dipilih dulu.'); return }
    setSumberCheckBusy(l.key)
    try {
      // Badge AP hanya menandai baris & memvalidasi customer PUNYA paket cocok.
      // Alokasi paket spesifik (paket mana, berapa unit) dilakukan lewat tombol
      // "Potongkan Paket". Baris AP tanpa alokasi tetap ditagih penuh sampai dipotong.
      const r = await apiFetch<{ success: boolean; found: boolean; results: unknown[] }>(
        `${API.checkKepemilikanPaketTreatment}?cust_no=${encodeURIComponent(partyId)}&cabangkode=${encodeURIComponent(cabang)}&kode=${encodeURIComponent(l.kode)}`
      )
      if (r.success && r.found && r.results.length > 0) {
        updateLine(l.key, sumberPatch(l, { sumber: 'AP', sumber_matched: '', paket_alloc: [] }))
        toast.success('Ambil Paket: customer punya paket. Centang baris ini lalu klik "Potongkan Paket".')
      } else {
        updateLine(l.key, sumberPatch(l, { sumber: 'S', sumber_matched: '', paket_alloc: [] }))
        toast.error('Customer tidak memiliki paket untuk treatment ini — tetap Satuan.')
      }
    } catch { toast.error('Gagal mengecek kepemilikan paket.'); updateLine(l.key, sumberPatch(l, { sumber: 'S', sumber_matched: '', paket_alloc: [] })) }
    finally { setSumberCheckBusy(null) }
  }

  const searchPaket = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: PaketResult[] }>(`${API.posPaketSearch}?cabang=${cabang}&query=${encodeURIComponent(q)}`)
      .then(r => {
        if (r.success) setPaketOpts(r.results.map(p => ({
          value: p.item_id, label: p.item_nama, code: p.item_kode,
          sublabel: `Harga: Rp ${fmtRp(Number(p.harga ?? 0))}${p.ppn === 'No' ? ' · Tanpa PPN' : ''}`,
          kode: p.item_kode, harga: String(p.harga ?? 0),
          ppn: p.ppn, ppn_rate: String(p.ppn_rate ?? 11),
        })))
      }).catch(() => {})
  }, [cabang])

  // Opsi SelectSearch item per-baris: sisipkan item baris ini (dari nama/kode yang
  // sudah tersimpan, mis. hasil Recall) supaya label tetap tampil walau produkOpts
  // (hasil pencarian) masih kosong.
  function lineItemOpts(l: PosLine) {
    // Tab Treatment, baris manual (tidak terkunci/bukan dari rekam medis):
    // daftar item DIFILTER sesuai tipe baris (Treatment → hanya perawatan,
    // Produk → hanya produk) — badge/dropdown Tipe di kolom sebelah sudah
    // menjanjikan itu, jadi pencarian tidak boleh menyelundupkan tipe lain.
    // Mode "Treatment Tanpa Rekam Medis" kasir MEMILIH tipe lewat dropdown;
    // mode normal (bypass nonaktif) baris manual SELALU 'Produk' (Retail-only,
    // lihat addRetailLine) — keduanya sama-sama harus difilter di sini.
    const filterByType = isTreatment && !l.locked
    const base = filterByType
      ? produkOpts.filter(o => o.jenis === (l.type === 'Treatment' ? 'Treatment' : 'Produk'))
      : produkOpts
    if (!l.ref_id) return base
    const val = `${l.type}:${l.ref_id}`
    if (base.some(o => o.value === val)) return base
    return [
      { value: val, label: l.nama || l.kode || '(item)', code: l.kode, sublabel: `${l.type} · Harga: Rp ${fmtRp(l.harga)}`,
        jenis: (l.type === 'Treatment' ? 'Treatment' : 'Produk') as 'Produk' | 'Treatment',
        kode: l.kode, harga: String(l.harga), satuan: l.satuan, kategori: l.kategori },
      ...base,
    ]
  }

  const searchRekamMedis = useCallback((q: string) => {
    apiFetch<{ success: boolean; results: RmRow[] }>(`${API.posRekamMedisSearch}?cabang=${cabang}&query=${encodeURIComponent(q)}`)
      .then(r => { if (r.success) setRmResults(r.results) }).catch(() => {})
  }, [cabang])

  useEffect(() => { if (rmOpen) searchRekamMedis(rmQuery) }, [rmOpen, rmQuery, searchRekamMedis])

  // ── Pilih rekam medis → auto-fill customer + lines (locked) ──
  async function pickRekamMedis(rmtmId: string) {
    try {
      const r = await apiFetch<{ success: boolean; master: RmMaster; tindakan: RmTindakan[]; produk: RmProduk[]; cabin: RmCabin[]; existing_draft: { pos_id: number; pos_no: string } | null }>(
        `${API.posRekamMedisDetail}?rmtm_id=${rmtmId}&cabang=${cabang}`
      )
      if (!r.success) { toast.error('Gagal memuat rekam medis.'); return }
      // Sudah ada draft untuk rekam medis ini → muat draft itu (replace, bukan SO baru).
      if (r.existing_draft?.pos_id) {
        setRmOpen(false)
        await pickRecall(r.existing_draft.pos_id, true)
        return
      }
      const m = r.master
      setRmtm(String(m.rmtm_id)); setRmNorm(m.rmtm_norm ?? '')
      setPartyId(m.cust_no ?? ''); setCustAcc(m.cust_acc ?? ''); setCustNama(m.cust_nama ?? '')

      const cabinByDt = new Map<string, string>()
      for (const c of r.cabin) if (c.cabin_dtindakan) cabinByDt.set(String(c.cabin_dtindakan), c.cabin_numb)

      // ── Pool per-baris = rawat_kategori MENTAH (data-driven, sesuai master) ──
      // Treatment WAJIB punya rawat_kategori. Kosong → gagal tarik (lengkapi dulu
      // di master perawatan). Retail selalu pool 'Retail'.
      const missingCat = r.tindakan.filter(t => !((t.rawat_kategori ?? '').trim()))
      if (missingCat.length > 0) {
        const names = missingCat.map(t => t.rmt_treatmentname || t.rmt_treatmentkode || '(tanpa nama)').join(', ')
        toast.error(`Gagal muat: treatment tanpa kategori — ${names}. Lengkapi kategori di master perawatan dulu.`)
        return
      }
      const treatmentPools = new Set<string>()
      for (const t of r.tindakan) treatmentPools.add((t.rawat_kategori ?? '').trim())
      const hasRetail = (r.produk?.length ?? 0) > 0
      // Auto-pool header: 1 pool → pool itu; campur (>1 kategori, atau treatment+retail) → Combine.
      const distinctPools = new Set<string>([...treatmentPools, ...(hasRetail ? ['Retail'] : [])])
      let autoPool: string
      if (distinctPools.size > 1) autoPool = 'Combine'
      else if (distinctPools.size === 1) autoPool = [...distinctPools][0]
      else autoPool = pool
      setPool(autoPool)

      const newLines: PosLine[] = []
      for (const t of r.tindakan) {
        // Pool baris = rawat_kategori mentah (Medis/Non Medis/Surgery/Anti Aging/Cek Lab/…).
        const linePool = (t.rawat_kategori ?? '').trim()
        // Nurse dari asisten (rmt_asistensi = user_name → di-resolve backend jadi asistensi_id).
        // Jika 0/kosong/tak ter-resolve biarkan kosong (kasir isi sendiri).
        const asistensiId = (t.asistensi_id ?? '').toString().trim()
        const nurseVal = (asistensiId === '' || asistensiId === '0') ? '' : asistensiId
        newLines.push({
          key: lineKey.current++, type: 'Treatment', ref_id: String(t.rawat_id ?? 0),
          kode: t.rmt_treatmentkode ?? '', nama: t.rmt_treatmentname ?? '', satuan: '', gudang: '',
          kategori: linePool, qty: String(t.rmt_qty || 1), harga: Number(t.rpp_harga ?? t.rmt_price ?? 0),
          diskon_type: 'Persen', diskon_value: 0, diskon_ref: '', diskon_auto: false, diskon_ta: false, diskon_ta_excluded: false,
          sales_group: t.rmt_resource ? String(t.rmt_resource) : '', sales_group2: '', nurse: nurseVal,
          dtindakan: String(t.rmt_id ?? ''), rmtm: String(m.rmtm_id), cabin_numb: cabinByDt.get(String(t.rmt_id)) ?? '',
          source: 'RekamMedis', locked: true, selected: false, rmp_id: '', ppn: 'Yes', ppn_rate: '11',
          // Bawa pilihan Satuan/Ambil Paket dari rekam medis (rmt_sumber). Badge AP
          // di sini hanya menandai — belum ada paket_alloc, jadi masih ditagih penuh
          // sampai user "Potongkan Paket" di POS.
          sumber: (t.rmt_sumber === 'AP' ? 'AP' : 'S'), sumber_matched: '', paket_alloc: [], catatan: '',
        })
      }
      for (const p of r.produk) {
        newLines.push({
          key: lineKey.current++, type: 'Produk', ref_id: String(p.produk_id ?? 0),
          kode: p.rmp_kodeproduk ?? '', nama: p.rmp_namaproduk ?? '', satuan: p.produk_satuan_pakai ?? '', gudang: '',
          kategori: 'Retail', qty: String(p.rmp_qty || 1), harga: Number(p.rpp_harga ?? 0),
          diskon_type: 'Persen', diskon_value: 0, diskon_ref: '', diskon_auto: false, diskon_ta: false, diskon_ta_excluded: false,
          sales_group: p.rmp_referal ? String(p.rmp_referal) : '', sales_group2: '', nurse: '',
          dtindakan: '', rmtm: String(m.rmtm_id), cabin_numb: '',
          source: 'RekamMedis', locked: true, selected: false, rmp_id: String(p.rmp_id ?? ''), ppn: 'Yes', ppn_rate: '11',
          sumber: 'S', sumber_matched: '', paket_alloc: [], catatan: '',
        })
      }
      setLines(newLines)
      setRmSuggestedRmpIds((r.produk ?? []).map(p => String(p.rmp_id ?? '')).filter(Boolean))
      setRmOpen(false)
      toast.success(`Rekam medis ${m.rmtm_norm} dimuat (${newLines.length} baris) — Pool: ${autoPool}.`)
    } catch { toast.error('Gagal memuat rekam medis.') }
  }

  // ── Line ops ──
  function addRetailLine() {
    // Di tab Treatment (mode tanpa rekam medis) baris baru default-nya Treatment,
    // bukan Produk — kasir tetap bisa menggantinya lewat kolom Tipe.
    const asTreatment = isTreatment && treatmentTanpaRm
    setLines(prev => [...prev, {
      key: lineKey.current++, type: asTreatment ? 'Treatment' : 'Produk', ref_id: '', kode: '', nama: '', satuan: '', gudang: '',
      // Baris Treatment baru: kategori kosong dulu, diisi dari kategori item saat
      // item dipilih (lihat onChange kolom Item). Produk: selalu 'Retail'.
      kategori: asTreatment ? '' : 'Retail', qty: '1', harga: 0, diskon_type: 'Persen', diskon_value: 0, diskon_ref: '', diskon_auto: false, diskon_ta: false, diskon_ta_excluded: false,
      sales_group: '', sales_group2: '', nurse: '', dtindakan: '', rmtm: '', cabin_numb: '', source: 'Manual', locked: false, selected: false, rmp_id: '',
      ppn: 'Yes', ppn_rate: '11', sumber: 'S', sumber_matched: '', paket_alloc: [], catatan: '',
    }])
  }
  // Tukar Barang: tambahkan baris RETUR ke keranjang (qty negatif, retur_of
  // menunjuk posline_id baris asli). Harga/diskon di sini murni tampilan —
  // server SELALU men-derive ulang dari baris asli saat Post (trust boundary,
  // lihat Pos::validateExchangeLines()), jadi baris ini dikunci (locked) agar
  // kasir tidak salah kira bisa mengubah nilainya di keranjang. diskon_value
  // diisi dari PERSENTASE diskon asli (field ini SELALU persen 0..100 di
  // seluruh PosLine — lihat linePct()), supaya kolom Diskon tetap menampilkan
  // angka aslinya, bukan 0%/kosong.
  function addExchangeReturnLines(picks: ExchangeReturnPick[]) {
    setLines(prev => [
      ...prev,
      ...picks.map(p => ({
        key: lineKey.current++, type: 'Produk' as LineType, ref_id: '', kode: p.kode, nama: p.nama,
        satuan: p.satuan, gudang: p.gudang, kategori: p.kategori || 'Retail',
        qty: String(-Math.abs(p.qty)), harga: p.harga,
        diskon_type: 'Persen' as DiskonType, diskon_value: p.diskon_pct, diskon_ref: p.diskon_ref, diskon_auto: false, diskon_ta: false, diskon_ta_excluded: false,
        sales_group: '', sales_group2: '', nurse: '', dtindakan: '', rmtm: '', cabin_numb: '', source: 'Manual' as const, locked: true, selected: false, rmp_id: '',
        ppn: 'Yes', ppn_rate: '11', sumber: 'S' as const, sumber_matched: '', paket_alloc: [], catatan: '',
        retur_of: p.posline_id,
      })),
    ])
  }
  function updateLine(key: number, patch: Partial<PosLine>) {
    // Kode/qty baris berubah (item baru dipilih / qty diubah) → item ini
    // "baru" bagi mesin Trade Agreement, jadi exclusion "Remove Trade Agreement"
    // sebelumnya tidak lagi relevan — boleh dicek ulang.
    const clearsTaExclusion = 'kode' in patch || 'qty' in patch
    // Qty dikosongkan / jadi 0 → baris belum benar-benar dibeli, jadi diskon
    // OTOMATIS (Price Group/All Diskon & Trade Agreement) harus LEPAS saat itu
    // juga: kolom % kosong, disc amount '—', badge promo hilang. Dilakukan di
    // sini (bukan menunggu effect resolver) supaya tetap lepas walau SEMUA baris
    // qty-nya 0 — kondisi di mana resolver tidak dipanggil sama sekali.
    // Diskon MANUAL kasir & voucher tidak disentuh (konsisten dgn resolver).
    const qtyZeroed = 'qty' in patch && (parseFloat(String(patch.qty ?? '')) || 0) <= 0
    setLines(prev => prev.map(l => {
      if (l.key !== key) return l
      const next = { ...l, ...patch, ...(clearsTaExclusion ? { diskon_ta_excluded: false } : {}) }
      if (qtyZeroed && (next.diskon_auto || next.diskon_ta) && !next.diskon_ref?.startsWith('Voucher ')) {
        return { ...next, diskon_value: 0, diskon_ref: '', diskon_auto: false, diskon_ta: false }
      }
      return next
    }))
  }
  function removeLine(key: number) { setLines(prev => prev.filter(l => l.key !== key)) }

  // ── Gift Voucher: baris nominal (bukan pilih produk) — 1 baris = 1 nominal GV ──
  function addGvLine() {
    setLines(prev => [...prev, {
      key: lineKey.current++, type: 'Gift Voucher', ref_id: '0', kode: 'GV', nama: 'Gift Voucher', satuan: '', gudang: '',
      kategori: 'Gift Voucher', qty: '1', harga: 0, diskon_type: 'Persen', diskon_value: 0, diskon_ref: '', diskon_auto: false, diskon_ta: false, diskon_ta_excluded: false,
      sales_group: '', sales_group2: '', nurse: '', dtindakan: '', rmtm: '', cabin_numb: '', source: 'Manual', locked: false, selected: false, rmp_id: '',
      ppn: 'Yes', ppn_rate: '11', sumber: 'S', sumber_matched: '', paket_alloc: [], catatan: '',
    }])
  }

  // ── Paket: item picker dari master Paket (mirip Retail, harga/PPN dari released_product_price) ──
  function addPaketLine() {
    setLines(prev => [...prev, {
      key: lineKey.current++, type: 'Paket', ref_id: '', kode: '', nama: '', satuan: '', gudang: '',
      kategori: 'Paket', qty: '1', harga: 0, diskon_type: 'Persen', diskon_value: 0, diskon_ref: '', diskon_auto: false, diskon_ta: false, diskon_ta_excluded: false,
      sales_group: '', sales_group2: '', nurse: '', dtindakan: '', rmtm: '', cabin_numb: '', source: 'Manual', locked: false, selected: false, rmp_id: '',
      ppn: 'Yes', ppn_rate: '11', sumber: 'S', sumber_matched: '', paket_alloc: [], catatan: '',
    }])
  }

  async function generateGv() {
    if (!cabang) { toast.error('Cabang tidak ditemukan.'); return }
    setGvGenBusy(true)
    try {
      const r = await apiFetch<{ success: boolean; no?: string; message?: string }>(`${API.posGiftVoucherGenerateNo}?cabang=${encodeURIComponent(cabang)}`)
      if (!r.success || !r.no) { toast.error(r.message ?? 'Gagal generate no. GV.'); return }
      setGvNo(r.no)
    } catch { toast.error('Gagal generate no. GV.') }
    finally { setGvGenBusy(false) }
  }

  async function lookupGvForTopUp() {
    const no = gvLookupQuery.trim()
    if (!no) { toast.warning('Masukkan no. GV dulu.'); return }
    setGvLookupBusy(true)
    setGvLookupResult(null)
    try {
      // cust & cabang dikirim supaya server bisa menegakkan aturan yang sama
      // dengan saat Post (kepemilikan, cabang, kedaluwarsa) — kalau ditolak,
      // kasir tahu SEBELUM menerima uang top-up dari customer.
      const q = new URLSearchParams({ no })
      if (partyId) q.set('cust', partyId)
      if (cabang)  q.set('cabang', cabang)
      const r = await apiFetch<{ success: boolean; message?: string; gv?: GvLookupResult }>(
        `${API.posGiftVoucherLookup}?${q.toString()}`, { cache: 'no-store' }
      )
      if (!r.success || !r.gv) { toast.error(r.message ?? 'GV tidak ditemukan.'); return }
      setGvLookupResult(r.gv)
      setGvNo(r.gv.gift_voucher_no)
    } catch { toast.error('Gagal mencari GV.') }
    finally { setGvLookupBusy(false) }
  }

  // ── Mesin All Diskon (AX D365) — auto-apply diskon saat item/qty berubah ──
  // Mapping LineType → role diskon.
  const lineRole = (t: LineType): 'Produk' | 'Perawatan' | 'Paket' | 'Gift Voucher' =>
    t === 'Treatment' ? 'Perawatan' : t === 'Paket' ? 'Paket'
      : t === 'Gift Voucher' ? 'Gift Voucher' : 'Produk'

  // Signature ringkas (kode+role+qty per baris) → dipakai effect Trade Agreement
  // utk re-resolve hanya saat cart berubah (bukan tiap render).
  // Baris Gift Voucher tidak punya produk master — pemicu diskonnya NOMINAL yang
  // diketik kasir (tersimpan di l.harga). Nominal ikut masuk signature khusus utk
  // baris GV, supaya resolver jalan lagi tiap nominal diubah (kode & qty baris GV
  // selalu sama: 'GV' & 1, jadi tanpa ini signature tak pernah berubah).
  // ── Pool header DINAMIS — KHUSUS mode "Treatment Tanpa Rekam Medis" ──
  // Pada alur normal, pool sudah ditentukan sekali saat memuat rekam medis
  // (lihat autoPool di pickRekamMedis) dan TIDAK boleh diubah di sini.
  // Di mode bypass tidak ada rekam medis, jadi pool diturunkan dari kategori
  // baris yang sudah punya item:
  //   • semua Treatment 1 kategori → kategori itu (mis. Medis / Anti Aging)
  //   • semua Retail               → 'Retail'
  //   • campur / >1 kategori       → 'Combine'
  // Dipicu tiap item baris berubah (poolSig), bukan hanya sekali di awal.
  const poolSig = lines.map(l => `${l.key}:${l.type}:${l.kode}:${l.kategori}`).join('|')
  useEffect(() => {
    if (!isTreatment || !treatmentTanpaRm) return
    const filled = lines.filter(l => l.kode)
    if (filled.length === 0) return
    const kategoriSet = new Set(
      filled.map(l => (l.type === 'Treatment' ? (l.kategori || '').trim() : 'Retail')).filter(Boolean)
    )
    if (kategoriSet.size === 0) return
    const next = kategoriSet.size > 1 ? 'Combine' : [...kategoriSet][0]
    setPool(prev => (prev === next ? prev : next))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poolSig, isTreatment, treatmentTanpaRm])

  // `sumber` IKUT masuk signature: baris AP dikecualikan dari resolver, jadi saat
  // kasir mengembalikan AP → S baris itu harus di-resolve ulang supaya dapat
  // diskon dari Price Group yang aktif. Tanpa ini signature tak berubah (kode &
  // qty tetap sama) sehingga effect Price Group tidak pernah jalan lagi.
  const discSig = lines.map(l =>
    `${l.key}:${lineRole(l.type)}:${l.kode}:${l.qty}:${l.sumber}${l.type === 'Gift Voucher' ? ':' + l.harga : ''}`
  ).join('|')
  // Signature baris yang sedang dikunci Trade Agreement. TA adalah lapisan
  // TERTINGGI: begitu ia mengambil/melepas sebuah baris, skema Price Group
  // (terutama Mix and Match yang berpasangan) HARUS di-resolve ulang — kalau
  // tidak, pemicu M&M bisa menyisakan badge promo padahal pasangannya sudah
  // direbut TA. discSig tidak berubah saat TA menempel (kode/qty tetap sama),
  // jadi butuh signature terpisah ini sbg dependency effect Price Group.
  const taSig = lines.filter(l => l.diskon_ta).map(l => l.key).sort((a, b) => a - b).join(',')

  // ── Apply Price Group (MANUAL) — dipanggil saat kasir klik salah satu group di
  //    modal Price Group. Diskon di-resolve via posResolve lalu di-apply HANYA ke
  //    baris TERPILIH (tercentang); bila tidak ada yang tercentang → ke SEMUA baris.
  //    Hanya baris yang COCOK aturan diskon (dikembalikan resolver) yang berubah;
  //    sisanya dibiarkan. Baris manual/voucher/Trade Agreement tidak ditimpa.
  async function applyPriceGroup(groupId: string, groupNama: string) {
    if (!cabang) { toast.error('Cabang belum ditentukan.'); return }
    // Target: baris tercentang & bisa didiskon (bukan AP, qty > 0). Bila tak ada
    // centang → semua baris berkode non-AP. Filter & payload SENGAJA identik dgn
    // effect auto-apply Group Default di bawah, supaya diskon yang dihasilkan sama
    // persis baik dipilih manual maupun otomatis (qty 0 tidak boleh dikirim sbg 1).
    const anyChecked = lines.some(l => l.selected)
    const targets = lines.filter(l => l.kode && l.sumber !== 'AP' && (parseFloat(l.qty) || 0) > 0
      && !(l.type === 'Gift Voucher' && l.harga <= 0) && (anyChecked ? l.selected : true))
    if (targets.length === 0) { toast.error('Tidak ada baris yang bisa didiskon.'); return }
    const targetKeys = new Set(targets.map(l => l.key))

    const payload = targets.map(l => ({ key: l.key, role: lineRole(l.type), kode: l.kode, qty: parseFloat(l.qty) || 0, nominal: l.type === 'Gift Voucher' ? l.harga : 0 }))
    const taLockedKeys = lines.filter(l => l.diskon_ta).map(l => l.key)

    setApplyingGroup(true)
    try {
      const r = await apiFetch<{ success: boolean; applied: { key: number; discount_pct: number; adiskon_name: string }[] }>(
        API.allDiskonPosResolve,
        { method: 'POST', body: toFormBody({ cabang, group_id: groupId, lines: JSON.stringify(payload), ta_locked_keys: JSON.stringify(taLockedKeys) }) }
      )
      if (!r.success) { toast.error('Gagal memuat diskon price group.'); return }
      const byKey = new Map(r.applied.map(a => [a.key, a]))
      // Lihat catatan di effect auto-apply: pemicu M&M (0%) hanya boleh menyandang
      // badge promo bila skemanya benar-benar jalan (ada baris lain ber-diskon > 0
      // dari diskon yang sama).
      const activeRefs = new Set(r.applied.filter(a => a.discount_pct > 0).map(a => a.adiskon_name))
      const hitOk = (l: PosLine) => {
        const hit = byKey.get(l.key)
        return !!hit && (hit.discount_pct > 0 || activeRefs.has(hit.adiskon_name))
      }
      // Baris yang benar-benar akan dapat diskon: target, match resolver, & tidak
      // dikunci (voucher/TA). Dihitung di luar setLines agar toast akurat.
      // CATATAN: diskon MANUAL kasir SENGAJA boleh ditimpa di sini — memilih Price
      // Group dari modal adalah tindakan eksplisit kasir, jadi hasilnya harus
      // menggantikan diskon manual yang diisi sebelumnya. (Berbeda dgn effect
      // auto-apply Group Default yang berjalan diam-diam & tetap menghormati manual.)
      const willHit = targets.filter(l => {
        if (!hitOk(l)) return false
        return !(l.diskon_ref?.startsWith('Voucher ') || l.diskon_ta)
      })
      const hitCount = willHit.length
      setLines(prev => prev.map(l => {
        if (!targetKeys.has(l.key)) return l
        // Voucher & Trade Agreement tetap dilindungi; diskon manual boleh ditimpa.
        if (l.diskon_ref?.startsWith('Voucher ') || l.diskon_ta) return l
        const hit = byKey.get(l.key)
        if (hit && hitOk(l)) return { ...l, diskon_type: 'Persen', diskon_value: hit.discount_pct, diskon_ref: hit.adiskon_name, diskon_auto: true }
        // Baris target yang TIDAK cocok aturan group ini → diskonnya DILEPAS,
        // baik diskon otomatis lama maupun diskon manual. Supaya hasil akhirnya
        // konsisten: setelah pilih Price Group, seluruh baris target mencerminkan
        // group tsb saja — tidak ada sisa diskon dari group lama / isian manual.
        if (l.diskon_value > 0 || l.diskon_ref !== '') {
          return { ...l, diskon_value: 0, diskon_auto: false, diskon_ref: '' }
        }
        return l
      }))
      setDiskonGroup(groupId)
      // Kasir memilih Group secara eksplisit → batalkan opt-out (mis. dari Remove
      // sebelumnya) supaya effect auto-apply lanjut me-resolve ulang Group ini
      // ke baris baru / baris yang berubah, bukan berhenti total.
      autoDefaultOptedOutRef.current = false
      setPriceGroupModalOpen(false)
      toast.success(hitCount > 0
        ? `Price Group "${groupNama}" — diskon diterapkan ke ${hitCount} baris.`
        : `Price Group "${groupNama}" — tidak ada baris yang cocok aturan diskonnya.`)
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setApplyingGroup(false)
    }
  }

  // ── Remove Price Group ("Lepas semua diskon") — bersihkan SEMUA diskon
  //    otomatis dari cart: Price Group (All Diskon) MAUPUN Trade Agreement
  //    (Birthday Discount). Baris TA ikut dilepas & ditandai diskon_ta_excluded
  //    supaya mesin TA tidak langsung memasangnya kembali.
  //    autoDefaultOptedOutRef di-SET true (opt-out) — "Remove" berarti benar-benar
  //    lepas, bukan "reset ke Default". Sebelumnya ref ini di-reset ke false di
  //    sini, sehingga effect auto-apply (baris ~1253) langsung memasang ulang
  //    Group Default begitu diskonGroup kosong — kasir menekan Remove tapi
  //    Price Group tetap ter-apply. Opt-out ini lengket sampai customer diganti,
  //    transaksi di-reset (resetForm), atau kasir memilih Group lain secara manual.
  function removePriceGroup() {
    // Baris AP dikecualikan — diskonnya milik paket (detail_jual_paket), bukan
    // dari Price Group maupun TA, jadi tidak ikut dilepas.
    setLines(prev => prev.map(l => {
      if (l.sumber === 'AP' || l.diskon_ref?.startsWith('Voucher ')) return l
      if (!l.diskon_auto && !l.diskon_ta) return l
      return {
        ...l, diskon_value: 0, diskon_auto: false, diskon_ref: '',
        diskon_ta: false,
        // Hanya baris yang MEMANG sedang dikunci TA yang ditandai excluded —
        // baris biasa tidak boleh ikut kehilangan hak dapat TA di kemudian hari.
        diskon_ta_excluded: l.diskon_ta ? true : l.diskon_ta_excluded,
      }
    }))
    for (const l of lines) if (l.diskon_ta) taAppliedRef.current.delete(l.key)
    setDiskonGroup('')
    // Opt-out: cegah effect auto-apply memasang ulang Group Default. Kasir
    // memilih "Remove" karena memang tidak mau diskon apa pun aktif.
    autoDefaultOptedOutRef.current = true
    setPriceGroupModalOpen(false)
    toast.info('Semua diskon dilepas dari transaksi ini.')
  }

  // Ganti customer (partyId) → dianggap mulai "analisa" baru: status Remove
  // Price Group sebelumnya (utk customer lama) tidak boleh nempel ke customer
  // baru. Effect auto-apply di bawah akan langsung coba Group Default lagi.
  useEffect(() => {
    // Saat memulihkan draft, partyId ikut berubah — jangan anggap itu "ganti
    // customer" & jangan reset opt-out (Price Group draft harus dipertahankan).
    if (recallRestoringRef.current) { recallRestoringRef.current = false; return }
    autoDefaultOptedOutRef.current = false
  }, [partyId])

  // Cek cepat: customer terpilih punya GV / Kwitansi bersisa? → nyalakan tombol
  // "Cek GV/Kwitansi". Query sama dgn yang dipakai modal, tapi hanya butuh tahu
  // ada/tidaknya baris (bukan detail), jadi cukup cek results.length dari kedua sumber.
  useEffect(() => {
    if (!partyId) { setHasGvKwitansi(false); return }
    let cancelled = false
    Promise.all([
      apiFetch<{ success: boolean; results: unknown[] }>(
        `${API.posGiftVoucher}?cust=${encodeURIComponent(partyId)}&cabang=${encodeURIComponent(cabang)}`),
      apiFetch<{ success: boolean; results: unknown[] }>(
        `${API.posKwitansi}?cust=${encodeURIComponent(partyId)}`),
    ]).then(([gv, kw]) => {
      if (cancelled) return
      const gvHas = gv.success && (gv.results?.length ?? 0) > 0
      const kwHas = kw.success && (kw.results?.length ?? 0) > 0
      setHasGvKwitansi(gvHas || kwHas)
    }).catch(() => { if (!cancelled) setHasGvKwitansi(false) })
    return () => { cancelled = true }
  }, [partyId, cabang])

  // ── Auto-apply Price Group DEFAULT — begitu customer dipilih (partyId) dan
  //    cabang punya Group dengan dgroup_is_default=1, dan Group AKTIF transaksi
  //    ini masih kosong ATAU masih Group default itu sendiri (belum diganti
  //    manual ke Group lain), resolve ULANG diskonnya tiap kali baris berubah
  //    (discSig) atau customer berganti (partyId) — supaya begitu customer
  //    dipilih, baris yang sudah ada langsung didiskon; lalu tiap kasir menambah
  //    baris baru / pilih item baru, baris itu ikut dicek & didiskon otomatis,
  //    bukan cuma baris yang ada saat pertama kali di-apply.
  //    Berhenti total bila kasir sudah pilih Group lain secara manual (diskonGroup
  //    terisi tapi bukan default) atau Remove Price Group (autoDefaultOptedOutRef)
  //    — status ini lengket sampai customer diganti, transaksi di-reset
  //    (resetForm), atau cabang berganti.
  useEffect(() => {
    if (autoDefaultOptedOutRef.current) return
    // Setting "Voucher menimpa semua diskon" aktif & voucher sedang terpasang →
    // Price Group tidak boleh mengisi ulang apa pun (voucher satu-satunya diskon).
    if (voucherReplaceAll && appliedVoucher) return
    // Group yang dipakai resolve: yang sedang AKTIF di transaksi (dipilih kasir),
    // atau Group Default bila belum ada yang dipilih. Sebelumnya effect ini
    // berhenti total begitu kasir memilih Group non-default — akibatnya baris
    // baru / baris yang kembali dari AP→S tidak pernah dapat diskon dari Group
    // yang sedang dipakai.
    const aktif = diskonGroup ? diskonGroupOpts.find(o => o.value === diskonGroup) : null
    const def   = aktif ?? diskonGroupOpts.find(o => Number(o.dgroup_is_default) === 1)
    if (!def) return
    // Baris dgn qty kosong/0 TIDAK ikut di-resolve — belum benar-benar dibeli.
    // (Jangan di-Math.max(1,..) seperti dulu: itu membuat resolver menganggapnya
    //  qty 1 & diskon tetap menempel padahal qty-nya 0.)
    // Baris Gift Voucher belum diisi nominal (harga 0) juga dilewati — pemicunya
    // nominal, jadi tanpa nominal tidak ada yang bisa dicocokkan.
    const targets = lines.filter(l => l.kode && l.sumber !== 'AP' && (parseFloat(l.qty) || 0) > 0
      && !(l.type === 'Gift Voucher' && l.harga <= 0))
    if (targets.length === 0) return

    let cancelled = false
    const taLockedKeys = lines.filter(l => l.diskon_ta).map(l => l.key)
    const payload = targets.map(l => ({ key: l.key, role: lineRole(l.type), kode: l.kode, qty: parseFloat(l.qty) || 0, nominal: l.type === 'Gift Voucher' ? l.harga : 0 }))
    apiFetch<{ success: boolean; applied: { key: number; discount_pct: number; adiskon_name: string }[] }>(
      API.allDiskonPosResolve,
      { method: 'POST', body: toFormBody({ cabang, group_id: def.value, lines: JSON.stringify(payload), ta_locked_keys: JSON.stringify(taLockedKeys) }) }
    ).then(r => {
      if (cancelled || !r.success) return
      const byKey = new Map(r.applied.map(a => [a.key, a]))
      // Baris pemicu Mix and Match dikembalikan resolver dgn discount_pct 0 (harga
      // penuh, sekadar dikunci). Badge promo-nya hanya relevan bila skema itu
      // BENAR-BENAR jalan, yaitu ada baris LAIN dari diskon yang sama yang dapat
      // diskon > 0. Kalau pasangannya keburu diambil Trade Agreement, pemicu tidak
      // boleh menyisakan badge promo yang menggantung (diskon sudah 0/lepas).
      const activeRefs = new Set(r.applied.filter(a => a.discount_pct > 0).map(a => a.adiskon_name))
      setLines(prev => prev.map(l => {
        const manual = !l.diskon_auto && (l.diskon_value > 0 || l.diskon_ref !== '')
        if (manual || l.diskon_ref?.startsWith('Voucher ') || l.diskon_ta) return l
        // Baris Ambil Paket: diskonnya milik PAKET (diisi saat "Potongkan Paket"
        // dari detail_jual_paket), bukan urusan Price Group — jangan disentuh,
        // termasuk oleh branch pelepasan di bawah.
        if (l.sumber === 'AP') return l
        const hit = byKey.get(l.key)
        if (hit && (hit.discount_pct > 0 || activeRefs.has(hit.adiskon_name))) {
          return { ...l, diskon_type: 'Persen', diskon_value: hit.discount_pct, diskon_ref: hit.adiskon_name, diskon_auto: true }
        }
        // Tidak lagi cocok aturan (mis. qty berubah), ATAU cuma pemicu 0% yang
        // skemanya sudah tidak jalan → lepas diskon & badge promo-nya.
        if (l.diskon_auto && l.diskon_ref && !l.diskon_ref.startsWith('Voucher ')) {
          return { ...l, diskon_value: 0, diskon_auto: false, diskon_ref: '' }
        }
        return l
      }))
      if (diskonGroup !== def.value) setDiskonGroup(def.value)
    }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discSig, taSig, diskonGroupOpts, diskonGroup, cabang, partyId, voucherReplaceAll, appliedVoucher])

  // ── Mesin Trade Agreement (Birthday Discount) — auto-apply di atas All Diskon,
  // tanpa perlu dipilih kasir. Aktif bila bulan lahir customer = bulan transaksi
  // dan customer belum pernah klaim tahun ini. Menang di atas All Diskon (lihat
  // pengecualian diskon_ta di effect All Diskon), tapi tetap kalah dari diskon
  // manual kasir & voucher (baris dg diskon manual/voucher tidak disentuh).
  useEffect(() => {
    if (!cabang || !partyId) { taAppliedRef.current = new Map(); return }
    // Voucher menimpa semua diskon (setting) & voucher terpasang → Trade Agreement
    // tidak ikut menempel. Peringkat TA yang biasanya tertinggi sengaja dilewati
    // di sini karena kasir memilih voucher secara eksplisit.
    if (voucherReplaceAll && appliedVoucher) { taAppliedRef.current = new Map(); return }
    // Baris dgn qty kosong/0 tidak ikut di-resolve (belum benar-benar dibeli);
    // baris seperti itu ditangani branch "lepas TA" di setLines bawah.
    const payload = lines
      .filter(l => l.kode && l.sumber !== 'AP' && (parseFloat(l.qty) || 0) > 0)
      .map(l => ({ key: l.key, role: lineRole(l.type), kode: l.kode, qty: parseFloat(l.qty) || 0, nominal: l.type === 'Gift Voucher' ? l.harga : 0 }))
    if (payload.length === 0) return

    let cancelled = false
    const t = setTimeout(() => {
      apiFetch<{ success: boolean; applied: { key: number; value_type: 'Percentage' | 'Nominal'; value: number; ta_no: string; ta_name: string }[] }>(
        API.tradeAgreementPosResolve,
        { method: 'POST', body: toFormBody({ cabang, tanggal: new Date().toISOString().slice(0, 10), cust_no: partyId, lines: JSON.stringify(payload) }) }
      ).then(r => {
        if (cancelled || !r.success) return
        const byKey = new Map(r.applied.map(a => [a.key, a]))
        const nextTaMap = new Map<number, string>()
        setLines(prev => prev.map(l => {
          // Diskon manual kasir & voucher selalu menang — TA tidak menyentuhnya.
          const manual = !l.diskon_auto && !l.diskon_ta && (l.diskon_value > 0 || l.diskon_ref !== '')
          if (manual) return l
          if (l.diskon_ref?.startsWith('Voucher ')) return l
          // Baris AP: diskon milik paket, di luar jangkauan Trade Agreement.
          if (l.sumber === 'AP') return l
          // Kasir sengaja "Remove Trade Agreement" dari baris ini — jangan
          // diterapkan lagi sampai kode/qty baris berubah (lihat updateLine).
          if (l.diskon_ta_excluded) return l
          const hit = byKey.get(l.key)
          if (hit) {
            const pct = hit.value_type === 'Percentage'
              ? Math.min(100, Math.max(0, hit.value))
              : toPct('Rupiah', hit.value, lineGross(l))
            nextTaMap.set(l.key, hit.ta_no)
            if (l.diskon_ta && l.diskon_value === pct && l.diskon_ref === hit.ta_name) return l
            return { ...l, diskon_type: 'Persen', diskon_value: pct, diskon_ref: hit.ta_name, diskon_auto: true, diskon_ta: true }
          }
          // Tidak match lagi tapi sebelumnya dikunci TA → lepas (biarkan All Diskon isi ulang).
          if (l.diskon_ta) return { ...l, diskon_value: 0, diskon_ref: '', diskon_auto: false, diskon_ta: false }
          return l
        }))
        taAppliedRef.current = nextTaMap
      }).catch(() => {})
    }, 350)
    return () => { cancelled = true; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discSig, cabang, partyId, voucherReplaceAll, appliedVoucher])

  // ── Production Order ops ──
  // Buat PRJ baru dari BOM treatment (perawatan_konsumsi) → insert detail_pakai_cabin,
  // lalu auto-fill nomor PRJ ke baris ini.
  async function createPo(l: PosLine) {
    if (!l.ref_id || !l.kode) { toast.error('Pilih treatment dulu.'); return }
    setPoBusy(l.key)
    try {
      const r = await apiFetch<{ success: boolean; message: string; cabin_numb?: string }>(
        API.posProductionOrderCreate,
        { method: 'POST', body: toFormBody({ cabang, rmt_id: l.dtindakan || '0', rawat_id: l.ref_id, treatment_kode: l.kode }) }
      )
      if (!r.success) { toast.error(r.message); return }
      updateLine(l.key, { cabin_numb: r.cabin_numb ?? '' })
      toast.success(r.message)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal membuat Production Order.')
    } finally { setPoBusy(null) }
  }

  async function openPoDetail(cabinNumb: string) {
    if (!cabinNumb) return
    setPoDetailNumb(cabinNumb); setPoDetailRows([]); setPoDetailOpen(true)
    try {
      const r = await apiFetch<{ success: boolean; results: PoDetailRow[] }>(
        `${API.posProductionOrderDetail}?cabin_numb=${encodeURIComponent(cabinNumb)}`
      )
      if (r.success) setPoDetailRows(r.results)
    } catch { toast.error('Gagal memuat detail Picking List.') }
  }

  // ── Receipt / faktur ── (komponen PosReceiptModal fetch + print sendiri)
  function openReceipt(id: number) { setReceiptId(id) }

  // ── Payment ops ──
  const emptyPayment = (): Payment => {
    const m = payMethodOpts.find(x => !isGiftVoucher || x.paymethod_type !== 'Gift Voucher')
    return {
      key: payKey.current++, method: m?.paymethod_kode ?? '', type: (m?.paymethod_type ?? 'Cash'),
      amount: 0, ref: '', bank: '', bank_account_id: '', card_type: 'Debit', no_kartu: '', no_akun: '',
      vendor: m?.paymethod_type === 'Other' ? (m?.paymethod_vendor ?? '') : '',
      gv_no: '', atas_nama: '', gv_sisa: 0,
    }
  }
  function addPayment() { setPayments(prev => [...prev, emptyPayment()]) }

  // Buka modal bayar: kalau belum ada pembayaran, buat 1 baris otomatis terisi
  // penuh sebesar total belanja (method pertama) supaya kasir tinggal konfirmasi.
  function openPayModal() {
    loadGvForCustomer()
    // Baris Customer Account (formalitas AP): method + akun dari master Payment
    // Method. Amount = total nominal AP. Non-editable. Relief AR-nya lewat PV
    // Paket di backend; PV Customer Account tetap dicatat utk laporan/trace.
    const makeCustAccPayment = () => ({
      key: payKey.current++, method: custAccountMethod!.paymethod_kode,
      type: (custAccountMethod!.paymethod_type ?? 'Cash'),
      amount: totalApNominal, ref: '', bank: '', bank_account_id: '', card_type: 'Debit', no_kartu: '', no_akun: '',
      vendor: '', gv_no: '', atas_nama: '', gv_sisa: 0,
    })

    // Ada baris Ambil Paket (penuh maupun campuran) WAJIB punya method Customer
    // Account di cabang ini — kalau tidak ada, gagalkan sebelum buka modal.
    if (hasAp && !custAccountMethod) {
      toast.error('Metode pembayaran "Customer Account" belum di-setup di cabang ini. Tambahkan dulu di master Payment Method sebelum memproses Ambil Paket.')
      return
    }

    // Cart hanya-AP → 1 baris CUSTOMER ACCOUNT sebesar total AP (formalitas,
    // non-editable). Tidak ada tagihan kas.
    if (cartAllAp) {
      setPayments([makeCustAccPayment()])
      setPayOpen(true)
      return
    }

    // Cart CAMPURAN (AP + non-AP) → baris kas utk porsi non-AP (netToPay) +
    // baris Customer Account otomatis sebesar total AP (formalitas, non-editable).
    if (hasAp) {
      const cash = emptyPayment()
      if (cash.type !== 'Gift Voucher') cash.amount = netToPay
      setPayments([cash, makeCustAccPayment()])
      setPayOpen(true)
      return
    }

    if (payments.length === 0) {
      const first = emptyPayment()
      // GV nominalnya di-set saat pilih No GV; type non-GV langsung penuh (net setelah voucher marketing).
      if (first.type !== 'Gift Voucher') first.amount = netToPay
      setPayments([first])
    }
    setPayOpen(true)
  }
  function updatePayment(key: number, patch: Partial<Payment>) { setPayments(prev => prev.map(p => p.key === key ? { ...p, ...patch } : p)) }
  function removePayment(key: number) { setPayments(prev => prev.filter(p => p.key !== key)) }

  // Tukar Barang "klop" (selisih ≈ 0, lihat isExchangeSettled): tidak perlu
  // modal Pembayaran sama sekali — kosongkan payments (backend menerima
  // pos_total=0 tanpa baris bayar, sudah diverifikasi live sebelumnya) lalu
  // langsung Post. Stok IN (retur) & OUT (barang baru) + jurnal COGS/Revenue/
  // Diskon/PPN tetap diproses PENUH di backend seperti biasa — yang nihil
  // HANYA sisi kas (tidak ada uang yang berpindah), sesuai definisi "klop".
  async function handleBayarClick() {
    const err = validate(true)
    if (err) { toast.error(err); return }
    if (isExchangeMode && !exchangeHasReplacement) {
      toast.error('Tukar Barang wajib punya minimal 1 barang pengganti. Tambahkan item baru, atau gunakan fitur Retur biasa di Show Journal bila hanya ingin mengembalikan barang.')
      return
    }
    // Guard PRJ (Production Order) wajib SUDAH POSTED — dicek di sini (saat
    // klik "Bayar", SEBELUM modal Pembayaran dibuka), bukan menunggu sampai
    // submit final ditolak backend (Pos::doPost() punya guard yang sama sbg
    // trust-boundary; ini murni supaya kasir tahu lebih awal, tanpa perlu
    // buka modal Pembayaran dulu). Fetch status terbaru tiap klik (bukan
    // status yg di-cache saat "Tambah PO") — PRJ bisa saja baru di-post dari
    // modul Picking List di tab/browser lain sesaat sebelum klik Bayar.
    const cabinNumbs = Array.from(new Set(
      lines.filter(l => l.type === 'Treatment' && l.cabin_numb).map(l => l.cabin_numb)
    ))
    if (cabinNumbs.length > 0) {
      setSaving(true)
      try {
        const r = await apiFetch<{ success: boolean; results: { cabin_numb: string; all_posted: boolean; status: string }[] }>(
          `${API.posProductionOrderStatus}?cabin_numb=${encodeURIComponent(cabinNumbs.join(','))}`
        )
        const byNumb = new Map(r.results.map(x => [x.cabin_numb, x]))
        // cabin_numb yg tidak ditemukan di response (mis. sudah dihapus) TETAP
        // dianggap belum posted — aman by default, sama seperti guard backend.
        const notPosted = cabinNumbs.filter(cn => !(byNumb.get(cn)?.all_posted))
        if (notPosted.length > 0) {
          toast.error(`Production Order berikut belum di-posting: ${notPosted.join(', ')}. Posting PRJ dulu di modul Picking List sebelum memproses pembayaran.`)
          return
        }
      } catch {
        toast.error('Gagal memeriksa status Production Order. Coba lagi.')
        return
      } finally { setSaving(false) }
    }
    if (isExchangeSettled) {
      // paymentsOverride=[] dipaksa langsung (bukan lewat setPayments()+await)
      // supaya tidak kena race thd setState React — lihat catatan di handleSave().
      await handleSave(true, [])
      return
    }
    openPayModal()
  }

  // Ganti metode → set type dari master; reset detail agar tidak nyangkut dari type lama.
  function changePayMethod(key: number, kode: string) {
    const m = payMethodOpts.find(x => x.paymethod_kode === kode)
    const isCustAcc = kode.toUpperCase() === 'CUSTOMER ACCOUNT'
    updatePayment(key, {
      method: kode, type: (m?.paymethod_type ?? 'Cash'),
      bank: '', bank_account_id: '', card_type: 'Debit', no_kartu: '', no_akun: '',
      // Type Other → vendor otomatis dari setting payment method (paymethod_vendor).
      vendor: m?.paymethod_type === 'Other' ? (m?.paymethod_vendor ?? '') : '',
      gv_no: '', atas_nama: '', gv_sisa: 0,
      // Customer Account = deposit paket, bukan angka bebas: kalau ada baris
      // Ambil Paket (AP), nilainya WAJIB persis totalApNominal (relief AR paket
      // di backend cocokkan by amount). Kalau tidak ada AP sama sekali (kasir
      // pilih Customer Account manual utk skenario lain), otomatis diisi total
      // tagihan (netToPay) — kasir tidak perlu/tidak boleh ketik manual, field
      // ini tetap disabled (lihat amountLocked di render baris pembayaran).
      ...(isCustAcc ? { amount: hasAp ? totalApNominal : netToPay } : {}),
    })
  }

  // Cari GV milik customer (party id) → auto-fill saat pilih.
  function loadGvForCustomer() {
    if (!partyId) { setGvOpts([]); return }
    apiFetch<{ success: boolean; results: GvOption[] }>(`${API.posGiftVoucher}?cust=${encodeURIComponent(partyId)}&cabang=${encodeURIComponent(cabang)}`)
      .then(r => { if (r.success) setGvOpts(r.results ?? []) }).catch(() => setGvOpts([]))
  }

  function pickGv(key: number, gvNo: string) {
    const gv = gvOpts.find(g => g.gift_voucher_no === gvNo)
    const sisa = Number(gv?.gift_voucher_sisa ?? 0)
    const cur = payments.find(p => p.key === key)
    // Nominal diambil = min(sisa GV, kekurangan tagihan) supaya tidak overpay.
    const others = payments.filter(p => p.key !== key).reduce((s, p) => s + p.amount, 0)
    const need = Math.max(0, netToPay - others)
    updatePayment(key, {
      gv_no: gvNo, atas_nama: gv?.atas_nama ?? '', gv_sisa: sisa,
      amount: cur ? Math.min(sisa, need) : sisa,
    })
  }

  // ── Totals ──
  // Diskon baris SELALU persen (diskon_value = % 0..100). Amount = gross × %/100,
  // dihitung ulang tiap render → presisi saat qty/harga berubah.
  // Treatment "Ambil Paket" (sumber='AP') → SELALU gross efektif 0 (tidak menyumbang
  // tagihan; dibayar dari deposit paket, bukan kas), TERLEPAS sudah dipotong atau
  // belum. l.harga asli TIDAK diubah, tetap tampil di kolom Harga sbg referensi.
  // Baris AP yg belum dipotong (paket_alloc kosong) tidak menambah tagihan, tapi
  // MEMBLOKIR Bayar (lihat apNotAllocated) sampai user klik "Potongkan Paket".
  const allocUnits   = (l: PosLine) => l.paket_alloc.reduce((s, a) => s + (a.unit || 0), 0)
  const isAp         = (l: PosLine) => l.type === 'Treatment' && l.sumber === 'AP'
  const isPaketPotong= (l: PosLine) => isAp(l) && allocUnits(l) >= (parseFloat(l.qty) || 0) && allocUnits(l) > 0
  // Tukar Barang: baris retur (retur_of terisi) selalu qty NEGATIF. lineGross
  // & netLine di bawah dulu didesain hanya utk nilai tak-negatif (Math.max(0,...)
  // akan menghapus kontribusi baris retur kalau tidak ditangani khusus) — jadi
  // untuk baris retur dihitung pakai |qty| dulu (rumus sama persis dgn baris
  // jual biasa) baru dinegasikan di akhir, mirror pola yang sama di backend
  // (Pos::save() money loop).
  const isRetur      = (l: PosLine) => !!l.retur_of
  // Mode Tukar Barang aktif = ada minimal 1 baris retur di keranjang. Dipakai
  // utk mengunci Customer (tidak boleh diganti dari yg sudah otomatis terisi
  // dari faktur asal) & menonaktifkan Simpan Draft (transaksi tukar wajib
  // langsung diselesaikan/Bayar, tidak boleh menggantung sbg draft — draft yg
  // belum di-Post tidak terhitung di validasi "sisa retur" baris asal, jadi
  // membiarkannya menggantung berisiko disalahgunakan/lupa).
  const isExchangeMode = lines.some(isRetur)
  const lineGross    = (l: PosLine) => isAp(l) ? 0 : (isRetur(l) ? -Math.abs(parseFloat(l.qty) || 0) : (parseFloat(l.qty) || 0)) * l.harga
  const linePct      = (l: PosLine) => Math.min(100, Math.max(0, l.diskon_value))
  // Dibulatkan 2 desimal: persen bisa membawa banyak desimal (mis. diskon Gift
  // Voucher yang di-set dalam rupiah → 33,3333333333%), dan sisa pecahan floating
  // point-nya akan ikut mengalir ke DPP/PPN/jurnal kalau tidak dipangkas di sini.
  const lineDiskonRp = (l: PosLine) => {
    const rp = Math.round(Math.abs(lineGross(l)) * linePct(l) / 100 * 100) / 100
    return isRetur(l) ? -rp : rp
  }
  const netLine    = (l: PosLine) => {
    const net = Math.max(0, Math.abs(lineGross(l)) - Math.abs(lineDiskonRp(l)))
    return isRetur(l) ? -net : net
  }
  // Paket: harga (dari released_product_price) sudah TERMASUK PPN — PPN diekstrak
  // dari netLine, bukan ditambah di atasnya spt Retail/Treatment.
  //
  // l.ppn ('Yes'/'No', dari rpp_ppn) hanya SAKLAR kena-PPN. Tarifnya memakai
  // `ppnRate` (app_setting), BUKAN l.ppn_rate/rpp_ppnvalue — supaya satu tarif
  // berlaku seragam dan sama persis dgn yang dihitung ulang server saat post.
  const linePpnExtracted = (l: PosLine) => {
    if (l.ppn === 'No') return 0
    return netLine(l) - netLine(l) / (1 + ppnRate)
  }
  // Perlakuan INCLUSIVE PPN berlaku utk Paket (selalu, dari released_product_price)
  // dan utk Retail/Treatment bila setting price_include_ppn aktif. Saat inclusive:
  // yang dibayar = net (setelah diskon), DPP & PPN diekstrak dari net.
  const inclusivePpn = isPaket || (priceInclPpn && !isGiftVoucher)
  const subtotal   = lines.reduce((s, l) => s + lineGross(l), 0)
  const totalDisk  = lines.reduce((s, l) => s + lineDiskonRp(l), 0)
  const dpp        = lines.reduce((s, l) => s + (inclusivePpn ? netLine(l) - linePpnExtracted(l) : netLine(l)), 0)
  // Gift Voucher: deposit (liability), bukan penjualan kena pajak → tanpa PPN.
  const ppn        = isGiftVoucher ? 0 : inclusivePpn ? lines.reduce((s, l) => s + linePpnExtracted(l), 0) : dpp * ppnRate
  const grandTotal = inclusivePpn ? lines.reduce((s, l) => s + netLine(l), 0) : dpp + ppn
  // Voucher beban 'Lainnya' (marketing) mengurangi tagihan customer tanpa mendiskon
  // baris (revenue penuh). Jadi yang harus dibayar = grandTotal − beban voucher.
  // Tukar Barang: netSigned bisa NEGATIF (nilai baris retur > baris jual baru) —
  // itu kasus REFUND ke customer, bukan tagihan. netToPay tetap dijaga sbg
  // MAGNITUDE (non-negatif) supaya semua fmtRp(netToPay) yg sudah ada di UI
  // tetap tampil benar; isRefund menandai arahnya.
  const netSigned  = grandTotal - voucherBebanAmt
  const isRefund   = netSigned < -0.005
  const netToPay   = Math.abs(netSigned)
  // Ada minimal 1 baris Ambil Paket (AP) di cart (penuh maupun campuran) —
  // dideklarasikan di sini (bukan di dekat cartAllAp/apNotAllocated lain di
  // bawah) krn totalBayar butuh nilainya lebih awal.
  const hasAp = lines.some(l => isAp(l))
  // Payment CUSTOMER ACCOUNT porsi Ambil Paket (AP) = formalitas, bukan kas
  // masuk → tidak dihitung ke total bayar/kembalian (konsisten dgn backend).
  // TAPI kalau cart TIDAK ada baris AP sama sekali, Customer Account cuma
  // metode bayar biasa yang kasir isi manual (lihat amountLocked di render
  // baris pembayaran) — nominalnya WAJIB ikut mengurangi tagihan, sama seperti
  // Cash/Card/dll, kalau tidak "Kurang" tetap tampil padahal sudah lunas.
  const totalBayar = payments.reduce((s, p) => s + (hasAp && p.method.toUpperCase() === 'CUSTOMER ACCOUNT' ? 0 : p.amount), 0)
  const kembalian  = isRefund ? 0 : Math.max(0, totalBayar - netToPay)
  const kurang     = isRefund ? 0 : Math.max(0, netToPay - totalBayar)
  // Refund case: berapa sisa yang MASIH harus dikembalikan ke customer (kasir
  // baru sebagian mengisi baris refund). totalBayar sudah negatif (uang keluar)
  // saat isRefund — bandingkan magnitude-nya thd netToPay.
  const refundKurang = isRefund ? Math.max(0, netToPay - Math.abs(totalBayar)) : 0

  // Tukar Barang WAJIB ada barang pengganti (baris jual, bukan retur) — kalau
  // kasir hanya menambah baris retur tanpa pengganti, ini sebenarnya RETUR
  // biasa (pakai fitur Retur di Show Journal), bukan Tukar Barang.
  const exchangeHasReplacement = !isExchangeMode || lines.some(l => !isRetur(l))
  // "Klop" = nilai retur PERSIS menutup nilai barang pengganti (selisih ≈ 0,
  // toleransi Rp 0,5 utk pembulatan) — tidak ada uang yang perlu berpindah,
  // jadi tidak perlu modal Pembayaran sama sekali: cukup klik Bayar, invoice
  // langsung diproses (stok IN/OUT + jurnal tetap jalan penuh di backend,
  // hanya SISI KAS-nya nihil) & faktur otomatis tercetak.
  const isExchangeSettled = isExchangeMode && Math.abs(netSigned) < 0.5

  // ── Cart HANYA berisi Ambil Paket ──
  // Semua baris = treatment AP → tidak ada tagihan kas (netToPay=0). Pembayaran
  // di-set otomatis ke CUSTOMER ACCOUNT (formalitas: relief AR lewat PV Paket di
  // backend), non-editable, dan Post diblokir bila method CUSTOMER ACCOUNT belum
  // di-setup di cabang ini, atau ada baris AP yg belum dipotong (apNotAllocated).
  const cartAllAp = lines.length > 0 && lines.every(l => isAp(l))
  // hasAp (minimal 1 baris AP, penuh maupun campuran) dideklarasikan lebih awal
  // di atas (dekat totalBayar) — dipakai di sana. Semua kasus ada-AP butuh
  // payment method CUSTOMER ACCOUNT (relief AR + trace PV).
  // Baris AP yang belum di-"Potongkan Paket" (belum ada alokasi unit) → blokir
  // Bayar sampai dipotong (mencegah AP lolos tanpa alokasi/validasi paket).
  const apNotAllocated = lines.some(l => isAp(l) && !isPaketPotong(l))
  const custAccountMethod = payMethodOpts.find(m => m.paymethod_kode.toUpperCase() === 'CUSTOMER ACCOUNT')
  // Total nominal AP (nilai penuh baris AP) — dipakai sbg amount payment formalitas.
  const totalApNominal = lines.reduce((s, l) => s + (isAp(l) ? (parseFloat(l.qty) || 0) * l.harga : 0), 0)

  const isFromRekamMedis = lines.some(l => l.source === 'RekamMedis')
  const recallFiltered = (() => {
    const q = recallQuery.trim().toLowerCase()
    if (!q) return recallList
    return recallList.filter(o =>
      o.pos_no.toLowerCase().includes(q) || (o.pos_cust_nama ?? '').toLowerCase().includes(q))
  })()
  const showPoColumn = saleType !== 'Retail' && saleType !== 'Gift Voucher'
  const showSumberColumn = saleType === 'Treatment'
  const showNurse = saleType === 'Treatment'
  // Kolom: check # Tipe [Sumber?] Pool Item [PO?] Qty Harga Diskon% Amount Promo SalesGroup SalesGroup2 [Nurse?] Total trash
  // 14 = kolom tetap (termasuk Catatan) + kolom kondisional di bawah.
  const colCount = 14 + (showSumberColumn ? 2 : 0) + (showPoColumn ? 1 : 0) + (showNurse ? 1 : 0)

  const editableLines = lines.filter(l => !l.locked)
  // Seleksi (checkbox) dipakai untuk diskon/voucher. Baris locked (treatment dari
  // rekam medis) tetap boleh didiskon, jadi ikut bisa dicentang & terhitung.
  const selCount = lines.filter(l => l.selected).length
  const allSel   = lines.length > 0 && lines.every(l => l.selected)

  // ── Selection ops ──
  function toggleSelect(key: number) { setLines(prev => prev.map(l => l.key === key ? { ...l, selected: !l.selected } : l)) }
  function toggleSelectAll() { const next = !allSel; setLines(prev => prev.map(l => ({ ...l, selected: next }))) }

  // Konversi nilai diskon (Rp/%) → PERSEN untuk satu baris.
  function toPct(mode: 'Rupiah' | 'Persen', val: number, gross: number): number {
    if (mode === 'Persen') return Math.min(100, Math.max(0, val))
    if (gross <= 0) return 0
    return Math.min(100, Math.max(0, val / gross * 100))
  }

  // ── Bulk: set diskon ke baris TERPILIH (nilai sama tiap baris) ──
  // Baris sumber='AP' (Ambil Paket) sudah paten — harga & diskon non-editable,
  // sudah dibayar penuh saat beli paket — SELALU dikecualikan, tak ikut ter-apply
  // meski tercentang.
  // Baris Gift Voucher juga dikecualikan: diskon GV wajib berasal dari skema All
  // Diskon (yang membawa COA Diskon-nya) — diskon manual tidak punya akun beban
  // dan akan ditolak server saat post. Tanpa pengecualian di sini, jalur massal
  // ini jadi celah yang melewati kolom Diskon yang sudah dikunci per baris.
  function applyDiscSel() {
    if (selCount === 0) { toast.error('Centang minimal satu baris.'); return }
    const targetKeys = new Set(lines.filter(l => l.selected && l.sumber !== 'AP' && l.type !== 'Gift Voucher').map(l => l.key))
    if (targetKeys.size === 0) { toast.error('Baris terpilih tidak bisa didiskon manual (Ambil Paket / Gift Voucher).'); return }
    setLines(prev => prev.map(l => targetKeys.has(l.key)
      ? { ...l, diskon_type: 'Persen', diskon_value: toPct(discSelMode, Math.max(0, discSelVal), lineGross(l)), diskon_auto: false, diskon_ref: '' }
      : l))
    setDiscSelOpen(false)
    toast.success(`Diskon di-set ke ${targetKeys.size} baris terpilih.`)
  }

  // ── Bulk: set diskon total (prorata ke tiap baris, disimpan sebagai %) ──
  // Baris AP dikecualikan dari editableLines lewat lineGross (sudah 0 utk AP
  // yang terpotong penuh), tapi AP yang BELUM dipotong tetap punya gross > 0 —
  // saring eksplisit di sini juga supaya AP tak pernah ikut prorata diskon.
  // Gift Voucher juga disaring: diskonnya hanya boleh dari skema All Diskon yang
  // membawa COA Diskon — prorata manual tidak punya akun beban (ditolak server).
  function applyDiscTotal() {
    const editable = editableLines.filter(l => l.sumber !== 'AP' && l.type !== 'Gift Voucher')
    const grossArr = editable.map(l => lineGross(l))
    const totalGross = grossArr.reduce((s, g) => s + g, 0)
    if (totalGross <= 0) { toast.error('Tidak ada nilai untuk didiskon.'); return }
    const targetRp = discTotalMode === 'Persen'
      ? totalGross * Math.max(0, discTotalVal) / 100
      : Math.min(totalGross, Math.max(0, discTotalVal))
    // Prorata rupiah per baris → konversi ke % per baris.
    const perLinePct = new Map<number, number>()
    editable.forEach((l, i) => {
      const shareRp = targetRp * grossArr[i] / totalGross
      perLinePct.set(l.key, grossArr[i] > 0 ? Math.min(100, shareRp / grossArr[i] * 100) : 0)
    })
    setLines(prev => prev.map(l => perLinePct.has(l.key)
      ? { ...l, diskon_type: 'Persen', diskon_value: perLinePct.get(l.key)!, diskon_auto: false, diskon_ref: '' }
      : l))
    setDiscTotalOpen(false)
    toast.success(`Diskon total ${fmtRp(targetRp)} dibagi ke ${editable.length} baris.`)
  }

  // ── Bulk: set all sales group ──
  function applySgAll() {
    if (!sgAllVal) { toast.error('Pilih Sales Group dulu.'); return }
    // Sales Group baris Treatment normalnya terkunci karena nilainya berasal dari
    // rekam medis. Pada mode "Treatment Tanpa Rekam Medis" (walk-in) tidak ada
    // sumber itu, jadi baris Treatment IKUT diisi — sama dgn kolom Sales Group
    // per baris yang juga dibuka di mode tsb.
    const includeTreatment = isTreatment && treatmentTanpaRm
    let n = 0
    setLines(prev => prev.map(l => {
      if (l.type === 'Treatment' && !includeTreatment) return l
      n++
      return { ...l, sales_group: sgAllVal }
    }))
    setSgAllOpen(false)
    toast.success(includeTreatment
      ? `Sales Group di-set untuk ${n} baris.`
      : `Sales Group di-set untuk ${n} baris non-Treatment.`)
  }

  // ── Voucher diskon ──
  // Baris terpilih = yang di-checkbox (kolom kiri tabel). Tombol Voucher hanya
  // aktif bila ada baris tercentang.
  const selectedLines = lines.filter(l => l.selected)
  // Baris terpilih yang BISA didiskon — sumber='AP' (Ambil Paket) selalu
  // dikecualikan: harga & diskon-nya paten (sudah dibayar penuh saat beli
  // paket), tak boleh ikut ter-apply diskon apa pun meski tercentang.
  const selectedDiscountableLines = selectedLines.filter(l => l.sumber !== 'AP')
  const voucherBtnActive = selectedDiscountableLines.length > 0

  // ── Catatan per baris ──
  // Baris Ambil Paket (sumber='AP') TIDAK bisa diberi catatan — barisnya milik
  // paket yang sudah dibeli sebelumnya, bukan penjualan baru di transaksi ini.
  // Bila kasir mencentang campuran (AP + S), tombol tetap aktif & catatan hanya
  // masuk ke baris S; bila yang tercentang HANYA AP, tombol mati.
  const selectedCatatanLines = selectedLines.filter(l => l.sumber !== 'AP')
  const catatanBtnActive = selectedCatatanLines.length > 0

  function openCatatanBulk() {
    if (!catatanBtnActive) return
    setCatatanLineKey(null)
    // Prefill bila semua baris sasaran punya catatan yang sama; kalau berbeda,
    // biarkan kosong supaya kasir tidak mengira catatan lama akan dipertahankan.
    const vals = new Set(selectedCatatanLines.map(l => l.catatan))
    setCatatanVal(vals.size === 1 ? [...vals][0] : '')
    setCatatanOpen(true)
  }

  function openCatatanLine(l: PosLine) {
    if (l.sumber === 'AP') { toast.error('Baris Ambil Paket tidak bisa diberi catatan.'); return }
    setCatatanLineKey(l.key)
    setCatatanVal(l.catatan)
    setCatatanOpen(true)
  }

  function applyCatatan() {
    const val = catatanVal.trim().slice(0, 500)
    if (catatanLineKey !== null) {
      updateLine(catatanLineKey, { catatan: val })
    } else {
      const keys = new Set(selectedCatatanLines.map(l => l.key))
      setLines(prev => prev.map(l => (keys.has(l.key) ? { ...l, catatan: val } : l)))
      const skipped = selectedLines.length - keys.size
      const suffix = skipped > 0 ? ` (${skipped} baris Ambil Paket dilewati)` : ''
      toast.success((val === ''
        ? `Catatan dihapus dari ${keys.size} baris`
        : `Catatan di-set untuk ${keys.size} baris`) + suffix + '.')
    }
    setCatatanOpen(false)
    setCatatanLineKey(null)
    setCatatanVal('')
  }

  // ── Remove Trade Agreement ──
  // Baris terpilih (checkbox) yang sedang dikunci Trade Agreement (Birthday
  // Discount). Tombol hanya aktif bila ada ≥1 baris tercentang yang diskon_ta.
  const taSelectedLines = selectedDiscountableLines.filter(l => l.diskon_ta)
  const taRemoveBtnActive = taSelectedLines.length > 0

  // Dropdown "Diskon" & "Diskon Group" di toolbar: default disabled kalau cart
  // kosong, atau cart HANYA berisi Ambil Paket (harga/diskon sudah paten, tak
  // ada gunanya menyalakan alat yang tak akan berefek — deposit paket sudah
  // lunas saat dibeli). Kalau ada baris tercentang, tapi SEMUA yang tercentang
  // adalah AP (tak ada satu pun baris "discountable" di antaranya), dropdown
  // ikut disabled.
  const diskonMenuDisabled = lines.length === 0 || cartAllAp || (selCount > 0 && selectedDiscountableLines.length === 0)

  // Lepas Trade Agreement dari baris terpilih, lalu langsung cek ulang diskon
  // lain (All Diskon) berdasarkan Diskon Group yang sedang dipilih — tidak
  // menunggu effect otomatis (yang hanya jalan saat kode/qty berubah).
  function removeTradeAgreement() {
    const keys = new Set(taSelectedLines.map(l => l.key))
    if (keys.size === 0) return

    setLines(prev => prev.map(l => keys.has(l.key)
      ? { ...l, diskon_value: 0, diskon_ref: '', diskon_auto: false, diskon_ta: false, diskon_ta_excluded: true }
      : l))
    for (const k of keys) taAppliedRef.current.delete(k)
    // Baris yang barusan dilepas TA harus bisa kembali diisi Price Group Default
    // secara otomatis — kalau kasir sebelumnya sempat "Remove Price Group" (opt
    // out), reset statusnya di sini supaya effect auto-apply Group Default jalan
    // lagi utk baris yang baru dibebaskan ini.
    autoDefaultOptedOutRef.current = false

    // TIDAK perlu panggil allDiskonPosResolve manual di sini — begitu diskon_ta
    // berubah, `taLockedSig` (dependency effect All Diskon) ikut berubah, dan
    // effect itu otomatis resolve ULANG SELURUH cart (bukan cuma baris yang baru
    // dilepas) dengan ta_locked_keys terbaru. Ini penting utk Mix and Match:
    // resolve butuh melihat SEMUA baris (Header+Lines pasangannya), bukan cuma
    // baris yang di-remove — kalau dipanggil manual terpisah di sini, skema M&M
    // tidak akan pernah match dgn benar karena baris pasangannya tak ikut dikirim.
    toast.success('Trade Agreement dilepas — Price Group (bila ada) akan diterapkan ulang otomatis.')
  }

  // ── Potongkan Paket ──
  // Baris eligible = tercentang, tipe Treatment, sumber AP. Tombol aktif bila ≥1 eligible.
  const potongEligibleLines = selectedLines.filter(l => l.type === 'Treatment' && l.sumber === 'AP')
  const potongBtnActive = potongEligibleLines.length > 0

  // Opsi paket yg tersedia untuk 1 treatment (hasil check-kepemilikanpaket-treatment).
  // owner_* & relasi: info pemilik asli — paket bisa milik customer transaksi ini
  // sendiri ('Milik Sendiri') atau milik org lain yg mendaftarkan customer ini sbg
  // pemakai terdaftar ('Pemakai Terdaftar', lihat pos_pemakai_paket).
  interface PotongPaketOpt {
    salesorder: string; paket_kode: string; paket_nama: string; sisa: number; kadaluarsa: string
    owner_cust_acc: string; owner_nama: string; relasi: 'Milik Sendiri' | 'Pemakai Terdaftar'
    // Diskon SAAT PAKET DIBELI (detail_jual_paket baris Headers) — dipakai utk
    // mengisi kolom diskon baris AP setelah "Potongkan Paket".
    diskon_pct: number; diskon_name: string; pricegroup: string
  }
  const [potongOpen, setPotongOpen]       = useState(false)
  const [, setPotongBusy]                 = useState(false)
  const [potongLineKey, setPotongLineKey] = useState<number | null>(null)  // baris treatment yg sedang dipotong
  const [potongOpts, setPotongOpts]       = useState<PotongPaketOpt[]>([])
  // Alokasi unit per paket (key = salesorder|paket_kode → unit) yg sedang dirakit
  // di modal. Key gabungan supaya 2 paket berbeda dgn salesorder sama (1 SO jual
  // >1 paket) bisa dialokasi terpisah, konsisten dgn presisi pemotongan backend.
  const [potongAlloc, setPotongAlloc]     = useState<Record<string, number>>({})
  const potongKey = (o: { salesorder: string; paket_kode: string }) => `${o.salesorder}|${o.paket_kode}`

  const potongLine = lines.find(l => l.key === potongLineKey) || null
  const potongQty  = potongLine ? (parseFloat(potongLine.qty) || 0) : 0
  const potongTotalUnit = Object.values(potongAlloc).reduce((s, u) => s + (u || 0), 0)

  async function openPotongPaket() {
    if (!potongBtnActive) return
    // Ambil baris eligible pertama (1 modal = 1 treatment). Sisanya diproses ulang.
    const target = potongEligibleLines[0]
    if (!partyId) { toast.error('Customer wajib dipilih dulu.'); return }
    setPotongBusy(true)
    setPotongLineKey(target.key)
    try {
      const r = await apiFetch<{ success: boolean; found: boolean; results: { kpaket_salesorder: string; paket_kode: string; paket_nama: string; kpaket_sisa: number; kadaluarsa: string; owner_cust_acc: string; owner_nama: string | null; relasi: string; paket_diskon_pct: string | number | null; paket_diskon_name: string | null; paket_pricegroup: string | null }[] }>(
        `${API.checkKepemilikanPaketTreatment}?cust_no=${encodeURIComponent(partyId)}&cabangkode=${encodeURIComponent(cabang)}&kode=${encodeURIComponent(target.kode)}`
      )
      if (!r.success || !r.found || r.results.length === 0) {
        toast.error('Customer tidak memiliki paket untuk treatment ini.')
        return
      }
      const opts: PotongPaketOpt[] = r.results.map(x => ({
        salesorder: x.kpaket_salesorder, paket_kode: x.paket_kode, paket_nama: x.paket_nama,
        sisa: Number(x.kpaket_sisa) || 0, kadaluarsa: x.kadaluarsa ?? '',
        owner_cust_acc: x.owner_cust_acc ?? '', owner_nama: x.owner_nama ?? '',
        relasi: x.relasi === 'Pemakai Terdaftar' ? 'Pemakai Terdaftar' : 'Milik Sendiri',
        diskon_pct: Number(x.paket_diskon_pct) || 0,
        diskon_name: x.paket_diskon_name ?? '',
        pricegroup: x.paket_pricegroup ?? '',
      }))
      setPotongOpts(opts)
      // Prefill dari alokasi yg sudah ada di baris (kalau membuka ulang).
      const pre: Record<string, number> = {}
      for (const a of target.paket_alloc) pre[potongKey(a)] = a.unit
      setPotongAlloc(pre)
      setPotongOpen(true)
    } catch { toast.error('Gagal memuat paket customer.') }
    finally { setPotongBusy(false) }
  }

  function setPotongUnit(key: string, unit: number, sisa: number) {
    const clamped = Math.max(0, Math.min(unit, sisa))
    setPotongAlloc(prev => ({ ...prev, [key]: clamped }))
  }

  function confirmPotongPaket() {
    if (!potongLine) return
    if (potongTotalUnit === 0) { toast.error('Belum ada unit paket yang dipilih.'); return }
    if (potongTotalUnit > potongQty) { toast.error(`Unit dipilih (${potongTotalUnit}) melebihi qty baris (${potongQty}).`); return }
    if (potongTotalUnit < potongQty) { toast.error(`Unit dipilih (${potongTotalUnit}) kurang dari qty baris (${potongQty}). Harus sama.`); return }
    const usedOpts = potongOpts.filter(o => (potongAlloc[potongKey(o)] || 0) > 0)
    const alloc: PaketAlloc[] = usedOpts
      .map(o => ({ salesorder: o.salesorder, paket_kode: o.paket_kode, paket_nama: o.paket_nama, unit: potongAlloc[potongKey(o)] }))
    // Diskon baris AP diambil dari paket yang dipotong (detail_jual_paket saat
    // paket dibeli), BUKAN dari Price Group transaksi berjalan. Bila dipotong dari
    // >1 paket dgn diskon berbeda, pakai paket pertama (alokasi terbesar dulu
    // tidak relevan — nilai baris AP sendiri = 0/tidak ditagih; ini hanya jejak
    // promo asal paket). diskon_auto=true supaya effect Price Group tidak menimpa.
    const src = usedOpts[0]
    const promoRef = src ? (src.diskon_name || src.pricegroup || '') : ''
    const diskonPatch: Partial<PosLine> = src && (src.diskon_pct > 0 || promoRef !== '')
      ? { diskon_type: 'Persen', diskon_value: src.diskon_pct, diskon_ref: promoRef, diskon_auto: true, diskon_ta: false }
      : { ...CLEAR_DISKON }
    updateLine(potongLine.key, {
      sumber: 'AP',
      sumber_matched: alloc[0]?.salesorder ?? '',
      paket_alloc: alloc,
      ...diskonPatch,
    })
    toast.success(`Paket dipotong untuk "${potongLine.nama}" (${potongTotalUnit} unit).`)
    setPotongOpen(false)
    setPotongLineKey(null)
    setPotongOpts([])
    setPotongAlloc({})
  }

  function openVoucher() {
    if (!voucherBtnActive) return
    setVoucherInput('')
    setVoucherInfo(null)
    setVoucherOpen(true)
  }

  // Enter kode → validasi ke backend, tampilkan info voucher.
  async function checkVoucher() {
    const serial = voucherInput.trim()
    if (!serial) { toast.warning('Masukkan kode voucher.'); return }
    if (!cabang) { toast.error('Pilih cabang dulu.'); return }
    setVoucherBusy(true)
    setVoucherInfo(null)
    try {
      const r = await apiFetch<{ success: boolean; message?: string; voucher?: typeof voucherInfo }>(
        `${API.posVoucherDiskon}?serial=${encodeURIComponent(serial)}&cabang=${encodeURIComponent(cabang)}`,
        { cache: 'no-store' },
      )
      if (!r.success || !r.voucher) { toast.error(r.message ?? 'Voucher tidak valid.'); return }
      setVoucherInfo(r.voucher)
    } catch { toast.error('Gagal memvalidasi voucher.') }
    finally { setVoucherBusy(false) }
  }

  // OK → terapkan voucher ke baris terpilih (pola AX D365 F&O).
  //   Beban 'Operasional' → voucher = DISKON penjualan (contra-revenue). Gross
  //     BERKURANG: isi diskon% baris. Persen langsung; Nominal di-prorate.
  //   Beban 'Lainnya' (marketing) → voucher = BEBAN divisi lain. Gross PENUH:
  //     baris TIDAK didiskon. Nilai voucher hanya mengurangi tagihan customer &
  //     memicu jurnal Dr Beban saat post (voucher_beban_amount).
  function applyVoucher() {
    if (!voucherInfo) return
    // Baris sumber='AP' selalu dikecualikan — harga & diskon-nya paten, tak
    // boleh ikut ter-apply voucher meski tercentang.
    const sel = lines.filter(l => l.selected && l.sumber !== 'AP')
    if (sel.length === 0) { toast.error('Semua baris terpilih adalah Ambil Paket (AP) — tidak bisa didiskon.'); return }
    const isPersen = voucherInfo.tipe === 'Diskon Persen'
    const isBebanLain = voucherInfo.beban === 'Lainnya'

    const grossArr = sel.map(l => lineGross(l))
    const totalGross = grossArr.reduce((s, g) => s + g, 0)
    if (totalGross <= 0) { toast.error('Baris terpilih tidak punya nilai.'); return }

    // Nilai rupiah voucher atas baris terpilih.
    const voucherRp = isPersen
      ? totalGross * Math.min(100, Math.max(0, voucherInfo.nominal)) / 100
      : voucherInfo.nominal
    // Tolak bila nilai voucher melebihi total baris terpilih.
    if (voucherRp > totalGross + 0.005) {
      toast.error(`Nilai voucher ${fmtRp(voucherRp)} melebihi total baris terpilih ${fmtRp(totalGross)}.`)
      return
    }

    if (isBebanLain) {
      // Beban Lainnya: revenue penuh — JANGAN diskon baris. Simpan nilai beban.
      setVoucherBebanAmt(Math.round(voucherRp * 100) / 100)
      // Setting aktif: voucher tetap jadi satu-satunya skema diskon — diskon lain
      // dilepas walau voucher-nya beban marketing (harga baris tidak berubah).
      if (voucherReplaceAll) setLines(prev => prev.map(l => l.sumber === 'AP' ? l : { ...l, ...CLEAR_DISKON }))
    } else {
      // Operasional: isi diskon% baris (persen langsung / nominal prorate).
      const perLinePct = new Map<number, number>()
      sel.forEach((l, i) => {
        const shareRp = isPersen ? grossArr[i] * voucherInfo.nominal / 100 : voucherInfo.nominal * grossArr[i] / totalGross
        perLinePct.set(l.key, grossArr[i] > 0 ? Math.min(100, shareRp / grossArr[i] * 100) : 0)
      })
      setLines(prev => prev.map(l => {
        if (perLinePct.has(l.key)) {
          return { ...l, diskon_type: 'Persen', diskon_value: perLinePct.get(l.key)!, diskon_auto: true, diskon_ta: false, diskon_ref: `Voucher ${voucherInfo.serial}` }
        }
        // Setting aktif: baris LAIN (tak tercentang) juga dilepas diskonnya —
        // voucher jadi satu-satunya diskon di transaksi ini. Baris AP dikecualikan
        // (diskonnya milik paket, bukan skema transaksi berjalan).
        if (voucherReplaceAll && l.sumber !== 'AP') return { ...l, ...CLEAR_DISKON }
        return l
      }))
      setVoucherBebanAmt(0)
    }

    setAppliedVoucher(voucherInfo.serial)
    setAppliedVoucherNama(voucherInfo.nama)
    setVoucherOpen(false)
    const nilaiStr = isPersen ? `${voucherInfo.nominal}%` : fmtRp(voucherInfo.nominal)
    const bebanStr = isBebanLain ? ` — beban marketing ${fmtRp(voucherRp)} (harga tidak berubah)` : ''
    toast.success(`Voucher ${voucherInfo.serial} (${nilaiStr}) diterapkan ke ${sel.length} baris${bebanStr}.`)
  }

  function clearVoucher() {
    // Hapus diskon voucher dari baris yang memakainya (khusus Operasional).
    setLines(prev => prev.map(l => (l.diskon_ref?.startsWith('Voucher ') && appliedVoucher && l.diskon_ref === `Voucher ${appliedVoucher}`)
      ? { ...l, diskon_value: 0, diskon_auto: false, diskon_ref: '' } : l))
    setAppliedVoucher(''); setAppliedVoucherNama(''); setVoucherBebanAmt(0)
    toast.info('Voucher dilepas dari transaksi.')
  }

  // Sumber diskon eksplisit per baris — dikirim ke backend (posline_diskon_source)
  // supaya recall draft bisa restore diskon_ta dengan tepat (bukan menebak dari
  // nama diskon_ref, yang ambigu & rapuh terhadap rename).
  function lineDiskonSource(l: PosLine): 'None' | 'Manual' | 'AllDiskon' | 'Voucher' | 'TradeAgreement' {
    if (l.diskon_ta) return 'TradeAgreement'
    if (l.diskon_ref?.startsWith('Voucher ')) return 'Voucher'
    if (l.diskon_auto) return 'AllDiskon'
    if (l.diskon_value > 0 || l.diskon_ref !== '') return 'Manual'
    return 'None'
  }

  // ── Save / Post ──
  // paymentsOverride: dipakai Tukar Barang "klop" (handleBayarClick) — setState
  // React tidak langsung tereflect di render yang sama, jadi memaksa payments=[]
  // via setPayments() lalu langsung memanggil handleSave() akan tetap membaca
  // `payments` LAMA dari closure (race). Override ini menghindarinya tanpa
  // perlu menunggu re-render.
  function buildPayload(doPost: boolean, paymentsOverride?: Payment[]): Record<string, string> {
    const pays = paymentsOverride ?? payments
    return {
      pos_id:  String(posId),
      // Kunci idempotensi: sama selama transaksi ini belum berhasil tersimpan.
      // Kalau jaringan lambat lalu request diulang, backend mengenali key yang
      // sama dan mengembalikan faktur yang sudah ada — bukan membuat faktur kedua.
      idem_key: idemKeyRef.current,
      cabang, pool, type: saleType,
      rmtm, rm_norm: rmNorm,
      tanggal: new Date().toISOString().slice(0, 10),
      cust_no: partyId, cust_acc: custAcc, cust_nama: custNama,
      comment, event,
      // Price Group ("rumah diskon") yang aktif saat transaksi ini dibuat —
      // disimpan sbg NAMA (bukan id) di detail_jual_paket.dpaket_pricegroup
      // supaya laporan penjualan Paket tetap terbaca walau group di-rename/hapus.
      // id + nama Price Group: id dipakai saat recall utk memulihkan group yang
      // sama; nama disimpan sbg jejak historis (tetap terbaca bila group dihapus).
      price_group_id: diskonGroup || '',
      price_group_nama: diskonGroupOpts.find(o => o.value === diskonGroup)?.label ?? '',
      voucher_serial: appliedVoucher,
      voucher_nama: appliedVoucherNama,
      voucher_beban_amount: String(voucherBebanAmt),
      gv_no: gvNo, gv_action: gvAction,
      do_post: doPost ? '1' : '',
      lines: JSON.stringify(lines.map(l => ({
        type: l.type, pool, ref_id: l.ref_id, kode: l.kode, nama: l.nama, satuan: l.satuan,
        gudang: l.gudang, kategori: l.kategori, is_paket: l.type === 'Paket' ? 'Paket' : 'Satuan',
        // harga = harga asli (referensi/histori). subtotal = gross efektif yg ditagih
        // (0 bila Treatment sumber='AP' tervalidasi — sudah dibayar saat beli paket).
        qty: parseFloat(l.qty) || 0, harga: l.harga, subtotal: lineGross(l),
        // Diskon baris = persen; backend memakai rupiah efektif utk PPN/jurnal.
        diskon_type: 'Rupiah', diskon_value: lineDiskonRp(l),
        diskon_input_type: 'Persen', diskon_input_value: linePct(l), diskon_ref: l.diskon_ref,
        // Sumber diskon + status "Trade Agreement di-remove" — supaya recall draft
        // bisa restore diskon_ta/diskon_ta_excluded dgn tepat (lihat pickRecall).
        diskon_source: lineDiskonSource(l), ta_excluded: l.diskon_ta_excluded ? 'Y' : 'N',
        sales_group: l.sales_group, sales_group2: l.sales_group2, nurse: l.nurse,
        dtindakan: l.dtindakan, rmtm: l.rmtm, cabin_numb: l.cabin_numb, rmp_id: l.rmp_id, source: l.source,
        ppn: l.ppn, ppn_rate: l.ppn_rate,
        sumber: l.type === 'Treatment' ? l.sumber : '', sumber_matched: l.type === 'Treatment' ? l.sumber_matched : '',
        paket_alloc: l.type === 'Treatment' && l.sumber === 'AP' ? JSON.stringify(l.paket_alloc) : '',
        catatan: l.catatan,
        // Tukar Barang: posline_id baris asli yang diretur. Backend meng-abaikan
        // harga/diskon kiriman di atas utk baris ini & men-derive ulang dari baris
        // asli (trust boundary) — lihat Pos::validateExchangeLines().
        retur_of: l.retur_of || undefined,
      }))),
      // Tukar Barang refund: baris pembayaran dikirim NEGATIF (uang keluar ke
      // customer) — bridge antara UX frontend (magnitude + flag isRefund) dgn
      // kontrak backend (amount bertanda, lihat doPost() payment loop).
      payments: JSON.stringify(pays.map(p => ({
        method: p.method, type: p.type, amount: isRefund ? -Math.abs(p.amount) : p.amount, ref: p.ref,
        bank: p.bank, bank_account_id: p.bank_account_id, card_type: p.card_type, no_kartu: p.no_kartu, no_akun: p.no_akun,
        vendor: p.vendor, gv_no: p.gv_no, atas_nama: p.atas_nama,
      }))),
      // Produk saran dokter: id yang dimuat + qty aktual yang ditebus per rmp_id.
      // Backend bandingkan qty saran (rmp_qty) vs qty ditebus → Ya/Sebagian/Tidak.
      rmp_suggested: JSON.stringify(rmSuggestedRmpIds),
      rmp_bought:    JSON.stringify(
        lines.filter(l => l.rmp_id).map(l => ({ rmp_id: l.rmp_id, qty: parseFloat(l.qty) || 0 }))
      ),
      pemakai_paket: isPaket ? JSON.stringify(pemakaiPaket.map(p => ({ cust_acc: p.cust_acc, party_id: p.party_id, nama: p.nama }))) : '[]',
    }
  }

  function validate(forPost: boolean): string | null {
    // Gate shift kasir — hanya pesan lebih ramah di UI; penegakan sebenarnya
    // ada di backend (Pos::doPost membaca app_setting pos_shift_required).
    if (forPost && shiftAccess?.shift_required && !shiftAccess.open_shift)
      return 'Anda belum membuka shift. Klik "Buka Kas" di kanan atas sebelum memproses transaksi.'
    if (!custAcc) return 'Customer wajib dipilih.'
    if (!partyId) return 'Party ID customer wajib ada.'
    if (!lines.length) return 'Minimal satu baris item.'
    // Baris Tukar Barang (retur_of terisi) SELALU qty negatif & TIDAK punya
    // ref_id (identitasnya lewat retur_of → posline_id baris asli, bukan
    // ref_id/produk_id master spt baris jual biasa) — sengaja dikecualikan
    // dari aturan "harus ada ref_id & qty > 0" milik baris jual.
    if (lines.some(l => l.retur_of ? (parseFloat(l.qty) || 0) >= 0 : (!l.ref_id || (parseFloat(l.qty) || 0) <= 0)))
      return 'Setiap baris harus punya item & qty valid (baris jual > 0, baris retur < 0).'
    if (isGiftVoucher) {
      if (!gvNo.trim()) return 'No. Gift Voucher wajib diisi (manual atau Generate).'
      if (lines.some(l => l.harga <= 0)) return 'Nominal Gift Voucher harus lebih dari 0.'
      if (gvAction === 'TopUp' && !gvLookupResult) return 'Cari & pilih GV yang akan di-top up dulu.'
    }
    // Baris Treatment wajib punya Production Order (PRJ) sebelum dibayar/post.
    // Baris Retail (Produk) bebas — tidak perlu dicek.
    // PENGECUALIAN: mode "Treatment Tanpa Rekam Medis" (walk-in) — PO boleh kosong
    // karena tidak ada tindakan rekam medis yang jadi dasar PRJ-nya. Kasir tetap
    // BISA membuat PO manual bila diperlukan, hanya tidak diwajibkan.
    if (forPost && !(isTreatment && treatmentTanpaRm) && lines.some(l => l.type === 'Treatment' && !l.cabin_numb))
      return 'Setiap baris Treatment wajib punya Production Order (klik "Tambah PO") sebelum dibayar.'
    // Baris Ambil Paket (AP) wajib sudah di-"Potongkan Paket" (punya alokasi unit)
    // sebelum dibayar — AP dikeluarkan dari tagihan tapi harus tervalidasi/dialokasi.
    if (forPost && apNotAllocated)
      return 'Ada baris Ambil Paket yang belum dipotong. Klik "Potongkan Paket" dulu sebelum membayar.'
    // Pastikan sisa saldo GV cukup sebelum bayar — GV bisa dibayar parsial
    // (sisanya via metode lain), tapi nilai yang diambil tidak boleh melebihi sisa.
    if (forPost) {
      const gvShort = payments.find(p => p.type === 'Gift Voucher' && (!p.gv_no || p.amount > p.gv_sisa + 0.5))
      if (gvShort) return gvShort.gv_no
        ? `Sisa GV ${gvShort.gv_no} tidak cukup (sisa Rp ${fmtRp(gvShort.gv_sisa)}, diambil Rp ${fmtRp(gvShort.amount)}).`
        : 'Pilih No. GV untuk metode pembayaran Gift Voucher.'
    }
    // Guard nominal baris pembayaran: kosong/NaN (input tidak valid), 0 (baris
    // tak berguna, hanya bikin bingung rekonsiliasi kas), atau tepat ±1 (nyaris
    // selalu salah ketik — mis. maksud "100.000" tapi kepencet jadi "1"; nilai
    // sekecil itu bukan pembayaran/refund yang wajar). Refund/Tukar Barang tetap
    // boleh negatif (arah uang keluar), guard ini hanya menolak magnitude yang
    // mustahil sebagai pembayaran sungguhan, bukan tanda minusnya.
    if (forPost) {
      const badAmt = payments.find(p => !Number.isFinite(p.amount) || p.amount === 0 || Math.abs(p.amount) === 1)
      if (badAmt) return `Nominal pembayaran "${badAmt.method || badAmt.type}" tidak valid (kosong/0/1). Periksa kembali jumlahnya.`
    }
    return null
  }

  // paymentsOverride: lihat catatan di buildPayload() — dipakai Tukar Barang
  // "klop" utk memaksa payments=[] tanpa race thd setState React. Saat
  // override diberikan, guard total-bayar-vs-tagihan di bawah DILEWATI —
  // pemanggilnya (handleBayarClick) sudah menjamin selisih ≈ 0 lewat
  // isExchangeSettled sebelum sampai ke sini, jadi payments=[] memang valid.
  async function handleSave(doPost: boolean, paymentsOverride?: Payment[]) {
    const err = validate(doPost)
    if (err) { toast.error(err); return }
    // Tukar Barang refund: totalBayar NEGATIF (uang keluar), netToPay tetap
    // magnitude non-negatif — bandingkan |totalBayar| thd netToPay, bukan
    // langsung (perbandingan biasa akan selalu gagal utk angka negatif).
    // Toleransi disamakan dgn backend (Pos::doPost() $TOLERANSI_BAYAR) — HANYA
    // utk floating-point epsilon, bukan "boleh kurang bayar sekian rupiah".
    // Sebelumnya 0.5 di sini vs (dulu) 1 di backend: beda nilai tapi tidak
    // masalah SELAMA backend lebih longgar (validator akhir yg menentukan).
    // Setelah backend diperketat ke 0.005, frontend yg lebih longgar (0.5)
    // akan meloloskan pembayaran kurang sampai ~Rp0,5 yang lalu DITOLAK
    // backend — kasir kena error membingungkan utk selisih receh. Disamakan.
    const TOLERANSI_BAYAR = 0.005
    if (doPost && !paymentsOverride) {
      if (isRefund) {
        if (Math.abs(totalBayar) + TOLERANSI_BAYAR < netToPay) { toast.error('Refund belum menutupi nilai yang harus dikembalikan ke customer.'); return }
      } else if (totalBayar + TOLERANSI_BAYAR < netToPay) {
        toast.error('Pembayaran belum menutupi total.'); return
      }
    }

    setSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; pos_id?: number; pos_no?: string; idempotent?: boolean }>(
        API.posSave, { method: 'POST', body: toFormBody(buildPayload(doPost, paymentsOverride)) }
      )
      if (!r.success) { toast.error(r.message); return }

      // Backend mendeteksi permintaan ganda (idem_key sudah dipakai): transaksi
      // TIDAK dibuat dua kali. Bersihkan form seperti sukses biasa, tapi jangan
      // klaim ulang Trade Agreement (sudah diklaim di request pertama).
      if (r.idempotent) {
        toast.info(r.message)
        if (r.pos_id) openReceipt(r.pos_id)
        idemKeyRef.current = newIdemKey()
        resetForm()
        return
      }

      toast.success(r.message)
      // Transaksi berhasil tersimpan → kunci baru untuk transaksi berikutnya.
      idemKeyRef.current = newIdemKey()
      // Klaim Birthday Discount HANYA dicatat saat transaksi benar-benar di-Post
      // (Invoiced) — draft yang dibatalkan tidak boleh menghabiskan jatah klaim
      // tahunan customer. Ambil no. Trade Agreement unik dari baris yang terkunci TA.
      if (doPost && taAppliedRef.current.size > 0) {
        const taNos = new Set(taAppliedRef.current.values())
        for (const taNo of taNos) {
          apiFetch(API.tradeAgreementClaim, {
            method: 'POST',
            body: toFormBody({ ta_no: taNo, cust_no: partyId, cust_acc: custAcc, cust_nama: custNama, cabang, pos_no: r.pos_no ?? '' }),
          }).catch(() => {})
        }
      }
      // Setelah post/Invoiced → buka faktur untuk dicetak.
      if (doPost && r.pos_id) openReceipt(r.pos_id)
      // Refresh status shift (rekap Z ikut bertambah) setelah transaksi diposting.
      if (doPost) loadShiftAccess()
      // Simpan draft maupun post → kosongkan form untuk transaksi berikutnya.
      resetForm()
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan.')
    } finally { setSaving(false); setConfirmPost(false); setConfirmDraft(false); setPayOpen(false) }
  }

  const inputCls = 'h-[1.8rem] w-full px-2 text-[13px] border border-gray-300 rounded outline-none focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-500'
  const labelCls = 'block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1'

  // ── Gerbang akses POS ──
  // Hanya user yang di-assign ke sebuah Device (Channel Deployment) + grup
  // Administrator yang boleh memakai POS. Hak akses menu (CRUDS) saja TIDAK
  // cukup. Penegakan sebenarnya ada di backend; ini tampilan penguncinya.
  if (shiftAccess && !shiftAccess.can_use_pos) {
    return (
      <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
        <PageHeader breadcrumbs={[{ label: 'Customer Service' }, { label: 'POS' }]} title="Point of Sale" />
        <div className="flex-1 min-h-0 flex items-center justify-center">
          <div className="max-w-md w-full text-center">
            <div className="mx-auto w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center mb-4">
              <Lock className="w-8 h-8 text-amber-500" />
            </div>
            <h1 className="text-2xl font-semibold text-gray-900 mb-2">POS Terkunci</h1>
            <p className="text-sm text-gray-500 mb-1">
              Akun Anda belum di-assign ke Device/Register kasir mana pun di cabang{' '}
              <strong>{shiftAccess.cabang || '—'}</strong>.
            </p>
            <p className="text-sm text-gray-500 mb-6">
              Minta administrator menambahkan Anda lewat <strong>Settings → POS → POS Device</strong>.
            </p>
            <div className="inline-flex items-center gap-2 text-[12px] text-gray-400 border border-gray-200 rounded-lg px-3 py-2 bg-gray-50">
              <User size={14} /> {user?.user_nama ?? user?.user_name} · {user?.user_groupname}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0" style={{ zoom: 1.05 }}>
      <PageHeader
        /* Device tampil di breadcrumb (bukan judul) agar judul tetap bersih. */
        breadcrumbs={[
          { label: 'Customer Service' },
          { label: 'POS' },
          ...(activeDeviceLabel ? [{ label: activeDeviceLabel }] : []),
        ]}
        title="Point of Sale"
        right={
          /* ── Grup toolbar Kas / Recall / Action — satu unit menyatu (pola OP) ── */
          <div className="flex items-stretch self-center rounded-lg border border-gray-300 divide-x divide-gray-300 bg-white">
            {/* ── Shift kasir: status + aksi jadi satu tombol ──
                Hijau + titik berkedip = shift berjalan (klik → tutup kas),
                kuning/abu = belum buka kas (klik → buka kas). Menampilkan kode
                device & lama shift supaya kasir tahu kalau lupa menutup. */}
            {shiftAccess?.open_shift ? (
              <button type="button" onClick={() => setShiftModalOpen(true)}
                title={`Shift ${shiftAccess.open_shift.shift_no} — dibuka ${shiftAccess.open_shift.shift_open_at ?? '-'} di ${shiftAccess.open_shift.shift_device_kode}. Klik untuk tutup kas.`}
                className="flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium rounded-l-[7px] text-green-700 bg-green-50 hover:bg-green-100 transition-colors">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                Shift Buka
                <span className="font-mono text-[11px] opacity-70">{shiftAccess.open_shift.shift_device_kode}</span>
                {shiftOpenSince && <span className="text-[11px] opacity-70">· {shiftOpenSince}</span>}
              </button>
            ) : (
              <button type="button" onClick={() => setShiftModalOpen(true)}
                title={shiftAccess?.shift_required
                  ? 'Anda belum membuka shift. Transaksi tidak bisa diproses sebelum Buka Kas.'
                  : 'Buka shift kasir (buka kas) sebelum mulai bertransaksi'}
                className={cn(
                  'flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium rounded-l-[7px] transition-colors',
                  shiftAccess?.shift_required
                    ? 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                    : 'text-brand-700 bg-brand-50 hover:bg-brand-100',
                )}>
                <span className={cn('w-1.5 h-1.5 rounded-full',
                  shiftAccess?.shift_required ? 'bg-amber-500' : 'bg-brand-500')} />
                Belum Buka Kas
              </button>
            )}

            <button type="button" onClick={openRecall}
              title="Panggil order tersimpan yang belum dibayar"
              className="flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium text-gray-700 hover:bg-gray-50 transition-colors">
              <FolderOpen className="w-3.5 h-3.5" /> Recall Order
            </button>

            {/* ── Action dropdown (Cetak Z / Full Screen / Clear / Hapus Order) ── */}
            <div className="relative" ref={actionDropRef}>
              <button type="button" onClick={() => setActionDropOpen(v => !v)}
                className={cn(
                  'flex items-center gap-1.5 h-8 px-3 text-[13px] font-medium transition-colors rounded-r-[7px]',
                  actionDropOpen ? 'text-gray-900 bg-gray-100' : 'text-gray-700 hover:bg-gray-50',
                )}>
                <ListChecks className="w-3.5 h-3.5" />
                Action
                <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', actionDropOpen && 'rotate-180')} />
              </button>
              {actionDropOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-[230px] bg-white border border-gray-200 rounded-lg shadow-theme-lg z-50 py-1 overflow-hidden">
                  <button type="button"
                    onClick={() => { setStockOpen(true); setActionDropOpen(false) }}
                    title="Lihat stok on-hand produk di cabang ini"
                    className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                    <PackageSearch className="w-3.5 h-3.5" />
                    <span className="flex-1">Cek Stok Aktual</span>
                    <span className="text-[10px] font-mono text-gray-400">F2</span>
                  </button>
                  <div className="h-px bg-gray-100 mx-1" />
                  <button type="button"
                    onClick={() => { setJournalOpen(true); setActionDropOpen(false) }}
                    title="Daftar transaksi POS — cetak ulang struk & retur"
                    className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span className="flex-1">Show Journal</span>
                    <span className="text-[10px] font-mono text-gray-400">F6</span>
                  </button>
                  <div className="h-px bg-gray-100 mx-1" />
                  <button type="button"
                    onClick={() => { setShiftListOpen(true); setActionDropOpen(false) }}
                    title="Riwayat buka/tutup kas — cetak ulang X/Z-Report"
                    className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                    <History className="w-3.5 h-3.5" />
                    <span className="flex-1">Shifts</span>
                    <span className="text-[10px] font-mono text-gray-400">F7</span>
                  </button>
                  <div className="h-px bg-gray-100 mx-1" />
                  <button type="button"
                    onClick={() => { setDiskonListOpen(true); setActionDropOpen(false) }}
                    title="Lihat skema diskon yang sedang berjalan di cabang ini"
                    className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                    <Tag className="w-3.5 h-3.5" />
                    <span className="flex-1">Show Diskon</span>
                    <span className="text-[10px] font-mono text-gray-400">F10</span>
                  </button>
                  <div className="h-px bg-gray-100 mx-1" />
                  <button type="button"
                    onClick={() => { setExchangeSearchOpen(true); setActionDropOpen(false) }}
                    title="Retur sebagian item dari faktur lama + tambah barang pengganti dalam 1 transaksi"
                    className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span className="flex-1">Tukar Barang</span>
                  </button>
                  <div className="h-px bg-gray-100 mx-1" />
                  <button type="button"
                    onClick={() => { setShortcutHelpOpen(true); setActionDropOpen(false) }}
                    title="Daftar pintasan keyboard kasir"
                    className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                    <Keyboard className="w-3.5 h-3.5" />
                    <span className="flex-1">Pintasan Keyboard</span>
                    <span className="text-[10px] font-mono text-gray-400">F1</span>
                  </button>
                  <div className="h-px bg-gray-100 mx-1" />
                  {!fullscreen && (
                    <>
                      <button type="button"
                        onClick={() => { window.open(`${import.meta.env.BASE_URL}pos/full`, '_blank', 'noopener,noreferrer'); setActionDropOpen(false) }}
                        className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-[13px] font-medium text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors">
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span className="flex-1">Full Screen</span>
                      </button>
                      <div className="h-px bg-gray-100 mx-1" />
                    </>
                  )}
                  <button type="button"
                    onClick={() => { resetForm(); setActionDropOpen(false) }}
                    title="Kosongkan form"
                    className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-[13px] font-medium text-red-600 hover:bg-red-50 transition-colors">
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="flex-1">Clear</span>
                    <span className="text-[10px] font-mono text-gray-400">F9</span>
                  </button>
                  {posId > 0 && !isTreatment && (
                    <>
                      <div className="h-px bg-gray-200 mt-1.5 mb-1 mx-1" />
                      <button type="button"
                        onClick={() => { setDeleteTarget({ pos_id: posId, pos_no: posNo }); setActionDropOpen(false) }}
                        title="Hapus draft order yang sedang dimuat"
                        className="w-full flex items-center gap-2 text-left px-3.5 py-2 text-[13px] font-medium text-red-600 hover:bg-red-50 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="flex-1">Hapus Order</span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-red-100 text-red-700">Draft</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        }
      />

      {/* ── Type selector — segmented group, seragam dgn toolbar Recall/Action ── */}
      <div className="flex items-center gap-2 mb-3">
        <div className="flex items-stretch rounded-lg border border-gray-300 divide-x divide-gray-300 bg-white overflow-hidden">
          {SALE_TYPES.map(t => (
            <button key={t.value} type="button"
              onClick={() => { if (isRecalled) { toast.error('Order di-recall — tipe tidak bisa diganti.'); return } if (!lines.length) { setSaleType(t.value); setPayments([]); setRmtm(''); setRmNorm(''); setGvNo(''); setGvAction('Issued'); setGvLookupQuery(''); setGvLookupResult(null); if (t.value === 'Retail' || t.value === 'Gift Voucher') setPool('Retail'); if (t.value === 'Paket') setPool('Paket') } else toast.error('Kosongkan lines dulu untuk ganti type.') }}
              className={cn('inline-flex items-center gap-1.5 h-8 px-3.5 text-[13px] font-medium transition-colors',
                saleType === t.value ? 'bg-brand-600 text-white' : 'text-gray-700 hover:bg-gray-50')}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>
        {posNo && <span className="ml-2 text-sm font-mono text-gray-500">Draft: {posNo}</span>}

        {/* ── Total (gaya kasir) sejajar button tipe, rata kanan ── */}
        <div className="ml-auto flex items-baseline gap-2">
          {/* <span className="text-xs font-medium uppercase tracking-wide text-gray-400">Total</span> */}
          <span className="tabular-nums font-bold leading-none text-3xl sm:text-4xl text-gray-900">
            <span className="text-lg align-baseline mr-1 text-gray-400">Rp</span>{fmtRp(grandTotal)}
          </span>
        </div>
      </div>

      {/* ── Full-width content ── */}
      <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-auto">
        {/* Header form */}
        <div className="bg-white border border-gray-200 rounded-lg p-3 flex flex-col gap-3">
          {isTreatment && (
            <div>
              <label className={labelCls}>Rekam Medis *</label>
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={() => setRmOpen(true)} className="gap-1.5 shrink-0"
                  disabled={!canCreate}
                  title={canCreate ? undefined : 'Butuh hak akses Create (C) pada menu Point Of Sales.'}>
                  <Search size={14} /> Cari Rekam Medis
                </Button>
                <input className={cn(inputCls, 'flex-1')} value={rmNorm} readOnly disabled placeholder="Belum dipilih — klik Cari Rekam Medis" />
              </div>
            </div>
          )}

          {isGiftVoucher && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 grid grid-cols-12 gap-3">
              <div className="col-span-3">
                <label className={labelCls}>Tipe *</label>
                <select className={cn(inputCls, 'bg-white')} value={gvAction}
                  onChange={e => { setGvAction(e.target.value as GvAction); setGvNo(''); setGvLookupQuery(''); setGvLookupResult(null) }}>
                  <option value="Issued">Issued (GV Baru)</option>
                  <option value="TopUp">Top Up (GV Existing)</option>
                </select>
              </div>
              {gvAction === 'TopUp' && (
                <div className="col-span-4">
                  <label className={labelCls}>Cari No. GV Existing *</label>
                  <div className="flex items-center gap-2">
                    <input className={cn(inputCls, 'flex-1 font-mono')} value={gvLookupQuery}
                      onChange={e => setGvLookupQuery(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); lookupGvForTopUp() } }}
                      placeholder="Ketik / scan no. GV..." />
                    <Button size="sm" variant="outline" onClick={lookupGvForTopUp} disabled={gvLookupBusy} className="gap-1 shrink-0">
                      <Search size={13} /> {gvLookupBusy ? '...' : 'Cari'}
                    </Button>
                  </div>
                </div>
              )}
              <div className={cn(gvAction === 'TopUp' ? 'col-span-5' : 'col-span-9')}>
                <label className={labelCls}>No. Gift Voucher *</label>
                <div className="flex items-center gap-2">
                  <input className={cn(inputCls, 'flex-1 font-mono')} value={gvNo}
                    onChange={e => setGvNo(e.target.value)}
                    readOnly={gvAction === 'TopUp'} disabled={gvAction === 'TopUp'}
                    placeholder={gvAction === 'Issued' ? 'Isi manual atau klik Generate...' : 'Otomatis dari hasil pencarian'} />
                  {gvAction === 'Issued' && (
                    <Button size="sm" variant="outline" onClick={generateGv} disabled={gvGenBusy} className="gap-1 shrink-0">
                      {gvGenBusy ? '...' : 'Generate'}
                    </Button>
                  )}
                </div>
              </div>
              {gvAction === 'TopUp' && gvLookupResult && (
                <div className="col-span-12 flex items-center gap-4 text-[12px] text-gray-600 border-t border-amber-200 pt-2">
                  <span>Atas Nama: <strong>{gvLookupResult.atas_nama ?? '-'}</strong></span>
                  <span>Saldo Sekarang: <strong className="tabular-nums text-brand-600">{fmtRp(Number(gvLookupResult.gift_voucher_sisa))}</strong></span>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-4">
              <label className={labelCls}>Customer (No. Account) *</label>
              {/* Tab Treatment normalnya mengambil customer dari rekam medis, jadi
                  field ini terkunci. Pada mode "Treatment Tanpa Rekam Medis" tidak
                  ada sumber itu — customer harus bisa dipilih manual (selama baris
                  rekam medis belum dimuat). Mode Tukar Barang: customer WAJIB tetap
                  sama dgn pemilik faktur asal (sudah terisi otomatis saat pilih
                  baris retur) — tidak boleh diganti manual, supaya retur tidak
                  tertaut ke customer yang salah. */}
              {(saleType === 'Retail' || saleType === 'Gift Voucher' || saleType === 'Paket'
                || (isTreatment && treatmentTanpaRm && !isFromRekamMedis)) && !isRecalled && !isExchangeMode ? (
                <SelectSearch
                  value={custAcc} options={custOpts}
                  onChange={(v) => { const o = custOpts.find(x => x.value === v); setCustAcc(v); setPartyId(o?.party ?? ''); setCustNama(o?.nama ?? '') }}
                  onSearch={searchCustomer}
                  className="h-[1.8rem] px-2 !text-[13px]"
                  placeholder="Cari no account / nama..." searchPlaceholder="Ketik no account / nama..."
                />
              ) : (
                <input className={inputCls} value={custAcc} readOnly disabled
                  placeholder={isExchangeMode ? 'Dari faktur asal (Tukar Barang)' : isRecalled ? 'Dari order' : 'Dari rekam medis'} />
              )}
            </div>
            <div className="col-span-1 flex flex-col">
              <label className={labelCls}>&nbsp;</label>
              <Button type="button" variant="outline" size="sm"
                onClick={() => setGvKwitansiOpen(true)}
                disabled={!partyId}
                title={partyId ? (hasGvKwitansi ? 'Customer ini punya GV/Kwitansi bersisa' : 'Cek saldo GV/Kwitansi customer ini') : 'Pilih customer dahulu'}
                className={cn('h-[1.8rem] w-full px-1.5 gap-1 !text-[11px] whitespace-nowrap justify-center',
                  hasGvKwitansi && 'border-brand-400 text-brand-600 bg-brand-50 hover:bg-brand-100')}>
                <Receipt size={12} className={hasGvKwitansi ? 'text-brand-500' : undefined} /> Cek GV/Kwitansi
              </Button>
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Party ID</label>
              <input className={inputCls} value={partyId} readOnly disabled />
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Pool</label>
              <select className={cn(inputCls, 'bg-white')} value={pool} onChange={e => setPool(e.target.value)}
                disabled={isRetail || isGiftVoucher || isPaket || isRecalled || isFromRekamMedis}
                title={isFromRekamMedis ? 'Pool otomatis dari rekam medis (terkunci)' : isRecalled ? 'Pool terkunci (order di-recall)' : isPaket ? 'Pool terkunci ke Paket' : (isRetail || isGiftVoucher) ? 'Pool terkunci ke Retail' : undefined}>
                {poolOpts.map(p => <option key={p.value} value={p.value}>{poolLabel(p.label)}</option>)}
                {/* Pastikan nilai pool auto (mis. Non Medis) tetap tampil walau tak ada di master */}
                {!poolOpts.some(p => p.value === pool) && pool && <option value={pool}>{poolLabel(pool)}</option>}
              </select>
            </div>
            <div className="col-span-3">
              <label className={labelCls}>Event</label>
              <SelectSearch
                value={event} options={eventOpts}
                onChange={setEvent}
                disabled={cartAllAp}
                clearable={false}
                className="h-[1.8rem] px-2 !text-[13px]"
                placeholder="Regular" searchPlaceholder="Cari event..."
              />
            </div>
            <div className="col-span-4">
              <label className={labelCls}>Nama Customer</label>
              <input className={inputCls} value={custNama} readOnly disabled />
            </div>
            <div className="col-span-6">
              <label className={labelCls}>Transaction Comment</label>
              <input className={inputCls} value={comment} onChange={e => setComment(e.target.value)} placeholder="Catatan transaksi..." />
            </div>
          </div>
        </div>

        {/* Actions */}
        {/* Pemberitahuan mode baca-saja: tanpa ini tombol yang mati terlihat rusak. */}
        {!canCreate && (
          <div className="mb-2 px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-[12px] text-amber-800">
            Mode <strong>baca saja</strong> — Anda tidak memiliki hak <strong>Create (C)</strong> pada menu Point Of Sales,
            jadi tidak bisa menambah baris, memuat rekam medis, menyimpan draft, atau membayar. Hubungi Administrator.
          </div>
        )}
        {/* Toolbar item — komponen Toolbar/ToolbarButton/ToolbarMenu bawaan app
            (dipakai di seluruh modul lain, mis. ResourceSchedulingPage) supaya
            gaya tombolnya seragam & lebih ringkas drpd Button ukuran penuh. */}
        {/* Toolbar dipakai berdiri sendiri (bukan menyatu di atas tabel spt di
            modul lain) — tabel di bawah sudah punya border penuh sendiri,
            jadi kelas "merge" bawaan (mb-[-4px], border-b-0, rounded-t only)
            perlu dilepas supaya tidak menyisakan celah/border ganda. */}
        <Toolbar className="border-gray-300 rounded-b-md border-b mb-2">
          {/* Tab Treatment normalnya wajib muat rekam medis dulu. Setting
              "Treatment Tanpa Rekam Medis" mem-bypass kunci ini (kasus walk-in).
              Tombol netral (bukan pill brand penuh) — cukup ikon + label spt
              tombol toolbar lain, tidak perlu menonjol berlebihan. */}
          <ToolbarButton icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
            onClick={isGiftVoucher ? addGvLine : isPaket ? addPaketLine : addRetailLine}
            disabled={!canCreate || (isTreatment && !treatmentTanpaRm && lines.length === 0)}
            title={!canCreate ? 'Butuh hak akses Create (C) pada menu Point Of Sales.'
              : isTreatment && !treatmentTanpaRm && lines.length === 0 ? 'Muat rekam medis dulu (Cari Rekam Medis) sebelum menambah baris.' : undefined}>
            Tambah Baris
          </ToolbarButton>

          {saleType === 'Treatment' && (
            <ToolbarButton icon={<Package className="w-3.5 h-3.5 text-emerald-600" />}
              onClick={openPotongPaket} disabled={!potongBtnActive} active={potongBtnActive}>
              Potongkan Paket{potongEligibleLines.length > 0 ? ` (${potongEligibleLines.length})` : ''}
            </ToolbarButton>
          )}
          {isPaket && (
            <ToolbarButton icon={<Users className="w-3.5 h-3.5 text-gray-500" />}
              onClick={openPemakaiModal} disabled={!custAcc}
              title={!custAcc ? 'Pilih Customer (pembeli) dulu' : undefined}>
              Pemakai Paket
              <span className={cn('inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-bold',
                pemakaiPaket.length > 0 ? 'bg-brand-100 text-brand-700' : 'bg-gray-100 text-gray-400')}>
                {pemakaiPaket.length}
              </span>
            </ToolbarButton>
          )}
          <ToolbarButton icon={<Users className="w-3.5 h-3.5 text-gray-500" />}
            onClick={() => setSgAllOpen(true)} disabled={!lines.length}>
            Set All Sales Group
          </ToolbarButton>

          <ToolbarDivider />

          {/* Dropdown gabungan: Set Diskon Terpilih / Set Diskon Total / Voucher
              Diskon / Remove Trade Agreement. Tiap item tetap punya aturan
              disabled masing-masing — dropdown ini hanya menyatukan triggernya. */}
          <ToolbarMenu label="Diskon" icon={<Percent className="w-3.5 h-3.5 text-gray-500" />}
            disabled={diskonMenuDisabled} width={260}
            className={cn('border border-gray-300 bg-white', !diskonMenuDisabled && 'hover:bg-gray-50')}>
            {(close) => (
              <>
                <ToolbarMenuItem icon={<Percent className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" />}
                  disabled={selCount === 0}
                  onClick={() => { close(); setDiscSelOpen(true) }}>
                  Set Diskon Terpilih{selCount > 0 ? ` (${selCount})` : ''}
                </ToolbarMenuItem>
                <ToolbarMenuItem icon={<Percent className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" />}
                  disabled={!lines.length}
                  onClick={() => { close(); setDiscTotalOpen(true) }}>
                  Set Diskon Total
                </ToolbarMenuItem>
                <div className="h-px bg-gray-100 mx-2 my-1" />
                <ToolbarMenuItem tone="blue"
                  icon={<Ticket className={cn('w-3.5 h-3.5 flex-shrink-0', voucherBtnActive ? 'text-brand-500' : 'text-gray-500')} />}
                  disabled={!voucherBtnActive}
                  className={voucherBtnActive ? 'text-brand-600 font-medium' : undefined}
                  onClick={() => { close(); openVoucher() }}>
                  Voucher Diskon{selectedLines.length > 0 ? ` (${selectedLines.length})` : ''}
                </ToolbarMenuItem>
                <ToolbarMenuItem tone="red"
                  icon={<Cake className={cn('w-3.5 h-3.5 flex-shrink-0', taRemoveBtnActive ? 'text-pink-500' : 'text-gray-500')} />}
                  disabled={!taRemoveBtnActive}
                  className={taRemoveBtnActive ? 'text-pink-600 font-medium' : undefined}
                  title="Lepas Trade Agreement (Birthday Discount) dari baris terpilih"
                  onClick={() => { close(); removeTradeAgreement() }}>
                  Remove Trade Agreement{taSelectedLines.length > 0 ? ` (${taSelectedLines.length})` : ''}
                </ToolbarMenuItem>
              </>
            )}
          </ToolbarMenu>
          {appliedVoucher && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
              🎟 {appliedVoucher}
              <button type="button" onClick={clearVoucher} className="hover:text-emerald-900" title="Lepas voucher"><X size={12} /></button>
            </span>
          )}

          {/* Price Group (All Diskon) — TOMBOL. Klik → modal daftar price group
              cabang terpilih. Pilih satu → diskon di-apply ke baris TERPILIH
              (tercentang), atau semua baris bila tak ada yang tercentang. Diskon
              TIDAK auto-apply — murni manual. Disabled dgn aturan sama spt
              dropdown Diskon (cart kosong / baris tercentang semuanya AP). */}
          <ToolbarButton icon={<Percent className="w-3.5 h-3.5 text-gray-500" />}
            onClick={() => setPriceGroupModalOpen(true)} disabled={diskonMenuDisabled}
            title={diskonMenuDisabled ? 'Tidak ada baris yang bisa didiskon.' : 'Terapkan diskon dari Price Group ke baris terpilih'}>
            Price Group
            {diskonGroup && diskonGroupOpts.find(o => o.value === diskonGroup) && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-brand-50 text-brand-600 max-w-[120px] truncate flex items-center gap-1">
                <span className="truncate">{diskonGroupOpts.find(o => o.value === diskonGroup)?.label}</span>
                <X size={11} className="hover:text-brand-900 shrink-0" onClick={(e) => { e.stopPropagation(); removePriceGroup() }} />
              </span>
            )}
          </ToolbarButton>

          <ToolbarDivider />

          {/* Catatan — isi/ubah catatan untuk SEMUA baris tercentang sekaligus.
              Menyala (aktif) hanya bila ada baris tercentang. Berlaku utk semua
              tipe baris & sumber (termasuk AP / rekam medis). */}
          <ToolbarButton icon={<StickyNote className={cn('w-3.5 h-3.5', catatanBtnActive ? 'text-brand-500' : 'text-gray-500')} />}
            onClick={openCatatanBulk} disabled={!catatanBtnActive} active={catatanBtnActive}
            title={catatanBtnActive ? 'Isi/ubah catatan untuk baris terpilih (baris Ambil Paket dilewati)'
              : selectedLines.length > 0 ? 'Baris Ambil Paket tidak bisa diberi catatan.' : 'Centang baris dulu untuk mengisi catatan.'}>
            Catatan{selectedCatatanLines.length > 0 ? ` (${selectedCatatanLines.length})` : ''}
          </ToolbarButton>
        </Toolbar>

        {/* Lines table — scroll horizontal saat kolom tak muat (Treatment lebih lebar).
            Header & border-r antar-kolom mengikuti gaya ItemGrid (lihat grid Order
            Pembelian) meski strukturnya tetap <table> HTML biasa — tabel ini punya
            terlalu banyak kolom kondisional/logic locking utk aman dimigrasi penuh
            ke komponen ItemGrid. */}
        <div className="border border-gray-300 rounded-md overflow-x-auto shrink-0">
          <table className="w-full text-[13px] border-collapse" style={{ minWidth: (showPoColumn ? 2270 : 1870) - (showSumberColumn ? 0 : 54) }}>
            <thead className="bg-gray-100 sticky top-0">
              <tr className="border-b border-gray-300 text-left [&>th]:whitespace-nowrap [&>th]:border-r [&>th]:border-gray-300 [&>th:last-child]:border-r-0">
                <th className="px-2 py-1.5 w-8 text-center">
                  <input type="checkbox" checked={allSel} onChange={toggleSelectAll} disabled={lines.length === 0}
                    title="Pilih semua baris" className="align-middle accent-brand-600" />
                </th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-8">#</th>
                <th className="w-8" />
                {/* Sedikit lebih lebar saat kolom Tipe berupa dropdown (mode
                    Treatment tanpa rekam medis) supaya "Treatment" + panah muat. */}
                <th className={cn('px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide', isTreatment && treatmentTanpaRm ? 'w-[120px]' : 'w-[90px]')}>Tipe</th>
                {showSumberColumn && <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[54px] text-center">Sumber</th>}
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[110px]">Pool</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[130px]">Kode Item</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide min-w-[220px]">Nama Item</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[76px] text-right">Qty</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[130px] text-right">Harga</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[72px] text-right">Diskon (%)</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[140px] text-right">Disc. Amount</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[150px]">Promo</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[130px] text-right">Total</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[64px] text-center">Catatan</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[170px]">Sales Group</th>
                <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[170px]">Sales Group 2</th>
                {showNurse && <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[170px]">Nurse</th>}
                {showSumberColumn && <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[110px]">Reff</th>}
                {showPoColumn && <th className="px-2 py-1.5 font-semibold text-[11px] text-gray-600 uppercase tracking-wide w-[160px]">Production Order</th>}
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr><td colSpan={colCount + 1} className="py-6 text-center text-[12px] text-gray-400">Belum ada item.</td></tr>
              ) : lines.map((l, idx) => {
                // Lock per tipe (tab Treatment):
                //   Treatment → Qty, Sales Group, Harga terkunci; Diskon% terbuka.
                //   Selain itu → hanya Harga terkunci.
                // Qty & Sales Group baris Treatment normalnya terkunci karena
                // nilainya berasal dari rekam medis. Pada mode "Treatment Tanpa
                // Rekam Medis" tidak ada sumber itu, jadi kuncinya dilepas supaya
                // kasir bisa mengisinya manual.
                const isTreat = l.type === 'Treatment' && !(isTreatment && treatmentTanpaRm)
                return (
                <tr key={l.key} className={cn('border-b border-gray-100 last:border-b-0 hover:bg-gray-50/40', l.selected && 'bg-brand-50/40')}>
                  <td className="px-2 pt-0 pb-[3.5px] text-center">
                    <input type="checkbox" checked={l.selected} onChange={() => toggleSelect(l.key)} className="align-middle accent-brand-600" />
                  </td>
                  <td className="px-2 pt-0 pb-[3.5px] text-gray-400 text-xs">{idx + 1}</td>
                  <td className="px-1 pt-0 pb-[3.5px] text-center">
                    {/* Bisa dihapus: baris manual, ATAU baris pool Retail (produk saran dokter
                        dari rekam medis boleh tidak dibeli). Hapus bersifat temporary di POS. */}
                    {(!l.locked || l.kategori === 'Retail') && (
                      <button type="button" onClick={() => removeLine(l.key)}
                        title={l.locked ? 'Hapus produk saran (tidak dibeli)' : 'Hapus baris'}
                        className="p-1 text-gray-400 hover:text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </td>
                  {/* Tipe. Normalnya badge statis (tipe mengikuti item yang dipilih).
                      Di tab Treatment dgn setting "Treatment Tanpa Rekam Medis" aktif,
                      baris manual boleh memilih Produk / Treatment lebih dulu — pilihan
                      ini yang memfilter pencarian di kolom Item. */}
                  <td className="px-2 py-0">
                    {isTreatment && treatmentTanpaRm && !l.locked && l.type !== 'Paket' && l.type !== 'Gift Voucher' ? (
                      <div className="relative">
                        {/* appearance-none + panah kustom: panah bawaan browser
                            menimpa teks karena kolomnya sempit. pr-6 memberi ruang. */}
                        <select
                          className="appearance-none h-[1.8rem] w-full pl-2 pr-6 text-[12px] leading-none bg-white border border-gray-300 rounded outline-none focus:border-brand-400 cursor-pointer"
                          value={l.type}
                          onChange={e => {
                            const v = e.target.value as LineType
                            updateLine(l.key, {
                              type: v,
                              // Ganti tipe → item lama tidak relevan lagi, reset barisnya.
                              ref_id: '', kode: '', nama: '', satuan: '', harga: 0, cabin_numb: '',
                              // Treatment: kategori dikosongkan dulu — akan diisi dari kategori
                              // item saat item dipilih. Produk: selalu 'Retail'.
                              kategori: v === 'Treatment' ? '' : 'Retail',
                            })
                          }}>
                          {LINE_TYPE_OPTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                        <ChevronDown size={12} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-gray-400" />
                      </div>
                    ) : (
                      <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium',
                        l.type === 'Treatment' ? 'bg-purple-100 text-purple-700' : l.type === 'Paket' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700')}>
                        {l.type}
                      </span>
                    )}
                  </td>
                  {showSumberColumn && (
                    <td className="px-1 pt-0 pb-[3.5px] text-center">
                      <div className="inline-block scale-[.74] origin-center">
                      {l.type === 'Treatment' ? (
                        <button type="button" disabled={sumberCheckBusy === l.key}
                          onClick={() => setLineSumber(l, l.sumber === 'AP' ? 'S' : 'AP')}
                          title={l.sumber === 'AP' ? `Ambil Paket${l.sumber_matched ? ' — ' + l.sumber_matched : ''} (klik utk ubah ke Satuan)` : 'Satuan (klik utk ubah ke Ambil Paket)'}
                          className={cn('inline-flex items-center justify-center w-9 h-7 rounded-md text-[12px] font-bold border shadow-sm transition-colors disabled:opacity-50',
                            l.sumber === 'AP'
                              ? 'bg-emerald-500 text-white border-emerald-600 hover:bg-emerald-600'
                              : 'bg-white text-gray-500 border-gray-300 hover:border-gray-400 hover:bg-gray-50')}>
                          {sumberCheckBusy === l.key ? '·' : (l.sumber === 'AP' ? 'AP' : 'S')}
                        </button>
                      ) : <span className="text-gray-300 text-xs">—</span>}
                      </div>
                    </td>
                  )}
                  <td className="px-2 py-0">
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap bg-gray-100 text-gray-600">
                      {l.kategori || '—'}
                    </span>
                  </td>
                  {/* Kode Item — search-select (klik → cari by kode/nama); Nama Item di
                      kolom sebelahnya hanya menampilkan hasil pilihan, readonly, supaya
                      kode & nama tidak pernah desinkron. */}
                  <td className="px-2 pt-0 pb-[3.5px] border-r border-gray-200 [&_button]:!text-[13.8px]">
                    {l.type === 'Gift Voucher' ? (
                      <span className="inline-flex items-center gap-1 font-medium text-gray-800"><Gift size={13} className="text-amber-500" /> {gvNo || '—'}</span>
                    ) : l.locked ? (
                      <span className="text-gray-500 text-xs font-mono">{l.kode || '—'}</span>
                    ) : l.type === 'Paket' ? (
                      <SelectSearch
                        value={l.ref_id || ''}
                        options={l.ref_id && !paketOpts.some(o => o.value === l.ref_id)
                          ? [{ value: l.ref_id, label: l.nama || l.kode || '(paket)', code: l.kode, sublabel: `Harga: Rp ${fmtRp(l.harga)}`, kode: l.kode, harga: String(l.harga), ppn: l.ppn, ppn_rate: l.ppn_rate }, ...paketOpts]
                          : paketOpts}
                        onChange={(v) => {
                          const o = paketOpts.find(x => x.value === v)
                          updateLine(l.key, {
                            ref_id: v, nama: o?.label ?? '', kode: o?.kode ?? '',
                            harga: Number(o?.harga ?? 0), ppn: o?.ppn ?? 'Yes', ppn_rate: o?.ppn_rate ?? '11',
                          })
                        }}
                        onSearch={searchPaket} triggerLabel="code"
                        placeholder="Cari paket..." searchPlaceholder="Ketik nama / kode paket..." className="h-[1.8rem]" panelWidth={360}
                      />
                    ) : (
                      <SelectSearch
                        value={l.ref_id ? `${l.type}:${l.ref_id}` : ''}
                        options={lineItemOpts(l)}
                        onChange={(v) => {
                          const o = produkOpts.find(x => x.value === v)
                          const jenis = o?.jenis ?? 'Produk'
                          const rawId = v.includes(':') ? v.split(':')[1] : v
                          updateLine(l.key, {
                            type: jenis === 'Treatment' ? 'Treatment' : 'Produk',
                            ref_id: rawId, nama: o?.label ?? '', kode: o?.kode ?? '',
                            harga: Number(o?.harga ?? 0), satuan: o?.satuan ?? '',
                            // Produk fisik → pool penjualan SELALU 'Retail' (kategori barang
                            // spt Inventory/Supmat/TrMag hanya klasifikasi, bukan pool jurnal).
                            // Treatment: pada mode "Tanpa Rekam Medis" pool baris diambil dari
                            // KATEGORI ITEM yang dipilih (mis. Medis / Anti Aging) supaya kolom
                            // Pool mencerminkan item-nya; pool header lalu diturunkan dari
                            // gabungan kategori baris (lihat effect poolSig). Pada alur normal
                            // (dari rekam medis) tetap ikut pool header spt sebelumnya.
                            kategori: jenis === 'Treatment'
                              ? ((isTreatment && treatmentTanpaRm) ? (o?.kategori || pool) : pool)
                              : 'Retail',
                            cabin_numb: '',
                          })
                        }}
                        onSearch={searchProduk} triggerLabel="code"
                        placeholder="Cari produk / treatment..." searchPlaceholder="Ketik nama / kode..." className="h-[1.8rem]" panelWidth={360}
                      />
                    )}
                  </td>
                  <td className="px-2 pt-0 pb-[3.5px]">
                    {l.type === 'Gift Voucher' ? (
                      <span className="inline-flex items-center text-gray-800">Gift Voucher</span>
                    ) : (
                      <span className={cn('block truncate', l.nama ? 'text-gray-800' : 'text-gray-400')} title={l.nama || undefined}>
                        {l.nama || '—'}
                      </span>
                    )}
                  </td>
                  <td className="px-2 pt-0 pb-[3.5px] text-right">
                    {l.retur_of ? (
                      // Baris retur Tukar Barang: qty (selalu negatif) terkunci di sini —
                      // batas sisa retur sudah ditentukan saat dipilih di modal Tukar
                      // Barang, dan nilai final tetap divalidasi ulang di server.
                      <span className="inline-block h-[1.8rem] leading-[1.8rem] tabular-nums text-red-600" title="Qty retur (Tukar Barang) — terkunci">
                        {l.qty}
                      </span>
                    ) : (
                      <input type="number" min={0} step="any" disabled={isTreat || l.type === 'Gift Voucher'}
                        className={cn(inputCls, 'text-right', (isTreat || l.type === 'Gift Voucher') && 'bg-gray-100 cursor-not-allowed')}
                        value={l.qty} onChange={e => updateLine(l.key, { qty: e.target.value })} />
                    )}
                  </td>
                  <td className="px-2 pt-0 pb-[3.5px] text-right">
                    {l.type === 'Gift Voucher' ? (
                      <CurrencyInput value={l.harga} onCommit={v => updateLine(l.key, { harga: v })}
                        placeholder="Nominal GV" className={cn(inputCls, 'text-right')} />
                    ) : (
                      // Harga selalu non-editable di luar Gift Voucher (mengikuti
                      // released_product_price) — tampil teks polos spt kolom Total,
                      // bukan input abu-abu yang menyiratkan bisa diedit.
                      <span className="inline-block h-[1.8rem] leading-[1.8rem] tabular-nums text-gray-700">
                        {fmtRp(l.harga)}
                      </span>
                    )}
                  </td>
                  <td className="px-2 pt-0 pb-[3.5px] text-right">
                    <div className="relative">
                      {/* Gift Voucher: diskon TIDAK boleh diketik manual. Akun beban
                          diskon GV melekat pada skema All Diskon bertipe Gift Voucher
                          (adiskon_coa_diskon); diskon manual tidak punya skema, jadi
                          tidak ada akun yang bisa dijurnal — server pun menolaknya.
                          Diskonnya diisi otomatis oleh mesin All Diskon saat nominal
                          GV cocok dgn skema yang berlaku. */}
                      <CurrencyInput value={l.diskon_value} disabled={l.sumber === 'AP' || !!l.retur_of || l.type === 'Gift Voucher'}
                        title={l.retur_of ? 'Baris retur Tukar Barang — diskon mengikuti nilai asli, terkunci.' : l.sumber === 'AP' ? 'Ambil Paket (AP) — harga & diskon sudah paten, tidak bisa diedit.' : l.type === 'Gift Voucher' ? 'Diskon Gift Voucher hanya berasal dari skema All Diskon bertipe Gift Voucher (yang membawa COA Diskon-nya) — tidak bisa diisi manual.' : undefined}
                        onCommit={v => {
                        const clamped = Math.min(100, Math.max(0, v))
                        // Jaring pengaman: kalau nilai tidak berubah sama sekali (mis.
                        // kasir hanya klik lalu klik keluar tanpa mengetik), jangan
                        // reset diskon_auto/diskon_ref — itu akan melepas Promo/Trade
                        // Agreement/M&M yang sedang ter-apply tanpa alasan.
                        if (clamped === l.diskon_value) return
                        updateLine(l.key, { diskon_type: 'Persen', diskon_value: clamped, diskon_auto: false, diskon_ref: '' })
                      }} className={cn(inputCls, 'text-right pr-5', (l.sumber === 'AP' || !!l.retur_of || l.type === 'Gift Voucher') && 'bg-gray-100 cursor-not-allowed')} />
                      <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] text-gray-400">%</span>
                    </div>
                  </td>
                  <td className="px-2 pt-0 pb-[3.5px] text-right tabular-nums text-amber-600" title="Diskon dalam rupiah (otomatis dari persen)">
                    {/* Baris retur Tukar Barang: lineDiskonRp negatif (mengikuti tanda
                        qty), jadi dibandingkan via Math.abs supaya tetap tampil. */}
                    {Math.abs(lineDiskonRp(l)) > 0 ? `-${fmtRp(Math.abs(lineDiskonRp(l)))}` : <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-2 py-0">
                    {l.diskon_ta && l.diskon_ref
                      ? <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-pink-50 text-pink-600 max-w-[130px] truncate" title={`Trade Agreement (Birthday Discount): ${l.diskon_ref}`}>🎂 {l.diskon_ref}</span>
                      : l.diskon_auto && l.diskon_ref
                      ? <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-brand-50 text-brand-600 max-w-[130px] truncate" title={`Diskon otomatis: ${l.diskon_ref}`}>🏷 {l.diskon_ref}</span>
                      // Baris retur Tukar Barang: diskon_ref disalin apa adanya dari
                      // baris asli tanpa flag auto/ta (bukan hasil mesin diskon di
                      // transaksi INI) — tetap ditampilkan sbg badge netral abu-abu.
                      : l.retur_of && l.diskon_ref
                      ? <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600 max-w-[130px] truncate" title={`Diskon asli (dari faktur retur): ${l.diskon_ref}`}>↩ {l.diskon_ref}</span>
                      : <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-2 pt-0 pb-[3.5px] text-right font-medium tabular-nums">
                    {isPaketPotong(l) ? (
                      <span title={`Rp ${fmtRp((parseFloat(l.qty) || 0) * l.harga)} (dipotong dari Paket, tidak ditagih)`}>
                        <span className="text-gray-400 line-through mr-1 text-[11px]">{fmtRp((parseFloat(l.qty) || 0) * l.harga)}</span>
                        <span className="text-emerald-600">Rp 0</span>
                      </span>
                    ) : isAp(l) ? (
                      <span title="Baris Ambil Paket belum dipotong — tidak ditagih, tapi harus diPotongkan Paket dulu sebelum bisa Bayar. Centang baris lalu klik Potongkan Paket.">
                        <span className="text-gray-400 line-through mr-1 text-[11px]">{fmtRp((parseFloat(l.qty) || 0) * l.harga)}</span>
                        <span className="text-emerald-600">Rp 0</span>
                      </span>
                    ) : fmtRp(netLine(l))}
                  </td>
                  {/* Catatan — hanya ikon bila terisi (klik utk lihat/ubah); '—' bila
                      kosong. Baris Ambil Paket & baris retur Tukar Barang tidak bisa
                      diberi catatan → '—' mati (baris retur murni salinan dari faktur
                      asal, tidak relevan diberi catatan baru). */}
                  <td className="px-2 py-0 text-center">
                    {l.sumber === 'AP' || l.retur_of ? (
                      <span className="text-gray-300 text-[13px]" title={l.retur_of ? 'Baris retur Tukar Barang — tidak bisa diberi catatan.' : 'Baris Ambil Paket tidak bisa diberi catatan.'}>—</span>
                    ) : (
                      <button type="button" onClick={() => openCatatanLine(l)}
                        title={l.catatan ? l.catatan : 'Tambah catatan untuk baris ini'}
                        className={cn('inline-flex items-center justify-center rounded p-1',
                          l.catatan ? 'text-brand-600 hover:text-brand-800 hover:bg-brand-50' : 'text-gray-300 hover:text-gray-500')}>
                        {l.catatan ? <StickyNote size={14} /> : <span className="text-[13px] leading-none">—</span>}
                      </button>
                    )}
                  </td>
                  <td className="px-2 pt-0 pb-[3.5px] [&_button]:!text-[13.8px]">
                    <SelectSearch value={l.sales_group} options={salesUsers} onChange={v => updateLine(l.key, { sales_group: v })} disabled={isTreat || !!l.retur_of} placeholder="—" searchPlaceholder="Cari..." className="h-[1.8rem]" panelWidth={300} />
                  </td>
                  <td className="px-2 pt-0 pb-[3.5px] [&_button]:!text-[13.8px]">
                    <SelectSearch value={l.sales_group2} options={salesUsers} onChange={v => updateLine(l.key, { sales_group2: v })} disabled={!!l.retur_of} placeholder="—" searchPlaceholder="Cari..." className="h-[1.8rem]" panelWidth={300} />
                  </td>
                  {showNurse && (
                    <td className="px-2 pt-0 pb-[3.5px] [&_button]:!text-[13.8px]">
                      <SelectSearch value={l.nurse} options={salesUsers} onChange={v => updateLine(l.key, { nurse: v })} disabled={!!l.retur_of} placeholder="—" searchPlaceholder="Cari..." className="h-[1.8rem]" panelWidth={300} />
                    </td>
                  )}
                  {showSumberColumn && (
                    <td className="px-2 pt-0 pb-[3.5px] text-[12px] font-mono text-gray-600 whitespace-nowrap">
                      {l.paket_alloc.length > 0
                        ? [...new Set(l.paket_alloc.map(a => a.salesorder))].join(', ')
                        : l.sumber_matched || <span className="text-gray-300">-</span>}
                    </td>
                  )}
                  {showPoColumn && (
                    <td className="px-2 py-0">
                      {l.type !== 'Treatment' ? (
                        <span className="text-gray-300 text-xs">—</span>
                      ) : l.cabin_numb ? (
                        <button type="button" onClick={() => openPoDetail(l.cabin_numb)}
                          className="font-mono text-[12px] text-brand-600 hover:underline" title="Lihat detail Picking List">
                          {l.cabin_numb}
                        </button>
                      ) : (
                        <button type="button" onClick={() => createPo(l)} disabled={poBusy === l.key || !l.ref_id}
                          className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded border border-brand-300 text-brand-600 hover:bg-brand-50 disabled:opacity-50">
                          <Plus size={12} /> {poBusy === l.key ? '...' : 'Tambah PO'}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* ── Ringkasan di bawah item, rata kanan ── */}
        <div className="flex justify-end">
          <div className="w-[320px] bg-white border border-gray-200 rounded-lg p-3 flex flex-col gap-1 text-[13px]">
            {/* Subtotal sengaja tidak ditampilkan — membingungkan kasir karena
                nilainya gross (sebelum diskon) sementara yang dibayar = Total. */}
            <div className="flex justify-between"><span className="text-gray-500">Diskon</span><span className="tabular-nums text-amber-600">{fmtDiskon(totalDisk)}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">DPP</span><span className="tabular-nums">{fmtRp(dpp)}</span></div>
            {!isGiftVoucher && <div className="flex justify-between"><span className="text-gray-500">PPN ({(ppnRate * 100).toFixed(ppnRate * 100 % 1 === 0 ? 0 : 2)}%)</span><span className="tabular-nums">{fmtRp(ppn)}</span></div>}
            <div className="flex justify-between text-[15px] font-semibold border-t border-gray-200 pt-2 mt-1"><span>Total</span><span className="tabular-nums text-gray-900">{fmtRp(grandTotal)}</span></div>
            <div className="flex gap-2 mt-3">
              {/* Simpan Draft & Bayar sama-sama MEMBUAT transaksi → butuh hak C.
                  Tukar Barang TIDAK boleh disimpan sbg Draft — baris retur di
                  Draft belum diakui sbg "sudah diretur" (validasi sisa retur
                  hanya menghitung faktur yg sudah Invoiced), jadi menggantung
                  sbg draft berisiko lupa/disalahgunakan. Kasir wajib langsung
                  menyelesaikan transaksi tukar lewat Bayar. */}
              <Button variant="outline" size="sm" onClick={() => { const err = validate(false); if (err) { toast.error(err); return } setConfirmDraft(true) }}
                disabled={saving || !canCreate || isExchangeMode} className="flex-1 gap-1.5"
                title={isExchangeMode ? 'Transaksi Tukar Barang tidak bisa disimpan sbg Draft — langsung Bayar.' : canCreate ? undefined : 'Butuh hak akses Create (C) pada menu Point Of Sales.'}>
                <Save size={14} /> Simpan Draft</Button>
              <Button size="sm" onClick={() => void handleBayarClick()}
                disabled={saving || !canCreate || (cartAllAp && !custAccountMethod)} className="flex-1 gap-1.5"
                title={!canCreate ? 'Butuh hak akses Create (C) pada menu Point Of Sales.'
                  : cartAllAp && !custAccountMethod ? 'Metode pembayaran "Customer Account" belum di-setup di cabang ini.'
                  : isExchangeMode && !exchangeHasReplacement ? 'Tukar Barang wajib punya barang pengganti.'
                  : isExchangeSettled ? 'Nilai retur & barang pengganti sudah klop — langsung diproses tanpa pembayaran.' : undefined}>
                <CreditCard size={14} /> Bayar</Button>
            </div>
          </div>
        </div>
      </div>

      {/* ── Rekam Medis picker ── */}
      <Modal open={rmOpen} onClose={() => setRmOpen(false)} title="Cari Rekam Medis (Proses / Posted)" width={720} centered bodyPadding>
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input autoFocus className="w-full h-9 pl-9 pr-3 text-sm border border-gray-300 rounded outline-none focus:border-brand-400"
              value={rmQuery} onChange={e => setRmQuery(e.target.value)} placeholder="Cari no RM / nama customer..." />
          </div>
          <div className="border border-gray-200 rounded-lg overflow-auto max-h-80">
            {rmResults.length === 0 ? (
              <p className="py-8 text-center text-[12px] text-gray-400">Tidak ada rekam medis Proses/Posted.</p>
            ) : (
              <table className="w-full text-[13px]">
                <thead className="bg-gray-50/60 sticky top-0">
                  <tr className="border-b border-gray-200 text-left">
                    <th className="px-3 py-1.5 font-medium text-gray-600">No. RM</th>
                    <th className="px-3 py-1.5 font-medium text-gray-600">Customer</th>
                    <th className="px-3 py-1.5 font-medium text-gray-600">Dokter</th>
                    <th className="px-3 py-1.5 font-medium text-gray-600 w-[90px]">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rmResults.map(rm => (
                    <tr key={rm.rmtm_id} className="border-b border-gray-100 last:border-b-0 hover:bg-brand-50 cursor-pointer" onClick={() => pickRekamMedis(String(rm.rmtm_id))}>
                      <td className="px-3 py-2 font-mono text-brand-600">{rm.rmtm_norm}</td>
                      <td className="px-3 py-2">{rm.cust_nama ?? '-'} <span className="text-gray-400 text-xs">{rm.cust_no}</span></td>
                      <td className="px-3 py-2 text-gray-600">{rm.dokter_nama ?? '-'}</td>
                      <td className="px-3 py-2"><span className={cn('px-1.5 py-0.5 rounded text-[10px]', rm.rmtm_status === 'Posted' ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700')}>{rm.rmtm_status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </Modal>

      {/* ── Payment modal ── */}
      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="Pembayaran" width={520} centered bodyPadding
        footer={
          <div className="flex items-center justify-between w-full">
            <span className="text-[13px]">
              Total: <strong>{fmtRp(grandTotal)}</strong>
              {kurang > 0 ? <span className="ml-2 text-red-500">Kurang {fmtRp(kurang)}</span> : kembalian > 0 ? <span className="ml-2 text-green-600">Kembali {fmtRp(kembalian)}</span> : null}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPayOpen(false)}>Batal</Button>
              <Button size="sm" onClick={() => setConfirmPost(true)} disabled={saving || kurang > 0.5} className="gap-1.5"><Send size={14} /> Bayar & Post</Button>
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-gray-700">Metode Pembayaran</span>
            {/* Cart hanya-AP → metode terkunci ke Customer Account, tak bisa Tambah. */}
            {!cartAllAp && <Button size="sm" variant="ghost" onClick={addPayment} className="gap-1 h-7 px-2"><Plus size={13} /> Tambah</Button>}
          </div>
          {cartAllAp && (
            <p className="text-[12px] text-blue-600 bg-blue-50 rounded px-2.5 py-2">
              Transaksi <strong>Ambil Paket</strong> — dibayar dari deposit paket (Customer Account). Nominal & metode terkunci; klik <strong>Bayar &amp; Post</strong> untuk menyelesaikan.
            </p>
          )}
          {!cartAllAp && hasAp && (
            <p className="text-[12px] text-blue-600 bg-blue-50 rounded px-2.5 py-2">
              Ada baris <strong>Ambil Paket</strong> — porsinya (Rp {fmtRp(totalApNominal)}) otomatis dibayar via <strong>Customer Account</strong> (terkunci). Sisanya bayar seperti biasa.
            </p>
          )}
          {payMethodOpts.length === 0 ? (
            <p className="text-[12px] text-amber-600 text-center py-4">Belum ada payment method aktif untuk cabang ini. Atur di menu Kasir → Payment Method.</p>
          ) : payments.length === 0 ? (
            <p className="text-[12px] text-gray-400 text-center py-4">Belum ada pembayaran. Klik Tambah.</p>
          ) : payments.map(p => {
            // Baris Customer Account WAJIB ada & pas sejumlah totalApNominal selama
            // masih ada baris Ambil Paket (AP) di SO — itu satu-satunya jalur relief
            // AR paket di backend (lihat makeCustAccPayment()/doPost() Pos.php). Jadi
            // metode & hapus HANYA dibuka kalau baris ini muncul TANPA baris AP sama
            // sekali (hasAp=false) — kasir pilih Customer Account manual utk skenario
            // lain, bebas diganti/dihapus seperti metode bayar biasa, TERMASUK
            // nominalnya (kelonggaran: tanpa AP, Customer Account cuma metode bayar
            // biasa, bukan formalitas — kasir boleh edit sesuai kebutuhan). Kalau
            // ada AP (cart penuh-AP maupun campuran), metode/nominal/hapus semua
            // full-locked — nominal WAJIB persis totalApNominal (relief AR paket
            // di backend cocokkan by amount), bukan angka bebas.
            const isCustAcc = p.method.toUpperCase() === 'CUSTOMER ACCOUNT'
            const locked = isCustAcc && hasAp
            const amountLocked = locked
            return (
            <div key={p.key} className="border border-gray-200 rounded-lg p-2.5 flex flex-col gap-2">
              {/* Baris 1: metode + nominal + hapus */}
              <div className="flex items-center gap-2">
                <select className="h-9 px-2 text-[13px] border border-gray-300 rounded bg-white w-[150px] disabled:bg-gray-100 disabled:text-gray-500" value={p.method}
                  disabled={locked}
                  onChange={e => changePayMethod(p.key, e.target.value)}>
                  {payMethodOpts.filter(m => !isGiftVoucher || m.paymethod_type !== 'Gift Voucher')
                    .map(m => <option key={m.paymethod_id} value={m.paymethod_kode}>{m.paymethod_nama}</option>)}
                </select>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-indigo-50 text-indigo-700 shrink-0">{p.type}</span>
                <CurrencyInput value={p.amount}
                  disabled={amountLocked}
                  onCommit={v => {
                    // GV: kunci maksimum ke sisa saldo — sisanya (bila kurang) dibayar via metode lain (parsial).
                    const capped = p.type === 'Gift Voucher' ? Math.min(v, p.gv_sisa) : v
                    updatePayment(p.key, { amount: capped })
                  }}
                  placeholder="Jumlah bayar (Rp)"
                  className="h-9 flex-1 px-2.5 text-[14px] text-right border border-gray-300 rounded outline-none focus:border-brand-400 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed" />
                {!locked && <button type="button" onClick={() => removePayment(p.key)} className="p-1 text-gray-400 hover:text-red-500"><Trash2 className="w-4 h-4" /></button>}
              </div>

              {/* Baris 2: detail per-type */}
              {p.type === 'Card' && (
                <div className="grid grid-cols-3 gap-2">
                  <select className="h-8 px-2 text-[12px] border border-gray-300 rounded bg-white" value={p.card_type}
                    onChange={e => updatePayment(p.key, { card_type: e.target.value })}>
                    <option value="Debit">Debit</option>
                    <option value="Credit">Credit</option>
                  </select>
                  <select className="h-8 px-2 text-[12px] border border-gray-300 rounded bg-white" value={p.bank_account_id}
                    onChange={e => {
                      const acc = bankOpts.find(b => b.value === e.target.value)
                      updatePayment(p.key, { bank_account_id: e.target.value, bank: acc?.account_nama ?? '' })
                    }}>
                    <option value="">— Bank —</option>
                    {bankOpts.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
                  </select>
                  <input type="text" className="h-8 px-2 text-[12px] border border-gray-300 rounded" placeholder="No Kartu"
                    value={p.no_kartu} onChange={e => updatePayment(p.key, { no_kartu: e.target.value })} />
                </div>
              )}
              {p.type === 'Transfer' && (
                <div className="grid grid-cols-2 gap-2">
                  <select className="h-8 px-2 text-[12px] border border-gray-300 rounded bg-white" value={p.bank_account_id}
                    onChange={e => {
                      const acc = bankOpts.find(b => b.value === e.target.value)
                      updatePayment(p.key, { bank_account_id: e.target.value, bank: acc?.account_nama ?? '' })
                    }}>
                    <option value="">— Bank —</option>
                    {bankOpts.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
                  </select>
                  <input type="text" className="h-8 px-2 text-[12px] border border-gray-300 rounded" placeholder="No Akun"
                    value={p.no_akun} onChange={e => updatePayment(p.key, { no_akun: e.target.value })} />
                </div>
              )}
              {p.type === 'Other' && (
                <div className="grid grid-cols-2 gap-2">
                  {/* Vendor otomatis dari setting payment method (paymethod_vendor) — read-only. */}
                  <input type="text" disabled title="Vendor otomatis sesuai setting payment method"
                    className="h-8 px-2 text-[12px] border border-gray-200 rounded bg-gray-50 text-gray-600"
                    placeholder="— Vendor —" value={p.vendor} />
                  <input type="text" className="h-8 px-2 text-[12px] border border-gray-300 rounded" placeholder="No Akun"
                    value={p.no_akun} onChange={e => updatePayment(p.key, { no_akun: e.target.value })} />
                </div>
              )}
              {p.type === 'Gift Voucher' && (
                <div className="grid grid-cols-2 gap-2">
                  <SelectSearch
                    value={p.gv_no}
                    options={gvOpts.map(g => ({ value: g.gift_voucher_no, label: g.gift_voucher_no, sublabel: `Sisa: Rp ${fmtRp(Number(g.gift_voucher_sisa))}` }))}
                    onChange={v => pickGv(p.key, v)}
                    placeholder="Pilih No GV..." searchPlaceholder="Cari no. GV..." className="h-8 !text-[12px]"
                  />
                  <input type="text" disabled className="h-8 px-2 text-[12px] border border-gray-200 rounded bg-gray-50 text-gray-500" placeholder="Atas Nama" value={p.atas_nama} />
                  <div className="text-[11px] text-gray-500 col-span-2 flex gap-4">
                    <span>Sisa: <strong className="tabular-nums">{fmtRp(p.gv_sisa)}</strong></span>
                    <span>Diambil: <strong className="tabular-nums text-brand-600">{fmtRp(p.amount)}</strong></span>
                    {gvOpts.length === 0 && <span className="text-amber-600">Tidak ada GV milik customer ini.</span>}
                  </div>
                </div>
              )}
            </div>
          )})}
          <div className="border-t border-gray-100 pt-2 mt-1 text-[13px] flex flex-col gap-1">
            <div className="flex justify-between"><span className="text-gray-500">Total Tagihan</span><span className="tabular-nums font-medium">{fmtRp(grandTotal)}</span></div>
            {voucherBebanAmt > 0 && (
              <>
                <div className="flex justify-between text-emerald-600"><span>Voucher (beban marketing)</span><span className="tabular-nums">-{fmtRp(voucherBebanAmt)}</span></div>
                <div className="flex justify-between"><span className="text-gray-500">Dibayar Customer</span><span className="tabular-nums font-medium">{fmtRp(netToPay)}</span></div>
              </>
            )}
            {isRefund && (
              <div className="flex justify-between items-center bg-orange-50 border border-orange-200 rounded px-2 py-1.5 my-0.5">
                <span className="font-semibold text-orange-700">REFUND ke Customer</span>
                <span className="tabular-nums font-bold text-orange-700">Rp {fmtRp(netToPay)}</span>
              </div>
            )}
            <div className="flex justify-between"><span className="text-gray-500">Total Bayar</span><span className="tabular-nums">{fmtRp(totalBayar)}</span></div>
            {kurang > 0 && <div className="flex justify-between text-red-500"><span>Kurang</span><span className="tabular-nums">{fmtRp(kurang)}</span></div>}
            {kembalian > 0 && <div className="flex justify-between text-green-600"><span>Kembalian</span><span className="tabular-nums">{fmtRp(kembalian)}</span></div>}
            {refundKurang > 0 && <div className="flex justify-between text-red-500"><span>Refund kurang</span><span className="tabular-nums">{fmtRp(refundKurang)}</span></div>}
          </div>
        </div>
      </Modal>

      {/* ── Production Order (Picking List) detail ── */}
      <Modal open={poDetailOpen} onClose={() => setPoDetailOpen(false)} title={`Picking List — ${poDetailNumb}`} width={640} centered bodyPadding>
        <div className="border border-gray-200 rounded-lg overflow-auto max-h-96">
          <table className="w-full text-[13px]">
            <thead className="bg-gray-50/60 sticky top-0">
              <tr className="border-b border-gray-200 text-left">
                <th className="px-3 py-1.5 font-medium text-gray-600">Kode</th>
                <th className="px-3 py-1.5 font-medium text-gray-600">Produk</th>
                <th className="px-3 py-1.5 font-medium text-gray-600 w-[80px] text-right">Jumlah</th>
                <th className="px-3 py-1.5 font-medium text-gray-600 w-[80px]">Satuan</th>
                <th className="px-3 py-1.5 font-medium text-gray-600 w-[90px]">Gudang</th>
                <th className="px-3 py-1.5 font-medium text-gray-600 w-[80px]">Status</th>
              </tr>
            </thead>
            <tbody>
              {poDetailRows.length === 0 ? (
                <tr><td colSpan={6} className="py-6 text-center text-[12px] text-gray-400">Memuat / tidak ada data.</td></tr>
              ) : poDetailRows.map(r => (
                <tr key={r.cabin_id} className="border-b border-gray-100 last:border-b-0">
                  <td className="px-3 py-2 font-mono text-xs text-gray-500">{r.produk_kode ?? '-'}</td>
                  <td className="px-3 py-2">{r.produk_nama ?? '-'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.cabin_jumlah}</td>
                  <td className="px-3 py-2 text-gray-600">{r.satuan_nama ?? '-'}</td>
                  <td className="px-3 py-2 text-gray-600 font-mono text-xs">{r.cabin_gudang ?? '-'}</td>
                  <td className="px-3 py-2"><span className={cn('px-1.5 py-0.5 rounded text-[10px]', r.cabin_status === 'posted' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600')}>{r.cabin_status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

      {/* ── Set Diskon ke baris TERPILIH ── */}
      {/* ── Pemakai Paket ── */}
      <Modal open={pemakaiModalOpen} onClose={() => setPemakaiModalOpen(false)} title="Pemakai Paket" width={560} centered bodyPadding
        footer={
          <div className="flex items-center justify-end w-full">
            <Button variant="ghost" size="sm" onClick={() => setPemakaiModalOpen(false)}>Tutup</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-gray-500">
            Customer yang berhak memakai/redeem paket dari order ini. Pembeli otomatis terdaftar; tambahkan pemakai lain bila paket ini boleh dipakai orang lain. Bersifat sementara sampai order disimpan/dibayar.
          </p>
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <SelectSearch
                value="" options={pemakaiAddOpts.filter(o => !pemakaiPaket.some(p => p.cust_acc === o.value))}
                onChange={addPemakai} onSearch={searchPemakaiAdd}
                placeholder="Cari customer utk ditambah sbg pemakai..." searchPlaceholder="Ketik no account / nama..."
              />
            </div>
          </div>
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <table className="w-full text-[13px]">
              <thead className="bg-gray-50/60">
                <tr className="border-b border-gray-200 text-left [&>th]:whitespace-nowrap">
                  <th className="px-2 py-1.5 font-medium text-gray-600 w-8">#</th>
                  <th className="px-2 py-1.5 font-medium text-gray-600">Customer</th>
                  <th className="px-2 py-1.5 font-medium text-gray-600 w-[120px]">No. SO</th>
                  <th className="px-2 py-1.5 font-medium text-gray-600 w-[80px]">Cabang</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {pemakaiPaket.length === 0 ? (
                  <tr><td colSpan={5} className="py-6 text-center text-[12px] text-gray-400">Belum ada pemakai — pilih Customer (pembeli) dulu.</td></tr>
                ) : pemakaiPaket.map((p, idx) => (
                  <tr key={p.key} className="border-b border-gray-100 last:border-b-0">
                    <td className="px-2 py-1.5 text-gray-400 text-xs">{idx + 1}</td>
                    <td className="px-2 py-1.5">
                      <div className="font-medium text-gray-800">{p.nama || '—'}</div>
                      <div className="text-gray-400 text-xs font-mono">{p.cust_acc}{p.party_id ? ` · ${p.party_id}` : ''}</div>
                      {p.cust_acc === custAcc && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-brand-50 text-brand-600 mt-1">Pembeli</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-gray-500 text-xs font-mono">{posNo || <span className="text-gray-300 italic">belum disimpan</span>}</td>
                    <td className="px-2 py-1.5 text-gray-500 text-xs">{cabang}</td>
                    <td className="px-1 py-1.5 text-center">
                      {p.cust_acc !== custAcc && (
                        <button type="button" onClick={() => removePemakai(p.key)} title="Hapus pemakai"
                          className="p-1 text-gray-400 hover:text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      {/* ── Potongkan Paket ── */}
      <Modal open={potongOpen} onClose={() => setPotongOpen(false)}
        title={potongLine ? `Potongkan Paket — ${potongLine.nama || potongLine.kode}` : 'Potongkan Paket'}
        width={560} centered bodyPadding
        footer={
          <div className="flex items-center justify-between gap-2 w-full">
            <span className={cn('text-[12px] font-medium', potongTotalUnit === potongQty ? 'text-emerald-600' : 'text-amber-600')}>
              Dipilih {potongTotalUnit} / {potongQty} unit
            </span>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPotongOpen(false)}>Batal</Button>
              <Button size="sm" onClick={confirmPotongPaket} disabled={potongTotalUnit !== potongQty || potongTotalUnit === 0} className="gap-1.5"
                title={potongTotalUnit === potongQty ? undefined
                  : potongTotalUnit < potongQty
                    ? `Kurang ${potongQty - potongTotalUnit} unit — sisa paket tidak cukup, centang paket lain.`
                    : `Kelebihan ${potongTotalUnit - potongQty} unit — kurangi alokasi.`}>
                <Package size={14} /> Pilih Paket
              </Button>
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-gray-500">
            Centang paket & tentukan jumlah unit yang dipotong. Total unit harus <b>sama persis</b> dengan qty baris ({potongQty}).
          </p>
          {potongOpts.length === 0 ? (
            <div className="py-6 text-center text-[12px] text-gray-400">Tidak ada paket tersedia.</div>
          ) : (
            <div className="flex flex-col gap-2 max-h-[340px] overflow-y-auto">
              {potongOpts.map(o => {
                const k = potongKey(o)
                const unit = potongAlloc[k] || 0
                const checked = unit > 0
                return (
                  <div key={k}
                    className={cn('flex items-center gap-3 border rounded-lg px-3 py-2', checked ? 'border-emerald-300 bg-emerald-50/50' : 'border-gray-200')}>
                    {/* Centang → langsung isi sebanyak KEKURANGAN qty baris, dibatasi
                        sisa paket ini. Jadi qty 3 & sisa cukup → terset 3; sisa cuma
                        2 → terset 2 (kurang, tombol Pilih Paket tetap mati). */}
                    <input type="checkbox" checked={checked} className="accent-emerald-600"
                      onChange={e => {
                        if (!e.target.checked) { setPotongUnit(k, 0, o.sisa); return }
                        const dipakaiLain = potongTotalUnit - unit
                        const kurang = Math.max(0, potongQty - dipakaiLain)
                        setPotongUnit(k, Math.min(kurang, o.sisa), o.sisa)
                      }} />
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium text-gray-800 truncate flex items-center gap-1.5">
                        {o.paket_nama} <span className="text-gray-400 text-xs font-mono">{o.paket_kode}</span>
                        {o.relasi === 'Pemakai Terdaftar' && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700 shrink-0">Milik Orang Lain</span>
                        )}
                      </div>
                      <div className="text-[11px] text-gray-500">
                        {o.salesorder} · Sisa {o.sisa} unit{o.kadaluarsa ? ` · s/d ${o.kadaluarsa}` : ''}
                      </div>
                      <div className="text-[11px] text-gray-500">
                        Pemilik: <span className={cn('font-medium', o.relasi === 'Pemakai Terdaftar' ? 'text-amber-700' : 'text-gray-700')}>
                          {o.owner_nama || '—'}
                        </span> <span className="text-gray-400 font-mono">{o.owner_cust_acc}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-gray-400">unit</span>
                      <input type="number" min={0} max={o.sisa} value={unit}
                        onChange={e => setPotongUnit(k, parseInt(e.target.value) || 0, o.sisa)}
                        className="w-16 h-8 px-2 text-right text-[13px] border border-gray-300 rounded outline-none focus:border-emerald-400" />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
          {potongTotalUnit > potongQty && (
            <p className="text-[12px] text-red-500">⚠ Unit dipilih melebihi qty baris. Kurangi hingga = {potongQty}.</p>
          )}
        </div>
      </Modal>

      <Modal open={discSelOpen} onClose={() => setDiscSelOpen(false)} title={`Set Diskon — ${selCount} Baris Terpilih`} width={420} centered bodyPadding
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="ghost" size="sm" onClick={() => setDiscSelOpen(false)}>Batal</Button>
            <Button size="sm" onClick={applyDiscSel} className="gap-1.5"><Percent size={14} /> Terapkan</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-gray-500">Nilai diterapkan sama ke tiap baris terpilih. Jika Rupiah, kolom Diskon (%) tiap baris otomatis di-set sebagai persentase dari total baris.</p>
          <div className="flex items-center gap-2">
            <select className="h-9 px-2 text-[13px] border border-gray-300 rounded bg-white w-[110px]" value={discSelMode}
              onChange={e => setDiscSelMode(e.target.value as 'Rupiah' | 'Persen')}>
              <option value="Persen">Persen (%)</option>
              <option value="Rupiah">Rupiah</option>
            </select>
            <CurrencyInput value={discSelVal} onCommit={setDiscSelVal}
              className="h-9 flex-1 px-2.5 text-[14px] text-right border border-gray-300 rounded outline-none focus:border-brand-400" />
            <span className="text-[13px] text-gray-500 w-6">{discSelMode === 'Persen' ? '%' : 'Rp'}</span>
          </div>
        </div>
      </Modal>

      {/* ── Price Group — pilih group → apply diskon ke baris terpilih ── */}
      <Modal open={priceGroupModalOpen} onClose={() => setPriceGroupModalOpen(false)} title="Price Group" width={460} centered bodyPadding
        footer={<div className="flex justify-end w-full"><Button variant="ghost" size="sm" onClick={() => setPriceGroupModalOpen(false)}>Tutup</Button></div>}
      >
        <div className="flex flex-col gap-3">
          {(() => {
            const anyChecked = lines.some(l => l.selected)
            const targetCount = lines.filter(l => l.kode && l.sumber !== 'AP' && (anyChecked ? l.selected : true)).length
            return (
              <p className="text-[12px] text-gray-500">
                Diskon dari price group yang dipilih akan diterapkan ke{' '}
                <strong>{anyChecked ? `${targetCount} baris terpilih` : `semua baris (${targetCount})`}</strong>.
                Hanya baris yang cocok aturan diskon di group tersebut yang berubah.
              </p>
            )
          })()}
          {diskonGroup && (
            <button type="button" disabled={applyingGroup} onClick={removePriceGroup}
              className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-left transition-colors disabled:opacity-50">
              <span className="flex items-center gap-2 min-w-0">
                <X size={14} className="text-red-500 shrink-0" />
                <span className="text-[13px] font-medium text-red-700">Remove Price Group</span>
              </span>
              <span className="text-[11px] text-red-600 font-medium shrink-0">Lepas semua diskon</span>
            </button>
          )}
          {diskonGroupOpts.length === 0 ? (
            <p className="text-[12px] text-gray-400 text-center py-4">Tidak ada Price Group aktif untuk cabang ini.</p>
          ) : (
            <div className="flex flex-col gap-1.5 max-h-[360px] overflow-auto">
              {diskonGroupOpts.map(g => (
                <button key={g.value} type="button" disabled={applyingGroup}
                  onClick={() => applyPriceGroup(g.value, g.label)}
                  className={cn('w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-left transition-colors disabled:opacity-50',
                    diskonGroup === g.value ? 'border-brand-300 bg-brand-50' : 'border-gray-200 hover:border-brand-300 hover:bg-gray-50')}>
                  <span className="flex items-center gap-2 min-w-0">
                    <Percent size={14} className="text-brand-500 shrink-0" />
                    <span className="text-[13px] font-medium text-gray-800 truncate">{g.label}</span>
                    {Number(g.dgroup_is_default) === 1 && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 shrink-0">Default</span>
                    )}
                  </span>
                  {applyingGroup ? <Loader2 size={14} className="animate-spin text-gray-400 shrink-0" />
                    : <span className="text-[11px] text-brand-600 font-medium shrink-0">Terapkan</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      </Modal>

      {/* ── Set Diskon Total ── */}
      <Modal open={discTotalOpen} onClose={() => setDiscTotalOpen(false)} title="Set Diskon Total" width={420} centered bodyPadding
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="ghost" size="sm" onClick={() => setDiscTotalOpen(false)}>Batal</Button>
            <Button size="sm" onClick={applyDiscTotal} className="gap-1.5"><Percent size={14} /> Terapkan</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-gray-500">Diskon dibagi proporsional (prorata) ke tiap baris berdasarkan nilai baris, lalu di-set sebagai diskon Rupiah per baris.</p>
          <div className="flex items-center gap-2">
            <select className="h-9 px-2 text-[13px] border border-gray-300 rounded bg-white w-[110px]" value={discTotalMode}
              onChange={e => setDiscTotalMode(e.target.value as 'Rupiah' | 'Persen')}>
              <option value="Rupiah">Rupiah</option>
              <option value="Persen">Persen (%)</option>
            </select>
            <CurrencyInput value={discTotalVal} onCommit={setDiscTotalVal}
              className="h-9 flex-1 px-2.5 text-[14px] text-right border border-gray-300 rounded outline-none focus:border-brand-400" />
            <span className="text-[13px] text-gray-500 w-6">{discTotalMode === 'Persen' ? '%' : 'Rp'}</span>
          </div>
          <div className="text-[13px] flex justify-between border-t border-gray-100 pt-2">
            <span className="text-gray-500">Estimasi diskon</span>
            <span className="tabular-nums font-medium text-amber-600">
              {fmtRp(discTotalMode === 'Persen' ? Math.round(subtotal * Math.max(0, discTotalVal) / 100) : Math.min(subtotal, Math.max(0, discTotalVal)))}
            </span>
          </div>
        </div>
      </Modal>

      {/* ── Set All Sales Group ── */}
      <Modal open={sgAllOpen} onClose={() => setSgAllOpen(false)} title="Set All Sales Group" width={420} centered bodyPadding
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="ghost" size="sm" onClick={() => setSgAllOpen(false)}>Batal</Button>
            <Button size="sm" onClick={applySgAll} className="gap-1.5"><Users size={14} /> Terapkan</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-gray-500">
            {isTreatment && treatmentTanpaRm
              ? 'Sales Group terpilih akan diisi ke SEMUA baris item (termasuk baris Treatment).'
              : 'Sales Group terpilih akan diisi ke semua baris item KECUALI baris Treatment (Sales Group treatment mengikuti rekam medis).'}
          </p>
          <div>
            <label className={labelCls}>Sales Group</label>
            <SelectSearch value={sgAllVal} options={salesUsers} onChange={setSgAllVal} placeholder="Pilih sales group..." searchPlaceholder="Cari..." />
          </div>
        </div>
      </Modal>

      {/* ── Catatan baris (1 baris via ikon, atau massal via tombol toolbar) ── */}
      <Modal open={catatanOpen} onClose={() => { setCatatanOpen(false); setCatatanLineKey(null) }}
        title={catatanLineKey !== null ? 'Catatan Baris' : `Catatan — ${selectedCatatanLines.length} baris terpilih`}
        width={460} centered bodyPadding
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="ghost" size="sm" onClick={() => { setCatatanOpen(false); setCatatanLineKey(null) }}>Batal</Button>
            <Button size="sm" onClick={applyCatatan} className="gap-1.5"><StickyNote size={14} /> Simpan</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-gray-500">
            {catatanLineKey !== null
              ? <>Catatan untuk baris <strong>{lines.find(l => l.key === catatanLineKey)?.nama || lines.find(l => l.key === catatanLineKey)?.kode || '-'}</strong>.</>
              : <>Catatan akan diisi ke <strong>{selectedCatatanLines.length} baris tercentang</strong> (menimpa catatan lama).
                  {selectedLines.length > selectedCatatanLines.length && (
                    <> <span className="text-amber-600">{selectedLines.length - selectedCatatanLines.length} baris Ambil Paket dilewati.</span></>
                  )}</>}
            {' '}Kosongkan lalu Simpan untuk menghapus catatan.
          </p>
          <textarea value={catatanVal} onChange={e => setCatatanVal(e.target.value)} rows={4} maxLength={500}
            placeholder="Tulis catatan..." autoFocus
            className="w-full px-2.5 py-2 text-[13px] border border-gray-300 rounded outline-none focus:border-brand-400 resize-y" />
          <span className="text-[11px] text-gray-400 text-right">{catatanVal.length}/500</span>
        </div>
      </Modal>

      {/* ── Voucher Diskon ── */}
      <Modal open={voucherOpen} onClose={() => setVoucherOpen(false)} title="Voucher Diskon" width={440} centered bodyPadding
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="ghost" size="sm" onClick={() => setVoucherOpen(false)}>Batal</Button>
            <Button size="sm" onClick={applyVoucher} disabled={!voucherInfo} className="gap-1.5"><Ticket size={14} /> OK, Terapkan</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-gray-500">
            Voucher diterapkan ke <span className="font-semibold text-gray-700">{selectedLines.length} baris terpilih</span>.
            Nilai voucher dibagi proporsional & mengisi diskon% tiap baris.
          </p>
          <div>
            <label className={labelCls}>Kode Voucher</label>
            <div className="flex gap-2">
              <input
                autoFocus
                className="h-9 flex-1 rounded border border-gray-300 px-3 text-[13px] outline-none focus:border-brand-500 font-mono"
                placeholder="Masukkan / scan kode voucher..."
                value={voucherInput}
                onChange={e => setVoucherInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); checkVoucher() } }}
              />
              <Button size="sm" variant="outline" onClick={checkVoucher} disabled={voucherBusy} className="gap-1.5">
                <Search size={14} /> {voucherBusy ? '...' : 'Cek'}
              </Button>
            </div>
          </div>

          {voucherInfo && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-gray-800">{voucherInfo.nama}</span>
                <span className="font-mono text-[11px] text-emerald-700">{voucherInfo.serial}</span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-gray-500">Nilai Voucher</span>
                <span className="font-semibold text-emerald-700 tabular-nums">
                  {voucherInfo.tipe === 'Diskon Persen' ? `${voucherInfo.nominal}%` : fmtRp(voucherInfo.nominal)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-gray-500">Tipe</span>
                <span className="text-gray-700">{voucherInfo.tipe}</span>
              </div>
              {voucherInfo.tgl_expired && (
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-gray-500">Berlaku s/d</span>
                  <span className="text-gray-700">{fmtTglDMY(voucherInfo.tgl_expired)}</span>
                </div>
              )}
              {voucherInfo.cabang_list && (
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-gray-500">Cabang</span>
                  <span className="text-gray-700 font-mono">{voucherInfo.cabang_list}</span>
                </div>
              )}
              {voucherInfo.keterangan && <p className="text-[11px] text-gray-400 mt-1">{voucherInfo.keterangan}</p>}
            </div>
          )}
        </div>
      </Modal>

      {/* ── Konfirmasi Bayar & Post — total besar + rincian metode ── */}
      <Modal open={confirmPost} onClose={() => !saving && setConfirmPost(false)} title="Konfirmasi Pembayaran" width={460} centered bodyPadding
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="ghost" size="sm" onClick={() => setConfirmPost(false)} disabled={saving}>Batal</Button>
            <Button size="sm" onClick={() => handleSave(true)} disabled={saving} className="gap-1.5"><Send size={14} /> {saving ? 'Memproses...' : 'Bayar & Post'}</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          {/* Total bayar besar */}
          <div className="rounded-xl bg-gray-900 text-white px-5 py-4 text-center">
            <div className="text-[11px] uppercase tracking-wide text-gray-400">Total Belanja</div>
            <div className="tabular-nums font-bold leading-none text-4xl mt-1">
              <span className="text-xl align-baseline mr-1 text-gray-400">Rp</span>{fmtRp(grandTotal)}
            </div>
          </div>

          {/* Rincian metode pembayaran */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold text-gray-600 uppercase tracking-wide">Metode Pembayaran</span>
            {payments.filter(p => p.amount > 0).map(p => {
              const m = payMethodOpts.find(x => x.paymethod_kode === p.method)
              return (
                <div key={p.key} className="flex items-center justify-between text-[13px] border border-gray-100 rounded-lg px-3 py-2">
                  <span className="flex items-center gap-2">
                    <span className="font-medium text-gray-800">{m?.paymethod_nama ?? p.method}</span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-50 text-indigo-700">{p.type}</span>
                    {p.type === 'Gift Voucher' && p.gv_no && <span className="text-[11px] text-gray-400 font-mono">{p.gv_no}</span>}
                    {(p.type === 'Card' || p.type === 'Transfer') && p.bank && <span className="text-[11px] text-gray-400">{p.bank}</span>}
                    {p.type === 'Other' && p.vendor && <span className="text-[11px] text-gray-400">{p.vendor}</span>}
                  </span>
                  <span className="tabular-nums font-semibold text-gray-900">{fmtRp(p.amount)}</span>
                </div>
              )
            })}
          </div>

          {/* Ringkasan bayar / kembalian */}
          <div className="border-t border-gray-100 pt-3 flex flex-col gap-1 text-[13px]">
            <div className="flex justify-between"><span className="text-gray-500">Total Bayar</span><span className="tabular-nums font-medium">{fmtRp(totalBayar)}</span></div>
            {kembalian > 0 && <div className="flex justify-between text-green-600"><span>Kembalian</span><span className="tabular-nums font-semibold">{fmtRp(kembalian)}</span></div>}
          </div>
          <p className="text-[11px] text-gray-400">
            {isGiftVoucher
              ? <>Faktur akan berstatus <strong>Invoiced</strong>: saldo deposit Gift Voucher <strong className="font-mono">{gvNo}</strong> tercatat, jurnal deposit & payment voucher dibuat.</>
              : <>Faktur akan berstatus <strong>Invoiced</strong>: stok berkurang (FIFO), COGS & jurnal penjualan tercatat, dan payment voucher dibuat.</>}
          </p>
        </div>
      </Modal>

      {/* ── Faktur / Receipt (komponen bersama) ── */}
      <PosReceiptModal posId={receiptId} onClose={() => setReceiptId(null)} />

      {/* ── Buka / Tutup Shift kasir ── */}
      <ShiftModal
        open={shiftModalOpen}
        onClose={() => setShiftModalOpen(false)}
        access={shiftAccess}
        onChanged={loadShiftAccess}
      />

      {/* ── Show Journal: daftar transaksi (cetak ulang struk & retur Retail) ── */}
      <PosJournalModal open={journalOpen} onClose={() => setJournalOpen(false)} cabang={cabang} />

      {/* ── Shifts: riwayat buka/tutup kas + cetak ulang X/Z-Report ── */}
      <PosShiftListModal open={shiftListOpen} onClose={() => setShiftListOpen(false)} cabang={cabang} />

      {/* ── Show Diskon: skema diskon yang sedang berjalan di cabang ini ── */}
      <PosDiskonModal open={diskonListOpen} onClose={() => setDiskonListOpen(false)} cabang={cabang} />

      {/* ── Cek GV/Kwitansi: saldo Gift Voucher & Kwitansi customer terpilih ── */}
      <PosGvKwitansiModal open={gvKwitansiOpen} onClose={() => setGvKwitansiOpen(false)}
        cabang={cabang} partyId={partyId} custNama={custNama} />

      {/* ── Tukar Barang: cari faktur lama, pilih baris retur, tambahkan ke keranjang ── */}
      <ExchangeSearchModal open={exchangeSearchOpen} onClose={() => setExchangeSearchOpen(false)}
        cabang={cabang}
        onPick={(picks, origPosNo, cust) => {
          // Isi otomatis Customer dari faktur asal — transaksi tukar HARUS
          // tertaut ke customer yang sama dgn yang beli barang aslinya, bukan
          // customer yang mungkin sedang ter-set di layar sebelumnya.
          // custOpts juga disuntik 1 entri sintetis (bukan cuma set state
          // custAcc/partyId) — SelectSearch hanya menampilkan label utk value
          // yang ADA di options (atau "sticky" hasil pick sebelumnya); tanpa
          // ini kotak Customer akan tampak kosong walau state-nya sudah terisi.
          setCustOpts(prev => prev.some(o => o.value === cust.cust_acc) ? prev : [
            { value: cust.cust_acc, label: cust.nama, sublabel: cust.cust_acc, acc: cust.cust_acc, party: cust.party_id, nama: cust.nama, hp: '' },
            ...prev,
          ])
          setCustAcc(cust.cust_acc)
          setPartyId(cust.party_id)
          setCustNama(cust.nama)
          addExchangeReturnLines(picks)
          toast.success(`${picks.length} baris retur dari ${origPosNo} ditambahkan. Tambahkan barang pengganti lalu Bayar.`)
        }} />

      {/* ── Cek Stok Aktual ── */}
      <PosStockModal open={stockOpen} onClose={() => setStockOpen(false)} cabang={cabang} />

      {/* ── Pusat bantuan pintasan keyboard (F1) ── */}
      <Modal open={shortcutHelpOpen} onClose={() => setShortcutHelpOpen(false)} width={460} centered bodyPadding
        title="Pintasan Keyboard Kasir"
        subtitle="Hanya tombol F — aman ditekan walau sedang mengetik di kolom mana pun."
        footer={
          <div className="flex justify-end w-full">
            <Button variant="ghost" size="sm" onClick={() => setShortcutHelpOpen(false)}>Tutup</Button>
          </div>
        }
      >
        <div className="p-4 flex flex-col gap-1">
          {SHORTCUTS.map(s => (
            <div key={s.key} className="flex items-center justify-between py-1.5 border-b border-gray-100 last:border-0">
              <span className="text-[13px] text-gray-700">{s.label}</span>
              <kbd className="font-mono text-[11px] font-semibold text-gray-700 bg-gray-100 border border-gray-300 border-b-2 rounded px-2 py-0.5">
                {s.key}
              </kbd>
            </div>
          ))}
          <p className="text-[11px] text-gray-400 mt-2 leading-snug">
            Pintasan tidak berfungsi selagi ada jendela lain terbuka, supaya tidak
            bentrok dengan tombol di jendela tersebut. Tekan <b>Esc</b> untuk menutup jendela.
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDraft}
        onClose={() => setConfirmDraft(false)}
        onConfirm={() => handleSave(false)}
        title="Simpan Draft Order"
        message={posId > 0
          ? `Perbarui order ${posNo} sebagai draft? Order belum diposting/dibayar.`
          : `Simpan order ini sebagai draft? Nomor order (SO) akan dibuat otomatis. Order bisa dipanggil lagi via Recall Order.`}
        confirmText="Simpan"
        loading={saving}
      />

      {/* ── Konfirmasi Hapus Draft Order ── */}
      <ConfirmDialog
        open={deleteTarget != null}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={confirmDeleteDraft}
        title="Hapus Order Draft"
        message={`Hapus order ${deleteTarget?.pos_no ?? ''}? Order draft ini akan dibatalkan dan tidak muncul lagi di Recall Order. Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />

      {/* ── Recall Order ── */}
      <Modal open={recallOpen} onClose={() => setRecallOpen(false)} title="Recall Order (Draft — Belum Dibayar)" width={640} centered bodyPadding>
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-gray-500">Order tersimpan (Draft) di cabang <strong>{cabang}</strong> yang belum dibayar. Pilih untuk memuat ke form.</p>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input autoFocus className="w-full h-9 pl-9 pr-3 text-sm border border-gray-300 rounded outline-none focus:border-brand-400"
              value={recallQuery} onChange={e => setRecallQuery(e.target.value)} placeholder="Cari no order / nama customer..." />
          </div>
          <div className="border border-gray-200 rounded-lg overflow-auto max-h-96">
            {recallLoading ? (
              <p className="py-8 text-center text-[12px] text-gray-400">Memuat…</p>
            ) : recallFiltered.length === 0 ? (
              <p className="py-8 text-center text-[12px] text-gray-400">{recallList.length === 0 ? 'Tidak ada order draft di cabang ini.' : 'Tidak ada hasil untuk pencarian ini.'}</p>
            ) : (
              <table className="w-full text-[13px]">
                <thead className="bg-gray-50/60 sticky top-0">
                  <tr className="border-b border-gray-200 text-left">
                    <th className="px-3 py-1.5 font-medium text-gray-600">No. Order</th>
                    <th className="px-3 py-1.5 font-medium text-gray-600">Customer</th>
                    <th className="px-3 py-1.5 font-medium text-gray-600 w-[80px]">Pool</th>
                    <th className="px-3 py-1.5 font-medium text-gray-600 w-[100px]">Tanggal</th>
                    <th className="px-3 py-1.5 font-medium text-gray-600 w-[120px] text-right">Total</th>
                    <th className="px-2 py-1.5 w-[44px]" />
                  </tr>
                </thead>
                <tbody>
                  {recallFiltered.map(o => (
                    <tr key={o.pos_id} className="border-b border-gray-100 last:border-b-0 hover:bg-brand-50 cursor-pointer" onClick={() => pickRecall(o.pos_id)}>
                      <td className="px-3 py-2 font-mono text-brand-600">{o.pos_no}</td>
                      <td className="px-3 py-2">{o.pos_cust_nama || '-'}</td>
                      <td className="px-3 py-2 text-gray-600">{poolLabel(o.pos_pool || '')}</td>
                      <td className="px-3 py-2 text-gray-500 text-xs">{fmtTglDMY(o.pos_tanggal)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium">{fmtRp(Number(o.pos_total ?? 0))}</td>
                      <td className="px-2 py-2 text-center">
                        <button type="button" title="Hapus order draft ini"
                          onClick={(e) => { e.stopPropagation(); setDeleteTarget({ pos_id: o.pos_id, pos_no: o.pos_no }) }}
                          className="p-1 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </Modal>
    </div>
  )
}
