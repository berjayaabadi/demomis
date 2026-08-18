import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Settings as SettingsIcon, Check, AlertTriangle, Trash2, BookOpen, Server, History, ShieldCheck, MonitorSmartphone, Users, FileStack, FlaskConical } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { PageHeader } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { CHANGELOG } from './changelog-data'
import ApprovalWorkflowPanel from './ApprovalWorkflowPanel'
import PosDevicePanel from './PosDevicePanel'
import VendorGroupPanel from './VendorGroupPanel'
import VendorPostingProfilePanel from './VendorPostingProfilePanel'
import CustomerGroupPanel from './CustomerGroupPanel'
import CustomerPostingProfilePanel from './CustomerPostingProfilePanel'

interface AppSettingRow {
  appsett_id:        string
  appsett_tittle:    string | null
  appsett_deskripsi: string | null
  appsett_name:      string
  appsett_value:     string | number | null
  akun_kode?:        string | null
  akun_nama?:        string | null
}

interface AkunResult { akun_id: string; akun_kode: string; akun_nama: string }

// Setting yang bersifat boolean (0/1) → tampil sebagai toggle Aktif/Nonaktif.
const BOOL_SETTINGS = new Set(['allowzero_pickinglist', 'allowzero_retail', 'autopost_pickinglist', 'check_sync_before_release', 'copy_dummy_to_live', 'price_include_ppn', 'voucher_replace_all_diskon', 'pos_treatment_tanpa_rekam_medis', 'gv_masa_berlaku_aktif'])

const CONFIRM_PHRASE = 'HAPUS SEMUA DATA'
// Reset Data Live — frasa berbeda dari trial supaya tidak tertukar.
const CONFIRM_PHRASE_LIVE = 'HAPUS DATA LIVE'

// Grup kategori sidebar. "DANGER ZONE" hanya tampil untuk admin.
const CATEGORIES = [
  {
    key: 'general', label: 'GENERAL', items: [
      { key: 'app', label: 'Application Setting', icon: <SettingsIcon className="w-4 h-4" /> },
      { key: 'changelog', label: 'Changelog', icon: <History className="w-4 h-4" /> },
    ],
  },
  { key: 'accounting', label: 'ACCOUNTING', items: [{ key: 'jurnal', label: 'Pengaturan Jurnal', icon: <BookOpen className="w-4 h-4" /> }] },
  {
    key: 'vendor', label: 'VENDOR', items: [
      { key: 'vendor-group', label: 'Vendor Group', icon: <Users className="w-4 h-4" /> },
      { key: 'vendor-posting-profile', label: 'Vendor Posting Profile', icon: <FileStack className="w-4 h-4" /> },
    ],
  },
  {
    key: 'customer', label: 'CUSTOMER', items: [
      { key: 'customer-group', label: 'Customer Group', icon: <Users className="w-4 h-4" /> },
      { key: 'customer-posting-profile', label: 'Posting Profile', icon: <FileStack className="w-4 h-4" /> },
    ],
  },
  { key: 'workflow', label: 'WORKFLOW', items: [{ key: 'approval', label: 'Approval Workflow', icon: <ShieldCheck className="w-4 h-4" /> }] },
  { key: 'pos', label: 'POS', items: [{ key: 'posdevice', label: 'POS Device', icon: <MonitorSmartphone className="w-4 h-4" /> }] },
  {
    key: 'database', label: 'DATABASE', items: [
      { key: 'envmode', label: 'Environment', icon: <FlaskConical className="w-4 h-4" /> },
      { key: 'environment', label: 'Customers Tabel', icon: <Server className="w-4 h-4" /> },
      { key: 'salesinvoice', label: 'Sales Invoice Tabel', icon: <Server className="w-4 h-4" /> },
    ],
  },
]
const DANGER_CATEGORY = {
  key: 'danger', label: 'DANGER ZONE',
  items: [
    { key: 'reset',      label: 'Reset Data Trial', icon: <Trash2 className="w-4 h-4" /> },
    { key: 'reset-live', label: 'Reset Data Live',  icon: <Trash2 className="w-4 h-4" /> },
  ],
}

export default function ApplicationSettingsPage() {
  const { user } = useAuth()
  const isAdmin = user?.user_groupid === '1'

  const [rows, setRows]       = useState<AppSettingRow[]>([])
  const [values, setValues]   = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [saving, setSaving]   = useState(false)
  const [activeItem, setActiveItem] = useState('app')

  // Autocomplete COA untuk setting coa_* (Pengaturan Jurnal). Keyed by appsett_id.
  const [akunQuery, setAkunQuery]     = useState<Record<string, string>>({})
  const [akunResults, setAkunResults] = useState<AkunResult[]>([])
  const [akunOpenId, setAkunOpenId]   = useState<string | null>(null)
  const akunTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Reset Data Trial
  const [resetCounts, setResetCounts]   = useState<Record<string, number> | null>(null)
  const [resetLoading, setResetLoading] = useState(false)
  const [confirmOpen, setConfirmOpen]   = useState(false)
  const [confirmText, setConfirmText]   = useState('')
  const [resetting, setResetting]       = useState(false)

  // Reset Data Live — sama spt trial, tapi 4 tabel penjualan dipertahankan.
  const [liveCounts, setLiveCounts]     = useState<Record<string, number> | null>(null)
  const [liveKept, setLiveKept]         = useState<string[]>([])
  const [liveLoading, setLiveLoading]   = useState(false)
  const [liveConfirmOpen, setLiveConfirmOpen] = useState(false)
  const [liveConfirmText, setLiveConfirmText] = useState('')
  const [liveResetting, setLiveResetting]     = useState(false)

  const loadPreview = useCallback(() => {
    setResetLoading(true)
    apiFetch<{ success: boolean; counts: Record<string, number> }>(API.dataResetPreview, { method: 'POST' })
      .then((r) => { if (r.success) setResetCounts(r.counts) })
      .catch(() => toast.error('Gagal memuat preview data.'))
      .finally(() => setResetLoading(false))
  }, [])

  const loadLivePreview = useCallback(() => {
    setLiveLoading(true)
    apiFetch<{ success: boolean; counts: Record<string, number>; kept: string[] }>(API.dataResetPreviewLive, { method: 'POST' })
      .then((r) => { if (r.success) { setLiveCounts(r.counts); setLiveKept(r.kept ?? []) } })
      .catch(() => toast.error('Gagal memuat preview data live.'))
      .finally(() => setLiveLoading(false))
  }, [])

  useEffect(() => {
    if (activeItem === 'reset' && isAdmin) loadPreview()
    if (activeItem === 'reset-live' && isAdmin) loadLivePreview()
  }, [activeItem, isAdmin, loadPreview, loadLivePreview])

  async function handleLiveResetExecute() {
    if (liveConfirmText !== CONFIRM_PHRASE_LIVE) return
    setLiveResetting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.dataResetExecuteLive, {
        method: 'POST', body: toFormBody({ confirm_phrase: liveConfirmText }),
      })
      if (r.success) {
        toast.success(r.message)
        setLiveConfirmOpen(false)
        setLiveConfirmText('')
        loadLivePreview()
      } else {
        toast.error(r.message)
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal mereset data live.')
    } finally {
      setLiveResetting(false)
    }
  }

  async function handleResetExecute() {
    if (confirmText !== CONFIRM_PHRASE) return
    setResetting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.dataResetExecute, {
        method: 'POST', body: toFormBody({ confirm_phrase: confirmText }),
      })
      if (r.success) {
        toast.success(r.message)
        setConfirmOpen(false)
        setConfirmText('')
        loadPreview()
      } else {
        toast.error(r.message)
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal mereset data.')
    } finally {
      setResetting(false)
    }
  }

  const resetTotal = resetCounts ? Object.values(resetCounts).reduce((a, b) => a + b, 0) : 0
  const liveTotal  = liveCounts  ? Object.values(liveCounts).reduce((a, b) => a + b, 0)  : 0

  const load = useCallback(() => {
    setLoading(true)
    apiFetch<{ success: boolean; results: AppSettingRow[] }>(API.appSettingList)
      .then(r => {
        if (r.success) {
          setRows(r.results ?? [])
          const map: Record<string, string> = {}
          const qmap: Record<string, string> = {}
          for (const s of r.results ?? []) {
            map[s.appsett_id] = String(s.appsett_value ?? '')
            if (s.appsett_name.startsWith('coa_')) {
              qmap[s.appsett_id] = s.akun_kode ? `${s.akun_kode} - ${s.akun_nama ?? ''}` : ''
            }
          }
          setValues(map)
          setAkunQuery(qmap)
        }
      })
      .catch(() => toast.error('Gagal memuat pengaturan.'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  function setVal(id: string, v: string) { setValues(prev => ({ ...prev, [id]: v })) }

  // ── COA autocomplete (Pengaturan Jurnal) ──────────────────────────────────
  function handleAkunInput(id: string, val: string) {
    setAkunQuery(prev => ({ ...prev, [id]: val }))
    setVal(id, '0') // clear pilihan lama sampai user memilih akun dari dropdown
    if (akunTimer.current) clearTimeout(akunTimer.current)
    if (!val.trim()) { setAkunResults([]); setAkunOpenId(null); return }
    akunTimer.current = setTimeout(async () => {
      try {
        const r = await apiFetch<{ success: boolean; results: AkunResult[] }>(
          `${API.appSettingAkunSearch}?q=${encodeURIComponent(val)}`)
        if (r.success) { setAkunResults(r.results ?? []); setAkunOpenId(id) }
      } catch { /* silent */ }
    }, 300)
  }

  function selectAkun(id: string, a: AkunResult) {
    setAkunQuery(prev => ({ ...prev, [id]: `${a.akun_kode} - ${a.akun_nama}` }))
    setVal(id, String(a.akun_id))
    setAkunOpenId(null)
    setAkunResults([])
  }

  // Setting coa_* tampil di panel "Pengaturan Jurnal", customer_environment di
  // panel "Environment", sisanya di "Application Setting".
  const jurnalRows  = rows.filter(r => r.appsett_name.startsWith('coa_'))
  const envRow      = rows.find(r => r.appsett_name === 'customer_environment') ?? null
  const siRow       = rows.find(r => r.appsett_name === 'sales_invoice_environment') ?? null
  const envModeRow  = rows.find(r => r.appsett_name === 'customer_environment_mode') ?? null
  const generalRows = rows.filter(r => !r.appsett_name.startsWith('coa_')
    && r.appsett_name !== 'customer_environment'
    && r.appsett_name !== 'sales_invoice_environment'
    && r.appsett_name !== 'customer_environment_mode')

  // Customers Tabel — dropdown Production/Sandbox dgn konfirmasi eksplisit
  // sebelum disimpan, karena mengubah target database SELURUH aplikasi.
  const [envConfirmOpen, setEnvConfirmOpen] = useState(false)
  const [pendingEnvValue, setPendingEnvValue] = useState<string | null>(null)
  const [savingEnv, setSavingEnv] = useState(false)

  function handleEnvChange(v: string) {
    setPendingEnvValue(v)
    setEnvConfirmOpen(true)
  }

  async function handleEnvConfirm() {
    if (!envRow || pendingEnvValue === null) return
    setEnvConfirmOpen(false)
    setSavingEnv(true)
    try {
      const payload = [{ appsett_id: Number(envRow.appsett_id), appsett_value: Number(pendingEnvValue) }]
      const r = await apiFetch<{ success: boolean; message: string }>(API.appSettingSave, {
        method: 'POST', body: toFormBody({ settings: JSON.stringify(payload) }),
      })
      if (r.success) { toast.success(r.message); load() }
      else toast.error(r.message)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan Customers Tabel.')
    } finally {
      setSavingEnv(false)
      setPendingEnvValue(null)
    }
  }

  // Sales Invoice Tabel — pola sama dgn Customers Tabel: konfirmasi dulu,
  // lalu kirim HANYA baris ini supaya tidak menyentuh setting lain.
  const [siConfirmOpen, setSiConfirmOpen] = useState(false)
  const [pendingSiValue, setPendingSiValue] = useState<string | null>(null)
  const [savingSi, setSavingSi] = useState(false)

  function handleSiChange(v: string) {
    setPendingSiValue(v)
    setSiConfirmOpen(true)
  }

  async function handleSiConfirm() {
    if (!siRow || pendingSiValue === null) return
    setSiConfirmOpen(false)
    setSavingSi(true)
    try {
      const payload = [{ appsett_id: Number(siRow.appsett_id), appsett_value: Number(pendingSiValue) }]
      const r = await apiFetch<{ success: boolean; message: string }>(API.appSettingSave, {
        method: 'POST', body: toFormBody({ settings: JSON.stringify(payload) }),
      })
      if (r.success) { toast.success(r.message); load() }
      else toast.error(r.message)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan Sales Invoice Tabel.')
    } finally {
      setSavingSi(false)
      setPendingSiValue(null)
    }
  }

  // Environment (Production/Sandbox/UAT) — pola sama dgn dua panel DATABASE di
  // atas: konfirmasi dulu, lalu kirim HANYA baris ini. UAT mengubah asal nomor
  // Party ID & CustAccount, jadi tidak boleh ikut berubah diam-diam saat tombol
  // Simpan panel lain diklik.
  const [envModeConfirmOpen, setEnvModeConfirmOpen] = useState(false)
  const [pendingEnvMode, setPendingEnvMode] = useState<string | null>(null)
  const [savingEnvMode, setSavingEnvMode] = useState(false)

  function handleEnvModeChange(v: string) {
    setPendingEnvMode(v)
    setEnvModeConfirmOpen(true)
  }

  async function handleEnvModeConfirm() {
    if (!envModeRow || pendingEnvMode === null) return
    setEnvModeConfirmOpen(false)
    setSavingEnvMode(true)
    try {
      const payload = [{ appsett_id: Number(envModeRow.appsett_id), appsett_value: Number(pendingEnvMode) }]
      const r = await apiFetch<{ success: boolean; message: string }>(API.appSettingSave, {
        method: 'POST', body: toFormBody({ settings: JSON.stringify(payload) }),
      })
      if (r.success) { toast.success(r.message); load() }
      else toast.error(r.message)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan Environment.')
    } finally {
      setSavingEnvMode(false)
      setPendingEnvMode(null)
    }
  }

  async function handleSave() {
    setSaving(true)
    try {
      // customer_environment SENGAJA tidak ikut dikirim di sini — satu-satunya
      // jalur resmi mengubahnya adalah handleEnvConfirm (dgn konfirmasi eksplisit
      // di panel Environment). Kalau ikut terkirim apa adanya, backend bisa salah
      // mendeteksi ini sebagai "environment diubah" dan menulis ulang .env tanpa
      // sepengetahuan user — pernah terjadi saat tombol Simpan panel lain diklik.
      const payload = rows
        .filter(r => r.appsett_name !== 'customer_environment'
          && r.appsett_name !== 'sales_invoice_environment'
          && r.appsett_name !== 'customer_environment_mode')
        .map(r => ({ appsett_id: Number(r.appsett_id), appsett_value: Number(values[r.appsett_id] ?? 0) }))
      const r = await apiFetch<{ success: boolean; message: string }>(API.appSettingSave, {
        method: 'POST', body: toFormBody({ settings: JSON.stringify(payload) }),
      })
      if (r.success) { toast.success(r.message); load() }
      else toast.error(r.message)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan pengaturan.')
    } finally { setSaving(false) }
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Settings' }]}
        title="Settings"
      />
      <p className="-mt-2 mb-3 text-[13px] text-gray-500">Konfigurasi aplikasi dan master data pendukung</p>

      <div className="flex-1 min-h-0 bg-white border border-gray-200 rounded-xl overflow-hidden flex">
        {/* Sidebar kategori */}
        <aside className="w-[240px] shrink-0 border-r border-gray-200 bg-gray-50/40 p-3 overflow-y-auto">
          {[...CATEGORIES, ...(isAdmin ? [DANGER_CATEGORY] : [])].map(cat => (
            <div key={cat.key} className="mb-4">
              <div className={`px-2 mb-1 text-[11px] font-semibold tracking-wide ${cat.key === 'danger' ? 'text-error-500' : 'text-gray-400'}`}>
                {cat.label}
              </div>
              {cat.items.map(it => {
                const active = it.key === activeItem
                const danger = cat.key === 'danger'
                return (
                  <button key={it.key} type="button" onClick={() => setActiveItem(it.key)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                      active
                        ? danger ? 'bg-error-50 text-error-600' : 'bg-brand-50 text-brand-600'
                        : danger ? 'text-error-500 hover:bg-error-50' : 'text-gray-600 hover:bg-gray-100'
                    }`}>
                    <span className={active ? (danger ? 'text-error-500' : 'text-brand-500') : (danger ? 'text-error-400' : 'text-gray-400')}>{it.icon}</span>
                    {it.label}
                  </button>
                )
              })}
            </div>
          ))}
        </aside>

        {/* Panel form */}
        <section className="flex-1 min-w-0 p-6 overflow-y-auto">
          {activeItem === 'reset' ? (
            <>
              <h2 className="text-[17px] font-bold text-error-600 flex items-center gap-2">
                <AlertTriangle className="w-[18px] h-[18px]" /> Reset Data Trial
              </h2>
              <p className="text-[13px] text-gray-500 mb-5">
                Hapus SEMUA data transaksi (Order Pembelian, Penerimaan, Invoice, POS, transfer inventory,
                cost layer, average cost, jurnal terkait) untuk testing end-to-end dari kondisi bersih.
                Master data (produk, supplier, akun, gudang, cabang), setup diskon (All Diskon &amp; Price Group),
                dan rekam medis pasien TIDAK terpengaruh.
              </p>

              <div className="max-w-[640px] border border-error-200 bg-error-50/40 rounded-xl p-4">
                {resetLoading ? (
                  <p className="text-[13px] text-gray-400 py-4">Memuat preview…</p>
                ) : resetCounts && resetTotal === 0 ? (
                  <p className="text-[13px] text-gray-500 py-4">Tidak ada data transaksi untuk dihapus. Database sudah bersih.</p>
                ) : resetCounts ? (
                  <>
                    <p className="text-[12px] font-semibold text-gray-600 mb-2">Data yang akan terhapus/di-reset:</p>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] text-gray-600 mb-3 max-h-[220px] overflow-y-auto pr-1">
                      {Object.entries(resetCounts).filter(([, n]) => n > 0).map(([table, n]) => (
                        <div key={table} className="flex justify-between border-b border-error-100/60 py-0.5">
                          <span className="font-mono truncate">{table}</span>
                          <span className="font-semibold text-gray-800">{n}</span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[13px] font-semibold text-error-600 mb-3">Total {resetTotal.toLocaleString('id-ID')} baris terdampak.</p>
                  </>
                ) : null}

                <Button
                  variant="danger" size="sm"
                  disabled={resetLoading || !resetCounts || resetTotal === 0}
                  onClick={() => { setConfirmText(''); setConfirmOpen(true) }}
                  className="gap-1.5"
                >
                  <Trash2 size={15} /> Hapus Semua Data Transaksi
                </Button>
              </div>
            </>
          ) : activeItem === 'reset-live' && isAdmin ? (
            <>
              <h2 className="text-[17px] font-bold text-error-600 flex items-center gap-2">
                <AlertTriangle className="w-[18px] h-[18px]" /> Reset Data Live
              </h2>
              <p className="text-[13px] text-gray-500 mb-5">
                Menghapus data transaksi yang sama dengan Reset Data Trial (POS, jurnal, Payment Voucher,
                inventory, pembelian), <strong>KECUALI data penjualan &amp; kepemilikan paket</strong> yang
                tetap dipertahankan. Dipakai untuk membersihkan sisa transaksi (mis. Payment Voucher dobel)
                tanpa kehilangan histori penjualan customer.
              </p>

              <div className="max-w-[640px] border border-error-200 bg-error-50/40 rounded-xl p-4">
                <div className="mb-3 rounded-lg border border-green-200 bg-green-50/60 px-3 py-2">
                  <p className="text-[12px] font-semibold text-green-800 mb-1">Tabel yang DIPERTAHANKAN (tidak dihapus):</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(liveKept.length > 0 ? liveKept : ['new_sales_invoice', 'new_kepemilikan_paket', 'master_jual_paket', 'detail_jual_paket']).map((t) => (
                      <span key={t} className="px-1.5 py-0.5 rounded text-[11px] font-mono bg-white border border-green-200 text-green-700">{t}</span>
                    ))}
                  </div>
                </div>

                {liveLoading ? (
                  <p className="text-[13px] text-gray-400 py-4">Memuat preview…</p>
                ) : liveCounts && liveTotal === 0 ? (
                  <p className="text-[13px] text-gray-500 py-4">Tidak ada data transaksi untuk dihapus. Database sudah bersih.</p>
                ) : liveCounts ? (
                  <>
                    <div className="max-h-[280px] overflow-auto mb-3 pr-1">
                      {Object.entries(liveCounts).filter(([, n]) => n > 0).map(([table, n]) => (
                        <div key={table} className="flex items-center justify-between py-1 text-[12px] border-b border-error-100 last:border-b-0">
                          <span className="font-mono text-gray-600">{table}</span>
                          <span className="font-semibold text-gray-800">{n}</span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[13px] font-semibold text-error-600 mb-3">Total {liveTotal.toLocaleString('id-ID')} baris terdampak.</p>
                  </>
                ) : null}

                <Button
                  variant="danger" size="sm"
                  disabled={liveLoading || !liveCounts || liveTotal === 0}
                  onClick={() => { setLiveConfirmText(''); setLiveConfirmOpen(true) }}
                  className="gap-1.5"
                >
                  <Trash2 size={15} /> Hapus Data Live
                </Button>
              </div>
            </>
          ) : activeItem === 'changelog' ? (
            <>
              <h2 className="text-[17px] font-bold text-gray-900">Changelog</h2>
              <p className="text-[13px] text-gray-500 mb-5">Riwayat pembaruan aplikasi</p>

              <div className="flex flex-col gap-6 max-w-[640px]">
                {CHANGELOG.map((entry, idx) => (
                  <div key={entry.version} className="relative pl-5">
                    {idx !== CHANGELOG.length - 1 && (
                      <div className="absolute left-[5px] top-5 bottom-[-24px] w-px bg-gray-200" />
                    )}
                    <div className={`absolute left-0 top-1 w-2.5 h-2.5 rounded-full ${idx === 0 ? 'bg-brand-500' : 'bg-gray-300'}`} />

                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-[13px] font-bold text-gray-900">v{entry.version}</span>
                      {idx === 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-brand-50 text-brand-600">Terbaru</span>
                      )}
                      <span className="text-[11px] text-gray-400">{entry.date}</span>
                    </div>

                    <ul className="flex flex-col gap-1">
                      {entry.changes.map((c, i) => {
                        // Baris berformat "── Judul ──" dipakai sbg pemisah bagian,
                        // bukan butir perubahan → tampilkan tanpa bullet.
                        const section = c.match(/^──\s*(.+?)\s*──$/)
                        if (section) return (
                          <li key={i} className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mt-2 first:mt-0">
                            {section[1]}
                          </li>
                        )
                        return (
                          <li key={i} className="text-[13px] text-gray-600 leading-snug flex gap-2">
                            <span className="text-gray-500 font-bold flex-shrink-0 leading-[1.35]">•</span>
                            <span>{c}</span>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          ) : activeItem === 'envmode' ? (
            <>
              <h2 className="text-[17px] font-bold text-gray-900">Environment</h2>
              <p className="text-[13px] text-gray-500 mb-5">Asal nomor Party ID &amp; Customer Account saat Create/Release Customer</p>

              {loading ? (
                <p className="text-[13px] text-gray-400 py-8">Memuat pengaturan…</p>
              ) : !envModeRow ? (
                <p className="text-[13px] text-gray-400 py-8">Belum ada pengaturan.</p>
              ) : (() => {
                const mode = values[envModeRow.appsett_id] ?? '0'
                const isUat = mode === '2'
                return (
                  <div className="max-w-[640px]">
                    <div className="mb-5 rounded-lg border border-warning-200 bg-warning-50/60 px-4 py-3 text-[12px] text-warning-700 leading-relaxed">
                      <strong>Perhatian:</strong> pada mode <strong>UAT</strong>, Power Automate
                      <strong> tidak dipanggil sama sekali</strong> — tidak ada akun yang dibuat di D365.
                      Nomor Party ID &amp; Customer Account diambil dari sequence lokal dengan awalan
                      <span className="font-mono"> UAT-</span>, sehingga data hasil testing mudah dikenali
                      dan tidak pernah bertabrakan dengan nomor produksi.
                    </div>

                    <label className="block text-[13px] font-semibold text-gray-800">Environment</label>
                    <p className="text-[11px] text-gray-400 mb-1.5 leading-snug">{envModeRow.appsett_deskripsi}</p>
                    <SmallSelect
                      value={mode}
                      onChange={handleEnvModeChange}
                      disabled={savingEnvMode}
                      options={[
                        { value: '0', label: 'Production' },
                        { value: '1', label: 'Sandbox' },
                        { value: '2', label: 'UAT' },
                      ]}
                    />

                    <div className={`mt-4 rounded-lg border px-4 py-3 text-[12px] leading-relaxed ${
                      isUat ? 'border-brand-200 bg-brand-50/60 text-brand-700' : 'border-gray-200 bg-gray-50 text-gray-600'
                    }`}>
                      <p className="font-semibold mb-1.5">
                        Saat ini: {isUat ? 'UAT (nomor lokal)' : mode === '1' ? 'Sandbox (nomor dari D365)' : 'Production (nomor dari D365)'}
                      </p>
                      {isUat ? (
                        <>
                          <p className="mb-1">Create &amp; Release Customer akan memakai nomor seperti:</p>
                          <p className="font-mono text-[11.5px]">Party ID&nbsp;&nbsp;&nbsp;: UAT-20000001</p>
                          <p className="font-mono text-[11.5px]">CustAccount : UAT-&lt;cabang&gt;-000001</p>
                        </>
                      ) : (
                        <p>
                          Create &amp; Release Customer memanggil Power Automate, dan nomornya dibentuk
                          oleh D365 seperti biasa.
                        </p>
                      )}
                    </div>
                  </div>
                )
              })()}
            </>
          ) : activeItem === 'environment' ? (
            <>
              <h2 className="text-[17px] font-bold text-gray-900">Customers Tabel</h2>
              <p className="text-[13px] text-gray-500 mb-5">Sumber database untuk modul Customers dan modul lain yang terkait</p>

              {loading ? (
                <p className="text-[13px] text-gray-400 py-8">Memuat pengaturan…</p>
              ) : !envRow ? (
                <p className="text-[13px] text-gray-400 py-8">Belum ada pengaturan.</p>
              ) : (
                <div className="max-w-[640px]">
                  <div className="mb-5 rounded-lg border border-warning-200 bg-warning-50/60 px-4 py-3 text-[12px] text-warning-700 leading-relaxed">
                    <strong>Perhatian:</strong> pengaturan ini memindahkan tabel <strong>customer</strong> dan
                    <strong> business_unit_relation</strong> ke database yang dipilih. Modul lain
                    (Appointment, POS, Inventory, Rekam Medis, dst) tetap bermain di database default.
                  </div>

                  <label className="block text-[13px] font-semibold text-gray-800">Customers Tabel</label>
                  <p className="text-[11px] text-gray-400 mb-1.5 leading-snug">{envRow.appsett_deskripsi}</p>
                  <SmallSelect
                    value={values[envRow.appsett_id] ?? '0'}
                    onChange={handleEnvChange}
                    disabled={savingEnv}
                    options={[
                      { value: '0', label: 'Sandbox' },
                      { value: '1', label: 'Production' },
                    ]}
                  />
                  <p className="mt-2 text-[11px] text-gray-400">
                    Saat ini: <strong>{(values[envRow.appsett_id] ?? '0') === '1' ? 'Production (miracledb_live)' : 'Sandbox (miracledb_mdn)'}</strong>
                  </p>
                </div>
              )}
            </>
          ) : activeItem === 'salesinvoice' ? (
            <>
              <h2 className="text-[17px] font-bold text-gray-900">Sales Invoice Tabel</h2>
              <p className="text-[13px] text-gray-500 mb-5">Database tempat tabel new_sales_invoice dibaca &amp; ditulis</p>

              {loading ? (
                <p className="text-[13px] text-gray-400 py-8">Memuat pengaturan…</p>
              ) : !siRow ? (
                <p className="text-[13px] text-gray-400 py-8">Belum ada pengaturan.</p>
              ) : (
                <div className="max-w-[640px]">
                  <div className="mb-5 rounded-lg border border-warning-200 bg-warning-50/60 px-4 py-3 text-[12px] text-warning-700 leading-relaxed">
                    <strong>Perhatian:</strong> pengaturan ini terpisah dari Customers Tabel.
                    Pilih <strong>Sandbox</strong> bila transaksi trial tidak boleh menyentuh
                    data penjualan live. Bila diarahkan ke Production, tabel ini
                    dilewati saat Reset Data Trial agar data live tidak terhapus.
                  </div>

                  <label className="block text-[13px] font-semibold text-gray-800">Sales Invoice Tabel</label>
                  <p className="text-[11px] text-gray-400 mb-1.5 leading-snug">{siRow.appsett_deskripsi}</p>
                  <SmallSelect
                    value={values[siRow.appsett_id] ?? '0'}
                    onChange={handleSiChange}
                    disabled={savingSi}
                    options={[
                      { value: '0', label: 'Sandbox' },
                      { value: '1', label: 'Production' },
                    ]}
                  />
                  <p className="mt-2 text-[11px] text-gray-400">
                    Saat ini: <strong>{(values[siRow.appsett_id] ?? '0') === '1' ? 'Production (miracledb_live)' : 'Sandbox (miracledb_mdn)'}</strong>
                  </p>
                </div>
              )}
            </>
          ) : activeItem === 'jurnal' ? (
            <>
              <h2 className="text-[17px] font-bold text-gray-900">Pengaturan Jurnal</h2>
              <p className="text-[13px] text-gray-500 mb-5">Pemetaan akun (COA) yang digunakan saat pembuatan jurnal</p>

              {loading ? (
                <p className="text-[13px] text-gray-400 py-8">Memuat pengaturan…</p>
              ) : jurnalRows.length === 0 ? (
                <p className="text-[13px] text-gray-400 py-8">Belum ada pengaturan.</p>
              ) : (
                <div className="flex flex-col gap-5 max-w-[640px]">
                  {jurnalRows.map(r => (
                    <div key={r.appsett_id}>
                      <label className="block text-[13px] font-semibold text-gray-800">{r.appsett_tittle}</label>
                      {r.appsett_deskripsi && (
                        <p className="text-[11px] text-gray-400 mb-1.5 leading-snug">{r.appsett_deskripsi}</p>
                      )}
                      <div className="relative">
                        <Input
                          value={akunQuery[r.appsett_id] ?? ''}
                          onChange={(e) => handleAkunInput(r.appsett_id, e.target.value)}
                          onBlur={() => setTimeout(() => setAkunOpenId(null), 150)}
                          placeholder="Cari kode / nama akun..."
                        />
                        {akunOpenId === r.appsett_id && akunResults.length > 0 && (
                          <div className="absolute z-50 top-full left-0 mt-1 w-full min-w-[320px] bg-white border border-gray-200 rounded-md shadow-lg max-h-52 overflow-y-auto">
                            {akunResults.map(a => (
                              <button
                                key={a.akun_id}
                                type="button"
                                onMouseDown={() => selectAkun(r.appsett_id, a)}
                                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 text-left"
                              >
                                <span className="font-mono text-sm text-gray-800 w-[90px] flex-shrink-0">{a.akun_kode}</span>
                                <span className="text-sm text-gray-500 truncate">{a.akun_nama}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}

                  <div>
                    <Button variant="primary" size="sm" onClick={handleSave} disabled={saving} className="gap-1.5">
                      <Check size={15} /> {saving ? 'Menyimpan...' : 'Simpan'}
                    </Button>
                  </div>
                </div>
              )}
            </>
          ) : activeItem === 'approval' ? (
            <ApprovalWorkflowPanel />
          ) : activeItem === 'vendor-group' ? (
            <VendorGroupPanel />
          ) : activeItem === 'vendor-posting-profile' ? (
            <VendorPostingProfilePanel />
          ) : activeItem === 'customer-group' ? (
            <CustomerGroupPanel />
          ) : activeItem === 'customer-posting-profile' ? (
            <CustomerPostingProfilePanel />
          ) : activeItem === 'posdevice' ? (
            <PosDevicePanel />
          ) : (
            <>
              <h2 className="text-[17px] font-bold text-gray-900">Application Setting</h2>
              <p className="text-[13px] text-gray-500 mb-5">Pengaturan umum aplikasi</p>

              {loading ? (
                <p className="text-[13px] text-gray-400 py-8">Memuat pengaturan…</p>
              ) : generalRows.length === 0 ? (
                <p className="text-[13px] text-gray-400 py-8">Belum ada pengaturan.</p>
              ) : (
                <div className="flex flex-col gap-5 max-w-[640px]">
                  {generalRows.map(r => {
                    const isBool = BOOL_SETTINGS.has(r.appsett_name)
                    return (
                      <div key={r.appsett_id}>
                        <label className="block text-[13px] font-semibold text-gray-800">{r.appsett_tittle}</label>
                        {r.appsett_deskripsi && (
                          <p className="text-[11px] text-gray-400 mb-1.5 leading-snug">{r.appsett_deskripsi}</p>
                        )}
                        {isBool ? (
                          <SmallSelect
                            value={values[r.appsett_id] ?? '0'}
                            onChange={(v) => setVal(r.appsett_id, v)}
                            options={[{ value: '1', label: 'Aktif' }, { value: '0', label: 'Nonaktif' }]}
                          />
                        ) : (
                          <Input
                            type="number"
                            // appsett_value bertipe integer di database — desimal
                            // akan dibulatkan diam-diam saat disimpan, jadi input
                            // dibatasi bilangan bulat sejak awal (mis. tarif PPN
                            // hanya menerima 11, bukan 11,5).
                            step={1}
                            min={0}
                            value={values[r.appsett_id] ?? ''}
                            onChange={(e) => setVal(r.appsett_id, e.target.value)}
                          />
                        )}
                      </div>
                    )
                  })}

                  <div>
                    <Button variant="primary" size="sm" onClick={handleSave} disabled={saving} className="gap-1.5">
                      <Check size={15} /> {saving ? 'Menyimpan...' : 'Simpan'}
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <Modal
        open={confirmOpen}
        onClose={resetting ? () => {} : () => setConfirmOpen(false)}
        title="Konfirmasi Reset Data Trial"
        width={460}
        bodyPadding
        centered
        zoom={0.9}
        footer={
          <div className="flex items-center gap-2" style={{ zoom: '95%' }}>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={resetting}>Batal</Button>
            <Button
              variant="danger"
              onClick={handleResetExecute}
              disabled={confirmText !== CONFIRM_PHRASE}
              loading={resetting}
            >
              Ya, Hapus Semua Data
            </Button>
          </div>
        }
      >
        <div className="text-theme-sm text-gray-700 leading-relaxed flex flex-col gap-3">
          <p>
            Tindakan ini akan menghapus <strong>{resetTotal.toLocaleString('id-ID')} baris</strong> data transaksi
            secara permanen dan tidak dapat dibatalkan.
          </p>
          <p>
            Ketik <strong className="font-mono bg-gray-100 px-1.5 py-0.5 rounded">{CONFIRM_PHRASE}</strong> untuk melanjutkan.
          </p>
          <Input
            autoFocus
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={CONFIRM_PHRASE}
          />
        </div>
      </Modal>

      {/* Konfirmasi Reset Data Live — frasa & daftar tabel dipertahankan berbeda. */}
      <Modal
        open={liveConfirmOpen}
        onClose={liveResetting ? () => {} : () => setLiveConfirmOpen(false)}
        title="Konfirmasi Reset Data Live"
        width={460}
        bodyPadding
        centered
        zoom={0.9}
        footer={
          <div className="flex items-center gap-2" style={{ zoom: '95%' }}>
            <Button variant="outline" onClick={() => setLiveConfirmOpen(false)} disabled={liveResetting}>Batal</Button>
            <Button
              variant="danger"
              onClick={handleLiveResetExecute}
              disabled={liveConfirmText !== CONFIRM_PHRASE_LIVE}
              loading={liveResetting}
            >
              Ya, Hapus Data Live
            </Button>
          </div>
        }
      >
        <div className="text-theme-sm text-gray-700 leading-relaxed flex flex-col gap-3">
          <p>
            Tindakan ini akan menghapus <strong>{liveTotal.toLocaleString('id-ID')} baris</strong> data transaksi
            secara permanen dan tidak dapat dibatalkan.
          </p>
          <p className="text-[12px] bg-green-50 border border-green-200 rounded px-2 py-1.5">
            Data penjualan &amp; kepemilikan paket <strong>TIDAK</strong> dihapus:{' '}
            <span className="font-mono">new_sales_invoice, new_kepemilikan_paket, master_jual_paket, detail_jual_paket</span>.
          </p>
          <p>
            Ketik <strong className="font-mono bg-gray-100 px-1.5 py-0.5 rounded">{CONFIRM_PHRASE_LIVE}</strong> untuk melanjutkan.
          </p>
          <Input
            autoFocus
            value={liveConfirmText}
            onChange={(e) => setLiveConfirmText(e.target.value)}
            placeholder={CONFIRM_PHRASE_LIVE}
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={envConfirmOpen}
        onClose={() => { setEnvConfirmOpen(false); setPendingEnvValue(null) }}
        onConfirm={handleEnvConfirm}
        title="Ganti Customers Tabel?"
        variant="danger"
        confirmText={pendingEnvValue === '1' ? 'Ya, pindah ke Production' : 'Ya, pindah ke Sandbox'}
        loading={savingEnv}
        message={
          <>
            Customers Tabel akan diubah menjadi{' '}
            <strong>{pendingEnvValue === '1' ? 'Production (miracledb_live)' : 'Sandbox (miracledb_mdn)'}</strong>.
            <br /><br />
            Yang berpindah hanya tabel <strong>customer</strong> dan <strong>business_unit_relation</strong>.
            Modul lain (Appointment, POS, Inventory, Rekam Medis, dst) tetap
            bermain di database default, mulai permintaan berikutnya.
          </>
        }
      />

      <ConfirmDialog
        open={envModeConfirmOpen}
        onClose={() => { setEnvModeConfirmOpen(false); setPendingEnvMode(null) }}
        onConfirm={handleEnvModeConfirm}
        title="Ganti Environment?"
        variant="danger"
        confirmText={pendingEnvMode === '2' ? 'Ya, pindah ke UAT' : pendingEnvMode === '1' ? 'Ya, pindah ke Sandbox' : 'Ya, pindah ke Production'}
        loading={savingEnvMode}
        message={
          pendingEnvMode === '2' ? (
            <>
              Create &amp; Release Customer akan berhenti memanggil <strong>Power Automate</strong> —
              tidak ada akun baru yang dibuat di D365.
              <br /><br />
              Party ID &amp; Customer Account dibentuk dari sequence lokal dengan awalan{' '}
              <strong className="font-mono">UAT-</strong>. Nomor ini <strong>tidak dikenal D365</strong>,
              jadi customer yang dibuat selama mode UAT tidak akan cocok dengan data produksi.
            </>
          ) : (
            <>
              Create &amp; Release Customer akan kembali memanggil <strong>Power Automate</strong>, dan
              nomor Party ID &amp; Customer Account dibentuk oleh <strong>D365</strong> seperti biasa.
              <br /><br />
              Customer yang terlanjur dibuat dengan nomor <strong className="font-mono">UAT-</strong>{' '}
              tetap tersimpan apa adanya dan tidak ikut berubah.
            </>
          )
        }
      />

      <ConfirmDialog
        open={siConfirmOpen}
        onClose={() => { setSiConfirmOpen(false); setPendingSiValue(null) }}
        onConfirm={handleSiConfirm}
        title="Ganti Sales Invoice Tabel?"
        variant="danger"
        confirmText={pendingSiValue === '1' ? 'Ya, pindah ke Production' : 'Ya, pindah ke Sandbox'}
        loading={savingSi}
        message={
          <>
            Sales Invoice Tabel akan dibaca &amp; ditulis di{' '}
            <strong>{pendingSiValue === '1' ? 'Production (miracledb_live)' : 'Sandbox (miracledb_mdn)'}</strong>.
            <br /><br />
            {pendingSiValue === '1'
              ? 'Transaksi POS akan menulis ke data penjualan LIVE. Pastikan ini memang yang Anda inginkan.'
              : 'Transaksi POS menulis ke data trial dan tidak menyentuh data penjualan live.'}
          </>
        }
      />
    </div>
  )
}
