import Modal from './modal'
import { Button } from './button'

interface ConfirmDialogProps {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title?: string
  message: React.ReactNode
  confirmText?: string
  cancelText?: string
  variant?: 'primary' | 'danger'
  loading?: boolean
  /** Nonaktifkan tombol konfirmasi, mis. sampai field wajib (alasan, dll) diisi. */
  confirmDisabled?: boolean
  /**
   * Diteruskan ke Modal — dipakai menaikkan z-index bila dialog ini dibuka
   * DARI DALAM Modal lain, supaya tidak tertutup overlay modal induknya.
   */
  overlayClassName?: string
}

export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title = 'Konfirmasi',
  message,
  confirmText = 'Ya, lanjutkan',
  cancelText = 'Batal',
  variant = 'primary',
  loading = false,
  confirmDisabled = false,
  overlayClassName,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={loading ? () => {} : onClose}
      title={title}
      width={420}
      bodyPadding
      centered
      zoom={0.9}
      overlayClassName={overlayClassName}
      footer={
        <div className="flex items-center gap-2" style={{ zoom: '95%' }}>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {cancelText}
          </Button>
          <Button
            variant={variant === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={loading}
            disabled={confirmDisabled}
          >
            {confirmText}
          </Button>
        </div>
      }
    >
      <div className="text-theme-sm text-gray-700 leading-relaxed">{message}</div>
    </Modal>
  )
}
