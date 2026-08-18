import { useState, useMemo } from 'react'
import { NavLink, useLocation, Link } from 'react-router-dom'
import { ChevronDown, ChevronRight, LayoutGrid, Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useMenus, type MenuNode } from '@/context/MenuContext'

interface Props {
  collapsed?: boolean
  mobileOpen: boolean
  onMobileClose: () => void
}

/* ─── Item row — handles leaf NavLink + collapsible parent ─── */
function MenuRow({
  node,
  depth,
  onLeafClick,
}: {
  node: MenuNode
  depth: number
  onLeafClick: () => void
}) {
  const location = useLocation()
  const hasChildren = node.children.length > 0

  // Recursive active check
  const isTreeActive = useMemo(() => {
    function walk(n: MenuNode): boolean {
      if (n.children.length === 0) {
        return !!n.menu_link &&
          (location.pathname === n.menu_link || location.pathname.startsWith(n.menu_link + '/'))
      }
      return n.children.some(walk)
    }
    return walk(node)
  }, [node, location.pathname])

  const [open, setOpen] = useState(isTreeActive)

  if (!hasChildren) {
    const path = node.menu_link
    if (!path) {
      // Header without link & no children — just label
      return (
        <div className="px-3 py-2 text-theme-sm text-gray-400" style={{ paddingLeft: 12 + depth * 16 }}>
          {node.menu_title}
        </div>
      )
    }
    return (
      <NavLink
        to={path}
        onClick={onLeafClick}
        className={({ isActive }) => cn(
          'flex items-center gap-2 px-3 py-2 rounded-lg text-theme-sm transition-colors duration-150',
          isActive
            ? 'bg-brand-50 text-brand-600 font-medium'
            : 'text-gray-600 hover:bg-gray-100 hover:text-gray-800'
        )}
        style={{ paddingLeft: 12 + depth * 16 }}
      >
        {({ isActive }) => (
          <>
            {depth === 0 && (
              <LayoutGrid className={cn('w-[18px] h-[18px] flex-shrink-0', isActive ? 'text-brand-600' : 'text-gray-400')} />
            )}
            {depth > 0 && isActive && <span className="w-1.5 h-1.5 rounded-full bg-brand-500 flex-shrink-0" />}
            <span className="flex-1 text-left truncate">{node.menu_title}</span>
          </>
        )}
      </NavLink>
    )
  }

  return (
    <div>
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'group w-full flex items-center gap-2 px-3 py-2 rounded-lg text-theme-sm transition-colors duration-150',
          isTreeActive
            ? 'bg-brand-50 text-brand-600 font-medium'
            : open
            ? 'bg-gray-100 text-gray-800 font-medium'
            : 'text-gray-600 hover:bg-gray-100 hover:text-gray-800'
        )}
        style={{ paddingLeft: 12 + depth * 16 }}
      >
        {depth === 0 && (
          <LayoutGrid className={cn('w-[18px] h-[18px] flex-shrink-0', isTreeActive ? 'text-brand-600' : 'text-gray-400')} />
        )}
        <span className="flex-1 text-left truncate">{node.menu_title}</span>
        {depth === 0
          ? <ChevronDown className={cn('w-4 h-4 text-gray-400 transition-transform flex-shrink-0', open && 'rotate-180')} />
          : <ChevronRight className={cn('w-4 h-4 text-gray-400 transition-transform flex-shrink-0', open && 'rotate-90')} />}
      </button>

      {open && (
        <ul className={cn('mt-0.5 space-y-0.5', depth > 0 && 'border-l border-gray-100 ml-4')}>
          {node.children.map((child) => (
            <li key={child.menu_id}>
              <MenuRow node={child} depth={depth + 1} onLeafClick={onLeafClick} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ─── Mobile drawer sidebar ─────────────────────────────── */
export default function AppSidebar({ mobileOpen, onMobileClose }: Props) {
  const { menus } = useMenus()

  return (
    <aside
      className={cn(
        'fixed inset-y-0 left-0 z-[9999] lg:hidden',
        'flex flex-col h-full w-[290px]',
        'bg-white border-r border-gray-200 font-outfit overflow-y-auto scrollbar-hide',
        'transition-transform duration-300 ease-in-out',
        mobileOpen ? 'translate-x-0' : '-translate-x-full'
      )}
    >
      <div className="flex items-center justify-between gap-2.5 px-5 h-[65px] border-b border-gray-200 flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-brand-500 flex items-center justify-center flex-shrink-0">
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-white">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z"/>
            </svg>
          </div>
          <span className="font-semibold text-gray-900 text-base tracking-tight">{import.meta.env.VITE_APP_NAME}</span>
        </div>
        <button onClick={onMobileClose} className="text-gray-400 hover:text-gray-600 transition-colors p-1">
          <svg viewBox="0 0 20 20" fill="none" className="w-5 h-5">
            <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
        </button>
      </div>

      <nav className="flex-1 py-3 px-3 space-y-1">
        {menus.length === 0 && (
          <p className="text-center text-theme-sm text-gray-400 py-6">Tidak ada menu tersedia</p>
        )}
        {menus.map((node) => (
          <MenuRow key={node.menu_id} node={node} depth={0} onLeafClick={onMobileClose} />
        ))}
      </nav>

      {/* About link pinned at bottom */}
      <div className="px-3 pb-4 border-t border-gray-100 pt-3 flex-shrink-0">
        <Link
          to="/about"
          onClick={onMobileClose}
          className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-gray-500 hover:bg-gray-50 hover:text-gray-700 transition-colors"
        >
          <Info className="w-4 h-4" />
          About
        </Link>
      </div>
    </aside>
  )
}
