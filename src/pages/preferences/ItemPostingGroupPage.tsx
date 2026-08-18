import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Plus, Trash2, RefreshCw } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { Toolbar, ToolbarGhostButton, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SmallSelect } from '@/components/ui/small-select'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { cn } from '@/lib/utils'
import { usePermissions } from '@/context/PermissionContext'

// Halaman top-level di bawah Preferences (bukan sub-panel Settings) — supaya
// role Finance/Akunting (group 7) bisa diberi akses tanpa membuka seluruh
// menu Settings yang admin-only. Hak akses berbasis menu_link ini sendiri,
// dikonfigurasi terpisah di menus_new/permissions_new (lihat migration SQL
// add_menu_item_posting_group).
const MENU_LINK = 'inventory/item-posting-group'

// ── Types ────────────────────────────────────────────────────────────────────

type Section = 'SalesOrder' | 'PurchaseOrder' | 'Inventory' | 'Production'

interface GroupRow {
  group_id:       string
  kategori_id:    string
  group_kode:     string
  group_nama:     string
  group_aktif:    string
  kategori_nama?: string | null
  kategori_jenis?: string | null
}

interface DetailRow {
  detail_id:    string
  group_id:     string
  section:      Section
  account_type: string
  akun_kode:    string | null
  akun_nama?:   string | null
}

const SECTIONS: { key: Section; label: string }[] = [
  { key: 'SalesOrder',    label: 'Sales Order' },
  { key: 'PurchaseOrder', label: 'Purchase Order' },
  { key: 'Inventory',     label: 'Inventory' },
  { key: 'Production',    label: 'Production' },
]

const ACCOUNT_TYPES: Record<Section, { key: string; label: string }[]> = {
  // REVENUE/DISCOUNT dipindah ke halaman Preferences > Posting (PostingPage.tsx)
  // — konfigurasi Table (per-item) + Group (per-kategori), lihat
  // item_posting_override & endpoint revenueDiscount* di ItemPostingGroup.php.
  SalesOrder: [
    { key: 'COST_UNIT_DELIVERED',        label: 'Cost of units, delivered' },
    { key: 'COGS_DELIVERED',             label: 'Cost of goods sold, delivered' },
    { key: 'COST_UNIT_INVOICED',         label: 'Cost of units, invoiced' },
    { key: 'COGS_INVOICED',              label: 'Cost of goods sold, invoiced' },
    { key: 'DEFERRED_REVENUE_DELIVERY',  label: 'Deferred revenue on delivery' },
  ],
  PurchaseOrder: [
    { key: 'COST_PURCH_RECEIVED',    label: 'Cost of purchased materials, received' },
    { key: 'PURCH_EXP_UNINVOICED',   label: 'Purchase expenditure, un-invoiced' },
    { key: 'COST_PURCH_INVOICED',    label: 'Cost of purchased materials, invoiced' },
    { key: 'PURCH_EXP_PRODUCT',      label: 'Purchase expenditure for product' },
    { key: 'DISCOUNT',               label: 'Discount' },
    { key: 'FIXED_RECEIPT_PROFIT',   label: 'Fixed receipt price profit' },
    { key: 'PURCH_ACCRUAL',          label: 'Purchase, accrual' },
  ],
  Inventory: [
    { key: 'INV_RECEIVED',      label: 'Inventory received' },
    { key: 'INV_SHIPPED',       label: 'Inventory shipped' },
    { key: 'INV_RECEIPT',       label: 'Inventory receipt' },
    { key: 'INV_ISSUE',         label: 'Inventory issue' },
    { key: 'INV_CHANGE',        label: 'Inventory change' },
    { key: 'DISCREPANCY',       label: 'Discrepancy' },
    { key: 'PHYSICAL_VALUE',    label: 'Physical value' },
    { key: 'DEFERRED_COGS',     label: 'Deferred cost of goods sold' },
    { key: 'PURCH_PRICE_DIFF',  label: 'Purchase, price difference' },
    { key: 'INV_EXP_LOSS',        label: 'Inventory expenditure, loss' },
    { key: 'INV_EXP_PROFIT',      label: 'Inventory expenditure, profit' },
    { key: 'ISSUE',               label: 'Issue' },
    { key: 'RECEIPT',             label: 'Receipt' },
    { key: 'INTERUNIT_PAYABLE',   label: 'Inter-unit payable' },
    { key: 'INTERUNIT_RECEIVABLE', label: 'Inter-unit receivable' },
  ],
  Production: [
    // Persis Dynamics AX/D365 (Item model group > Production), 8 account
    // type — tidak ada lagi field "WIP" generik di luar skema AX.
    // Dipakai sistem ini: COST_MATERIALS_CONSUMED_WIP oleh Picking List
    // (pemakaian bahan), MANUFACTURED_COST_WIP oleh BOM Journal (rakit/
    // bongkar produk jadi). 6 field lain baru sekadar skema, belum ada
    // modul yang membacanya.
    { key: 'EST_COST_MATERIALS_CONSUMED_WIP',  label: 'Estimated cost of materials consumed, WIP' },
    { key: 'EST_MANUFACTURED_COST_WIP',        label: 'Estimated manufactured cost, WIP' },
    { key: 'MANUFACTURED_COST_WIP',            label: 'Manufactured cost, WIP (dipakai BOM Journal)' },
    { key: 'COST_MATERIALS_CONSUMED_WIP',      label: 'Cost of materials consumed, WIP (dipakai Picking List)' },
    { key: 'MANUFACTURED_COST',                label: 'Manufactured cost' },
    { key: 'EST_COST_MATERIALS_CONSUMED',      label: 'Estimated cost of materials consumed' },
    { key: 'EST_MANUFACTURED_COST',            label: 'Estimated manufactured cost' },
    { key: 'COST_MATERIALS_CONSUMED',          label: 'Cost of materials consumed' },
    { key: 'PRODUCTION_VARIANCE',              label: 'Production variance' },
    { key: 'FINISHED_GOODS',                   label: 'Finished goods' },
  ],
}

const EMPTY_GROUP = { group_id: '', kategori_id: '', group_kode: '', group_nama: '', group_aktif: 'Aktif' }

export default function ItemPostingGroupPage() {
  const navigate = useNavigate()
  const { canDo } = usePermissions()
  const canCreate = canDo(MENU_LINK, 'C')
  const canUpdate = canDo(MENU_LINK, 'U')
  const canDelete = canDo(MENU_LINK, 'D')

  const [groups, setGroups]           = useState<GroupRow[]>([])
  const [groupsLoading, setGroupsLoading] = useState(false)
  const [groupSearch, setGroupSearch] = useState('')
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null)

  const [groupFormOpen, setGroupFormOpen] = useState(false)
  const [groupForm, setGroupForm]         = useState(EMPTY_GROUP)
  const [groupSaving, setGroupSaving]     = useState(false)

  const [deleteGroupConfirm, setDeleteGroupConfirm] = useState(false)
  const [deletingGroup, setDeletingGroup]           = useState(false)

  const [details, setDetails]           = useState<DetailRow[]>([])
  // Dinaikkan tiap kali `details` benar-benar dimuat ulang dari server. Dipakai
  // sbg pemicu resync buffer, menggantikan dependency `details` yang identitas
  // array-nya bisa berubah tanpa ada data baru.
  const [detailsVersion, setDetailsVersion] = useState(0)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [activeSection, setActiveSection] = useState<Section>('SalesOrder')
  // Buffer akun per account_type utk section aktif — diisi dari details saat load,
  // diedit bebas di UI, disimpan sekaligus via detail-save-bulk.
  const [akunBuffer, setAkunBuffer] = useState<Record<string, string>>({})
  const [savingSection, setSavingSection] = useState(false)

  const [kategoriOpts, setKategoriOpts] = useState<SelectSearchOption[]>([])
  const [akunOpts, setAkunOpts]         = useState<SelectSearchOption[]>([])

  const selectedGroup = groups.find((g) => g.group_id === selectedGroupId) ?? null

  // Cermin state utk dibaca searchAkun() tanpa menjadikannya dependency (fungsi
  // itu dipanggil dari dalam SelectSearch lewat ref, bukan dari render).
  const akunBufferRef = useRef<Record<string, string>>({})
  const akunOptsRef   = useRef<SelectSearchOption[]>([])
  useEffect(() => { akunBufferRef.current = akunBuffer }, [akunBuffer])
  useEffect(() => { akunOptsRef.current   = akunOpts   }, [akunOpts])

  // ── Load group list ──────────────────────────────────────────────────────
  const fetchGroups = useCallback(async (q: string) => {
    setGroupsLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: GroupRow[] }>(API.itemPostingGroupList, {
        method: 'POST',
        body: toFormBody(q ? { query: q } : {}),
      })
      if (r.success) {
        setGroups(r.results ?? [])
        setSelectedGroupId((prev) => {
          if (prev && r.results.some((g) => g.group_id === prev)) return prev
          return r.results[0]?.group_id ?? null
        })
      }
    } catch {
      toast.error('Gagal memuat daftar item posting group.')
    } finally {
      setGroupsLoading(false)
    }
  }, [])

  useEffect(() => { fetchGroups(groupSearch) }, [fetchGroups, groupSearch])

  // ── Kategori / akun search (server-side, debounced by SelectSearch) ─────
  const searchKategori = useCallback(async (query: string) => {
    try {
      const qs = new URLSearchParams({ query, ...(groupForm.group_id ? { current_group_id: groupForm.group_id } : {}) })
      const r = await apiFetch<{ success: boolean; results: { value: string; label: string }[] }>(
        `${API.itemPostingGroupKategoriSearch}?${qs.toString()}`,
      )
      if (r.success) setKategoriOpts(r.results.map((k) => ({ value: k.value, label: k.label })))
    } catch { /* ignore */ }
  }, [groupForm.group_id])

  // Akun yang SEDANG dipakai buffer wajib selalu ada di daftar option, berapa
  // pun hasil pencarian terakhir. akun-search hanya mengembalikan 20 baris dari
  // ratusan akun, dan SelectSearch memanggil onSearch('') tiap kali user memilih
  // — tanpa penjagaan ini, akun yang barusan dipilih/tersimpan lenyap dari
  // daftar dan trigger hanya bertahan lewat latch `sticky` (label terlihat,
  // padahal option-nya sudah tidak ada). Itulah yang dulu membuat field tampak
  // terisi tetapi tersimpan NULL.
  async function searchAkun(query: string) {
    try {
      const r = await apiFetch<{ success: boolean; results: { value: string; label: string; akun_kode: string }[] }>(
        `${API.itemPostingGroupAkunSearch}?query=${encodeURIComponent(query)}`,
      )
      if (!r.success) return
      const fresh = r.results.map((a) => ({ value: a.value, label: a.label, code: a.akun_kode }))
      const seen  = new Set(fresh.map((o) => o.value))
      // Pertahankan option utk tiap akun yang sedang terpilih di buffer.
      const keep: SelectSearchOption[] = []
      for (const kode of Object.values(akunBufferRef.current)) {
        if (!kode || seen.has(kode)) continue
        seen.add(kode)
        keep.push(akunOptsRef.current.find((o) => o.value === kode) ?? { value: kode, label: kode, code: kode })
      }
      setAkunOpts([...fresh, ...keep])
    } catch { /* ignore */ }
  }

  useEffect(() => { searchAkun('') }, [])

  // ── Load detail rows when group selection changes ───────────────────────
  const fetchDetails = useCallback(async (groupId: string | null) => {
    if (!groupId) { setDetails([]); setDetailsVersion((v) => v + 1); return }
    setDetailsLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: DetailRow[] }>(`${API.itemPostingGroupDetail}?group_id=${groupId}`)
      if (r.success) {
        const rows = r.results ?? []
        setDetails(rows)
        setDetailsVersion((v) => v + 1)
        // Akun yang sudah tersimpan mungkin di luar 20 hasil default akun-search
        // (yang di-load sekali saat mount) — tanpa ini SelectSearch tidak punya
        // option yang cocok dgn value tersimpan, sehingga trigger tampil kosong
        // padahal datanya sudah benar di database. Gabungkan (dedup by value).
        const saved = rows
          .filter((d) => d.akun_kode)
          .map((d) => ({ value: d.akun_kode as string, label: d.akun_nama ?? d.akun_kode as string, code: d.akun_kode as string }))
        if (saved.length > 0) {
          setAkunOpts((prev) => {
            const seen = new Set(prev.map((o) => o.value))
            const merged = [...prev]
            for (const o of saved) { if (!seen.has(o.value)) { seen.add(o.value); merged.push(o) } }
            return merged
          })
        }
      }
    } catch {
      toast.error('Gagal memuat Posting Setup.')
    } finally {
      setDetailsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchDetails(selectedGroupId)
    setActiveSection('SalesOrder')
  }, [selectedGroupId, fetchDetails])

  // Sinkron buffer akun tiap kali detail atau section aktif berubah.
  //
  // Buffer di-set dari `details` (data server) dan menjadi SATU-SATUNYA sumber
  // nilai yang dikirim saat Simpan — sedangkan yang TERLIHAT di layar berasal
  // dari SelectSearch, yang punya latch `sticky` untuk mempertahankan label
  // walau option-nya lenyap dari daftar. Dua hal itu bisa berbeda, dan di situ
  // bug-nya: begitu buffer ter-reset ke '' sementara sticky masih memajang nama
  // akun, field TAMPAK terisi padahal yang tersimpan NULL — persis kasus
  // "Kategori Medis: Production/FINISHED_GOODS belum diisi" walau layar
  // menunjukkan akunnya sudah dipilih.
  //
  // Karena itu resync hanya dilakukan saat benar-benar berpindah konteks
  // (ganti group / ganti section) atau saat data server memang baru dimuat —
  // BUKAN pada tiap perubahan `details`. Pilihan user yang belum disimpan tidak
  // boleh ditimpa diam-diam.
  const syncKey = `${selectedGroupId ?? ''}|${activeSection}|${detailsVersion}`
  const syncedKeyRef = useRef<string>('')
  useEffect(() => {
    if (syncedKeyRef.current === syncKey) return
    syncedKeyRef.current = syncKey
    const buf: Record<string, string> = {}
    for (const t of ACCOUNT_TYPES[activeSection]) {
      const found = details.find((d) => d.section === activeSection && d.account_type === t.key)
      buf[t.key] = found?.akun_kode ?? ''
    }
    setAkunBuffer(buf)
  }, [syncKey, details, activeSection])

  // ── Group CRUD ────────────────────────────────────────────────────────────
  function openAddGroup() {
    setGroupForm(EMPTY_GROUP)
    setGroupFormOpen(true)
    searchKategori('')
  }

  function openEditGroup(row: GroupRow) {
    setGroupForm({ group_id: row.group_id, kategori_id: row.kategori_id, group_kode: row.group_kode, group_nama: row.group_nama, group_aktif: row.group_aktif })
    setGroupFormOpen(true)
    searchKategori('')
  }

  async function saveGroup() {
    if (!groupForm.kategori_id) { toast.error('Kategori wajib dipilih.'); return }
    if (!groupForm.group_kode.trim()) { toast.error('Kode item posting group wajib diisi.'); return }
    if (!groupForm.group_nama.trim()) { toast.error('Nama item posting group wajib diisi.'); return }
    setGroupSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; group_id?: number }>(API.itemPostingGroupSave, {
        method: 'POST',
        body: toFormBody(groupForm),
      })
      if (r.success) {
        toast.success(r.message)
        setGroupFormOpen(false)
        await fetchGroups(groupSearch)
        if (r.group_id) setSelectedGroupId(String(r.group_id))
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menyimpan item posting group.')
    } finally {
      setGroupSaving(false)
    }
  }

  async function deleteGroup() {
    if (!selectedGroupId) return
    setDeletingGroup(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.itemPostingGroupDelete, {
        method: 'POST',
        body: toFormBody({ ids: JSON.stringify([selectedGroupId]) }),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedGroupId(null)
        fetchGroups(groupSearch)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menghapus item posting group.')
    } finally {
      setDeletingGroup(false)
      setDeleteGroupConfirm(false)
    }
  }

  // ── Posting Setup grid (bulk save per section) ───────────────────────────
  async function saveSection() {
    if (!selectedGroupId) return
    setSavingSection(true)
    try {
      const rows = ACCOUNT_TYPES[activeSection].map((t) => ({ account_type: t.key, akun_kode: akunBuffer[t.key] ?? '' }))
      const r = await apiFetch<{ success: boolean; message: string }>(API.itemPostingGroupDetailSaveBulk, {
        method: 'POST',
        body: toFormBody({ group_id: selectedGroupId, section: activeSection, rows: JSON.stringify(rows) }),
      })
      if (r.success) {
        toast.success(r.message)
        await fetchDetails(selectedGroupId)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menyimpan Posting Setup.')
    } finally {
      setSavingSection(false)
    }
  }

  return (
    <div className="h-full flex flex-col min-w-0">
      <h2 className="text-[17px] font-bold text-gray-900">Item Posting Groups</h2>
      <p className="text-[13px] text-gray-500 mb-4">
        Pemetaan akun per kategori untuk Section Sales Order, Purchase Order, Inventory, dan Production — pola AX/D365.{' '}
        Revenue &amp; Discount (Sales Order) dikonfigurasi di halaman terpisah{' '}
        <button type="button" onClick={() => navigate('/inventory/posting')} className="text-brand-600 hover:underline">Posting</button>.
      </p>

      <div className="flex-1 min-h-0 flex gap-3">
        {/* ── Left: Group list ─────────────────────────────────────────────── */}
        <div className="w-[260px] flex-shrink-0 flex flex-col border border-gray-200 rounded-lg bg-white overflow-hidden">
          <Toolbar className="border-gray-200 !rounded-none">
            {canCreate && (
              <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAddGroup} style={{ zoom: '90%' }}>
                New
              </Button>
            )}
            <ToolbarGhostButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />} onClick={() => fetchGroups(groupSearch)} />
          </Toolbar>
          <div className="px-2 py-1.5 border-b border-gray-100">
            <ToolbarSearch
              value={groupSearch}
              onChange={(e) => setGroupSearch(e.target.value)}
              placeholder="Filter..."
              className="w-full"
            />
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin">
            {groupsLoading && <p className="px-3 py-3 text-xs text-gray-400">Memuat...</p>}
            {!groupsLoading && groups.length === 0 && (
              <p className="px-3 py-3 text-xs text-gray-400">Belum ada item posting group.</p>
            )}
            {groups.map((g) => (
              <button
                key={g.group_id}
                type="button"
                onClick={() => setSelectedGroupId(g.group_id)}
                onDoubleClick={() => openEditGroup(g)}
                className={cn(
                  'w-full text-left px-3 py-2 border-b border-gray-50 transition-colors',
                  selectedGroupId === g.group_id ? 'bg-brand-50' : 'hover:bg-gray-50',
                )}
              >
                <div className="flex items-center gap-2">
                  <span className={cn('font-mono font-semibold text-sm', selectedGroupId === g.group_id ? 'text-brand-700' : 'text-gray-800')}>
                    {g.group_kode}
                  </span>
                  {g.group_aktif !== 'Aktif' && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-500">Tidak Aktif</span>
                  )}
                </div>
                <p className="text-xs text-gray-500 truncate">{g.group_nama}</p>
                {g.kategori_nama && <p className="text-[11px] text-gray-400 truncate">Kategori: {g.kategori_nama}</p>}
              </button>
            ))}
          </div>
        </div>

        {/* ── Right: Section tabs + Posting Setup grid ─────────────────────── */}
        <div className="flex-1 min-w-0 flex flex-col border border-gray-200 rounded-lg bg-white overflow-hidden">
          {!selectedGroup ? (
            <div className="flex-1 flex items-center justify-center text-sm text-gray-400">
              Pilih atau buat item posting group di sebelah kiri.
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-400">Item posting group</p>
                  <p className="font-mono font-semibold text-gray-800">{selectedGroup.group_kode}</p>
                </div>
                <div className="flex items-center gap-2">
                  {canUpdate && (
                    <Button size="sm" variant="outline" onClick={() => openEditGroup(selectedGroup)} style={{ zoom: '90%' }}>
                      Edit Group
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      size="sm"
                      variant="outline-danger"
                      icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      onClick={() => setDeleteGroupConfirm(true)}
                      style={{ zoom: '90%' }}
                    >
                      Hapus Group
                    </Button>
                  )}
                </div>
              </div>

              {/* Section tab strip */}
              <div className="px-4 pt-2 border-b border-gray-200 flex gap-1">
                {SECTIONS.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setActiveSection(s.key)}
                    className={cn(
                      'px-3 py-1.5 text-sm font-medium rounded-t-md border-b-2 -mb-px transition-colors',
                      activeSection === s.key
                        ? 'border-brand-600 text-brand-700 bg-brand-50/50'
                        : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50',
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {/* Account type grid utk section aktif */}
              <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin p-4">
                {detailsLoading ? (
                  <p className="text-xs text-gray-400">Memuat...</p>
                ) : (
                  <div className="max-w-2xl flex flex-col gap-2">
                    {ACCOUNT_TYPES[activeSection].map((t) => (
                      <div key={t.key} className="grid grid-cols-[1fr_280px] items-center gap-3">
                        <label className="text-sm text-gray-700">{t.label}</label>
                        <SelectSearch
                          value={akunBuffer[t.key] ?? ''}
                          onChange={(v) => setAkunBuffer((b) => ({ ...b, [t.key]: v }))}
                          options={akunOpts}
                          onSearch={searchAkun}
                          placeholder="— Kosong —"
                          searchPlaceholder="Cari akun..."
                        />
                      </div>
                    ))}

                    {canUpdate && (
                      <div className="flex justify-end pt-3">
                        <Button variant="primary" size="sm" onClick={saveSection} disabled={savingSection}>
                          {savingSection ? 'Menyimpan...' : `Simpan ${SECTIONS.find((s) => s.key === activeSection)?.label}`}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Add / Edit group — lightweight inline panel, no full modal needed */}
      {groupFormOpen && (
        <>
          <div className="fixed inset-0 z-[99998] bg-black/30" onMouseDown={() => setGroupFormOpen(false)} />
          <div className="fixed z-[99999] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[420px] bg-white rounded-lg shadow-theme-lg border border-gray-200">
            <div className="px-5 py-3 border-b border-gray-100">
              <h3 className="font-semibold text-gray-800">{groupForm.group_id ? 'Edit Item Posting Group' : 'New Item Posting Group'}</h3>
            </div>
            <div className="px-5 py-4 flex flex-col gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Kategori <span className="text-red-500">*</span>
                </label>
                <SelectSearch
                  value={groupForm.kategori_id}
                  onChange={(v) => setGroupForm((f) => ({ ...f, kategori_id: v }))}
                  options={kategoriOpts}
                  onSearch={searchKategori}
                  placeholder="— Pilih Kategori —"
                  searchPlaceholder="Cari kategori..."
                  disabled={!!groupForm.group_id}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Kode <span className="text-red-500">*</span>
                </label>
                <Input
                  value={groupForm.group_kode}
                  onChange={(e) => setGroupForm((f) => ({ ...f, group_kode: e.target.value.toUpperCase() }))}
                  placeholder="mis. SUPMAT"
                  className="font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Nama <span className="text-red-500">*</span>
                </label>
                <Input
                  value={groupForm.group_nama}
                  onChange={(e) => setGroupForm((f) => ({ ...f, group_nama: e.target.value }))}
                  placeholder="mis. Bahan pendukung perawatan"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Status</label>
                <SmallSelect
                  value={groupForm.group_aktif}
                  onChange={(v) => setGroupForm((f) => ({ ...f, group_aktif: v }))}
                  options={[{ value: 'Aktif', label: 'Aktif' }, { value: 'Tidak Aktif', label: 'Tidak Aktif' }]}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-100">
              <Button variant="ghost" size="sm" onClick={() => setGroupFormOpen(false)} disabled={groupSaving}>
                Batal
              </Button>
              <Button variant="primary" size="sm" onClick={saveGroup} disabled={groupSaving}>
                {groupSaving ? 'Menyimpan...' : 'Simpan'}
              </Button>
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={deleteGroupConfirm}
        onClose={() => setDeleteGroupConfirm(false)}
        onConfirm={deleteGroup}
        title="Hapus Item Posting Group"
        message={`Yakin ingin menghapus item posting group "${selectedGroup?.group_kode ?? ''}" beserta seluruh Posting Setup-nya? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deletingGroup}
      />
    </div>
  )
}
