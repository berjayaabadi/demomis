import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'

interface Cabang {
  cabang_id: number
  cabang_kode: string
  cabang_nama: string
}


interface SetResponse {
  success: boolean
  message?: string
  data?: { cabang_kode: string; cabang_nama: string }
}

export default function BranchSelect() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<Cabang[]>([])
  const [loading, setLoading] = useState(false)
  const [switching, setSwitching] = useState(false)

  useEffect(() => {
    if (!user) return
    setLoading(true)
    const endpoint = user.user_groupid === '1' ? API.cabangListWithAll : API.cabangList
    apiFetch<{ success: boolean; results: Cabang[] }>(endpoint)
      .then((res) => {
        const all = res.results ?? []
        setList(user.user_groupid === '1' ? all.filter((c) => c.cabang_kode !== 'ALL') : all)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [user])

  // Close on outside click
  useEffect(() => {
    if (!open) return
    function handler(e: MouseEvent) {
      const target = e.target as HTMLElement
      if (!target.closest('[data-branch-select]')) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  async function handleSelect(c: Cabang) {
    if (c.cabang_kode === user?.user_cabang) {
      setOpen(false)
      return
    }
    setSwitching(true)
    try {
      const res = await apiFetch<SetResponse>(API.setCabang, {
        method: 'POST',
        body: toFormBody({ cabang_id: String(c.cabang_id) }),
      })
      if (res.success) {
        toast.success(`Cabang diubah ke ${c.cabang_nama}`)
        // Reload supaya semua data refetch dengan cabang baru
        setTimeout(() => window.location.reload(), 400)
      } else {
        toast.error(res.message ?? 'Gagal mengubah cabang')
        setSwitching(false)
      }
    } catch {
      toast.error('Tidak dapat terhubung ke server')
      setSwitching(false)
    }
  }

  const kode = user?.user_cabang ?? '?'

  return (
    <div className="relative flex items-center" data-branch-select>
      <button
        onClick={() => setOpen((v) => !v)}
        disabled={switching}
        title={user?.user_cabangnama ?? 'Pilih cabang'}
        className={cn(
          'h-9 w-9 rounded-full bg-gray-100 border-2 border-gray-300 flex items-center justify-center',
          'text-[11px] font-bold text-gray-600 hover:bg-gray-200 transition-colors flex-shrink-0',
          switching && 'opacity-60 cursor-wait'
        )}
      >
        {switching
          ? <span className="w-3.5 h-3.5 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
          : kode}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 w-[280px] max-h-[360px] overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-theme-lg py-1 z-[999999] scrollbar-hide">
          <div className="px-3 py-2 border-b border-gray-100">
            <p className="text-theme-xs font-semibold text-gray-500 uppercase tracking-wider">Pilih Cabang</p>
          </div>
          {loading && (
            <div className="px-4 py-6 text-center text-theme-sm text-gray-400">
              <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin mx-auto" />
            </div>
          )}
          {!loading && list.length === 0 && (
            <p className="px-4 py-6 text-center text-theme-sm text-gray-400">Tidak ada cabang</p>
          )}
          {!loading && list.map((c) => {
            const active = c.cabang_kode === user?.user_cabang
            return (
              <button
                key={c.cabang_id}
                onClick={() => handleSelect(c)}
                className={cn(
                  'w-full flex items-center gap-2 px-3 py-2 text-left text-theme-sm transition-colors',
                  active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                )}
              >
                <span className="flex-1 truncate">
                  {c.cabang_nama}
                  <span className="text-gray-400 font-normal"> - {c.cabang_kode}</span>
                </span>
                {active && <Check className="w-4 h-4 text-brand-500 flex-shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
