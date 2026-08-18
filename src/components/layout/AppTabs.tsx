import { useState } from 'react'
import { cn } from '@/lib/utils'

interface Tab {
  id: string
  label: string
  closable?: boolean
}

const DEFAULT_TABS: Tab[] = [
  { id: 'schedule', label: 'Schedule Board', closable: true },
  { id: 'leads', label: 'All Leads', closable: false },
]

interface Props {
  activeTab: string
  onTabChange: (id: string) => void
}

export default function AppTabs({ activeTab, onTabChange }: Props) {
  const [tabs, setTabs] = useState<Tab[]>(DEFAULT_TABS)

  function closeTab(e: React.MouseEvent, id: string) {
    e.stopPropagation()
    const next = tabs.filter((t) => t.id !== id)
    setTabs(next)
    if (activeTab === id && next.length) onTabChange(next[next.length - 1].id)
  }

  return (
    /* Tab bar background: same light gray as screenshot */
    <div className="flex items-center gap-0.5 px-1 pt-1 border-b border-gray-400 font-outfit"
      style={{ background: '#f0efe4' }}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab
        return (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={cn(
              'flex items-center gap-1.5 px-3 py-[3px] text-[12px] border border-b-0',
              'whitespace-nowrap transition-none',
              isActive
                /* Active: blue solid like screenshot #316ac5 */
                ? 'bg-[#316ac5] text-white border-[#316ac5]'
                /* Inactive: white with gray border */
                : 'bg-white text-gray-800 border-gray-400 hover:bg-gray-50'
            )}
          >
            {/* Small page/document icon */}
            <svg viewBox="0 0 12 12" className={cn('w-3 h-3 flex-shrink-0', isActive ? 'fill-white' : 'fill-gray-500')}>
              <rect x="0" y="0" width="5" height="5"/><rect x="7" y="0" width="5" height="5"/>
              <rect x="0" y="7" width="5" height="5"/><rect x="7" y="7" width="5" height="5"/>
            </svg>
            {tab.label}
            {/* Close button */}
            <span
              role="button"
              onClick={(e) => closeTab(e, tab.id)}
              className={cn(
                'ml-1 w-3.5 h-3.5 flex items-center justify-center text-[10px] leading-none flex-shrink-0',
                'border transition-colors',
                isActive
                  ? 'border-white/50 text-white hover:bg-white/20'
                  : 'border-gray-400 text-gray-500 hover:bg-gray-200 hover:text-gray-800'
              )}
              aria-label="Tutup tab"
            >
              ×
            </span>
          </button>
        )
      })}
    </div>
  )
}
