import * as React from 'react'
import { Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── Button ───────────────────────────────────────────────────────────────────
// One props-based button covering every app style:
//   variant="primary"        — solid black (gray-900), white text   [gambar 3]
//   variant="danger"         — solid red
//   variant="secondary"      — light gray fill
//   variant="outline"        — white bg + border (icon buttons like "New Branch") [gambar 1]
//   variant="outline-danger" — white bg + red border/text (delete actions that
//                              shouldn't compete visually with the primary action)
//   variant="ghost"          — transparent, hover gray
// Plus:
//   loading  — shows a spinner and disables the button         [gambar 2]
//   icon     — leading icon node (rendered before children)
//
// Usage:
//   <Button>Button</Button>
//   <Button variant="danger">Hapus</Button>
//   <Button variant="outline" icon={<GitBranch className="w-4 h-4" />}>New Branch</Button>
//   <Button loading>Generating</Button>
//   <DeleteButton onClick={...} count={selectedIds.size} />

type Variant = 'primary' | 'danger' | 'secondary' | 'outline' | 'outline-danger' | 'ghost'
type Size = 'sm' | 'md' | 'lg'

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-gray-900 text-white hover:bg-gray-800 active:bg-black border border-transparent shadow-sm',
  danger:
    'bg-error-600 text-white hover:bg-error-700 active:bg-error-800 border border-transparent shadow-sm',
  secondary:
    'bg-gray-100 text-gray-800 hover:bg-gray-200 active:bg-gray-300 border border-transparent',
  outline:
    'bg-white text-gray-800 border border-gray-300 hover:bg-gray-50 active:bg-gray-100 shadow-sm',
  'outline-danger':
    'bg-white text-error-600 border border-error-300 hover:bg-error-50 active:bg-error-100 shadow-sm',
  ghost:
    'bg-transparent text-gray-700 hover:bg-gray-100 active:bg-gray-200 border border-gray-300',
}

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px] rounded-md gap-1.5',
  md: 'h-9 px-4 text-sm rounded-lg gap-2',
  lg: 'h-11 px-6 text-[15px] rounded-lg gap-2',
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  /** Show a spinner and disable the button. */
  loading?: boolean
  /** Leading icon element, rendered before the label. Hidden while loading. */
  icon?: React.ReactNode
}

function Spinner() {
  return (
    <span
      className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin opacity-80"
      aria-hidden
    />
  )
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', loading = false, icon, disabled, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          'inline-flex items-center justify-center font-medium whitespace-nowrap transition-colors',
          'outline-none focus-visible:ring-2 focus-visible:ring-brand-200',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          VARIANTS[variant],
          SIZES[size],
          className,
        )}
        {...props}
      >
        {loading ? <Spinner /> : icon}
        {children}
      </button>
    )
  },
)
Button.displayName = 'Button'

// ─── DeleteButton ─────────────────────────────────────────────────────────────
// Standard bulk-delete toolbar button — outline-danger style (not a solid red
// block competing with the primary "New" action), pre-wired with the Trash2
// icon and a "Delete (N)" label. Use this instead of hand-rolling
// <Button variant="danger" icon={<Trash2 .../>}> per page, so every module's
// delete action looks & behaves the same.
//
// Usage:
//   <DeleteButton count={selectedIds.size} onClick={() => promptDelete(...)} />
export interface DeleteButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Number of selected rows — shown as "Delete (N)" and used to auto-disable at 0. */
  count?: number
  size?: Size
  /** Override the base label. Default 'Delete'. */
  label?: string
}

export const DeleteButton = React.forwardRef<HTMLButtonElement, DeleteButtonProps>(
  ({ count = 0, size = 'sm', label = 'Delete', disabled, ...props }, ref) => (
    <Button
      ref={ref}
      variant="outline-danger"
      size={size}
      icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} />}
      disabled={disabled ?? count === 0}
      {...props}
    >
      {label}{count > 0 ? ` (${count})` : ''}
    </Button>
  ),
)
DeleteButton.displayName = 'DeleteButton'

export default Button
