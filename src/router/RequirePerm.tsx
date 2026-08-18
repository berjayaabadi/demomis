import { useLocation } from 'react-router-dom'
import { usePermissions } from '@/context/PermissionContext'
import ForbiddenPage from '@/pages/ForbiddenPage'

interface Props {
  path?: string
  children: React.ReactNode
}

export default function RequirePerm({ path, children }: Props) {
  const location = useLocation()
  const { isReady, canAccess } = usePermissions()
  const target = path ?? location.pathname

  // Wait until permissions are loaded — avoid flashing forbidden page on first paint.
  if (!isReady) {
    return (
      <div className="flex items-center justify-center min-h-[40vh] text-sm text-gray-400">
        Memuat hak akses…
      </div>
    )
  }

  if (!canAccess(target)) return <ForbiddenPage />
  return <>{children}</>
}
