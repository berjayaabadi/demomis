import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft, RefreshCw, ListOrdered, Paperclip, Printer, FileText, History } from 'lucide-react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime } from '@/lib/date'
import { PageHeader } from '@/components/ui/page-layout'
import { Button } from '@/components/ui/button'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AuditTrailModal from '@/components/ui/audit-trail-modal'
import { TABLE_FONT_SIZE } from '@/components/ui/data-table'
import {
  type TransferHeader, type TransferLine, type Attachment,
  STATUS_BADGE, STATUS_LABEL, fmtNum, fmtFileSize, fetchAndPrintTransfer,
} from './transfer-shared'

// ─── TransferDetailPage ────────────────────────────────────────────────────
// Versi HALAMAN (bukan modal) dari detail dokumen Transfer — dibuka dari
// TransferPage saat no. transfer diklik untuk dokumen Posted/Reversed:
//   /inventory/transfer/detail?transfer_id=X
//
// Layout mengikuti pola InventoryDetailPage ("Inventory 360"): PageHeader +
// tombol Kembali (navigate(-1)), tab bar, lalu satu area scroll penuh. Bedanya
// isinya dokumen Transfer, bukan kartu produk.
//
// Transfer Draft TIDAK diarahkan ke sini — draft tetap dibuka sbg modal form
// edit di TransferPage, sebab yang dibutuhkan di sana mengubah, bukan melihat.
//
// transfer_id diambil dari query param (bukan prop) supaya halaman ini bisa
// di-bookmark / di-refresh & tetap memuat dokumen yang sama.

type TabKey = 'lines' | 'attachment'

interface GudangOption { value: string; label: string }

export default function TransferDetailPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const transferId = searchParams.get('transfer_id') ?? ''

  const [tab, setTab] = useState<TabKey>('lines')

  const [header, setHeader]   = useState<TransferHeader | null>(null)
  const [lines, setLines]     = useState<TransferLine[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const [gudangOpts, setGudangOpts] = useState<GudangOption[]>([])
  const [attachments, setAttachments] = useState<Attachment[]>([])

  // Baris terpilih → panel deskripsi di bawah tabel (gaya AX line details).
  // Simpan line_id (bukan index) supaya pilihan tidak meleset saat data dimuat ulang.
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null)

  const [reverseConfirm, setReverseConfirm] = useState(false)
  const [reversing, setReversing]           = useState(false)
  const [auditOpen, setAuditOpen]           = useState(false)

  // ── Muat dokumen ──
  const fetchDetail = useCallback(async () => {
    if (!transferId) { setError('Transfer ID tidak ditemukan di URL.'); return }
    setLoading(true); setError(null)
    try {
      const r = await apiFetch<{ success: boolean; header: TransferHeader; lines: TransferLine[]; message?: string }>(
        API.inventoryTransferDetail + `?transfer_id=${transferId}`)
      if (!r.success) { setError(r.message || 'Gagal memuat detail transfer.'); return }
      setHeader(r.header); setLines(r.lines ?? [])
      // Pertahankan baris yang sedang dipilih bila masih ada (mis. setelah
      // Reverse / muat ulang); kalau tidak, jatuh ke baris pertama.
      setSelectedLineId(prev =>
        prev && (r.lines ?? []).some(l => String(l.line_id) === prev)
          ? prev
          : (r.lines?.length ? String(r.lines[0].line_id) : null))
    } catch { setError('Gagal memuat detail transfer.') }
    finally { setLoading(false) }
  }, [transferId])

  useEffect(() => { fetchDetail() }, [fetchDetail])

  // ── Lampiran ──
  const fetchAttachments = useCallback(async () => {
    if (!transferId) return
    try {
      const r = await apiFetch<{ success: boolean; results: Attachment[] }>(
        API.inventoryTransferAttachmentList + `?transfer_id=${transferId}`)
      if (r.success) setAttachments(r.results ?? [])
    } catch { /* lampiran opsional — diamkan bila gagal */ }
  }, [transferId])

  useEffect(() => { fetchAttachments() }, [fetchAttachments])

  // ── Nama gudang (baris hanya menyimpan kode) ──
  useEffect(() => {
    const cab = header?.cabang
    if (!cab) return
    apiFetch<{ success: boolean; results: { gudang_kode: string; gudang_nama: string }[] }>(
      API.gudangList, { method: 'POST', body: toFormBody({ cabang: cab, limit: '200' }) })
      .then(r => { if (r.success) setGudangOpts(r.results.map(g => ({ value: g.gudang_kode, label: g.gudang_nama || g.gudang_kode }))) })
      .catch(() => {})
  }, [header?.cabang])

  const gudangLabel = (kode: string) => gudangOpts.find(g => g.value === kode)?.label ?? kode
  const selectedLine = lines.find(l => String(l.line_id) === selectedLineId) ?? null

  // ── Reverse ──
  async function handleReverse() {
    if (!header) return
    setReversing(true)
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(API.inventoryTransferReverse, {
        method: 'POST', body: toFormBody({ transfer_id: header.transfer_id }),
      })
      if (!r.success) { toast.error(r.message ?? 'Gagal reverse.'); return }
      toast.success(r.message)
      setReverseConfirm(false)
      fetchDetail()
    } catch { toast.error('Gagal reverse transfer.') }
    finally { setReversing(false) }
  }

  const thCls = 'text-left px-3 py-2.5 font-medium text-[11px] tracking-wide text-gray-800 uppercase whitespace-nowrap bg-white'

  return (
    <div className="p-3 sm:p-4 pb-4 h-full flex flex-col min-w-0" style={{ zoom: '110%' }}>
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', href: '#' }, { label: 'Transfer', href: '#' }, { label: 'Detail' }]}
        title={
          <span className="flex items-center gap-3">
            <button type="button" onClick={() => navigate(-1)} title="Kembali"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:text-gray-700 transition-colors flex-shrink-0">
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span>Detail Transfer</span>
          </span>
        }
        right={
          /* Aksi dokumen ditaruh di header, bukan sebagai baris terpisah di
             bawah — baris bawah itu flex-shrink-0 dan ikut memakan jatah tinggi
             tabel Lines, membuat barisnya penyet di layar pendek. */
          <span className="flex items-center gap-2">
            <span className="text-[13px] text-gray-900 font-medium">{header?.transfer_number ?? '-'}</span>
            {header && (
              <span className={cn('inline-block px-1.5 py-0.5 rounded text-[11px] font-medium',
                STATUS_BADGE[header.status] ?? 'bg-gray-100 text-gray-700')}>
                {STATUS_LABEL[header.status] ?? header.status}
              </span>
            )}
            {header && (
              <span className="flex items-center gap-2 ml-1 pl-2 border-l border-gray-200">
                {header.status === 'Posted' && (
                  <Button variant="danger" size="sm" onClick={() => setReverseConfirm(true)}>Reverse</Button>
                )}
                {(header.status === 'Posted' || header.status === 'Reversed') && (
                  <Button variant="outline" size="sm" className="gap-1.5"
                    onClick={() => fetchAndPrintTransfer(String(header.transfer_id))}>
                    <Printer size={14} /> Cetak
                  </Button>
                )}
              </span>
            )}
          </span>
        }
      />

      {/* ── Ringkasan header dokumen ── */}
      {header && (
        <div className="flex-shrink-0 mb-3 border border-gray-200 rounded-lg bg-white px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
          <div><p className="text-[11px] text-gray-400 mb-0.5">Tanggal</p><p className="text-[13px] font-medium text-gray-800">{formatDate(header.transfer_date)}</p></div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Journal Name</p><p className="text-[13px] font-medium text-gray-800">{header.journal_name || '-'}</p></div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Cabang</p><p className="text-[13px] font-medium text-gray-800">{header.cabang || '-'}</p></div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Financial Voucher</p><p className="text-[13px] font-mono text-gray-700">{header.voucher_no || '-'}</p></div>

          <div className="col-span-2"><p className="text-[11px] text-gray-400 mb-0.5">Deskripsi</p><p className="text-[13px] text-gray-700">{header.description || '-'}</p></div>
          <div><p className="text-[11px] text-gray-400 mb-0.5">Dibuat Oleh</p><p className="text-[13px] text-gray-700">{header.created_by || '-'}</p><p className="text-[11px] text-gray-400">{formatDateTime(header.created_at)}</p></div>
          <div>
            {header.reversed_by ? (
              <>
                <p className="text-[11px] text-gray-400 mb-0.5">Reversed Oleh</p>
                <p className="text-[13px] text-red-600">{header.reversed_by}</p>
                <p className="text-[11px] text-gray-400">{formatDateTime(header.reversed_at)}</p>
              </>
            ) : header.posted_by ? (
              <>
                <p className="text-[11px] text-gray-400 mb-0.5">Posted Oleh</p>
                <p className="text-[13px] text-gray-700">{header.posted_by}</p>
                <p className="text-[11px] text-gray-400">{formatDateTime(header.posted_at)}</p>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* ── Tabs ── */}
      <div className="flex items-center gap-5 border-b border-gray-200 flex-shrink-0 mb-3">
        {([
          { key: 'lines',      label: 'Lines',    icon: <ListOrdered className="w-3.5 h-3.5" /> },
          { key: 'attachment', label: 'Lampiran', icon: <Paperclip className="w-3.5 h-3.5" /> },
        ] as const).map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={cn('pb-2 flex items-center gap-1.5 text-[13px] font-medium border-b-2 transition-colors',
              tab === t.key ? 'border-brand-600 text-brand-600' : 'border-transparent text-gray-500 hover:text-gray-700')}>
            {t.icon}{t.label}
            {t.key === 'attachment' && attachments.length > 0 && (
              <span className="ml-0.5 px-1.5 rounded-full bg-gray-100 text-gray-600 text-[10px]">{attachments.length}</span>
            )}
          </button>
        ))}
        <div className="flex-1" />
        <button type="button" onClick={() => setAuditOpen(true)}
          className="pb-2 flex items-center gap-1 text-[11px] text-gray-400 hover:text-brand-600" title="Riwayat perubahan">
          <History className="w-3.5 h-3.5" /> Audit
        </button>
        <button type="button" onClick={() => { fetchDetail(); fetchAttachments() }}
          className="pb-2 text-gray-400 hover:text-brand-600" title="Muat ulang">
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* ── Tab: Lines ── */}
      {tab === 'lines' && (
        <>
        {/* Area yang menggulung saat item banyak (header kolom sticky di atas,
            baris Total sticky di bawah). min-h hanya lantai bawah — tabel tetap
            memakai seluruh sisa tinggi lewat flex-1 saat layar cukup panjang. */}
        <div className="flex-1 min-h-[40vh] overflow-y-auto scrollbar-thin border border-gray-200 rounded-lg bg-white" style={{ zoom: '90%' }}>
          {loading ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Memuat...</div>
          ) : error ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-red-500">{error}</div>
          ) : lines.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-[13px] text-gray-400">Tidak ada baris item.</div>
          ) : (
            <table className="w-full border-collapse" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
              <thead className="sticky top-0 z-[1]">
                <tr className="bg-white border-b border-gray-200">
                  <th className={cn(thCls, 'w-10 text-center')}>#</th>
                  <th className={thCls}>Kode</th>
                  <th className={thCls}>Produk</th>
                  <th className={thCls}>Satuan</th>
                  <th className={thCls}>Gudang Asal</th>
                  <th className={thCls}>Gudang Tujuan</th>
                  <th className={cn(thCls, 'text-right')}>Qty</th>
                  <th className={thCls}>Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((ln, i) => (
                  <tr key={ln.line_id}
                    onClick={() => setSelectedLineId(String(ln.line_id))}
                    className={cn('border-b border-gray-100 last:border-b-0 cursor-pointer',
                      String(ln.line_id) === selectedLineId ? 'bg-brand-50/70' : 'hover:bg-gray-50')}>
                    <td className="px-3 py-2 text-center text-gray-400 text-[11px]">{i + 1}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <button type="button"
                        onClick={e => { e.stopPropagation(); navigate(`/inventory/detail?produk_id=${ln.produk_id}&kode=${encodeURIComponent(ln.produk_kode)}&nama=${encodeURIComponent(ln.produk_nama)}&cabang=${encodeURIComponent(header?.cabang ?? '')}`) }}
                        className="font-mono text-brand-600 hover:underline"
                        title="Lihat Inventory 360 (kartu average cost & on-hand)">
                        {ln.produk_kode || '-'}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-gray-800">{ln.produk_nama}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{ln.satuan_nama || '-'}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{gudangLabel(ln.gudang_asal)}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{gudangLabel(ln.gudang_tujuan)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium text-gray-900 whitespace-nowrap">{fmtNum(ln.qty)}</td>
                    <td className="px-3 py-2 text-gray-500 max-w-[220px] truncate" title={ln.keterangan || undefined}>{ln.keterangan || '-'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0">
                <tr className="bg-gray-50 border-t border-gray-200">
                  <td colSpan={6} className="px-3 py-2 text-right text-[11px] text-gray-500 font-medium uppercase tracking-wide">Total Qty</td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold text-gray-900">{fmtNum(header?.total_qty)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          )}
        </div>

        {/* ── Deskripsi baris terpilih (gaya "line details" AX) ──
              Terisi otomatis saat baris tabel di atas diklik. LOT ID, Financial
              Voucher & Satuan/Jumlah dasar berasal dari kartu stok hasil Post —
              karena itu kosong ('-') selama dokumen belum diposting. */}
        {/* Sengaja dibuat RINGKAS (padding kecil, 5 field sejajar 1 baris) supaya
            sisa tinggi jatuh ke tabel Lines di atas — itu yang isinya bisa banyak
            & perlu enak dibaca; panel ini cuma menampilkan 1 baris terpilih. */}
        {selectedLine && (
          <div className="flex-shrink-0 mt-2 mb-3 border border-gray-200 rounded-lg bg-white">
            <div className="px-3 py-1.5 border-b border-gray-200 bg-gray-50/70 rounded-t-lg flex items-center gap-2">
              <span className="text-[11px] font-semibold text-gray-600 uppercase tracking-wide">Detail Baris</span>
              <span className="text-[12px] text-gray-500 truncate">
                {selectedLine.produk_kode ? `[${selectedLine.produk_kode}] ` : ''}{selectedLine.produk_nama}
              </span>
            </div>
            <div className="px-4 py-2 grid grid-cols-3 sm:grid-cols-5 gap-x-4 gap-y-2">
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">LOT ID</p>
                <p className="text-[13px] font-mono text-gray-800">{selectedLine.lot_id || '-'}</p>
              </div>
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">Financial Voucher</p>
                <p className="text-[13px] font-mono text-gray-800">{selectedLine.voucher_no || '-'}</p>
              </div>
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">Satuan</p>
                <p className="text-[13px] text-gray-800">
                  {selectedLine.satuan_dasar || selectedLine.satuan_nama || '-'}
                  {/* Satuan input user berbeda dari satuan dasar stok → tampilkan
                      keduanya, supaya angka Jumlah di sebelah tidak membingungkan. */}
                  {selectedLine.satuan_dasar && selectedLine.satuan_nama
                    && selectedLine.satuan_dasar !== selectedLine.satuan_nama && (
                    <span className="ml-1 text-[11px] text-gray-400">(input: {selectedLine.satuan_nama})</span>
                  )}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">Jumlah</p>
                <p className="text-[13px] tabular-nums font-medium text-gray-900">
                  {fmtNum(selectedLine.qty_dasar ?? selectedLine.qty)}
                  {selectedLine.qty_dasar != null && Number(selectedLine.qty_dasar) !== Number(selectedLine.qty) && (
                    <span className="ml-1 text-[11px] text-gray-400">(input: {fmtNum(selectedLine.qty)})</span>
                  )}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-gray-400 mb-0.5">Date</p>
                <p className="text-[13px] text-gray-800">
                  {formatDate(selectedLine.posted_date || header?.transfer_date || '')}
                </p>
              </div>
            </div>
          </div>
        )}
        </>
      )}

      {/* ── Tab: Lampiran (read-only — upload/hapus hanya saat Draft di form) ── */}
      {/* Tab ini tidak punya panel Detail Baris di bawahnya, jadi tabelnya boleh
          lebih tinggi lagi daripada tab Lines. */}
      {tab === 'attachment' && (
        <div className="flex-1 min-h-[60vh] overflow-y-auto scrollbar-thin border border-gray-200 rounded-lg bg-white" style={{ zoom: '90%' }}>
          {attachments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 gap-1 text-[13px] text-gray-400">
              <Paperclip className="w-5 h-5 text-gray-300" />
              Tidak ada lampiran.
              <span className="text-[11px]">Lampiran hanya bisa ditambah selagi transfer masih Draft.</span>
            </div>
          ) : (
            <table className="w-full border-collapse" style={{ fontSize: TABLE_FONT_SIZE, fontFamily: 'Inter, sans-serif', color: '#0f0f0f' }}>
              <thead className="sticky top-0 z-[1]">
                <tr className="bg-white border-b border-gray-200">
                  <th className={thCls}>Nama File</th>
                  <th className={thCls}>Ukuran</th>
                  <th className={thCls}>Diunggah Oleh</th>
                  <th className={thCls}>Waktu</th>
                </tr>
              </thead>
              <tbody>
                {attachments.map(att => (
                  <tr key={att.attachment_id} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50">
                    <td className="px-3 py-2">
                      <a href={`${API.inventoryTransferAttachmentServe}?attachment_id=${att.attachment_id}`}
                        target="_blank" rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-brand-600 hover:underline">
                        <FileText className="w-3.5 h-3.5 flex-shrink-0" />
                        {att.file_name}
                      </a>
                    </td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{fmtFileSize(att.file_size)}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{att.uploaded_by || '-'}</td>
                    <td className="px-3 py-2 text-gray-400 text-[11px] whitespace-nowrap">{formatDateTime(att.uploaded_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Baris aksi bawah DIHAPUS — tombolnya sudah pindah ke PageHeader supaya
          tabel Lines dapat tinggi penuh. "Kembali" tetap tersedia sbg panah di
          samping judul, jadi tidak ada aksi yang hilang. */}

      <ConfirmDialog
        open={reverseConfirm}
        onClose={() => setReverseConfirm(false)}
        onConfirm={handleReverse}
        title="Reverse Transfer"
        message={`Reverse transfer ${header?.transfer_number}? Stok akan dikembalikan dari gudang tujuan ke gudang asal. Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Reverse" variant="danger" loading={reversing}
      />

      {header && (
        <AuditTrailModal
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          title="Riwayat Perubahan Transfer"
          refLabel={header.transfer_number}
          endpoint={`${API.inventoryTransferAuditTrail}?transfer_id=${header.transfer_id}`}
        />
      )}
    </div>
  )
}
