import { useEffect, useState, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { SelectSearch } from '@/components/ui/select-search'
import { Field, FieldGroup, FormTextarea, iCls, lblCls, inputNorm } from '@/components/ui/form-field'
import { API, apiFetch, toFormBody, clientDatetime } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { ChevronDown, Search } from 'lucide-react'
import SavingOverlay from '@/components/ui/saving-overlay'
import { formatDate } from '@/lib/date'
import { titlesForGender, resolveTitleForGender, isTitleValidForGender } from '@/lib/personal-title'

interface Props {
  open: boolean
  onClose: () => void
  onSaved: (custNo?: string, burCustaccount?: string) => void
  custNo: string        // lead cust_no, e.g. "LTH-0012"
  cabangkode?: string
  appNumber?: string    // appointment to update after convert
  appCabang?: string
}

const IDENTITY_OPTIONS = ['KTP', 'Passport', 'SIM', 'KITAS']
const KELAMIN_OPTIONS  = ['Perempuan', 'Laki-laki']
const AGAMA_OPTIONS    = ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu', 'Lainnya']
const PENDIDIKAN_OPTIONS = ['SD', 'SMP', 'SMA', 'D1', 'D2', 'D3', 'S1', 'S2', 'S3']
const STATUS_NIKAH_OPTIONS = ['lainnya', 'single', 'menikah', 'cerai']
const HOBI_OPTIONS     = ['Fotografi', 'Travelling', 'Olahraga', 'Membaca', 'Memasak', 'Melukis', 'Menari', 'Lain-lain']
const STATUS_OPTIONS   = ['Aktif', 'Tidak Aktif']

interface LocationItem { id: string; name: string }

interface CustomerSearchRow {
  cust_id?: string
  cust_no: string
  cust_nama: string
  cust_hp: string
  cust_tgllahir?: string
  ccust_alamat?: string
}

interface LeadData {
  lead_id: string
  lead_nama: string
  lead_custhp: string
  lead_noidentitas: string
  lead_email: string
  lead_instagram: string
}

interface FormState {
  cust_titleField: string
  cust_relationField: string
  cust_namaField: string
  cust_panggilanField: string
  cbo_cust_identity_noField: string
  cust_identity_noField: string
  cust_foreignerField: boolean
  cust_kelaminField: string
  cust_tmptlahirField: string
  cust_tgllahirField: string
  cust_agamaField: string
  cust_pendidikanField: string
  cust_profesiField: string
  cust_statusnikahField: string
  cust_hobi2Field: string
  cust_negaraField: string
  ccust_propinsiField: string
  ccust_propinsi_id: string
  ccust_kotaField: string
  ccust_alamatField: string
  ccust_telprumahField: string
  ccust_hpField: string
  ccust_emailField: string
  ccust_instagramField: string
  cust_kodereferalField: string
  cust_referensi: string
  cust_referensinewField: string
  cust_keteranganField: string
  cust_aktifField: string
  tanpa_persetujuan: boolean
  screening_source: string
  screening_pernah_klinik_lain: string
  screening_klinik_mana: string
  screening_klinik_sejak: string
  screening_klinik_perawatan: string
  screening_pernah_miracle_lain: string
  screening_miracle_cabang: string
  screening_miracle_sejak: string
  screening_miracle_perawatan: string
  screening_kebutuhan_perawatan: string
  screening_created_by: string
}

const EMPTY: FormState = {
  cust_titleField: 'MRS.',
  cust_relationField: 'Customer',
  cust_namaField: '',
  cust_panggilanField: '',
  cbo_cust_identity_noField: 'KTP',
  cust_identity_noField: '',
  cust_foreignerField: false,
  cust_kelaminField: 'Perempuan',
  cust_tmptlahirField: '',
  cust_tgllahirField: '',
  cust_agamaField: '',
  cust_pendidikanField: '',
  cust_profesiField: '',
  cust_statusnikahField: 'lainnya',
  cust_hobi2Field: 'Lain-lain',
  cust_negaraField: '',
  ccust_propinsiField: '',
  ccust_propinsi_id: '',
  ccust_kotaField: '',
  ccust_alamatField: '',
  ccust_telprumahField: '',
  ccust_hpField: '',
  ccust_emailField: '',
  ccust_instagramField: '',
  cust_kodereferalField: '',
  cust_referensi: '',
  cust_referensinewField: '',
  cust_keteranganField: '',
  cust_aktifField: 'Aktif',
  tanpa_persetujuan: true,
  screening_source: '',
  screening_pernah_klinik_lain: 'Tidak',
  screening_klinik_mana: '',
  screening_klinik_sejak: '',
  screening_klinik_perawatan: '',
  screening_pernah_miracle_lain: 'Tidak',
  screening_miracle_cabang: '',
  screening_miracle_sejak: '',
  screening_miracle_perawatan: '',
  screening_kebutuhan_perawatan: '',
  screening_created_by: '',
}

function validate(f: FormState): Record<string, string> {
  const e: Record<string, string> = {}
  if (!f.cust_namaField.trim())        e.cust_namaField        = 'Nama lengkap wajib diisi'
  if (!f.ccust_hpField.trim())         e.ccust_hpField         = 'Mobile phone wajib diisi'
  if (!f.cust_identity_noField.trim()) e.cust_identity_noField = 'No. identitas wajib diisi'
  else if (f.cust_identity_noField.trim().length < 6) e.cust_identity_noField = 'Minimal 6 karakter'
  if (!f.cust_kelaminField.trim())     e.cust_kelaminField     = 'Jenis kelamin wajib dipilih'
  if (!f.cust_tgllahirField)           e.cust_tgllahirField    = 'Tgl lahir wajib diisi'
  if (!f.cust_statusnikahField)        e.cust_statusnikahField = 'Status pernikahan wajib diisi'
  if (!f.ccust_alamatField.trim())     e.ccust_alamatField     = 'Alamat wajib diisi'
  if (!f.ccust_kotaField.trim())       e.ccust_kotaField       = 'Kota wajib diisi'
  if (!f.ccust_propinsiField.trim())   e.ccust_propinsiField   = 'Propinsi wajib diisi'
  if (!f.cust_negaraField.trim())      e.cust_negaraField      = 'Negara wajib diisi'
  if (!f.screening_created_by.trim())  e.screening_created_by  = 'Nama staff wajib dipilih'
  if (!f.screening_source.trim())      e.screening_source      = 'Source wajib dipilih'
  if (!isTitleValidForGender(f.cust_titleField, f.cust_kelaminField)) {
    e.cust_titleField = 'Title tidak sesuai jenis kelamin'
  }
  return e
}

// ─── Customer Search Dropdown ─────────────────────────────────────────────────
interface CSDProps { value: string; display: string; onSelect: (id: string, label: string) => void }

function CustomerSearchDropdown({ value, display, onSelect }: CSDProps) {
  const [open, setOpen]       = useState(false)
  const [query, setQuery]     = useState('')
  const [results, setResults] = useState<CustomerSearchRow[]>([])
  const [loading, setLoading] = useState(false)
  const [page, setPage]       = useState(1)
  const [total, setTotal]     = useState(0)
  const [searched, setSearched] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const wrapRef  = useRef<HTMLDivElement>(null)
  const PAGE_SIZE = 5

  useEffect(() => {
    if (!open) return
    function onMd(e: MouseEvent) {
      if (wrapRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [open])

  async function doSearch(q: string, pg: number) {
    if (!q.trim()) { setResults([]); setTotal(0); return }
    setSearched(true)
    setLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; total: number; results: CustomerSearchRow[] }>(API.customerListAll, {
        method: 'POST',
        body: toFormBody({ query: q, start: String((pg - 1) * PAGE_SIZE), limit: String(PAGE_SIZE) }),
      })
      setResults(res.results ?? [])
      setTotal(res.total ?? 0)
    } catch { setResults([]) } finally { setLoading(false) }
  }

  function toggle() {
    if (open) { setOpen(false); return }
    setOpen(true); setQuery(''); setResults([]); setTotal(0); setPage(1); setSearched(false)
    setTimeout(() => inputRef.current?.focus(), 60)
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div ref={wrapRef} className="relative">
      <button type="button" onClick={toggle}
        className={`${inputNorm} flex items-center justify-between gap-2 text-left`}>
        <span className={value ? 'text-gray-800 truncate text-sm' : 'text-gray-400 text-sm'}>
          {display || 'Pilih atau cari member...'}
        </span>
        <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-[100] bg-white border border-[#E2E8F0] rounded-md shadow-xl flex flex-col overflow-hidden" style={{ maxHeight: 360 }}>
          <div className="flex gap-1.5 p-2 border-b border-gray-100 flex-shrink-0">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
              <input ref={inputRef} type="text" value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setPage(1); doSearch(query, 1) } }}
                placeholder="Ketik nama lalu Enter..."
                className="w-full h-8 pl-8 pr-2 border border-gray-200 rounded-md text-[12px] outline-none focus:border-brand-400" />
            </div>
            <button type="button" onClick={() => { setPage(1); doSearch(query, 1) }}
              className="h-8 px-3 bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-medium rounded-md transition-colors">Cari</button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-[12px] text-gray-400">
                <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />Mencari...
              </div>
            ) : results.length === 0 && searched ? (
              <p className="py-8 text-center text-[12px] text-gray-400">Tidak ada hasil untuk "{query}"</p>
            ) : results.length === 0 ? (
              <p className="py-8 text-center text-[12px] text-gray-400">Ketik kata kunci lalu tekan Enter</p>
            ) : results.map((r) => (
              <button key={r.cust_no} type="button"
                onClick={() => { onSelect(r.cust_id ?? r.cust_no, r.cust_nama); setOpen(false) }}
                className="w-full text-left px-3 py-2.5 hover:bg-blue-50 border-b border-gray-50 last:border-b-0 transition-colors">
                <p className="text-[12px] font-bold text-gray-800">{r.cust_no} : {r.cust_nama}</p>
                <p className="text-[11px] text-gray-500 mt-0.5">Tgl Lahir: {formatDate(r.cust_tgllahir)}</p>
                <p className="text-[11px] text-gray-500">Alamat: {r.ccust_alamat || '-'}</p>
                <p className="text-[11px] text-gray-500">[Phone: {r.cust_hp || '-'}]</p>
              </button>
            ))}
          </div>
          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between px-2.5 py-1.5 border-t border-gray-100 bg-gray-50 flex-shrink-0">
              <div className="flex items-center gap-0.5">
                {[
                  { lbl: '|◀', fn: () => { setPage(1); doSearch(query, 1) }, dis: page <= 1 },
                  { lbl: '◀',  fn: () => { const p = page-1; setPage(p); doSearch(query, p) }, dis: page <= 1 },
                  { lbl: '▶',  fn: () => { const p = page+1; setPage(p); doSearch(query, p) }, dis: page >= totalPages },
                  { lbl: '▶|', fn: () => { setPage(totalPages); doSearch(query, totalPages) }, dis: page >= totalPages },
                ].map((b) => (
                  <button key={b.lbl} type="button" onClick={b.fn} disabled={b.dis}
                    className="h-5 w-5 flex items-center justify-center text-[9px] border border-gray-300 bg-white rounded disabled:opacity-40 hover:bg-gray-100 transition-colors text-gray-600"
                  >{b.lbl}</button>
                ))}
                <span className="ml-1 text-[10px] text-gray-600">Hal {page}/{totalPages}</span>
              </div>
              <span className="text-[10px] text-gray-500">{total} hasil</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Main Component ────────────────────────────────────────────────────────────
export default function ConvertToCustomerModal({ open, onClose, onSaved, custNo, cabangkode, appNumber, appCabang }: Props) {
  const { user } = useAuth()
  const [form, setForm]       = useState<FormState>(EMPTY)
  const [errors, setErrors]   = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving]   = useState(false)
  const [savingMsg, setSavingMsg] = useState('')
  const [savingStatus, setSavingStatus] = useState<'saving' | 'success' | 'error'>('saving')
  const [leadData, setLeadData] = useState<LeadData | null>(null)
  const [loadingLead, setLoadingLead] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)

  const [countries, setCountries]         = useState<string[]>([])
  const [states, setStates]               = useState<LocationItem[]>([])
  const [cities, setCities]               = useState<string[]>([])
  const [sources, setSources]             = useState<string[]>([])
  const [staffOptions, setStaffOptions]   = useState<{ value: string; label: string }[]>([])
  const [loadingStates, setLoadingStates] = useState(false)
  const [loadingCities, setLoadingCities] = useState(false)

  const fetchCountries = useCallback((q: string) => {
    fetch('https://countriesnow.space/api/v0.1/countries')
      .then((r) => r.json())
      .then((res: { error: boolean; data: { country: string }[] }) => {
        if (res.error || !res.data) return
        let list = res.data.map((c) => c.country)
        if (q) {
          const lq = q.toLowerCase()
          list = list.filter((c) => c.toLowerCase().includes(lq))
        }
        const idx = list.findIndex((c) => c.toLowerCase() === 'indonesia')
        if (idx > 0) { list.splice(idx, 1); list.unshift('Indonesia') }
        else if (idx === -1 && !q) list.unshift('Indonesia')
        setCountries(list)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!open || !custNo) return
    setErrors({})
    setConfirming(false)
    setStates([])
    setCities([])

    // Fetch lead data to pre-fill
    setLoadingLead(true)
    apiFetch<{ success: boolean; results: LeadData[] }>(API.leadsGetByCustNo, {
      method: 'POST',
      body: toFormBody({ cust_no: custNo }),
    })
      .then((res) => {
        if (!res.success || !res.results?.length) return
        const d = res.results[0]
        setLeadData(d)
        setForm({
          ...EMPTY,
          cust_namaField:        d.lead_nama       || '',
          cust_identity_noField: d.lead_noidentitas || '',
          ccust_hpField:         d.lead_custhp      || '',
          ccust_emailField:      d.lead_email       || '',
          ccust_instagramField:  d.lead_instagram   || '',
        })
      })
      .catch(() => { setForm(EMPTY) })
      .finally(() => setLoadingLead(false))

    // Load default country list (Indonesia first)
    fetchCountries('')

    // Lead sources
    apiFetch<{ success: boolean; results: Array<{ value: string }> }>(API.getAppSource)
      .then((res) => { if (res.success) setSources(res.results.map((s) => s.value)) })
      .catch(() => {})

    // Staff list (group_id = 3, filtered by cabang)
    apiFetch<{ success: boolean; results: Array<{ user_name: string; user_nama: string }> }>(API.getUsersByGroup, {
      method: 'POST',
      body: toFormBody({ group_id: '3', cabang_kode: cabangkode ?? user?.user_cabang ?? '' }),
    })
      .then((res) => {
        if (res.success) setStaffOptions(res.results.map((u) => ({ value: u.user_name, label: u.user_nama })))
      })
      .catch(() => {})
  }, [open, custNo])

  const set = useCallback(<K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }))
    setErrors((e) => { const n = { ...e }; delete n[k as string]; return n })
  }, [])

  async function handleCountryChange(country: string) {
    setForm((f) => ({ ...f, cust_negaraField: country, ccust_propinsiField: '', ccust_propinsi_id: '', ccust_kotaField: '' }))
    setErrors((e) => { const n = { ...e }; delete n.cust_negaraField; return n })
    setStates([]); setCities([])
    if (!country) return
    setLoadingStates(true)
    try {
      if (country === 'Indonesia') {
        const res = await fetch('https://www.emsifa.com/api-wilayah-indonesia/api/provinces.json')
        const data: Array<{ id: string; name: string }> = await res.json()
        setStates(data.map((r) => ({ id: r.id, name: r.name })))
      } else {
        const res = await fetch('https://countriesnow.space/api/v0.1/countries/states', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ country }),
        })
        const json = await res.json()
        if (!json.error && json.data?.states) {
          setStates(json.data.states.map((s: { name: string }) => ({ id: '', name: s.name })))
        }
      }
    } catch { setStates([]) } finally { setLoadingStates(false) }
  }

  async function handleStateChange(id: string, name: string, country: string) {
    setForm((f) => ({ ...f, ccust_propinsiField: name, ccust_propinsi_id: id, ccust_kotaField: '' }))
    setErrors((e) => { const n = { ...e }; delete n.ccust_propinsiField; return n })
    setCities([])
    if (!name) return
    setLoadingCities(true)
    try {
      if (country === 'Indonesia') {
        const res = await fetch(`https://www.emsifa.com/api-wilayah-indonesia/api/regencies/${id}.json`)
        const data: Array<{ id: string; name: string }> = await res.json()
        setCities(data.map((r) => r.name))
      } else {
        const res = await fetch('https://countriesnow.space/api/v0.1/countries/state/cities', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ country, state: name }),
        })
        const json = await res.json()
        if (!json.error && Array.isArray(json.data)) {
          setCities(json.data as string[])
        }
      }
    } catch { setCities([]) } finally { setLoadingCities(false) }
  }

  function handleSimpan() {
    const errs = validate(form)
    if (Object.keys(errs).length > 0) {
      setErrors(errs)
      toast.error('Mohon lengkapi field yang wajib diisi')
      return
    }
    setConfirming(true)
  }

  async function handleConfirm() {
    setConfirming(false)
    setSaving(true)
    setSavingStatus('saving')
    setSavingMsg('Menyimpan data customer...')

    const payload: Record<string, string> = {
      cabangkode:               cabangkode ?? user?.user_cabang ?? '',
      cust_titleField:          form.cust_titleField,
      cust_relationField:       form.cust_relationField,
      cust_namaField:           form.cust_namaField,
      cust_panggilanField:      form.cust_panggilanField,
      cbo_cust_identity_noField: form.cbo_cust_identity_noField,
      cust_identity_noField:    form.cust_identity_noField,
      cust_foreignerField:      form.cust_foreignerField ? 'Y' : 'N',
      cust_kelaminField:        form.cust_kelaminField,
      cust_tmptlahirField:      form.cust_tmptlahirField,
      cust_tgllahirField:       form.cust_tgllahirField,
      cust_agamaField:          form.cust_agamaField,
      cust_pendidikanField:     form.cust_pendidikanField,
      cust_profesiField:        form.cust_profesiField,
      cust_statusnikahField:    form.cust_statusnikahField,
      cust_hobi2Field:          form.cust_hobi2Field,
      cust_negaraField:         form.cust_negaraField,
      ccust_propinsiField:      form.ccust_propinsiField,
      ccust_kotaField:          form.ccust_kotaField,
      ccust_alamatField:        form.ccust_alamatField,
      ccust_telprumahField:     form.ccust_telprumahField,
      ccust_hpField:            form.ccust_hpField,
      ccust_emailField:         form.ccust_emailField,
      ccust_instagramField:     form.ccust_instagramField,
      cust_kodereferalField:    form.cust_kodereferalField,
      cust_referensi:           form.cust_referensi,
      cust_referensinewField:   form.cust_referensinewField,
      cust_keteranganField:     form.cust_keteranganField,
      cust_aktifField:          form.cust_aktifField,
      tanpa_persetujuan:        form.tanpa_persetujuan ? '1' : '0',
      screening_source:                form.screening_source,
      screening_pernah_klinik_lain:    form.screening_pernah_klinik_lain,
      screening_klinik_mana:           form.screening_klinik_mana,
      screening_klinik_sejak:          form.screening_klinik_sejak,
      screening_klinik_perawatan:      form.screening_klinik_perawatan,
      screening_pernah_miracle_lain:   form.screening_pernah_miracle_lain,
      screening_miracle_cabang:        form.screening_miracle_cabang,
      screening_miracle_sejak:         form.screening_miracle_sejak,
      screening_miracle_perawatan:     form.screening_miracle_perawatan,
      screening_kebutuhan_perawatan:   form.screening_kebutuhan_perawatan,
      screening_created_by:            form.screening_created_by,
      user_cabang: user?.user_cabang ?? cabangkode ?? '',
      convert_from_lead:    '1',
      lead_custno:          custNo,
      convert_app_number:   appNumber ?? '',
      convert_app_cabang:   appCabang ?? '',
    }

    try {
      const fd = new FormData()
      Object.entries(payload).forEach(([k, v]) => fd.append(k, v))
      fd.append('client_datetime', clientDatetime())
      const fileEl = fileInputRef.current
      if (fileEl?.files?.[0]) fd.append('ccreate_persetujuan_file', fileEl.files[0])

      const res = await apiFetch<{ success: boolean; msg?: string; message?: string; cust_no?: string; bur_custaccount?: string }>(API.customerCreate, {
        method: 'POST',
        body: fd,
      })
      if (!res.success) throw new Error(res.msg ?? res.message ?? 'Gagal menyimpan data')

      if (leadData?.lead_id) {
        await apiFetch(API.leadsUpdateStatus, {
          method: 'POST',
          body: toFormBody({ lead_id: leadData.lead_id, lead_status: 'Converted', client_datetime: clientDatetime() }),
        }).catch(() => {})
      }

      setSavingStatus('success')
      setSavingMsg(`Customer ${form.cust_namaField} berhasil dikonversi${res.cust_no ? ` (${res.cust_no})` : ''}`)
      await new Promise((r) => setTimeout(r, 1500))
      setSaving(false)
      onSaved(res.cust_no, res.bur_custaccount)
      onClose()

      if (res.cust_no) {
        apiFetch<{ success: boolean; file?: string; msg?: string }>(API.generateScreeningPdf, {
          method: 'POST',
          body: toFormBody({ cust_no: res.cust_no }),
        }).then((r) => {
          if (r.success && r.file) {
            window.open(`${API.serveScreeningPdf}?file=${encodeURIComponent(r.file)}`, '_blank')
          } else {
            toast.error('PDF screening gagal dibuat: ' + (r.msg ?? 'unknown'))
          }
        }).catch(() => toast.error('PDF screening: tidak dapat terhubung ke server'))
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Tidak dapat terhubung ke server'
      setSavingStatus('error')
      setSavingMsg(msg)
      await new Promise((r) => setTimeout(r, 2000))
      setSaving(false)
    }
  }

  // Which fields are readonly (locked from lead data)
  const namaReadonly      = !!(leadData?.lead_nama?.trim())
  const noIdReadonly      = !!(leadData?.lead_noidentitas?.trim())
  const hpReadonly        = !!(leadData?.lead_custhp?.trim())
  const emailReadonly     = !!(leadData?.lead_email?.trim())
  const instagramReadonly = !!(leadData?.lead_instagram?.trim())

  const pernahKlinik  = form.screening_pernah_klinik_lain === 'Ya'
  const pernahMiracle = form.screening_pernah_miracle_lain === 'Ya'
  const hasCountry    = !!form.cust_negaraField
  const hasPropinsi   = !!form.ccust_propinsiField

  // Title list follows Jenis Kelamin: L → MR., P → MS./MRS.; DR./PROF. always available.
  const titleOpts    = titlesForGender(form.cust_kelaminField).map((v) => ({ value: v, label: v }))
  const relOpts      = [{ value: 'Customer', label: 'Customer' }, { value: 'Grooming', label: 'Grooming' }]
  const idOpts       = IDENTITY_OPTIONS.map((v) => ({ value: v, label: v }))
  const kelaminOpts  = KELAMIN_OPTIONS.map((v) => ({ value: v, label: v }))
  const statusNikOpts= STATUS_NIKAH_OPTIONS.map((v) => ({ value: v, label: v }))
  const agamaOpts    = AGAMA_OPTIONS.map((v) => ({ value: v, label: v }))
  const pendOpts     = PENDIDIKAN_OPTIONS.map((v) => ({ value: v, label: v }))
  const hobiOpts     = HOBI_OPTIONS.map((v) => ({ value: v, label: v }))
  const statusOpts   = STATUS_OPTIONS.map((v) => ({ value: v, label: v }))
  const countryOpts  = countries.map((v) => ({ value: v, label: v }))
  const stateOpts    = states.map((s) => ({ value: s.name, label: s.name }))
  const cityOpts     = cities.map((v) => ({ value: v, label: v }))
  const sourceOpts   = sources.map((v) => ({ value: v, label: v }))

  // Readonly input class
  const iRo = 'h-9 w-full rounded border border-gray-200 bg-gray-50 px-3 text-sm text-gray-700 outline-none cursor-not-allowed'

  return (
    <>
      <SavingOverlay open={saving} message={savingMsg} status={savingStatus} />
      <Modal
        open={open}
        onClose={saving ? () => {} : onClose}
        title="Convert to Customer"
        subtitle={custNo}
        width="min(78vw, 95vw)"
        centered
        zoom={0.9}
        maxHeight="108vh"
        footer={
          <div className="flex items-center gap-3">
            <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button variant="primary" loading={saving} onClick={handleSimpan} disabled={loadingLead}>Save and Close</Button>
          </div>
        }
      >
        {loadingLead ? (
          <div className="flex items-center justify-center py-16 text-sm text-gray-400 gap-2">
            <div className="w-5 h-5 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
            Memuat data leads...
          </div>
        ) : (
          <div className="px-4 sm:px-6 py-5 flex flex-col gap-5">
            {/* Info banner */}
            <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 border border-blue-200 rounded text-[12px] text-blue-700">
              <span className="font-semibold">Lead: {custNo}</span>
              <span className="text-blue-400">—</span>
              <span>Field yang diambil dari data leads bersifat <strong>read-only</strong>. Field lainnya wajib dilengkapi.</span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

              {/* ── LEFT ── */}
              <div className="flex flex-col gap-4">

                <FieldGroup title="Identitas" cols={2}>
                  <Field label="Relationship Type" required>
                    <Select value={form.cust_relationField} options={relOpts} onChange={(v) => set('cust_relationField', v)} />
                  </Field>
                  <Field label="Jenis Kelamin" required error={errors.cust_kelaminField}>
                    <Select
                      value={form.cust_kelaminField}
                      options={kelaminOpts}
                      onChange={(v) => setForm((f) => ({
                        ...f,
                        cust_kelaminField: v,
                        cust_titleField: resolveTitleForGender(f.cust_titleField, v),
                      }))}
                      error={errors.cust_kelaminField}
                    />
                  </Field>
                  <Field label="Personal Title" required error={errors.cust_titleField}>
                    <Select value={form.cust_titleField} options={titleOpts} onChange={(v) => set('cust_titleField', v)} error={errors.cust_titleField} />
                  </Field>
                  <div className="col-span-2">
                    <Field label="Nama Lengkap" required error={errors.cust_namaField}>
                      {namaReadonly ? (
                        <input value={form.cust_namaField} readOnly className={iRo} />
                      ) : (
                        <input value={form.cust_namaField} onChange={(e) => set('cust_namaField', e.target.value)} className={iCls(errors.cust_namaField)} placeholder="Nama lengkap customer" />
                      )}
                      <p className="mt-1 text-[10px] text-gray-400">*Tidak boleh mengandung tanda baca selain titik dan koma.</p>
                    </Field>
                  </div>
                  <Field label="Nama Panggilan">
                    <input value={form.cust_panggilanField} onChange={(e) => set('cust_panggilanField', e.target.value)} className={iCls()} placeholder="Nama panggilan" />
                  </Field>
                  <div className="col-span-2">
                    <Field label="No. Identitas" required error={errors.cust_identity_noField}>
                      <div className="flex gap-2">
                        <div className="w-[110px] flex-shrink-0">
                          <Select value={form.cbo_cust_identity_noField} options={idOpts} onChange={(v) => set('cbo_cust_identity_noField', v)} disabled={noIdReadonly} />
                        </div>
                        {noIdReadonly ? (
                          <input value={form.cust_identity_noField} readOnly className={`${iRo} flex-1`} />
                        ) : (
                          <input value={form.cust_identity_noField} onChange={(e) => set('cust_identity_noField', e.target.value)}
                            className={`${iCls(errors.cust_identity_noField)} flex-1`} placeholder="Min. 6 karakter" />
                        )}
                      </div>
                    </Field>
                  </div>
                </FieldGroup>

                <FieldGroup title="Alamat">
                  <Field label="Negara" required error={errors.cust_negaraField}>
                    <SelectSearch value={form.cust_negaraField} options={countryOpts} onChange={handleCountryChange}
                      onSearch={fetchCountries} error={errors.cust_negaraField} placeholder="-- Pilih Negara --" searchPlaceholder="Cari negara..." />
                  </Field>
                  <Field label="Propinsi / State" required error={errors.ccust_propinsiField}>
                    <SelectSearch value={form.ccust_propinsiField} options={stateOpts}
                      onChange={(v) => { const opt = states.find((s) => s.name === v); handleStateChange(opt?.id ?? '', v, form.cust_negaraField) }}
                      disabled={!hasCountry || loadingStates} error={errors.ccust_propinsiField}
                      placeholder={loadingStates ? 'Memuat...' : '-- Pilih Propinsi --'} searchPlaceholder="Cari propinsi..." />
                  </Field>
                  <Field label="Kota" required error={errors.ccust_kotaField}>
                    <SelectSearch value={form.ccust_kotaField} options={cityOpts}
                      onChange={(name) => { setForm((f) => ({ ...f, ccust_kotaField: name })); setErrors((e) => { const n = { ...e }; delete n.ccust_kotaField; return n }) }}
                      disabled={!hasPropinsi || loadingCities} error={errors.ccust_kotaField}
                      placeholder={loadingCities ? 'Memuat...' : '-- Pilih Kota --'} searchPlaceholder="Cari kota..." />
                  </Field>
                  <Field label="Alamat" required error={errors.ccust_alamatField}>
                    <input value={form.ccust_alamatField} onChange={(e) => set('ccust_alamatField', e.target.value)}
                      className={iCls(errors.ccust_alamatField)} placeholder="Jalan, nomor, RT/RW, kelurahan" />
                  </Field>
                </FieldGroup>

                <FieldGroup title="Kontak" cols={2}>
                  <Field label="Telp Rumah">
                    <input value={form.ccust_telprumahField} onChange={(e) => set('ccust_telprumahField', e.target.value)} className={iCls()} placeholder="021xxxxxxx" />
                  </Field>
                  <Field label="Mobile Phone" required error={errors.ccust_hpField}>
                    {hpReadonly ? (
                      <input value={form.ccust_hpField} readOnly className={iRo} />
                    ) : (
                      <input value={form.ccust_hpField} onChange={(e) => set('ccust_hpField', e.target.value)}
                        className={iCls(errors.ccust_hpField)} placeholder="08xxxxxxxxxx" />
                    )}
                  </Field>
                  <Field label="Email">
                    {emailReadonly ? (
                      <input value={form.ccust_emailField} readOnly className={iRo} />
                    ) : (
                      <input value={form.ccust_emailField} onChange={(e) => set('ccust_emailField', e.target.value)}
                        className={iCls()} type="email" placeholder="email@domain.com" />
                    )}
                  </Field>
                  <Field label="Instagram">
                    {instagramReadonly ? (
                      <input value={form.ccust_instagramField} readOnly className={iRo} />
                    ) : (
                      <input value={form.ccust_instagramField} onChange={(e) => set('ccust_instagramField', e.target.value)}
                        className={iCls()} placeholder="@username" />
                    )}
                  </Field>
                </FieldGroup>
              </div>

              {/* ── RIGHT ── */}
              <div className="flex flex-col gap-4">

                <FieldGroup title="Personal Data" cols={2}>
                  <div className="col-span-2">
                    <label className={lblCls}>Warga Asing</label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={form.cust_foreignerField} onChange={(e) => set('cust_foreignerField', e.target.checked)} className="w-4 h-4 accent-brand-600" />
                      <span className="text-sm text-gray-700">Ya, warga asing</span>
                    </label>
                  </div>
                  <Field label="Status Pernikahan" required error={errors.cust_statusnikahField}>
                    <Select value={form.cust_statusnikahField} options={statusNikOpts} onChange={(v) => set('cust_statusnikahField', v)} error={errors.cust_statusnikahField} />
                  </Field>
                  <Field label="Tempat Lahir">
                    <input value={form.cust_tmptlahirField} onChange={(e) => set('cust_tmptlahirField', e.target.value)} className={iCls()} placeholder="Kota kelahiran" />
                  </Field>
                  <Field label="Tgl Lahir" required error={errors.cust_tgllahirField}>
                    <input type="date" value={form.cust_tgllahirField} onChange={(e) => set('cust_tgllahirField', e.target.value)} className={iCls(errors.cust_tgllahirField)} />
                  </Field>
                  <Field label="Agama">
                    <Select value={form.cust_agamaField} options={agamaOpts} onChange={(v) => set('cust_agamaField', v)} placeholder="-- Pilih --" />
                  </Field>
                  <Field label="Pendidikan">
                    <Select value={form.cust_pendidikanField} options={pendOpts} onChange={(v) => set('cust_pendidikanField', v)} placeholder="-- Pilih --" />
                  </Field>
                  <div className="col-span-2">
                    <Field label="Profesi">
                      <input value={form.cust_profesiField} onChange={(e) => set('cust_profesiField', e.target.value)} className={iCls()} placeholder="Pekerjaan / profesi" />
                    </Field>
                  </div>
                  <div className="col-span-2">
                    <Field label="Hobbies">
                      <Select value={form.cust_hobi2Field} options={hobiOpts} onChange={(v) => set('cust_hobi2Field', v)} />
                    </Field>
                  </div>
                </FieldGroup>

                <FieldGroup title="Lainnya" cols={2}>
                  <Field label="Kode Referal">
                    <input value={form.cust_kodereferalField} onChange={(e) => set('cust_kodereferalField', e.target.value)} className={iCls()} placeholder="Kode referral" />
                  </Field>
                  <Field label="Status">
                    <Select value={form.cust_aktifField} options={statusOpts} onChange={(v) => set('cust_aktifField', v)} />
                  </Field>
                  <div className="col-span-2">
                    <Field label="Referal Member">
                      <CustomerSearchDropdown
                        value={form.cust_referensi}
                        display={form.cust_referensinewField}
                        onSelect={(id, label) => setForm((f) => ({ ...f, cust_referensi: id, cust_referensinewField: label }))}
                      />
                    </Field>
                  </div>
                  <div className="col-span-2">
                    <Field label="Keterangan">
                      <FormTextarea value={form.cust_keteranganField} onChange={(e) => set('cust_keteranganField', e.target.value)}
                        rows={3} maxLength={256} placeholder="Catatan tambahan tentang customer..." />
                    </Field>
                  </div>
                </FieldGroup>

                <FieldGroup title="Persetujuan Umum">
                  <Field label="Upload Dokumen">
                    <input ref={fileInputRef} type="file" name="ccreate_persetujuan_file" accept=".jpg,.jpeg,.png,.webp" disabled={form.tanpa_persetujuan}
                      className="text-sm text-gray-600 file:mr-3 file:h-8 file:rounded file:border-0 file:bg-gray-100 file:px-3 file:text-xs file:font-medium file:text-gray-700 disabled:opacity-40" />
                  </Field>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={form.tanpa_persetujuan} onChange={(e) => set('tanpa_persetujuan', e.target.checked)} className="w-4 h-4 accent-brand-600" />
                    <span className="text-sm text-gray-700">Tanpa Persetujuan Umum</span>
                  </label>
                </FieldGroup>
              </div>
            </div>

            {/* ── PATIENT SCREENING ── */}
            <FieldGroup title="Patient Screening">
              <div className="grid grid-cols-[180px_1fr] items-center gap-x-4 gap-y-3">
                <label className="text-sm text-gray-700">Source: <span className="text-red-500">*</span></label>
                <div className="max-w-md">
                  <Select value={form.screening_source} options={sourceOpts} onChange={(v) => set('screening_source', v)} placeholder="Pilih Source" error={errors.screening_source} />
                  {errors.screening_source && <p className="mt-1 text-[11px] text-red-500">{errors.screening_source}</p>}
                </div>
              </div>
              <div className="border-t border-gray-200 my-3" />
              <div className="grid grid-cols-[180px_1fr] items-center gap-x-4 gap-y-3">
                <label className="text-sm text-gray-700 leading-snug">Pernah ke klinik<br />kecantikan lain?:</label>
                <div className="flex items-center gap-10">
                  {['Ya', 'Tidak'].map((v) => (
                    <label key={v} className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="radio" name="cvt_klinik_lain" value={v}
                        checked={form.screening_pernah_klinik_lain === v}
                        onChange={() => set('screening_pernah_klinik_lain', v)}
                        className="w-4 h-4 accent-brand-600" />
                      <span className="text-sm text-gray-700">{v}</span>
                    </label>
                  ))}
                </div>
              </div>
              {pernahKlinik && (
                <>
                  <div className="border-t border-gray-200 my-3" />
                  <div className="grid grid-cols-2 gap-x-8 gap-y-3">
                    <div className="grid grid-cols-[180px_1fr] items-center gap-x-4">
                      <label className="text-sm text-gray-700 leading-snug">Jika Ya, ke klinik<br />mana?:</label>
                      <input value={form.screening_klinik_mana} onChange={(e) => set('screening_klinik_mana', e.target.value)} className={iCls()} placeholder="Nama klinik" />
                    </div>
                    <div className="grid grid-cols-[180px_1fr] items-center gap-x-4">
                      <label className="text-sm text-gray-700 leading-snug">Perawatan apa di<br />klinik tsb?:</label>
                      <input value={form.screening_klinik_perawatan} onChange={(e) => set('screening_klinik_perawatan', e.target.value)} className={iCls()} placeholder="Jenis perawatan" />
                    </div>
                    <div className="grid grid-cols-[180px_1fr] items-center gap-x-4">
                      <label className="text-sm text-gray-700">Sejak kapan?:</label>
                      <input value={form.screening_klinik_sejak} onChange={(e) => set('screening_klinik_sejak', e.target.value)} className={iCls()} placeholder="Contoh: 2020, Jan 2021" />
                    </div>
                  </div>
                </>
              )}
              <div className="border-t border-gray-200 my-3" />
              <div className="grid grid-cols-[180px_1fr] items-center gap-x-4 gap-y-3">
                <label className="text-sm text-gray-700 leading-snug">Pernah ke Miracle<br />cabang lain?:</label>
                <div className="flex items-center gap-10">
                  {['Ya', 'Tidak'].map((v) => (
                    <label key={v} className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="radio" name="cvt_miracle_lain" value={v}
                        checked={form.screening_pernah_miracle_lain === v}
                        onChange={() => set('screening_pernah_miracle_lain', v)}
                        className="w-4 h-4 accent-brand-600" />
                      <span className="text-sm text-gray-700">{v}</span>
                    </label>
                  ))}
                </div>
              </div>
              {pernahMiracle && (
                <>
                  <div className="border-t border-gray-200 my-3" />
                  <div className="grid grid-cols-2 gap-x-8 gap-y-3">
                    <div className="grid grid-cols-[180px_1fr] items-center gap-x-4">
                      <label className="text-sm text-gray-700 leading-snug">Jika Ya, cabang<br />mana?:</label>
                      <input value={form.screening_miracle_cabang} onChange={(e) => set('screening_miracle_cabang', e.target.value)} className={iCls()} placeholder="Nama cabang Miracle" />
                    </div>
                    <div className="grid grid-cols-[180px_1fr] items-center gap-x-4">
                      <label className="text-sm text-gray-700 leading-snug">Perawatan apa di<br />Miracle tsb?:</label>
                      <input value={form.screening_miracle_perawatan} onChange={(e) => set('screening_miracle_perawatan', e.target.value)} className={iCls()} placeholder="Jenis perawatan" />
                    </div>
                    <div className="grid grid-cols-[180px_1fr] items-center gap-x-4">
                      <label className="text-sm text-gray-700">Sejak kapan?:</label>
                      <input value={form.screening_miracle_sejak} onChange={(e) => set('screening_miracle_sejak', e.target.value)} className={iCls()} placeholder="Contoh: 2020, Jan 2021" />
                    </div>
                  </div>
                </>
              )}
              <div className="border-t border-gray-200 my-3" />
              <div className="grid grid-cols-[180px_1fr] items-center gap-x-4">
                <label className="text-sm text-gray-700 leading-snug">Butuh perawatan apa<br />saat ini?:</label>
                <input value={form.screening_kebutuhan_perawatan} onChange={(e) => set('screening_kebutuhan_perawatan', e.target.value)} className={iCls()} placeholder="Kebutuhan perawatan saat ini" />
              </div>
              <div className="border-t border-gray-200 my-3" />
              <div className="grid grid-cols-[180px_1fr] items-center gap-x-4">
                <label className="text-sm text-gray-700 leading-snug">
                  Nama Staff Miracle: <span className="text-red-500">*</span>
                </label>
                <div className="max-w-sm">
                  <SelectSearch
                    value={form.screening_created_by}
                    options={staffOptions}
                    onChange={(v) => set('screening_created_by', v)}
                    error={errors.screening_created_by}
                    placeholder="-- Pilih Staff --"
                    searchPlaceholder="Cari nama staff..."
                  />
                  {errors.screening_created_by && (
                    <p className="mt-1 text-[11px] text-red-500">{errors.screening_created_by}</p>
                  )}
                </div>
              </div>
            </FieldGroup>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={handleConfirm}
        title="Convert Lead ke Customer?"
        message={<>Lead <span className="font-semibold">{custNo}</span> akan dikonversi menjadi customer baru atas nama <span className="font-semibold">{form.cust_namaField || '—'}</span>.</>}
        confirmText="Ya, Convert"
        cancelText="Batal"
        variant="primary"
        loading={saving}
      />
    </>
  )
}
