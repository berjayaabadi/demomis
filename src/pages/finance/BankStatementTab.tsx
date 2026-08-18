import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import {
  Upload, RefreshCw, Trash2, ChevronLeft, Wand2, Link2, Unlink,
} from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DatePicker } from '@/components/ui/date-picker'
import { SmallSelect } from '@/components/ui/small-select'
import Modal from '@/components/ui/modal'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { TABLE_FONT_SIZE } from '@/components/ui/data-table'

// ─── Tab: Bank Statement (C7 Import CSV + C8 Auto-match) ──────────────────────
// Statement bank di-import apa adanya lalu dicocokkan ke buku_besar. Hasil match
// inilah bahan Reconciliation, jadi user tidak perlu mencentang ratusan baris GL
// satu per satu di worksheet.

interface StatementRow {
  bs_id: number
  bs_no: string
  bs_periode_dari: string | null
  bs_periode_sampai: string | null
  bs_opening_balance: number | string
  bs_closing_balance: number | string
  bs_file_name: string | null
  bs_total_line: number
  bs_created_by: string | null
  bs_created_at: string | null
  line_count: number
  matched_count: number
  unmatched_count: number
}

interface StatementLineRow {
  bsl_id: number
  bsl_bs_id: number
  bsl_tanggal: string
  bsl_keterangan: string | null
  bsl_ref: string | null
  bsl_debet: number | string
  bsl_kredit: number | string
  bsl_matched_buku_id: number | null
  bsl_match_type: string | null
  bsl_matched_at: string | null
  buku_tanggal: string | null
  buku_ref: string | null
  buku_keterangan: string | null
  buku_debet: number | string | null
  buku_kredit: number | string | null
}

/** Baris GL kandidat utk match manual — bentuknya sama dgn WorksheetRow. */
interface CandidateRow {
  buku_id: number
  buku_tanggal: string
  buku_ref: string | null
  buku_keterangan: string | null
  buku_debet: number | string
  buku_kredit: number | string
  already_matched: 'Y' | 'N'
}

interface Props {
  accountId: string
  canCreate: boolean
  canDelete: boolean
  thCls: string
  fmtRp: (v: number | string | null | undefined) => string
  todayStr: () => string
}

const DATE_FORMAT_OPTS = [
  { value: 'Y-m-d', label: 'Y-m-d (2026-08-09)' },
  { value: 'd/m/Y', label: 'd/m/Y (09/08/2026)' },
  { value: 'd-m-Y', label: 'd-m-Y (09-08-2026)' },
]

export default function BankStatementTab({ accountId, canCreate, canDelete, thCls, fmtRp, todayStr }: Props) {
  const [view, setView] = useState<'list' | 'lines'>('list')

  // ── Sub-view A: daftar statement ──
  const [rows, setRows] = useState<StatementRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)

  const loadList = useCallback(async () => {
    if (!accountId) return
    setLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; total: number; results: StatementRow[]; message?: string }>(
        API.bankStatementList, { method: 'POST', body: toFormBody({ account_id: accountId, start: '0', limit: '100' }) })
      if (!r.success) { toast.error(r.message || 'Gagal memuat daftar statement.'); return }
      setRows(r.results ?? [])
      setTotal(r.total ?? 0)
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setLoading(false)
    }
  }, [accountId])

  useEffect(() => { loadList() }, [loadList])

  const [delConfirm, setDelConfirm] = useState(false)
  const [delId, setDelId] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)

  async function handleDelete() {
    if (!delId) return
    setDeleting(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.bankStatementDelete, { method: 'POST', body: toFormBody({ bs_id: String(delId) }) })
      // Backend menolak bila ada baris ter-match — pesannya ditampilkan apa adanya.
      if (r.success) { toast.success(r.message); loadList() } else toast.error(r.message)
    } catch {
      toast.error('Gagal menghapus statement.')
    } finally {
      setDeleting(false); setDelConfirm(false); setDelId(null)
    }
  }

  // ── Import CSV (multipart/form-data, bukan toFormBody) ──
  const [impOpen, setImpOpen] = useState(false)
  const [impSaving, setImpSaving] = useState(false)
  const [impFile, setImpFile] = useState<File | null>(null)
  const [impPreview, setImpPreview] = useState<string[][]>([])
  const [impPeriodeDari, setImpPeriodeDari] = useState('')
  const [impPeriodeSampai, setImpPeriodeSampai] = useState('')
  const [impOpening, setImpOpening] = useState('')
  const [impClosing, setImpClosing] = useState('')
  const [impColTanggal, setImpColTanggal] = useState('0')
  const [impColKet, setImpColKet] = useState('1')
  const [impColRef, setImpColRef] = useState('')
  const [impColDebet, setImpColDebet] = useState('2')
  const [impColKredit, setImpColKredit] = useState('3')
  const [impDateFormat, setImpDateFormat] = useState('d/m/Y')
  const [impHasHeader, setImpHasHeader] = useState('Y')
  const fileInputRef = useRef<HTMLInputElement>(null)

  function openImport() {
    setImpFile(null); setImpPreview([])
    setImpPeriodeDari(''); setImpPeriodeSampai('')
    setImpOpening(''); setImpClosing('')
    setImpColTanggal('0'); setImpColKet('1'); setImpColRef(''); setImpColDebet('2'); setImpColKredit('3')
    setImpDateFormat('d/m/Y'); setImpHasHeader('Y')
    if (fileInputRef.current) fileInputRef.current.value = ''
    setImpOpen(true)
  }

  // Preview 3 baris pertama supaya pemetaan indeks kolom tidak menebak buta.
  function handlePickFile(f: File | null) {
    setImpFile(f)
    setImpPreview([])
    if (!f) return
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result ?? '')
      const lines = text.split(/\r\n|\r|\n/).filter(l => l.trim() !== '').slice(0, 3)
      if (lines.length === 0) return
      const delim = (lines[0].split(';').length - 1) > (lines[0].split(',').length - 1) ? ';' : ','
      setImpPreview(lines.map(l => l.split(delim).map(c => c.trim().replace(/^"|"$/g, ''))))
    }
    reader.readAsText(f.slice(0, 8192))
  }

  async function handleImport() {
    if (!impFile) { toast.error('File CSV wajib dipilih.'); return }
    if (impColTanggal === '' || impColDebet === '' || impColKredit === '') {
      toast.error('Kolom Tanggal, Debet, dan Kredit wajib dipetakan.'); return
    }
    setImpSaving(true)
    try {
      // apiFetch melewatkan header Content-Type saat body berupa FormData,
      // supaya browser yang menuliskan boundary multipart-nya.
      const fd = new FormData()
      fd.append('account_id', accountId)
      fd.append('periode_dari', impPeriodeDari)
      fd.append('periode_sampai', impPeriodeSampai)
      fd.append('opening_balance', impOpening)
      fd.append('closing_balance', impClosing)
      fd.append('file', impFile)
      fd.append('col_tanggal', impColTanggal)
      fd.append('col_keterangan', impColKet)
      fd.append('col_ref', impColRef)
      fd.append('col_debet', impColDebet)
      fd.append('col_kredit', impColKredit)
      fd.append('date_format', impDateFormat)
      fd.append('has_header', impHasHeader)

      const r = await apiFetch<{ success: boolean; message: string; imported?: number; skipped?: number }>(
        API.bankStatementImport, { method: 'POST', body: fd })
      if (!r.success) { toast.error(r.message || 'Gagal import statement.'); return }
      toast.success(`Import berhasil: ${r.imported ?? 0} baris masuk, ${r.skipped ?? 0} baris dilewati.`)
      setImpOpen(false)
      loadList()
    } catch {
      toast.error('Gagal import statement.')
    } finally {
      setImpSaving(false)
    }
  }

  // ── Sub-view B: baris statement + matching ──
  const [curStmt, setCurStmt] = useState<StatementRow | null>(null)
  const [lineRows, setLineRows] = useState<StatementLineRow[]>([])
  const [lineLoading, setLineLoading] = useState(false)
  const [lineMatched, setLineMatched] = useState(0)
  const [lineUnmatched, setLineUnmatched] = useState(0)
  const [tolerance, setTolerance] = useState('3')
  const [autoRunning, setAutoRunning] = useState(false)

  const loadLines = useCallback(async (bsId: number) => {
    setLineLoading(true)
    try {
      const r = await apiFetch<{
        success: boolean; results: StatementLineRow[]; matched: number; unmatched: number; message?: string
      }>(API.bankStatementLines, { method: 'POST', body: toFormBody({ bs_id: String(bsId) }) })
      if (!r.success) { toast.error(r.message || 'Gagal memuat baris statement.'); return }
      setLineRows(r.results ?? [])
      setLineMatched(r.matched ?? 0)
      setLineUnmatched(r.unmatched ?? 0)
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setLineLoading(false)
    }
  }, [])

  function openLines(row: StatementRow) {
    setCurStmt(row)
    setLineRows([])
    setView('lines')
    loadLines(row.bs_id)
  }

  function backToList() {
    setView('list')
    setCurStmt(null)
    loadList()
  }

  async function handleAutoMatch() {
    if (!curStmt) return
    setAutoRunning(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string; matched: number; ambiguous: number; unmatched: number }>(
        API.bankStatementAutoMatch, { method: 'POST', body: toFormBody({ bs_id: String(curStmt.bs_id), date_tolerance: tolerance || '3' }) })
      if (!r.success) { toast.error(r.message || 'Gagal menjalankan auto-match.'); return }
      toast.success(`Auto-match selesai: ${r.matched} cocok, ${r.ambiguous} ambigu, ${r.unmatched} belum ter-match.`)
      loadLines(curStmt.bs_id)
    } catch {
      toast.error('Gagal menjalankan auto-match.')
    } finally {
      setAutoRunning(false)
    }
  }

  async function handleUnmatch(bslId: number) {
    if (!curStmt) return
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.bankStatementUnmatch, { method: 'POST', body: toFormBody({ bsl_id: String(bslId) }) })
      if (r.success) { toast.success(r.message); loadLines(curStmt.bs_id) } else toast.error(r.message)
    } catch {
      toast.error('Gagal melepas match.')
    }
  }

  // ── Match manual: kandidat GL diambil dari worksheet (baris belum cleared) ──
  const [mmOpen, setMmOpen] = useState(false)
  const [mmLine, setMmLine] = useState<StatementLineRow | null>(null)
  const [mmCands, setMmCands] = useState<CandidateRow[]>([])
  const [mmLoading, setMmLoading] = useState(false)
  const [mmSaving, setMmSaving] = useState(false)

  async function openManualMatch(line: StatementLineRow) {
    setMmLine(line)
    setMmCands([])
    setMmOpen(true)
    setMmLoading(true)
    try {
      // as_of_date = tanggal statement terakhir + margin, supaya baris GL yang
      // tanggalnya sedikit di depan baris statement tetap ikut jadi kandidat.
      const asOf = curStmt?.bs_periode_sampai || todayStr()
      const r = await apiFetch<{ success: boolean; results: CandidateRow[]; message?: string }>(
        API.bankReconciliationWorksheet, { method: 'POST', body: toFormBody({ account_id: accountId, as_of_date: asOf }) })
      if (!r.success) { toast.error(r.message || 'Gagal memuat kandidat GL.'); return }
      // Baris yang sudah dipakai statement line lain tetap ditolak backend saat
      // submit; di sini kandidat cukup diurutkan agar nilai yang sama muncul dulu.
      const target = (Number(line.bsl_debet) || 0) - (Number(line.bsl_kredit) || 0)
      const cands = (r.results ?? []).slice().sort((a, b) => {
        const na = (Number(a.buku_debet) || 0) - (Number(a.buku_kredit) || 0)
        const nb = (Number(b.buku_debet) || 0) - (Number(b.buku_kredit) || 0)
        const sa = Math.abs(na - target) < 0.005 ? 0 : 1
        const sb = Math.abs(nb - target) < 0.005 ? 0 : 1
        return sa - sb
      })
      setMmCands(cands)
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setMmLoading(false)
    }
  }

  async function pickCandidate(bukuId: number) {
    if (!mmLine || !curStmt) return
    setMmSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        API.bankStatementMatchManual, { method: 'POST', body: toFormBody({ bsl_id: String(mmLine.bsl_id), buku_id: String(bukuId) }) })
      if (!r.success) { toast.error(r.message || 'Gagal memasangkan baris.'); return }
      toast.success(r.message)
      setMmOpen(false)
      loadLines(curStmt.bs_id)
    } catch {
      toast.error('Gagal memasangkan baris.')
    } finally {
      setMmSaving(false)
    }
  }

  const mmTarget = mmLine ? (Number(mmLine.bsl_debet) || 0) - (Number(mmLine.bsl_kredit) || 0) : 0

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {view === 'list' && (
        <>
          <div className="flex-shrink-0 flex items-center gap-2 mb-3">
            {canCreate && (
              <Button size="sm" icon={<Upload className="w-3.5 h-3.5" />} onClick={openImport} style={{ zoom: '90%' }}>
                Import CSV
              </Button>
            )}
            <Button size="sm" variant="outline" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadList} style={{ zoom: '90%' }}>Refresh</Button>
            <div className="flex-1" />
            <span className="text-[12px] text-gray-400">{total} statement</span>
          </div>

          <div className="flex-1 min-h-[45vh] overflow-auto scrollbar-thin border border-gray-200 rounded-lg bg-white">
            {loading ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
            ) : rows.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Belum ada statement yang di-import.</div>
            ) : (
              <table className="w-full border-collapse whitespace-nowrap" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
                <thead className="sticky top-0 z-[1]">
                  <tr className="bg-white border-b border-gray-200">
                    <th className={thCls}>No. Statement</th>
                    <th className={thCls}>Periode</th>
                    <th className={cn(thCls, 'text-right')}>Opening</th>
                    <th className={cn(thCls, 'text-right')}>Closing</th>
                    <th className={cn(thCls, 'text-right')}>Total Baris</th>
                    <th className={cn(thCls, 'text-center')}>Match</th>
                    <th className={thCls}>Dibuat</th>
                    <th className={cn(thCls, 'text-center')}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.bs_id} onClick={() => openLines(r)} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50 cursor-pointer">
                      <td className="px-3 py-2 font-mono font-medium text-brand-600">{r.bs_no}</td>
                      <td className="px-3 py-2 text-gray-600">
                        {r.bs_periode_dari ? formatDate(r.bs_periode_dari) : '-'} — {r.bs_periode_sampai ? formatDate(r.bs_periode_sampai) : '-'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-800">{fmtRp(r.bs_opening_balance)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-800">{fmtRp(r.bs_closing_balance)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-700">{r.bs_total_line}</td>
                      <td className="px-3 py-2 text-center">
                        <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium',
                          r.line_count > 0 && r.matched_count === r.line_count ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700')}>
                          {r.matched_count} / {r.line_count}
                        </span>
                      </td>
                      <td className="px-3 py-2 leading-tight">
                        <div className="text-gray-700">{r.bs_created_by || '-'}</div>
                        <div className="text-[11px] text-gray-400">{r.bs_created_at ? formatDateTime(r.bs_created_at) : ''}</div>
                      </td>
                      <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                        {canDelete && (
                          <button type="button" className="p-1 rounded hover:bg-red-100 text-red-500" title="Hapus statement"
                            onClick={() => { setDelId(r.bs_id); setDelConfirm(true) }}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {view === 'lines' && curStmt && (
        <>
          <button type="button" onClick={backToList}
            className="flex-shrink-0 inline-flex items-center gap-1 text-[13px] text-gray-500 hover:text-brand-600 mb-3 self-start">
            <ChevronLeft className="w-4 h-4" /> Kembali ke daftar statement
          </button>

          <div className="flex-shrink-0 flex flex-wrap items-end gap-3 mb-3 border border-gray-200 rounded-lg bg-white px-4 py-3">
            <div>
              <p className="text-[11px] text-gray-400 uppercase tracking-wide">No. Statement</p>
              <p className="font-mono font-semibold text-gray-800">{curStmt.bs_no}</p>
            </div>
            <div>
              <p className="text-[11px] text-gray-400 uppercase tracking-wide">Periode</p>
              <p className="text-gray-700 text-[13px]">
                {curStmt.bs_periode_dari ? formatDate(curStmt.bs_periode_dari) : '-'} — {curStmt.bs_periode_sampai ? formatDate(curStmt.bs_periode_sampai) : '-'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-gray-400 uppercase tracking-wide">Match</p>
              <p className="text-[13px] font-semibold text-gray-800">
                <span className="text-green-600">{lineMatched}</span> / {lineMatched + lineUnmatched}
              </p>
            </div>
            <div className="flex-1" />
            <div className="w-[110px]">
              <label className="block text-xs font-medium text-gray-600 mb-1">Toleransi (hari)</label>
              <Input type="number" value={tolerance} onChange={(e) => setTolerance(e.target.value)} placeholder="3" />
            </div>
            <Button size="sm" icon={<Wand2 className="w-3.5 h-3.5" />} onClick={handleAutoMatch}
              loading={autoRunning} style={{ zoom: '90%' }}>
              Auto Match
            </Button>
            <Button size="sm" variant="outline" icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => loadLines(curStmt.bs_id)} style={{ zoom: '90%' }}>Refresh</Button>
          </div>

          <div className="flex-1 min-h-[40vh] overflow-auto scrollbar-thin border border-gray-200 rounded-lg bg-white">
            {lineLoading ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
            ) : lineRows.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Statement ini tidak punya baris.</div>
            ) : (
              <table className="w-full border-collapse whitespace-nowrap" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
                <thead className="sticky top-0 z-[1]">
                  <tr className="bg-white border-b border-gray-200">
                    <th className={thCls}>Tanggal</th>
                    <th className={thCls}>Keterangan</th>
                    <th className={thCls}>Ref</th>
                    <th className={cn(thCls, 'text-right')}>Debet</th>
                    <th className={cn(thCls, 'text-right')}>Kredit</th>
                    <th className={thCls}>Match GL</th>
                    <th className={cn(thCls, 'text-center')}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {lineRows.map(l => {
                    const isMatched = !!l.bsl_matched_buku_id
                    return (
                      <tr key={l.bsl_id} className={cn('border-b border-gray-100 last:border-b-0 hover:bg-gray-50', isMatched && 'bg-green-50/40')}>
                        <td className="px-3 py-2 text-gray-600">{formatDate(l.bsl_tanggal)}</td>
                        <td className="px-3 py-2 text-gray-700 max-w-[280px] truncate" title={l.bsl_keterangan || ''}>{l.bsl_keterangan || '-'}</td>
                        <td className="px-3 py-2 font-mono text-gray-700">{l.bsl_ref || '-'}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{Number(l.bsl_debet) ? fmtRp(l.bsl_debet) : '-'}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-800">{Number(l.bsl_kredit) ? fmtRp(l.bsl_kredit) : '-'}</td>
                        <td className="px-3 py-2 leading-tight">
                          {isMatched ? (
                            <>
                              <div className="text-gray-700 max-w-[240px] truncate" title={l.buku_keterangan || ''}>
                                <span className="font-mono text-gray-500 mr-1.5">{l.buku_ref || '-'}</span>
                                {l.buku_keterangan || '-'}
                              </div>
                              <div className="text-[11px] text-gray-400">
                                {l.buku_tanggal ? formatDate(l.buku_tanggal) : ''} · {l.bsl_match_type || '-'}
                              </div>
                            </>
                          ) : (
                            <span className="text-gray-400">Belum match</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center">
                          {isMatched ? (
                            <button type="button" className="p-1 rounded hover:bg-amber-100 text-amber-600" title="Lepas match"
                              onClick={() => handleUnmatch(l.bsl_id)}>
                              <Unlink className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button type="button" className="p-1 rounded hover:bg-brand-100 text-brand-600" title="Match manual ke baris GL"
                              onClick={() => openManualMatch(l)}>
                              <Link2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {/* ── Modal: Import CSV ── */}
      <Modal open={impOpen} onClose={() => setImpOpen(false)} title="Import Bank Statement (CSV)" width={760} bodyPadding
        footer={
          <div className="flex items-center gap-2" style={{ zoom: '95%' }}>
            <Button variant="outline" onClick={() => setImpOpen(false)} disabled={impSaving}>Batal</Button>
            <Button variant="primary" onClick={handleImport} loading={impSaving}>Import</Button>
          </div>
        }>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">File CSV <span className="text-red-500">*</span></label>
            <input ref={fileInputRef} type="file" accept=".csv,.txt"
              onChange={(e) => handlePickFile(e.target.files?.[0] ?? null)}
              className="block w-full text-[13px] text-gray-700 file:mr-3 file:py-1.5 file:px-3 file:rounded file:border-0 file:bg-brand-50 file:text-brand-700 file:text-[13px] file:font-medium hover:file:bg-brand-100" />
            <p className="text-[11px] text-gray-400 mt-1">Format CSV/TXT hasil export internet banking. Delimiter (, atau ;) dideteksi otomatis.</p>
          </div>

          {impPreview.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-600 mb-1">Preview 3 baris pertama — pakai nomor kolom di baris atas untuk memetakan</p>
              <div className="overflow-x-auto scrollbar-thin border border-gray-200 rounded">
                <table className="w-full border-collapse text-[11px] whitespace-nowrap">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200">
                      {impPreview[0].map((_, i) => (
                        <th key={i} className="px-2 py-1 text-left font-mono font-semibold text-brand-600">[{i}]</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {impPreview.map((row, ri) => (
                      <tr key={ri} className="border-b border-gray-100 last:border-b-0">
                        {impPreview[0].map((_, ci) => (
                          <td key={ci} className="px-2 py-1 text-gray-700 max-w-[160px] truncate" title={row[ci] ?? ''}>{row[ci] ?? ''}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Periode Dari</label>
              <DatePicker value={impPeriodeDari} onChange={setImpPeriodeDari} placeholder="dd-mm-yyyy" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Periode Sampai</label>
              <DatePicker value={impPeriodeSampai} onChange={setImpPeriodeSampai} placeholder="dd-mm-yyyy" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Opening Balance</label>
              <Input type="number" value={impOpening} onChange={(e) => setImpOpening(e.target.value)} placeholder="0.00" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Closing Balance</label>
              <Input type="number" value={impClosing} onChange={(e) => setImpClosing(e.target.value)} placeholder="0.00" />
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-gray-700 mb-2">Pemetaan Kolom (indeks mulai dari 0)</p>
            <div className="grid grid-cols-5 gap-2">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal <span className="text-red-500">*</span></label>
                <Input type="number" value={impColTanggal} onChange={(e) => setImpColTanggal(e.target.value)} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Keterangan</label>
                <Input type="number" value={impColKet} onChange={(e) => setImpColKet(e.target.value)} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Ref</label>
                <Input type="number" value={impColRef} onChange={(e) => setImpColRef(e.target.value)} placeholder="—" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Debet <span className="text-red-500">*</span></label>
                <Input type="number" value={impColDebet} onChange={(e) => setImpColDebet(e.target.value)} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Kredit <span className="text-red-500">*</span></label>
                <Input type="number" value={impColKredit} onChange={(e) => setImpColKredit(e.target.value)} />
              </div>
            </div>
            <p className="text-[11px] text-gray-400 mt-1">Kolom Ref boleh dikosongkan bila bank tidak menyediakannya.</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Format Tanggal</label>
              <SmallSelect value={impDateFormat} onChange={setImpDateFormat} options={DATE_FORMAT_OPTS} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Baris Pertama Header?</label>
              <SmallSelect value={impHasHeader} onChange={setImpHasHeader}
                options={[{ value: 'Y', label: 'Ya — lewati baris pertama' }, { value: 'N', label: 'Tidak — data mulai baris 1' }]} />
            </div>
          </div>
        </div>
      </Modal>

      {/* ── Modal: Match manual — pilih baris GL ── */}
      <Modal open={mmOpen} onClose={() => setMmOpen(false)} title="Match Manual ke Transaksi GL" width={860} bodyPadding
        subtitle={mmLine ? `${formatDate(mmLine.bsl_tanggal)} · ${mmLine.bsl_keterangan || '-'} · ${fmtRp(mmTarget)}` : undefined}>
        <div className="max-h-[55vh] overflow-auto scrollbar-thin border border-gray-200 rounded-lg">
          {mmLoading ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat kandidat...</div>
          ) : mmCands.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Tidak ada transaksi GL yang belum ter-cleared.</div>
          ) : (
            <table className="w-full border-collapse whitespace-nowrap" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
              <thead className="sticky top-0 z-[1]">
                <tr className="bg-white border-b border-gray-200">
                  <th className={thCls}>Tanggal</th>
                  <th className={thCls}>Ref</th>
                  <th className={thCls}>Keterangan</th>
                  <th className={cn(thCls, 'text-right')}>Debet</th>
                  <th className={cn(thCls, 'text-right')}>Kredit</th>
                  <th className={cn(thCls, 'text-center')}>Pilih</th>
                </tr>
              </thead>
              <tbody>
                {mmCands.map(c => {
                  const net = (Number(c.buku_debet) || 0) - (Number(c.buku_kredit) || 0)
                  const sameAmount = Math.abs(net - mmTarget) < 0.005
                  return (
                    <tr key={c.buku_id} className={cn('border-b border-gray-100 last:border-b-0 hover:bg-gray-50', sameAmount && 'bg-brand-50/40')}>
                      <td className="px-3 py-2 text-gray-600">{formatDate(c.buku_tanggal)}</td>
                      <td className="px-3 py-2 font-mono text-gray-700">{c.buku_ref || '-'}</td>
                      <td className="px-3 py-2 text-gray-700 max-w-[280px] truncate" title={c.buku_keterangan || ''}>{c.buku_keterangan || '-'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-800">{Number(c.buku_debet) ? fmtRp(c.buku_debet) : '-'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-800">{Number(c.buku_kredit) ? fmtRp(c.buku_kredit) : '-'}</td>
                      <td className="px-3 py-2 text-center">
                        <Button size="sm" variant="outline" onClick={() => pickCandidate(c.buku_id)} disabled={mmSaving} style={{ zoom: '85%' }}>
                          Pilih
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={delConfirm}
        onClose={() => setDelConfirm(false)}
        onConfirm={handleDelete}
        title="Hapus Bank Statement"
        message="Yakin ingin menghapus statement ini beserta seluruh barisnya? Statement yang barisnya sudah ter-match tidak dapat dihapus — lepas match-nya dulu."
        confirmText="Hapus"
        variant="danger"
        loading={deleting}
      />
    </div>
  )
}
