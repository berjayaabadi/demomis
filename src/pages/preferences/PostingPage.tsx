import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { Toolbar, ToolbarSearch } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { SmallSelect, type SmallSelectOption } from '@/components/ui/small-select'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { cn } from '@/lib/utils'
import { usePermissions } from '@/context/PermissionContext'

// ─── PostingPage ────────────────────────────────────────────────────────────
// Pola AX D365 "Posting" screen SUNGGUHAN: radio sidebar kiri (posting type)
// + SATU grid kanan, tiap baris py Item relation DAN Account relation
// SEKALIGUS (bukan 2 grid terpisah — itu desain sesi sebelumnya, sudah
// diganti). 1 baris = 1 kombinasi (Item relation × Account relation) → 1 akun.
//
// Item relation: Table (produk/perawatan/paket spesifik) / Group (kategori).
// Account relation: Table (1 customer) / Group (cust_relationship) / All (fallback).
//
// Resolusi saat posting POS (Pos.php coaByKategori() →
// ItemPostingGroupTrait::resolvePostingOverride()): Item Table+Account Table
// → Item Table+Account Group → Item Table+Account All → Item Group+Account
// Table → Item Group+Account Group → Item Group+Account All — baris paling
// spesifik yg cocok menang.
const MENU_LINK = 'inventory/posting'

type AccountType = 'REVENUE' | 'DISCOUNT'
type ItemRelation = 'Table' | 'Group'
type AccountCode = 'Table' | 'Group' | 'All'

const ACCOUNT_TYPE_OPTS: { key: AccountType; label: string }[] = [
  { key: 'REVENUE',  label: 'Revenue' },
  { key: 'DISCOUNT', label: 'Discount' },
]

const ITEM_RELATION_OPTS: SmallSelectOption[] = [
  { value: 'Table', label: 'Table' },
  { value: 'Group', label: 'Group' },
]
const ACCOUNT_CODE_OPTS: SmallSelectOption[] = [
  { value: 'Table', label: 'Table' },
  { value: 'Group', label: 'Group' },
  { value: 'All',   label: 'All' },
]
const CUST_RELATIONSHIP_OPTS: SmallSelectOption[] = [
  { value: 'Customer', label: 'Customer' },
  { value: 'Grooming', label: 'Grooming' },
  { value: 'Karyawan', label: 'Karyawan' },
]

interface GridRow {
  override_id:        number | null
  item_relation:      ItemRelation
  item_type:          'Produk' | 'Treatment' | 'Paket' | null
  item_ref_id:         number | null
  kategori_id:          number | null
  item_code:             string
  kategori_nama:          string | null
  kategori_jenis:          string | null
  account_code:             AccountCode
  cust_id:                   number | null
  cust_relationship:           string | null
  account_relation:             string
  akun_kode:                     string | null
  akun_nama:                      string | null
}

/** Form kosong utk baris baru ("+ Add") — nilai default paling umum (Group × All). */
function emptyForm(): EditForm {
  return {
    override_id: null,
    item_relation: 'Group', item_type: '', item_ref_id: null, item_value: '',
    kategori_id: null, kategori_value: '',
    account_code: 'All', cust_id: null, cust_value: '', cust_relationship: 'Customer',
    akun_kode: '',
  }
}

interface EditForm {
  override_id:      number | null
  item_relation:    ItemRelation
  item_type:        string
  item_ref_id:       number | null
  item_value:         string   // SelectSearch value = "Type:id"
  kategori_id:          number | null
  kategori_value:         string
  account_code:             AccountCode
  cust_id:                   number | null
  cust_value:                  string
  cust_relationship:            string
  akun_kode:                     string
}

function rowKeyOf(r: GridRow): string {
  return r.override_id !== null ? `O:${r.override_id}` : `SYN:${r.kategori_id}`
}
function formFromRow(r: GridRow): EditForm {
  return {
    override_id: r.override_id,
    item_relation: r.item_relation,
    item_type: r.item_type ?? '',
    item_ref_id: r.item_ref_id,
    item_value: r.item_type && r.item_ref_id ? `${r.item_type}:${r.item_ref_id}` : '',
    kategori_id: r.kategori_id,
    kategori_value: r.kategori_id ? String(r.kategori_id) : '',
    account_code: r.account_code,
    cust_id: r.cust_id,
    cust_value: r.cust_id ? String(r.cust_id) : '',
    cust_relationship: r.cust_relationship ?? 'Customer',
    akun_kode: r.akun_kode ?? '',
  }
}

export default function PostingPage() {
  const { canDo } = usePermissions()
  const canCreate = canDo(MENU_LINK, 'C')
  const canUpdate = canDo(MENU_LINK, 'U')
  const canDelete = canDo(MENU_LINK, 'D')

  const [accountType, setAccountType] = useState<AccountType>('REVENUE')
  const [rows, setRows]         = useState<GridRow[]>([])
  const [loading, setLoading]   = useState(false)
  const [search, setSearch]     = useState('')

  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [form, setForm]               = useState<EditForm | null>(null)
  const [saving, setSaving]           = useState(false)

  const [akunOpts, setAkunOpts]           = useState<SelectSearchOption[]>([])
  const [itemOpts, setItemOpts]           = useState<SelectSearchOption[]>([])
  const [kategoriOpts, setKategoriOpts]   = useState<SelectSearchOption[]>([])
  const [custOpts, setCustOpts]           = useState<SelectSearchOption[]>([])

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleting, setDeleting]           = useState(false)

  const selectedRow = rows.find((r) => rowKeyOf(r) === selectedKey) ?? null

  const fetchGrid = useCallback(async (type: AccountType) => {
    setLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; results: GridRow[]; message?: string }>(
        `${API.itemPostingGroupRevenueDiscountGrid}?account_type=${type}`,
      )
      if (r.success) setRows(r.results ?? [])
      else toast.error(r.message ?? 'Gagal memuat data Posting.')
    } catch {
      toast.error('Gagal memuat data Posting.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchGrid(accountType)
    setSelectedKey(null); setForm(null)
  }, [accountType, fetchGrid])

  async function searchAkun(query: string) {
    try {
      const r = await apiFetch<{ success: boolean; results: { value: string; label: string; akun_kode: string }[] }>(
        `${API.itemPostingGroupAkunSearch}?query=${encodeURIComponent(query)}`,
      )
      if (r.success) setAkunOpts(r.results.map((a) => ({ value: a.value, label: a.label, code: a.akun_kode })))
    } catch { /* ignore */ }
  }
  async function searchItem(query: string) {
    try {
      const r = await apiFetch<{ success: boolean; results: { value: string; label: string; item_type: string; item_ref_id: number; kategori_nama: string | null }[] }>(
        `${API.itemPostingGroupItemSearch}?query=${encodeURIComponent(query)}`,
      )
      if (r.success) setItemOpts(r.results.map((i) => ({ value: i.value, label: i.label, sublabel: i.kategori_nama ?? undefined })))
    } catch { /* ignore */ }
  }
  async function searchKategori(query: string) {
    try {
      const r = await apiFetch<{ success: boolean; results: { value: string; label: string }[] }>(
        `${API.itemPostingGroupKategoriPickerSearch}?query=${encodeURIComponent(query)}`,
      )
      if (r.success) setKategoriOpts(r.results.map((k) => ({ value: k.value, label: k.label })))
    } catch { /* ignore */ }
  }
  async function searchCustomer(query: string) {
    try {
      const r = await apiFetch<{ success: boolean; results: { value: string; label: string }[] }>(
        `${API.itemPostingGroupCustomerSearch}?query=${encodeURIComponent(query)}`,
      )
      if (r.success) setCustOpts(r.results.map((c) => ({ value: c.value, label: c.label })))
    } catch { /* ignore */ }
  }
  useEffect(() => { searchAkun(''); searchItem(''); searchKategori(''); searchCustomer('') }, [])

  function selectRow(row: GridRow) {
    setSelectedKey(rowKeyOf(row))
    setForm(formFromRow(row))
    // akunOpts di-load sekali saat mount (20 akun teratas, urut akun_kode ASC)
    // — kalau akun tersimpan baris ini berada di luar 20 itu (mis. 4000201
    // sementara 205 akun lain lebih kecil alfabetisnya), SelectSearch tidak
    // menemukan value itu di options & trigger-nya tampil placeholder kosong
    // padahal data SUDAH tersimpan. sticky-nya sendiri belum bisa menolong
    // krn baru terpasang SETELAH value itu pernah match di options minimal
    // sekali. Re-search pakai kode akun row ini memastikan ia selalu ada di
    // options begitu form dibuka.
    if (row.akun_kode) searchAkun(row.akun_kode)
  }

  function openAddRow() {
    setSelectedKey(null)
    setForm(emptyForm())
  }

  async function saveForm() {
    if (!form) return
    if (form.item_relation === 'Table' && !form.item_value) { toast.error('Pilih item (Item relation: Table).'); return }
    if (form.item_relation === 'Group' && !form.kategori_value) { toast.error('Pilih kategori (Item relation: Group).'); return }
    if (form.account_code === 'Table' && !form.cust_value) { toast.error('Pilih customer (Account code: Table).'); return }
    if (form.account_code === 'Group' && !form.cust_relationship) { toast.error('Pilih customer relationship (Account code: Group).'); return }

    setSaving(true)
    try {
      const body: Record<string, string> = {
        override_id: form.override_id !== null ? String(form.override_id) : '',
        item_relation: form.item_relation,
        account_code: form.account_code,
        account_type: accountType,
        akun_kode: form.akun_kode,
      }
      if (form.item_relation === 'Table') { body.item_type = form.item_type; body.item_ref_id = String(form.item_ref_id ?? '') }
      else { body.kategori_id = form.kategori_value }
      if (form.account_code === 'Table') body.cust_id = form.cust_value
      if (form.account_code === 'Group') body.cust_relationship = form.cust_relationship

      const r = await apiFetch<{ success: boolean; message: string }>(API.itemPostingGroupRevenueDiscountSave, {
        method: 'POST', body: toFormBody(body),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedKey(null); setForm(null)
        await fetchGrid(accountType)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menyimpan Posting.')
    } finally {
      setSaving(false)
    }
  }

  async function deleteRow() {
    if (!selectedRow?.override_id) return
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.itemPostingGroupRevenueDiscountDelete, {
        method: 'POST', body: toFormBody({ override_id: String(selectedRow.override_id) }),
      })
      if (r.success) {
        toast.success(r.message)
        setSelectedKey(null); setForm(null)
        await fetchGrid(accountType)
      } else {
        toast.error(r.message)
      }
    } catch {
      toast.error('Gagal menghapus baris Posting.')
    } finally {
      setDeleting(false)
      setDeleteConfirm(false)
    }
  }

  const filteredRows = rows.filter((r) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return r.item_code.toLowerCase().includes(q)
      || (r.kategori_nama ?? '').toLowerCase().includes(q)
      || r.account_relation.toLowerCase().includes(q)
  })

  return (
    <div className="h-full flex flex-col min-w-0">
      <h2 className="text-[17px] font-bold text-gray-900">Posting</h2>
      <p className="text-[13px] text-gray-500 mb-4">
        Pemetaan akun Revenue &amp; Discount (Sales Order) — pola AX/D365. Tiap baris = kombinasi{' '}
        <strong>Item relation</strong> (item yang dijual) × <strong>Account relation</strong> (customer yang membeli) → 1 akun.
        Urutan resolusi: Item Table → Item Group → Account Table → Account Group → Account All (dalam tiap tingkat Item).
      </p>

      <div className="flex-1 min-h-0 flex gap-3">
        {/* ── Left: posting type radio sidebar ─────────────────────────────── */}
        <div className="w-[220px] flex-shrink-0 flex flex-col border border-gray-200 rounded-lg bg-white overflow-hidden">
          <div className="px-3 py-2 border-b border-gray-100 text-xs font-semibold text-gray-500 uppercase tracking-wide">
            Sales order
          </div>
          <div className="flex-1 overflow-y-auto scrollbar-thin py-1">
            {ACCOUNT_TYPE_OPTS.map((o) => (
              <label
                key={o.key}
                className={cn(
                  'flex items-center gap-2 px-3 py-2 cursor-pointer text-[13px]',
                  accountType === o.key ? 'text-brand-700 font-medium bg-brand-50' : 'text-gray-700 hover:bg-gray-50',
                )}
              >
                <input
                  type="radio"
                  name="posting-account-type"
                  checked={accountType === o.key}
                  onChange={() => setAccountType(o.key)}
                />
                {o.label}
              </label>
            ))}
          </div>
        </div>

        {/* ── Right: single combined grid + edit panel ──────────────────────── */}
        <div className="flex-1 min-w-0 flex flex-col border border-gray-200 rounded-lg bg-white overflow-hidden">
          <Toolbar className="border-gray-200 !rounded-none">
            {canCreate && (
              <Button size="sm" icon={<Plus className="w-3.5 h-3.5" strokeWidth={2.5} />} onClick={openAddRow} style={{ zoom: '90%' }}>
                Add
              </Button>
            )}
            <div className="flex-1" />
            <ToolbarSearch value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari item / kategori / customer..." />
          </Toolbar>

          <div className="flex-1 min-h-0 flex">
            <div className="flex-1 min-w-0 overflow-y-auto scrollbar-thin">
              {loading && <p className="px-3 py-3 text-xs text-gray-400">Memuat...</p>}
              {!loading && filteredRows.length === 0 && (
                <p className="px-3 py-3 text-xs text-gray-400">Belum ada data.</p>
              )}
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-gray-50 text-gray-500">
                  <tr>
                    <th className="text-left font-medium px-3 py-1.5 border-b border-gray-100">Item code</th>
                    <th className="text-left font-medium px-3 py-1.5 border-b border-gray-100">Item relation</th>
                    <th className="text-left font-medium px-3 py-1.5 border-b border-gray-100">Category relation</th>
                    <th className="text-left font-medium px-3 py-1.5 border-b border-gray-100">Account code</th>
                    <th className="text-left font-medium px-3 py-1.5 border-b border-gray-100">Account relation</th>
                    <th className="text-left font-medium px-3 py-1.5 border-b border-gray-100">Main account</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const key = rowKeyOf(row)
                    return (
                      <tr
                        key={key}
                        onClick={() => selectRow(row)}
                        className={cn(
                          'cursor-pointer border-b border-gray-50',
                          selectedKey === key ? 'bg-brand-50' : 'hover:bg-gray-50',
                        )}
                      >
                        <td className="px-3 py-1.5 text-gray-800 font-mono">{row.item_code}</td>
                        <td className="px-3 py-1.5">
                          <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium',
                            row.item_relation === 'Table' ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700')}>
                            {row.item_relation}
                          </span>
                        </td>
                        <td className="px-3 py-1.5 text-gray-600">{row.kategori_nama ?? '—'}</td>
                        <td className="px-3 py-1.5">
                          <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium',
                            row.account_code === 'Table' ? 'bg-amber-50 text-amber-700'
                              : row.account_code === 'Group' ? 'bg-blue-50 text-blue-700'
                              : 'bg-gray-100 text-gray-600')}>
                            {row.account_code}
                          </span>
                        </td>
                        <td className="px-3 py-1.5 text-gray-600">{row.account_relation}</td>
                        <td className="px-3 py-1.5 font-mono text-gray-700">{row.akun_kode ?? <span className="text-gray-300 font-sans">Belum diisi</span>}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Edit panel */}
            <div className="w-[340px] flex-shrink-0 border-l border-gray-200 p-4 overflow-y-auto scrollbar-thin">
              {!form ? (
                <p className="text-sm text-gray-400">Pilih baris di kiri untuk mengubahnya, atau tekan + Add utk baris baru.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Item relation</label>
                    <SmallSelect
                      value={form.item_relation}
                      onChange={(v) => setForm((f) => f && { ...f, item_relation: v as ItemRelation, item_value: '', item_type: '', item_ref_id: null, kategori_value: '', kategori_id: null })}
                      options={ITEM_RELATION_OPTS}
                    />
                  </div>
                  {form.item_relation === 'Table' ? (
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Item</label>
                      <SelectSearch
                        value={form.item_value}
                        onChange={(v) => {
                          const [t, id] = v.split(':')
                          setForm((f) => f && { ...f, item_value: v, item_type: t ?? '', item_ref_id: id ? Number(id) : null })
                        }}
                        options={itemOpts}
                        onSearch={searchItem}
                        placeholder="— Pilih Item —"
                        searchPlaceholder="Cari produk / perawatan / paket..."
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Kategori</label>
                      <SelectSearch
                        value={form.kategori_value}
                        onChange={(v) => setForm((f) => f && { ...f, kategori_value: v, kategori_id: v ? Number(v) : null })}
                        options={kategoriOpts}
                        onSearch={searchKategori}
                        placeholder="— Pilih Kategori —"
                        searchPlaceholder="Cari kategori..."
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Account code</label>
                    <SmallSelect
                      value={form.account_code}
                      onChange={(v) => setForm((f) => f && { ...f, account_code: v as AccountCode, cust_value: '', cust_id: null })}
                      options={ACCOUNT_CODE_OPTS}
                    />
                  </div>
                  {form.account_code === 'Table' && (
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Customer</label>
                      <SelectSearch
                        value={form.cust_value}
                        onChange={(v) => setForm((f) => f && { ...f, cust_value: v, cust_id: v ? Number(v) : null })}
                        options={custOpts}
                        onSearch={searchCustomer}
                        placeholder="— Pilih Customer —"
                        searchPlaceholder="Cari customer..."
                      />
                    </div>
                  )}
                  {form.account_code === 'Group' && (
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Customer relationship</label>
                      <SmallSelect
                        value={form.cust_relationship}
                        onChange={(v) => setForm((f) => f && { ...f, cust_relationship: v })}
                        options={CUST_RELATIONSHIP_OPTS}
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Main account</label>
                    <SelectSearch
                      value={form.akun_kode}
                      onChange={(v) => setForm((f) => f && { ...f, akun_kode: v })}
                      options={akunOpts}
                      onSearch={searchAkun}
                      placeholder="— Pilih Akun —"
                      searchPlaceholder="Cari akun..."
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    {form.override_id !== null && canDelete && (
                      <Button variant="outline-danger" size="sm" icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
                        onClick={() => setDeleteConfirm(true)} disabled={saving}>
                        Hapus
                      </Button>
                    )}
                    <div className="flex-1" />
                    <Button variant="ghost" size="sm" onClick={() => { setSelectedKey(null); setForm(null) }} disabled={saving}>
                      Batal
                    </Button>
                    {(form.override_id !== null ? canUpdate : canCreate) && (
                      <Button variant="primary" size="sm" onClick={saveForm} disabled={saving}>
                        {saving ? 'Menyimpan...' : 'Simpan'}
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        onConfirm={deleteRow}
        title="Hapus Baris Posting"
        message={`Yakin ingin menghapus baris "${selectedRow?.item_code ?? ''} × ${selectedRow?.account_relation ?? ''}"? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />
    </div>
  )
}
