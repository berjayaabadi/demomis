import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface TabItem {
  key: string
  label: ReactNode
  content: ReactNode
  disabled?: boolean
}

interface TabsProps {
  tabs: TabItem[]
  defaultActive?: string
  active?: string
  onChange?: (key: string) => void
  className?: string
  tabListClassName?: string
}

export default function Tabs({ tabs, defaultActive, active, onChange, className, tabListClassName }: TabsProps) {
  const [internal, setInternal] = useState<string>(defaultActive ?? tabs[0]?.key ?? '')
  const current = active ?? internal

  function select(key: string) {
    if (active === undefined) setInternal(key)
    onChange?.(key)
  }

  const activeTab = tabs.find((t) => t.key === current) ?? tabs[0]

  return (
    <div className={cn('flex flex-col min-h-0', className)}>
      {/* Tab list */}
      <div className={cn('flex flex-nowrap items-center border-b border-gray-200 px-1 overflow-x-auto', tabListClassName)}>
        {tabs.map((t, idx) => {
          const isActive = t.key === current
          return (
            <div key={t.key} className="flex items-center">
              {idx > 0 && <span className="text-gray-300 text-[11px] select-none px-0.5">|</span>}
              <button
                type="button"
                disabled={t.disabled}
                onClick={() => select(t.key)}
                className={cn(
                  'relative px-3 py-2 text-[12.5px] font-medium whitespace-nowrap rounded-md transition-colors',
                  'disabled:opacity-40 disabled:cursor-not-allowed',
                  isActive
                    ? 'bg-brand-100 text-gray-900 shadow-sm'
                    : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
                )}
              >
                {t.label}
              </button>
            </div>
          )
        })}
      </div>

      {/* Active content */}
      <div className="flex-1 min-h-0 flex flex-col">
        {activeTab?.content}
      </div>
    </div>
  )
}
