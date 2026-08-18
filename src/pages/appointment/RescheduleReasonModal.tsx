import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface Props {
  open: boolean
  appNumber: string
  custNama: string
  onConfirm: (alasan: string) => void
  onCancel: () => void
  loading?: boolean
}

export default function RescheduleReasonModal({ open, appNumber, custNama, onConfirm, onCancel, loading = false }: Props) {
  const [alasan, setAlasan] = useState('')
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (open) {
      setAlasan('')
      setMounted(true)
      requestAnimationFrame(() => {
        setVisible(true)
        setTimeout(() => textareaRef.current?.focus(), 50)
      })
    } else {
      setVisible(false)
      const t = setTimeout(() => setMounted(false), 200)
      return () => clearTimeout(t)
    }
  }, [open])

  if (!mounted) return null

  const canConfirm = alasan.trim().length > 0

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') onCancel()
  }

  return createPortal(
    <div
      className={`fixed inset-0 z-[100001] flex items-center justify-center bg-gray-900/50 transition-opacity duration-200 ${visible ? 'opacity-100' : 'opacity-0'}`}
      onMouseDown={onCancel}
    >
      <div
        className={`bg-white rounded-2xl shadow-xl border border-gray-100 w-[420px] flex flex-col transition-all duration-200 ${visible ? 'scale-100 opacity-100' : 'scale-95 opacity-0'}`}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-gray-100">
          <div>
            <h3 className="text-[14px] font-semibold text-gray-800">Alasan Jadwal Ulang</h3>
            <p className="text-[11px] text-gray-400 mt-0.5">{appNumber} — {custNama}</p>
          </div>
          <button
            onClick={onCancel}
            disabled={loading}
            className="h-7 w-7 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4">
          <label className="block text-[12px] font-medium text-gray-600 mb-1.5">
            Alasan <span className="text-red-500">*</span>
          </label>
          <textarea
            ref={textareaRef}
            value={alasan}
            onChange={(e) => setAlasan(e.target.value)}
            disabled={loading}
            rows={4}
            placeholder="Tulis alasan jadwal ulang..."
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 transition-colors resize-none disabled:bg-gray-50"
          />
          {!canConfirm && (
            <p className="text-[11px] text-amber-600 mt-1">* Alasan wajib diisi</p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-gray-100 bg-gray-50/60 rounded-b-2xl">
          <Button
            variant="outline"
            onClick={onCancel}
            disabled={loading}
          >
            Batal
          </Button>
          <Button
            variant="primary"
            loading={loading}
            onClick={() => canConfirm && onConfirm(alasan.trim())}
            disabled={loading || !canConfirm}
          >
            Ya, Jadwal Ulang
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}
