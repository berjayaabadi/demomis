import { useLocation } from 'react-router-dom'
import { usePermissions } from '@/context/PermissionContext'

/**
 * Hak akses (RCUDS) untuk HALAMAN YANG SEDANG DIBUKA.
 *
 * Path diambil otomatis dari URL, jadi tiap halaman tidak perlu menulis
 * konstanta PAGE_PATH sendiri — sumber kesalahan yang sering terjadi bila
 * route dipindah tapi konstantanya lupa diubah.
 *
 * Pemakaian:
 *   const { canCreate, canUpdate, canDelete } = usePagePerm()
 *   {canCreate && <Button>New</Button>}
 *
 * Catatan: ini pengamanan TAMPILAN. Endpoint backend tetap perlu memeriksa
 * privilege sendiri agar tidak bisa dilewati lewat request langsung.
 */
export function usePagePerm() {
  const { pathname } = useLocation()
  const { canDo, isAdmin } = usePermissions()
  return {
    isAdmin,
    canCreate: canDo(pathname, 'C'),
    canUpdate: canDo(pathname, 'U'),
    canDelete: canDo(pathname, 'D'),
    canShow:   canDo(pathname, 'S'),
  }
}
