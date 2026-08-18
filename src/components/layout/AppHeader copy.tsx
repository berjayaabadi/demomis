import { useState, useRef, useEffect } from 'react'
import { useNavigate, NavLink, useLocation, Link } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { toast } from 'sonner'
import {
  Bell, ChevronDown, ChevronRight, KeyRound, Eye, EyeOff,
  LayoutGrid, Calendar, Users, Phone, Megaphone, Settings, Package, Boxes,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import BranchSelect from './BranchSelect'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import Modal from '@/components/ui/modal'
import { API, apiFetch, toFormBody } from '@/lib/api'

interface Props {
  collapsed: boolean
  onToggleCollapse: () => void
  onMobileMenuToggle: () => void
}

/* ─── Route map — child label → path ────────────────── */
const CHILD_ROUTES: Record<string, string> = {
  'Dashboard':            '/dashboard',
  'Customers':            '/contacts/customers',
  'Leads':                '/contacts/leads',
  'Schedule Board':       '/appointment/schedule',
  'Appointment List':     '/appointment/list',
  'Follow Up List':       '/followup/list',
  'Courtesy Call':        '/followup/courtesy',
  'Campaign':             '/marketing/campaign',
  'Events':               '/marketing/events',
  'Released Product':     '/klinik/released-product',
  'All Resources':        '/resources/all',
  'Resource Scheduling':  '/resources/scheduling',
  'Schedule Overview':    '/resources/schedule-overview',
  'Settings':             '/settings',
}

interface NavChild { label: string; icon?: React.ReactNode; children?: NavChild[] }
interface NavItem { label: string; icon: React.ReactNode; children?: NavChild[] }

/* Top-level horizontal items */
const TOP_NAV: NavItem[] = [
  { label: 'Dashboard', icon: <LayoutGrid className="w-[18px] h-[18px]" /> },
  { label: 'Contacts',  icon: <Users className="w-[18px] h-[18px]" />, children: [{ label: 'Customers' }, { label: 'Leads' }] },
  {
    label: 'Klinik',
    icon: <Boxes className="w-[18px] h-[18px]" />,
    children: [
      { label: 'Appointment',      icon: <Calendar className="w-[14px] h-[14px]" />,  children: [{ label: 'Schedule Board' }, { label: 'Appointment List' }] },
      { label: 'Follow Up',        icon: <Phone className="w-[14px] h-[14px]" />,     children: [{ label: 'Follow Up List' }, { label: 'Courtesy Call' }] },
      { label: 'Marketing',        icon: <Megaphone className="w-[14px] h-[14px]" />, children: [{ label: 'Campaign' }, { label: 'Events' }] },
      { label: 'Released Product', icon: <Package className="w-[14px] h-[14px]" /> },
      { label: 'Resources',        icon: <Boxes className="w-[14px] h-[14px]" />,     children: [{ label: 'All Resources' }, { label: 'Resource Scheduling' }, { label: 'Schedule Overview' }] },
    ],
  },
  { label: 'Settings', icon: <Settings className="w-[18px] h-[18px]" /> },
]

/* Check if a child (any depth) is currently active */
function isChildTreeActive(node: NavChild, pathname: string): boolean {
  if (node.children?.length) return node.children.some((c) => isChildTreeActive(c, pathname))
  const p = CHILD_ROUTES[node.label]
  return !!p && (pathname === p || pathname.startsWith(p + '/'))
}

/* Submenu row (level 2+) — may itself have a submenu that opens to the right */
function SubMenuRow({ node, onLeafClick }: { node: NavChild; onLeafClick: () => void }) {
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const closeTimer = useRef<number | null>(null)
  const openTimer = useRef<number | null>(null)

  const hasChildren = !!node.children?.length
  const p = !hasChildren ? CHILD_ROUTES[node.label] : undefined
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

  const rowCls = cn(
    'flex items-center justify-between gap-3 px-4 py-2 text-theme-sm transition-colors',
    active
      ? 'text-brand-600 font-medium bg-brand-50/50'
      : open && hasChildren
      ? 'text-gray-900 bg-gray-50'
      : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'
  )

  return (
    <div className="relative" onMouseEnter={onEnter} onMouseLeave={onLeave}>
      {p && !hasChildren ? (
        <NavLink to={p} onClick={onLeafClick} className={rowCls}>
          <span className="flex items-center gap-2.5">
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
          {/* bridge to the right submenu */}
          <div className="absolute left-full top-0 h-full w-2" />
          <div
            className="absolute left-[calc(100%+4px)] top-0 min-w-[220px] bg-white border border-gray-200 rounded-xl shadow-theme-lg py-1.5 z-[999999] origin-top-left animate-nav-submenu"
          >
            {node.children!.map((c) => (
              <SubMenuRow key={c.label} node={c} onLeafClick={onLeafClick} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/* ─── Hover-dropdown nav item (top-level) ─────────────────────────── */
function TopNavItem({ item }: { item: NavItem }) {
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const closeTimer = useRef<number | null>(null)

  const hasChildren = !!item.children?.length
  const selfPath = !hasChildren ? CHILD_ROUTES[item.label] : undefined

  const childActive = hasChildren
    ? item.children!.some((c) => isChildTreeActive(c, location.pathname))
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

  const triggerCls = cn(
    'flex items-center gap-2 px-3 h-10 rounded-lg text-theme-sm transition-colors duration-150 whitespace-nowrap',
    isActive
      ? 'text-brand-600 font-medium bg-brand-50'
      : open
      ? 'text-gray-800 bg-gray-100 font-medium'
      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-800'
  )

  return (
    <div className="relative" onMouseEnter={onEnter} onMouseLeave={onLeave}>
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
          <div className="absolute left-0 top-[calc(100%+6px)] min-w-[220px] bg-white border border-gray-200 rounded-xl shadow-theme-lg py-1.5 z-[999999] origin-top animate-nav-dropdown">
            {item.children!.map((c) => (
              <SubMenuRow key={c.label} node={c} onLeafClick={() => setOpen(false)} />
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
          <div className="w-8 h-8 rounded-lg bg-brand-500 flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-white">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z"/>
            </svg>
          </div>
          <span className="hidden sm:inline font-semibold text-gray-900 text-base tracking-tight whitespace-nowrap">
            MIS Clinic
          </span>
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
          {TOP_NAV.map((item) => (
            <TopNavItem key={item.label} item={item} />
          ))}
        </nav>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Right icons */}
        <div className="flex items-center gap-2">

          {/* Branch select */}
          <BranchSelect />

          {/* Notification bell */}
          <button className="relative h-11 w-11 flex items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:bg-gray-100 transition-colors">
            <Bell className="w-[18px] h-[18px]" />
            <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-orange-400 z-10">
              <span className="absolute inset-0 rounded-full bg-orange-400 animate-ping opacity-75" />
            </span>
          </button>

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
