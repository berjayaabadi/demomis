import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'

export interface ShortcutItem {
  shortcut_id: number
  shortcut_menu_id: number
  menu_title: string
  menu_link: string
}

interface ShortcutsResponse {
  success: boolean
  results: ShortcutItem[]
}

interface ShortcutState {
  shortcuts: ShortcutItem[]
  menuIds: Set<number>
  isLoading: boolean
  isPinned: (menuId: number) => boolean
  toggle: (menuId: number) => Promise<void>
}

const ShortcutContext = createContext<ShortcutState | null>(null)

export function ShortcutProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [shortcuts, setShortcuts] = useState<ShortcutItem[]>([])
  const [isLoading, setIsLoading] = useState(false)

  const fetchShortcuts = useCallback(async () => {
    setIsLoading(true)
    try {
      const res = await apiFetch<ShortcutsResponse>(API.userShortcutsList)
      // CI4/MySQLi serializes numeric columns as strings in JSON — coerce once here
      // so every consumer (Set membership, strict ===) compares numbers to numbers.
      if (res.success) {
        setShortcuts(res.results.map((s) => ({
          ...s,
          shortcut_id: Number(s.shortcut_id),
          shortcut_menu_id: Number(s.shortcut_menu_id),
        })))
      }
    } catch {
      // keep previous state on failure
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!user) {
      setShortcuts([])
      return
    }
    void fetchShortcuts()
  }, [user, fetchShortcuts])

  const toggle = useCallback(async (menuId: number) => {
    const pinned = shortcuts.some((s) => s.shortcut_menu_id === menuId)

    // Optimistic update
    if (pinned) {
      setShortcuts((prev) => prev.filter((s) => s.shortcut_menu_id !== menuId))
    }

    try {
      if (pinned) {
        await apiFetch<{ success: boolean }>(API.userShortcutsRemove, {
          method: 'POST',
          body: toFormBody({ menu_id: String(menuId) }),
        })
      } else {
        await apiFetch<{ success: boolean }>(API.userShortcutsAdd, {
          method: 'POST',
          body: toFormBody({ menu_id: String(menuId) }),
        })
      }
      await fetchShortcuts()
    } catch {
      await fetchShortcuts()
    }
  }, [shortcuts, fetchShortcuts])

  const menuIds = new Set(shortcuts.map((s) => s.shortcut_menu_id))

  return (
    <ShortcutContext.Provider
      value={{
        shortcuts,
        menuIds,
        isLoading,
        isPinned: (menuId: number) => menuIds.has(menuId),
        toggle,
      }}
    >
      {children}
    </ShortcutContext.Provider>
  )
}

export function useShortcuts() {
  const ctx = useContext(ShortcutContext)
  if (!ctx) throw new Error('useShortcuts must be used inside ShortcutProvider')
  return ctx
}
