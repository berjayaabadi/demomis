import { Navigate } from 'react-router-dom'
import { usePermissions } from '@/context/PermissionContext'
import ForbiddenPage from '@/pages/ForbiddenPage'

// Kandidat route "utama" — dicoba lebih dulu supaya user yang punya akses ke
// halaman umum ini mendapat landing page yang wajar (Dashboard dulu bila boleh).
// Bila TIDAK satu pun bisa diakses, target diambil dari permission user itu
// sendiri (lihat di bawah) — jangan pernah jatuh ke /login, karena itu membuat
// user yang sebenarnya punya akses ke menu lain jadi stuck di loop login.
const ROUTE_CANDIDATES = [
  '/dashboard',
  '/appointment/schedule',
  '/appointment/list',
  '/contacts/customers',
  '/followup/courtesy',
  '/followup/leads',
  '/marketing/leads',
  '/marketing/events',
  '/marketing/event-calendar',
  '/resources/all',
  '/resources/scheduling',
  '/resources/schedule-overview',
  '/resources/showcase',
  '/resources/usergroups',
  '/klinik/released-product',
]

/**
 * Menunggu permission siap, lalu mengarahkan ke halaman pertama yang boleh
 * diakses user. Urutan pencarian:
 *   1. Default Page user group (usergroups.group_default_menu) — bila diset DAN
 *      user group-nya masih punya hak R atas halaman itu.
 *   2. ROUTE_CANDIDATES  — halaman umum, biar landing page-nya masuk akal.
 *   3. permissions milik user (menu_link dgn privilege R) — halaman apa pun
 *      yang di-assign ke user group-nya, diurut alfabetis agar deterministik.
 *   4. /forbidden — hanya bila benar-benar tidak punya akses ke apa pun.
 */
export default function SmartRedirect() {
  const { isReady, canAccess, permissions, isAdmin, defaultPage } = usePermissions()

  if (!isReady) {
    return (
      <div className="flex items-center justify-center min-h-screen text-sm text-gray-400">
        Memuat sesi…
      </div>
    )
  }

  // Default page pilihan user group. menu_link di DB tidak konsisten soal
  // leading slash, jadi dinormalkan. canAccess() dipakai sbg pengaman: setelan
  // yang menunjuk menu tanpa hak R diabaikan, bukan bikin user stuck.
  if (defaultPage) {
    const target = defaultPage.startsWith('/') ? defaultPage : `/${defaultPage}`
    if (canAccess(target)) return <Navigate to={target} replace />
  }

  // Admin: '*' tidak bisa dipakai sbg URL, jadi langsung ke Dashboard.
  if (isAdmin) return <Navigate to="/dashboard" replace />

  const fromCandidates = ROUTE_CANDIDATES.find((r) => canAccess(r))
  if (fromCandidates) return <Navigate to={fromCandidates} replace />

  // Fallback: ambil dari permission user. menu_link di DB tersimpan tanpa
  // leading slash (mis. 'finance/vouchers') maupun dengan ('/marketing/events'),
  // jadi dinormalkan dulu. Hanya yang privilege-nya memuat R yang dipakai.
  const own = Object.entries(permissions)
    .filter(([link, priv]) => link !== '*' && link !== '' && /R/i.test(priv))
    .map(([link]) => (link.startsWith('/') ? link : `/${link}`))
    .sort()

  if (own.length > 0) return <Navigate to={own[0]} replace />

  // Route '/forbidden' tidak terdaftar di router, jadi komponennya dirender
  // langsung — kalau di-Navigate ke path itu hasilnya halaman kosong.
  return <ForbiddenPage />
}
