import { createContext, useContext, useState, useEffect, useCallback, useMemo, type ReactNode } from 'react'
import { API, apiFetch } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'

export type PrivKey = 'C' | 'R' | 'U' | 'D' | 'S'

interface PermissionResponse {
  success: boolean
  msg?: string
  is_admin: boolean
  permissions: Record<string, string>
  default_page?: string
}

interface PermissionState {
  isAdmin: boolean
  permissions: Record<string, string>
  /** menu_link default page milik user group ('' bila tidak diset). */
  defaultPage: string
  isLoading: boolean
  isReady: boolean
  canAccess: (path: string) => boolean
  canDo: (path: string, action: PrivKey) => boolean
  refresh: () => Promise<void>
}

const STORAGE_KEY = 'mis.permissions.v1'

interface CacheShape {
  group_id: string
  is_admin: boolean
  permissions: Record<string, string>
  default_page?: string
}

function readCache(groupId: string | undefined): CacheShape | null {
  if (!groupId) return null
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CacheShape
    if (parsed.group_id !== groupId) return null
    return parsed
  } catch { return null }
}

function writeCache(data: CacheShape) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data)) } catch {}
}

function clearCache() {
  try { sessionStorage.removeItem(STORAGE_KEY) } catch {}
}

const PermissionContext = createContext<PermissionState | null>(null)

export function PermissionProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [isAdmin, setIsAdmin] = useState(false)
  const [permissions, setPermissions] = useState<Record<string, string>>({})
  const [defaultPage, setDefaultPage] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isReady, setIsReady] = useState(false)

  const fetchPerms = useCallback(async (groupId: string) => {
    setIsLoading(true)
    try {
      const res = await apiFetch<PermissionResponse>(API.usergroupsGetMyPermission)
      if (res.success) {
        const perms = res.permissions || {}
        const dpage = res.default_page || ''
        setIsAdmin(!!res.is_admin)
        setPermissions(perms)
        setDefaultPage(dpage)
        writeCache({ group_id: groupId, is_admin: !!res.is_admin, permissions: perms, default_page: dpage })
      }
    } catch {
      // Fetch failed — fall back to cache so user is not kicked to login
      const cached = readCache(groupId)
      if (cached) {
        setIsAdmin(cached.is_admin)
        setPermissions(cached.permissions)
        setDefaultPage(cached.default_page || '')
      }
    } finally {
      setIsLoading(false)
      setIsReady(true)
    }
  }, [])

  useEffect(() => {
    if (!user?.user_groupid) {
      setIsAdmin(false)
      setPermissions({})
      setDefaultPage('')
      setIsReady(false)
      clearCache()
      return
    }
    // Always fetch fresh permissions — never trust cache for routing decisions.
    // Cache is kept only as a fallback if the fetch fails (stale-on-error).
    void fetchPerms(user.user_groupid)
  }, [user?.user_groupid, fetchPerms])

  // menu_link di DB TIDAK konsisten: sebagian pakai leading slash
  // ('/marketing/events'), sebagian tidak ('finance/vouchers'). Sementara path
  // yang dicek berasal dari location.pathname yang SELALU berawalan slash.
  // Tanpa normalisasi, seluruh menu yang tersimpan tanpa slash akan selalu
  // ditolak meski permission-nya sudah diberikan.
  const lookupPriv = useCallback((path: string): string | undefined => {
    const withSlash    = path.startsWith('/') ? path : `/${path}`
    const withoutSlash = withSlash.slice(1)
    return permissions[path] ?? permissions[withSlash] ?? permissions[withoutSlash]
  }, [permissions])

  const canAccess = useCallback((path: string) => {
    if (isAdmin) return true
    const priv = lookupPriv(path)
    return !!priv && /R/i.test(priv)
  }, [isAdmin, lookupPriv])

  const canDo = useCallback((path: string, action: PrivKey) => {
    if (isAdmin) return true
    const priv = lookupPriv(path)
    if (!priv) return false
    return priv.toUpperCase().includes(action.toUpperCase())
  }, [isAdmin, lookupPriv])

  const refresh = useCallback(async () => {
    if (user?.user_groupid) await fetchPerms(user.user_groupid)
  }, [user?.user_groupid, fetchPerms])

  const value = useMemo<PermissionState>(() => ({
    isAdmin, permissions, defaultPage, isLoading, isReady, canAccess, canDo, refresh,
  }), [isAdmin, permissions, defaultPage, isLoading, isReady, canAccess, canDo, refresh])

  return (
    <PermissionContext.Provider value={value}>
      {children}
    </PermissionContext.Provider>
  )
}

export function usePermissions() {
  const ctx = useContext(PermissionContext)
  if (!ctx) throw new Error('usePermissions must be used inside PermissionProvider')
  return ctx
}
