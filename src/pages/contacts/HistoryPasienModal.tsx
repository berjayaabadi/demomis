import { useEffect, useState } from 'react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import Tabs from '@/components/ui/tabs'
import KunjunganTab from './history-pasien/KunjunganTab'
import TindakanTab from './history-pasien/TindakanTab'
import ProdukTab from './history-pasien/ProdukTab'
import CourtesyTab from './history-pasien/CourtesyTab'
import AppointmentTab from './history-pasien/AppointmentTab'
import JourneyTab from './history-pasien/JourneyTab'
import BurTab from './history-pasien/BurTab'
import CatatanTab from './history-pasien/CatatanTab'
import GiftVoucherTab from './history-pasien/GiftVoucherTab'
import PaketTab from './history-pasien/PaketTab'

interface Props {
  open: boolean
  onClose: () => void
  custNo: string
  custNama: string
  custHp?: string
}


export default function HistoryPasienModal({ open, onClose, custNo, custNama, custHp }: Props) {
  const [activeTab, setActiveTab] = useState<string>('kunjungan')
  const [loadToken, setLoadToken] = useState(0)

  useEffect(() => {
    if (open) {
      setActiveTab('kunjungan')
      setLoadToken((n) => n + 1)
    }
  }, [open, custNo])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="History Pasien"
      width="96vw"
      footer={
        <Button variant="outline" onClick={onClose}>
          Tutup
        </Button>
      }
    >
      <div className="flex flex-col min-h-0" style={{ height: '88vh' }}>
        {/* Patient info strip */}
        <div className="grid grid-cols-3 gap-4 px-5 py-3 bg-gray-50 border-b border-gray-200">
          <InfoCell label="Nama Pasien" value={custNama} />
          <InfoCell label="No. Pasien" value={custNo} />
          <InfoCell label="No. HP" value={custHp || '-'} />
        </div>

        {/* Tabs */}
        <div className="flex-1 flex flex-col min-h-0 px-3 pb-3">
          <Tabs
            active={activeTab}
            onChange={(k) => {
              setActiveTab(k)
              setLoadToken((n) => n + 1)
            }}
            tabs={[
              {
                key: 'kunjungan',
                label: 'Data Kunjungan',
                content: (
                  <div className="flex-1 flex flex-col min-h-0 pt-3" style={{ zoom: '90%' }}>
                    <KunjunganTab custNo={custNo} loadToken={loadToken} />
                  </div>
                ),
              },
              {
                key: 'tindakan',
                label: TAB_LABELS['tindakan'],
                content: (
                  <div className="flex-1 flex flex-col min-h-0 pt-3" style={{ zoom: '90%' }}>
                    <TindakanTab custNo={custNo} loadToken={loadToken} />
                  </div>
                ),
              },
              {
                key: 'beli_produk',
                label: TAB_LABELS['beli_produk'],
                content: (
                  <div className="flex-1 flex flex-col min-h-0 pt-3" style={{ zoom: '90%' }}>
                    <ProdukTab custNo={custNo} loadToken={loadToken} />
                  </div>
                ),
              },
              {
                key: 'courtesy_call',
                label: TAB_LABELS['courtesy_call'],
                content: (
                  <div className="flex-1 flex flex-col min-h-0 pt-3" style={{ zoom: '90%' }}>
                    <CourtesyTab custNo={custNo} loadToken={loadToken} />
                  </div>
                ),
              },
              {
                key: 'appointment',
                label: TAB_LABELS['appointment'],
                content: (
                  <div className="flex-1 flex flex-col min-h-0 pt-3" style={{ zoom: '90%' }}>
                    <AppointmentTab custNo={custNo} loadToken={loadToken} />
                  </div>
                ),
              },
              {
                key: 'journey',
                label: TAB_LABELS['journey'],
                content: (
                  <div className="flex-1 flex flex-col min-h-0 pt-3" style={{ zoom: '90%' }}>
                    <JourneyTab custNo={custNo} loadToken={loadToken} />
                  </div>
                ),
              },
              {
                key: 'bur',
                label: TAB_LABELS['bur'],
                content: (
                  <div className="flex-1 flex flex-col min-h-0 pt-3" style={{ zoom: '90%' }}>
                    <BurTab custNo={custNo} loadToken={loadToken} />
                  </div>
                ),
              },
              {
                key: 'catatan',
                label: TAB_LABELS['catatan'],
                content: (
                  <div className="flex-1 flex flex-col min-h-0 pt-3" style={{ zoom: '90%' }}>
                    <CatatanTab custNo={custNo} loadToken={loadToken} />
                  </div>
                ),
              },
              {
                key: 'gift_voucher',
                label: TAB_LABELS['gift_voucher'],
                content: (
                  <div className="flex-1 flex flex-col min-h-0 pt-3" style={{ zoom: '90%' }}>
                    <GiftVoucherTab custNo={custNo} loadToken={loadToken} />
                  </div>
                ),
              },
              {
                key: 'paket',
                label: TAB_LABELS['paket'],
                content: (
                  <div className="flex-1 flex flex-col min-h-0 pt-3" style={{ zoom: '90%' }}>
                    <PaketTab custNo={custNo} loadToken={loadToken} />
                  </div>
                ),
              },
            ]}
          />
        </div>
      </div>
    </Modal>
  )
}

const TAB_LABELS: Record<string, string> = {
  kunjungan: 'Data Kunjungan',
  tindakan: 'History Tindakan',
  beli_produk: 'History Beli Produk',
  courtesy_call: 'Courtesy Call',
  appointment: 'Appointment',
  journey: 'Customer Journey',
  bur: 'Business Unit Relation',
  catatan: 'Catatan Customer',
  gift_voucher: 'Gift Voucher',
  paket: 'Kepemilikan Paket',
}

function InfoCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2 min-w-0">
      <span className="text-theme-sm font-semibold text-gray-700 flex-shrink-0">{label}:</span>
      <span className="text-theme-sm text-gray-900 truncate">{value}</span>
    </div>
  )
}
