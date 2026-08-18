import { usePermissions } from '@/context/PermissionContext'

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
 * Returns the first route the user is allowed to access.
 * Use after permissions are ready (e.g. after login).
 */
export function useDefaultRoute(): string {
  const { canAccess } = usePermissions()
  return ROUTE_CANDIDATES.find((r) => canAccess(r)) ?? '/login'
}
