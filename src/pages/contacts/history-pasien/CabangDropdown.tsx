import { useEffect, useRef, useState } from 'react'
import { Building2, ChevronDown, Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface CabangOption {
  kode: string
  nama: string
}

interface Props {
  value: string
  options: CabangOption[]
  onChange: (kode: string) => void
}

export default function CabangDropdown({ value, options, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    if (open) document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  const currentLabel = options.find((o) => o.kode === value)?.nama ?? value ?? 'Pilih Cabang'

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 h-7 px-2 rounded border border-gray-300 bg-white text-theme-sm text-gray-700 hover:bg-gray-50 transition-colors min-w-[160px] max-w-[220px]"
      >
        <Building2 className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />
        <span className="flex-1 text-left truncate">{currentLabel}</span>
        <ChevronDown className={cn('w-3.5 h-3.5 text-gray-400 transition-transform duration-150 flex-shrink-0', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1 w-[240px] max-h-[260px] overflow-y-auto scrollbar-thin bg-white border border-gray-200 rounded-xl shadow-theme-lg py-1 z-[9999]">
          <div className="px-3 py-1.5 border-b border-gray-100">
            <p className="text-theme-xs font-semibold text-gray-500 uppercase tracking-wider">Pilih Cabang</p>
          </div>
          {options.length === 0 && (
            <p className="px-4 py-4 text-center text-theme-sm text-gray-400">Tidak ada cabang</p>
          )}
          {options.map((c) => {
            const active = c.kode === value
            return (
              <button
                key={c.kode}
                type="button"
                onClick={() => { onChange(c.kode); setOpen(false) }}
                className={cn(
                  'w-full flex items-center gap-2 px-3 py-1.5 text-left text-theme-sm transition-colors',
                  active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                )}
              >
                <span className="flex-1 truncate">
                  {c.nama}
                  <span className="text-gray-400 font-normal"> — {c.kode}</span>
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
