import { useEffect, useRef, useState, useCallback } from 'react'
import {
  Bold, Italic, Underline, Strikethrough, List, ListOrdered,
  Link2, Link2Off, AlignLeft, AlignCenter, AlignRight,
  Undo2, Redo2, Eraser,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { sanitizeHtml } from '@/lib/sanitize-html'

/**
 * Rich text editor ringan berbasis contentEditable.
 *
 * Nilainya HTML. Setiap kali masuk (dari server) maupun keluar (ke server) HTML
 * disanitasi — konten ini nantinya dirender di halaman lain, jadi tidak boleh
 * ada tag/atribut yang bisa mengeksekusi kode.
 *
 * Memakai document.execCommand: API-nya deprecated, tetapi masih didukung semua
 * browser target dan satu-satunya cara memformat contentEditable tanpa menulis
 * mesin seleksi sendiri. Diberi comment supaya tidak dianggap kekhilafan.
 */

interface Props {
  value: string
  onChange: (html: string) => void
  readOnly?: boolean
  placeholder?: string
  /** Tinggi minimum area tulis (px). */
  minHeight?: number
  className?: string
}

const btnCls = 'h-7 w-7 inline-flex items-center justify-center rounded text-gray-600 ' +
  'hover:bg-gray-200 hover:text-gray-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed'

export default function RichTextEditor({
  value, onChange, readOnly = false, placeholder = 'Tulis di sini…',
  minHeight = 140, className,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [empty, setEmpty] = useState(true)

  // Menulis HTML ke DOM hanya bila BERBEDA dari isi sekarang. Tanpa penjagaan
  // ini, setiap ketikan akan menulis ulang innerHTML dan caret melompat ke awal.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const clean = sanitizeHtml(value)
    if (el.innerHTML !== clean) el.innerHTML = clean
    setEmpty(el.textContent?.trim() === '' && !/<(hr|table|img)\b/i.test(clean))
  }, [value])

  const emit = useCallback(() => {
    const el = ref.current
    if (!el) return
    setEmpty(el.textContent?.trim() === '' && !/<(hr|table|img)\b/i.test(el.innerHTML))
    onChange(sanitizeHtml(el.innerHTML))
  }, [onChange])

  /** Menjalankan perintah format pada seleksi aktif. */
  function exec(cmd: string, arg?: string) {
    if (readOnly) return
    ref.current?.focus()
    // eslint-disable-next-line deprecation/deprecation -- lihat catatan di atas
    document.execCommand(cmd, false, arg)
    emit()
  }

  function handleLink() {
    if (readOnly) return
    const url = window.prompt('Alamat link (https://…)')
    if (!url) return
    const trimmed = url.trim()
    // Skema berbahaya ditolak di sini juga, bukan hanya saat sanitasi, supaya
    // user langsung tahu link-nya tidak dipakai.
    if (/^(javascript|vbscript|data):/i.test(trimmed)) {
      window.alert('Alamat link tidak diizinkan.')
      return
    }
    exec('createLink', /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
  }

  /** Paste sebagai teks polos — mencegah gaya & markup asing dari Word/web. */
  function handlePaste(e: React.ClipboardEvent<HTMLDivElement>) {
    if (readOnly) return
    e.preventDefault()
    const text = e.clipboardData.getData('text/plain')
    // eslint-disable-next-line deprecation/deprecation
    document.execCommand('insertText', false, text)
    emit()
  }

  const tools: Array<{ icon: React.ReactNode; title: string; run: () => void } | 'sep'> = [
    { icon: <Bold className="w-3.5 h-3.5" />,          title: 'Bold (Ctrl+B)',       run: () => exec('bold') },
    { icon: <Italic className="w-3.5 h-3.5" />,        title: 'Italic (Ctrl+I)',     run: () => exec('italic') },
    { icon: <Underline className="w-3.5 h-3.5" />,     title: 'Underline (Ctrl+U)',  run: () => exec('underline') },
    { icon: <Strikethrough className="w-3.5 h-3.5" />, title: 'Strikethrough',       run: () => exec('strikeThrough') },
    'sep',
    { icon: <List className="w-3.5 h-3.5" />,          title: 'Bullet list',         run: () => exec('insertUnorderedList') },
    { icon: <ListOrdered className="w-3.5 h-3.5" />,   title: 'Numbered list',       run: () => exec('insertOrderedList') },
    'sep',
    { icon: <AlignLeft className="w-3.5 h-3.5" />,     title: 'Rata kiri',           run: () => exec('justifyLeft') },
    { icon: <AlignCenter className="w-3.5 h-3.5" />,   title: 'Rata tengah',         run: () => exec('justifyCenter') },
    { icon: <AlignRight className="w-3.5 h-3.5" />,    title: 'Rata kanan',          run: () => exec('justifyRight') },
    'sep',
    { icon: <Link2 className="w-3.5 h-3.5" />,         title: 'Tambah link',         run: handleLink },
    { icon: <Link2Off className="w-3.5 h-3.5" />,      title: 'Hapus link',          run: () => exec('unlink') },
    'sep',
    { icon: <Eraser className="w-3.5 h-3.5" />,        title: 'Hapus format',        run: () => exec('removeFormat') },
    { icon: <Undo2 className="w-3.5 h-3.5" />,         title: 'Undo (Ctrl+Z)',       run: () => exec('undo') },
    { icon: <Redo2 className="w-3.5 h-3.5" />,         title: 'Redo (Ctrl+Y)',       run: () => exec('redo') },
  ]

  return (
    <div className={cn('rounded border border-gray-300 bg-white overflow-hidden', className)}>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-200 bg-gray-50 px-1.5 py-1">
          {tools.map((t, i) => t === 'sep'
            ? <div key={`s${i}`} className="mx-1 h-5 w-px bg-gray-300" />
            : (
              <button
                key={t.title}
                type="button"
                title={t.title}
                // Mencegah editor kehilangan fokus/seleksi sebelum perintah jalan.
                onMouseDown={(e) => e.preventDefault()}
                onClick={t.run}
                className={btnCls}
              >
                {t.icon}
              </button>
            )
          )}
        </div>
      )}

      <div className="relative">
        <div
          ref={ref}
          contentEditable={!readOnly}
          suppressContentEditableWarning
          onInput={emit}
          onBlur={emit}
          onPaste={handlePaste}
          role="textbox"
          aria-multiline="true"
          aria-readonly={readOnly}
          style={{ minHeight }}
          className={cn(
            'rte-content px-3 py-2 text-sm text-gray-800 outline-none overflow-auto',
            'focus:bg-white',
            readOnly && 'bg-gray-50 text-gray-600',
          )}
        />
        {empty && (
          <span className="pointer-events-none absolute left-3 top-2 text-sm text-gray-400 select-none">
            {readOnly ? '—' : placeholder}
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * Menampilkan HTML tersimpan dengan format yang SAMA seperti saat diedit —
 * kelas `rte-content` yang sama dipakai di kedua tempat, jadi list, heading,
 * dan perataan tampil identik.
 */
export function RichTextView({ html, className }: { html: string; className?: string }) {
  return (
    <div
      className={cn('rte-content text-sm text-gray-800', className)}
      dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }}
    />
  )
}
