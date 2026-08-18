import * as React from 'react'
import { cn } from '@/lib/utils'

// ─── AddonButton ──────────────────────────────────────────────────────────────
// Compact toolbar "add-on" button — the small, light, ghost-style action used in
// page toolbars (e.g. the Schedule Board's Reload / Reset / Show Full / New
// Appointment buttons). Pass a colored icon node; the label sits beside it.
//
//   <AddonButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500" />}>Reload</AddonButton>
//   <AddonButton bordered icon={<Plus className="w-3.5 h-3.5 text-green-600" strokeWidth={2.5} />}>New</AddonButton>
//   <AddonButton icon={<RefreshCw className="w-3.5 h-3.5 text-blue-500 animate-spin" />}>Reload</AddonButton>
//
// For solid primary/danger actions (black Add, red Delete) use the base `Button`
// component with variant="primary"|"danger" instead — AddonButton is only the
// light toolbar treatment.

export interface AddonButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Leading icon node (give it its own color class, e.g. text-blue-500). */
  icon?: React.ReactNode
  /** Render with a visible border (like the "New Appointment" action). */
  bordered?: boolean
}

export const AddonButton = React.forwardRef<HTMLButtonElement, AddonButtonProps>(
  ({ className, icon, bordered = false, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        type="button"
        className={cn(
          'flex items-center gap-1.5 h-7 px-2.5 text-[14px] font-medium text-gray-700 rounded',
          'transition-colors flex-shrink-0 hover:bg-gray-100',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          bordered && 'border border-gray-300',
          className,
        )}
        {...props}
      >
        {icon}
        {children}
      </button>
    )
  },
)
AddonButton.displayName = 'AddonButton'

export default AddonButton
