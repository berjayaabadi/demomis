import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { useNavigate, NavLink, useLocation, Link } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { toast } from 'sonner'
import {
  ChevronDown, ChevronRight, KeyRound, Eye, EyeOff, Info,
  LayoutGrid, Star,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import BranchSelect from './BranchSelect'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import Modal from '@/components/ui/modal'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { useMenus, type MenuNode as MenuApiNodeType } from '@/context/MenuContext'
import { useShortcuts } from '@/context/ShortcutContext'

interface Props {
  collapsed: boolean
  onToggleCollapse: () => void
  onMobileMenuToggle: () => void
}

interface NavNode {
  menu_id: number
  label: string
  link: string
  icon?: React.ReactNode
  children: NavNode[]
}

function toNavNode(api: MenuApiNodeType, depth = 0): NavNode {
  return {
    menu_id: api.menu_id,
    label: api.menu_title,
    link: api.menu_link || '',
    icon: depth === 0 ? <LayoutGrid className="w-[18px] h-[18px]" /> : undefined,
    children: (api.children || []).map((c) => toNavNode(c, depth + 1)),
  }
}

/* Check if a child (any depth) is currently active */
function isChildTreeActive(node: NavNode, pathname: string): boolean {
  if (node.children.length) return node.children.some((c) => isChildTreeActive(c, pathname))
  const p = node.link
  return !!p && (pathname === p || pathname.startsWith(p + '/'))
}

/* Star toggle — pin/unpin a menu item as a mini-sidebar shortcut */
function ShortcutStar({ menuId }: { menuId: number }) {
  const { isPinned, toggle } = useShortcuts()
  const pinned = isPinned(menuId)

  return (
    <button
      type="button"
      title={pinned ? 'Hapus dari shortcut' : 'Tambah ke shortcut'}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void toggle(menuId)
      }}
      className={cn(
        'flex-shrink-0 p-0.5 rounded transition-colors',
        pinned ? 'text-warning-500 hover:text-warning-600' : 'text-gray-300 hover:text-gray-400'
      )}
    >
      <Star className="w-3.5 h-3.5" fill={pinned ? 'currentColor' : 'none'} />
    </button>
  )
}

/* Submenu row (level 2+) — may itself have a submenu that opens to the right */
function SubMenuRow({ node, onLeafClick }: { node: NavNode; onLeafClick: () => void }) {
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const closeTimer = useRef<number | null>(null)
  const openTimer = useRef<number | null>(null)
  // Flyouts default to opening rightward; near the right viewport edge that
  // clips them, so measure on open and flip to the left side instead.
  const rowRef = useRef<HTMLDivElement>(null)
  const [flip, setFlip] = useState(false)

  const hasChildren = node.children.length > 0
  const p = !hasChildren ? node.link : ''
  const active = hasChildren
    ? isChildTreeActive(node, location.pathname)
    : !!p && (location.pathname === p || location.pathname.startsWith(p + '/'))

  function onEnter() {
    if (closeTimer.current) { window.clearTimeout(closeTimer.current); closeTimer.current = null }
    if (!hasChildren) return
    if (openTimer.current) window.clearTimeout(openTimer.current)
    openTimer.current = window.setTimeout(() => setOpen(true), 70)
  }
  function onLeave() {
    if (openTimer.current) { window.clearTimeout(openTimer.current); openTimer.current = null }
    if (!hasChildren) return
    closeTimer.current = window.setTimeout(() => setOpen(false), 150)
  }

  // Decide the side before paint so the flyout never flashes in the clipped
  // position. SUBMENU_W mirrors the min-w-[220px] below.
  useLayoutEffect(() => {
    if (!open || !rowRef.current) return
    const SUBMENU_W = 220
    const MARGIN = 8
    const r = rowRef.current.getBoundingClientRect()
    const fitsRight = r.right + 4 + SUBMENU_W + MARGIN <= window.innerWidth
    const fitsLeft = r.left - 4 - SUBMENU_W - MARGIN >= 0
    setFlip(!fitsRight && fitsLeft)
  }, [open])

  const rowCls = cn(
    'flex items-center justify-between gap-3 px-4 py-2 text-theme-sm transition-colors',
    active
      ? 'text-brand-600 font-medium bg-brand-50/50'
      : open && hasChildren
      ? 'text-gray-900 bg-gray-50'
      : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'
  )

  return (
    <div ref={rowRef} className="relative" onMouseEnter={onEnter} onMouseLeave={onLeave}>
      {p && !hasChildren ? (
        <NavLink to={p} onClick={onLeafClick} className={rowCls}>
          <span className="flex items-center gap-2.5">
            <ShortcutStar menuId={node.menu_id} />
            {node.icon && <span className={active ? 'text-brand-600' : 'text-gray-400'}>{node.icon}</span>}
            <span>{node.label}</span>
          </span>
          {active && <span className="w-1.5 h-1.5 rounded-full bg-brand-500" />}
        </NavLink>
      ) : (
        <button type="button" className={cn(rowCls, 'w-full text-left')}>
          <span className="flex items-center gap-2.5">
            {node.icon && <span className={active ? 'text-brand-600' : 'text-gray-400'}>{node.icon}</span>}
            <span>{node.label}</span>
          </span>
          {hasChildren && <ChevronRight className="w-3.5 h-3.5 text-gray-400" />}
        </button>
      )}

      {hasChildren && open && (
        <>
          {/* bridge to the submenu, on whichever side it opened */}
          <div className={cn('absolute top-0 h-full w-2', flip ? 'right-full' : 'left-full')} />
          <div
            className={cn(
              'absolute top-0 min-w-[220px] bg-white border border-gray-200 rounded-xl shadow-theme-lg py-1.5 z-[999999] animate-nav-submenu',
              flip
                ? 'right-[calc(100%+4px)] origin-top-right'
                : 'left-[calc(100%+4px)] origin-top-left'
            )}
          >
            {node.children.map((c) => (
              <SubMenuRow key={c.menu_id} node={c} onLeafClick={onLeafClick} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/* ─── Hover-dropdown nav item (top-level) ─────────────────────────── */
function TopNavItem({ item }: { item: NavNode }) {
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const closeTimer = useRef<number | null>(null)
  // Right-most menus (e.g. Report) would clip if the panel always opened from
  // the left edge — align it to the trigger's right edge when that happens.
  const wrapRef = useRef<HTMLDivElement>(null)
  const [alignRight, setAlignRight] = useState(false)

  const hasChildren = item.children.length > 0
  const selfPath = !hasChildren ? item.link : ''

  const childActive = hasChildren
    ? item.children.some((c) => isChildTreeActive(c, location.pathname))
    : false
  const selfActive = selfPath
    ? location.pathname === selfPath || location.pathname.startsWith(selfPath + '/')
    : false
  const isActive = childActive || selfActive

  function onEnter() {
    if (closeTimer.current) { window.clearTimeout(closeTimer.current); closeTimer.current = null }
    if (hasChildren) setOpen(true)
  }
  function onLeave() {
    if (!hasChildren) return
    closeTimer.current = window.setTimeout(() => setOpen(false), 120)
  }

  useLayoutEffect(() => {
    if (!open || !wrapRef.current) return
    const PANEL_W = 220
    const MARGIN = 8
    const r = wrapRef.current.getBoundingClientRect()
    setAlignRight(r.left + PANEL_W + MARGIN > window.innerWidth)
  }, [open])

  const triggerCls = cn(
    'flex items-center gap-2 px-3 h-10 rounded-lg text-theme-sm transition-colors duration-150 whitespace-nowrap',
    isActive
      ? 'text-brand-600 font-medium bg-brand-50'
      : open
      ? 'text-gray-800 bg-gray-100 font-medium'
      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-800'
  )

  return (
    <div ref={wrapRef} className="relative" onMouseEnter={onEnter} onMouseLeave={onLeave}>
      {selfPath && !hasChildren ? (
        <NavLink to={selfPath} className={triggerCls}>
          <span className={isActive ? 'text-brand-600' : 'text-gray-500'}>{item.icon}</span>
          <span>{item.label}</span>
        </NavLink>
      ) : (
        <button type="button" className={triggerCls}>
          <span className={isActive ? 'text-brand-600' : 'text-gray-500'}>{item.icon}</span>
          <span>{item.label}</span>
          {hasChildren && (
            <ChevronDown className={cn('w-3.5 h-3.5 text-gray-400 transition-transform', open && 'rotate-180')} />
          )}
        </button>
      )}

      {hasChildren && open && (
        <>
          {/* invisible bridge to prevent flicker */}
          <div className="absolute left-0 right-0 top-full h-2" />
          <div className={cn(
            'absolute top-[calc(100%+6px)] min-w-[220px] bg-white border border-gray-200 rounded-xl shadow-theme-lg py-1.5 z-[999999] animate-nav-dropdown',
            alignRight ? 'right-0 origin-top-right' : 'left-0 origin-top'
          )}>
            {item.children.map((c) => (
              <SubMenuRow key={c.menu_id} node={c} onLeafClick={() => setOpen(false)} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function PasswordField({ label, value, onChange, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string
}) {
  const [show, setShow] = useState(false)
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[13px] font-medium text-gray-700">{label}</span>
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full h-9 px-3 pr-9 border border-gray-300 rounded text-sm text-gray-800 outline-none focus:border-brand-400 bg-white"
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setShow((v) => !v)}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </label>
  )
}

export default function AppHeader({ onMobileMenuToggle }: Props) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const { menus: rawMenus } = useMenus()
  const menus: NavNode[] = rawMenus.map((m) => toNavNode(m, 0))

  // Change password
  const [gpassOpen, setGpassOpen] = useState(false)
  const [confirmGpass, setConfirmGpass] = useState(false)
  const [gpassLoading, setGpassLoading] = useState(false)
  const [oldPass, setOldPass] = useState('')
  const [newPass, setNewPass] = useState('')
  const [newPass2, setNewPass2] = useState('')

  // Close user dropdown on outside click
  const userMenuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!userMenuOpen) return
    function onMd(e: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) setUserMenuOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [userMenuOpen])

  function openGpass() {
    setUserMenuOpen(false)
    setOldPass(''); setNewPass(''); setNewPass2('')
    setGpassOpen(true)
  }

  function handleGpassSubmit() {
    if (!oldPass) { toast.error('Password saat ini wajib diisi'); return }
    if (!newPass) { toast.error('Password baru wajib diisi'); return }
    if (newPass !== newPass2) { toast.error('Ulangi password tidak cocok'); return }
    if (newPass.length < 4) { toast.error('Password baru minimal 4 karakter'); return }
    setConfirmGpass(true)
  }

  async function handleGpassConfirm() {
    setGpassLoading(true)
    try {
      const res = await apiFetch<{ success: boolean; msg?: string }>(API.changePassword, {
        method: 'POST',
        body: toFormBody({ old_password: oldPass, new_password: newPass }),
      })
      if (!res.success) { toast.error(res.msg ?? 'Gagal mengganti password'); return }
      toast.success('Password berhasil diubah')
      setConfirmGpass(false)
      setGpassOpen(false)
    } catch {
      toast.error('Tidak dapat terhubung ke server')
    } finally {
      setGpassLoading(false)
    }
  }

  async function handleLogout() {
    setLoggingOut(true)
    await logout()
    setConfirmLogout(false)
    toast.success('Anda telah keluar')
    navigate('/login', { replace: true })
  }

  return (
    <header className="sticky top-0 z-[99999] bg-white border-b border-gray-200 font-outfit">
      <div className="flex items-center h-[65px] px-4 gap-3">

        {/* Logo */}
        <Link to="/dashboard" className="flex items-center gap-2.5 flex-shrink-0 pr-2">
          <div className="w-8 h-8 rounded-lg bg-red-500 flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-white">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z"/>
            </svg>
          </div>
          <div className="hidden sm:flex flex-col leading-tight">
            <span className="font-semibold text-gray-900 text-base tracking-tight whitespace-nowrap">
              {import.meta.env.VITE_SHORT_NAME}
            </span>
            <span className="text-[9px] text-black tracking-wide">
              v{import.meta.env.VITE_APP_VERSION ?? '1.0.0'}
            </span>
          </div>
        </Link>

        {/* Mobile menu trigger — opens drawer with sidebar-style nav (still useful for narrow screens) */}
        <button
          onClick={onMobileMenuToggle}
          className="lg:hidden h-10 w-10 flex items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:bg-gray-100 transition-colors flex-shrink-0"
        >
          <svg viewBox="0 0 20 20" fill="none" className="w-5 h-5"><path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
        </button>

        {/* Top horizontal nav */}
        <nav className="hidden lg:flex items-center gap-1 ml-2" style={{ zoom: '90%' }}>
          {menus.map((item) => (
            <TopNavItem key={item.menu_id} item={item} />
          ))}
        </nav>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Right icons */}
        <div className="flex items-center gap-2">

          {/* Branch select */}
          <BranchSelect />

          {/* User avatar + name */}
          <div className="relative" ref={userMenuRef}>
            <button
              onClick={() => setUserMenuOpen((v) => !v)}
              className="flex items-center gap-2.5 pl-2 pr-1 py-1 rounded-full hover:bg-gray-100 transition-colors"
            >
              <div className="h-9 w-9 rounded-full bg-brand-100 flex items-center justify-center text-brand-600 font-semibold text-sm flex-shrink-0 border-2 border-brand-200">
                {user?.user_nama?.charAt(0).toUpperCase() ?? 'U'}
              </div>
              <div className="hidden sm:block text-left">
                <p className="text-theme-sm font-medium text-gray-800 leading-tight">{user?.user_nama}</p>
                <p className="text-theme-xs text-gray-400 leading-tight">{user?.user_groupname}</p>
              </div>
              <ChevronDown className={cn('w-4 h-4 text-gray-400 transition-transform duration-150', userMenuOpen && 'rotate-180')} />
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 top-full mt-1 w-52 bg-white border border-gray-200 rounded-xl shadow-theme-lg py-1 z-[999999]">
                <div className="px-4 py-2.5 border-b border-gray-100">
                  <p className="text-theme-sm font-medium text-gray-800">{user?.user_nama}</p>
                  <p className="text-theme-xs text-gray-400">{user?.user_cabangnama}</p>
                </div>
                <button
                  onClick={openGpass}
                  className="w-full text-left px-4 py-2 text-theme-sm text-gray-700 hover:bg-gray-50 transition-colors flex items-center gap-2"
                >
                  <KeyRound className="w-3.5 h-3.5 text-gray-400" />
                  Ganti Password
                </button>
                <Link
                  to="/about"
                  onClick={() => setUserMenuOpen(false)}
                  className="w-full text-left px-4 py-2 text-theme-sm text-gray-700 hover:bg-gray-50 transition-colors flex items-center gap-2"
                >
                  <Info className="w-3.5 h-3.5 text-gray-400" />
                  About
                </Link>
                <div className="h-px bg-gray-100 mx-2" />
                <button
                  onClick={() => { setUserMenuOpen(false); setConfirmLogout(true) }}
                  className="w-full text-left px-4 py-2 text-theme-sm text-error-600 hover:bg-error-50 transition-colors"
                >
                  Keluar
                </button>
              </div>
            )}
          </div>
        </div>

      </div>

      <ConfirmDialog
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={handleLogout}
        title="Keluar dari sistem?"
        message="Sesi Anda akan diakhiri dan Anda akan diarahkan ke halaman login."
        confirmText="Ya, Keluar"
        cancelText="Batal"
        variant="danger"
        loading={loggingOut}
      />

      <Modal
        open={gpassOpen}
        onClose={() => setGpassOpen(false)}
        title="Ganti Password"
        width={380}
        centered
        zoom={1}
        maxHeight="90vh"
        footer={
          <div className="flex items-center gap-2">
            <button
              onClick={() => setGpassOpen(false)}
              className="h-9 px-4 rounded border border-gray-200 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
            >
              Batal
            </button>
            <button
              onClick={handleGpassSubmit}
              className="h-9 px-5 rounded bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700 transition-colors shadow-sm"
            >
              Simpan
            </button>
          </div>
        }
      >
        <div className="px-5 py-4 flex flex-col gap-4" style={{ zoom: '90%' }}>
          <PasswordField label="Password Saat Ini" value={oldPass} onChange={setOldPass} placeholder="Masukkan password saat ini" />
          <PasswordField label="Password Baru" value={newPass} onChange={setNewPass} placeholder="Minimal 4 karakter" />
          <PasswordField label="Ulangi Password Baru" value={newPass2} onChange={setNewPass2} placeholder="Ulangi password baru" />
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmGpass}
        onClose={() => setConfirmGpass(false)}
        onConfirm={handleGpassConfirm}
        title="Ganti Password?"
        message="Password Anda akan diganti. Pastikan Anda mengingat password baru."
        confirmText="Ya, Ganti"
        cancelText="Batal"
        variant="primary"
        loading={gpassLoading}
      />
    </header>
  )
}
