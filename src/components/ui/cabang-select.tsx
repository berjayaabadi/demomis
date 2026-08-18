import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { API, apiFetch } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'

export interface Cabang {
  cabang_id: number
  cabang_kode: string
  cabang_nama: string
}

interface CabangListResponse { success: boolean; results: Cabang[] }

// ─── useCabangList ─────────────────────────────────────────────────────────────
// Hook: fetch daftar cabang sesuai role user, set selectedCabang ke cabang user saat init.
//
// `initialCabang` (opsional) dipakai saat halaman dibuka dengan cabang tertentu —
// misalnya drill-down dari Dashboard, supaya jumlah baris cocok dengan angka yang
// diklik. Jika diisi, nilai ini menang atas cabang default user.
export function useCabangList(initialCabang?: string) {
  const { user } = useAuth()
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState(initialCabang ?? '')
  // Seed sekali saat mount saja; perubahan nilai setelahnya tidak boleh
  // menimpa cabang yang sedang dipilih user.
  const seededCabang = useRef(initialCabang)

  useEffect(() => {
    if (!user) return
    // Hanya fallback ke cabang user kalau pemanggil tidak menentukan cabang awal.
    if (!seededCabang.current) setSelectedCabang(user.user_cabang)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<CabangListResponse>(API.cabangList)
        .then((res) => { if (res.success) setCabangList(res.results ?? []) })
        .catch(() => {})
    }
  }, [user])

  const selectedCabangNama = cabangList.find((c) => c.cabang_kode === selectedCabang)?.cabang_nama
    || user?.user_cabangnama
    || '—'

  return { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama }
}

// ─── useAllCabangList ──────────────────────────────────────────────────────────
// Hook: selalu fetch SEMUA cabang (tanpa filter role), dengan opsi "Semua Cabang"
// di posisi pertama. Untuk dipakai di modul yang butuh list lengkap semua cabang,
// misalnya AssignBUModal, filter laporan, dst.
export function useAllCabangList() {
  const [cabangList, setCabangList] = useState<Cabang[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setLoading(true)
    apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
      .then((r) => {
        // Saring 'ALL' dari hasil API — kita tambahkan sendiri sebagai entry pertama
        const real = (r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')
        setCabangList(real)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  // Opsi lengkap dengan "Semua Cabang" di depan
  const allOptions = [
    { cabang_id: 0, cabang_kode: 'ALL', cabang_nama: 'Semua Cabang' },
    ...cabangList,
  ]

  return { cabangList, allOptions, loading }
}

// ─── CabangSelect ─────────────────────────────────────────────────────────────
// Dropdown pilih cabang — dipakai di PageHeader right slot semua halaman tabel.
// Usage:
//   const { cabangList, selectedCabang, setSelectedCabang, selectedCabangNama } = useCabangList()
//   <CabangSelect
//     cabangList={cabangList}
//     selectedCabang={selectedCabang}
//     selectedCabangNama={selectedCabangNama}
//     onChange={(kode) => { setSelectedCabang(kode); setPage(1) }}
//   />

export interface CabangSelectProps {
  cabangList: Cabang[]
  selectedCabang: string
  selectedCabangNama: string
  onChange: (cabangKode: string) => void
  /** Extra CSS on the wrapper div */
  className?: string
}

export function CabangSelect({ cabangList, selectedCabang, selectedCabangNama, onChange, className }: CabangSelectProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  return (
    <div ref={ref} className={cn('flex items-center gap-2 relative', className)}>
      <span className="text-theme-sm text-gray-600 hidden sm:inline flex-shrink-0">Cabang :</span>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="h-8 px-2.5 border border-gray-300 bg-white text-theme-sm text-gray-700 rounded-md w-[180px] sm:w-[220px] flex items-center justify-between gap-1 hover:border-brand-400 transition-colors"
      >
        <span className="truncate">{selectedCabangNama}</span>
        <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 w-[240px] sm:w-[260px] max-h-[300px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-50 scrollbar-hide">
          {cabangList.length === 0 && (
            <p className="px-3 py-3 text-center text-theme-xs text-gray-400">Tidak ada cabang</p>
          )}
          {cabangList.map((c) => {
            const active = c.cabang_kode === selectedCabang
            return (
              <button
                key={c.cabang_id}
                type="button"
                onClick={() => { onChange(c.cabang_kode); setOpen(false) }}
                className={cn(
                  'w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                  active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                )}
              >
                <span className="flex-1 truncate">
                  {c.cabang_nama}
                  <span className="text-gray-400 font-normal"> - {c.cabang_kode}</span>
                </span>
                {active && <Check className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
