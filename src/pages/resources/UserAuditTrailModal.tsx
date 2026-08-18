import AuditTrailModal from '@/components/ui/audit-trail-modal'
import { API } from '@/lib/api'

interface Props {
  open:    boolean
  onClose: () => void
  modul?:  string
}

export default function UserAuditTrailModal({ open, onClose, modul }: Props) {
  const endpoint = modul
    ? `${API.auditTrailSearch}?modul=${encodeURIComponent(modul)}`
    : API.auditTrailSearch

  return (
    <AuditTrailModal
      open={open}
      onClose={onClose}
      title={modul ? `Audit Trail — ${modul}` : 'User Audit Trail'}
      refLabel="Riwayat aktivitas — termasuk user yang sudah dihapus"
      endpoint={endpoint}
      dualSearch
    />
  )
}
