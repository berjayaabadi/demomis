import { useState, useEffect, useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { RefreshCw, ChevronDown } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { formatDate } from '@/lib/date'
import {
  PageHeader, Toolbar, ToolbarGhostButton,
  ToolbarDivider, ToolbarSearch,
} from '@/components/ui/page-layout'
// Metrik tabel bersama — agar ukuran (font/tinggi baris) konsisten & skala rapi
// saat zoom in/out, sama seperti tabel lain (Customers, dll).
import { TABLE_FONT_SIZE, TABLE_ROW_HEIGHT, TABLE_HEADER_HEIGHT } from '@/components/ui/data-table'

// ─── Types ────────────────────────────────────────────────────────────────────

interface JurnalLine {
  buku_id:          string
  buku_tanggal:     string
  buku_ref:         string | null
  buku_ref2:        string | null
  buku_akun_kode:   string
  akun_nama:        string | null
  buku_keterangan:  string | null
  buku_debet:       string
  buku_kredit:      string
  buku_jenis:       string | null
  buku_cabang:      string | null
}

interface RefGroup {
  ref:          string
  ref2:         string | null
  lines:        JurnalLine[]
  totalDebet:   number
  totalKredit:  number
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtRp(v: string | number | null | undefined): string {
  const n = parseFloat(String(v ?? '0'))
  if (!n) return '0.00'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function groupByRef(lines: JurnalLine[]): RefGroup[] {
  const map = new Map<string, JurnalLine[]>()
  for (const l of lines) {
    const key = l.buku_ref ?? '(tanpa ref)'
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(l)
  }
  return Array.from(map.entries()).map(([ref, ls]) => ({
    ref,
    // Ref kedua (mis. No. PO) — ambil dari baris pertama yang punya; utk header
    // "PRV-**-***** - PO-**-*******". Diabaikan bila sama dengan ref atau kosong.
    ref2: ls.find(l => l.buku_ref2 && l.buku_ref2 !== ref)?.buku_ref2 ?? null,
    lines: ls,
    totalDebet:  ls.reduce((s, r) => s + parseFloat(r.buku_debet  ?? '0'), 0),
    totalKredit: ls.reduce((s, r) => s + parseFloat(r.buku_kredit ?? '0'), 0),
  }))
}

/**
 * Ringkas 1 grup (subledger lengkap) menjadi tampilan ala "Vouchers" AX:
 * baris yang akun + posting type (bagian keterangan sebelum " / ") sama
 * di-net-kan jadi satu baris. Modul backend memang sengaja menulis subledger
 * lengkap (semua leg debit/kredit, termasuk yang net ke nol) supaya tiap
 * tahap alur (PO → Receipt → Invoice) tetap terlacak per akun — lihat
 * komentar di PurchaseInvoice.php. Ringkasan ini murni tampilan, tidak
 * mengubah data.
 */
function nettingLines(lines: JurnalLine[]): JurnalLine[] {
  const order: string[] = []
  const map = new Map<string, JurnalLine & { debet: number; kredit: number }>()
  for (const l of lines) {
    const postingType = (l.buku_keterangan ?? '').split(' / ')[0] || '(lainnya)'
    const key = `${l.buku_akun_kode}|${postingType}`
    const debet  = parseFloat(l.buku_debet  ?? '0')
    const kredit = parseFloat(l.buku_kredit ?? '0')
    const existing = map.get(key)
    if (existing) {
      existing.debet  += debet
      existing.kredit += kredit
    } else {
      order.push(key)
      map.set(key, { ...l, debet, kredit })
    }
  }
  return order.map(key => {
    const g = map.get(key)!
    // Net per (akun, posting type): sisakan hanya sisi yang lebih besar,
    // sama seperti voucher AX menampilkan satu baris net alih-alih
    // pasangan debit/kredit yang saling meniadakan.
    const net = g.debet - g.kredit
    return {
      ...g,
      buku_debet:  net > 0.004  ? String(net)        : '0',
      buku_kredit: net < -0.004 ? String(-net)       : '0',
    }
  }).filter(l => parseFloat(l.buku_debet) > 0.004 || parseFloat(l.buku_kredit) > 0.004)
}

const today = new Date().toISOString().slice(0, 10)

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function JurnalHarianPage() {
  const { user } = useAuth()

  // ── Filters ──
  // Cabang default milik user — dikirim ke API, tidak lagi bisa diubah dari header.
  const [selectedCabang] = useState(user?.user_cabang ?? '')
  const [filterFrom,     setFilterFrom]     = useState(today)
  const [filterTo,       setFilterTo]       = useState(today)
  const [filterJenis,    setFilterJenis]    = useState('')
  const [searchDraft,    setSearchDraft]    = useState('')
  const [search,         setSearch]         = useState('')

  // ── Data ──
  const [groups,       setGroups]       = useState<RefGroup[]>([])
  const [totalDebet,   setTotalDebet]   = useState(0)
  const [totalKredit,  setTotalKredit]  = useState(0)
  const [totalRows,    setTotalRows]    = useState(0)
  const [loading,      setLoading]      = useState(false)
  const [jenisOpts,    setJenisOpts]    = useState<{ value: string; label: string }[]>([])
  const [collapsed,    setCollapsed]    = useState<Set<string>>(new Set())
  // Ringkas (ala "Vouchers" AX, net per akun+posting type) vs Lengkap
  // (subledger apa adanya, semua leg debit/kredit). Ringkas adalah default —
  // lebih mudah dibaca; Lengkap dipakai saat perlu menelusuri jejak per baris.
  const [viewMode,     setViewMode]     = useState<'ringkas' | 'lengkap'>('ringkas')

  const displayGroups = useMemo(() => (
    viewMode === 'ringkas'
      ? groups.map(g => ({ ...g, lines: nettingLines(g.lines) }))
      : groups
  ), [groups, viewMode])

  function toggleCollapse(ref: string) {
    setCollapsed(prev => {
      const next = new Set(prev)
      next.has(ref) ? next.delete(ref) : next.add(ref)
      return next
    })
  }

  function collapseAll() {
    setCollapsed(new Set(groups.map(g => g.ref)))
  }

  function expandAll() {
    setCollapsed(new Set())
  }

  // ─── Load jenis dropdown once ─────────────────────────────────────────────
  useEffect(() => {
    apiFetch<{ success: boolean; results: { value: string; label: string }[] }>(
      API.npJenisDropdown
    ).then(r => { if (r.success) setJenisOpts(r.results) }).catch(() => {})
  }, [])

  // ─── Load data ────────────────────────────────────────────────────────────
  const loadList = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiFetch<{
        success: boolean
        results: JurnalLine[]
        total_debet:  number
        total_kredit: number
      }>(API.npList, {
        method: 'POST',
        body: toFormBody({
          cabang:       selectedCabang,
          filter_from:  filterFrom,
          filter_to:    filterTo,
          filter_jenis: filterJenis,
          query:        search,
        }),
      })
      if (res.success) {
        const grps = groupByRef(res.results)
        setGroups(grps)
        setTotalDebet(res.total_debet)
        setTotalKredit(res.total_kredit)
        setTotalRows(res.results.length)
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal memuat data.')
    } finally { setLoading(false) }
  }, [selectedCabang, filterFrom, filterTo, filterJenis, search])

  useEffect(() => { loadList() }, [loadList])

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      {/* Pemilih Cabang di header DIHILANGKAN: isinya dibaca dari user.cabangList
          yang tidak pernah ada di objek user, sehingga dropdown-nya selalu kosong
          (hanya "Semua Cabang") dan filternya tidak pernah berfungsi.
          selectedCabang tetap dikirim ke API — default cabang milik user. */}
      <PageHeader
        breadcrumbs={[{ label: 'Accounting' }, { label: 'Jurnal Harian' }]}
        title="Jurnal Harian"
      />

      {/* ── Toolbar ─────────────────────────────────────────────────────────── */}
      <Toolbar>
        <div className="flex items-center gap-1.5">
          <label className="text-xs text-gray-500 whitespace-nowrap">Periode</label>
          <input type="date" className="border border-gray-300 rounded px-2 py-1 text-sm"
            value={filterFrom} onChange={e => setFilterFrom(e.target.value)} />
          <span className="text-gray-400 text-sm">–</span>
          <input type="date" className="border border-gray-300 rounded px-2 py-1 text-sm"
            value={filterTo} onChange={e => setFilterTo(e.target.value)} />
        </div>

        <ToolbarDivider />

        <select
          className="border border-gray-300 rounded px-2 py-1 text-sm"
          value={filterJenis}
          onChange={e => setFilterJenis(e.target.value)}>
          <option value="">Semua Jenis</option>
          {jenisOpts.map(j => <option key={j.value} value={j.value}>{j.label}</option>)}
        </select>

        <ToolbarDivider />

        {/* Ringkas = net per akun+posting type (ala layar "Vouchers" AX).
            Lengkap = subledger apa adanya (semua leg, termasuk yg net ke nol) —
            data sumbernya sama, ini murni transformasi tampilan. */}
        <div className="flex items-center border border-gray-300 rounded overflow-hidden text-xs">
          <button
            className={`px-2 py-1 transition-colors ${viewMode === 'ringkas' ? 'bg-brand-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}
            onClick={() => setViewMode('ringkas')}
            title="Net per akun + posting type, seperti layar Vouchers di AX">
            Ringkas
          </button>
          <button
            className={`px-2 py-1 border-l border-gray-300 transition-colors ${viewMode === 'lengkap' ? 'bg-brand-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}
            onClick={() => setViewMode('lengkap')}
            title="Subledger lengkap — semua baris debit/kredit apa adanya">
            Lengkap
          </button>
        </div>

        <ToolbarDivider />

        <ToolbarGhostButton onClick={loadList} title="Refresh">
          <RefreshCw size={14} />
        </ToolbarGhostButton>

        {groups.length > 0 && (
          <>
            <ToolbarDivider />
            <button
              className="text-xs text-gray-500 hover:text-gray-700 px-1"
              onClick={collapseAll}>
              Tutup Semua
            </button>
            <button
              className="text-xs text-gray-500 hover:text-gray-700 px-1"
              onClick={expandAll}>
              Buka Semua
            </button>
          </>
        )}

        <div className="ml-auto">
          <ToolbarSearch
            value={searchDraft}
            onChange={e => setSearchDraft((e.target as HTMLInputElement).value)}
            onKeyDown={e => { if (e.key === 'Enter') setSearch(searchDraft) }}
            placeholder="Cari ref, kode akun, keterangan..."
          />
        </div>
      </Toolbar>

      {/* ── Table — mengisi ruang tersisa & scroll di dalam (dinamis saat zoom, spt Customers) ── */}
      <div className="relative z-10 flex-1 min-h-0 min-w-0 overflow-auto scrollbar-thin mt-2 border border-gray-300 rounded-lg bg-white">
        <table className="w-full border-collapse" style={{ minWidth: 820, fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
          <thead className="sticky top-0 z-10 bg-white border-b border-gray-200">
            <tr style={{ height: TABLE_HEADER_HEIGHT }}>
              <th className="px-3 text-left font-semibold text-gray-600 w-[105px]">Tanggal</th>
              <th className="px-3 text-left font-semibold text-gray-600 w-[100px]">Kode</th>
              <th className="px-3 text-left font-semibold text-gray-600 w-[180px]">Nama Akun</th>
              <th className="px-3 text-left font-semibold text-gray-600">Keterangan</th>
              <th className="px-3 text-right font-semibold text-gray-600 w-[160px]">Debet (Rp)</th>
              <th className="px-3 text-right font-semibold text-gray-600 w-[160px]">Kredit (Rp)</th>
            </tr>
          </thead>

          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="text-center py-16 text-gray-400 text-sm">Memuat data...</td>
              </tr>
            ) : displayGroups.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center py-16 text-gray-400 text-sm">
                  Tidak ada data untuk periode ini.
                </td>
              </tr>
            ) : (
              displayGroups.map(grp => {
                const isCollapsed = collapsed.has(grp.ref)
                return (
                  <>
                    {/* ── Group header row ── */}
                    <tr key={`hdr-${grp.ref}`}
                      style={{ height: TABLE_ROW_HEIGHT }}
                      className="bg-blue-50 border-t border-blue-200 cursor-pointer select-none hover:bg-blue-100 transition-colors"
                      onClick={() => toggleCollapse(grp.ref)}>
                      <td colSpan={4} className="px-3">
                        <span className="inline-flex items-center gap-1 text-blue-700 font-semibold">
                          <ChevronDown
                            size={13}
                            className={`transition-transform duration-200 ease-out ${isCollapsed ? '-rotate-90' : 'rotate-0'}`}
                          />
                          {grp.ref}
                          {grp.ref2 && (
                            <span className="text-blue-400 font-normal"> - {grp.ref2}</span>
                          )}
                        </span>
                      </td>
                      <td className="px-3 text-right font-mono font-semibold text-blue-700">
                        {isCollapsed ? fmtRp(grp.totalDebet) : ''}
                      </td>
                      <td className="px-3 text-right font-mono font-semibold text-blue-700">
                        {isCollapsed ? fmtRp(grp.totalKredit) : ''}
                      </td>
                    </tr>

                    {/* ── Detail lines + subtotal — animated collapse via grid-rows trick ── */}
                    <tr key={`body-${grp.ref}`}>
                      <td colSpan={6} className="p-0 border-b-2 border-gray-200">
                        <div
                          className="grid transition-[grid-template-rows] duration-200 ease-out"
                          style={{ gridTemplateRows: isCollapsed ? '0fr' : '1fr' }}>
                          <div className="overflow-hidden min-h-0">
                            <table className="w-full border-collapse" style={{ tableLayout: 'fixed', fontSize: TABLE_FONT_SIZE }}>
                              <colgroup>
                                <col style={{ width: 105 }} />
                                <col style={{ width: 100 }} />
                                <col style={{ width: 180 }} />
                                <col />
                                <col style={{ width: 160 }} />
                                <col style={{ width: 160 }} />
                              </colgroup>
                              <tbody>
                                {grp.lines.map((line, i) => (
                                  <tr key={line.buku_id}
                                    style={{ height: TABLE_ROW_HEIGHT }}
                                    className="border-b border-gray-100 hover:bg-gray-50/60 transition-colors">
                                    <td className="px-3 text-gray-600">
                                      {i === 0 ? formatDate(line.buku_tanggal) : ''}
                                    </td>
                                    <td className="px-3 font-mono text-gray-700">
                                      {line.buku_akun_kode}
                                    </td>
                                    <td className="px-3 text-gray-800 truncate" title={line.akun_nama ?? line.buku_akun_kode}>
                                      {line.akun_nama ?? line.buku_akun_kode}
                                    </td>
                                    <td className="px-3 text-gray-600 truncate" title={line.buku_keterangan ?? '-'}>
                                      {line.buku_keterangan ?? '-'}
                                    </td>
                                    <td className="px-3 text-right font-mono text-gray-700">
                                      {parseFloat(line.buku_debet ?? '0') > 0 ? fmtRp(line.buku_debet) : ''}
                                    </td>
                                    <td className="px-3 text-right font-mono text-gray-700">
                                      {parseFloat(line.buku_kredit ?? '0') > 0 ? fmtRp(line.buku_kredit) : ''}
                                    </td>
                                  </tr>
                                ))}
                                <tr className="bg-gray-50" style={{ height: TABLE_ROW_HEIGHT }}>
                                  <td colSpan={3} className="px-3 text-gray-500 font-medium">
                                    ({grp.lines.length} data transaksi)
                                  </td>
                                  <td className="px-3" />
                                  <td className="px-3 text-right font-mono font-semibold text-gray-800">
                                    {fmtRp(grp.totalDebet)}
                                  </td>
                                  <td className="px-3 text-right font-mono font-semibold text-gray-800">
                                    {fmtRp(grp.totalKredit)}
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </td>
                    </tr>
                  </>
                )
              })
            )}
          </tbody>

          {/* ── Grand total footer ── */}
          {!loading && groups.length > 0 && (
            <tfoot className="sticky bottom-0 bg-white border-t-2 border-gray-300">
              <tr style={{ height: TABLE_HEADER_HEIGHT }}>
                <td colSpan={3} className="px-3 font-semibold text-gray-700">
                  Total ({totalRows} data transaksi, {groups.length} jurnal)
                </td>
                <td className="px-3" />
                <td className="px-3 text-right font-mono font-bold text-gray-800">
                  {fmtRp(totalDebet)}
                </td>
                <td className="px-3 text-right font-mono font-bold text-gray-800">
                  {fmtRp(totalKredit)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* ── Balance indicator ────────────────────────────────────────────────── */}
      {!loading && groups.length > 0 && (
        <div className="mt-1.5 flex justify-end text-xs">
          {Math.abs(totalDebet - totalKredit) < 0.01 ? (
            <span className="text-green-600 font-medium">✓ Balanced</span>
          ) : (
            <span className="text-red-500 font-medium">
              ⚠ Selisih: {fmtRp(Math.abs(totalDebet - totalKredit))}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
