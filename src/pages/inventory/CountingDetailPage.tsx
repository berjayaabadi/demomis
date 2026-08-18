import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft, RefreshCw, Printer, ClipboardCheck, Send, FileText, Download, Upload, BookText, ChevronDown, ChevronUp } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import { PageHeader } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import { SelectSearch, type SelectSearchOption } from '@/components/ui/select-search'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import Modal from '@/components/ui/modal'
import DataTable, { TABLE_ROW_HEIGHT, TABLE_FONT_SIZE } from '@/components/ui/data-table'
import { usePermissions } from '@/context/PermissionContext'
import {
  type CountingHeader, type CountingLine, type CountingAccountingRow,
  COUNTING_STATUS_BADGE, COUNTING_STATUS_LABEL,
  fmtNum, varianceColor, fetchAndPrintBlankCount, fetchAndPrintResults,
} from './counting-shared'

// ─── CountingDetailPage ─────────────────────────────────────────────────────
// Halaman penuh untuk isi hasil hitung 1 Counting — sebelumnya modal, dipindah
// ke halaman tersendiri supaya lebih leluasa mengisi worksheet yang bisa
// berbaris ratusan (semua gudang 1 cabang sekaligus, lihat generateWorksheet).
//   /inventory/counting/detail?counting_id=X
//
// Baris yang TIDAK diisi qty_counted DIPERBOLEHKAN — dianggap stok tidak
// berubah (tetap qty_sistem). Backend menolak hanya qty_counted negatif.

const MENU_LINK = '/inventory/counting'

export default function CountingDetailPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const countingId = searchParams.get('counting_id') ?? ''
  const { canDo } = usePermissions()
  const canUpdate = canDo(MENU_LINK, 'U')
  const canPost   = canDo(MENU_LINK, 'S')

  const [header, setHeader] = useState<CountingHeader | null>(null)
  const [lines, setLines]   = useState<CountingLine[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)
  const [saving, setSaving]   = useState(false)

  const [editedCounts, setEditedCounts] = useState<Record<string, string>>({})
  const [editedNotes, setEditedNotes]   = useState<Record<string, string>>({})

  const [postConfirm, setPostConfirm] = useState(false)
  const [postSaving, setPostSaving]   = useState(false)
  const [postMovementNameId, setPostMovementNameId] = useState('')
  const [movementJournalNames, setMovementJournalNames] = useState<SelectSearchOption[]>([])

  // Jurnal GL (buku_besar) hasil Post — ditelusuri langsung dari counting_no
  // (lihat gap #3: sebelumnya butuh 2 langkah lewat nomor Movement). Dimuat
  // on-demand (bukan sekaligus dgn detail) supaya halaman tetap ringan untuk
  // Counting yang belum di-Post (jurnalnya memang belum ada).
  const [accountingOpen, setAccountingOpen] = useState(false)
  const [accountingLoading, setAccountingLoading] = useState(false)
  const [accountingRows, setAccountingRows] = useState<CountingAccountingRow[]>([])
  const [accountingLoaded, setAccountingLoaded] = useState(false)

  // Presence: user LAIN yang sedang membuka form isi hasil hitung ini.
  const [editingBy, setEditingBy] = useState<string | null>(null)
  // Optimistic-lock: updated_at yang dilihat client saat form dibuka, dikirim
  // balik saat saveCounts() supaya server bisa deteksi tabrakan simpan.
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState('')

  const fetchDetail = useCallback(async () => {
    if (!countingId) { setError('Counting ID tidak ditemukan di URL.'); return }
    setLoading(true); setError(null)
    try {
      const r = await apiFetch<{ success: boolean; header: CountingHeader; lines: CountingLine[]; message?: string }>(
        `${API.countingDetail}?counting_id=${countingId}`
      )
      if (!r.success) { setError(r.message || 'Gagal memuat Counting.'); return }
      setHeader(r.header)
      setLines(r.lines ?? [])
      setEditedCounts({})
      setEditedNotes({})
      setExpectedUpdatedAt(r.header.updated_at ?? '')
      setAccountingLoaded(false)
      setAccountingRows([])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setLoading(false) }
  }, [countingId])

  useEffect(() => { fetchDetail() }, [fetchDetail])

  // ── Presence heartbeat ────────────────────────────────────────────────────
  // Selama halaman ini terbuka utk Counting yang masih bisa diedit, kabari
  // server berkala supaya user lain melihat penandanya. Interval < TTL server
  // (90 dtk) supaya presence tidak sempat basi sendiri saat halamannya masih terbuka.
  useEffect(() => {
    if (!countingId || !header || (header.status !== 'Draft' && header.status !== 'Counted')) return
    let cancelled = false

    const ping = () => {
      apiFetch<{ success: boolean; holder: { user_name: string } | null }>(
        API.countingPresence, { method: 'POST', body: toFormBody({ counting_id: countingId, action: 'touch' }) })
        .then((r) => { if (!cancelled && r.success) setEditingBy(r.holder?.user_name ?? null) })
        .catch(() => {})
    }
    ping()
    const timer = window.setInterval(ping, 30_000)

    return () => {
      cancelled = true
      window.clearInterval(timer)
      apiFetch(API.countingPresence, { method: 'POST', body: toFormBody({ counting_id: countingId, action: 'release' }) }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countingId, header?.status])

  function goBack() {
    navigate('/inventory/counting')
  }

  const isEditable = header && (header.status === 'Draft' || header.status === 'Counted')
  const hasUnsaved = Object.keys(editedCounts).length > 0 || Object.keys(editedNotes).length > 0

  // Baris yang belum diisi qty_counted SAMA SEKALI (bukan diisi sengaja =
  // qty_sistem) — diperbolehkan (dianggap stok tidak berubah), tapi user
  // wajib tahu SEBERAPA BANYAK baris yang diam-diam belum tersentuh sebelum
  // Post, supaya bukan kejutan setelah jurnal terlanjur dibuat.
  const notCountedIds = new Set(
    lines.filter((l) => {
      const v = l.detail_id in editedCounts ? editedCounts[l.detail_id] : (l.qty_counted ?? '')
      return v === '' || v === null
    }).map((l) => l.detail_id)
  )

  // $silent: dipakai openPost() saat menyimpan diam-diam sebelum Post — tanpa
  // toast sukses sendiri (Post punya konfirmasinya sendiri) dan loading state
  // dikelola pemanggil, bukan di sini. Return true/false = berhasil/tidak,
  // supaya pemanggil tahu apakah aman lanjut ke langkah berikutnya.
  async function saveCounts(markCounted: boolean, silent = false): Promise<boolean> {
    if (!countingId) return false
    const payload = lines.map((l) => ({
      detail_id: l.detail_id,
      qty_counted: l.detail_id in editedCounts ? editedCounts[l.detail_id] : (l.qty_counted ?? ''),
      keterangan: l.detail_id in editedNotes ? editedNotes[l.detail_id] : (l.keterangan ?? ''),
    }))

    if (!silent) setSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message?: string; status?: string; conflict?: boolean }>(
        API.countingSaveCounts,
        { method: 'POST', body: toFormBody({
          counting_id: countingId, mark_counted: markCounted ? '1' : '0', lines: JSON.stringify(payload),
          expected_updated_at: expectedUpdatedAt,
        }) }
      )
      if (!r.success) {
        toast.error(r.message || 'Gagal menyimpan.', r.conflict ? { duration: 10000 } : undefined)
        // Tabrakan simpan — muat ulang supaya expectedUpdatedAt & isi form
        // sinkron dgn data server terbaru sebelum user mencoba lagi.
        if (r.conflict) await fetchDetail()
        return false
      }
      if (!silent) toast.success(r.message || 'Tersimpan.')
      await fetchDetail()
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      return false
    } finally { if (!silent) setSaving(false) }
  }

  // Post SELALU didahului simpan diam-diam kalau ada perubahan belum tersimpan
  // (mis. hasil Import Excel yang baru ditinjau tapi belum ditekan Simpan) —
  // tanpa ini, Post akan memakai data LAMA di database dan koreksi dari
  // import/ketikan manual terakhir hilang tanpa peringatan. Sama pola dgn
  // MovementPage::handlePostClick() (simpan draft dulu, baru Post).
  async function openPost() {
    if (!header) return
    if (hasUnsaved) {
      setPostSaving(true)
      const ok = await saveCounts(header.status === 'Counted', true)
      setPostSaving(false)
      if (!ok) return
      // Silent save tetap perlu jejak yang terlihat — tanpa ini, perubahan
      // dari Import Excel/ketikan manual terkesan "menghilang begitu saja"
      // lalu tahu-tahu dialog Post sudah menampilkan angka baru.
      toast.info('Perubahan yang belum tersimpan otomatis disimpan sebelum Post.')
    }
    setPostMovementNameId('')
    setPostConfirm(true)
    apiFetch<{ success: boolean; results: { value: string; label: string }[] }>(
      `${API.countingJournalNames}?journal_type=Movement&branch=${header.cabang}`
    ).then((r) => setMovementJournalNames((r.results ?? []).map((n) => ({ value: String(n.value), label: n.label }))))
      .catch(() => setMovementJournalNames([]))
  }

  // ── Export / Import Excel ─────────────────────────────────────────────────
  // Export: unduh worksheet sbg .xlsx (kolom Detail ID WAJIB ikut — kunci
  // pencocokan baris saat diimpor balik, bukan kode produk yg bisa dobel
  // kalau 1 produk ada di beberapa gudang).
  // Import: file diupload ke server utk DIBACA & DIVALIDASI saja (tidak
  // langsung disimpan ke DB) — hasilnya dituang ke editedCounts/editedNotes
  // supaya user tetap sempat meninjau di grid sebelum menekan Simpan, sama
  // seperti kalau mengetik manual.
  const [exporting, setExporting] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importing, setImporting]   = useState(false)
  const [importResult, setImportResult] = useState<{ message: string; row_errors?: string[]; skipped_empty?: number; imported?: number } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  async function handleExport() {
    if (!countingId) return
    setExporting(true)
    try {
      const res = await fetch(`${API.countingExportWorksheet}?counting_id=${countingId}`, { credentials: 'include' })
      if (!res.ok) { toast.error('Gagal mengunduh worksheet.'); return }
      const blob = await res.blob()
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href; a.download = `counting_${header?.counting_no ?? countingId}.xlsx`
      document.body.appendChild(a); a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(href)
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally { setExporting(false) }
  }

  function openImport() {
    setImportResult(null)
    setImportOpen(true)
  }

  async function toggleAccounting() {
    if (accountingOpen) { setAccountingOpen(false); return }
    setAccountingOpen(true)
    if (accountingLoaded || !countingId) return
    setAccountingLoading(true)
    try {
      const r = await apiFetch<{ success: boolean; rows?: CountingAccountingRow[]; message?: string }>(
        `${API.countingAccounting}?counting_id=${countingId}`
      )
      setAccountingRows(r.rows ?? [])
      setAccountingLoaded(true)
    } catch {
      toast.error('Gagal memuat jurnal.')
    } finally { setAccountingLoading(false) }
  }

  async function handleImportFile(file: File) {
    if (!countingId) return
    setImporting(true)
    setImportResult(null)
    try {
      const fd = new FormData()
      fd.append('counting_id', countingId)
      fd.append('file', file)
      const r = await apiFetch<{
        success: boolean; message: string
        lines?: { detail_id: number; qty_counted: number | ''; keterangan: string }[]
        imported?: number; row_errors?: string[]; skipped_empty?: number
      }>(API.countingImportCounts, { method: 'POST', body: fd })

      setImportResult({ message: r.message, row_errors: r.row_errors, skipped_empty: r.skipped_empty, imported: r.imported })
      if (!r.success) { toast.error(r.message ?? 'Gagal import.'); return }

      // Tuang hasil ke editedCounts/editedNotes (staged) — BELUM disimpan.
      // Baris yang tidak disebut di file TIDAK disentuh (tetap isi sebelumnya).
      const counts: Record<string, string> = {}
      const notes: Record<string, string> = {}
      for (const l of r.lines ?? []) {
        counts[String(l.detail_id)] = l.qty_counted === '' ? '' : String(l.qty_counted)
        if (l.keterangan) notes[String(l.detail_id)] = l.keterangan
      }
      setEditedCounts((prev) => ({ ...prev, ...counts }))
      setEditedNotes((prev) => ({ ...prev, ...notes }))
      toast.success(`${r.imported ?? 0} baris dimuat dari file — tinjau lalu tekan Simpan.`)
      if (!r.row_errors?.length) setImportOpen(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally {
      setImporting(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function confirmPost() {
    if (!header) return
    if (!postMovementNameId) { toast.error('Journal Name Movement tujuan wajib dipilih.'); return }

    setPostSaving(true)
    try {
      const r = await apiFetch<{ success: boolean; message?: string; warning?: string | null }>(
        API.countingPost,
        { method: 'POST', body: toFormBody({ counting_id: countingId, movement_journal_name_id: postMovementNameId }) }
      )
      if (!r.success) { toast.error(r.message || 'Gagal mem-Post Counting.'); return }
      toast.success(r.message || 'Counting berhasil di-Post.')
      if (r.warning) toast.warning(r.warning, { duration: 10000 })
      setPostConfirm(false)
      fetchDetail()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
    } finally { setPostSaving(false) }
  }

  return (
    <div className="p-3 sm:p-4 h-full flex flex-col min-w-0">
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Counting', href: '#' }, { label: header?.counting_no || '...' }]}
        title={
          <div className="flex items-center gap-3">
            <button type="button" onClick={goBack} className="p-1.5 -ml-1.5 rounded hover:bg-gray-100 text-gray-500" title="Kembali">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <span>{header?.counting_no || 'Counting'}</span>
            {header && (
              <span className={cn('px-2 py-0.5 rounded text-[12px] font-medium', COUNTING_STATUS_BADGE[header.status])}>
                {COUNTING_STATUS_LABEL[header.status]}
              </span>
            )}
          </div>
        }
        right={
          <div className="flex items-center gap-2">
            {header && (
              <button type="button" onClick={() => fetchAndPrintBlankCount(header.counting_id)} className="p-1.5 text-gray-400 hover:text-gray-700" title="Cetak Blanko Hitung (kosong)">
                <Printer className="w-4 h-4" />
              </button>
            )}
            {header && (
              <Button variant="outline" size="sm" icon={<FileText className="w-3.5 h-3.5" />} onClick={() => fetchAndPrintResults(header.counting_id)}>
                Cetak Hasil
              </Button>
            )}
            {header && (
              <Button variant="outline" size="sm" icon={<Download className="w-3.5 h-3.5" />} onClick={handleExport} loading={exporting}>
                Export Excel
              </Button>
            )}
            {header && header.movement_journal_id && (
              <Button
                variant="outline" size="sm"
                icon={<BookText className="w-3.5 h-3.5" />}
                onClick={toggleAccounting}
              >
                Jurnal GL {accountingOpen ? <ChevronUp className="w-3 h-3 inline ml-0.5" /> : <ChevronDown className="w-3 h-3 inline ml-0.5" />}
              </Button>
            )}
            {header && isEditable && canUpdate && (
              <Button variant="outline" size="sm" icon={<Upload className="w-3.5 h-3.5" />} onClick={openImport}>
                Import Excel
              </Button>
            )}
            <button type="button" onClick={fetchDetail} className="p-1.5 text-gray-400 hover:text-gray-700" title="Refresh">
              <RefreshCw className={cn('w-4 h-4', loading && 'animate-spin')} />
            </button>
          </div>
        }
      />

      {error && (
        <p className="text-[13px] text-red-500 bg-red-50 border border-red-100 rounded px-3 py-2 mb-3">{error}</p>
      )}

      {/* Peringatan Counting sedang dibuka user lain. Sengaja TIDAK mengunci
          form: presence bersifat advisory (heartbeat bisa basi/salah), dan
          penolakan yang benar-benar mengikat sudah dilakukan server saat
          Simpan lewat optimistic lock (expected_updated_at). */}
      {editingBy && (
        <div className="flex items-start gap-2 px-3 py-2 mb-3 bg-amber-50 border border-amber-200 rounded text-[12.5px] text-amber-800">
          <span>
            Counting ini sedang dibuka oleh <b>{editingBy}</b>. Anda tetap bisa mengisi,
            tetapi bila dia menyimpan lebih dulu, perubahan Anda akan ditolak saat Simpan.
          </span>
        </div>
      )}

      {header && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3 text-[12px] flex-shrink-0">
          <div className="border border-gray-200 rounded-lg px-3 py-2">
            <div className="text-gray-400">Tanggal</div>
            <div className="text-gray-800 font-medium">{formatDate(header.counting_date)}</div>
          </div>
          <div className="border border-gray-200 rounded-lg px-3 py-2">
            <div className="text-gray-400">Deskripsi</div>
            <div className="text-gray-800 font-medium truncate" title={header.description ?? undefined}>{header.description || '-'}</div>
          </div>
          <div className="border border-gray-200 rounded-lg px-3 py-2">
            <div className="text-gray-400" title="Nilai di sini memakai average cost saat worksheet dibuat/terakhir Simpan — INDIKATIF. Nilai final yang mengikat ada di jurnal/Buku Besar setelah Post (average cost bisa berbeda kalau ada pembelian di antaranya).">
              Selisih Qty / Nilai <span className="text-gray-300">(indikatif)</span>
            </div>
            <div className={cn('font-medium tabular-nums', varianceColor(header.total_variance_qty))}>
              {fmtNum(header.total_variance_qty)} · {fmtNum(header.total_variance_value)}
            </div>
          </div>
          <div className="border border-gray-200 rounded-lg px-3 py-2">
            <div className="text-gray-400">Snapshot Qty Sistem</div>
            <div className="text-gray-800 font-medium">{header.snapshot_at ? formatDateTime(header.snapshot_at) : '-'}</div>
          </div>
        </div>
      )}

      {notCountedIds.size > 0 && (
        <div className="flex items-start gap-2 px-3 py-2 mb-3 bg-amber-50 border border-amber-200 rounded text-[12.5px] text-amber-800 flex-shrink-0">
          <span>
            <b>{notCountedIds.size}</b> dari {lines.length} baris belum diisi Qty Fisik — dianggap stok TIDAK berubah
            (tetap sesuai Qty Sistem), BUKAN berarti sudah dicek dan hasilnya nihil. Pastikan ini disengaja sebelum
            menandai selesai / Post.
          </span>
        </div>
      )}

      {header?.movement_no && (
        <p className="text-[12px] text-blue-600 mb-3 flex-shrink-0">
          Movement penyesuaian: <span className="font-mono">{header.movement_no}</span>
          {header.movement_status === 'Posted' && ' — sudah diposting, stok & average cost sudah disesuaikan.'}
          {header.movement_status === 'Waiting Approval' && ' — menunggu approval sebelum stok benar-benar disesuaikan. Approve dari modul Movement, atau tekan Post lagi di sini untuk memeriksa statusnya.'}
          {header.movement_status === 'Not Posted' && ' — belum berhasil diposting. Tekan Post lagi untuk mencoba ulang.'}
          {header.movement_status === 'Reversed' && ' — sudah di-reverse dari modul Movement.'}
        </p>
      )}

      {accountingOpen && (
        <div className="border border-gray-200 rounded-lg mb-3 flex-shrink-0 overflow-hidden">
          {accountingLoading ? (
            <p className="py-5 text-center text-[12px] text-gray-400">Memuat jurnal...</p>
          ) : accountingRows.length === 0 ? (
            <p className="py-5 text-center text-[12px] text-gray-400">Belum ada jurnal untuk Counting ini.</p>
          ) : (
            <div className="overflow-x-auto max-h-[280px] overflow-y-auto">
              <table className="w-full text-[12.5px]">
                <thead className="sticky top-0 bg-gray-50/90 backdrop-blur-sm">
                  <tr className="border-b border-gray-200 text-[11px] text-gray-500 uppercase tracking-wide">
                    <th className="text-left px-2.5 py-1.5 font-medium">Tanggal</th>
                    <th className="text-left px-2.5 py-1.5 font-medium">No. Voucher</th>
                    <th className="text-left px-2.5 py-1.5 font-medium">Akun</th>
                    <th className="text-left px-2.5 py-1.5 font-medium">Departemen</th>
                    <th className="text-left px-2.5 py-1.5 font-medium">Keterangan</th>
                    <th className="text-right px-2.5 py-1.5 font-medium">Debet</th>
                    <th className="text-right px-2.5 py-1.5 font-medium">Kredit</th>
                  </tr>
                </thead>
                <tbody>
                  {accountingRows.map((r, i) => (
                    <tr key={i} className="border-b border-gray-100 last:border-b-0">
                      <td className="px-2.5 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(r.buku_tanggal)}</td>
                      <td className="px-2.5 py-1.5 font-mono text-brand-600 whitespace-nowrap">{r.voucher_no || '-'}</td>
                      <td className="px-2.5 py-1.5 whitespace-nowrap">
                        <span className="font-mono text-gray-500 mr-1">{r.buku_akun_kode}</span>{r.akun_nama ?? '-'}
                      </td>
                      <td className="px-2.5 py-1.5 text-gray-500 whitespace-nowrap">{r.departemen_nama || '-'}</td>
                      <td className="px-2.5 py-1.5 text-gray-600">{r.buku_keterangan ?? '-'}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{Number(r.buku_debet) ? Number(r.buku_debet).toLocaleString('id-ID') : '-'}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{Number(r.buku_kredit) ? Number(r.buku_kredit).toLocaleString('id-ID') : '-'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-gray-50/60 border-t border-gray-200 font-medium">
                    <td colSpan={5} className="px-2.5 py-1.5 text-right text-[11px] text-gray-500 uppercase tracking-wide">Total</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{accountingRows.reduce((s, r) => s + (Number(r.buku_debet) || 0), 0).toLocaleString('id-ID')}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">{accountingRows.reduce((s, r) => s + (Number(r.buku_kredit) || 0), 0).toLocaleString('id-ID')}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="relative z-0 flex-1 min-h-0 flex flex-col min-w-0">
        <DataTable<CountingLine>
          className="border border-gray-200 rounded-lg"
          rowHeight={TABLE_ROW_HEIGHT}
          fontSize={TABLE_FONT_SIZE}
          loading={loading}
          data={lines}
          rowKey={(l) => l.detail_id}
          emptyMessage="Worksheet kosong."
          columns={[
            { key: 'line_number', header: '#', className: 'w-[48px]', cell: (l) => <span className="text-gray-400">{l.line_number}</span> },
            { key: 'gudang', header: 'Gudang', className: 'w-[130px]', cell: (l) => <span className="text-gray-600 text-xs">{l.gudang_nama || l.gudang}</span> },
            { key: 'produk_kode', header: 'Kode', className: 'w-[110px]', cell: (l) => <span className="font-mono text-xs text-gray-600">{l.produk_kode}</span> },
            { key: 'produk_nama', header: 'Nama Produk', cell: (l) => <span className="text-gray-800">{l.produk_nama}</span> },
            { key: 'satuan_nama', header: 'Satuan', className: 'w-[90px]', cell: (l) => <span className="text-gray-500">{l.satuan_nama || '-'}</span> },
            { key: 'qty_sistem', header: 'Qty Sistem', className: 'w-[110px]', align: 'right', cell: (l) => <span className="tabular-nums text-gray-600">{fmtNum(l.qty_sistem)}</span> },
            {
              key: 'qty_counted', header: 'Qty Fisik', className: 'w-[120px]', align: 'right',
              cell: (l) => isEditable ? (
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={l.detail_id in editedCounts ? editedCounts[l.detail_id] : (l.qty_counted ?? '')}
                  onChange={(e) => setEditedCounts((prev) => ({ ...prev, [l.detail_id]: e.target.value }))}
                  className={cn(
                    'w-full h-7 px-1.5 text-right text-[12px] border rounded outline-none focus:border-brand-400 tabular-nums',
                    notCountedIds.has(l.detail_id) ? 'border-amber-300 bg-amber-50' : 'border-gray-300'
                  )}
                  placeholder="belum dihitung"
                />
              ) : <span className="tabular-nums text-gray-700">{fmtNum(l.qty_counted)}</span>,
            },
            {
              key: 'qty_variance', header: 'Selisih', className: 'w-[100px]', align: 'right',
              cell: (l) => {
                const v = l.detail_id in editedCounts
                  ? (editedCounts[l.detail_id] === '' ? null : parseFloat(editedCounts[l.detail_id]) - l.qty_sistem)
                  : l.qty_variance
                return <span className={cn('tabular-nums font-medium', varianceColor(v))}>{v == null ? '-' : fmtNum(v)}</span>
              },
            },
            {
              key: 'keterangan', header: 'Keterangan', className: 'w-[220px]',
              cell: (l) => isEditable ? (
                <input
                  type="text"
                  value={l.detail_id in editedNotes ? editedNotes[l.detail_id] : (l.keterangan ?? '')}
                  onChange={(e) => setEditedNotes((prev) => ({ ...prev, [l.detail_id]: e.target.value }))}
                  className="w-full h-7 px-1.5 text-[12px] border border-gray-300 rounded outline-none focus:border-brand-400"
                  placeholder="opsional"
                />
              ) : <span className="text-gray-500 text-[12px]">{l.keterangan || '-'}</span>,
            },
          ]}
        />
      </div>

      <div className="flex items-center justify-between gap-2 pt-3 flex-shrink-0">
        <span className="text-[11px] text-gray-400">
          Baris yang tidak diisi dianggap stok tidak berubah (tetap sesuai qty sistem). Qty hasil hitung tidak boleh negatif.
        </span>
        <div className="flex items-center gap-2">
          {isEditable && canUpdate && (
            <>
              <Button variant="outline" onClick={() => saveCounts(false)} loading={saving} disabled={!hasUnsaved}>
                Simpan
              </Button>
              <Button icon={<ClipboardCheck className="w-3.5 h-3.5" />} onClick={() => saveCounts(true)} loading={saving}>
                Tandai Selesai Dihitung
              </Button>
            </>
          )}
          {header?.status === 'Counted' && canPost && (
            <Button icon={<Send className="w-3.5 h-3.5" />} onClick={openPost} loading={postSaving}>
              Post
            </Button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={postConfirm}
        onClose={() => !postSaving && setPostConfirm(false)}
        onConfirm={confirmPost}
        loading={postSaving}
        title="Post Counting?"
        confirmText="Ya, Post"
        message={
          header && (
            <div className="flex flex-col gap-3">
              <p>
                Counting <strong>{header.counting_no}</strong> memiliki selisih{' '}
                <strong className={varianceColor(header.total_variance_qty)}>{fmtNum(header.total_variance_qty)}</strong> qty.
                Baris berselisih akan diterjemahkan menjadi 1 Movement journal dan LANGSUNG diposting —
                stok, average cost, dan jurnal akuntansi akan disesuaikan seketika. Kalau cabang ini
                punya approval workflow aktif untuk Movement, journal-nya akan menunggu approval dulu.
              </p>
              {notCountedIds.size > 0 && (
                <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                  <b>{notCountedIds.size}</b> baris masih belum diisi Qty Fisik dan akan dianggap TIDAK berselisih
                  (stok tetap = qty sistem). Batalkan dulu kalau baris itu sebenarnya belum sempat dicek.
                </p>
              )}
              <div>
                <label className="block text-gray-600 mb-1 text-[12px]">Journal Name Movement tujuan</label>
                <SelectSearch
                  value={postMovementNameId}
                  onChange={setPostMovementNameId}
                  options={movementJournalNames}
                  placeholder="Pilih Journal Name Movement..."
                />
              </div>
            </div>
          )
        }
      />

      <Modal
        open={importOpen}
        onClose={() => !importing && setImportOpen(false)}
        title="Import Excel"
        subtitle={header?.counting_no}
        width={520}
        bodyPadding
        centered
        zoom={0.9}
        footer={
          <div className="flex items-center gap-2" style={{ zoom: '95%' }}>
            <Button variant="outline" onClick={() => setImportOpen(false)} disabled={importing}>Tutup</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3 text-theme-sm">
          <p className="text-gray-600">
            Unggah file .xlsx hasil <b>Export Excel</b> yang sudah diisi kolom
            <b> Qty Fisik</b>. Kolom <b>Detail ID</b> wajib tetap ada — jangan
            menyusun ulang kolom atau baris.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xlsm"
            disabled={importing}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportFile(f) }}
            className="text-[12px]"
          />
          {importing && <p className="text-gray-400 text-[12px]">Memproses file...</p>}
          {importResult && (
            <div className="text-[12px] border border-gray-200 rounded-lg p-2.5 bg-gray-50">
              <p className="text-gray-700">{importResult.message}</p>
              {!!importResult.skipped_empty && (
                <p className="text-gray-500 mt-1">{importResult.skipped_empty} baris kosong dilewati.</p>
              )}
              {!!importResult.row_errors?.length && (
                <ul className="mt-1.5 space-y-0.5 max-h-[160px] overflow-y-auto">
                  {importResult.row_errors.map((e, i) => (
                    <li key={i} className="text-red-600">{e}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </Modal>
    </div>
  )
}
