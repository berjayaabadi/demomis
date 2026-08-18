import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { Circle, Settings, Info, X, Star, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useShortcuts } from '@/context/ShortcutContext'

export default function MiniSidebar() {
  const [expanded, setExpanded] = useState(false)
  const [favoriteOpen, setFavoriteOpen] = useState(true)
  const { shortcuts, toggle } = useShortcuts()

  return (
    // Static spacer reserves 64px in normal flow — the rail itself is always
    // absolutely positioned so toggling expanded never changes layout flow
    // (avoids a reflow "jump" on unhover). Content never shifts; the panel
    // only ever overlays on top of it (D365 FO-style flyout).
    <div
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      className="scrollbar-hover-trigger hidden lg:block relative flex-shrink-0 h-full w-16"
    >
    <aside
      className={cn(
        'flex flex-col absolute left-0 top-0 h-full bg-white border-r border-gray-200 shadow-theme-lg',
        'overflow-hidden transition-[width] duration-300 ease-in-out z-[9997]',
        expanded ? 'w-60' : 'w-16'
      )}
    >
      <nav className="flex-1 py-3 px-2 space-y-1 overflow-x-hidden overflow-y-auto scrollbar-hover">
        {/* Default entry so the rail is never empty — always pinned, not removable */}
        <NavLink
          to="/settings/application"
          title="Settings"
          className={({ isActive }) => cn(
            'flex items-center h-11 rounded-lg text-theme-sm whitespace-nowrap',
            'transition-[color,transform] duration-200 ease-out',
            'hover:translate-x-0.5',
            isActive
              ? 'text-brand-600 font-medium'
              : 'text-gray-500 hover:text-gray-800'
          )}
        >
          <span className="w-12 flex items-center justify-center flex-shrink-0">
            <Settings className="w-[18px] h-[18px]" />
          </span>
          <span
            className={cn(
              'flex-1 truncate transition-opacity duration-200',
              expanded ? 'opacity-100 delay-100' : 'opacity-0'
            )}
          >
            Settings
          </span>
        </NavLink>

        {shortcuts.length > 0 && (
          <>
            <div className="my-2 border-t border-gray-100" />

            {/* Favorite group header — icon-only when collapsed, toggles open/close when expanded */}
            <button
              type="button"
              onClick={() => expanded && setFavoriteOpen((v) => !v)}
              title="Favorite"
              className="flex items-center h-9 w-full rounded-lg text-theme-xs font-semibold text-gray-400 hover:text-gray-600 hover:bg-gray-50 transition-[background-color,color] duration-200 ease-out whitespace-nowrap"
            >
              <span className="w-12 flex items-center justify-center flex-shrink-0">
                <Star className="w-[18px] h-[18px]" />
              </span>
              <span
                className={cn(
                  'flex-1 text-left uppercase tracking-wide truncate transition-opacity duration-200',
                  expanded ? 'opacity-100 delay-100' : 'opacity-0'
                )}
              >
                Favorite
              </span>
              {expanded && (
                <ChevronDown
                  className={cn(
                    'w-3.5 h-3.5 mr-3 flex-shrink-0 transition-transform duration-300 ease-out',
                    favoriteOpen && 'rotate-180'
                  )}
                />
              )}
            </button>

            {(!expanded || favoriteOpen) && shortcuts.map((s) => (
              <div
                key={s.shortcut_menu_id}
                className={cn(
                  'group/row relative flex items-center h-11 rounded-lg text-theme-sm',
                  'transition-[background-color,color] duration-200 ease-out',
                  'hover:bg-gray-100'
                )}
              >
                <NavLink
                  to={s.menu_link}
                  title={s.menu_title}
                  className="shortcut-link flex items-center flex-1 min-w-0 h-11 rounded-lg whitespace-nowrap transition-[color,transform] duration-200 ease-out text-gray-500 group-hover/row:text-gray-800 group-hover/row:translate-x-0.5"
                >
                  <span className="w-12 flex items-center justify-center flex-shrink-0">
                    <Circle className="w-2 h-2 fill-gray-300 text-gray-300 opacity-0 group-hover/row:opacity-100 transition-opacity duration-200 ease-out" />
                  </span>
                  <span
                    className={cn(
                      'flex-1 truncate pr-1 transition-opacity duration-200',
                      expanded ? 'opacity-100 delay-100' : 'opacity-0'
                    )}
                  >
                    {s.menu_title}
                  </span>
                </NavLink>
                {expanded && (
                  <button
                    type="button"
                    title="Hapus dari shortcut"
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      void toggle(s.shortcut_menu_id)
                    }}
                    className={cn(
                      'flex-shrink-0 mr-2 w-6 h-6 flex items-center justify-center rounded text-gray-400',
                      'opacity-0 group-hover/row:opacity-100',
                      'hover:bg-error-50 hover:text-error-600 hover:scale-110',
                      'transition-[background-color,color,transform,opacity] duration-200 ease-out'
                    )}
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </>
        )}
      </nav>

      <div className="px-2 pb-3 pt-2 border-t border-gray-100">
        <NavLink
          to="/about"
          className="flex items-center h-11 rounded-lg text-theme-sm text-gray-400 hover:bg-gray-100 hover:text-gray-700 hover:translate-x-0.5 transition-[background-color,color,transform] duration-200 ease-out whitespace-nowrap"
        >
          <span className="w-12 flex items-center justify-center flex-shrink-0">
            <Info className="w-5 h-5" />
          </span>
          <span
            className={cn(
              'transition-opacity duration-200',
              expanded ? 'opacity-100 delay-100' : 'opacity-0'
            )}
          >
            About
          </span>
        </NavLink>
      </div>
    </aside>
    </div>
  )
}
