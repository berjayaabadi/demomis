import * as React from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── PageHeader ───────────────────────────────────────────────────────────────
// Breadcrumb + judul halaman + optional slot kanan (mis. cabang filter)
// Usage:
//   <PageHeader
//     breadcrumbs={[{ label: 'Master Data', href: '#' }, { label: 'Customers' }]}
//     title="Customers"
//     right={<CabangSelect ... />}
//   />

export interface BreadcrumbItem {
  label: string
  href?: string
}

export interface PageHeaderProps {
  breadcrumbs?: BreadcrumbItem[]
  title: React.ReactNode
  /** Slot kanan sejajar judul (mis. cabang filter) */
  right?: React.ReactNode
  className?: string
}

export function PageHeader({ breadcrumbs, title, right, className }: PageHeaderProps) {
  return (
    <div className={cn('flex-shrink-0 pb-3', className)}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav className="flex items-center gap-2 text-[13px] text-gray-400 flex-wrap">
          {breadcrumbs.map((b, i) => (
            <React.Fragment key={i}>
              {i > 0 && <ChevronRight className="w-3 h-3 flex-shrink-0" />}
              {b.href
                ? <a href={b.href} className="text-brand-500 hover:text-brand-600 transition-colors">{b.label}</a>
                : <span className="text-gray-700 font-medium">{b.label}</span>
              }
            </React.Fragment>
          ))}
        </nav>
      )}
      <div className="mt-1 flex items-end justify-between gap-4 flex-wrap">
        <h1 className="text-[28px] font-semibold text-gray-900 tracking-tight leading-tight">
          {title}
        </h1>
        {right && <div className="flex-shrink-0">{right}</div>}
      </div>
    </div>
  )
}

// ─── Toolbar ─────────────────────────────────────────────────────────────────
// Bar abu-abu di atas tabel — zoom 108%, border bawah disembunyikan agar
// menyatu dengan border tabel di bawahnya.
// Usage:
//   <Toolbar>
//     <ToolbarButton icon={<Plus />}>New</ToolbarButton>
//     <ToolbarDivider />
//     <ToolbarSearch ... />
//   </Toolbar>

export interface ToolbarProps {
  children: React.ReactNode
  className?: string
  style?: React.CSSProperties
}

export function Toolbar({ children, className, style }: ToolbarProps) {
  return (
    <div
      className={cn(
        'relative z-20 flex-shrink-0 mb-[-4px]',
        'bg-gray-50 border border-gray-200 border-b-0 rounded-t-lg',
        className,
      )}
      style={{ zoom: '108%', ...style }}
    >
      {/* inner: scrollable horizontal on mobile, wrap on desktop */}
      <div className="flex items-center gap-2 px-3 py-2 overflow-x-auto overflow-y-visible scrollbar-hide min-w-0">
        {children}
      </div>
    </div>
  )
}

// ─── ToolbarButton ────────────────────────────────────────────────────────────
// Tombol kecil toolbar — h-7, outline style, cocok untuk "New", "Reset", dst.
// Beda dari Button (h-8/h-9) — ukuran toolbar lebih compact.

export interface ToolbarButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: React.ReactNode
  active?: boolean
}

export function ToolbarButton({ icon, active, className, children, ...props }: ToolbarButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center gap-1.5 h-7 px-2.5 text-[13px] font-medium',
        'rounded border border-gray-300 bg-white transition-colors flex-shrink-0',
        'hover:bg-gray-100 hover:border-gray-400',
        'disabled:opacity-40 disabled:cursor-not-allowed',
        active && 'bg-brand-50 border-brand-300 text-brand-700',
        !active && 'text-gray-700',
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </button>
  )
}

// ─── ToolbarGhostButton ───────────────────────────────────────────────────────
// Tombol toolbar tanpa border — untuk "Adv Search", "Reset Search"

export const ToolbarGhostButton = React.forwardRef<HTMLButtonElement, ToolbarButtonProps>(
  ({ icon, className, children, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={cn(
        'inline-flex items-center gap-1.5 h-7 px-2.5 text-[13px] font-medium text-gray-700',
        'rounded transition-colors flex-shrink-0',
        'hover:bg-gray-100',
        'disabled:opacity-40 disabled:cursor-not-allowed',
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </button>
  )
)
ToolbarGhostButton.displayName = 'ToolbarGhostButton'

// ─── ToolbarSearch ────────────────────────────────────────────────────────────

export interface ToolbarSearchProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
}

export const ToolbarSearch = React.forwardRef<HTMLInputElement, ToolbarSearchProps>(
  function ToolbarSearch({ label = 'Search :', className, ...props }, ref) {
    return (
      <label className="text-[13px] text-gray-600 flex items-center gap-2 flex-shrink-0">
        <span className="whitespace-nowrap">{label}</span>
        <input
          ref={ref}
          type="text"
          className={cn(
            'h-7 px-2 border border-gray-300 bg-white text-[13px] text-gray-700',
            'placeholder:text-gray-400 outline-none focus:border-brand-400',
            'rounded-sm w-[180px] sm:w-[220px]',
            className,
          )}
          {...props}
        />
      </label>
    )
  }
)

// ─── ToolbarDivider ───────────────────────────────────────────────────────────

export function ToolbarDivider() {
  return <div className="h-5 w-px bg-gray-300 mx-1 flex-shrink-0" />
}

// ─── ToolbarMenu ──────────────────────────────────────────────────────────────
// Ghost-style toolbar button that opens a dropdown menu. The panel is portaled to
// <body> at viewport-fixed coords measured from the trigger, so it NEVER gets
// clipped by a table/overflow below it (fixes the old `absolute z-50` dropdowns
// that hid behind the schedule table). Pass menu items via a render function that
// receives `close` — use <ToolbarMenuItem> for each entry.
//
//   <ToolbarMenu label="Export / Import" icon={<FileIcon/>}>
//     {(close) => (<>
//       <ToolbarMenuItem icon={...} onClick={() => { close(); doUpload() }}>Upload</ToolbarMenuItem>
//       ...
//     </>)}
//   </ToolbarMenu>

export interface ToolbarMenuProps {
  label: React.ReactNode
  icon?: React.ReactNode
  disabled?: boolean
  /** Panel width in px. Default 220. */
  width?: number
  className?: string
  children: (close: () => void) => React.ReactNode
}

export function ToolbarMenu({ label, icon, disabled, width = 220, className, children }: ToolbarMenuProps) {
  const [open, setOpen] = React.useState(false)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const [rect, setRect] = React.useState<{ left: number; top: number; openRight: boolean } | null>(null)

  React.useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const r = triggerRef.current.getBoundingClientRect()
    // Open aligned to the trigger's left, but flip to right-align if it would
    // overflow the viewport's right edge.
    const overflowsRight = r.left + width > window.innerWidth - 8
    setRect({
      left: overflowsRight ? r.right - width : r.left,
      top: r.bottom + 4,
      openRight: overflowsRight,
    })
  }, [open, width])

  React.useEffect(() => {
    if (!open) return
    function onMouseDown(e: MouseEvent) {
      const t = e.target as Node
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return
      setOpen(false)
    }
    function onReflow(e: Event) {
      if (panelRef.current && e.target instanceof Node && panelRef.current.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('scroll', onReflow, true)
    window.addEventListener('resize', onReflow)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('scroll', onReflow, true)
      window.removeEventListener('resize', onReflow)
    }
  }, [open])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={cn(
          'inline-flex items-center gap-1.5 h-7 px-2.5 text-[13px] font-medium text-gray-700',
          'rounded transition-colors flex-shrink-0 hover:bg-gray-100',
          'disabled:opacity-40 disabled:cursor-not-allowed',
          className,
        )}
      >
        {icon}
        {label}
        <ChevronDown className={cn('w-3.5 h-3.5 text-gray-400 transition-transform', open && 'rotate-180')} />
      </button>

      {open && rect && createPortal(
        <div
          ref={panelRef}
          className="fixed z-[100001] bg-white border border-gray-200 rounded-lg shadow-lg py-1 overflow-hidden"
          style={{ left: rect.left, top: rect.top, width }}
        >
          {children(() => setOpen(false))}
        </div>,
        document.body,
      )}
    </>
  )
}

export interface ToolbarMenuItemProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: React.ReactNode
  /** Hover tint. Default neutral gray. */
  tone?: 'default' | 'blue' | 'green' | 'red'
}

const MENU_TONE: Record<NonNullable<ToolbarMenuItemProps['tone']>, string> = {
  default: 'hover:bg-gray-50',
  blue: 'hover:bg-blue-50',
  green: 'hover:bg-green-50',
  red: 'hover:bg-red-50',
}

export function ToolbarMenuItem({ icon, tone = 'default', className, children, ...props }: ToolbarMenuItemProps) {
  return (
    <button
      type="button"
      className={cn(
        'w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-gray-700 transition-colors text-left',
        'disabled:opacity-40 disabled:cursor-not-allowed',
        MENU_TONE[tone],
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </button>
  )
}
