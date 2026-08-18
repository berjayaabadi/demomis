import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { Check, ShieldCheck } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import { SmallSelect } from '@/components/ui/small-select'

// ─── Approval Workflow — template lintas modul ─────────────────────────────
// 1 baris = 1 kombinasi (cabang, modul). Tiap modul yang "berlangganan" (lihat
// ApprovalWorkflowConfig::AVAILABLE_MODULES di backend) punya approver utama +
// approver acknowledge (pengganti) sendiri per cabang, dan toggle aktif sendiri.
// Modul lain memakai baris ini dengan query (cabang, modul miliknya) — controller
// belum wired ke modul manapun; ini baru panel pengaturannya.

interface ModuleOption { value: string; label: string }

interface ConfigRow {
  awc_id:              string | null
  awc_cabang:           string
  cabang_nama:          string
  awc_modul:            string
  modul_label:          string
  awc_approver_utama:   string | null
  awc_approver_ack:     string | null
  awc_aktif:            'Y' | 'N'
  // Y = approver boleh menyetujui journal yang dia ajukan sendiri (cabang yang
  // approver-nya merangkap pembuat). Default N = wajib beda orang.
  awc_allow_self_approve: 'Y' | 'N'
  approver_utama_nama:  string | null
  approver_ack_nama:    string | null
}

export default function ApprovalWorkflowPanel() {
  const [modules, setModules]     = useState<ModuleOption[]>([])
  const [filterModul, setFilterModul] = useState('')
  const [rows, setRows]           = useState<ConfigRow[]>([])
  const [loading, setLoading]     = useState(false)
  const [savingKey, setSavingKey] = useState<string | null>(null)

  // Cache opsi user per baris yang sedang dicari (key = "cabang|modul|slot").
  const [userOpts, setUserOpts] = useState<Record<string, SelectSearchOption[]>>({})

  const rowKey = (r: ConfigRow) => `${r.awc_cabang}|${r.awc_modul}`

  const load = useCallback(() => {
    setLoading(true)
    apiFetch<{ success: boolean; results: ConfigRow[] }>(API.approvalWorkflowList, {
      method: 'POST', body: toFormBody(filterModul ? { modul: filterModul } : {}),
    })
      .then(r => { if (r.success) setRows(r.results ?? []) })
      .catch(() => toast.error('Gagal memuat konfigurasi approval.'))
      .finally(() => setLoading(false))
  }, [filterModul])

  useEffect(() => {
    apiFetch<{ success: boolean; results: ModuleOption[] }>(API.approvalWorkflowModules)
      .then(r => { if (r.success) setModules(r.results ?? []) })
      .catch(() => {})
  }, [])

  useEffect(() => { load() }, [load])

  // Semua user aktif (tidak difilter cabang) — BU (cabang akses) tiap user
  // ditampilkan sbg sublabel di dropdown supaya tetap kelihatan tanpa dibatasi.
  async function searchUsers(key: string, q: string) {
    if (!q.trim()) return
    try {
      const r = await apiFetch<{ success: boolean; results: { value: string; label: string; user_name: string; bu_list?: string[] }[] }>(
        `${API.approvalWorkflowUserSearch}?q=${encodeURIComponent(q)}`
      )
      if (r.success) {
        setUserOpts(prev => ({
          ...prev,
          [key]: (r.results ?? []).map(u => ({
            value: u.value,
            label: u.label,
            sublabel: `${u.user_name}${u.bu_list?.length ? ' · BU: ' + u.bu_list.join(', ') : ''}`,
          })),
        }))
      }
    } catch { /* diamkan — dropdown tetap pakai opsi lama */ }
  }

  function patchRow(key: string, patch: Partial<ConfigRow>) {
    setRows(prev => prev.map(r => (rowKey(r) === key ? { ...r, ...patch } : r)))
  }

  async function saveRow(r: ConfigRow) {
    const key = rowKey(r)
    if (r.awc_aktif === 'Y' && !r.awc_approver_utama) {
      toast.error('Approver Utama wajib diisi kalau workflow diaktifkan.')
      return
    }
    setSavingKey(key)
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(API.approvalWorkflowSave, {
        method: 'POST',
        body: toFormBody({
          cabang: r.awc_cabang,
          modul: r.awc_modul,
          aktif: r.awc_aktif,
          approver_utama: r.awc_approver_utama ?? '',
          approver_ack: r.awc_approver_ack ?? '',
          allow_self_approve: r.awc_allow_self_approve ?? 'N',
        }),
      })
      if (res.success) { toast.success(res.message); load() }
      else toast.error(res.message)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan.')
    } finally {
      setSavingKey(null)
    }
  }

  function userOptionsFor(key: string, currentId: string | null, currentNama: string | null): SelectSearchOption[] {
    const opts = userOpts[key] ?? []
    // Sertakan nilai terpilih saat ini walau belum ada di hasil pencarian,
    // supaya SelectSearch bisa menampilkan labelnya tanpa perlu dicari dulu.
    if (currentId && !opts.some(o => o.value === currentId)) {
      return [{ value: currentId, label: currentNama || `#${currentId}` }, ...opts]
    }
    return opts
  }

  return (
    <>
      <h2 className="text-[17px] font-bold text-gray-900 flex items-center gap-2">
        <ShieldCheck className="w-[18px] h-[18px] text-brand-500" /> Approval Workflow
      </h2>
      <p className="text-[13px] text-gray-500 mb-5">
        Template approval per cabang &amp; modul. Approver Acknowledge menggantikan Approver Utama kalau yang
        bersangkutan tidak tersedia. Modul hanya menerapkan gate ini kalau Aktif = Yes. Semua user aktif
        bisa dipilih sebagai approver — BU (cabang akses) tiap user ditampilkan di dropdown sebagai referensi.
        <br />
        <strong className="text-gray-600">Approve Sendiri</strong> default <em>No</em>: approver tidak boleh
        menyetujui journal yang dia ajukan sendiri. Set <em>Yes</em> hanya untuk cabang yang approver-nya
        memang merangkap sebagai pembuat — dengan begitu kontrol approval-nya menjadi formalitas.
      </p>

      <div className="mb-4 max-w-[280px]">
        <label className="block text-xs font-medium text-gray-600 mb-1">Filter Modul</label>
        <SmallSelect
          value={filterModul}
          onChange={setFilterModul}
          options={[{ value: '', label: '— Semua Modul —' }, ...modules]}
        />
      </div>

      {loading ? (
        <p className="text-[13px] text-gray-400 py-8">Memuat konfigurasi…</p>
      ) : rows.length === 0 ? (
        <p className="text-[13px] text-gray-400 py-8">Belum ada cabang/modul terdaftar.</p>
      ) : (
        <div className="border border-gray-200 rounded-lg overflow-hidden">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50/60 text-left">
                <th className="px-3 py-2 font-medium text-gray-600 w-[130px]">Cabang</th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[150px]">Modul</th>
                <th className="px-3 py-2 font-medium text-gray-600">Approver Utama</th>
                <th className="px-3 py-2 font-medium text-gray-600">Approver Acknowledge</th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[90px] text-center">Aktif</th>
                <th className="px-3 py-2 font-medium text-gray-600 w-[120px] text-center"
                  title="Yes = approver boleh menyetujui journal yang dia ajukan sendiri. Pakai hanya bila cabang ini memang hanya punya satu orang approver.">
                  Approve Sendiri
                </th>
                <th className="px-3 py-2 w-[80px]" />
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const key = rowKey(r)
                const keyUtama = `${key}|utama`
                const keyAck   = `${key}|ack`
                const dirty = savingKey === key
                return (
                  <tr key={key} className="border-b border-gray-100 last:border-b-0 align-middle">
                    <td className="px-3 py-2 text-gray-800">{r.cabang_nama}</td>
                    <td className="px-3 py-2 text-gray-600">{r.modul_label}</td>
                    <td className="px-2 py-1.5 min-w-[220px]">
                      <SelectSearch
                        value={r.awc_approver_utama ?? ''}
                        onChange={v => patchRow(key, { awc_approver_utama: v || null })}
                        onSearch={q => searchUsers(keyUtama, q)}
                        options={userOptionsFor(keyUtama, r.awc_approver_utama, r.approver_utama_nama)}
                        placeholder="— Pilih user —"
                        searchPlaceholder="Cari nama user..."
                      />
                    </td>
                    <td className="px-2 py-1.5 min-w-[220px]">
                      <SelectSearch
                        value={r.awc_approver_ack ?? ''}
                        onChange={v => patchRow(key, { awc_approver_ack: v || null })}
                        onSearch={q => searchUsers(keyAck, q)}
                        options={userOptionsFor(keyAck, r.awc_approver_ack, r.approver_ack_nama)}
                        placeholder="— Pilih user (opsional) —"
                        searchPlaceholder="Cari nama user..."
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <SmallSelect
                        value={r.awc_aktif}
                        onChange={v => patchRow(key, { awc_aktif: v === 'Y' ? 'Y' : 'N' })}
                        options={[{ value: 'N', label: 'No' }, { value: 'Y', label: 'Yes' }]}
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <SmallSelect
                        value={r.awc_allow_self_approve ?? 'N'}
                        onChange={v => patchRow(key, { awc_allow_self_approve: v === 'Y' ? 'Y' : 'N' })}
                        options={[{ value: 'N', label: 'No' }, { value: 'Y', label: 'Yes' }]}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => saveRow(r)} disabled={dirty}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-[12px] font-medium text-white bg-gray-800 hover:bg-black transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                        <Check className="w-3.5 h-3.5" /> {dirty ? '...' : 'Simpan'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
