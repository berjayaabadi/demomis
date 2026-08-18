import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { toast } from 'sonner'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import ConfirmDialog from '@/components/ui/confirm-dialog'

interface SubItem {
  label: string
  children?: { label: string }[]
}
interface MenuItem {
  label: string
  items: SubItem[]
}

const MENUS: MenuItem[] = [
  {
    label: 'File',
    items: [{ label: 'Settings' }, { label: 'Logout' }],
  },
  {
    label: 'Appointment',
    items: [
      { label: 'Schedule Board' },
      { label: 'Appointment List' },
      {
        label: 'Resource',
        children: [
          { label: 'Jadwal dan Jumlah Tindakan' },
          { label: 'Resource Scheduling' },
        ],
      },
    ],
  },
  {
    label: 'Contacts',
    items: [{ label: 'Customers' }, { label: 'All Leads' }],
  },
  {
    label: 'Follow Up Center',
    items: [{ label: 'Follow Up List' }, { label: 'Courtesy Call' }],
  },
  {
    label: 'Marketing',
    items: [{ label: 'Campaign' }, { label: 'Events' }],
  },
]

const GRID_ICON = (
  <svg viewBox="0 0 12 12" className="w-3 h-3 flex-shrink-0 fill-current opacity-60">
    <rect x="0" y="0" width="5" height="5"/><rect x="7" y="0" width="5" height="5"/>
    <rect x="0" y="7" width="5" height="5"/><rect x="7" y="7" width="5" height="5"/>
  </svg>
)

/* ── Sub-item (with optional nested flyout) ── */
function SubMenu({ item, onClose, onLogout }: { item: SubItem; onClose: () => void; onLogout: () => void }) {
  const [open, setOpen] = useState(false)
  const hasChildren = !!item.children?.length

  if (!hasChildren) {
    const handleClick = () => {
      if (item.label === 'Logout') { onClose(); onLogout(); return }
      onClose()
    }
    return (
      <button
        className="w-full text-left px-3 py-[3px] text-[12px] text-gray-800 hover:bg-[#316ac5] hover:text-white flex items-center gap-2 whitespace-nowrap"
        onClick={handleClick}
      >
        {GRID_ICON}
        {item.label}
      </button>
    )
  }

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button className="w-full text-left px-3 py-[3px] text-[12px] text-gray-800 hover:bg-[#316ac5] hover:text-white flex items-center justify-between gap-4 whitespace-nowrap">
        <span className="flex items-center gap-2">
          {GRID_ICON}
          {item.label}
        </span>
        <ChevronRight className="w-3 h-3 opacity-60" />
      </button>
      {open && (
        <div className="absolute left-full top-0 min-w-[210px] bg-white border border-gray-400 shadow-theme-sm py-0.5 z-[9999]">
          {item.children!.map((child) => (
            <button
              key={child.label}
              className="w-full text-left px-3 py-[3px] text-[12px] text-gray-800 hover:bg-[#316ac5] hover:text-white whitespace-nowrap"
              onClick={onClose}
            >
              {child.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/* ── Top-level menu button ── */
function MenuButton({ menu, onLogout }: { menu: MenuItem; onLogout: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex items-center gap-1 px-2 py-[2px] text-[12px] border',
          'transition-colors duration-100',
          open
            ? 'bg-[#316ac5] text-white border-[#316ac5]'
            : 'bg-[#ece9d8] text-gray-800 border-transparent hover:border-gray-400 hover:bg-[#d4d0c8]'
        )}
      >
        <svg viewBox="0 0 12 12" className="w-3 h-3 flex-shrink-0 fill-current opacity-70">
          <rect x="0" y="0" width="5" height="5"/><rect x="7" y="0" width="5" height="5"/>
          <rect x="0" y="7" width="5" height="5"/><rect x="7" y="7" width="5" height="5"/>
        </svg>
        {menu.label}
        <ChevronDown className={cn('w-3 h-3 opacity-60 transition-transform duration-100', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute left-0 top-full min-w-[190px] bg-white border border-gray-400 shadow-theme-sm py-0.5 z-[9999]">
          {menu.items.map((item) => (
            <SubMenu key={item.label} item={item} onClose={() => setOpen(false)} onLogout={onLogout} />
          ))}
        </div>
      )}
    </div>
  )
}

/* ── Main Navbar ── */
export default function AppNavbar() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)

  async function handleLogout() {
    setLoggingOut(true)
    await logout()
    setConfirmLogout(false)
    toast.success('Anda telah keluar')
    navigate('/login', { replace: true })
  }

  return (
    <div className="font-outfit select-none">

      {/* Row 1 — Menu bar: light gray Windows-XP style */}
      <div
        className="flex items-center justify-between px-1 py-0.5 border-b border-gray-400"
        style={{ background: 'linear-gradient(to bottom, #f5f4ea, #ece9d8)' }}
      >
        <nav className="flex items-center gap-0.5 flex-wrap">
          {MENUS.map((menu) => (
            <MenuButton key={menu.label} menu={menu} onLogout={() => setConfirmLogout(true)} />
          ))}
        </nav>
      </div>

      {/* Row 2 — Branch bar: white, bold Branch label, address center, user info right */}
      <div className="bg-white border-b border-gray-300 px-3 py-1 flex items-center gap-3 min-h-[28px]">
        {/* Branch label + dropdown */}
        <span className="text-[12px] font-bold text-gray-900 flex-shrink-0">Branch:</span>
        <select
          className="text-[12px] border border-gray-400 px-1.5 py-0 bg-white text-gray-800 outline-none focus:border-brand-400 cursor-pointer h-[22px] rounded-sm"
        >
          <option>{user?.user_cabangnama ?? 'Semua Cabang'}</option>
        </select>

        {/* Pin icon + address */}
        <span className="flex items-center gap-1 text-[12px] text-gray-500 flex-1 min-w-0">
          <svg viewBox="0 0 16 20" className="w-3 h-3.5 fill-red-500 flex-shrink-0">
            <path d="M8 0C4.686 0 2 2.686 2 6c0 5.25 6 14 6 14s6-8.75 6-14c0-3.314-2.686-6-6-6zm0 8.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/>
          </svg>
          <span className="truncate">Jl. H. Tjutjup Suparna No.5 Blok F3, Damai Baru, Balikpapan Selatan, Balikpapan City, East Kalimantan 76125</span>
        </span>

        {/* User greeting — right aligned, red like screenshot */}
        <span className="text-[12px] text-red-600 flex-shrink-0 whitespace-nowrap">
          Selamat datang, {user?.user_nama} ({user?.user_groupname})
          {' '}
          <button
            onClick={() => setConfirmLogout(true)}
            className="text-red-600 hover:text-red-800 font-normal transition-colors"
          >
            [ Keluar ]
          </button>
        </span>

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
      </div>
    </div>
  )
}
