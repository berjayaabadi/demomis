import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import AppSidebar from './AppSidebar'
import AppHeader from './AppHeader'
import MiniSidebar from './MiniSidebar'

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <div className="flex flex-col h-full overflow-hidden bg-gray-50 font-google-sans">
      <AppHeader
        collapsed={false}
        onToggleCollapse={() => {}}
        onMobileMenuToggle={() => setMobileOpen((v) => !v)}
      />

      {/* Mobile drawer only — desktop nav lives in AppHeader */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-[9998] lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <AppSidebar
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      <div className="relative flex flex-1 overflow-hidden">
        <MiniSidebar />
        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
