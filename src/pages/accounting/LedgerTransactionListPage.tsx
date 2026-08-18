import { useState, useEffect, useCallback } from 'react'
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
// saat zoom in/out, sama seperti Jurnal Harian.
import { TABLE_FONT_SIZE, TABLE_ROW_HEIGHT, TABLE_HEADER_HEIGHT } from '@/components/ui/data-table'

// ─── Types ────────────────────────────────────────────────────────────────────

interface LedgerLine {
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

interface AkunGroup {
  akunKode:     string
  akunNama:     string | null
  lines:        LedgerLine[]
  totalDebet:   number
  totalKredit:  number
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtRp(v: string | number | null | undefined): string {
  const n = parseFloat(String(v ?? '0'))
  if (!n) return '0.00'
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// buku_ref pada baris POS bisa berisi SO-xx (nomor Sales Order, dokumen
// sumber) ATAU PV-xx (Payment Voucher, dari settle/pembayaran) — keduanya
// tercampur di buku_jenis yang sama. Untuk kolom "Journal Number" ala AX
// D365 (nomor voucher GL, bukan nomor dokumen sumber), baris dgn ref SO-xx
// ditampilkan sbg voucher SI (Sales Invoice) — hanya derivasi tampilan,
// buku_ref asli tetap dikirim apa adanya ke kolom Description.
function voucherLabel(ref: string | null): string {
  if (!ref) return '-'
  if (/^SO-/i.test(ref)) return ref.replace(/^SO-/i, 'SI-')
  return ref
}

function groupByAkun(lines: LedgerLine[]): AkunGroup[] {
  const map = new Map<string, LedgerLine[]>()
  for (const l of lines) {
    const key = l.buku_akun_kode ?? '(tanpa akun)'
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(l)
  }
  return Array.from(map.entries()).map(([akunKode, ls]) => ({
    akunKode,
    akunNama: ls.find(l => l.akun_nama)?.akun_nama ?? null,
    lines: ls,
    totalDebet:  ls.reduce((s, r) => s + parseFloat(r.buku_debet  ?? '0'), 0),
    totalKredit: ls.reduce((s, r) => s + parseFloat(r.buku_kredit ?? '0'), 0),
  }))
}

const today = new Date().toISOString().slice(0, 10)

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function LedgerTransactionListPage() {
  const { user } = useAuth()

  // ── Filters ──
  // Cabang default milik user — dikirim ke API, tidak bisa diubah dari header
  // (sama seperti Jurnal Harian — dropdown cabang di header tidak pernah terisi).
  const [selectedCabang] = useState(user?.user_cabang ?? '')
  const [filterFrom,     setFilterFrom]     = useState(today)
  const [filterTo,       setFilterTo]       = useState(today)
  const [filterJenis,    setFilterJenis]    = useState('')
  const [filterAkun,     setFilterAkun]     = useState('')
  const [searchDraft,    setSearchDraft]    = useState('')
  const [search,         setSearch]         = useState('')

  // ── Data ──
  const [groups,       setGroups]       = useState<AkunGroup[]>([])
  const [totalDebet,   setTotalDebet]   = useState(0)
  const [totalKredit,  setTotalKredit]  = useState(0)
  const [totalRows,    setTotalRows]    = useState(0)
  const [loading,      setLoading]      = useState(false)
  const [jenisOpts,    setJenisOpts]    = useState<{ value: string; label: string }[]>([])
  const [akunOpts,     setAkunOpts]     = useState<{ value: string; label: string }[]>([])
  const [collapsed,    setCollapsed]    = useState<Set<string>>(new Set())

  function toggleCollapse(akunKode: string) {
    setCollapsed(prev => {
      const next = new Set(prev)
      next.has(akunKode) ? next.delete(akunKode) : next.add(akunKode)
      return next
    })
  }

  function collapseAll() {
    setCollapsed(new Set(groups.map(g => g.akunKode)))
  }

  function expandAll() {
    setCollapsed(new Set())
  }

  // ─── Load dropdowns once ──────────────────────────────────────────────────
  useEffect(() => {
    apiFetch<{ success: boolean; results: { value: string; label: string }[] }>(
      API.npJenisDropdown
    ).then(r => { if (r.success) setJenisOpts(r.results) }).catch(() => {})

    apiFetch<{ success: boolean; results: { value: string; label: string }[] }>(
      API.ledgerTrxReportAkunDropdown
    ).then(r => { if (r.success) setAkunOpts(r.results) }).catch(() => {})
  }, [])

  // ─── Load data ────────────────────────────────────────────────────────────
  const loadList = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiFetch<{
        success: boolean
        results: LedgerLine[]
        total_debet:  number
        total_kredit: number
      }>(API.ledgerTrxReportList, {
        method: 'POST',
        body: toFormBody({
          cabang:       selectedCabang,
          filter_from:  filterFrom,
          filter_to:    filterTo,
          filter_jenis: filterJenis,
          filter_akun:  filterAkun,
          query:        search,
        }),
      })
      if (res.success) {
        const grps = groupByAkun(res.results)
        setGroups(grps)
        setTotalDebet(res.total_debet)
        setTotalKredit(res.total_kredit)
        setTotalRows(res.results.length)
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal memuat data.')
    } finally { setLoading(false) }
  }, [selectedCabang, filterFrom, filterTo, filterJenis, filterAkun, search])

  useEffect(() => { loadList() }, [loadList])

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Accounting' }, { label: 'Ledger Transaction List' }]}
        title="Ledger Transaction List"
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
          className="border border-gray-300 rounded px-2 py-1 text-sm max-w-[220px]"
          value={filterAkun}
          onChange={e => setFilterAkun(e.target.value)}>
          <option value="">Semua Main Account</option>
          {akunOpts.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>

        <select
          className="border border-gray-300 rounded px-2 py-1 text-sm"
          value={filterJenis}
          onChange={e => setFilterJenis(e.target.value)}>
          <option value="">Semua Posting Type</option>
          {jenisOpts.map(j => <option key={j.value} value={j.value}>{j.label}</option>)}
        </select>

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

      {/* ── Table — mengisi ruang tersisa & scroll di dalam ──────────────────── */}
      <div className="relative z-10 flex-1 min-h-0 min-w-0 overflow-auto scrollbar-thin mt-2 border border-gray-300 rounded-lg bg-white">
        <table className="w-full border-collapse" style={{ minWidth: 900, fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
          <thead className="sticky top-0 z-10 bg-white border-b border-gray-200">
            <tr style={{ height: TABLE_HEADER_HEIGHT }}>
              <th className="px-3 text-left font-semibold text-gray-600 w-[105px]">Tanggal</th>
              <th className="px-3 text-left font-semibold text-gray-600 w-[190px]">Journal Number</th>
              <th className="px-3 text-left font-semibold text-gray-600 w-[130px]">Posting Type</th>
              <th className="px-3 text-left font-semibold text-gray-600">Description</th>
              <th className="px-3 text-right font-semibold text-gray-600 w-[160px]">Debit (Rp)</th>
              <th className="px-3 text-right font-semibold text-gray-600 w-[160px]">Credit (Rp)</th>
            </tr>
          </thead>

          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="text-center py-16 text-gray-400 text-sm">Memuat data...</td>
              </tr>
            ) : groups.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center py-16 text-gray-400 text-sm">
                  Tidak ada data untuk periode ini.
                </td>
              </tr>
            ) : (
              groups.map(grp => {
                const isCollapsed = collapsed.has(grp.akunKode)
                return (
                  <>
                    {/* ── Group header row — Main Account ── */}
                    <tr key={`hdr-${grp.akunKode}`}
                      style={{ height: TABLE_ROW_HEIGHT }}
                      className="bg-blue-50 border-t border-blue-200 cursor-pointer select-none hover:bg-blue-100 transition-colors"
                      onClick={() => toggleCollapse(grp.akunKode)}>
                      <td colSpan={4} className="px-3">
                        <span className="inline-flex items-center gap-1 text-blue-700 font-semibold">
                          <ChevronDown
                            size={13}
                            className={`transition-transform duration-200 ease-out ${isCollapsed ? '-rotate-90' : 'rotate-0'}`}
                          />
                          {grp.akunKode}
                          {grp.akunNama && (
                            <span className="text-blue-400 font-normal"> - {grp.akunNama}</span>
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
                    <tr key={`body-${grp.akunKode}`}>
                      <td colSpan={6} className="p-0 border-b-2 border-gray-200">
                        <div
                          className="grid transition-[grid-template-rows] duration-200 ease-out"
                          style={{ gridTemplateRows: isCollapsed ? '0fr' : '1fr' }}>
                          <div className="overflow-hidden min-h-0">
                            <table className="w-full border-collapse" style={{ tableLayout: 'fixed', fontSize: TABLE_FONT_SIZE }}>
                              <colgroup>
                                <col style={{ width: 105 }} />
                                <col style={{ width: 190 }} />
                                <col style={{ width: 130 }} />
                                <col />
                                <col style={{ width: 160 }} />
                                <col style={{ width: 160 }} />
                              </colgroup>
                              <tbody>
                                {grp.lines.map(line => (
                                  <tr key={line.buku_id}
                                    style={{ height: TABLE_ROW_HEIGHT }}
                                    className="border-b border-gray-100 hover:bg-gray-50/60 transition-colors">
                                    <td className="px-3 text-gray-600">
                                      {formatDate(line.buku_tanggal)}
                                    </td>
                                    <td className="px-3 font-mono text-gray-700 whitespace-nowrap" title={voucherLabel(line.buku_ref)}>
                                      {voucherLabel(line.buku_ref)}
                                    </td>
                                    <td className="px-3 text-gray-600 truncate" title={line.buku_jenis ?? '-'}>
                                      {line.buku_jenis ?? '-'}
                                    </td>
                                    <td className="px-3 text-gray-600 truncate" title={line.buku_keterangan ?? '-'}>
                                      {line.buku_ref ? `${line.buku_ref} — ` : ''}
                                      {line.buku_ref2 && line.buku_ref2 !== line.buku_ref ? `${line.buku_ref2} ` : ''}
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
                  Totals ({totalRows} data transaksi, {groups.length} akun)
                </td>
                <td className="px-3" />
                <td className="px-3 text-right font-mono font-bold text-gray-800">
                  {fmtRp(totalDebet)}
                </td>
                <td className="px-3 text-right font-mono font-bold text-gray-800">
                  {fmtRp(totalKredit)}
                </td>
              </tr>
              <tr>
                <td colSpan={4} className="px-3 pb-1.5 text-gray-500">Net difference</td>
                <td colSpan={2} className="px-3 pb-1.5 text-right font-mono font-semibold text-gray-700">
                  {fmtRp(Math.abs(totalDebet - totalKredit))}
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
