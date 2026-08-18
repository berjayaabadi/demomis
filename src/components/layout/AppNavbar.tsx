import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { toast } from 'sonner'
import { ChevronDown, ChevronRight, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { API, apiFetch } from '@/lib/api'

interface MenuNode {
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
  menus: MenuNode[]
}

interface Cabang {
  cabang_id: number
  cabang_kode: string
  cabang_nama: string
}

const GRID_ICON = (
  <svg viewBox="0 0 12 12" className="w-3 h-3 flex-shrink-0 fill-current opacity-60">
    <rect x="0" y="0" width="5" height="5"/><rect x="7" y="0" width="5" height="5"/>
    <rect x="0" y="7" width="5" height="5"/><rect x="7" y="7" width="5" height="5"/>
  </svg>
)

/* ── Real-time Clock + Date ── */
function ClockWidget() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  const pad = (n: number) => String(n).padStart(2, '0')
  const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  const DAYS = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu']
  const MONTHS = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agt','Sep','Okt','Nov','Des']
  const dateStr = `${DAYS[now.getDay()]}, ${pad(now.getDate())} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`

  return (
    <div className="flex flex-col items-center leading-none flex-shrink-0 border-r border-gray-200 pr-3 mr-1">
      <span className="text-[13px] font-bold text-gray-800 tabular-nums tracking-tight">{timeStr}</span>
      <span className="text-[10px] text-gray-500 mt-0.5">{dateStr}</span>
    </div>
  )
}

/* ── Branch Dropdown for Navbar ── */
function NavBranchSelect({ cabangList, selected, onChange }: {
  cabangList: Cabang[]
  selected: string
  onChange: (kode: string) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const selectedNama = cabangList.find((c) => c.cabang_kode === selected)?.cabang_nama ?? selected

  return (
    <div ref={ref} className="relative flex items-center gap-1.5 flex-shrink-0">
      <span className="text-[12px] font-bold text-gray-900">Branch:</span>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 h-[22px] px-2 border border-gray-400 bg-white text-[12px] text-gray-800 rounded-sm hover:border-brand-400 transition-colors"
      >
        <span className="truncate max-w-[160px]">{selectedNama}</span>
        <ChevronDown className={cn('w-3 h-3 text-gray-500 transition-transform flex-shrink-0', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-0.5 min-w-[200px] max-h-[280px] overflow-y-auto bg-white border border-gray-300 rounded shadow-theme-md z-[9999] scrollbar-hide">
          {cabangList.map((c) => {
            const active = c.cabang_kode === selected
            return (
              <button
                key={c.cabang_id}
                type="button"
                onClick={() => { onChange(c.cabang_kode); setOpen(false) }}
                className={cn(
                  'w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] transition-colors whitespace-nowrap',
                  active ? 'bg-brand-50 text-brand-600 font-medium' : 'text-gray-700 hover:bg-gray-50'
                )}
              >
                <span className="flex-1">{c.cabang_nama} <span className="text-gray-400 font-normal">- {c.cabang_kode}</span></span>
                {active && <Check className="w-3 h-3 text-brand-500 flex-shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ── Sub-item (with optional nested flyout) ── */
function SubMenu({
  node,
  onClose,
  onNavigate,
}: {
  node: MenuNode
  onClose: () => void
  onNavigate: (link: string) => void
}) {
  const [open, setOpen] = useState(false)
  const hasChildren = node.children.length > 0

  if (!hasChildren) {
    return (
      <button
        className="w-full text-left px-3 py-[3px] text-[12px] text-gray-800 hover:bg-[#316ac5] hover:text-white flex items-center gap-2 whitespace-nowrap"
        onClick={() => { onClose(); if (node.menu_link) onNavigate(node.menu_link) }}
      >
        {GRID_ICON}
        {node.menu_title}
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
        <span className="flex items-center gap-2">{GRID_ICON}{node.menu_title}</span>
        <ChevronRight className="w-3 h-3 opacity-60" />
      </button>
      {open && (
        <div className="absolute left-full top-0 min-w-[210px] bg-white border border-gray-400 shadow-theme-sm py-0.5 z-[9999]">
          {node.children.map((child) => (
            <SubMenu key={child.menu_id} node={child} onClose={onClose} onNavigate={onNavigate} />
          ))}
        </div>
      )}
    </div>
  )
}

/* ── Top-level menu button ── */
function MenuButton({ menu, onNavigate }: { menu: MenuNode; onNavigate: (link: string) => void }) {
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
        onClick={() => {
          if (menu.children.length === 0 && menu.menu_link) { onNavigate(menu.menu_link); return }
          setOpen((v) => !v)
        }}
        className={cn(
          'flex items-center gap-1 px-2 py-[2px] text-[12px] border transition-colors duration-100',
          open
            ? 'bg-[#316ac5] text-white border-[#316ac5]'
            : 'bg-[#ece9d8] text-gray-800 border-transparent hover:border-gray-400 hover:bg-[#d4d0c8]'
        )}
      >
        <svg viewBox="0 0 12 12" className="w-3 h-3 flex-shrink-0 fill-current opacity-70">
          <rect x="0" y="0" width="5" height="5"/><rect x="7" y="0" width="5" height="5"/>
          <rect x="0" y="7" width="5" height="5"/><rect x="7" y="7" width="5" height="5"/>
        </svg>
        {menu.menu_title}
        {menu.children.length > 0 && (
          <ChevronDown className={cn('w-3 h-3 opacity-60 transition-transform duration-100', open && 'rotate-180')} />
        )}
      </button>
      {open && menu.children.length > 0 && (
        <div className="absolute left-0 top-full min-w-[190px] bg-white border border-gray-400 shadow-theme-sm py-0.5 z-[9999]">
          {menu.children.map((child) => (
            <SubMenu key={child.menu_id} node={child} onClose={() => setOpen(false)} onNavigate={onNavigate} />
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
  const [loggingOut, setLoggingOut]       = useState(false)
  const [menus, setMenus]                 = useState<MenuNode[]>([])
  const [cabangList, setCabangList]       = useState<Cabang[]>([])
  const [selectedCabang, setSelectedCabang] = useState(user?.user_cabang ?? '')

  // Load menus
  useEffect(() => {
    apiFetch<MenusResponse>(API.getMenus)
      .then((res) => { if (res.success) setMenus(res.menus) })
      .catch(() => {})
  }, [])

  // Load cabang list — same logic as useCabangList
  useEffect(() => {
    if (!user) return
    setSelectedCabang(user.user_cabang)
    if (user.user_groupid === '1') {
      apiFetch<{ total: number; results: Cabang[] }>(API.cabangListWithAll)
        .then((r) => setCabangList((r.results ?? []).filter((c) => c.cabang_kode !== 'ALL')))
        .catch(() => {})
    } else {
      apiFetch<{ success: boolean; results: Cabang[] }>(API.cabangList)
        .then((r) => { if (r.success) setCabangList(r.results ?? []) })
        .catch(() => {})
    }
  }, [user])

  async function handleLogout() {
    setLoggingOut(true)
    await logout()
    setConfirmLogout(false)
    toast.success('Anda telah keluar')
    navigate('/login', { replace: true })
  }

  const handleNavigate = (link: string) => {
    if (link === 'logout' || link === '/logout') { setConfirmLogout(true); return }
    navigate(link)
  }

  return (
    <div className="font-outfit select-none">

      {/* Row 1 — Menu bar */}
      <div
        className="flex items-center justify-between px-1 py-0.5 border-b border-gray-400"
        style={{ background: 'linear-gradient(to bottom, #f5f4ea, #ece9d8)' }}
      >
        <nav className="flex items-center gap-0.5 flex-wrap">
          {menus.map((menu) => (
            <MenuButton key={menu.menu_id} menu={menu} onNavigate={handleNavigate} />
          ))}
        </nav>
        <div className="flex flex-col items-end pr-1 flex-shrink-0 leading-tight">
          <span className="text-[11px] font-semibold text-gray-500">
            {import.meta.env.VITE_SHORT_NAME}
          </span>
          <span className="text-[9px] text-gray-400">
            v{import.meta.env.VITE_APP_VERSION ?? '1.0.0'}
          </span>
        </div>
      </div>

      {/* Row 2 — Branch bar */}
      <div className="bg-white border-b border-gray-300 px-3 py-1 flex items-center gap-3 min-h-[32px]">

        {/* Clock + Date widget */}
        <ClockWidget />

        {/* Branch select */}
        <NavBranchSelect
          cabangList={cabangList}
          selected={selectedCabang}
          onChange={setSelectedCabang}
        />

        {/* Address */}
        <span className="flex items-center gap-1 text-[12px] text-gray-500 flex-1 min-w-0">
          <svg viewBox="0 0 16 20" className="w-3 h-3.5 fill-red-500 flex-shrink-0">
            <path d="M8 0C4.686 0 2 2.686 2 6c0 5.25 6 14 6 14s6-8.75 6-14c0-3.314-2.686-6-6-6zm0 8.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/>
          </svg>
          <span className="truncate">Jl. H. Tjutjup Suparna No.5 Blok F3, Damai Baru, Balikpapan Selatan, Balikpapan City, East Kalimantan 76125</span>
        </span>

        {/* User greeting */}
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
