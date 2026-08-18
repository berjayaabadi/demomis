import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Plus, Trash2, ChevronDown, Search } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── ItemGrid ───────────────────────────────────────────────────────────────
// AX-style compact line-item grid shell: toolbar (title | Add line · Remove ·
// right-side slot) + a dense table with a shared checkbox column, uniform
// vertical/horizontal borders and a row-select highlight. Purely presentational
// — callers own the data, columns and cell content. Extracted from the Order
// Pembelian item table so the same look can be reused for other line-item
// grids (Sales Order, Transfer Barang, etc).
//
// Usage:
//   <ItemGrid.Root>
//     <ItemGrid.Toolbar
//       title="Item Produk"
//       onAddLine={addRow}
//       onRemove={removeChecked}
//       removeDisabled={checked.size === 0}
//       right={<DefaultGudangPicker .../>}
//     />
//     <ItemGrid.Table
//       gridCols="28px 24px 80px 2.5fr 1.2fr 1fr 90px 110px 70px 110px 28px"
//       header={<>...<ItemGrid.Th>Produk</ItemGrid.Th>...</>}
//       allChecked={checked.size === rows.length}
//       onToggleAll={...}
//     >
//       {rows.map((r, i) => (
//         <ItemGrid.Row key={i} selected={sel===i} onSelect={() => setSel(i)}
//           checked={checked.has(i)} onToggleCheck={() => toggle(i)}>
//           <ItemGrid.Cell><input className={ItemGrid.cellInput} .../></ItemGrid.Cell>
//           ...
//         </ItemGrid.Row>
//       ))}
//     </ItemGrid.Table>
//   </ItemGrid.Root>

/** Shared input reset for cells: flat, no border, ring only on focus. Pair with `ItemGrid.Cell` for the border-r. */
export const cellInputCls =
  'h-7 w-full bg-transparent px-2 text-[13px] text-gray-700 focus:outline-none ' +
  'focus:ring-1 focus:ring-inset focus:ring-brand-400 focus:bg-white ' +
  'disabled:text-gray-400 disabled:cursor-not-allowed'

/** Border-r separator + last:border-r-0, applied to every grid cell/header cell. */
export const cellBorderCls = 'border-r border-gray-300 last:border-r-0'

function Root({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('border border-gray-300 rounded-md overflow-hidden', className)}>{children}</div>
}

interface ToolbarProps {
  title: string
  /** Hide the whole Add line / separator / Remove cluster (e.g. when the parent record is locked). */
  editable?: boolean
  onAddLine?: () => void
  onRemove?: () => void
  addLineDisabled?: boolean
  removeDisabled?: boolean
  addLabel?: string
  removeLabel?: string
  /** Right-aligned slot, e.g. a "Default Gudang" picker. */
  right?: React.ReactNode
  /** Extra action buttons appended after Add line / Remove, in the same left cluster. */
  extraActions?: React.ReactNode
  className?: string
}

function Toolbar({
  title, editable = true, onAddLine, onRemove, addLineDisabled, removeDisabled,
  addLabel = 'Add line', removeLabel = 'Remove', right, extraActions, className,
}: ToolbarProps) {
  return (
    <div className={cn('flex items-center justify-between gap-2 mb-2', className)}>
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{title}</span>
        {editable && (onAddLine || onRemove) && (
          <>
            <span className="text-gray-300 select-none">|</span>
            {onAddLine && (
              <button type="button" onClick={onAddLine} disabled={addLineDisabled}
                className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-[12.5px] font-medium text-gray-900 hover:bg-gray-100 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed">
                <Plus className="w-3.5 h-3.5" strokeWidth={2.5} /> {addLabel}
              </button>
            )}
            {onRemove && (
              <button type="button" onClick={onRemove} disabled={removeDisabled}
                className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-[12.5px] font-medium text-gray-900 hover:bg-gray-100 transition-colors disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed">
                <Trash2 className="w-3.5 h-3.5" strokeWidth={2.5} /> {removeLabel}
              </button>
            )}
          </>
        )}
        {extraActions}
      </div>
      {right}
    </div>
  )
}

/**
 * Jumlah lebar minimum (px) dari sebuah `grid-template-columns` string, dipakai
 * sbg `minWidth` NUMERIK eksplisit pada grid header/rows — bukan `width:
 * max-content`. `max-content` pada grid ber-`minmax()` tidak reliable: browser
 * boleh menghitungnya dari `min-content` tiap track, dan track berisi teks yang
 * bisa wrap (Th/Cell tanpa `whitespace-nowrap` ketat) punya min-content sekecil
 * kata terpanjang — hasilnya grid tetap menyusut & wrap alih-alih memicu
 * overflow-x. Angka px pasti ini yang benar2 memaksa track tidak pernah lebih
 * sempit dari nilainya, sehingga overflow-x-auto di parent pasti terpicu.
 * Token yang dikenali: "123px", "minmax(123px, ...)", "1fr"/".9fr" (fallback
 * 80px per fr unit — cukup utk kolom fleksibel spt Description/Vendor name).
 */
function sumGridColsPx(gridCols: string): number {
  const tokens = gridCols.trim().split(/\s+(?![^(]*\))/)
  return tokens.reduce((total, tok) => {
    const px = tok.match(/(?:minmax\(\s*)?(\d+(?:\.\d+)?)px/)
    if (px) return total + Number(px[1])
    if (/fr$/.test(tok)) return total + 80
    return total
  }, 0)
}

interface TableProps {
  /** CSS grid-template-columns, shared verbatim between header and every row. Include a leading 28px slot for the checkbox column if `onToggleAll` is used. */
  gridCols: string
  /** Header cells for columns AFTER the checkbox column (checkbox header is rendered automatically when onToggleAll is passed). Wrap each in `ItemGrid.Th`. */
  header: React.ReactNode
  /** Renders the checkbox header cell and wires "select all". Omit to skip the checkbox column entirely (also drop the leading 28px from gridCols). */
  allChecked?: boolean
  onToggleAll?: () => void
  maxHeight?: number | string
  children: React.ReactNode
  emptyMessage?: React.ReactNode
}

function Table({ gridCols, header, allChecked, onToggleAll, maxHeight = 300, children, emptyMessage }: TableProps) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : !!children
  // +28 utk kolom checkbox otomatis (onToggleAll), yang tidak termasuk di gridCols milik caller.
  const minWidth = sumGridColsPx(gridCols) + (onToggleAll ? 28 : 0)
  return (
    // overflow-x-auto membungkus header + rows SEKALIGUS supaya scroll
    // horizontal keduanya tetap sinkron. minWidth (px pasti, lihat
    // sumGridColsPx) memaksa grid tidak pernah menyusut di bawah total lebar
    // gridCols — tanpa ini, grid track ikut menyempit saat kontainer sempit,
    // dan konten cell wrap ke bawah (tinggi baris membesar, modal melar ke
    // bawah) alih-alih memicu scrollbar horizontal.
    <div className="overflow-x-auto overflow-y-hidden">
      <div className="grid gap-x-0 items-stretch text-[11px] font-semibold text-gray-600 tracking-wide bg-gray-100 border-b border-gray-300"
        style={{ gridTemplateColumns: gridCols, minWidth }}>
        {onToggleAll && (
          <span className={cn(cellBorderCls, 'py-1.5 flex items-center justify-center')}>
            <input type="checkbox" checked={!!allChecked} onChange={onToggleAll}
              className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600 focus:ring-brand-400 cursor-pointer" />
          </span>
        )}
        {header}
      </div>
      <div className="overflow-y-auto" style={{ maxHeight, minWidth }}>
        {children}
        {!hasChildren && emptyMessage && (
          <div className="py-8 text-center text-sm text-gray-400">{emptyMessage}</div>
        )}
      </div>
    </div>
  )
}

/** Header cell — pass `align="right"` for numeric columns. */
function Th({ children, align = 'left' }: { children?: React.ReactNode; align?: 'left' | 'right' }) {
  return (
    <span className={cn(cellBorderCls, 'px-2 py-1.5 whitespace-nowrap', align === 'right' && 'text-right')}>
      {children}
    </span>
  )
}

interface RowProps {
  selected?: boolean
  onSelect?: () => void
  checked?: boolean
  onToggleCheck?: () => void
  gridCols: string
  children: React.ReactNode
  className?: string
}

function Row({ selected, onSelect, checked, onToggleCheck, gridCols, children, className }: RowProps) {
  // +28 utk kolom checkbox — sama pola dgn Table(), harus konsisten supaya
  // header & baris tidak melenceng saat di-scroll horizontal bersamaan.
  const minWidth = sumGridColsPx(gridCols) + (onToggleCheck ? 28 : 0)
  return (
    <div
      onMouseDown={onSelect}
      className={cn(
        'grid gap-x-0 items-stretch border-b border-gray-300 last:border-b-0 transition-colors',
        selected ? 'bg-brand-50/70' : 'hover:bg-gray-50',
        className,
      )}
      style={{ gridTemplateColumns: gridCols, minWidth }}
    >
      {onToggleCheck && (
        <span className={cn(cellBorderCls, 'flex items-center justify-center')} onMouseDown={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={!!checked} onChange={onToggleCheck}
            className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600 focus:ring-brand-400 cursor-pointer" />
        </span>
      )}
      {children}
    </div>
  )
}

/** Generic bordered cell wrapper — use for any non-input cell content (readonly text, custom widgets). */
function Cell({ children, className, align = 'left', onMouseDown }: {
  children?: React.ReactNode; className?: string; align?: 'left' | 'right'
  /** Escape hatch for custom interactive content (e.g. its own checkbox) — typically `(e) => e.stopPropagation()` to keep the row's onSelect from double-firing. */
  onMouseDown?: (e: React.MouseEvent<HTMLSpanElement>) => void
}) {
  return (
    <span
      onMouseDown={onMouseDown}
      className={cn(cellBorderCls, 'flex items-center min-w-0 px-2 text-[13px] text-gray-700 whitespace-nowrap', align === 'right' && 'justify-end text-right', className)}
    >
      {children}
    </span>
  )
}

// ─── GridSearchTrigger ──────────────────────────────────────────────────────
// Compact "click to open a search panel" cell control — the same interaction
// used for the Produk column: a trigger that looks like a normal grid cell,
// opening a portaled panel with a debounced search box and card-style results.
// Panel opens downward by default and flips above the trigger when there isn't
// enough room below (and there's clearly more room above) — anchored with
// `bottom` so it hugs the trigger regardless of actual content height.

// `T` lets the caller stash the original lookup row (e.g. the full ProdukOption)
// on each option so `onSelect` receives it back without an `as any` cast.
export interface GridSearchOption<T = unknown> {
  value: string
  label: string
  /** Optional muted prefix shown before the label, e.g. a product code. */
  code?: string
  /** Optional secondary line shown under the label. */
  sublabel?: string
  /** Original row this option was built from — handed back verbatim in onSelect. */
  data?: T
}

export interface GridSearchTriggerProps<T = unknown> {
  /** Currently selected label (already resolved by the caller), or empty for placeholder. */
  displayValue: string
  placeholder?: string
  disabled?: boolean
  /** Called with the debounced query string; the caller owns the actual lookup. */
  onSearch: (query: string) => Promise<GridSearchOption<T>[]>
  onSelect: (opt: GridSearchOption<T>) => void
  searchPlaceholder?: string
  debounceMs?: number
  className?: string
  /**
   * Panggil `onSearch('')` begitu panel dibuka sehingga seluruh daftar langsung
   * tampil tanpa mengetik. Pakai HANYA utk lookup berdata sedikit (rekening
   * bank, COA per cabang, dsb). Untuk katalog besar seperti Produk, biarkan
   * false supaya tidak menarik ribuan baris sekaligus.
   */
  browsable?: boolean
}

export function GridSearchTrigger<T = unknown>({
  displayValue, placeholder = 'Ketik atau cari...', disabled,
  onSearch, onSelect, searchPlaceholder = 'Ketik untuk mencari...', debounceMs = 250, className,
  browsable = false,
}: GridSearchTriggerProps<T>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GridSearchOption<T>[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  /**
   * Nomor urut request. Respons yang datang TERLAMBAT (mis. pencarian "an"
   * selesai setelah "anu") tidak boleh menimpa hasil terbaru — tanpa penjaga
   * ini daftar bisa tiba-tiba kosong padahal query terakhir ada hasilnya.
   */
  const reqIdRef = useRef(0)
  const [rect, setRect] = useState<{ left: number; width: number; maxH: number; openUp: boolean; top?: number; bottom?: number } | null>(null)

  useEffect(() => {
    if (!open || !triggerRef.current) return
    const r = triggerRef.current.getBoundingClientRect()
    const MARGIN = 8
    const MIN_USABLE = 140
    const spaceBelow = window.innerHeight - r.bottom - MARGIN
    const spaceAbove = r.top - MARGIN
    const openUp = spaceBelow < MIN_USABLE && spaceAbove > spaceBelow
    const maxH = Math.max(120, Math.min(300, openUp ? spaceAbove : spaceBelow))
    setRect({
      left: r.left,
      width: Math.max(300, r.width),
      maxH,
      openUp,
      ...(openUp ? { bottom: window.innerHeight - r.top + 2 } : { top: r.bottom + 2 }),
    })
    setTimeout(() => inputRef.current?.focus(), 60)
  }, [open])

  useEffect(() => {
    if (!open) return
    function onMd(e: MouseEvent) {
      if (triggerRef.current?.contains(e.target as Node)) return
      if (panelRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onMd)
    return () => document.removeEventListener('mousedown', onMd)
  }, [open])

  function toggle() {
    if (disabled) return
    if (open) { setOpen(false); return }
    setOpen(true)
    setQuery(''); setResults([]); setSearched(false)
    // Daftar pendek (mis. rekening bank per cabang) langsung ditampilkan tanpa
    // user harus mengetik dulu — lihat `browsable`.
    if (browsable) runSearch('')
  }

  async function runSearch(q: string) {
    // Tanpa `browsable`, query kosong TIDAK memanggil onSearch — perilaku ini
    // disengaja utk lookup berdata besar (mis. Produk) supaya tidak menarik
    // ribuan baris begitu panel dibuka.
    if (!q.trim() && !browsable) { setResults([]); setSearched(false); return }
    const myId = ++reqIdRef.current
    setSearched(true)
    setLoading(true)
    try {
      const res = await onSearch(q)
      if (myId === reqIdRef.current) setResults(res)
    } catch {
      if (myId === reqIdRef.current) setResults([])
    } finally {
      if (myId === reqIdRef.current) setLoading(false)
    }
  }

  function handleQueryChange(val: string) {
    setQuery(val)
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => runSearch(val), debounceMs)
  }

  function pick(opt: GridSearchOption<T>) {
    setOpen(false)
    onSelect(opt)
  }

  return (
    // w-full: tanpa ini wrapper menyusut mengikuti lebar konten saat dipakai di
    // dalam flex cell, sehingga `w-full` pada tombol mengacu ke wrapper yang
    // sudah menyusut — trigger jadi jauh lebih sempit dari kolomnya.
    <div className="relative w-full min-w-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        disabled={disabled}
        className={cn(cellInputCls, 'flex items-center text-left disabled:cursor-not-allowed', className)}
      >
        <span className={cn('flex-1 truncate', displayValue ? 'text-gray-700' : 'text-gray-400')}>
          {displayValue || placeholder}
        </span>
        <ChevronDown className={cn('w-3.5 h-3.5 text-gray-400 flex-shrink-0 transition-transform', open && 'rotate-180')} />
      </button>

      {open && rect && createPortal(
        <div
          ref={panelRef}
          // Panel di-portal ke document.body, sehingga klik di dalamnya TIDAK
          // lagi berada di dalam pohon Modal. Tanpa stopPropagation, mousedown
          // di sini menembus ke overlay Modal (onMouseDown={onClose}) dan
          // menutup seluruh modal begitu user memilih item — seluruh isian
          // jurnal ikut hilang.
          onMouseDown={(e) => e.stopPropagation()}
          className="fixed z-[100001] bg-white border border-gray-200 rounded-md shadow-xl flex flex-col overflow-hidden"
          style={{
            left: rect.left, width: rect.width, maxHeight: rect.maxH,
            ...(rect.openUp ? { bottom: rect.bottom } : { top: rect.top }),
          }}
        >
          <div className="p-1.5 border-b border-gray-100 flex-shrink-0">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full h-[26px] pl-[26px] pr-2 border border-gray-200 rounded text-[12px] outline-none focus:border-brand-400"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto scrollbar-thin">
            {loading ? (
              <div className="flex items-center justify-center gap-1.5 py-5 text-[12px] text-gray-400">
                <div className="w-3 h-3 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
                Mencari...
              </div>
            ) : results.length === 0 && searched ? (
              <p className="py-5 text-center text-[12px] text-gray-400">
                {query.trim() ? `Tidak ada hasil untuk "${query}"` : 'Tidak ada data'}
              </p>
            ) : results.length === 0 ? (
              <p className="py-5 text-center text-[12px] text-gray-400">Ketik kata kunci untuk mencari</p>
            ) : results.map((opt) => (
              <button key={opt.value} type="button" onClick={() => pick(opt)}
                className="w-full text-left px-2.5 py-1.5 hover:bg-blue-50 border-b border-gray-50 last:border-b-0 transition-colors">
                <p className="text-[12px] font-bold text-gray-800 leading-tight">
                  {opt.code && <span className="text-gray-400 font-normal mr-1">[{opt.code}]</span>}
                  {opt.label}
                </p>
                {opt.sublabel && (
                  <p className="text-[11px] text-gray-500 mt-0.5 leading-tight">{opt.sublabel}</p>
                )}
              </button>
            ))}
          </div>
        </div>, document.body,
      )}
    </div>
  )
}

// eslint-disable-next-line react-refresh/only-export-components -- compound-component namespace object, not a single component
export const ItemGrid = { Root, Toolbar, Table, Th, Row, Cell, GridSearchTrigger }
export default ItemGrid
