// Base URL CI4 — diambil dari env:
//   .env.development → http://localhost:8080/new_mis2026_backend
//   .env.production  → http://192.168.1.209:8080/newmis-new
// Trailing slash dihapus agar aman di-concat dengan /api/...
const CI4 = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

// CI3 lama — prefix '_' sengaja ditambah agar request langsung 404,
// mudah dikenali di Network tab. Hapus '_' saat endpoint siap dipakai.
const OLD = '/_api-backend'

// Service sync (NestJS, powerautomate-sync). Host terpisah dari CI4 dan hanya
// dapat dijangkau dari jaringan server — dari localhost request akan gagal.
const SYNC = 'https://endppoint.miracle-klinik.com'

export const API = {
  // ── Auth (CI4) ───────────────────────────────────────────────────────────
  login:        `${CI4}/api/login/verify`,
  logout:       `${CI4}/api/login/logout`,
  session:      `${CI4}/api/login/check-session`,
  cabangList:   `${CI4}/api/login/cabang-list`,
  setCabang:    `${CI4}/api/login/set-cabang`,

  // ── Public (CI4) ─────────────────────────────────────────────────────────
  cabangListWithAll:           `${CI4}/api/public/cabang-list-withall`,
  eventListActive:             `${CI4}/api/public/event-list-active`,
  cboCustomerNoLead:           `${CI4}/api/public/cbo-customer-nolead`,

  // ── Appointment (CI4) ────────────────────────────────────────────────────
  getAppSource:                `${CI4}/api/appointment/app-source`,
  getAppChannel:               `${CI4}/api/appointment/app-channel`,
  getAvailableResource:        `${CI4}/api/appointment/available-resource`,
  getResourcesAndAppointments: `${CI4}/api/appointment/resources-and-appointments`,
  saveAppointment:             `${CI4}/api/appointment/save`,
  rescheduleDrag:              `${CI4}/api/appointment/reschedule-drag`,
  updateStatus:                `${CI4}/api/appointment/update-status`,
  updateCatatan:               `${CI4}/api/appointment/update-catatan`,
  deleteAppointment:           `${CI4}/api/appointment/delete`,
  createNewLead:               `${CI4}/api/appointment/create-lead`,
  appointmentBackfillEndtime:  `${CI4}/api/appointment/backfill-endtime`,
  appointmentAuditTrail:       `${CI4}/api/appointment/audit-trail`,

  // ── Dashboard (CI4) ──────────────────────────────────────────────────────
  dashboardStats:              `${CI4}/api/dashboard/stats`,

  // ── Menus & Permissions (CI4) ────────────────────────────────────────────
  getMenus:                    `${CI4}/api/menus`,
  usergroupsGetMyPermission:   `${CI4}/api/usergroups/my-permission`,

  // ── Application Setting (CI4) ────────────────────────────────────────────
  appSettingList:              `${CI4}/api/app-setting/list`,
  appSettingSave:              `${CI4}/api/app-setting/save`,
  appSettingAkunSearch:        `${CI4}/api/app-setting/akun-search`,

  // ── Approval Workflow Config (template lintas modul) (CI4) ───────────────
  approvalWorkflowModules:     `${CI4}/api/approval-workflow-config/modules`,
  approvalWorkflowList:        `${CI4}/api/approval-workflow-config/list`,
  approvalWorkflowSave:        `${CI4}/api/approval-workflow-config/save`,
  approvalWorkflowUserSearch:  `${CI4}/api/approval-workflow-config/user-search`,
  approvalWorkflowAuditTrail:  `${CI4}/api/approval-workflow-config/audit-trail`,

  // ── Data Reset (trial — hapus semua transaksi) ───────────────────────────
  dataResetPreview:            `${CI4}/api/data-reset/preview`,
  dataResetExecute:            `${CI4}/api/data-reset/execute`,
  dataResetPreviewLive:        `${CI4}/api/data-reset/preview-live`,
  dataResetExecuteLive:        `${CI4}/api/data-reset/execute-live`,

  // ── Perawatan (CI4) ──────────────────────────────────────────────────────
  perawatanDropdown:           `${CI4}/api/perawatan/dropdown`,

  // ── Customer (CI4) ───────────────────────────────────────────────────────
  customerList:            `${CI4}/api/public/customer-listaccount`,
  customerListExport:      `${CI4}/api/public/customer-listaccount-export`,
  customerListMinimal:     `${CI4}/api/public/customer-listaccount-minimal`,
  customerListAll:         `${CI4}/api/public/customer-listall`,
  customerCreate:          `${CI4}/api/customer/create`,
  customerDetail:          `${CI4}/api/customer/detail`,
  getBurByCustomer:        `${CI4}/api/customer/bur-by-customer`,
  getCustomerNotes:        `${CI4}/api/customer/notes`,
  saveCustomerNote:        `${CI4}/api/customer/save-note`,
  getPatientKunjungan:     `${CI4}/api/customer/patient-kunjungan`,
  getPatientTindakan:      `${CI4}/api/customer/patient-tindakan`,
  getPatientProduk:        `${CI4}/api/customer/patient-produk`,
  getPatientCourtesy:      `${CI4}/api/customer/patient-courtesy`,
  getPatientAppointment:   `${CI4}/api/customer/patient-appointment`,
  getPatientEngagement:    `${CI4}/api/customer/patient-engagement`,
  getPatientJourney:       `${CI4}/api/customer/patient-journey`,
  getCroUsers:             `${CI4}/api/customer/cro-users`,
  releaseCustomer:         `${CI4}/api/customer/release`,
  customerAuditTrail:      `${CI4}/api/customer/audit-trail`,
  customerTransactions:    `${CI4}/api/customer/transactions`,
  customerVoucher:         `${CI4}/api/customer/voucher`,
  customerSettle:          `${CI4}/api/customer/settle`,
  generateScreeningPdf:    `${CI4}/api/customer/generate-screening-pdf`,
  serveScreeningPdf:       `${CI4}/api/customer/screening-pdf`,
  serveDokumen:            `${CI4}/api/customer/dokumen`,
  getPropinsiList:         `${CI4}/api/customer/propinsi-list`,
  getCountries:            `${CI4}/api/customer/countries`,
  getStates:               `${CI4}/api/customer/states`,
  getCities:               `${CI4}/api/customer/cities`,
  getProfesiList:          `${CI4}/api/customer/profesi-list`,
  saveCourtesyCall:        `${CI4}/api/customer/save-courtesy-call`,

  // ── Kepemilikan Paket report (CI4) ───────────────────────────────────────
  kepemilikanPaketList:        `${CI4}/api/kepemilikan-paket/list`,
  kepemilikanPaketDetail:      `${CI4}/api/kepemilikan-paket/detail`,
  kepemilikanPaketPemakaiList:   `${CI4}/api/kepemilikan-paket/pemakai-list`,
  kepemilikanPaketPemakaiAdd:    `${CI4}/api/kepemilikan-paket/pemakai-add`,
  kepemilikanPaketPemakaiDelete: `${CI4}/api/kepemilikan-paket/pemakai-delete`,

  // ── Public lookups (CI4) ─────────────────────────────────────────────────
  getGv:                   `${CI4}/api/public/get-gv`,
  getKepemilikanPaket:     `${CI4}/api/public/get-kepemilikanpaket`,
  checkKepemilikanPaketTreatment: `${CI4}/api/public/check-kepemilikanpaket-treatment`,
  getTreatmentList:        `${CI4}/api/public/get-treatment-list`,
  getJadwalResource:       `${CI4}/api/public/jadwal-resource`,

  // ── Appointment list pages (CI4) ─────────────────────────────────────────
  getAppointments:             `${CI4}/api/appointment/get-appointments`,
  appointmentList:             `${CI4}/api/applist/get-list`,
  appointmentListExport:       `${CI4}/api/applist/export`,
  appointmentDetail:           `${CI4}/api/applist/get-detail`,
  appointmentResourceByCabang: `${CI4}/api/applist/get-resource-by-cabang`,

  // ── Users & Usergroups (CI4) ─────────────────────────────────────────────
  allResources:              `${CI4}/api/users/list`,
  createUser:                `${CI4}/api/users/create`,
  deleteUsers:               `${CI4}/api/users/delete`,
  getUsersByGroup:           `${CI4}/api/users/by-group`,
  getUsergroupsList:         `${CI4}/api/usergroups/list`,
  getUsergroupsBu:           `${CI4}/api/usergroups/bu-list`,
  assignCabangToUsergroup:   `${CI4}/api/usergroups/assign-cabang`,
  deleteUsergroupsBu:        `${CI4}/api/usergroups/delete-bu`,
  deleteAllUsergroupsBu:     `${CI4}/api/usergroups/delete-all-bu`,
  setDefaultBu:              `${CI4}/api/usergroups/set-default-bu`,
  usergroupsGetList:         `${CI4}/api/usergroups/get-list`,
  usergroupsSave:            `${CI4}/api/usergroups/save`,
  usergroupsDelete:          `${CI4}/api/usergroups/delete`,
  usergroupsGetPermission:   `${CI4}/api/usergroups/get-permission`,
  usergroupsPermissionInsert:`${CI4}/api/usergroups/save-permission`,
  usergroupsDefaultPageOptions: `${CI4}/api/usergroups/default-page-options`,

  // ── Courtesy Call (CI4) ──────────────────────────────────────────────────
  courtesyUserList:       `${CI4}/api/courtesy-call/user-list`,
  courtesyCallList:       `${CI4}/api/courtesy-call/list`,
  courtesyDaftarCustList: `${CI4}/api/courtesy-call/daftar-cust`,
  courtesyUpdateStatus:   `${CI4}/api/courtesy-call/update-status`,
  courtesyDetailList:     `${CI4}/api/courtesy-call/detail-list`,

  // ── Resource Scheduling (CI4) ─────────────────────────────────────────────
  getResourceScheduling:    `${CI4}/api/resource-scheduling/get-absensi`,
  getShiftPattern:          `${CI4}/api/resource-scheduling/shift-pattern`,
  updateScheduleCell:       `${CI4}/api/resource-scheduling/update-cell`,
  generateSchedule:         `${CI4}/api/resource-scheduling/generate`,
  clearSchedule:            `${CI4}/api/resource-scheduling/clear`,
  getScheduleLog:           `${CI4}/api/resource-scheduling/get-log`,
  importJadwal:             `${CI4}/api/resource-scheduling/import`,
  validateDownloadWithData: `${CI4}/api/resource-scheduling/validate-download`,
  downloadSample:           `${CI4}/api/resource-scheduling/download-sample`,
  downloadWithData:         `${CI4}/api/resource-scheduling/download-with-data`,

  // ── Jadwal Dokter / Schedule Overview (CI4) ──────────────────────────────
  getScheduleOverview:      `${CI4}/api/jadwal-dokter/getdata`,
  getAppointmentByResource: `${CI4}/api/jadwal-dokter/get-by-resource`,
  getRekamMedisByResource:  `${CI4}/api/jadwal-dokter/get-rekam-medis`,
  getRmtByRmedisId:         `${CI4}/api/jadwal-dokter/get-rmt`,
  getTindakanByResource:    `${CI4}/api/jadwal-dokter/get-tindakan-by-resource`,

  // ── Follow-Up Customer (CI4) ─────────────────────────────────────────────
  fulistCustList:       `${CI4}/api/follow-up/cust-list`,
  fulistDetailList:     `${CI4}/api/follow-up/activity-list`,
  fulistUpdateFollowup: `${CI4}/api/follow-up/update`,
  fulistAuditTrail:     `${CI4}/api/follow-up/audit-trail`,

  // ── Events (CI4) ─────────────────────────────────────────────────────────
  eventGetdata:                `${CI4}/api/events/list`,
  eventSave:                   `${CI4}/api/events/save`,
  eventDelete:                 `${CI4}/api/events/delete`,
  eventGetDetail:              `${CI4}/api/events/detail`,
  eventPublish:                `${CI4}/api/events/publish`,
  eventDeleteDetail:           `${CI4}/api/events/delete-detail`,
  updateEventParticipantDates: `${CI4}/api/events/update-participant-dates`,
  multiDeleteEvent:            `${CI4}/api/events/multi-delete-participant`,
  eventGetCalendar:            `${CI4}/api/events/calendar`,
  eventAuditTrail:             `${CI4}/api/events/audit-trail`,
  eventDiskonList:             `${CI4}/api/events/diskon-list`,

  // ── All Diskon (AX D365-style discount engine) ───────────────────────────
  allDiskonList:               `${CI4}/api/all-diskon/list`,
  allDiskonDetail:             `${CI4}/api/all-diskon/detail`,
  allDiskonSave:               `${CI4}/api/all-diskon/save`,
  allDiskonDelete:             `${CI4}/api/all-diskon/delete`,
  allDiskonPublish:            `${CI4}/api/all-diskon/publish`,
  allDiskonUpdateCabangDates:  `${CI4}/api/all-diskon/update-cabang-dates`,
  allDiskonDeleteCabang:       `${CI4}/api/all-diskon/delete-cabang`,
  allDiskonItemSearch:         `${CI4}/api/all-diskon/item-search`,
  allDiskonAkunSearch:         `${CI4}/api/all-diskon/akun-search`,
  allDiskonEventDropdown:      `${CI4}/api/all-diskon/event-dropdown`,
  allDiskonPosResolve:         `${CI4}/api/all-diskon/pos-resolve`,
  allDiskonAuditTrail:         `${CI4}/api/all-diskon/audit-trail`,
  allDiskonActive:             `${CI4}/api/all-diskon/active`,

  // ── Diskon Group ("rumah diskon") ────────────────────────────────────────
  diskonGroupList:         `${CI4}/api/diskon-group/list`,
  diskonGroupDetail:       `${CI4}/api/diskon-group/detail`,
  diskonGroupSave:         `${CI4}/api/diskon-group/save`,
  diskonGroupSetDefault:   `${CI4}/api/diskon-group/set-default`,
  diskonGroupAssignDiskon: `${CI4}/api/diskon-group/assign-diskon`,
  diskonGroupDelete:       `${CI4}/api/diskon-group/delete`,
  diskonGroupDropdown:     `${CI4}/api/diskon-group/dropdown`,
  diskonGroupDiskonSearch: `${CI4}/api/diskon-group/diskon-search`,
  diskonGroupCopyToBranch: `${CI4}/api/diskon-group/copy-to-branch`,
  diskonGroupAuditTrail:   `${CI4}/api/diskon-group/audit-trail`,

  // ── Vouchers (header + lines serial voucher) ─────────────────────────────
  vouchersList:                `${CI4}/api/vouchers/list`,
  vouchersDetail:              `${CI4}/api/vouchers/detail`,
  vouchersSave:                `${CI4}/api/vouchers/save`,
  vouchersDelete:              `${CI4}/api/vouchers/delete`,
  vouchersGenerateSerial:      `${CI4}/api/vouchers/generate-serial`,
  vouchersBulkGenerate:        `${CI4}/api/vouchers/bulk-generate`,
  vouchersAuditTrail:          `${CI4}/api/vouchers/audit-trail`,
  vouchersRedeemHistory:       `${CI4}/api/vouchers/redeem-history`,
  vouchersAkunSearch:          `${CI4}/api/vouchers/akun-search`,

  // ── Leads (CI4) ──────────────────────────────────────────────────────────
  leadsGetList:          `${CI4}/api/leads/list`,
  leadsGroupList:        `${CI4}/api/leads/group-list`,
  leadsByGroup:          `${CI4}/api/leads/by-group`,
  leadsCreate:           `${CI4}/api/leads/create`,
  leadsGroupInsert:      `${CI4}/api/leads/group-insert`,
  leadsGroupDelete:      `${CI4}/api/leads/group-delete`,
  leadsGroupUpdateStatus:`${CI4}/api/leads/group-update-status`,
  leadsHistoryByCustNo:  `${CI4}/api/leads/history-by-custno`,
  leadsActivityCreate:   `${CI4}/api/leads/activity-create`,
  leadsFunnellingList:   `${CI4}/api/leads/funnelling-list`,
  leadsDownloadSample:   `${CI4}/api/leads/download-sample`,
  leadsImport:           `${CI4}/api/leads/import`,
  leadsGetByCustNo:      `${CI4}/api/leads/get-by-custno`,
  leadsUpdateStatus:     `${CI4}/api/leads/update-status`,
  leadsUpdateNotes:      `${CI4}/api/leads/update-notes`,

  // ── Change Password (CI4) ────────────────────────────────────────────────
  changePassword:        `${CI4}/api/change-password`,

  // ── Audit Trail (CI4) ────────────────────────────────────────────────────
  auditTrailSearch:      `${CI4}/api/audit-trail/search`,
  auditTrailByUsername:  `${CI4}/api/audit-trail/by-username`,

  // ── Perawatan (CI4) ──────────────────────────────────────────────────────
  perawatanList:           `${CI4}/api/perawatan/list`,
  perawatanCreate:         `${CI4}/api/perawatan/create`,
  perawatanGroupDropdown:  `${CI4}/api/perawatan/group-dropdown`,
  perawatanJenisDropdown:  `${CI4}/api/perawatan/jenis-dropdown`,
  kategoriDropdown:        `${CI4}/api/perawatan/kategori-dropdown`,
  perawatanProdukSearch:   `${CI4}/api/perawatan/produk-search`,
  perawatanKonsumsiList:   `${CI4}/api/perawatan/konsumsi-list`,
  perawatanKonsumsiSave:   `${CI4}/api/perawatan/konsumsi-save`,
  perawatanAuditTrail:     `${CI4}/api/perawatan/audit-trail`,
  perawatanGudangByCabang: `${CI4}/api/perawatan/gudang-by-cabang`,
  perawatanDetail:         `${CI4}/api/perawatan/detail`,
  perawatanUpdate:         `${CI4}/api/perawatan/update`,
  perawatanDelete:         `${CI4}/api/perawatan/delete`,

  // ── Paket (CI4) ──────────────────────────────────────────────────────────
  // Master Cabang (Preferences)
  cabangList2:           `${CI4}/api/cabang/list`,
  cabangDetail:          `${CI4}/api/cabang/detail`,
  cabangSave:            `${CI4}/api/cabang/save`,
  cabangDelete:          `${CI4}/api/cabang/delete`,
  cabangAuditTrail:      `${CI4}/api/cabang/audit-trail`,

  paketList:             `${CI4}/api/paket/list`,
  paketCreate:           `${CI4}/api/paket/create`,
  paketUpdate:           `${CI4}/api/paket/update`,
  paketDelete:           `${CI4}/api/paket/delete`,
  paketDetail:           `${CI4}/api/paket/detail`,
  paketGroupDropdown:    `${CI4}/api/paket/group-dropdown`,
  paketKategoriDropdown: `${CI4}/api/paket/kategori-dropdown`,
  paketAuditTrail:       `${CI4}/api/paket/audit-trail`,

  // ── Produk Group (CI4) ───────────────────────────────────────────────────
  produkGroupList:       `${CI4}/api/produk-group/list`,
  produkGroupSave:       `${CI4}/api/produk-group/save`,
  produkGroupDelete:     `${CI4}/api/produk-group/delete`,
  produkGroupAuditTrail: `${CI4}/api/produk-group/audit-trail`,

  // ── Produk (CI4) ─────────────────────────────────────────────────────────
  produkList:             `${CI4}/api/produk/list`,
  produkCreate:           `${CI4}/api/produk/create`,
  produkUpdate:           `${CI4}/api/produk/update`,
  produkDelete:           `${CI4}/api/produk/delete`,
  produkDetail:           `${CI4}/api/produk/detail`,
  produkGroupDropdown:    `${CI4}/api/produk/group-dropdown`,
  produkKategoriDropdown: `${CI4}/api/produk/kategori-dropdown`,
  produkJenisDropdown:    `${CI4}/api/produk/jenis-dropdown`,
  produkSatuanDropdown:   `${CI4}/api/produk/satuan-dropdown`,
  produkAuditTrail:       `${CI4}/api/produk/audit-trail`,

  // ── Supplier / Vendors (CI4) ─────────────────────────────────────────────
  supplierList:       `${CI4}/api/supplier/list`,
  supplierCreate:     `${CI4}/api/supplier/create`,
  supplierUpdate:     `${CI4}/api/supplier/update`,
  supplierDelete:     `${CI4}/api/supplier/delete`,
  supplierDetail:     `${CI4}/api/supplier/detail`,
  supplierDropdown:   `${CI4}/api/supplier/dropdown`,
  supplierAuditTrail: `${CI4}/api/supplier/audit-trail`,

  // ── Tindakan (CI4) ───────────────────────────────────────────────────────
  tindakanList:         `${CI4}/api/tindakan/list`,
  tindakanDetail:       `${CI4}/api/tindakan/detail`,
  tindakanSave:         `${CI4}/api/tindakan/save`,
  tindakanDelete:       `${CI4}/api/tindakan/delete`,
  tindakanResourceList: `${CI4}/api/tindakan/resource-list`,
  tindakanAuditTrail:   `${CI4}/api/tindakan/audit-trail`,

  // ── Gudang (CI4) ─────────────────────────────────────────────────────────
  gudangList:       `${CI4}/api/gudang/list`,
  gudangSave:       `${CI4}/api/gudang/save`,
  gudangDelete:     `${CI4}/api/gudang/delete`,
  gudangAuditTrail: `${CI4}/api/gudang/audit-trail`,
  gudangMasterList: `${CI4}/api/gudang/master-list`,

  // ── Stok / On Hand (CI4) ─────────────────────────────────────────────────
  stokList:              `${CI4}/api/stok/list`,
  stokProdukSearch:      `${CI4}/api/stok/produk-search`,
  stokReservationDetail: `${CI4}/api/stok/reservation-detail`,
  stokReleaseReservation: `${CI4}/api/stok/release-reservation`,

  // ── Negative Stock Report (read-only, snapshot current) ──────────────────
  negativeStockList:      `${CI4}/api/negative-stock/list`,
  negativeStockExport:    `${CI4}/api/negative-stock/export`,
  negativeStockPrintData: `${CI4}/api/negative-stock/print-data`,

  // ── Inventory Valuation Report (read-only, point-in-time historis) ───────
  inventoryValuationList:      `${CI4}/api/inventory-valuation/list`,
  inventoryValuationExport:    `${CI4}/api/inventory-valuation/export`,
  inventoryValuationPrintData: `${CI4}/api/inventory-valuation/print-data`,

  // ── Laporan Mutasi Produk (read-only, dari inventory_movement_history) ───
  mutasiProdukSummary:        `${CI4}/api/mutasi-produk/summary`,
  mutasiProdukGudangDropdown: `${CI4}/api/mutasi-produk/gudang-dropdown`,

  // ── Laporan Inventory Transaction (read-only, baris mentah movement_history) ──
  inventoryTransactionList: `${CI4}/api/inventory-transaction/list`,

  // ── Laporan Konsumsi Bahan BOM (read-only, baris mentah new_pemakaian_bahan pool='BOM') ──
  bomMaterialConsumptionList: `${CI4}/api/bom-material-consumption-report/list`,

  // ── Laporan Penjualan — Rekap & Detail (read-only, dari pos_invoice[_line]) ──
  salesReportRekap:    `${CI4}/api/sales-report/rekap`,
  salesReportDetail:   `${CI4}/api/sales-report/detail`,
  salesReportNetSales: `${CI4}/api/sales-report/netsales`,

  // ── Akun / Main Account (CI4) ────────────────────────────────────────────
  akunList:         `${CI4}/api/akun/list`,
  akunSave:         `${CI4}/api/akun/save`,
  akunDelete:       `${CI4}/api/akun/delete`,
  akunParentSearch: `${CI4}/api/akun/parent-search`,
  akunAuditTrail:   `${CI4}/api/akun/audit-trail`,

  // ── Journal Names (CI4) ──────────────────────────────────────────────────
  journalNameList:          `${CI4}/api/journal-name/list`,
  journalNameSave:          `${CI4}/api/journal-name/save`,
  journalNameDelete:        `${CI4}/api/journal-name/delete`,
  journalNamePrivateGroupList: `${CI4}/api/journal-name/private-group-list`,
  journalNameAuditTrail:    `${CI4}/api/journal-name/audit-trail`,

  // ── Kategori (CI4) ───────────────────────────────────────────────────────
  kategoriList:       `${CI4}/api/kategori/list`,
  kategoriSave:       `${CI4}/api/kategori/save`,
  kategoriDelete:     `${CI4}/api/kategori/delete`,
  kategoriAuditTrail: `${CI4}/api/kategori/audit-trail`,

  // ── Jenis / Group 2 (CI4) ────────────────────────────────────────────────
  jenisList:       `${CI4}/api/jenis/list`,
  jenisSave:       `${CI4}/api/jenis/save`,
  jenisDelete:     `${CI4}/api/jenis/delete`,
  jenisAuditTrail: `${CI4}/api/jenis/audit-trail`,

  // ── Inventory Average Cost (CI4) ─────────────────────────────────────────
  inventoryAvgCostList:    `${CI4}/api/inventory-avg-cost/list`,
  inventoryAvgCostLedger:    `${CI4}/api/inventory-avg-cost/ledger`,
  inventoryAvgCostLedgerLog: `${CI4}/api/inventory-avg-cost/ledger-log`,
  inventoryAvgCostHistory:   `${CI4}/api/inventory-avg-cost/history`,

  // ── Inventory Cost Layer (lot tracker: qty + expiry) ─────────────────────
  inventoryCostLayerList:         `${CI4}/api/inventory-cost-layer/list`,
  inventoryCostLayerProdukSearch: `${CI4}/api/inventory-cost-layer/produk-search`,
  inventoryCostLayerHistory:      `${CI4}/api/inventory-cost-layer/history`,

  // ── Inventory Closing Period (CI4) ───────────────────────────────────────
  inventoryClosingPeriodList:         `${CI4}/api/inventory-closing-period/list`,
  inventoryClosingPeriodHistory:      `${CI4}/api/inventory-closing-period/history`,
  inventoryClosingPeriodRecalculate:  `${CI4}/api/inventory-closing-period/recalculate`,
  inventoryClosingPeriodClosing:      `${CI4}/api/inventory-closing-period/closing`,
  inventoryClosingPeriodReverse:      `${CI4}/api/inventory-closing-period/reverse`,
  inventoryClosingPeriodOpenClosing:  `${CI4}/api/inventory-closing-period/open-closing`,
  inventoryClosingPeriodStaleRuns:    `${CI4}/api/inventory-closing-period/stale-runs`,
  inventoryClosingPeriodCleanupStale: `${CI4}/api/inventory-closing-period/cleanup-stale`,

  // ── Inventory Journal / Movement (CI4) ──────────────────────────────────
  inventoryJournalList:        `${CI4}/api/inventory-journal/list`,
  inventoryJournalDetail:      `${CI4}/api/inventory-journal/detail`,
  inventoryJournalPrintData:   `${CI4}/api/inventory-journal/print-data`,
  inventoryJournalMovementHistory: `${CI4}/api/inventory-journal/movement-history`,
  inventoryJournalAccounting:  `${CI4}/api/inventory-journal/accounting`,
  inventoryJournalNames:       `${CI4}/api/inventory-journal/journal-names`,
  inventoryJournalDepartemenList: `${CI4}/api/inventory-journal/departemen-list`,
  inventoryJournalPresence:    `${CI4}/api/inventory-journal/presence`,
  inventoryJournalCreate:      `${CI4}/api/inventory-journal/create`,
  inventoryJournalImportExcel: `${CI4}/api/inventory-journal/import-excel`,
  inventoryJournalImportLines: `${CI4}/api/inventory-journal/import-lines`,
  inventoryJournalImportLinesSample: `${CI4}/api/inventory-journal/import-lines-sample`,
  inventoryJournalUpdate:      `${CI4}/api/inventory-journal/update`,
  inventoryJournalDelete:      `${CI4}/api/inventory-journal/delete`,
  inventoryJournalValidate:    `${CI4}/api/inventory-journal/validate-post`,
  inventoryJournalPost:        `${CI4}/api/inventory-journal/post`,
  inventoryJournalApprove:     `${CI4}/api/inventory-journal/approve`,
  inventoryJournalCancelApprovalRequest: `${CI4}/api/inventory-journal/cancel-approval-request`,
  inventoryJournalReverse:     `${CI4}/api/inventory-journal/reverse`,
  inventoryJournalFifoPrice:   `${CI4}/api/inventory-journal/fifo-price`,
  inventoryJournalAuditTrail:  `${CI4}/api/inventory-journal/audit-trail`,

  // ── Counting Journal / Stock Opname (CI4) ────────────────────────────────
  countingList:              `${CI4}/api/counting/list`,
  countingDetail:            `${CI4}/api/counting/detail`,
  countingGenerateWorksheet: `${CI4}/api/counting/generate-worksheet`,
  countingSaveCounts:        `${CI4}/api/counting/save-counts`,
  countingPresence:          `${CI4}/api/counting/presence`,
  countingHistoryByGudang:   `${CI4}/api/counting/history-by-gudang`,
  countingSchedule:          `${CI4}/api/counting/schedule`,
  countingScheduleSave:      `${CI4}/api/counting/schedule-save`,
  countingAccuracyDashboard: `${CI4}/api/counting/accuracy-dashboard`,
  countingAccounting:        `${CI4}/api/counting/accounting`,
  countingPost:              `${CI4}/api/counting/post`,
  countingDelete:            `${CI4}/api/counting/delete`,
  countingPrintBlank:        `${CI4}/api/counting/print-blank`,
  countingPrintResults:      `${CI4}/api/counting/print-results`,
  countingExportWorksheet:   `${CI4}/api/counting/export-worksheet`,
  countingImportCounts:      `${CI4}/api/counting/import-counts`,
  countingJournalNames:      `${CI4}/api/counting/journal-names`,
  countingGudangDropdown:    `${CI4}/api/counting/gudang-dropdown`,

  // ── Inventory Transfer (pindah stok antar gudang) (CI4) ──────────────────
  inventoryTransferList:       `${CI4}/api/inventory-transfer/list`,
  inventoryTransferDetail:     `${CI4}/api/inventory-transfer/detail`,
  inventoryTransferPrintData:  `${CI4}/api/inventory-transfer/print-data`,
  inventoryTransferNames:      `${CI4}/api/inventory-transfer/journal-names`,
  inventoryTransferCreate:     `${CI4}/api/inventory-transfer/create`,
  inventoryTransferUpdate:     `${CI4}/api/inventory-transfer/update`,
  inventoryTransferDelete:     `${CI4}/api/inventory-transfer/delete`,
  inventoryTransferImportExcel: `${CI4}/api/inventory-transfer/import-excel`,
  inventoryTransferPost:       `${CI4}/api/inventory-transfer/post`,
  inventoryTransferValidatePost: `${CI4}/api/inventory-transfer/validate-post`,
  inventoryTransferReverse:    `${CI4}/api/inventory-transfer/reverse`,
  inventoryTransferAuditTrail: `${CI4}/api/inventory-transfer/audit-trail`,
  inventoryTransferAttachmentList:   `${CI4}/api/inventory-transfer/attachment-list`,
  inventoryTransferAttachmentUpload: `${CI4}/api/inventory-transfer/attachment-upload`,
  inventoryTransferAttachmentDelete: `${CI4}/api/inventory-transfer/attachment-delete`,
  inventoryTransferAttachmentServe:  `${CI4}/api/inventory-transfer/attachment-serve`,

  // ── Bill of Materials (CI4) ──────────────────────────────────────────────
  bomList:         `${CI4}/api/bom/list`,
  bomDetail:       `${CI4}/api/bom/detail`,
  bomCreate:       `${CI4}/api/bom/create`,
  bomUpdate:       `${CI4}/api/bom/update`,
  bomDelete:       `${CI4}/api/bom/delete`,
  bomProdukSearch: `${CI4}/api/bom/produk-search`,
  bomMasterSearch: `${CI4}/api/bom/master-search`,
  bomAuditTrail:   `${CI4}/api/bom/audit-trail`,

  // ── BOM Journal (produksi racikan) (CI4) ─────────────────────────────────
  bomJournalList:         `${CI4}/api/bom-journal/list`,
  bomJournalDetail:       `${CI4}/api/bom-journal/detail`,
  bomJournalPrintData:    `${CI4}/api/bom-journal/print-data`,
  bomJournalAccounting:   `${CI4}/api/bom-journal/accounting`,
  bomJournalNames:        `${CI4}/api/bom-journal/journal-names`,
  bomJournalMasterSearch: `${CI4}/api/bom-journal/master-search`,
  bomJournalRacikan:      `${CI4}/api/bom-journal/racikan`,
  bomJournalProdukSearch: `${CI4}/api/bom-journal/produk-search`,
  bomJournalSatuanList:   `${CI4}/api/bom-journal/satuan-list`,
  bomJournalImportLines:       `${CI4}/api/bom-journal/import-lines`,
  bomJournalImportLinesSample: `${CI4}/api/bom-journal/import-lines-sample`,
  bomJournalExport:            `${CI4}/api/bom-journal/export`,
  bomJournalCreate:       `${CI4}/api/bom-journal/create`,
  bomJournalUpdate:       `${CI4}/api/bom-journal/update`,
  bomJournalDelete:       `${CI4}/api/bom-journal/delete`,
  bomJournalValidate:     `${CI4}/api/bom-journal/validate-post`,
  bomJournalPost:         `${CI4}/api/bom-journal/post`,
  bomJournalApprove:      `${CI4}/api/bom-journal/approve`,
  bomJournalCancelApprovalRequest: `${CI4}/api/bom-journal/cancel-approval-request`,
  bomJournalReverse:      `${CI4}/api/bom-journal/reverse`,
  bomJournalAuditTrail:   `${CI4}/api/bom-journal/audit-trail`,
  bomJournalAttachmentList:   `${CI4}/api/bom-journal/attachment-list`,
  bomJournalAttachmentUpload: `${CI4}/api/bom-journal/attachment-upload`,
  bomJournalAttachmentDelete: `${CI4}/api/bom-journal/attachment-delete`,
  bomJournalAttachmentServe:  `${CI4}/api/bom-journal/attachment-serve`,

  // ── BOM Recipe (versi resep produk racikan — Draft/Approval) (CI4) ───────
  bomRecipeList:              `${CI4}/api/bom-recipe/list`,
  bomRecipeDetail:            `${CI4}/api/bom-recipe/detail`,
  bomRecipeMasterSearch:      `${CI4}/api/bom-recipe/master-search`,
  bomRecipeProdukSearch:      `${CI4}/api/bom-recipe/produk-search`,
  bomRecipeGudangList:        `${CI4}/api/bom-recipe/gudang-list`,
  bomRecipeWhereUsed:         `${CI4}/api/bom-recipe/where-used`,
  bomRecipeExport:            `${CI4}/api/bom-recipe/export`,
  bomRecipeImportSample:      `${CI4}/api/bom-recipe/import-sample`,
  bomRecipeImport:            `${CI4}/api/bom-recipe/import`,
  bomRecipeSubstitusiList:    `${CI4}/api/bom-recipe/substitusi-list`,
  bomRecipeSubstitusiSave:    `${CI4}/api/bom-recipe/substitusi-save`,
  bomRecipeSave:              `${CI4}/api/bom-recipe/save`,
  bomRecipeDelete:            `${CI4}/api/bom-recipe/delete`,
  bomRecipeAuditTrail:        `${CI4}/api/bom-recipe/audit-trail`,

  // ── Inventory Marking (D365-style) (CI4) ─────────────────────────────────
  inventoryMarkingLayers:  `${CI4}/api/inventory-marking/available-layers`,
  inventoryMarkingByLine:  `${CI4}/api/inventory-marking/by-line`,
  inventoryMarkingSave:    `${CI4}/api/inventory-marking/save`,

  // ── Inventory Journal Names (master) (CI4) ───────────────────────────────
  ijnList:            `${CI4}/api/inventory-journal-name/list`,
  ijnSave:            `${CI4}/api/inventory-journal-name/save`,
  ijnDelete:          `${CI4}/api/inventory-journal-name/delete`,
  ijnAuditTrail:      `${CI4}/api/inventory-journal-name/audit-trail`,
  ijnAkunSearch:      `${CI4}/api/inventory-journal-name/akun-search`,
  ijnPrivateGroupList:`${CI4}/api/inventory-journal-name/private-group-list`,
  ijnCopyFromBranch:  `${CI4}/api/inventory-journal-name/copy-from-branch`,

  // ── Unit Conversion (CI4) ────────────────────────────────────────────────
  unitConversionList:        `${CI4}/api/unit-conversion/list`,
  unitConversionSave:        `${CI4}/api/unit-conversion/save`,
  unitConversionDelete:      `${CI4}/api/unit-conversion/delete`,
  unitConversionProdukSearch:`${CI4}/api/unit-conversion/produk-search`,
  unitConversionSatuanList:  `${CI4}/api/unit-conversion/satuan-list`,
  unitConversionAuditTrail:  `${CI4}/api/unit-conversion/audit-trail`,

  // ── Payment Method (master metode pembayaran POS) ────────────────────────
  paymentMethodList:         `${CI4}/api/payment-method/list`,
  paymentMethodSave:         `${CI4}/api/payment-method/save`,
  paymentMethodDelete:       `${CI4}/api/payment-method/delete`,
  paymentMethodCopy:         `${CI4}/api/payment-method/copy`,
  paymentMethodAkunSearch:   `${CI4}/api/payment-method/akun-search`,
  paymentMethodBankList:     `${CI4}/api/payment-method/bank-list`,
  paymentMethodVendorList:   `${CI4}/api/payment-method/vendor-list`,
  paymentMethodAuditTrail:   `${CI4}/api/payment-method/audit-trail`,

  // ── Target Penjualan (target bulanan per kategori x cabang) ──────────────
  targetList:                `${CI4}/api/target/list`,
  targetSaveBulk:            `${CI4}/api/target/save-bulk`,
  targetAuditTrail:          `${CI4}/api/target/audit-trail`,

  // ── Trade Agreement (Birthday Discount — auto-apply di POS di atas All Diskon) ──
  tradeAgreementList:              `${CI4}/api/trade-agreement/list`,
  tradeAgreementDetail:            `${CI4}/api/trade-agreement/detail`,
  tradeAgreementActive:            `${CI4}/api/trade-agreement/active`,
  tradeAgreementSave:              `${CI4}/api/trade-agreement/save`,
  tradeAgreementDelete:            `${CI4}/api/trade-agreement/delete`,
  tradeAgreementPublish:           `${CI4}/api/trade-agreement/publish`,
  tradeAgreementUpdateCabangDates: `${CI4}/api/trade-agreement/update-cabang-dates`,
  tradeAgreementDeleteCabang:      `${CI4}/api/trade-agreement/delete-cabang`,
  tradeAgreementItemSearch:        `${CI4}/api/trade-agreement/item-search`,
  tradeAgreementPosResolve:        `${CI4}/api/trade-agreement/pos-resolve`,
  tradeAgreementClaim:             `${CI4}/api/trade-agreement/claim`,
  tradeAgreementClaimLog:          `${CI4}/api/trade-agreement/claim-log`,
  tradeAgreementAuditTrail:        `${CI4}/api/trade-agreement/audit-trail`,

  // ── User Menu Shortcut (pin menu ke mini sidebar, per user) ──────────────
  userShortcutsList:         `${CI4}/api/user-shortcuts/list`,
  userShortcutsAdd:          `${CI4}/api/user-shortcuts/add`,
  userShortcutsRemove:       `${CI4}/api/user-shortcuts/remove`,

  // ── Payment Vendor (master vendor type Other) ────────────────────────────
  paymentVendorList:         `${CI4}/api/payment-vendor/list`,
  paymentVendorSave:         `${CI4}/api/payment-vendor/save`,
  paymentVendorDelete:       `${CI4}/api/payment-vendor/delete`,
  paymentVendorAuditTrail:   `${CI4}/api/payment-vendor/audit-trail`,

  // ── Bank Group (induk bank ala AX — "BCA"/"Mandiri"/dst.) ────────────────
  bankGroupList:             `${CI4}/api/bank-group/list`,
  bankGroupDropdown:         `${CI4}/api/bank-group/dropdown`,
  bankGroupSave:             `${CI4}/api/bank-group/save`,
  bankGroupDelete:           `${CI4}/api/bank-group/delete`,
  bankGroupAuditTrail:       `${CI4}/api/bank-group/audit-trail`,

  // ── Bank Account (rekening di bawah Bank Group, per cabang, dgn GL akun) ─
  bankAccountList:           `${CI4}/api/bank-account/list`,
  bankAccountDropdown:       `${CI4}/api/bank-account/dropdown`,
  bankAccountSave:           `${CI4}/api/bank-account/save`,
  bankAccountDelete:         `${CI4}/api/bank-account/delete`,
  bankAccountAkunSearch:     `${CI4}/api/bank-account/akun-search`,
  bankAccountAuditTrail:     `${CI4}/api/bank-account/audit-trail`,

  // ── Vendor Group (pengelompokan supplier ala AX — Account code "Group") ──
  vendorGroupList:              `${CI4}/api/vendor-group/list`,
  vendorGroupDropdown:          `${CI4}/api/vendor-group/dropdown`,
  vendorGroupSave:              `${CI4}/api/vendor-group/save`,
  vendorGroupDelete:            `${CI4}/api/vendor-group/delete`,
  vendorGroupAuditTrail:        `${CI4}/api/vendor-group/audit-trail`,

  // ── Vendor Posting Profile (header + baris Setup Table/Group/All → akun) ─
  vendorPostingProfileList:          `${CI4}/api/vendor-posting-profile/list`,
  vendorPostingProfileSave:          `${CI4}/api/vendor-posting-profile/save`,
  vendorPostingProfileDelete:        `${CI4}/api/vendor-posting-profile/delete`,
  vendorPostingProfileDetail:        `${CI4}/api/vendor-posting-profile/detail`,
  vendorPostingProfileDetailSave:    `${CI4}/api/vendor-posting-profile/detail-save`,
  vendorPostingProfileDetailDelete:  `${CI4}/api/vendor-posting-profile/detail-delete`,
  vendorPostingProfileSupplierSearch: `${CI4}/api/vendor-posting-profile/supplier-search`,
  vendorPostingProfileAkunSearch:    `${CI4}/api/vendor-posting-profile/akun-search`,
  vendorPostingProfileAuditTrail:    `${CI4}/api/vendor-posting-profile/audit-trail`,

  // ── Customer Group (pengelompokan customer ala AX — Account code "Group") ─
  customerGroupList:              `${CI4}/api/customer-group/list`,
  customerGroupDropdown:          `${CI4}/api/customer-group/dropdown`,
  customerGroupSave:              `${CI4}/api/customer-group/save`,
  customerGroupDelete:            `${CI4}/api/customer-group/delete`,
  customerGroupAuditTrail:        `${CI4}/api/customer-group/audit-trail`,

  // ── Customer Posting Profile (header + baris Setup Table/Group/All → akun) ─
  customerPostingProfileList:          `${CI4}/api/customer-posting-profile/list`,
  customerPostingProfileSave:          `${CI4}/api/customer-posting-profile/save`,
  customerPostingProfileDelete:        `${CI4}/api/customer-posting-profile/delete`,
  customerPostingProfileDetail:        `${CI4}/api/customer-posting-profile/detail`,
  customerPostingProfileDetailSave:    `${CI4}/api/customer-posting-profile/detail-save`,
  customerPostingProfileDetailDelete:  `${CI4}/api/customer-posting-profile/detail-delete`,
  customerPostingProfileCustomerSearch: `${CI4}/api/customer-posting-profile/customer-search`,
  customerPostingProfileAkunSearch:    `${CI4}/api/customer-posting-profile/akun-search`,
  customerPostingProfileAuditTrail:    `${CI4}/api/customer-posting-profile/audit-trail`,

  // ── Item Posting Group (per kategori — Section Sales/Purchase/Inventory/Production → Account type → akun) ─
  itemPostingGroupList:            `${CI4}/api/item-posting-group/list`,
  itemPostingGroupSave:            `${CI4}/api/item-posting-group/save`,
  itemPostingGroupDelete:          `${CI4}/api/item-posting-group/delete`,
  itemPostingGroupDetail:          `${CI4}/api/item-posting-group/detail`,
  itemPostingGroupDetailSaveBulk:  `${CI4}/api/item-posting-group/detail-save-bulk`,
  itemPostingGroupKategoriSearch:  `${CI4}/api/item-posting-group/kategori-search`,
  itemPostingGroupAkunSearch:      `${CI4}/api/item-posting-group/akun-search`,
  itemPostingGroupAuditTrail:      `${CI4}/api/item-posting-group/audit-trail`,
  itemPostingGroupRevenueDiscountGrid:   `${CI4}/api/item-posting-group/revenue-discount-grid`,
  itemPostingGroupRevenueDiscountSave:   `${CI4}/api/item-posting-group/revenue-discount-save`,
  itemPostingGroupRevenueDiscountDelete: `${CI4}/api/item-posting-group/revenue-discount-delete`,
  itemPostingGroupItemSearch:            `${CI4}/api/item-posting-group/item-search`,
  itemPostingGroupKategoriPickerSearch:  `${CI4}/api/item-posting-group/kategori-picker-search`,
  itemPostingGroupCustomerSearch:        `${CI4}/api/item-posting-group/customer-search`,

  // ── Bank Transfer (pindah dana antar rekening sendiri) ───────────────────
  bankTransferList:          `${CI4}/api/bank-transfer/list`,
  bankTransferSave:          `${CI4}/api/bank-transfer/save`,
  bankTransferPost:          `${CI4}/api/bank-transfer/post`,
  bankTransferReverse:       `${CI4}/api/bank-transfer/reverse`,
  bankTransferDelete:        `${CI4}/api/bank-transfer/delete`,
  bankTransferAuditTrail:    `${CI4}/api/bank-transfer/audit-trail`,

  // ── Vendor Payment Journal (AX: AP → Journals → Payment journal) ─────────
  vendorPaymentList:         `${CI4}/api/vendor-payment/list`,
  vendorPaymentDetail:       `${CI4}/api/vendor-payment/detail`,
  vendorPaymentJournalNames: `${CI4}/api/vendor-payment/journal-names`,
  vendorPaymentAkunSearch:   `${CI4}/api/vendor-payment/akun-search`,
  vendorPaymentOpenInvoices: `${CI4}/api/vendor-payment/open-invoices`,
  vendorPaymentOpenReceivables: `${CI4}/api/vendor-payment/open-receivables`,
  vendorPaymentOpenPrepayments: `${CI4}/api/vendor-payment/open-prepayments`,
  vendorPaymentPaymentMethods: `${CI4}/api/vendor-payment/payment-methods`,
  vendorPaymentSave:         `${CI4}/api/vendor-payment/save`,
  vendorPaymentValidate:     `${CI4}/api/vendor-payment/validate`,
  vendorPaymentPost:         `${CI4}/api/vendor-payment/post`,
  vendorPaymentReverse:      `${CI4}/api/vendor-payment/reverse`,
  vendorPaymentReclassLine:  `${CI4}/api/vendor-payment/reclass-line`,
  vendorPaymentDelete:       `${CI4}/api/vendor-payment/delete`,
  vendorPaymentAuditTrail:   `${CI4}/api/vendor-payment/audit-trail`,
  vendorPaymentImportLines:       `${CI4}/api/vendor-payment/import-lines`,
  vendorPaymentImportLinesSample: `${CI4}/api/vendor-payment/import-lines-sample`,

  // ── Customer Payment Journal (AR mirror dari Vendor Payment Journal) ─────
  customerPaymentList:         `${CI4}/api/customer-payment/list`,
  customerPaymentDetail:       `${CI4}/api/customer-payment/detail`,
  customerPaymentJournalNames: `${CI4}/api/customer-payment/journal-names`,
  customerPaymentAkunSearch:   `${CI4}/api/customer-payment/akun-search`,
  customerPaymentOpenReceivables: `${CI4}/api/customer-payment/open-receivables`,
  customerPaymentPaymentMethods: `${CI4}/api/customer-payment/payment-methods`,
  customerPaymentSave:         `${CI4}/api/customer-payment/save`,
  customerPaymentValidate:     `${CI4}/api/customer-payment/validate`,
  customerPaymentPost:         `${CI4}/api/customer-payment/post`,
  customerPaymentReverse:      `${CI4}/api/customer-payment/reverse`,
  customerPaymentReclassLine:  `${CI4}/api/customer-payment/reclass-line`,
  customerPaymentDelete:       `${CI4}/api/customer-payment/delete`,
  customerPaymentAuditTrail:   `${CI4}/api/customer-payment/audit-trail`,
  customerPaymentImportLines:       `${CI4}/api/customer-payment/import-lines`,
  customerPaymentImportLinesSample: `${CI4}/api/customer-payment/import-lines-sample`,

  // ── General Journal (jurnal manual Dr/Cr bebas, Ledger/Bank saja) ────────
  generalJournalList:         `${CI4}/api/general-journal/list`,
  generalJournalDetail:       `${CI4}/api/general-journal/detail`,
  generalJournalJournalNames: `${CI4}/api/general-journal/journal-names`,
  generalJournalAkunSearch:   `${CI4}/api/general-journal/akun-search`,
  generalJournalSave:         `${CI4}/api/general-journal/save`,
  generalJournalValidate:     `${CI4}/api/general-journal/validate`,
  generalJournalPost:         `${CI4}/api/general-journal/post`,
  generalJournalReverse:      `${CI4}/api/general-journal/reverse`,
  generalJournalReclassLine:  `${CI4}/api/general-journal/reclass-line`,
  generalJournalDelete:       `${CI4}/api/general-journal/delete`,
  generalJournalAuditTrail:   `${CI4}/api/general-journal/audit-trail`,
  generalJournalImportLines:       `${CI4}/api/general-journal/import-lines`,
  generalJournalImportLinesSample: `${CI4}/api/general-journal/import-lines-sample`,

  // ── Deposit Slip (setoran ke bank, multi-baris tunai/cek/transfer) ───────
  depositSlipList:           `${CI4}/api/deposit-slip/list`,
  depositSlipDetail:         `${CI4}/api/deposit-slip/detail`,
  depositSlipSave:           `${CI4}/api/deposit-slip/save`,
  depositSlipPost:           `${CI4}/api/deposit-slip/post`,
  depositSlipReverse:        `${CI4}/api/deposit-slip/reverse`,
  depositSlipDelete:         `${CI4}/api/deposit-slip/delete`,
  depositSlipAuditTrail:     `${CI4}/api/deposit-slip/audit-trail`,

  // ── Cheque Management (buku cek + lembar cek) ────────────────────────────
  chequeBookList:            `${CI4}/api/cheque/book-list`,
  chequeBookSave:            `${CI4}/api/cheque/book-save`,
  chequeBookDelete:          `${CI4}/api/cheque/book-delete`,
  chequeList:                `${CI4}/api/cheque/list`,
  chequeIssue:               `${CI4}/api/cheque/issue`,
  chequeClear:               `${CI4}/api/cheque/clear`,
  chequeVoid:                `${CI4}/api/cheque/void`,
  chequeStopPayment:         `${CI4}/api/cheque/stop-payment`,
  chequeOutstanding:         `${CI4}/api/cheque/outstanding`,
  chequeAuditTrail:          `${CI4}/api/cheque/audit-trail`,

  // ── Bank Account Ledger (tab Transactions & Balance — sumber buku_besar) ─
  bankAccountLedgerTransactions: `${CI4}/api/bank-account-ledger/transactions`,
  bankAccountLedgerBalance:      `${CI4}/api/bank-account-ledger/balance`,

  // ── Bank Reconciliation (ala AX/D365) ────────────────────────────────────
  bankReconciliationList:       `${CI4}/api/bank-reconciliation/list`,
  bankReconciliationWorksheet:  `${CI4}/api/bank-reconciliation/worksheet`,
  bankReconciliationSaveDraft:  `${CI4}/api/bank-reconciliation/save-draft`,
  bankReconciliationComplete:   `${CI4}/api/bank-reconciliation/complete`,
  bankReconciliationDelete:     `${CI4}/api/bank-reconciliation/delete`,
  bankReconciliationReverse:          `${CI4}/api/bank-reconciliation/reverse`,
  bankReconciliationReport:           `${CI4}/api/bank-reconciliation/report`,
  bankReconciliationAdjustmentList:   `${CI4}/api/bank-reconciliation/adjustment-list`,
  bankReconciliationAdjustmentAdd:    `${CI4}/api/bank-reconciliation/adjustment-add`,
  bankReconciliationAdjustmentDelete: `${CI4}/api/bank-reconciliation/adjustment-delete`,

  // ── Bank Overview (landing page Finance — D5 saldo semua rekening, D6 aging cek, D3 forecast) ─
  bankOverviewSummary:  `${CI4}/api/bank-overview/summary`,
  bankOverviewAging:    `${CI4}/api/bank-overview/aging`,
  bankOverviewForecast: `${CI4}/api/bank-overview/forecast`,

  // ── Period Lock (kunci periode akuntansi — tahap 1: modul Bank + 9 controller GL) ─
  periodLockList:       `${CI4}/api/period-lock/list`,
  periodLockClose:      `${CI4}/api/period-lock/close`,
  periodLockReopen:     `${CI4}/api/period-lock/reopen`,
  periodLockAuditTrail: `${CI4}/api/period-lock/audit-trail`,

  // ── Bank Statement (import CSV + auto-match ala AX) ──────────────────────
  bankStatementList:        `${CI4}/api/bank-statement/list`,
  bankStatementImport:      `${CI4}/api/bank-statement/import`,
  bankStatementLines:       `${CI4}/api/bank-statement/lines`,
  bankStatementDelete:      `${CI4}/api/bank-statement/delete`,
  bankStatementAutoMatch:   `${CI4}/api/bank-statement/auto-match`,
  bankStatementMatchManual: `${CI4}/api/bank-statement/match-manual`,
  bankStatementUnmatch:     `${CI4}/api/bank-statement/unmatch`,

  // ── POS payment lookups ──────────────────────────────────────────────────
  posPaymentMethods:         `${CI4}/api/pos/payment-methods`,
  posReceipt:                `${CI4}/api/pos/receipt`,
  posTransaction360:         `${CI4}/api/pos/transaction-360`,
  posRetur:                  `${CI4}/api/pos/retur`,
  posExchangeSearch:         `${CI4}/api/pos/exchange-search`,
  posExchangeLines:          `${CI4}/api/pos/exchange-lines`,

  // ── Order Beli / Purchase Order (CI4) ───────────────────────────────────
  orderBeliList:             `${CI4}/api/order-beli/list`,
  orderBeliDetail:           `${CI4}/api/order-beli/detail`,
  creditNoteReceiptCreate:   `${CI4}/api/credit-note-receipt/create`,
  creditNoteReceiptCancel:   `${CI4}/api/credit-note-receipt/cancel`,
  orderBeliPrintData:        `${CI4}/api/order-beli/print-data`,
  orderBeliCreate:           `${CI4}/api/order-beli/create`,
  orderBeliUpdate:           `${CI4}/api/order-beli/update`,
  orderBeliUpdateStatus:     `${CI4}/api/order-beli/update-status`,
  orderBeliCancel:           `${CI4}/api/order-beli/cancel`,
  orderBeliCloseLine:        `${CI4}/api/order-beli/close-line`,
  orderBeliDelete:           `${CI4}/api/order-beli/delete`,
  orderBeliSupplierDropdown: `${CI4}/api/order-beli/supplier-dropdown`,
  orderBeliProdukSearch:     `${CI4}/api/order-beli/produk-search`,
  orderBeliProdukPrice:      `${CI4}/api/order-beli/produk-price`,
  orderBeliPpnSetting:       `${CI4}/api/order-beli/ppn-setting`,
  orderBeliAuditTrail:       `${CI4}/api/order-beli/audit-trail`,

  // ── Purchase Invoice / Vendor Invoice (CI4) ─────────────────────────────
  purchaseInvoiceList:         `${CI4}/api/purchase-invoice/list`,
  purchaseInvoiceDetail:       `${CI4}/api/purchase-invoice/detail`,
  purchaseInvoiceAccounting:   `${CI4}/api/purchase-invoice/accounting`,
  purchaseInvoiceSettlements:  `${CI4}/api/purchase-invoice/settlements`,
  purchaseInvoiceReceiptLines: `${CI4}/api/purchase-invoice/receipt-lines`,
  purchaseInvoiceCreditNoteCandidates: `${CI4}/api/purchase-invoice/credit-note-candidates`,
  purchaseInvoiceVendorTransactions: `${CI4}/api/purchase-invoice/vendor-transactions`,
  purchaseInvoiceCreate:       `${CI4}/api/purchase-invoice/create`,
  purchaseInvoiceCreateCreditNoteInvoice: `${CI4}/api/purchase-invoice/create-credit-note-invoice`,
  purchaseInvoiceAuditTrail:   `${CI4}/api/purchase-invoice/audit-trail`,

  // ── POS (Point of Sale — CI4) ────────────────────────────────────────────
  posList:               `${CI4}/api/pos/list`,
  posDetail:             `${CI4}/api/pos/detail`,
  posPoolList:           `${CI4}/api/pos/pool-list`,
  posRekamMedisSearch:   `${CI4}/api/pos/rekam-medis-search`,
  posRekamMedisDetail:   `${CI4}/api/pos/rekam-medis-detail`,
  posProdukSearch:       `${CI4}/api/pos/produk-search`,
  posPaketSearch:        `${CI4}/api/pos/paket-search`,
  posTreatmentSearch:    `${CI4}/api/pos/treatment-search`,
  posCustomerSearch:     `${CI4}/api/pos/customer-search`,
  posUsersDropdown:      `${CI4}/api/pos/users-dropdown`,
  posGiftVoucher:        `${CI4}/api/pos/gift-voucher`,
  posGiftVoucherList:       `${CI4}/api/pos/gift-voucher-list`,
  posGiftVoucherHistory:    `${CI4}/api/pos/gift-voucher-history`,
  posGiftVoucherLookup:     `${CI4}/api/pos/gift-voucher-lookup`,
  posGiftVoucherGenerateNo: `${CI4}/api/pos/gift-voucher-generate-no`,
  posGiftVoucherReconcile:  `${CI4}/api/pos/gift-voucher-reconcile`,
  posGiftVoucherVoid:       `${CI4}/api/pos/gift-voucher-void`,
  posKwitansi:              `${CI4}/api/pos/kwitansi`,
  posVoucherDiskon:      `${CI4}/api/pos/voucher-diskon`,
  posProductionOrderCreate: `${CI4}/api/pos/production-order-create`,
  posProductionOrderDetail: `${CI4}/api/pos/production-order-detail`,
  posProductionOrderStatus: `${CI4}/api/pos/production-order-status`,
  posSave:               `${CI4}/api/pos/save`,
  posPost:               `${CI4}/api/pos/post`,
  posCancel:             `${CI4}/api/pos/cancel`,

  // ── POS Device / Register / Terminal + Shift & Z-Report (CI4) ────────────
  posDeviceList:          `${CI4}/api/pos-device/list`,
  posDeviceSave:          `${CI4}/api/pos-device/save`,
  posDeviceDelete:        `${CI4}/api/pos-device/delete`,
  posDeviceUserList:      `${CI4}/api/pos-device/user-list`,
  posDeviceUserAvailable: `${CI4}/api/pos-device/user-available`,
  posDeviceAssignUser:    `${CI4}/api/pos-device/assign-user`,
  posDeviceRemoveUser:    `${CI4}/api/pos-device/remove-user`,
  posDeviceMyAccess:      `${CI4}/api/pos-device/my-access`,
  posShiftOpen:           `${CI4}/api/pos-device/shift-open`,
  posShiftClose:          `${CI4}/api/pos-device/shift-close`,
  posShiftSummary:        `${CI4}/api/pos-device/shift-summary`,
  posShiftList:           `${CI4}/api/pos-device/shift-list`,
  posShiftZReport:        `${CI4}/api/pos-device/z-report`,
  posDeviceAuditTrail:    `${CI4}/api/pos-device/audit-trail`,

  // ── Surat Pesanan / Order Mutasi (CI4) ───────────────────────────────────
  suratPesananList:         `${CI4}/api/surat-pesanan/list`,
  suratPesananDetail:       `${CI4}/api/surat-pesanan/detail`,
  suratPesananCreate:       `${CI4}/api/surat-pesanan/create`,
  suratPesananUpdate:       `${CI4}/api/surat-pesanan/update`,
  suratPesananUpdateStatus: `${CI4}/api/surat-pesanan/update-status`,
  suratPesananDelete:       `${CI4}/api/surat-pesanan/delete`,
  suratPesananProdukSearch:  `${CI4}/api/surat-pesanan/produk-search`,
  suratPesananApprovalLog:   `${CI4}/api/surat-pesanan/approval-log`,
  suratPesananAuditTrail:    `${CI4}/api/surat-pesanan/audit-trail`,
  suratPesananAttachmentList:   `${CI4}/api/surat-pesanan/attachment-list`,
  suratPesananAttachmentUpload: `${CI4}/api/surat-pesanan/attachment-upload`,
  suratPesananAttachmentDelete: `${CI4}/api/surat-pesanan/attachment-delete`,
  suratPesananAttachmentServe:  `${CI4}/api/surat-pesanan/attachment-serve`,

  // ── Penerimaan Barang (CI4) ──────────────────────────────────────────────
  pbList:              `${CI4}/api/penerimaan-barang/list`,
  pbDetail:            `${CI4}/api/penerimaan-barang/detail`,
  pbAccounting:        `${CI4}/api/penerimaan-barang/accounting`,
  pbCreate:            `${CI4}/api/penerimaan-barang/create`,
  pbCancel:            `${CI4}/api/penerimaan-barang/cancel`,
  pbCorrect:           `${CI4}/api/penerimaan-barang/correct`,
  pbDelete:            `${CI4}/api/penerimaan-barang/delete`,
  pbSupplierDropdown:  `${CI4}/api/penerimaan-barang/supplier-dropdown`,
  pbOrderDropdown:     `${CI4}/api/penerimaan-barang/order-dropdown`,
  pbGudangDropdown:    `${CI4}/api/penerimaan-barang/gudang-dropdown`,
  pbProdukSearch:      `${CI4}/api/penerimaan-barang/produk-search`,
  pbSatuanDropdown:    `${CI4}/api/penerimaan-barang/satuan-dropdown`,
  pbOrderItems:        `${CI4}/api/penerimaan-barang/order-items`,
  pbAuditTrail:        `${CI4}/api/penerimaan-barang/audit-trail`,

  // ── Jurnal Harian (CI4) ─────────────────────────────────────────────────
  trialBalanceList:   `${CI4}/api/trial-balance/list`,
  trialBalanceDetail: `${CI4}/api/trial-balance/detail`,
  vendorAgingReportList: `${CI4}/api/vendor-aging-report/list`,

  // ── Vendor Transaction Report (read-only, ledger AP lintas vendor) ───────
  vendorTrxReportList:      `${CI4}/api/vendor-transaction-report/list`,
  vendorTrxReportExport:    `${CI4}/api/vendor-transaction-report/export`,
  vendorTrxReportPrintData: `${CI4}/api/vendor-transaction-report/print-data`,

  // ── Purchase Report (read-only, baris penerimaan barang per item) ────────
  purchaseReportList:      `${CI4}/api/purchase-report/list`,
  purchaseReportExport:    `${CI4}/api/purchase-report/export`,
  purchaseReportPrintData: `${CI4}/api/purchase-report/print-data`,

  // ── Category Sales Report (read-only, rekap Category -> Group) ───────────
  categorySalesReportList:   `${CI4}/api/category-sales-report/list`,
  categorySalesReportExport: `${CI4}/api/category-sales-report/export`,

  npList:           `${CI4}/api/jurnal-harian/list`,
  npDetail:         `${CI4}/api/jurnal-harian/detail`,
  npJenisDropdown:  `${CI4}/api/jurnal-harian/jenis-dropdown`,

  // ── Ledger Transaction List (read-only, buku_besar group by Main Account) ─
  ledgerTrxReportList:         `${CI4}/api/ledger-transaction-report/list`,
  ledgerTrxReportAkunDropdown: `${CI4}/api/ledger-transaction-report/akun-dropdown`,

  // ── Picking List (CI4) ───────────────────────────────────────────────────
  pickingListList:            `${CI4}/api/picking-list/list`,
  pickingListDetail:          `${CI4}/api/picking-list/detail`,
  pickingListAuditTrail:      `${CI4}/api/picking-list/audit-trail`,
  pickingListAccounting:      `${CI4}/api/picking-list/accounting`,
  pickingListUpdateJumlah:    `${CI4}/api/picking-list/update-jumlah`,
  pickingListUpdateGudang:    `${CI4}/api/picking-list/update-gudang`,
  pickingListUpdateAlternatif:`${CI4}/api/picking-list/update-alternatif`,
  pickingListGudangDropdown:  `${CI4}/api/picking-list/gudang-dropdown`,
  pickingListProdukSearch:    `${CI4}/api/picking-list/produk-search`,
  pickingListUpdateHeader:    `${CI4}/api/picking-list/update-header`,
  pickingListValidate:        `${CI4}/api/picking-list/validate`,
  pickingListApprove:         `${CI4}/api/picking-list/approve`,
  pickingListReject:          `${CI4}/api/picking-list/reject`,
  pickingListReverse:         `${CI4}/api/picking-list/reverse`,
  pickingListAttachmentList:  `${CI4}/api/picking-list/attachment-list`,
  pickingListAttachmentUpload:`${CI4}/api/picking-list/attachment-upload`,
  pickingListAttachmentDelete:`${CI4}/api/picking-list/attachment-delete`,
  pickingListPrintData:       `${CI4}/api/picking-list/print-data`,
  pickingListExport:          `${CI4}/api/picking-list/export`,
  pickingListSaveLines:       `${CI4}/api/picking-list/save-lines`,
  pickingListBatal:           `${CI4}/api/picking-list/batal`,
  pickingListPost:            `${CI4}/api/picking-list/post`,

  // ── Private User Group (CI4) ─────────────────────────────────────────────
  pugList:         `${CI4}/api/private-user-group/list`,
  pugMembers:      `${CI4}/api/private-user-group/members`,
  pugUserSearch:   `${CI4}/api/private-user-group/user-search`,
  pugSaveGroup:    `${CI4}/api/private-user-group/save-group`,
  pugDeleteGroup:  `${CI4}/api/private-user-group/delete-group`,
  pugAddMember:    `${CI4}/api/private-user-group/add-member`,
  pugRemoveMember: `${CI4}/api/private-user-group/remove-member`,
  pugAuditTrail:   `${CI4}/api/private-user-group/audit-trail`,

  // ── Daftar Harga (CI4) ───────────────────────────────────────────────────
  daftarHargaList: `${CI4}/api/daftar-harga/list`,

  // ── Sync Live → Dummy (service NestJS, hanya jalan di server) ────────────
  syncLiveToDummy: `${SYNC}/sync-live-to-dummy/sync`,

  // ── Misc (CI3) ───────────────────────────────────────────────────────────
  releasedProductList: `${OLD}/index.php?c=c_rproduct&m=product_list`,
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  // Do not set Content-Type when body is FormData — browser sets it with boundary automatically
  const defaultHeaders: Record<string, string> = options.body instanceof FormData
    ? {}
    : { 'Content-Type': 'application/x-www-form-urlencoded' }
  const res = await fetch(url, {
    credentials: 'include',
    headers: { ...defaultHeaders, ...options.headers },
    ...options,
  })

  if (!res.ok) {
    try {
      const body = await res.json() as Record<string, unknown>
      const msg = (body.msg ?? body.message ?? body.error ?? `HTTP ${res.status}`) as string
      throw new Error(String(msg))
    } catch (e) {
      if (e instanceof Error && !e.message.startsWith('HTTP')) throw e
      throw new Error(`HTTP ${res.status}`)
    }
  }
  return res.json() as Promise<T>
}

export function clientDatetime(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function toFormBody(data: Record<string, string>): string {
  return Object.entries(data)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
}
