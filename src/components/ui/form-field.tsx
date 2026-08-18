import * as React from 'react'
import { cn } from '@/lib/utils'

// ─── Shared input styles ──────────────────────────────────────────────────────
export const inputBase =
  'h-[42px] w-full rounded-md border bg-transparent px-4 py-2.5 text-sm text-gray-800 outline-none transition-colors'
export const inputNorm = `${inputBase} border-[#E2E8F0] focus:border-brand-500`
export const inputErr  = `${inputBase} border-red-400 bg-red-50/30 focus:border-red-500`
export const iCls = (err?: string) => err ? inputErr : inputNorm

export const lblCls = 'mb-1.5 block text-sm font-medium text-gray-700'
export const reqDot = <span className="text-red-500 ml-0.5">*</span>

// ─── Field ────────────────────────────────────────────────────────────────────
// Label + children + optional error message
export interface FieldProps {
  label: string
  required?: boolean
  error?: string
  children: React.ReactNode
  className?: string
}

export function Field({ label, required, error, children, className }: FieldProps) {
  return (
    <div className={cn('min-w-0', className)}>
      <label className={lblCls}>
        {label}
        {required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      {children}
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  )
}

// ─── FieldGroup ───────────────────────────────────────────────────────────────
// Fieldset dengan legend border biru — responsive cols
export interface FieldGroupProps {
  title: string
  children: React.ReactNode
  /** Number of columns on sm+ screens. Default 1. */
  cols?: 1 | 2
  className?: string
}

export function FieldGroup({ title, children, cols = 1, className }: FieldGroupProps) {
  return (
    <fieldset className={cn('rounded-md border border-blue-400/70 px-4 pt-2 pb-4 min-w-0', className)}>
      <legend className="px-2 text-[13px] font-semibold text-blue-800">{title}</legend>
      <div
        className={cn(
          'grid gap-3.5',
          cols === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1',
        )}
      >
        {children}
      </div>
    </fieldset>
  )
}

// ─── FormTextarea ─────────────────────────────────────────────────────────────
export interface FormTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: string
}

export const FormTextarea = React.forwardRef<HTMLTextAreaElement, FormTextareaProps>(
  ({ error, className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'w-full rounded-md border px-4 py-2.5 text-sm text-gray-800 outline-none resize-none transition-colors',
        error
          ? 'border-red-400 bg-red-50/30 focus:border-red-500'
          : 'border-[#E2E8F0] focus:border-brand-500',
        className,
      )}
      {...props}
    />
  )
)
FormTextarea.displayName = 'FormTextarea'
