import { useEffect, useState } from 'react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { API, apiFetch, toFormBody } from '@/lib/api'
import { FileText } from 'lucide-react'

interface CustomerDetail {
  cust_id: number
  cust_no: string
  cust_account: string
  cust_cabang: string
  cust_relationship: string
  cust_title: string
  cust_nama: string
  cust_panggilan: string
  cust_jns_identitas: string
  cust_no_identitas: string
  cust_foreigner: string
  cust_kelamin: string
  cust_tmptlahir: string
  cust_tgllahir: string
  cust_umur: string
  cust_agama: string
  cust_pendidikan: string
  cust_profesi: string
  cust_statusnikah: string
  cust_hobi: string
  cust_alamat: string
  cust_perumahan: string
  cust_kota: string
  cust_kodepos: string
  cust_propinsi: string
  cust_negara: string
  cust_telprumah: string
  cust_hp: string
  cust_email: string
  cust_instagram: string
  cust_kodereferal: string
  cust_referalmember: string
  cust_referalmember_nama: string
  cust_source: string
  cust_event: string
  cust_keterangan: string
  cust_aktif: string
  cust_dokumen: string
  cust_dokumen_url: string
  screening_pernah_klinik_lain: string
  screening_klinik_mana: string
  screening_klinik_sejak: string
  screening_klinik_perawatan: string
  screening_pernah_miracle_lain: string
  screening_miracle_cabang: string
  screening_miracle_sejak: string
  screening_miracle_perawatan: string
  screening_kebutuhan_perawatan: string
  screening_file: string
}

interface Props {
  open: boolean
  onClose: () => void
  custNo: string
  custNama: string
  custAccount?: string
  cabangkode?: string
}

function val(v?: string) {
  return v && v.trim() !== '' ? v : '-'
}

function SectionBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border border-blue-300 rounded px-3 pb-3 pt-0">
      <legend className="px-1.5 text-[11px] font-semibold text-blue-600 uppercase tracking-wide">
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

function Row({ label, value, full }: { label: string; value?: string; full?: boolean }) {
  return (
    <div className={`flex items-start gap-2 min-h-[20px]${full ? ' col-span-2' : ''}`}>
      <span className="w-[120px] flex-shrink-0 text-[12px] text-gray-500">{label}:</span>
      <span className="text-[12px] font-medium text-gray-800 break-words min-w-0 flex-1">{val(value)}</span>
    </div>
  )
}

export default function DetailCustomerModal({ open, onClose, custNo, custNama, custAccount, cabangkode }: Props) {
  const [detail, setDetail] = useState<CustomerDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !custNo) return
    let aborted = false
    setLoading(true)
    setError(null)
    setDetail(null)
    const body: Record<string, string> = { cust_no: custNo }
    if (custAccount) body.cust_account = custAccount
    if (cabangkode) body.cabangkode = cabangkode
    apiFetch<{ success: boolean; data?: CustomerDetail; msg?: string }>(API.customerDetail, {
      method: 'POST',
      body: toFormBody(body),
    })
      .then((res) => {
        if (aborted) return
        if (res.success && res.data) setDetail(res.data)
        else setError(res.msg ?? 'Gagal memuat detail customer')
      })
      .catch((e: unknown) => {
        if (aborted) return
        setError(e instanceof Error ? e.message : 'Tidak dapat terhubung ke server')
      })
      .finally(() => { if (!aborted) setLoading(false) })
    return () => { aborted = true }
  }, [open, custNo, custAccount, cabangkode])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Detail Customer"
      subtitle={`${custNo} — ${custNama}`}
      width="96vw"
      maxHeight="96vh"
      zoom={1}
      footer={
        <Button variant="outline" onClick={onClose}>
          Tutup
        </Button>
      }
    >
      <div className="flex flex-col overflow-y-auto" style={{ maxHeight: '80vh' }}>
        {loading && (
          <div className="flex-1 flex items-center justify-center text-sm text-gray-400">
            Memuat data...
          </div>
        )}
        {error && !loading && (
          <div className="flex-1 flex items-center justify-center text-sm text-red-500">
            {error}
          </div>
        )}
        {detail && !loading && (
          <div className="p-4 flex flex-col gap-3">
            {/* Row 1: Identitas + Personal Data */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Identitas */}
              <SectionBox title="Identitas">
                <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 mt-1">
                  <Row label="Account"          value={detail.cust_account} />
                  <Row label="Client Card"       value={detail.cust_no} />
                  <Row label="Relationship Type" value={detail.cust_relationship} />
                  <Row label="Title"             value={detail.cust_title} />
                  <Row label="Nama Panggilan"    value={detail.cust_panggilan} />
                  <Row label="Jenis Identitas"   value={detail.cust_jns_identitas} />
                  <Row label="Nama Lengkap"      value={detail.cust_nama}           full />
                  <Row label="No. Identitas"     value={detail.cust_no_identitas}   full />
                </div>
              </SectionBox>

              {/* Personal Data */}
              <SectionBox title="Personal Data">
                <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 mt-1">
                  <Row label="Warga Asing"   value={detail.cust_foreigner} />
                  <Row label="Jenis Kelamin" value={detail.cust_kelamin} />
                  <Row label="Tanggal Lahir" value={detail.cust_tgllahir} />
                  <Row label="Umur"          value={detail.cust_umur} />
                  <Row label="Agama"         value={detail.cust_agama} />
                  <Row label="Pendidikan"    value={detail.cust_pendidikan} />
                  <Row label="Status Nikah"  value={detail.cust_statusnikah} />
                  <Row label="Tempat Lahir"  value={detail.cust_tmptlahir}  full />
                  <Row label="Profesi"       value={detail.cust_profesi}    full />
                  <Row label="Hobi"          value={detail.cust_hobi}       full />
                </div>
              </SectionBox>
            </div>

            {/* Row 2: Alamat + Lainnya */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Alamat */}
              <SectionBox title="Alamat">
                <div className="flex flex-col gap-0.5 mt-1">
                  <Row label="Alamat"     value={detail.cust_alamat} />
                  <Row label="Perumahan"  value={detail.cust_perumahan} />
                  <Row label="Kota"       value={detail.cust_kota} />
                  <Row label="Kode Pos"   value={detail.cust_kodepos} />
                  <Row label="Propinsi"   value={detail.cust_propinsi} />
                  <Row label="Negara"     value={detail.cust_negara} />
                </div>
              </SectionBox>

              {/* Lainnya */}
              <SectionBox title="Lainnya">
                <div className="flex flex-col gap-0.5 mt-1">
                  <Row label="Kode Referal"    value={detail.cust_kodereferal} />
                  <Row label="Referal Member"  value={detail.cust_referalmember_nama || detail.cust_referalmember} />
                  <Row label="Source"          value={detail.cust_source} />
                  <Row label="Event"           value={detail.cust_event} />
                  <Row label="Status Aktif"    value={detail.cust_aktif} />
                  <Row label="Keterangan"      value={detail.cust_keterangan} />
                </div>
              </SectionBox>
            </div>

            {/* Row 3: Kontak + Persetujuan Umum */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Kontak */}
              <SectionBox title="Kontak">
                <div className="flex flex-col gap-0.5 mt-1">
                  <Row label="Telp"       value={detail.cust_telprumah} />
                  <Row label="HP"         value={detail.cust_hp} />
                  <Row label="Email"      value={detail.cust_email} />
                  <Row label="Instagram"  value={detail.cust_instagram} />
                </div>
              </SectionBox>

              {/* Persetujuan Umum */}
              <SectionBox title="Persetujuan Umum">
                <div className="flex flex-col gap-0.5 mt-1">
                  {detail.cust_dokumen ? (
                    <div className="flex items-start gap-1 min-h-[20px]">
                      <span className="w-[130px] flex-shrink-0 text-[12px] text-gray-500">File Dokumen:</span>
                      <a
                        href={`${API.serveDokumen}?file=${encodeURIComponent(detail.cust_dokumen)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[12px] font-medium text-blue-600 hover:underline break-all"
                      >
                        {detail.cust_dokumen}
                      </a>
                    </div>
                  ) : (
                    <Row label="File Dokumen" value="-" />
                  )}
                </div>
              </SectionBox>
            </div>

            {/* Row 4: Patient Screening — full width */}
            <SectionBox title="Patient Screening">
              <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 mt-1">
                <Row label="Pernah ke klinik lain?"  value={detail.screening_pernah_klinik_lain} />
                <Row label="Pernah ke Miracle lain?" value={detail.screening_pernah_miracle_lain} />
                <Row label="Klinik Mana"             value={detail.screening_klinik_mana} />
                <Row label="Cabang Miracle"          value={detail.screening_miracle_cabang} />
                <Row label="Sejak Kapan? (Klinik)"   value={detail.screening_klinik_sejak} />
                <Row label="Sejak Kapan? (Miracle)"  value={detail.screening_miracle_sejak} />
                <Row label="Perawatan di Klinik"     value={detail.screening_klinik_perawatan}    full />
                <Row label="Perawatan di Miracle"    value={detail.screening_miracle_perawatan}   full />
                <Row label="Kebutuhan Perawatan"     value={detail.screening_kebutuhan_perawatan} full />
              </div>
              {detail.screening_file && (
                <div className="mt-2 pt-2 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => window.open(`${API.serveScreeningPdf}?file=${encodeURIComponent(detail.screening_file)}`, '_blank')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-white bg-blue-600 hover:bg-blue-700 rounded transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Lihat Dokumen Screening
                  </button>
                </div>
              )}
            </SectionBox>
          </div>
        )}
      </div>
    </Modal>
  )
}
