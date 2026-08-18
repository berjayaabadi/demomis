/**
 * Personal title (salutation) rules, keyed off the customer's gender.
 *
 * MR. is male-only, MS./MRS. are female-only. DR. and PROF. are academic /
 * professional titles and stay available for both.
 *
 * Gender arrives in two shapes across the app: the create/convert forms store
 * the full words ('Laki-laki' / 'Perempuan') while list & search screens use the
 * single letters ('L' / 'P'), so both are accepted here.
 */

export const TITLE_OPTIONS = ['MR.', 'MRS.', 'MS.', 'DR.', 'PROF.'] as const

/** Titles that carry no gender implication — always selectable. */
export const NEUTRAL_TITLES = ['DR.', 'PROF.'] as const

const MALE_TITLES = ['MR.'] as const
const FEMALE_TITLES = ['MS.', 'MRS.'] as const

export type Gender = 'L' | 'P' | null

/** Normalises 'L' / 'Laki-laki' / 'P' / 'Perempuan' (any case) to 'L' | 'P'. */
export function normalizeGender(value?: string | null): Gender {
  const v = (value ?? '').trim().toLowerCase()
  if (v === 'l' || v === 'laki-laki' || v === 'laki laki' || v === 'pria') return 'L'
  if (v === 'p' || v === 'perempuan' || v === 'wanita') return 'P'
  return null
}

/** Titles valid for a gender: gendered ones + the always-neutral DR./PROF. */
export function titlesForGender(gender?: string | null): string[] {
  const g = normalizeGender(gender)
  if (g === 'L') return [...MALE_TITLES, ...NEUTRAL_TITLES]
  if (g === 'P') return [...FEMALE_TITLES, ...NEUTRAL_TITLES]
  return [...TITLE_OPTIONS]
}

export function isTitleValidForGender(title?: string | null, gender?: string | null): boolean {
  const t = (title ?? '').trim().toUpperCase()
  if (!t) return false
  return titlesForGender(gender).includes(t)
}

/**
 * Keeps a title consistent after the gender changes: an already-valid title is
 * left alone (so a chosen DR./PROF. survives), otherwise it falls back to the
 * default for that gender.
 */
export function resolveTitleForGender(title: string | null | undefined, gender?: string | null): string {
  if (isTitleValidForGender(title, gender)) return (title ?? '').trim().toUpperCase()
  const g = normalizeGender(gender)
  if (g === 'L') return 'MR.'
  if (g === 'P') return 'MS.'
  return (title ?? '').trim().toUpperCase() || 'MR.'
}
