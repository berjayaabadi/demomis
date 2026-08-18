import { Monitor } from 'lucide-react'

// ─── Data ─────────────────────────────────────────────────────────────────────

const TEAM_DEV = [
  { name: 'Afrizzal',                roles: [{ label: 'IT Manager', color: 'bg-violet-100 text-violet-700' }] },
  { name: 'Ragil Bayu Respati',      roles: [{ label: 'Project Manager', color: 'bg-violet-100 text-violet-700' }, { label: 'Programmer', color: 'bg-indigo-100 text-indigo-700' }, { label: 'System Analyst', color: 'bg-blue-100 text-blue-700' }] },
  { name: 'Eko Utomo',               roles: [{ label: 'Programmer', color: 'bg-indigo-100 text-indigo-700' }] },
  { name: 'Akhmad Efendy',           roles: [{ label: 'Programmer', color: 'bg-indigo-100 text-indigo-700' }] },
  { name: 'Christian Kurnadi',       roles: [{ label: 'Programmer', color: 'bg-indigo-100 text-indigo-700' }] },
]

const TEAM_INFRA = [
  { name: 'Yudank Anjar Wibisono', roles: [{ label: 'Infrastruktur', color: 'bg-emerald-100 text-emerald-700' }] },
  { name: 'Achmad Batul',          roles: [{ label: 'Infrastruktur', color: 'bg-emerald-100 text-emerald-700' }] },
  { name: 'Moh. Rizky Amin',       roles: [{ label: 'Checker',       color: 'bg-teal-100 text-teal-700' }] },
]

const APP_VERSION  = import.meta.env.VITE_APP_VERSION  ?? '1.0.0'
const APP_NAME     = import.meta.env.VITE_APP_NAME     ?? 'MIS'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function avatarColor(name: string) {
  const colors = [
    'bg-violet-500', 'bg-blue-500', 'bg-emerald-500',
    'bg-amber-500',  'bg-red-500',  'bg-cyan-500', 'bg-indigo-500',
  ]
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash)
  return colors[Math.abs(hash) % colors.length]
}

function initials(name: string) {
  return name.split(' ').slice(0, 1).map((w) => w[0].toUpperCase()).join('')
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function MemberCard({ name, roles }: { name: string; roles: { label: string; color: string }[] }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-gray-50 border border-gray-100">
      <div className={`w-9 h-9 rounded-full flex items-center justify-center text-white text-[13px] font-bold flex-shrink-0 ${avatarColor(name)}`}>
        {initials(name)}
      </div>
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-gray-800">{name}</p>
        <div className="flex flex-wrap gap-1 mt-0.5">
          {roles.map((r) => (
            <span key={r.label} className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium ${r.color}`}>
              {r.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function SectionDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 my-1">
      <div className="flex-1 h-px bg-gray-200" />
      <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">{label}</span>
      <div className="flex-1 h-px bg-gray-200" />
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AboutPage() {
  const lastUpdate = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' })

  return (
    <div className="min-h-full p-5 bg-gray-50">
      <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-5">

        {/* ── Kiri: Tim Pengembang ── */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 shadow-sm p-6">
          <div className="flex items-center gap-2 mb-5">
            <svg viewBox="0 0 24 24" className="w-5 h-5 text-indigo-500 fill-current flex-shrink-0">
              <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>
            </svg>
            <h2 className="text-[15px] font-bold text-gray-800">Tim Pengembang</h2>
          </div>

          <div className="flex flex-col gap-2">
            {TEAM_DEV.map((m) => (
              <MemberCard key={m.name} name={m.name} roles={m.roles} />
            ))}

            <SectionDivider label="Tim Infrastruktur" />

            {TEAM_INFRA.map((m) => (
              <MemberCard key={m.name} name={m.name} roles={m.roles} />
            ))}
          </div>
        </div>

        {/* ── Kanan: Dibuat Oleh + System Info ── */}
        <div className="flex flex-col gap-5">

          {/* Dibuat Oleh */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6">
            <div className="flex items-center gap-2 mb-4">
              <svg viewBox="0 0 24 24" className="w-4 h-4 text-emerald-500 fill-current flex-shrink-0">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
              </svg>
              <h2 className="text-[14px] font-bold text-gray-800">Dibuat Oleh</h2>
            </div>

            <div className="flex flex-col items-center py-4 gap-2">
              <div className="w-16 h-16 rounded-2xl bg-indigo-600 flex items-center justify-center shadow-md">
                <Monitor className="w-8 h-8 text-white" />
              </div>
              <p className="text-[14px] font-bold text-gray-800 mt-1">IT Department</p>
              <p className="text-[12px] text-gray-500">Miracle Aesthetic Clinic</p>
              <p className="text-[12px] text-indigo-500 font-medium mt-1">© {new Date().getFullYear()}</p>
            </div>
          </div>

          {/* System Info */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6">
            <div className="flex items-center gap-2 mb-4">
              <svg viewBox="0 0 24 24" className="w-4 h-4 text-gray-400 fill-current flex-shrink-0">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>
              </svg>
              <h2 className="text-[14px] font-bold text-gray-800">System Info</h2>
            </div>

            <div className="flex flex-col gap-3">
              {[
                { label: 'Aplikasi',     value: APP_NAME.split(':')[0].trim() },
                { label: 'Versi',        value: `v${APP_VERSION}`, highlight: true },
                { label: 'Last Update',  value: lastUpdate },
              ].map(({ label, value, highlight }) => (
                <div key={label} className="flex items-center justify-between text-[13px]">
                  <span className="text-gray-400">{label}</span>
                  <span className={highlight ? 'text-indigo-500 font-semibold' : 'text-gray-700 font-medium'}>
                    {value}
                  </span>
                </div>
              ))}
            </div>
          </div>

        </div>
      </div>

      {/* Footer */}
      <p className="text-center text-[11px] text-gray-400 mt-8">
        Created by <span className="font-semibold text-gray-500">IT Department</span> · Miracle Aesthetic Clinic · © {new Date().getFullYear()}
      </p>
    </div>
  )
}
