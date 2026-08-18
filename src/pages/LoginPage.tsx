import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/context/AuthContext'

interface FormErrors {
  username?: string
  password?: string
}

export default function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState<FormErrors>({})
  const [isLoading, setIsLoading] = useState(false)

  function validate(): boolean {
    const e: FormErrors = {}
    if (!username.trim()) e.username = 'Username tidak boleh kosong'
    if (!password.trim()) e.password = 'Password tidak boleh kosong'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!validate()) {
      toast.error('Harap lengkapi semua field yang wajib diisi')
      return
    }

    setIsLoading(true)
    try {
      const res = await login(username, password)
      if (res.success) {
        toast.success('Login berhasil! Selamat datang, ' + (res.session?.user_nama ?? username))
        navigate('/', { replace: true })
      } else {
        toast.error(res.msg ?? res.message ?? 'Username atau password salah')
      }
    } catch {
      toast.error('Tidak dapat terhubung ke server. Periksa koneksi Anda.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex font-outfit">

      {/* ── Left panel ── */}
      <div className="hidden lg:flex lg:w-[52%] xl:w-[55%] flex-col justify-between bg-brand-500 px-14 py-12 relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)', backgroundSize: '28px 28px' }}
        />
        <div className="absolute -bottom-24 -left-24 w-96 h-96 rounded-full bg-brand-600/50" />
        <div className="absolute -top-16 -right-16 w-72 h-72 rounded-full bg-brand-400/30" />

        {/* Logo */}
        <div className="relative z-10 flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-white/20 backdrop-blur flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-5 h-5 fill-white">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z"/>
            </svg>
          </div>
          <span className="text-white font-semibold text-theme-xl tracking-tight">{import.meta.env.VITE_APP_NAME}</span>
        </div>

        {/* Copy */}
        <div className="relative z-10 space-y-6">
          <div className="space-y-3">
            <h1 className="text-white text-[2rem] font-semibold leading-snug">
             Miracle <br />Information System
            </h1>
            <p className="text-brand-200 text-theme-sm leading-relaxed max-w-sm">
              Kelola jadwal, pelanggan, leads, dan laporan klinik kecantikan Anda dalam satu platform terpadu.
            </p>
          </div>
          <ul className="space-y-2.5">
            {[
              'Manajemen Appointment & Schedule Board',
              'Follow Up Center & Lead Management',
              'Laporan & Analitik Multi-Cabang',
            ].map((item) => (
              <li key={item} className="flex items-center gap-2.5 text-theme-sm text-brand-100">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-white/20 flex items-center justify-center">
                  <svg viewBox="0 0 16 16" className="w-3 h-3 fill-white">
                    <path d="M13.854 3.646a.5.5 0 010 .708l-7 7a.5.5 0 01-.708 0l-3.5-3.5a.5.5 0 11.708-.708L6.5 10.293l6.646-6.647a.5.5 0 01.708 0z"/>
                  </svg>
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-brand-300 text-theme-xs">
          {import.meta.env.VITE_APP_FOOTER}
        </p>
      </div>

      {/* ── Right panel (form) ── */}
      <div className="flex-1 flex flex-col items-center justify-center bg-gray-25 px-6 py-12 sm:px-12">

        {/* Mobile logo */}
        <div className="lg:hidden flex items-center gap-2 mb-8">
          <div className="w-8 h-8 rounded-lg bg-brand-500 flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-white">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z"/>
            </svg>
          </div>
          <span className="font-semibold text-gray-900">{import.meta.env.VITE_APP_NAME}</span>
        </div>

        <div className="w-full max-w-[400px]" style={{marginTop: "20px", zoom: '110%'}}>

          {/* Heading */}
          <div className="mb-7">
            <h2 className="text-theme-xl font-semibold text-gray-800">Masuk ke Akun Anda</h2>
            <p className="text-theme-sm text-gray-500 mt-1">Masukkan username dan password untuk melanjutkan</p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-5">

            {/* Username */}
            <div className="space-y-1.5">
              <label htmlFor="username" className="block text-theme-sm font-medium text-gray-700">
                Username <span className="text-error-500">*</span>
              </label>
              <input
                id="username"
                type="text"
                placeholder="Masukkan username"
                value={username}
                autoComplete="username"
                onChange={(e) => {
                  setUsername(e.target.value)
                  if (errors.username) setErrors((p) => ({ ...p, username: undefined }))
                }}
                className={cn(
                  'w-full h-11 px-3.5 rounded-lg text-theme-sm text-gray-900 font-outfit',
                  'bg-white border outline-none placeholder:text-gray-400',
                  'shadow-theme-xs',
                  'transition-[border-color,box-shadow] duration-150',
                  errors.username
                    ? 'border-error-300 focus:border-error-300 focus:shadow-[0px_0px_0px_4px_rgba(240,68,56,0.12)]'
                    : 'border-gray-300 focus:border-brand-300 focus:shadow-focus-ring'
                )}
              />
              {errors.username && (
                <p className="text-theme-xs text-error-500 flex items-center gap-1">
                  <svg viewBox="0 0 16 16" className="w-3 h-3 fill-current flex-shrink-0">
                    <path d="M8 15A7 7 0 108 1a7 7 0 000 14zm0-10a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 018 5zm0 7.5a.875.875 0 110-1.75.875.875 0 010 1.75z"/>
                  </svg>
                  {errors.username}
                </p>
              )}
            </div>

            {/* Password */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="password" className="block text-theme-sm font-medium text-gray-700">
                  Password <span className="text-error-500">*</span>
                </label>
                <button type="button" className="text-theme-xs text-brand-500 hover:text-brand-600 font-medium transition-colors">
                  Lupa password?
                </button>
              </div>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Masukkan password"
                  value={password}
                  autoComplete="current-password"
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (errors.password) setErrors((p) => ({ ...p, password: undefined }))
                  }}
                  className={cn(
                    'w-full h-11 pl-3.5 pr-10 rounded-lg text-theme-sm text-gray-900 font-outfit',
                    'bg-white border outline-none placeholder:text-gray-400',
                    'shadow-theme-xs',
                    'transition-[border-color,box-shadow] duration-150',
                    errors.password
                      ? 'border-error-300 focus:border-error-300 focus:shadow-[0px_0px_0px_4px_rgba(240,68,56,0.12)]'
                      : 'border-gray-300 focus:border-brand-300 focus:shadow-focus-ring'
                  )}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Sembunyikan' : 'Tampilkan'}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                >
                  {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
                </button>
              </div>
              {errors.password && (
                <p className="text-theme-xs text-error-500 flex items-center gap-1">
                  <svg viewBox="0 0 16 16" className="w-3 h-3 fill-current flex-shrink-0">
                    <path d="M8 15A7 7 0 108 1a7 7 0 000 14zm0-10a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 018 5zm0 7.5a.875.875 0 110-1.75.875.875 0 010 1.75z"/>
                  </svg>
                  {errors.password}
                </p>
              )}
            </div>

            {/* Remember me */}


            {/* Submit */}
            <button
              type="submit"
              disabled={isLoading}
              className={cn(
                'w-full h-11 rounded-lg text-theme-sm font-semibold text-white font-outfit',
                'bg-brand-500 hover:bg-brand-600 active:bg-brand-700',
                'shadow-theme-xs transition-colors duration-150',
                'focus:outline-none focus:shadow-focus-ring',
                'disabled:opacity-60 disabled:cursor-not-allowed',
                'flex items-center justify-center gap-2'
              )}
            >
              {isLoading ? (
                <>
                  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                  </svg>
                  Memproses...
                </>
              ) : 'Login'}
            </button>
          </form>

          <p className="text-center text-theme-xs text-gray-400 mt-10">
            {import.meta.env.VITE_APP_FOOTER}
          </p>
        </div>
      </div>
    </div>
  )
}
