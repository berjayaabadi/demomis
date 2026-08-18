// ─── Resource Showcase poster generator ───────────────────────────────────────
// Builds a self-contained HTML poster (styled after the clinic's "Jadwal
// Operasional Klinik" story image) and opens it in a NEW TAB. The new tab also
// gets an "Unduh PNG" button that lazy-loads html-to-image from a CDN — so no
// project dependency is added.
//
// Filtering rules (per request):
//   - exclude resources whose name starts with "AVAILABLE" (case-insensitive)
//   - exclude resources that are OFF / have no jadwal today
// Cabang name comes from the logged-in user's session (passed in by the caller).

export interface ShowcaseResource {
  user_nama: string
  user_pict: string | null
  jadwal_hari_ini: string
  schedule_timefrom_hari_ini: string
  schedule_timeto_hari_ini: string
}

export interface PosterOptions {
  resources: ShowcaseResource[]
  cabangNama: string
  /** Selected date as YYYY-MM-DD (from the toolbar filter). */
  dateISO: string
  /** Base URL for avatar images (…/assets/resource_avatar/<pict>). */
  avatarBaseUrl: string
}

const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]

function hasJadwal(r: ShowcaseResource): boolean {
  const v = (r.jadwal_hari_ini ?? '').trim().toUpperCase()
  return v !== '' && v !== '-' && v !== 'OFF' && v !== 'NS' && v !== 'NO SHIFT'
}

function isAvailablePlaceholder(r: ShowcaseResource): boolean {
  return (r.user_nama ?? '').trim().toUpperCase().startsWith('AVAILABLE')
}

function hhmm(t: string | null | undefined): string {
  if (!t) return ''
  return t.slice(0, 5)
}

function fmtTanggal(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, (m || 1) - 1, d || 1)
  return `${HARI[dt.getDay()]}, ${d} ${BULAN[(m || 1) - 1]} ${y}`
}

// Earliest start … latest end across the shown resources (e.g. "09:00 - 19:00").
function computeJamRange(list: ShowcaseResource[]): string {
  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number)
    return (h || 0) * 60 + (m || 0)
  }
  let minStart = Infinity
  let maxEnd = -Infinity
  for (const r of list) {
    const s = hhmm(r.schedule_timefrom_hari_ini)
    const e = hhmm(r.schedule_timeto_hari_ini)
    if (s) minStart = Math.min(minStart, toMin(s))
    if (e) maxEnd = Math.max(maxEnd, toMin(e))
  }
  if (minStart === Infinity || maxEnd === -Infinity) return '09:00 - 19:00'
  const fmt = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
  return `${fmt(minStart)} - ${fmt(maxEnd)}`
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string
  ))
}

function initials(nama: string): string {
  return nama
    .replace(/^dr\.?\s*/i, '')
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
}

// Fetch an avatar image and return it as a data: URL. Fetching here (in the app
// origin, with cookies) avoids the cross-origin canvas taint that blocks PNG
// export, AND guarantees the image actually renders in the new tab even when the
// avatar server sends no CORS headers. Returns '' on any failure (→ initials).
async function blobToDataUrl(blob: Blob): Promise<string> {
  if (!blob.type.startsWith('image/')) return ''
  return await new Promise<string>((resolve) => {
    const fr = new FileReader()
    fr.onload = () => resolve(typeof fr.result === 'string' ? fr.result : '')
    fr.onerror = () => resolve('')
    fr.readAsDataURL(blob)
  })
}

// Load via <img> + <canvas> → data URL. Works reliably same-origin and, with the
// avatar folder's CORS header, cross-origin too. crossOrigin must be set BEFORE
// src so the pixels are readable (otherwise canvas.toDataURL throws SecurityError).
function imageToDataUrl(url: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth || 300
        canvas.height = img.naturalHeight || 300
        const ctx = canvas.getContext('2d')
        if (!ctx) return resolve('')
        ctx.drawImage(img, 0, 0)
        resolve(canvas.toDataURL('image/png'))
      } catch {
        resolve('')
      }
    }
    img.onerror = () => resolve('')
    // cache-bust so a previously-cached (no-CORS) response isn't reused for the
    // crossOrigin request, which would otherwise taint the canvas.
    img.src = url + (url.includes('?') ? '&' : '?') + '_cb=' + Date.now()
  })
}

async function fetchAvatarDataUrl(url: string): Promise<string> {
  // Primary: <img>+canvas (most reliable for same-origin, and cross-origin when
  // CORS headers are present). Fallback: fetch→blob with a couple of cred modes.
  const viaImg = await imageToDataUrl(url)
  if (viaImg) return viaImg

  const attempts: RequestInit[] = [
    { credentials: 'omit', mode: 'cors' },
    { credentials: 'include' },
  ]
  for (const init of attempts) {
    try {
      const res = await fetch(url, init)
      if (!res.ok) continue
      const data = await blobToDataUrl(await res.blob())
      if (data) return data
    } catch {
      /* try next strategy */
    }
  }
  return ''
}

function cardHtml(r: ShowcaseResource, avatarDataUrl: string): string {
  const nama = escapeHtml(r.user_nama)
  const jam = `${hhmm(r.schedule_timefrom_hari_ini)} – ${hhmm(r.schedule_timeto_hari_ini)} WIB`
  // Only ever embed a same-origin data: URL. We deliberately do NOT fall back to
  // a cross-origin <img src> here — that would taint the canvas and break PNG
  // export. If the avatar couldn't be fetched, show initials instead.
  const photo = avatarDataUrl
    ? `<img src="${avatarDataUrl}" alt="${nama}" />`
    : `<div class="ph">${escapeHtml(initials(r.user_nama))}</div>`
  return `
    <div class="card">
      <div class="frame">${photo}</div>
      <div class="name">${nama}</div>
      <div class="jam">Jam praktek: ${jam}</div>
    </div>`
}

export async function buildShowcasePoster(opts: PosterOptions): Promise<{ ok: boolean; reason?: string }> {
  const shown = opts.resources.filter((r) => hasJadwal(r) && !isAvailablePlaceholder(r))
  if (shown.length === 0) {
    return { ok: false, reason: 'Tidak ada resource yang tampil (semua OFF / AVAILABLE).' }
  }

  // Open the tab synchronously (inside the click) so the browser doesn't block
  // the popup, then fill it after avatars finish downloading.
  const win = window.open('', '_blank')
  if (!win) return { ok: false, reason: 'Popup diblokir browser. Izinkan popup untuk situs ini.' }
  win.document.write('<!doctype html><meta charset="utf-8"><title>Membuat poster…</title><body style="font-family:system-ui;display:flex;height:100vh;align-items:center;justify-content:center;color:#6b7280;margin:0">Membuat poster…</body>')

  // Pre-fetch every avatar to a data URL (parallel).
  const dataUrls = await Promise.all(
    shown.map((r) => r.user_pict
      ? fetchAvatarDataUrl(`${opts.avatarBaseUrl}/${encodeURIComponent(r.user_pict)}`)
      : Promise.resolve('')),
  )

  const jamRange = computeJamRange(shown)
  const tanggal = fmtTanggal(opts.dateISO)
  const cabang = escapeHtml(opts.cabangNama || 'Miracle')
  const cards = shown.map((r, i) => cardHtml(r, dataUrls[i])).join('')
  const fileName = `Jadwal_${cabang.replace(/[^\w]+/g, '_')}_${opts.dateISO}`

  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Jadwal Operasional — ${cabang}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<!-- "Google Sans" is not publicly hosted; Google Fonts serves its open siblings.
     Product Sans look-alike = Google Sans Code / Poppins. We load Poppins (UI),
     Plus Jakarta Sans (clean geometric, very close to Google Sans) + Playfair for accents. -->
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,500;1,600&family=Poppins:wght@500;600;700;800&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  :root { --sans: 'Plus Jakarta Sans', 'Poppins', 'Segoe UI', system-ui, sans-serif;
          --display: 'Poppins', 'Plus Jakarta Sans', system-ui, sans-serif;
          --green: #7ab648; --green-d: #5f9e34; }
  body {
    font-family: var(--sans);
    background: #e9edf2; display: flex; flex-direction: column; align-items: center;
    padding: 24px 16px 80px; min-height: 100vh; -webkit-font-smoothing: antialiased;
  }
  .poster {
    width: 620px; background: #fff; border-radius: 18px; overflow: hidden;
    box-shadow: 0 10px 40px rgba(0,0,0,.12); padding: 30px 32px 42px;
  }
  .brand { display: flex; align-items: center; justify-content: center; gap: 16px; padding-bottom: 4px; }
  .brand .logo { color: #1f2937; line-height: 1; text-align: center; font-family: var(--display); }
  .brand .logo .leaf { color: var(--green); font-size: 14px; }
  .brand .logo .mc { font-size: 25px; font-weight: 800; letter-spacing: 1px; }
  .brand .logo .mc small { display:block; font-size: 10.5px; font-weight: 600; letter-spacing: 3px; color:#6b7280; margin-top:2px; }
  .brand .sep { width: 1.5px; height: 48px; background: #d1d5db; }
  .brand .tag { line-height: 1.04; font-family: var(--display); }
  .brand .tag b { display:block; font-size: 20px; font-weight: 800; color:#374151; }
  .brand .tag span { font-size: 20px; font-weight: 800; color: var(--green); }
  .title { text-align: center; color: var(--green); font-size: 28px; font-weight: 800; margin-top: 16px;
    font-family: var(--display); letter-spacing: .2px; }
  .pukul { text-align: center; color: #374151; font-size: 16px; font-weight: 600; margin-top: 4px; }
  .datebadge {
    display: block; margin: 14px auto 28px;
    background: linear-gradient(180deg, #92c94a, #7ab648); color: #fff;
    font-weight: 700; font-size: 16.5px; text-align: center; padding: 10px 0;
    border-radius: 24px; width: 80%; box-shadow: 0 4px 10px rgba(122,182,72,.4);
    letter-spacing: .3px;
  }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 28px 24px; }
  .card { text-align: center; }
  .frame {
    width: 154px; height: 154px; margin: 0 auto 11px; border-radius: 24px;
    border: 3px solid var(--green); overflow: hidden; background: #f3f4f6;
    box-shadow: 0 4px 12px rgba(0,0,0,.08);
  }
  .frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .frame .ph {
    width: 100%; height: 100%; display:flex; align-items:center; justify-content:center;
    background: linear-gradient(135deg,#a7d977,#6fae3d); color:#fff; font-size:40px; font-weight:800;
    font-family: var(--display);
  }
  .name { font-size: 15.5px; font-weight: 700; color: #1f2937; line-height: 1.25; padding: 0 4px; }
  .jam { font-size: 13px; font-style: italic; color: var(--green-d); font-weight: 600; margin-top: 3px; }
  .dlbar { position: fixed; bottom: 0; left: 0; right: 0; display:flex; justify-content:center; gap:10px;
    padding: 12px; background: rgba(255,255,255,.92); box-shadow: 0 -2px 10px rgba(0,0,0,.08); }
  .dlbar button {
    font-family: var(--sans); font-weight: 700; font-size: 14px; border: 0; border-radius: 8px;
    padding: 10px 20px; cursor: pointer; color:#fff; background:#111827;
  }
  .dlbar button.alt { background:#fff; color:#374151; border:1px solid #d1d5db; }
  .dlbar button:disabled { opacity:.5; cursor: default; }
</style>
</head>
<body>
  <div class="poster" id="poster">
    <div class="brand">
      <div class="logo"><span class="leaf">&#10047;</span><div class="mc">MIRACLE<small>${cabang}</small></div></div>
      <div class="sep"></div>
      <div class="tag"><b>FACIAL</b><b>RESHAPING</b><span>EXPERT</span></div>
    </div>
    <div class="title">Jadwal Operasional Klinik</div>
    <div class="pukul">Pukul ${jamRange} WIB</div>
    <div class="datebadge">${tanggal}</div>
    <div class="grid">${cards}</div>
  </div>

  <div class="dlbar">
    <button id="dl">⬇ Unduh PNG</button>
    <button class="alt" onclick="window.print()">Cetak</button>
  </div>

  <script type="module">
    const FILE = ${JSON.stringify(fileName)}
    const btn = document.getElementById('dl')

    function triggerDownload(dataUrl) {
      const a = document.createElement('a')
      a.download = FILE + '.png'
      a.href = dataUrl
      a.click()
    }

    // Wait until all <img> inside the poster have finished loading/decoding, so
    // the snapshot isn't taken before photos paint.
    async function waitImages(el) {
      const imgs = [...el.querySelectorAll('img')]
      await Promise.all(imgs.map((img) => img.complete && img.naturalWidth
        ? Promise.resolve()
        : new Promise((res) => { img.onload = img.onerror = () => res(); })))
      if (document.fonts && document.fonts.ready) { try { await document.fonts.ready } catch {} }
    }

    btn.addEventListener('click', async () => {
      btn.disabled = true; btn.textContent = 'Memproses…'
      const poster = document.getElementById('poster')
      try {
        const mod = await import('https://esm.sh/html-to-image@1.11.11')
        await waitImages(poster)
        // skipFonts: don't let the lib fetch/inline the Google Fonts stylesheet
        // (that cross-origin fetch is the usual cause of failure). The fonts are
        // already applied to the live DOM, so the snapshot still uses them.
        const opts = { pixelRatio: 2, backgroundColor: '#ffffff', skipFonts: true }
        let dataUrl
        try {
          dataUrl = await mod.toPng(poster, opts)
        } catch (inner) {
          // Retry once (first call sometimes fails before fonts settle).
          dataUrl = await mod.toPng(poster, opts)
        }
        triggerDownload(dataUrl)
        btn.textContent = '⬇ Unduh PNG'
      } catch (e) {
        console.error(e)
        alert('Gagal membuat PNG. Coba pakai tombol Cetak / screenshot.\\n\\n' + (e && e.message ? e.message : e))
        btn.textContent = '⬇ Unduh PNG'
      } finally {
        btn.disabled = false
      }
    })
  </script>
</body>
</html>`

  // Replace the "Membuat poster…" placeholder with the finished poster.
  win.document.open()
  win.document.write(html)
  win.document.close()
  return { ok: true }
}
