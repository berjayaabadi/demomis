import { useNavigate } from 'react-router-dom'
import { ShieldAlert, ArrowLeft } from 'lucide-react'

export default function ForbiddenPage() {
  const navigate = useNavigate()
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center">
        <div className="mx-auto w-16 h-16 rounded-full bg-red-50 flex items-center justify-center mb-4">
          <ShieldAlert className="w-8 h-8 text-red-500" />
        </div>
        <h1 className="text-2xl font-semibold text-gray-900 mb-2">403 — Akses Ditolak</h1>
        <p className="text-sm text-gray-500 mb-6">
          Anda tidak memiliki izin untuk membuka halaman ini. Silakan hubungi administrator
          jika menurut Anda ini sebuah kesalahan.
        </p>
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-2 h-9 px-4 rounded-lg border border-gray-200 bg-white text-[13px] font-medium text-gray-700 hover:bg-gray-50 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali
        </button>
      </div>
    </div>
  )
}
