import * as React from 'react'
import { cn } from '@/lib/utils'

// ─── Input ────────────────────────────────────────────────────────────────────
// Standard form input matching the AddAppointmentModal style. Default font size
// is 15px (NOT Tailwind's text-sm/14px). One component handles every native
// type — text, number, email, password, tel, etc. — plus disabled/readonly via
// the usual HTML attributes.
//
// Usage:
//   <Input value={x} onChange={e => setX(e.target.value)} placeholder="..." />
//   <Input type="number" value={n} onChange={...} />
//   <Input type="email" value={mail} onChange={...} />
//   <Input value={ro} readOnly disabled />

// 15px base — applied via inline style so it can't be overridden by a stray
// text-sm in `className` (Tailwind text-* would otherwise win by specificity
// order). Callers can still override with their own inline style if needed.
const FONT_SIZE = 15

export const inputFieldBase =
  'h-9 w-full rounded border border-gray-300 bg-white px-3 text-gray-800 outline-none ' +
  'transition-colors focus:border-brand-500 focus:ring-2 focus:ring-brand-100 ' +
  'placeholder:text-gray-400 ' +
  'disabled:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-500 ' +
  'read-only:bg-gray-50'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** When true, render a red error border. */
  error?: boolean | string
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', error, style, ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        className={cn(
          inputFieldBase,
          error && 'border-red-400 bg-red-50/30 focus:border-red-500 focus:ring-red-100',
          className,
        )}
        style={{ fontSize: FONT_SIZE, ...style }}
        {...props}
      />
    )
  },
)
Input.displayName = 'Input'

// ─── CurrencyInput ────────────────────────────────────────────────────────────
// Rupiah input with LIVE thousand-separator formatting while typing (matches
// the pattern used in PosPage's cart editor). Value/onCommit work in plain
// numbers — formatting is purely a display concern.
//
// Usage:
//   <CurrencyInput value={nominal} onCommit={setNominal} placeholder="0" />

function formatCurrencyTyping(raw: string): string {
  // Buang selain digit & koma; hanya satu koma diperbolehkan.
  let s = raw.replace(/[^\d,]/g, '')
  const firstComma = s.indexOf(',')
  if (firstComma !== -1) {
    s = s.slice(0, firstComma + 1) + s.slice(firstComma + 1).replace(/,/g, '')
  }
  const [intPart, decPart] = s.split(',')
  const intFmt = intPart ? Number(intPart).toLocaleString('id-ID') : ''
  if (s.includes(',')) return `${intFmt || '0'},${decPart ?? ''}`
  return intFmt
}

function parseCurrencyInput(s: string): number {
  return parseFloat(s.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '')) || 0
}

export interface CurrencyInputProps {
  value: number
  onCommit: (n: number) => void
  disabled?: boolean
  className?: string
  placeholder?: string
  error?: boolean | string
  title?: string
  /**
   * Override style inline — terutama utk `fontSize`. Font 15px default di-set
   * lewat style (bukan class) supaya tidak tertimpa `text-sm` liar, tapi itu
   * juga membuat class seperti `text-[13px]` milik pemanggil kalah. Pemakaian
   * di dalam grid (mis. ItemGrid) perlu menyamakan ukuran font dgn sel lain,
   * jadi style dibuka utk di-override.
   */
  style?: React.CSSProperties
}

export function CurrencyInput({ value, onCommit, disabled, className, placeholder, error, title, style }: CurrencyInputProps) {
  const [buf, setBuf] = React.useState<string | null>(null)
  const display = buf !== null ? buf : (value === 0 ? '' : value.toLocaleString('id-ID', { maximumFractionDigits: 2 }))
  return (
    <input
      type="text"
      inputMode="decimal"
      disabled={disabled}
      title={title}
      className={cn(
        inputFieldBase,
        error && 'border-red-400 bg-red-50/30 focus:border-red-500 focus:ring-red-100',
        className,
      )}
      style={{ fontSize: FONT_SIZE, ...style }}
      value={display}
      placeholder={placeholder}
      onFocus={() => setBuf(value === 0 ? '' : value.toLocaleString('id-ID', { maximumFractionDigits: 2 }))}
      onChange={(e) => setBuf(formatCurrencyTyping(e.target.value))}
      onBlur={() => {
        // Hanya commit bila nilai BENAR-BENAR berubah — sekadar focus lalu blur
        // tanpa mengetik apa pun (buf di-set sama dengan value saat onFocus)
        // tidak boleh memicu onCommit, karena pemanggil (mis. baris diskon POS)
        // bisa mereset status "diskon otomatis" hanya karena commit tak perlu ini.
        if (buf !== null) {
          const parsed = parseCurrencyInput(buf)
          if (parsed !== value) onCommit(parsed)
        }
        setBuf(null)
      }}
    />
  )
}

export default Input
