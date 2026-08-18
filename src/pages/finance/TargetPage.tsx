import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Save, ChevronDown, Check, History } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import { PageHeader, Toolbar, ToolbarGhostButton, ToolbarDivider } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { SmallSelect } from '@/components/ui/small-select'
import { type Cabang } from '@/components/ui/cabang-select'
import AuditTrailModal from '@/components/ui/audit-trail-modal'

interface TargetGridResponse {
  success: boolean
  kategori: string[]
  grid: Record<string, Record<string, number>>
}
interface CabangListResponse { success: boolean; results: Cabang[] }

const ALL_CABANG = 'ALL'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

const CURRENT_YEAR = 2026
const YEAR_OPTS = Array.from({ length: 6 }, (_, i) => {
  const y = CURRENT_YEAR - 1 + i
  return { value: String(y), label: String(y) }
})

function formatNominal(v: number): string {
  if (!v) return ''
  return new Intl.NumberFormat('id-ID').format(v)
}

function parseNominal(s: string): number {
  const digits = s.replace(/[^\d]/g, '')
  return digits ? Number(digits) : 0
}

export default function TargetPage() {
  const { user } = useAuth()
  const isAdmin = user?.user_groupid === '1'

  const [year, setYear] = useState(String(CURRENT_YEAR))

  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState<string>('')
  const [cabangOpen, setCabangOpen] = useState(false)
  const cabangRef = useRef<HTMLDivElement>(null)

  const [kategoriList, setKategoriList] = useState<string[]>([])
  const [grid, setGrid] = useState<Record<string, Record<string, number>>>({})
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  const [auditOpen, setAuditOpen] = useState(false)

  // Load cabang list — admin bisa semua cabang, non-admin hanya cabangnya sendiri.
  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
    if (isAdmin) {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<CabangListResponse>(API.cabangList)
        .then((res) => { if (res.success) setCabangList(res.results ?? []) })
        .catch(() => {})
    }
  }, [user, isAdmin])

  useEffect(() => {
    if (!cabangOpen) return
    function handler(e: MouseEvent) {
      if (cabangRef.current && !cabangRef.current.contains(e.target as Node)) setCabangOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cabangOpen])

  const fetchGrid = useCallback(async (yr: string, cab: string) => {
    if (!yr || !cab || cab === ALL_CABANG) { setGrid({}); setKategoriList([]); return }
    setLoading(true)
    try {
      const r = await apiFetch<TargetGridResponse>(`${API.targetList}?tahun=${yr}&cabang=${encodeURIComponent(cab)}`)
      if (r.success) { setKategoriList(r.kategori ?? []); setGrid(r.grid ?? {}); setDirty(false) }
      else toast.error('Gagal memuat data target.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchGrid(year, selectedCabang) }, [fetchGrid, year, selectedCabang])

  function handleSelectCabang(kode: string) { setSelectedCabang(kode); setCabangOpen(false) }

  function setCell(kategori: string, bulan: number, value: number) {
    setGrid((prev) => ({
      ...prev,
      [kategori]: { ...(prev[kategori] ?? {}), [bulan]: value },
    }))
    setDirty(true)
  }

  function rowTotal(kategori: string): number {
    const row = grid[kategori] ?? {}
    return MONTHS.reduce((sum, _, i) => sum + (row[i + 1] ?? 0), 0)
  }

  function colTotal(bulan: number): number {
    return kategoriList.reduce((sum, k) => sum + ((grid[k] ?? {})[bulan] ?? 0), 0)
  }

  function grandTotal(): number {
    return kategoriList.reduce((sum, k) => sum + rowTotal(k), 0)
  }

  async function handleSave() {
    if (!selectedCabang || selectedCabang === ALL_CABANG) { toast.error('Pilih cabang terlebih dahulu.'); return }
    const cells = kategoriList.flatMap((kategori) =>
      MONTHS.map((_, i) => ({ kategori, bulan: i + 1, nominal: (grid[kategori] ?? {})[i + 1] ?? 0 }))
    )
    setSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.targetSaveBulk, {
        method: 'POST',
        body: toFormBody({ tahun: year, cabang: selectedCabang, cells: JSON.stringify(cells) }),
      })
      if (r.success) { toast.success(r.message); setDirty(false) }
      else toast.error(r.message)
    } catch {
      toast.error('Gagal menyimpan target.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Finance', href: '#' }, { label: 'Target' }]}
        title="Target Penjualan"
        right={
          <div className="flex items-center gap-3">
            <div className="text-theme-sm text-gray-600 flex items-center gap-2">
              <span className="hidden sm:inline">Tahun :</span>
              <SmallSelect value={year} onChange={setYear} options={YEAR_OPTS} className="w-[100px]" />
            </div>
            <div className="text-theme-sm text-gray-600 flex items-center gap-2 relative" ref={cabangRef}>
              <span className="hidden sm:inline">Cabang :</span>
              <button
                type="button"
                disabled={!isAdmin}
                onClick={() => isAdmin && setCabangOpen((v) => !v)}
                className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors disabled:bg-gray-100 disabled:cursor-not-allowed"
              >
                <span className="truncate">
                  {cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama || selectedCabang}
                </span>
                {isAdmin && <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', cabangOpen && 'rotate-180')} />}
              </button>
              {isAdmin && cabangOpen && (
                <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
                  {cabangList.map((c) => {
                    const active = c.cabang_kode === selectedCabang
                    return (
                      <button
                        key={c.cabang_id}
                        type="button"
                        onClick={() => handleSelectCabang(c.cabang_kode)}
                        className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                          active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50')}
                      >
                        <span className="flex-1 truncate">
                          {c.cabang_nama}<span className="text-gray-400 font-normal"> - {c.cabang_kode}</span>
                        </span>
                        {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        }
      />

      <Toolbar className="border-gray-300">
        <Button size="sm" icon={<Save className="w-3.5 h-3.5" strokeWidth={2.5} />}
          onClick={handleSave} disabled={saving || loading || !dirty} style={{ zoom: '90%' }}>
          {saving ? 'Menyimpan...' : 'Simpan'}
        </Button>

        <ToolbarDivider />

        <ToolbarGhostButton icon={<History className="w-3.5 h-3.5 text-purple-500" />} onClick={() => setAuditOpen(true)}>
          <span className="hidden sm:inline">Audit Trail</span>
        </ToolbarGhostButton>
      </Toolbar>

      <div className="relative z-10 flex-1 min-h-0 overflow-auto border border-gray-200 rounded-md mt-2">
        <table className="min-w-full text-theme-sm border-collapse">
          <thead className="sticky top-0 bg-gray-50 z-10">
            <tr>
              <th className="px-3 py-2 text-left font-medium text-gray-600 border-b border-gray-200 sticky left-0 bg-gray-50 z-20 min-w-[130px]">
                Kategori
              </th>
              {MONTHS.map((m) => (
                <th key={m} className="px-2 py-2 text-right font-medium text-gray-600 border-b border-gray-200 min-w-[110px]">{m}</th>
              ))}
              <th className="px-3 py-2 text-right font-medium text-gray-700 border-b border-gray-200 min-w-[130px] bg-gray-100">Total</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={14} className="px-3 py-8 text-center text-gray-400">Memuat data...</td></tr>
            ) : selectedCabang === ALL_CABANG || !selectedCabang ? (
              <tr><td colSpan={14} className="px-3 py-8 text-center text-gray-400">Pilih cabang untuk mengatur target.</td></tr>
            ) : (
              kategoriList.map((kategori) => (
                <tr key={kategori} className="hover:bg-gray-50">
                  <td className="px-3 py-1.5 text-gray-700 font-medium border-b border-gray-100 sticky left-0 bg-white z-10">{kategori}</td>
                  {MONTHS.map((_, i) => {
                    const bulan = i + 1
                    const val = (grid[kategori] ?? {})[bulan] ?? 0
                    return (
                      <td key={bulan} className="px-1 py-1 border-b border-gray-100">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formatNominal(val)}
                          onChange={(e) => setCell(kategori, bulan, parseNominal(e.target.value))}
                          placeholder="0"
                          className="w-full h-8 px-2 text-right text-theme-sm border border-transparent rounded hover:border-gray-300 focus:border-brand-400 focus:outline-none bg-transparent"
                        />
                      </td>
                    )
                  })}
                  <td className="px-3 py-1.5 text-right font-medium text-gray-700 border-b border-gray-100 bg-gray-50">
                    {formatNominal(rowTotal(kategori))}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {!loading && kategoriList.length > 0 && selectedCabang && selectedCabang !== ALL_CABANG && (
            <tfoot>
              <tr className="bg-gray-100 font-medium">
                <td className="px-3 py-2 text-gray-700 sticky left-0 bg-gray-100 z-10">Total</td>
                {MONTHS.map((_, i) => (
                  <td key={i} className="px-3 py-2 text-right text-gray-700">{formatNominal(colTotal(i + 1))}</td>
                ))}
                <td className="px-3 py-2 text-right text-gray-900 bg-gray-200">{formatNominal(grandTotal())}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <AuditTrailModal
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        title="Riwayat Perubahan Target Penjualan"
        refLabel={selectedCabang}
        endpoint={`${API.targetAuditTrail}?cabang=${selectedCabang}`}
      />
    </div>
  )
}
