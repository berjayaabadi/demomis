import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AuthProvider } from '@/context/AuthContext'
import { MenuProvider } from '@/context/MenuContext'
import { PermissionProvider } from '@/context/PermissionContext'
import { ShortcutProvider } from '@/context/ShortcutContext'
import ProtectedRoute from '@/router/ProtectedRoute'
import RequirePerm from '@/router/RequirePerm'
import SmartRedirect from '@/router/SmartRedirect'
import AppLayout from '@/components/layout/AppLayout'
import LoginPage from '@/pages/LoginPage'
import DashboardPage from '@/pages/DashboardPage'
import CustomersPage from '@/pages/contacts/CustomersPage'
import CustomerTransactionsPage from '@/pages/contacts/CustomerTransactionsPage'
import ScheduleBoardPage from '@/pages/appointment/ScheduleBoardPage'
import ResourceSchedulingPage from '@/pages/resources/ResourceSchedulingPage'
import AllResourcesPage from '@/pages/resources/AllResourcesPage'
import ScheduleOverviewPage from '@/pages/resources/ScheduleOverviewPage'
import ReleasedProductPage from '@/pages/klinik/ReleasedProductPage'
import CourtesyCallPage from '@/pages/followup/CourtesyCallPage'
import FollowUpLeadsPage from '@/pages/followup/FollowUpLeadsPage'
import EventsPage from '@/pages/marketing/EventsPage'
import EventCalendarPage from '@/pages/marketing/EventCalendarPage'
import UserGroupsPage from '@/pages/resources/UserGroupsPage'
import PrivateUserGroupPage from '@/pages/resources/PrivateUserGroupPage'
import AllLeadsPage from '@/pages/marketing/AllLeadsPage'
import ResourceShowcasePage from '@/pages/resources/ResourceShowcasePage'
import AppointmentListPage from '@/pages/appointment/AppointmentListPage'
import TindakanPage from '@/pages/klinik/TindakanPage'
import GudangPage from '@/pages/inventory/GudangPage'
import OnHandPage from '@/pages/inventory/OnHandPage'
import InventoryAvgCostPage from '@/pages/inventory/InventoryAvgCostPage'
import CostLayerPage from '@/pages/inventory/CostLayerPage'
import AvgCostLedgerPage from '@/pages/inventory/AvgCostLedgerPage'
import InventoryClosingPeriodPage from '@/pages/inventory/InventoryClosingPeriodPage'
import MovementPage from '@/pages/inventory/MovementPage'
import CountingPage from '@/pages/inventory/CountingPage'
import CountingDetailPage from '@/pages/inventory/CountingDetailPage'
import CountingHistoryPage from '@/pages/inventory/CountingHistoryPage'
import MovementDetailPage from '@/pages/inventory/MovementDetailPage'
import TransferPage from '@/pages/inventory/TransferPage'
import TransferDetailPage from '@/pages/inventory/TransferDetailPage'
import BillOfMaterialsPage from '@/pages/inventory/BillOfMaterialsPage'
import BomJournalPage from '@/pages/inventory/BomJournalPage'
import BomRecipePage from '@/pages/inventory/BomRecipePage'
import InventoryJournalNamesPage from '@/pages/inventory/InventoryJournalNamesPage'
import UnitConversionPage from '@/pages/inventory/UnitConversionPage'
import SuratPesananPage from '@/pages/inventory/SuratPesananPage'
import OrderBeliPage from '@/pages/inventory/OrderBeliPage'
import PenerimaanBarangPage from '@/pages/inventory/PenerimaanBarangPage'
import PickingListPage from '@/pages/inventory/PickingListPage'
import MutasiProdukPage from '@/pages/inventory/MutasiProdukPage'
import InventoryTransactionPage from '@/pages/inventory/InventoryTransactionPage'
import BomMaterialConsumptionReportPage from '@/pages/inventory/BomMaterialConsumptionReportPage'
import NegativeStockPage from '@/pages/inventory/NegativeStockPage'
import InventoryValuationPage from '@/pages/inventory/InventoryValuationPage'
import InventoryDetailPage from '@/pages/inventory/InventoryDetailPage'
import PosPage from '@/pages/pos/PosPage'
import AllTransactionPage from '@/pages/pos/AllTransactionPage'
import RekapPenjualanPage from '@/pages/pos/RekapPenjualanPage'
import DetailPenjualanPage from '@/pages/pos/DetailPenjualanPage'
import NetSalesPage from '@/pages/pos/NetSalesPage'
import AllGiftCardPage from '@/pages/pos/AllGiftCardPage'
import ShiftPage from '@/pages/pos/ShiftPage'
import PerawatanPage from '@/pages/klinik/PerawatanPage'
import ProdukPage from '@/pages/klinik/ProdukPage'
import ProdukGroupPage from '@/pages/klinik/ProdukGroupPage'
import PaketPage from '@/pages/klinik/PaketPage'
import KategoriPage from '@/pages/klinik/KategoriPage'
import KepemilikanPaketPage from '@/pages/klinik/KepemilikanPaketPage'
import JenisPage from '@/pages/klinik/JenisPage'
import DaftarHargaPage from '@/pages/klinik/DaftarHargaPage'
import VendorsPage from '@/pages/vendors/VendorsPage'
import VendorTransactionsPage from '@/pages/vendors/VendorTransactionsPage'
import JurnalHarianPage from '@/pages/accounting/JurnalHarianPage'
import TrialBalancePage from '@/pages/accounting/TrialBalancePage'
import VendorAgingReportPage from '@/pages/accounting/VendorAgingReportPage'
import VendorTransactionReportPage from '@/pages/accounting/VendorTransactionReportPage'
import PurchaseReportPage from '@/pages/accounting/PurchaseReportPage'
import CategorySalesReportPage from '@/pages/accounting/CategorySalesReportPage'
import LedgerTransactionListPage from '@/pages/accounting/LedgerTransactionListPage'
import MainAccountPage from '@/pages/accounting/MainAccountPage'
import JournalNamePage from '@/pages/accounting/JournalNamePage'
import PaymentMethodPage from '@/pages/finance/PaymentMethodPage'
import PaymentVendorPage from '@/pages/finance/PaymentVendorPage'
import BankAccountsPage from '@/pages/finance/BankAccountsPage'
import BankAccountDetailPage from '@/pages/finance/BankAccountDetailPage'
import BankOverviewPage from '@/pages/finance/BankOverviewPage'
import PeriodLockPage from '@/pages/finance/PeriodLockPage'
import BankTransferPage from '@/pages/finance/BankTransferPage'
import VendorPaymentPage from '@/pages/finance/VendorPaymentPage'
import CustomerPaymentPage from '@/pages/finance/CustomerPaymentPage'
import GeneralJournalPage from '@/pages/finance/GeneralJournalPage'
import DepositSlipPage from '@/pages/finance/DepositSlipPage'
import ChequePage from '@/pages/finance/ChequePage'
import AllDiskonPage from '@/pages/finance/AllDiskonPage'
import DiskonGroupPage from '@/pages/finance/DiskonGroupPage'
import TradeAgreementPage from '@/pages/finance/TradeAgreementPage'
import VouchersPage from '@/pages/finance/VouchersPage'
import TargetPage from '@/pages/finance/TargetPage'
import ApplicationSettingsPage from '@/pages/settings/ApplicationSettingsPage'
import CabangPage from '@/pages/preferences/CabangPage'
import ItemPostingGroupPage from '@/pages/preferences/ItemPostingGroupPage'
import PostingPage from '@/pages/preferences/PostingPage'
import AboutPage from '@/pages/AboutPage'

// NOTE: <Toaster /> is intentionally mounted in main.tsx (outside #root),
// because #root > * applies `transform: scale(0.8)` which creates a new
// containing block for position:fixed — that traps sonner toasts inside
// the scaled subtree and they end up invisible/clipped.

// Vite injects BASE_URL from vite.config `base` ('/newmis/' in prod, '/' in dev).
// React Router needs it WITHOUT the trailing slash as its basename so all routes
// are scoped under /newmis (otherwise navigation drops the subdirectory prefix).
const ROUTER_BASENAME = import.meta.env.BASE_URL.replace(/\/$/, '')

function App() {
  return (
    <BrowserRouter basename={ROUTER_BASENAME}>
      <AuthProvider>
        <PermissionProvider>
        <MenuProvider>
        <ShortcutProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          {/* Full-screen schedule board — no sidebar / no header */}
          <Route
            path="/appointment/schedule/full"
            element={
              <ProtectedRoute>
                <RequirePerm path="/appointment/schedule"><ScheduleBoardPage fullscreen /></RequirePerm>
              </ProtectedRoute>
            }
          />

          {/* Full-screen POS — no sidebar / no header */}
          <Route
            path="/pos/full"
            element={
              <ProtectedRoute>
                <RequirePerm path="/pos"><PosPage fullscreen /></RequirePerm>
              </ProtectedRoute>
            }
          />

          {/* Semua halaman dalam layout sidebar+header */}
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<SmartRedirect />} />
            <Route path="dashboard" element={<RequirePerm><DashboardPage /></RequirePerm>} />
            <Route path="contacts/customers" element={<RequirePerm><CustomersPage /></RequirePerm>} />
            <Route path="contacts/customers/transactions" element={<RequirePerm><CustomerTransactionsPage /></RequirePerm>} />
            <Route path="appointment/schedule" element={<RequirePerm><ScheduleBoardPage /></RequirePerm>} />
            <Route path="resources/all" element={<RequirePerm><AllResourcesPage /></RequirePerm>} />
            <Route path="klinik/released-product" element={<RequirePerm><ReleasedProductPage /></RequirePerm>} />
            <Route path="klinik/tindakan" element={<RequirePerm><TindakanPage /></RequirePerm>} />
            <Route path="followup/courtesy" element={<RequirePerm><CourtesyCallPage /></RequirePerm>} />
            <Route path="followup/leads" element={<RequirePerm><FollowUpLeadsPage /></RequirePerm>} />
            <Route path="resources/scheduling" element={<RequirePerm><ResourceSchedulingPage /></RequirePerm>} />
            <Route path="resources/resource-overview" element={<RequirePerm><ScheduleOverviewPage /></RequirePerm>} />
            <Route path="resources/showcase" element={<RequirePerm><ResourceShowcasePage /></RequirePerm>} />
            <Route path="appointment/list" element={<RequirePerm><AppointmentListPage /></RequirePerm>} />
            <Route path="marketing/events" element={<RequirePerm><EventsPage /></RequirePerm>} />
            <Route path="marketing/event-calendar" element={<RequirePerm><EventCalendarPage /></RequirePerm>} />
            <Route path="resources/usergroups" element={<RequirePerm><UserGroupsPage /></RequirePerm>} />
            <Route path="resources/private-user-group" element={<RequirePerm><PrivateUserGroupPage /></RequirePerm>} />
            <Route path="marketing/leads" element={<RequirePerm><AllLeadsPage /></RequirePerm>} />
            <Route path="inventory/gudang" element={<RequirePerm><GudangPage /></RequirePerm>} />
            <Route path="inventory/on-hand" element={<RequirePerm><OnHandPage /></RequirePerm>} />
            <Route path="inventory/avg-cost" element={<RequirePerm><InventoryAvgCostPage /></RequirePerm>} />
            <Route path="inventory/cost-layer" element={<RequirePerm><CostLayerPage /></RequirePerm>} />
            <Route path="inventory/avg-cost-ledger" element={<RequirePerm><AvgCostLedgerPage /></RequirePerm>} />
            <Route path="inventory/closing-period" element={<RequirePerm><InventoryClosingPeriodPage /></RequirePerm>} />
            <Route path="inventory/movement" element={<RequirePerm><MovementPage /></RequirePerm>} />
            {/* Detail dokumen Movement — hak akses ikut menu induknya
                (/inventory/movement), sama seperti detail Transfer di bawah. */}
            <Route path="inventory/movement/detail" element={<RequirePerm path="/inventory/movement"><MovementDetailPage /></RequirePerm>} />
            <Route path="inventory/counting" element={<RequirePerm><CountingPage /></RequirePerm>} />
            {/* Detail/isi hasil hitung Counting — hak akses ikut menu induknya
                (/inventory/counting), sama seperti detail Movement/Transfer. */}
            <Route path="inventory/counting/detail" element={<RequirePerm path="/inventory/counting"><CountingDetailPage /></RequirePerm>} />
            {/* Riwayat opname per gudang — hak akses ikut menu induknya (/inventory/counting). */}
            <Route path="inventory/counting/history" element={<RequirePerm path="/inventory/counting"><CountingHistoryPage /></RequirePerm>} />
            <Route path="inventory/transfer" element={<RequirePerm><TransferPage /></RequirePerm>} />
            {/* Detail dokumen Transfer — hak akses ikut menu induknya
                (/inventory/transfer), sebab halaman ini tidak punya entri menu
                sendiri & lookupPriv() tidak melakukan fallback per-prefix. */}
            <Route path="inventory/transfer/detail" element={<RequirePerm path="/inventory/transfer"><TransferDetailPage /></RequirePerm>} />
            <Route path="inventory/bill-of-materials" element={<RequirePerm><BillOfMaterialsPage /></RequirePerm>} />
            <Route path="inventory/bom-journal" element={<RequirePerm><BomJournalPage /></RequirePerm>} />
            <Route path="inventory/bom-recipe" element={<RequirePerm><BomRecipePage /></RequirePerm>} />
            <Route path="inventory/journal-names" element={<RequirePerm><InventoryJournalNamesPage /></RequirePerm>} />
            <Route path="inventory/unit-conversion" element={<RequirePerm><UnitConversionPage /></RequirePerm>} />
            <Route path="inventory/surat-pesanan" element={<RequirePerm><SuratPesananPage /></RequirePerm>} />
            <Route path="inventory/order-beli" element={<RequirePerm><OrderBeliPage /></RequirePerm>} />
            <Route path="inventory/penerimaan-barang" element={<RequirePerm><PenerimaanBarangPage /></RequirePerm>} />
            <Route path="inventory/picking-list" element={<RequirePerm><PickingListPage /></RequirePerm>} />
            <Route path="inventory/mutasi-produk" element={<RequirePerm><MutasiProdukPage /></RequirePerm>} />
            <Route path="inventory/inventory-transaction" element={<RequirePerm><InventoryTransactionPage /></RequirePerm>} />
            <Route path="inventory/bom-material-consumption-report" element={<RequirePerm><BomMaterialConsumptionReportPage /></RequirePerm>} />
            <Route path="inventory/negative-stock" element={<RequirePerm><NegativeStockPage /></RequirePerm>} />
            <Route path="inventory/inventory-valuation" element={<RequirePerm><InventoryValuationPage /></RequirePerm>} />
            <Route path="inventory/detail" element={<RequirePerm><InventoryDetailPage /></RequirePerm>} />
            <Route path="pos" element={<RequirePerm><PosPage /></RequirePerm>} />
            <Route path="settings/application" element={<RequirePerm><ApplicationSettingsPage /></RequirePerm>} />
            <Route path="preferences/cabang" element={<RequirePerm><CabangPage /></RequirePerm>} />
            <Route path="inventory/item-posting-group" element={<RequirePerm><ItemPostingGroupPage /></RequirePerm>} />
            <Route path="inventory/posting" element={<RequirePerm><PostingPage /></RequirePerm>} />
            <Route path="pos/all-transaction" element={<RequirePerm><AllTransactionPage /></RequirePerm>} />
            <Route path="pos/rekap-penjualan" element={<RequirePerm><RekapPenjualanPage /></RequirePerm>} />
            <Route path="pos/detail-penjualan" element={<RequirePerm><DetailPenjualanPage /></RequirePerm>} />
            <Route path="pos/netsales" element={<RequirePerm><NetSalesPage /></RequirePerm>} />
            <Route path="pos/all-gift-card" element={<RequirePerm><AllGiftCardPage /></RequirePerm>} />
            <Route path="pos/shift" element={<RequirePerm><ShiftPage /></RequirePerm>} />
            <Route path="finance/payment-method" element={<RequirePerm><PaymentMethodPage /></RequirePerm>} />
            <Route path="finance/payment-vendor" element={<RequirePerm><PaymentVendorPage /></RequirePerm>} />
            <Route path="finance/bank-overview" element={<RequirePerm><BankOverviewPage /></RequirePerm>} />
            <Route path="finance/period-lock" element={<RequirePerm><PeriodLockPage /></RequirePerm>} />
            <Route path="finance/bank-accounts" element={<RequirePerm><BankAccountsPage /></RequirePerm>} />
            <Route path="finance/bank-accounts/detail" element={<RequirePerm path="/finance/bank-accounts"><BankAccountDetailPage /></RequirePerm>} />
            <Route path="finance/bank-transfer" element={<RequirePerm><BankTransferPage /></RequirePerm>} />
            <Route path="finance/vendor-payment" element={<RequirePerm><VendorPaymentPage /></RequirePerm>} />
            <Route path="finance/customer-payment" element={<RequirePerm><CustomerPaymentPage /></RequirePerm>} />
            <Route path="finance/general-journal" element={<RequirePerm><GeneralJournalPage /></RequirePerm>} />
            <Route path="finance/deposit-slip" element={<RequirePerm><DepositSlipPage /></RequirePerm>} />
            <Route path="finance/cheque" element={<RequirePerm><ChequePage /></RequirePerm>} />
            <Route path="finance/all-diskon" element={<RequirePerm><AllDiskonPage /></RequirePerm>} />
            <Route path="finance/diskon-group" element={<RequirePerm><DiskonGroupPage /></RequirePerm>} />
            <Route path="finance/trade-agreement" element={<RequirePerm><TradeAgreementPage /></RequirePerm>} />
            <Route path="finance/vouchers" element={<RequirePerm><VouchersPage /></RequirePerm>} />
            <Route path="finance/target" element={<RequirePerm><TargetPage /></RequirePerm>} />
            <Route path="klinik/perawatan" element={<RequirePerm><PerawatanPage /></RequirePerm>} />
            <Route path="klinik/produk" element={<RequirePerm><ProdukPage /></RequirePerm>} />
            <Route path="klinik/produk-group" element={<RequirePerm><ProdukGroupPage /></RequirePerm>} />
            <Route path="klinik/paket" element={<RequirePerm><PaketPage /></RequirePerm>} />
            <Route path="klinik/kategori" element={<RequirePerm><KategoriPage /></RequirePerm>} />
            <Route path="klinik/kepemilikan-paket" element={<RequirePerm><KepemilikanPaketPage /></RequirePerm>} />
            <Route path="klinik/daftar-harga" element={<RequirePerm><DaftarHargaPage /></RequirePerm>} />
            <Route path="klinik/group2" element={<RequirePerm><JenisPage /></RequirePerm>} />
            <Route path="vendors" element={<RequirePerm><VendorsPage /></RequirePerm>} />
            <Route path="vendors/transactions" element={<RequirePerm><VendorTransactionsPage /></RequirePerm>} />
            <Route path="accounting/jurnal-harian" element={<RequirePerm><JurnalHarianPage /></RequirePerm>} />
            <Route path="accounting/trial-balance" element={<RequirePerm><TrialBalancePage /></RequirePerm>} />
            <Route path="accounting/ledger-transaction-list" element={<RequirePerm><LedgerTransactionListPage /></RequirePerm>} />
            <Route path="accounting/vendor-aging-report" element={<RequirePerm><VendorAgingReportPage /></RequirePerm>} />
            <Route path="accounting/vendor-transaction-report" element={<RequirePerm><VendorTransactionReportPage /></RequirePerm>} />
            <Route path="accounting/category-sales-report" element={<RequirePerm><CategorySalesReportPage /></RequirePerm>} />
            <Route path="inventory/purchase-report" element={<RequirePerm><PurchaseReportPage /></RequirePerm>} />
            <Route path="accounting/main-account" element={<RequirePerm><MainAccountPage /></RequirePerm>} />
            <Route path="accounting/journal-names" element={<RequirePerm><JournalNamePage /></RequirePerm>} />
            <Route path="about" element={<AboutPage />} />
          </Route>

          <Route path="*" element={<ProtectedRoute><SmartRedirect /></ProtectedRoute>} />
        </Routes>
        </ShortcutProvider>
        </MenuProvider>
        </PermissionProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
