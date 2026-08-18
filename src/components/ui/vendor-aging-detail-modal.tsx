import Modal from './modal'
import { Button } from './button'
import { formatDate } from '@/lib/date'

// ─── VendorAgingDetailModal ─────────────────────────────────────────────────
// Drilldown dari VendorAgingReportPage: daftar invoice individual milik satu
// vendor yang menyusun angka bucket di baris ringkasan. Data sudah dimuat
// bersama request list utama (tidak fetch ulang) — modal ini murni tampilan.

export interface VendorAgingInvoiceRow {
  pinv_id:      string
  pinv_no:      string
  vendor_ref:   string | null
  due_date:     string
  days_overdue: number
  bucket:       'current' | 'b31_60' | 'b61_90' | 'b90_plus'
  total:        number
}

const BUCKET_LABEL: Record<VendorAgingInvoiceRow['bucket'], string> = {
  current:  '0-30 hari',
  b31_60:   '31-60 hari',
  b61_90:   '61-90 hari',
  b90_plus: '90+ hari',
}

const BUCKET_COLOR: Record<VendorAgingInvoiceRow['bucket'], string> = {
  current:  'bg-green-50 text-green-700',
  b31_60:   'bg-yellow-50 text-yellow-700',
  b61_90:   'bg-orange-50 text-orange-700',
  b90_plus: 'bg-red-50 text-red-600',
}

function fmtRp(n: number): string {
  return n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function VendorAgingDetailModal({ open, onClose, supplierNama, invoices }: {
  open: boolean
  onClose: () => void
  supplierNama: string
  invoices: VendorAgingInvoiceRow[]
}) {
  const total = invoices.reduce((s, r) => s + r.total, 0)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Detail Hutang — ${supplierNama}`}
      width={620} centered
      footer={<Button variant="ghost" size="sm" onClick={onClose}>Tutup</Button>}
    >
      <div className="px-5 py-4">
        <div className="border border-gray-200 rounded-lg overflow-hidden">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50/60">
                <th className="text-left px-3 py-1.5 font-medium text-gray-600">No. Invoice</th>
                <th className="text-left px-3 py-1.5 font-medium text-gray-600">Due Date</th>
                <th className="text-center px-3 py-1.5 font-medium text-gray-600">Umur</th>
                <th className="text-center px-3 py-1.5 font-medium text-gray-600">Bucket</th>
                <th className="text-right px-3 py-1.5 font-medium text-gray-600">Total</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((r) => (
                <tr key={r.pinv_id} className="border-b border-gray-100 last:border-b-0">
                  <td className="px-3 py-1.5">
                    <span className="font-mono text-brand-600">{r.pinv_no}</span>
                    {r.vendor_ref && <span className="ml-1.5 text-gray-400 text-[11px]">({r.vendor_ref})</span>}
                  </td>
                  <td className="px-3 py-1.5 text-gray-700">{formatDate(r.due_date)}</td>
                  <td className="px-3 py-1.5 text-center text-gray-700 tabular-nums">
                    {r.days_overdue > 0 ? `${r.days_overdue} hr` : '-'}
                  </td>
                  <td className="px-3 py-1.5 text-center">
                    <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${BUCKET_COLOR[r.bucket]}`}>
                      {BUCKET_LABEL[r.bucket]}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono text-gray-800">{fmtRp(r.total)}</td>
                </tr>
              ))}
              {invoices.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-6 text-center text-gray-400">Tidak ada invoice outstanding.</td></tr>
              )}
            </tbody>
            {invoices.length > 0 && (
              <tfoot>
                <tr className="bg-gray-50/60 border-t border-gray-200">
                  <td colSpan={4} className="px-3 py-2 text-right font-semibold text-gray-700">Total</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold text-gray-900">{fmtRp(total)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </Modal>
  )
}
