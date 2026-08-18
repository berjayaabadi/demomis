// ─── Date/Datetime display formatting ──────────────────────────────────────
// UI convention: dates always render as dd-mm-yyyy, datetimes as dd-mm-yyyy HH:mm.
// Backend/API payloads are unaffected — only these display helpers are in scope.

const NULL_SENTINELS = new Set(['', '0000-00-00', '0000-00-00 00:00:00', 'null', 'undefined'])

function parseDateLike(value: string | null | undefined): Date | null {
  if (!value) return null
  const trimmed = value.trim()
  if (NULL_SENTINELS.has(trimmed)) return null
  // Normalize "yyyy-mm-dd HH:mm:ss" (space-separated, no timezone) to ISO so
  // Date parses it as local time consistently across browsers.
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T')
  const d = new Date(normalized)
  return isNaN(d.getTime()) ? null : d
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** yyyy-mm-dd (or any Date-parseable string) → dd-mm-yyyy. Returns '-' for empty/invalid input. */
export function formatDate(value: string | null | undefined): string {
  const d = parseDateLike(value)
  if (!d) return '-'
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()}`
}

/** yyyy-mm-dd HH:mm:ss (or any Date-parseable string) → dd-mm-yyyy HH:mm. Returns '-' for empty/invalid input. */
export function formatDateTime(value: string | null | undefined): string {
  const d = parseDateLike(value)
  if (!d) return '-'
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}
