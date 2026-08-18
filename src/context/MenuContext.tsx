import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react'
import { API, apiFetch } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'

export interface MenuNode {
  menu_id: number
  menu_kode: string | null
  menu_parent: number
  menu_sub_parent: number
  menu_position: number
  menu_title: string
  menu_link: string
  children: MenuNode[]
}

interface MenusResponse {
  success: boolean
  group_id?: number
  menus: MenuNode[]
}

interface MenuState {
  menus: MenuNode[]
  isLoading: boolean
  refresh: () => Promise<void>
}

const STORAGE_KEY = 'mis.menus.v1'

function readCache(groupId: string | undefined): MenuNode[] | null {
  if (!groupId) return null
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { group_id: string; menus: MenuNode[] }
    if (parsed.group_id !== groupId) return null
    return parsed.menus
  } catch {
    return null
  }
}

function writeCache(groupId: string, menus: MenuNode[]) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ group_id: groupId, menus }))
  } catch {}
}

function clearCache() {
  try { sessionStorage.removeItem(STORAGE_KEY) } catch {}
}

const MenuContext = createContext<MenuState | null>(null)

export function MenuProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [menus, setMenus] = useState<MenuNode[]>([])
  const [isLoading, setIsLoading] = useState(false)

  const fetchMenus = useCallback(async (groupId: string) => {
    setIsLoading(true)
    try {
      const res = await apiFetch<MenusResponse>(API.getMenus)
      if (res.success) {
        setMenus(res.menus)
        writeCache(groupId, res.menus)
      }
    } catch {
      // keep stale cache on failure
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!user?.user_groupid) {
      setMenus([])
      clearCache()
      return
    }
    const cached = readCache(user.user_groupid)
    if (cached) {
      setMenus(cached)
      // background refresh — pakai data lama, replace saat baru tiba
      void fetchMenus(user.user_groupid)
    } else {
      void fetchMenus(user.user_groupid)
    }
  }, [user?.user_groupid, fetchMenus])

  const refresh = useCallback(async () => {
    if (user?.user_groupid) await fetchMenus(user.user_groupid)
  }, [user?.user_groupid, fetchMenus])

  return (
    <MenuContext.Provider value={{ menus, isLoading, refresh }}>
      {children}
    </MenuContext.Provider>
  )
}

export function useMenus() {
  const ctx = useContext(MenuContext)
  if (!ctx) throw new Error('useMenus must be used inside MenuProvider')
  return ctx
}
