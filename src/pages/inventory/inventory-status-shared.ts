// Status badge/label/opsi yang dipakai BERSAMA oleh modul-modul transaksi
// inventory (Movement, BOM Journal, dan lainnya) yang berbagi status
// 'Not Posted' | 'Waiting Approval' | 'Posted' | 'Reversed' di
// inventory_transaction_header. Dipisah ke sini (bukan didefinisikan ulang
// per halaman) supaya warna/label tidak menyimpang antar modul.

export const STATUS_BADGE: Record<string, string> = {
  'Not Posted':       'bg-yellow-50 text-yellow-700',
  'Waiting Approval': 'bg-orange-50 text-orange-700',
  Posted:             'bg-green-50 text-green-700',
  Reversed:           'bg-red-50 text-red-600',
}

// Label ramah untuk status internal (backend memakai 'Not Posted' untuk Draft).
export const STATUS_LABEL: Record<string, string> = {
  'Not Posted':       'Draft',
  'Waiting Approval': 'Waiting Approval',
  Posted:             'Posted',
  Reversed:           'Reversed',
}

export const STATUS_OPTS = [
  { value: '', label: '— Semua Status —' },
  { value: 'Not Posted',       label: 'Draft' },
  { value: 'Waiting Approval', label: 'Waiting Approval' },
  { value: 'Posted',           label: 'Posted' },
  { value: 'Reversed',         label: 'Reversed' },
]
