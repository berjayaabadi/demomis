/**
 * Sanitasi HTML sebelum dirender lewat dangerouslySetInnerHTML.
 *
 * Konten Keterangan Events berasal dari input user (rich text editor), jadi
 * TIDAK BOLEH dirender mentah: HTML mentah bisa memuat <script>, atribut
 * on*=, atau href="javascript:" yang berjalan di sesi user lain yang membuka
 * event yang sama.
 *
 * Pendekatannya allowlist — hanya tag & atribut yang memang dihasilkan editor
 * yang dipertahankan, sisanya dibuang. Parsing memakai DOMParser sehingga tidak
 * ada eksekusi: dokumen hasil parse tidak terhubung ke halaman, jadi <script>
 * di dalamnya tidak pernah dijalankan meski sempat ada di pohon.
 */

/** Tag yang boleh bertahan. Semua tag lain di-unwrap (isinya dipertahankan). */
const ALLOWED_TAGS = new Set([
  'P', 'BR', 'DIV', 'SPAN',
  'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL',
  'UL', 'OL', 'LI',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'A', 'BLOCKQUOTE', 'CODE', 'PRE', 'HR',
  'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
])

/** Tag yang dibuang total beserta isinya — bukan di-unwrap. */
const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'LINK', 'META'])

/** Atribut yang boleh bertahan, per tag. */
const ALLOWED_ATTRS: Record<string, Set<string>> = {
  A: new Set(['href', 'title', 'target', 'rel']),
  TD: new Set(['colspan', 'rowspan']),
  TH: new Set(['colspan', 'rowspan']),
}

/** Nilai `style` yang boleh bertahan — hanya perataan teks dari toolbar. */
const ALLOWED_STYLE_PROPS = new Set(['text-align'])

function safeHref(value: string): boolean {
  const v = value.trim().toLowerCase()
  // javascript:, data:, dan vbscript: bisa mengeksekusi kode saat diklik.
  if (v.startsWith('javascript:') || v.startsWith('vbscript:') || v.startsWith('data:')) return false
  return true
}

function cleanStyle(value: string): string {
  return value
    .split(';')
    .map((d) => d.trim())
    .filter((d) => {
      const prop = d.split(':')[0]?.trim().toLowerCase()
      return prop ? ALLOWED_STYLE_PROPS.has(prop) : false
    })
    .join('; ')
}

function scrub(node: Element): void {
  // Anak-anak disalin dulu: memindahkan/menghapus node mengubah childNodes
  // saat iterasi, dan itu membuat elemen terlewat.
  for (const child of Array.from(node.children)) scrub(child)

  const tag = node.tagName.toUpperCase()

  if (DROP_TAGS.has(tag)) { node.remove(); return }

  if (!ALLOWED_TAGS.has(tag)) {
    // Unwrap: buang tag-nya, pertahankan isinya supaya teks tidak ikut hilang.
    const parent = node.parentNode
    if (parent) {
      while (node.firstChild) parent.insertBefore(node.firstChild, node)
      parent.removeChild(node)
    }
    return
  }

  for (const attr of Array.from(node.attributes)) {
    const name = attr.name.toLowerCase()

    if (name === 'style') {
      const cleaned = cleanStyle(attr.value)
      if (cleaned) node.setAttribute('style', cleaned)
      else node.removeAttribute('style')
      continue
    }

    // on* (onclick, onerror, …) selalu dibuang.
    if (name.startsWith('on')) { node.removeAttribute(attr.name); continue }

    const allowed = ALLOWED_ATTRS[tag]
    if (!allowed || !allowed.has(name)) { node.removeAttribute(attr.name); continue }

    if (name === 'href' && !safeHref(attr.value)) { node.removeAttribute(attr.name); continue }
  }

  // Link keluar selalu dibuka di tab baru tanpa membocorkan window.opener.
  if (tag === 'A' && node.getAttribute('href')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
}

/** Membersihkan HTML dan mengembalikan HTML yang aman dirender. */
export function sanitizeHtml(html: string): string {
  if (!html) return ''
  const doc = new DOMParser().parseFromString(`<div id="__root">${html}</div>`, 'text/html')
  const root = doc.getElementById('__root')
  if (!root) return ''
  scrub(root)
  return root.innerHTML
}

/**
 * Versi teks polos — untuk kolom tabel, tooltip, dan pencarian, di mana tag
 * HTML hanya jadi sampah visual.
 */
export function htmlToText(html: string): string {
  if (!html) return ''
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** true bila HTML tidak memuat teks maupun elemen bermakna (mis. "<p><br></p>"). */
export function isHtmlEmpty(html: string): boolean {
  if (!html) return true
  if (htmlToText(html) !== '') return false
  // Tidak ada teks — tapi tabel/hr masih dianggap konten.
  return !/<(hr|table|img)\b/i.test(html)
}
