import { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import { API, apiFetch, toFormBody } from '@/lib/api'

export interface SessionUser {
  user_id: string
  user_nama: string
  user_name: string
  user_karyawan: number
  user_groupid: string
  user_groupname: string
  user_cabang: string
  user_cabangnama: string
}

interface LoginResult {
  success: boolean
  msg?: string
  message?: string
  session?: SessionUser
}

interface AuthState {
  user: SessionUser | null
  isLoading: boolean
  login: (username: string, password: string) => Promise<LoginResult>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  // Cek session aktif saat app pertama load
  useEffect(() => {
    apiFetch<{ success: boolean; session?: SessionUser }>(API.session)
      .then((res) => { if (res.success && res.session) setUser(res.session) })
      .catch(() => {})
      .finally(() => setIsLoading(false))
  }, [])

  async function login(username: string, password: string): Promise<LoginResult> {
    const res = await apiFetch<LoginResult>(API.login, {
      method: 'POST',
      body: toFormBody({ username, password }),
    })
    if (res.success && res.session) {
      // Wipe stale permission + menu cache so SmartRedirect always uses
      // fresh permissions for the newly logged-in user.
      try {
        sessionStorage.removeItem('mis.permissions.v1')
        sessionStorage.removeItem('mis.menus.v1')
      } catch {}
      setUser(res.session)
    }
    return res
  }

  async function logout() {
    await apiFetch(API.logout, { method: 'POST' }).catch(() => {})
    setUser(null)
    try {
      sessionStorage.removeItem('mis.menus.v1')
      sessionStorage.removeItem('mis.permissions.v1')
    } catch {}
  }

  return (
    <AuthContext.Provider value={{ user, isLoading, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
