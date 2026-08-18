import Modal from './modal'

interface Props {
  open: boolean
  message?: string
  status?: 'saving' | 'success' | 'error'
}

export default function SavingOverlay({ open, message = 'Menyimpan data...', status = 'saving' }: Props) {
  return (
    <Modal
      open={open}
      onClose={() => {}}
      title=""
      width={320}
      centered
      zoom={0.9}
      bodyPadding
      hideHeader
    >
      <div className="flex flex-col items-center gap-4 py-4">
        {status === 'saving' && (
          <div className="w-10 h-10 border-4 border-brand-200 border-t-brand-600 rounded-full animate-spin" />
        )}
        {status === 'success' && (
          <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center">
            <svg className="w-6 h-6 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
        )}
        {status === 'error' && (
          <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center">
            <svg className="w-6 h-6 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </div>
        )}
        <p className="text-sm font-medium text-gray-700 text-center leading-relaxed">{message}</p>
      </div>
    </Modal>
  )
}
