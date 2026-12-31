import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Spinner } from '@hotelos/ui';
import { useAuthStore } from './store/auth.js';
import { useT } from './i18n/index.jsx';
import { AppLayout } from './layout/AppLayout.jsx';
import { ExportApprovalHost } from './components/ExportApprovalHost.jsx';
import { LockGate, UnlockedOnly } from './components/LockGate.jsx';
import { ReauthHost } from './components/ReauthHost.jsx';
import { ToastHost } from './components/ToastHost.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { useManualTaskScope } from './lib/actors.js';
import { PERMISSIONS, useCan } from './lib/permissions.js';

/**
 * Bölüm sayfaları istendiğinde yüklenir.
 *
 * Resepsiyonist gün boyunca oda planında durur; ayarlar ekranlarının kodunu
 * (form doğrulama, tablo bileşenleri) ilk açılışta indirmesinin anlamı yok.
 * Otel bilgisayarları ve şube internet bağlantıları hızlı değil — ilk açılışı
 * küçük tutmak burada gerçek bir fark.
 */
const RoomPlanPage = lazy(() => import('./pages/plan/RoomPlanPage.jsx').then((m) => ({ default: m.RoomPlanPage })));
const RoomsPage = lazy(() => import('./pages/rooms/RoomsPage.jsx').then((m) => ({ default: m.RoomsPage })));
const RoomListTab = lazy(() => import('./pages/rooms/RoomListTab.jsx').then((m) => ({ default: m.RoomListTab })));
const AvailabilityTab = lazy(() =>
  import('./pages/rooms/AvailabilityTab.jsx').then((m) => ({ default: m.AvailabilityTab })),
);
const AssignmentTab = lazy(() => import('./pages/rooms/AssignmentTab.jsx').then((m) => ({ default: m.AssignmentTab })));
// Platform (FlexAI ekibi, modül 72): ayrı giriş + kabuk; otel menüsünden bağlantı verilmez.
const PlatformLoginPage = lazy(() => import('./pages/platform/PlatformLoginPage.jsx').then((m) => ({ default: m.PlatformLoginPage })));
const PlatformGuard = lazy(() => import('./pages/platform/PlatformGuard.jsx').then((m) => ({ default: m.PlatformGuard })));
const PlatformLayout = lazy(() => import('./pages/platform/PlatformLayout.jsx').then((m) => ({ default: m.PlatformLayout })));
const PlatformHotelsPage = lazy(() => import('./pages/platform/HotelsPage.jsx').then((m) => ({ default: m.HotelsPage })));
const PlatformHotelDetailPage = lazy(() => import('./pages/platform/HotelDetailPage.jsx').then((m) => ({ default: m.HotelDetailPage })));
const PlatformPackagesPage = lazy(() => import('./pages/platform/PackagesPage.jsx').then((m) => ({ default: m.PackagesPage })));
const PlatformDemoPage = lazy(() => import('./pages/platform/DemoRequestsPage.jsx').then((m) => ({ default: m.DemoRequestsPage })));
const PlatformCatalogPage = lazy(() => import('./pages/platform/CatalogPage.jsx').then((m) => ({ default: m.CatalogPage })));
const PlatformAccountPage = lazy(() => import('./pages/platform/AccountPage.jsx').then((m) => ({ default: m.AccountPage })));
const PlatformSystemHealthPage = lazy(() => import('./pages/platform/SystemHealthPage.jsx').then((m) => ({ default: m.SystemHealthPage })));
const MyPackagePage = lazy(() => import('./pages/settings/MyPackagePage.jsx').then((m) => ({ default: m.MyPackagePage })));
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage.jsx').then((m) => ({ default: m.SettingsPage })));
const HotelInfoTab = lazy(() => import('./pages/settings/HotelInfoTab.jsx').then((m) => ({ default: m.HotelInfoTab })));
const RoomTypesTab = lazy(() => import('./pages/settings/RoomTypesTab.jsx').then((m) => ({ default: m.RoomTypesTab })));
const TaxesTab = lazy(() => import('./pages/settings/TaxesTab.jsx').then((m) => ({ default: m.TaxesTab })));
const SeasonsTab = lazy(() => import('./pages/settings/SeasonsTab.jsx').then((m) => ({ default: m.SeasonsTab })));
const RatePlansTab = lazy(() => import('./pages/settings/RatePlansTab.jsx').then((m) => ({ default: m.RatePlansTab })));
const PackagesTab = lazy(() => import('./pages/settings/PackagesTab.jsx').then((m) => ({ default: m.PackagesTab })));
const GeneralTab = lazy(() => import('./pages/settings/GeneralTab.jsx').then((m) => ({ default: m.GeneralTab })));
const YieldSettingsTab = lazy(() => import('./pages/settings/YieldSettingsTab.jsx').then((m) => ({ default: m.YieldSettingsTab })));
const UsersTab = lazy(() => import('./pages/settings/UsersTab.jsx').then((m) => ({ default: m.UsersTab })));
const RolePermissionsTab = lazy(() =>
  import('./pages/settings/RolePermissionsTab.jsx').then((m) => ({ default: m.RolePermissionsTab })),
);
const SecurityTab = lazy(() => import('./pages/settings/SecurityTab.jsx').then((m) => ({ default: m.SecurityTab })));
const SettingsFormGate = lazy(() => import('./pages/settings/SettingsFormGate.jsx').then((m) => ({ default: m.SettingsFormGate })));
const PrivacyPage = lazy(() => import('./pages/privacy/PrivacyPage.jsx').then((m) => ({ default: m.PrivacyPage })));
const PrivacyRequestsTab = lazy(() => import('./pages/privacy/RequestsTab.jsx').then((m) => ({ default: m.RequestsTab })));
const PrivacyRetentionTab = lazy(() => import('./pages/privacy/RetentionTab.jsx').then((m) => ({ default: m.RetentionTab })));
const PrivacyRecordsTab = lazy(() => import('./pages/privacy/RecordsTab.jsx').then((m) => ({ default: m.RecordsTab })));
const SecurityEventsTab = lazy(() => import('./pages/settings/SecurityEventsTab.jsx').then((m) => ({ default: m.SecurityEventsTab })));
const MyAccountPage = lazy(() => import('./pages/account/MyAccountPage.jsx').then((m) => ({ default: m.MyAccountPage })));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage.jsx').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage.jsx').then((m) => ({ default: m.ResetPasswordPage })));
const SsoCallbackPage = lazy(() => import('./pages/auth/SsoCallbackPage.jsx').then((m) => ({ default: m.SsoCallbackPage })));
const TwoFactorGatePage = lazy(() => import('./pages/account/TwoFactorGatePage.jsx').then((m) => ({ default: m.TwoFactorGatePage })));
const ActivityPage = lazy(() => import('./pages/activity/ActivityPage.jsx').then((m) => ({ default: m.ActivityPage })));
const LiveFeedTab = lazy(() => import('./pages/activity/LiveFeedTab.jsx').then((m) => ({ default: m.LiveFeedTab })));
const EventsTab = lazy(() => import('./pages/activity/EventsTab.jsx').then((m) => ({ default: m.EventsTab })));
const AuditTab = lazy(() => import('./pages/activity/AuditTab.jsx').then((m) => ({ default: m.AuditTab })));
const ChainPage = lazy(() => import('./pages/activity/ChainPage.jsx').then((m) => ({ default: m.ChainPage })));
const RecordChainsPage = lazy(() =>
  import('./pages/activity/RecordChainsPage.jsx').then((m) => ({ default: m.RecordChainsPage })),
);
const ActorsPage = lazy(() => import('./pages/actors/ActorsPage.jsx').then((m) => ({ default: m.ActorsPage })));
const ActorDetailPage = lazy(() => import('./pages/actors/ActorDetailPage.jsx').then((m) => ({ default: m.ActorDetailPage })));
const ManualTasksPage = lazy(() => import('./pages/tasks/ManualTasksPage.jsx').then((m) => ({ default: m.ManualTasksPage })));
const GuidePage = lazy(() => import('./pages/guide/GuidePage.jsx').then((m) => ({ default: m.GuidePage })));
const AiAssistantTab = lazy(() => import('./pages/settings/AiAssistantTab.jsx').then((m) => ({ default: m.AiAssistantTab })));
const MessagingChannelsTab = lazy(() =>
  import('./pages/settings/MessagingChannelsTab.jsx').then((m) => ({ default: m.MessagingChannelsTab })),
);
const MessagesPage = lazy(() => import('./pages/messages/MessagesPage.jsx').then((m) => ({ default: m.MessagesPage })));
const NotificationsPage = lazy(() =>
  import('./pages/notifications/NotificationsPage.jsx').then((m) => ({ default: m.NotificationsPage })),
);
const NotificationHistoryTab = lazy(() =>
  import('./pages/notifications/HistoryTab.jsx').then((m) => ({ default: m.HistoryTab })),
);
const NotificationTemplatesTab = lazy(() =>
  import('./pages/notifications/TemplatesTab.jsx').then((m) => ({ default: m.TemplatesTab })),
);
const NotificationChannelsTab = lazy(() =>
  import('./pages/notifications/ChannelsTab.jsx').then((m) => ({ default: m.ChannelsTab })),
);
const GuestRequestsPage = lazy(() =>
  import('./pages/requests/GuestRequestsPage.jsx').then((m) => ({ default: m.GuestRequestsPage })),
);
const FoliosPage = lazy(() => import('./pages/folios/FoliosPage.jsx').then((m) => ({ default: m.FoliosPage })));
const HouseAccountsPage = lazy(() => import('./pages/house-accounts/HouseAccountsPage.jsx').then((m) => ({ default: m.HouseAccountsPage })));
const HouseAccountPage = lazy(() => import('./pages/house-accounts/HouseAccountPage.jsx').then((m) => ({ default: m.HouseAccountPage })));
const StayFolioPage = lazy(() => import('./pages/folios/StayFolioPage.jsx').then((m) => ({ default: m.StayFolioPage })));
const CashPage = lazy(() => import('./pages/cash/CashPage.jsx').then((m) => ({ default: m.CashPage })));
const CashIndex = lazy(() => import('./pages/cash/CashPage.jsx').then((m) => ({ default: m.CashIndex })));
const CashDayTab = lazy(() => import('./pages/cash/CashDayTab.jsx').then((m) => ({ default: m.CashDayTab })));
const ExchangeRatesTab = lazy(() => import('./pages/cash/ExchangeRatesTab.jsx').then((m) => ({ default: m.ExchangeRatesTab })));
const ExtrasPage = lazy(() => import('./pages/extras/ExtrasPage.jsx').then((m) => ({ default: m.ExtrasPage })));
const ExtrasIndex = lazy(() => import('./pages/extras/ExtrasPage.jsx').then((m) => ({ default: m.ExtrasIndex })));
const LostItemsPage = lazy(() => import('./pages/lost-items/LostItemsPage.jsx').then((m) => ({ default: m.LostItemsPage })));
const HousekeepingPage = lazy(() =>
  import('./pages/housekeeping/HousekeepingPage.jsx').then((m) => ({ default: m.HousekeepingPage })),
);
const HousekeepingTasksTab = lazy(() =>
  import('./pages/housekeeping/HousekeepingTasksTab.jsx').then((m) => ({ default: m.HousekeepingTasksTab })),
);
const MyHousekeepingTasksTab = lazy(() =>
  import('./pages/housekeeping/MyHousekeepingTasksTab.jsx').then((m) => ({ default: m.MyHousekeepingTasksTab })),
);
const HousekeepingInspectionTab = lazy(() =>
  import('./pages/housekeeping/HousekeepingInspectionTab.jsx').then((m) => ({ default: m.HousekeepingInspectionTab })),
);
const HousekeepingFloorMapTab = lazy(() =>
  import('./pages/housekeeping/HousekeepingFloorMapTab.jsx').then((m) => ({ default: m.HousekeepingFloorMapTab })),
);
const LostItemDetailPage = lazy(() => import('./pages/lost-items/LostItemDetailPage.jsx').then((m) => ({ default: m.LostItemDetailPage })));
const RevenueReportPage = lazy(() => import('./pages/reports/RevenueReportPage.jsx').then((m) => ({ default: m.RevenueReportPage })));
const ReportChatLayout = lazy(() => import('./pages/report-chat/ReportChatLayout.jsx').then((m) => ({ default: m.ReportChatLayout })));
const ReportChatPage = lazy(() => import('./pages/report-chat/ReportChatPage.jsx').then((m) => ({ default: m.ReportChatPage })));
const SavedReportsPage = lazy(() => import('./pages/report-chat/SavedReportsPage.jsx').then((m) => ({ default: m.SavedReportsPage })));
const ReportDesignerPage = lazy(() => import('./pages/report-designer/ReportDesignerPage.jsx').then((m) => ({ default: m.ReportDesignerPage })));
const DataImportPage = lazy(() => import('./pages/data-import/DataImportPage.jsx').then((m) => ({ default: m.DataImportPage })));
const MigrationProjectsPage = lazy(() => import('./pages/migration/MigrationProjectsPage.jsx').then((m) => ({ default: m.MigrationProjectsPage })));
const MigrationProjectPage = lazy(() => import('./pages/migration/MigrationProjectPage.jsx').then((m) => ({ default: m.MigrationProjectPage })));
const NightAuditPage = lazy(() => import('./pages/night-audit/NightAuditPage.jsx').then((m) => ({ default: m.NightAuditPage })));
const ClosureHistoryPage = lazy(() => import('./pages/night-audit/ClosureHistoryPage.jsx').then((m) => ({ default: m.ClosureHistoryPage })));
const MaintenancePage = lazy(() => import('./pages/maintenance/MaintenancePage.jsx').then((m) => ({ default: m.MaintenancePage })));
const TicketFormPage = lazy(() => import('./pages/maintenance/TicketFormPage.jsx').then((m) => ({ default: m.TicketFormPage })));
const TechnicianPage = lazy(() => import('./pages/maintenance/TechnicianPage.jsx').then((m) => ({ default: m.TechnicianPage })));
const PlansPage = lazy(() => import('./pages/maintenance/PlansPage.jsx').then((m) => ({ default: m.PlansPage })));
const TicketDetailPage = lazy(() => import('./pages/maintenance/TicketDetailPage.jsx').then((m) => ({ default: m.TicketDetailPage })));
const GuestsPage = lazy(() => import('./pages/guests/GuestsPage.jsx').then((m) => ({ default: m.GuestsPage })));
const GuestCardPage = lazy(() => import('./pages/guests/GuestCardPage.jsx').then((m) => ({ default: m.GuestCardPage })));
const BudgetPage = lazy(() => import('./pages/budget/BudgetPage.jsx').then((m) => ({ default: m.BudgetPage })));
const AgenciesPage = lazy(() => import('./pages/agencies/AgenciesPage.jsx').then((m) => ({ default: m.AgenciesPage })));
const AgencyPage = lazy(() => import('./pages/agencies/AgencyPage.jsx').then((m) => ({ default: m.AgencyPage })));
const AgencyOverviewTab = lazy(() => import('./pages/agencies/AgencyOverviewTab.jsx').then((m) => ({ default: m.AgencyOverviewTab })));
const AgencyContractsTab = lazy(() => import('./pages/agencies/AgencyContractsTab.jsx').then((m) => ({ default: m.AgencyContractsTab })));
const AgencyAccountTab = lazy(() => import('./pages/agencies/AgencyAccountTab.jsx').then((m) => ({ default: m.AgencyAccountTab })));
const AgencyAllotmentsTab = lazy(() => import('./pages/agencies/AgencyAllotmentsTab.jsx').then((m) => ({ default: m.AgencyAllotmentsTab })));
const AgencyBonusTab = lazy(() => import('./pages/agencies/AgencyBonusTab.jsx').then((m) => ({ default: m.AgencyBonusTab })));
const GroupsPage = lazy(() => import('./pages/reservations/GroupsPage.jsx').then((m) => ({ default: m.GroupsPage })));
const GroupFilePage = lazy(() => import('./pages/reservations/GroupFilePage.jsx').then((m) => ({ default: m.GroupFilePage })));
const SalesBoardPage = lazy(() => import('./pages/sales/SalesBoardPage.jsx').then((m) => ({ default: m.SalesBoardPage })));
const ContactPersonsPage = lazy(() => import('./pages/sales/ContactPersonsPage.jsx').then((m) => ({ default: m.ContactPersonsPage })));
const SalesLeadPage = lazy(() => import('./pages/sales/SalesLeadPage.jsx').then((m) => ({ default: m.SalesLeadPage })));
const AgencyBonusLayout = lazy(() => import('./pages/agency-bonus/AgencyBonusLayout.jsx').then((m) => ({ default: m.AgencyBonusLayout })));
const BonusRulesTab = lazy(() => import('./pages/agency-bonus/BonusRulesTab.jsx').then((m) => ({ default: m.BonusRulesTab })));
const BonusSettlementsTab = lazy(() => import('./pages/agency-bonus/BonusSettlementsTab.jsx').then((m) => ({ default: m.BonusSettlementsTab })));
const NewBonusRulePage = lazy(() => import('./pages/agency-bonus/BonusRuleFormPage.jsx').then((m) => ({ default: m.NewBonusRulePage })));
const EditBonusRulePage = lazy(() => import('./pages/agency-bonus/BonusRuleFormPage.jsx').then((m) => ({ default: m.EditBonusRulePage })));
const BonusRulePage = lazy(() => import('./pages/agency-bonus/BonusRulePage.jsx').then((m) => ({ default: m.BonusRulePage })));
const BonusSettlementPage = lazy(() => import('./pages/agency-bonus/BonusSettlementPage.jsx').then((m) => ({ default: m.BonusSettlementPage })));
const BanquetLayout = lazy(() => import('./pages/banquet/BanquetLayout.jsx').then((m) => ({ default: m.BanquetLayout })));
const BanquetEventsTab = lazy(() => import('./pages/banquet/EventsTab.jsx').then((m) => ({ default: m.EventsTab })));
const BanquetCalendarTab = lazy(() => import('./pages/banquet/CalendarTab.jsx').then((m) => ({ default: m.CalendarTab })));
const BanquetSetupTab = lazy(() => import('./pages/banquet/SetupTab.jsx').then((m) => ({ default: m.SetupTab })));
const NewEventPage = lazy(() => import('./pages/banquet/EventFormPage.jsx').then((m) => ({ default: m.NewEventPage })));
const BanquetEventPage = lazy(() => import('./pages/banquet/EventPage.jsx').then((m) => ({ default: m.EventPage })));
const EventPaymentRedirect = lazy(() => import('./pages/banquet/EventPaymentRedirect.jsx').then((m) => ({ default: m.EventPaymentRedirect })));
const PosLayout = lazy(() => import('./pages/pos/PosLayout.jsx').then((m) => ({ default: m.PosLayout })));
const PosHome = lazy(() => import('./pages/pos/PosLayout.jsx').then((m) => ({ default: m.PosHome })));
const PosTerminalPage = lazy(() => import('./pages/pos/TerminalPage.jsx').then((m) => ({ default: m.TerminalPage })));
const PosChecksPage = lazy(() => import('./pages/pos/ChecksPage.jsx').then((m) => ({ default: m.ChecksPage })));
const PosShiftsPage = lazy(() => import('./pages/pos/ShiftsPage.jsx').then((m) => ({ default: m.ShiftsPage })));
const PosShiftPage = lazy(() => import('./pages/pos/ShiftPage.jsx').then((m) => ({ default: m.ShiftPage })));
const PosSalesReportPage = lazy(() => import('./pages/pos/SalesReportPage.jsx').then((m) => ({ default: m.SalesReportPage })));
const PosSetupPage = lazy(() => import('./pages/pos/SetupPage.jsx').then((m) => ({ default: m.SetupPage })));
const PosCheckPage = lazy(() => import('./pages/pos/CheckPage.jsx').then((m) => ({ default: m.CheckPage })));
const KitchenDisplayPage = lazy(() => import('./pages/pos/KitchenDisplayPage.jsx').then((m) => ({ default: m.KitchenDisplayPage })));
const PosPaymentRedirect = lazy(() => import('./pages/pos/PosRedirects.jsx').then((m) => ({ default: m.PosPaymentRedirect })));
const PosAdjustmentRedirect = lazy(() => import('./pages/pos/PosRedirects.jsx').then((m) => ({ default: m.PosAdjustmentRedirect })));
const RoomServiceBoardPage = lazy(() => import('./pages/pos/RoomServiceBoardPage.jsx').then((m) => ({ default: m.RoomServiceBoardPage })));
const RoomServicePrepPage = lazy(() => import('./pages/pos/RoomServicePrepPage.jsx').then((m) => ({ default: m.RoomServicePrepPage })));
const RoomServiceHistoryPage = lazy(() => import('./pages/pos/RoomServiceHistoryPage.jsx').then((m) => ({ default: m.RoomServiceHistoryPage })));
const RoomServiceReportPage = lazy(() => import('./pages/pos/RoomServiceReportPage.jsx').then((m) => ({ default: m.RoomServiceReportPage })));
const RoomServiceOrderForm = lazy(() => import('./pages/pos/RoomServiceOrderForm.jsx').then((m) => ({ default: m.RoomServiceOrderForm })));
const RoomServiceOrderPage = lazy(() => import('./pages/pos/RoomServiceOrderPage.jsx').then((m) => ({ default: m.RoomServiceOrderPage })));
const RoomServiceTraysPage = lazy(() => import('./pages/pos/RoomServiceTraysPage.jsx').then((m) => ({ default: m.RoomServiceTraysPage })));
const DeliveryBoardPage = lazy(() => import('./pages/pos/DeliveryBoardPage.jsx').then((m) => ({ default: m.DeliveryBoardPage })));
const DeliveryHistoryPage = lazy(() => import('./pages/pos/DeliveryHistoryPage.jsx').then((m) => ({ default: m.DeliveryHistoryPage })));
const OnlineOrderSettingsPage = lazy(() => import('./pages/pos/OnlineOrderSettingsPage.jsx').then((m) => ({ default: m.OnlineOrderSettingsPage })));
const DeliveryOrderForm = lazy(() => import('./pages/pos/DeliveryOrderForm.jsx').then((m) => ({ default: m.DeliveryOrderForm })));
const DeliveryOrderPage = lazy(() => import('./pages/pos/DeliveryOrderPage.jsx').then((m) => ({ default: m.DeliveryOrderPage })));
const BanquetMenusTab = lazy(() => import('./pages/banquet/MenusTab.jsx').then((m) => ({ default: m.MenusTab })));
const BanquetNeedsTab = lazy(() => import('./pages/banquet/FnbNeedsTab.jsx').then((m) => ({ default: m.FnbNeedsTab })));
const BanquetProductionTab = lazy(() => import('./pages/banquet/ProductionTab.jsx').then((m) => ({ default: m.ProductionTab })));
const KitchenLayout = lazy(() => import('./pages/kitchen/KitchenLayout.jsx').then((m) => ({ default: m.KitchenLayout })));
const RecipesPage = lazy(() => import('./pages/kitchen/RecipesPage.jsx').then((m) => ({ default: m.RecipesPage })));
const StockItemsPage = lazy(() => import('./pages/kitchen/StockItemsPage.jsx').then((m) => ({ default: m.StockItemsPage })));
const RecipeEditorPage = lazy(() => import('./pages/kitchen/RecipeEditorPage.jsx').then((m) => ({ default: m.RecipeEditorPage })));
const PurchaseRequestsPage = lazy(() => import('./pages/purchasing/PurchaseRequestsPage.jsx').then((m) => ({ default: m.PurchaseRequestsPage })));
const PurchaseRequestPage = lazy(() => import('./pages/purchasing/PurchaseRequestPage.jsx').then((m) => ({ default: m.PurchaseRequestPage })));
const PurchasingLayout = lazy(() => import('./pages/purchasing/PurchasingLayout.jsx').then((m) => ({ default: m.PurchasingLayout })));
const SuggestionsPage = lazy(() => import('./pages/purchasing/SuggestionsPage.jsx').then((m) => ({ default: m.SuggestionsPage })));
const OpenLinesPage = lazy(() => import('./pages/purchasing/OpenLinesPage.jsx').then((m) => ({ default: m.OpenLinesPage })));
const RoundsPage = lazy(() => import('./pages/purchasing/RoundsPage.jsx').then((m) => ({ default: m.RoundsPage })));
const RoundPage = lazy(() => import('./pages/purchasing/RoundPage.jsx').then((m) => ({ default: m.RoundPage })));
const OrdersPage = lazy(() => import('./pages/purchasing/OrdersPage.jsx').then((m) => ({ default: m.OrdersPage })));
const OrderPage = lazy(() => import('./pages/purchasing/OrderPage.jsx').then((m) => ({ default: m.OrderPage })));
const ReceiptsPage = lazy(() => import('./pages/purchasing/ReceiptsPage.jsx').then((m) => ({ default: m.ReceiptsPage })));
const ReceiptPage = lazy(() => import('./pages/purchasing/ReceiptsPage.jsx').then((m) => ({ default: m.ReceiptPage })));
const SuppliersPage = lazy(() => import('./pages/purchasing/SuppliersPage.jsx').then((m) => ({ default: m.SuppliersPage })));
const StockLayout = lazy(() => import('./pages/stock/StockLayout.jsx').then((m) => ({ default: m.StockLayout })));
const StockLevelsPage = lazy(() => import('./pages/stock/StockLevelsPage.jsx').then((m) => ({ default: m.StockLevelsPage })));
const StockMovementsPage = lazy(() => import('./pages/stock/StockMovementsPage.jsx').then((m) => ({ default: m.StockMovementsPage })));
const StockCountsPage = lazy(() => import('./pages/stock/StockCountsPage.jsx').then((m) => ({ default: m.StockCountsPage })));
const StockCountPage = lazy(() => import('./pages/stock/StockCountPage.jsx').then((m) => ({ default: m.StockCountPage })));
const StockCostReportPage = lazy(() => import('./pages/stock/StockCostReportPage.jsx').then((m) => ({ default: m.StockCostReportPage })));
const AssetsLayout = lazy(() => import('./pages/assets/AssetsLayout.jsx').then((m) => ({ default: m.AssetsLayout })));
const AssetsHome = lazy(() => import('./pages/assets/AssetsLayout.jsx').then((m) => ({ default: m.AssetsHome })));
const AssetsPage = lazy(() => import('./pages/assets/AssetsPage.jsx').then((m) => ({ default: m.AssetsPage })));
const AssetPage = lazy(() => import('./pages/assets/AssetPage.jsx').then((m) => ({ default: m.AssetPage })));
const AssetQrRedirect = lazy(() => import('./pages/assets/AssetQrRedirect.jsx').then((m) => ({ default: m.AssetQrRedirect })));
const AssetCountsPage = lazy(() => import('./pages/assets/AssetCountsPage.jsx').then((m) => ({ default: m.AssetCountsPage })));
const AssetCountPage = lazy(() => import('./pages/assets/AssetCountPage.jsx').then((m) => ({ default: m.AssetCountPage })));
const AssetDepreciationPage = lazy(() => import('./pages/assets/AssetDepreciationPage.jsx').then((m) => ({ default: m.AssetDepreciationPage })));
const AssetWarrantyPage = lazy(() => import('./pages/assets/AssetWarrantyPage.jsx').then((m) => ({ default: m.AssetWarrantyPage })));
const AssetDefinitionsPage = lazy(() => import('./pages/assets/AssetDefinitionsPage.jsx').then((m) => ({ default: m.AssetDefinitionsPage })));
const AccountingLayout = lazy(() => import('./pages/accounting/AccountingLayout.jsx').then((m) => ({ default: m.AccountingLayout })));
const AccountsPage = lazy(() => import('./pages/accounting/AccountsPage.jsx').then((m) => ({ default: m.AccountsPage })));
const AccountPage = lazy(() => import('./pages/accounting/AccountPage.jsx').then((m) => ({ default: m.AccountPage })));
const AgingPage = lazy(() => import('./pages/accounting/AgingPage.jsx').then((m) => ({ default: m.AgingPage })));
const TreasuryPage = lazy(() => import('./pages/accounting/TreasuryPage.jsx').then((m) => ({ default: m.TreasuryPage })));
const InstrumentsPage = lazy(() => import('./pages/accounting/InstrumentsPage.jsx').then((m) => ({ default: m.InstrumentsPage })));
const VouchersPage = lazy(() => import('./pages/accounting/VouchersPage.jsx').then((m) => ({ default: m.VouchersPage })));
const VoucherPage = lazy(() => import('./pages/accounting/VouchersPage.jsx').then((m) => ({ default: m.VoucherPage })));
const AccountingSettingsPage = lazy(() => import('./pages/accounting/AccountingSettingsPage.jsx').then((m) => ({ default: m.AccountingSettingsPage })));
const LedgerLayout = lazy(() => import('./pages/ledger/LedgerLayout.jsx').then((m) => ({ default: m.LedgerLayout })));
const TrialBalancePage = lazy(() => import('./pages/ledger/TrialBalancePage.jsx').then((m) => ({ default: m.TrialBalancePage })));
const JournalsPage = lazy(() => import('./pages/ledger/JournalsPage.jsx').then((m) => ({ default: m.JournalsPage })));
const JournalPage = lazy(() => import('./pages/ledger/JournalPage.jsx').then((m) => ({ default: m.JournalPage })));
const ChartPage = lazy(() => import('./pages/ledger/ChartPage.jsx').then((m) => ({ default: m.ChartPage })));
const GlAccountPage = lazy(() => import('./pages/ledger/GlAccountPage.jsx').then((m) => ({ default: m.GlAccountPage })));
const RulesPage = lazy(() => import('./pages/ledger/RulesPage.jsx').then((m) => ({ default: m.RulesPage })));
const LedgerSettingsPage = lazy(() => import('./pages/ledger/LedgerSettingsPage.jsx').then((m) => ({ default: m.LedgerSettingsPage })));
const EDefterPage = lazy(() => import('./pages/ledger/EDefterPage.jsx').then((m) => ({ default: m.EDefterPage })));
const EDefterSettingsPage = lazy(() => import('./pages/ledger/EDefterSettingsPage.jsx').then((m) => ({ default: m.EDefterSettingsPage })));
const AccountingExportPage = lazy(() => import('./pages/ledger/AccountingExportPage.jsx').then((m) => ({ default: m.AccountingExportPage })));
const AccountingExportSettingsPage = lazy(() => import('./pages/ledger/AccountingExportSettingsPage.jsx').then((m) => ({ default: m.AccountingExportSettingsPage })));
const InvoicingLayout = lazy(() => import('./pages/invoicing/InvoicingLayout.jsx').then((m) => ({ default: m.InvoicingLayout })));
const InvoiceablesPage = lazy(() => import('./pages/invoicing/InvoiceablesPage.jsx').then((m) => ({ default: m.InvoiceablesPage })));
const InvoicesPage = lazy(() => import('./pages/invoicing/InvoicesPage.jsx').then((m) => ({ default: m.InvoicesPage })));
const InvoiceDraftsPage = lazy(() => import('./pages/invoicing/InvoicesPage.jsx').then((m) => ({ default: m.InvoiceDraftsPage })));
const InvoicePage = lazy(() => import('./pages/invoicing/InvoicePage.jsx').then((m) => ({ default: m.InvoicePage })));
const InvoiceSettingsPage = lazy(() => import('./pages/invoicing/InvoiceSettingsPage.jsx').then((m) => ({ default: m.InvoiceSettingsPage })));
const EmployeesPage = lazy(() => import('./pages/payroll/EmployeesPage.jsx').then((m) => ({ default: m.EmployeesPage })));
const EmployeePage = lazy(() => import('./pages/payroll/EmployeePage.jsx').then((m) => ({ default: m.EmployeePage })));
const PayrollLayout = lazy(() => import('./pages/payroll/PayrollLayout.jsx').then((m) => ({ default: m.PayrollLayout })));
const PayrollRunsPage = lazy(() => import('./pages/payroll/RunsPage.jsx').then((m) => ({ default: m.RunsPage })));
const PayrollRunPage = lazy(() => import('./pages/payroll/RunPage.jsx').then((m) => ({ default: m.RunPage })));
const PayrollAttendancePage = lazy(() => import('./pages/payroll/AttendancePage.jsx').then((m) => ({ default: m.AttendancePage })));
const ServiceChargePage = lazy(() => import('./pages/payroll/ServiceChargePage.jsx').then((m) => ({ default: m.ServiceChargePage })));
const PayrollSettingsPage = lazy(() => import('./pages/payroll/PayrollSettingsPage.jsx').then((m) => ({ default: m.PayrollSettingsPage })));
const LoyaltyLayout = lazy(() => import('./pages/loyalty/LoyaltyLayout.jsx').then((m) => ({ default: m.LoyaltyLayout })));
const LoyaltyMembersPage = lazy(() => import('./pages/loyalty/MembersPage.jsx').then((m) => ({ default: m.MembersPage })));
const LoyaltyAccountPage = lazy(() => import('./pages/loyalty/AccountPage.jsx').then((m) => ({ default: m.AccountPage })));
const LoyaltySettingsPage = lazy(() => import('./pages/loyalty/LoyaltySettingsPage.jsx').then((m) => ({ default: m.LoyaltySettingsPage })));
const KbsLayout = lazy(() => import('./pages/kbs/KbsLayout.jsx').then((m) => ({ default: m.KbsLayout })));
const KbsNotificationsPage = lazy(() => import('./pages/kbs/NotificationsPage.jsx').then((m) => ({ default: m.NotificationsPage })));
const KbsNotificationPage = lazy(() => import('./pages/kbs/NotificationPage.jsx').then((m) => ({ default: m.NotificationPage })));
const KbsReconciliationPage = lazy(() => import('./pages/kbs/ReconciliationPage.jsx').then((m) => ({ default: m.ReconciliationPage })));
const KbsSettingsPage = lazy(() => import('./pages/kbs/KbsSettingsPage.jsx').then((m) => ({ default: m.KbsSettingsPage })));
const DevicesLayout = lazy(() => import('./pages/devices/DevicesLayout.jsx').then((m) => ({ default: m.DevicesLayout })));
const DevicesPage = lazy(() => import('./pages/devices/DevicesPage.jsx').then((m) => ({ default: m.DevicesPage })));
const DeviceBridgesPage = lazy(() => import('./pages/devices/BridgesPage.jsx').then((m) => ({ default: m.BridgesPage })));
const DeviceCommandsPage = lazy(() => import('./pages/devices/CommandsPage.jsx').then((m) => ({ default: m.CommandsPage })));
const GatewayLayout = lazy(() => import('./pages/payment-gateway/GatewayLayout.jsx').then((m) => ({ default: m.GatewayLayout })));
const GatewayLinksPage = lazy(() => import('./pages/payment-gateway/LinksPage.jsx').then((m) => ({ default: m.LinksPage })));
const GatewayLinkPage = lazy(() => import('./pages/payment-gateway/LinkPage.jsx').then((m) => ({ default: m.LinkPage })));
const GatewaySettingsPage = lazy(() => import('./pages/payment-gateway/GatewaySettingsPage.jsx').then((m) => ({ default: m.GatewaySettingsPage })));
const HrLayout = lazy(() => import('./pages/hr/HrLayout.jsx').then((m) => ({ default: m.HrLayout })));
const HrLeavesPage = lazy(() => import('./pages/hr/LeavesPage.jsx').then((m) => ({ default: m.LeavesPage })));
const HrLeaveBalancesPage = lazy(() => import('./pages/hr/LeaveBalancesPage.jsx').then((m) => ({ default: m.LeaveBalancesPage })));
const HrShiftsPage = lazy(() => import('./pages/hr/ShiftsPage.jsx').then((m) => ({ default: m.ShiftsPage })));
const HrTimesheetsPage = lazy(() => import('./pages/hr/TimesheetsPage.jsx').then((m) => ({ default: m.TimesheetsPage })));
const HrDocumentsPage = lazy(() => import('./pages/hr/DocumentsPage.jsx').then((m) => ({ default: m.DocumentsPage })));
const HrSettingsPage = lazy(() => import('./pages/hr/HrSettingsPage.jsx').then((m) => ({ default: m.HrSettingsPage })));
const MyHrPage = lazy(() => import('./pages/hr/MyHrPage.jsx').then((m) => ({ default: m.MyHrPage })));
const WarehousesPage = lazy(() => import('./pages/stock/WarehousesPage.jsx').then((m) => ({ default: m.WarehousesPage })));
const PromotionsLayout = lazy(() => import('./pages/promotions/PromotionsLayout.jsx').then((m) => ({ default: m.PromotionsLayout })));
const PromotionListTab = lazy(() => import('./pages/promotions/PromotionListTab.jsx').then((m) => ({ default: m.PromotionListTab })));
const PromotionReportTab = lazy(() => import('./pages/promotions/PromotionReportTab.jsx').then((m) => ({ default: m.PromotionReportTab })));
const NewPromotionPage = lazy(() => import('./pages/promotions/NewPromotionPage.jsx').then((m) => ({ default: m.NewPromotionPage })));
const PromotionPage = lazy(() => import('./pages/promotions/PromotionPage.jsx').then((m) => ({ default: m.PromotionPage })));
const PromotionRulesTab = lazy(() => import('./pages/promotions/PromotionRulesTab.jsx').then((m) => ({ default: m.PromotionRulesTab })));
const PromotionCouponsTab = lazy(() => import('./pages/promotions/PromotionCouponsTab.jsx').then((m) => ({ default: m.PromotionCouponsTab })));
const PromotionUsageTab = lazy(() => import('./pages/promotions/PromotionUsageTab.jsx').then((m) => ({ default: m.PromotionUsageTab })));
const ChannelListPage = lazy(() => import('./pages/channels/ChannelListPage.jsx').then((m) => ({ default: m.ChannelListPage })));
const ChannelPage = lazy(() => import('./pages/channels/ChannelPage.jsx').then((m) => ({ default: m.ChannelPage })));
// Entegrasyon (modül 61): açık API uygulamaları, anahtarlar, webhook abonelikleri ve teslimat logu.
const IntegrationsPage = lazy(() => import('./pages/integrations/IntegrationsPage.jsx').then((m) => ({ default: m.IntegrationsPage })));
const ApiClientsTab = lazy(() => import('./pages/integrations/ApiClientsTab.jsx').then((m) => ({ default: m.ApiClientsTab })));
const ApiClientPage = lazy(() => import('./pages/integrations/ApiClientPage.jsx').then((m) => ({ default: m.ApiClientPage })));
const DeliveriesTab = lazy(() => import('./pages/integrations/DeliveriesTab.jsx').then((m) => ({ default: m.DeliveriesTab })));
// İlk kurulum sihirbazı (modül 105).
const SetupWizardPage = lazy(() => import('./pages/setup/SetupWizardPage.jsx').then((m) => ({ default: m.SetupWizardPage })));
// Zincir konsolu (modül 63): zincir panosu ve raporu, oteller (yeni otel sihirbazı), merkezi kullanıcı yönetimi.
const HotelChainPage = lazy(() => import('./pages/chain/ChainPage.jsx').then((m) => ({ default: m.ChainPage })));
const ChainDashboardTab = lazy(() => import('./pages/chain/ChainDashboardTab.jsx').then((m) => ({ default: m.ChainDashboardTab })));
const ChainReportTab = lazy(() => import('./pages/chain/ChainReportTab.jsx').then((m) => ({ default: m.ChainReportTab })));
const ChainHotelsTab = lazy(() => import('./pages/chain/ChainHotelsTab.jsx').then((m) => ({ default: m.ChainHotelsTab })));
const ChainUsersTab = lazy(() => import('./pages/chain/ChainUsersTab.jsx').then((m) => ({ default: m.ChainUsersTab })));
// Öğrenci yurdu (modül 65, dikey paket): öğrenci, kayıt ve taksit, kapı ve yoklama, yemek listesi, oda ve yataklar.
const DormStudentsPage = lazy(() => import('./pages/dormitory/StudentsPage.jsx').then((m) => ({ default: m.StudentsPage })));
const DormStudentDetailPage = lazy(() => import('./pages/dormitory/StudentDetailPage.jsx').then((m) => ({ default: m.StudentDetailPage })));
const DormEnrollmentSection = lazy(() => import('./pages/dormitory/EnrollmentPages.jsx').then((m) => ({ default: m.EnrollmentSection })));
const DormEnrollmentIndex = lazy(() => import('./pages/dormitory/EnrollmentPages.jsx').then((m) => ({ default: m.EnrollmentIndex })));
const DormEnrollmentsTab = lazy(() => import('./pages/dormitory/EnrollmentPages.jsx').then((m) => ({ default: m.EnrollmentsTab })));
const DormInstallmentsTab = lazy(() => import('./pages/dormitory/EnrollmentPages.jsx').then((m) => ({ default: m.InstallmentsTab })));
const DormEnrollmentDetailPage = lazy(() => import('./pages/dormitory/EnrollmentPages.jsx').then((m) => ({ default: m.EnrollmentDetailPage })));
const DormTermsTab = lazy(() => import('./pages/dormitory/TermsTab.jsx').then((m) => ({ default: m.TermsTab })));
const DormGateSection = lazy(() => import('./pages/dormitory/GatePages.jsx').then((m) => ({ default: m.GateSection })));
const DormGateIndex = lazy(() => import('./pages/dormitory/GatePages.jsx').then((m) => ({ default: m.GateIndex })));
const DormGateScanTab = lazy(() => import('./pages/dormitory/GatePages.jsx').then((m) => ({ default: m.GateScanTab })));
const DormRollCallTab = lazy(() => import('./pages/dormitory/GatePages.jsx').then((m) => ({ default: m.RollCallTab })));
const DormAccessLogTab = lazy(() => import('./pages/dormitory/GatePages.jsx').then((m) => ({ default: m.AccessLogTab })));
const DormLeavesTab = lazy(() => import('./pages/dormitory/GatePages.jsx').then((m) => ({ default: m.LeavesTab })));
const DormMealsPage = lazy(() => import('./pages/dormitory/MealsPage.jsx').then((m) => ({ default: m.MealsPage })));
const DormRoomsPage = lazy(() => import('./pages/dormitory/RoomsPage.jsx').then((m) => ({ default: m.RoomsPage })));
const ApartmentUnitsPage = lazy(() => import('./pages/apartment/UnitsPage.jsx').then((m) => ({ default: m.UnitsPage })));
const ApartmentLeasesPage = lazy(() => import('./pages/apartment/LeasesPage.jsx').then((m) => ({ default: m.LeasesPage })));
const ApartmentLeaseDetailPage = lazy(() => import('./pages/apartment/LeaseDetailPage.jsx').then((m) => ({ default: m.LeaseDetailPage })));
const ApartmentMetersPage = lazy(() => import('./pages/apartment/MetersPage.jsx').then((m) => ({ default: m.MetersPage })));
const ApartmentSettingsPage = lazy(() => import('./pages/apartment/SettingsPage.jsx').then((m) => ({ default: m.ApartmentSettingsPage })));
const ClinicCalendarPage = lazy(() => import('./pages/clinic/CalendarPage.jsx').then((m) => ({ default: m.CalendarPage })));
const ClinicPatientsPage = lazy(() => import('./pages/clinic/PatientsPage.jsx').then((m) => ({ default: m.PatientsPage })));
const ClinicPatientDetailPage = lazy(() => import('./pages/clinic/PatientDetailPage.jsx').then((m) => ({ default: m.PatientDetailPage })));
const ClinicPlansPage = lazy(() => import('./pages/clinic/PlansPage.jsx').then((m) => ({ default: m.PlansPage })));
const ClinicPlanDetailPage = lazy(() => import('./pages/clinic/PlanDetailPage.jsx').then((m) => ({ default: m.PlanDetailPage })));
const ClinicSetupPage = lazy(() => import('./pages/clinic/SetupPage.jsx').then((m) => ({ default: m.SetupPage })));
const ClinicSettingsPage = lazy(() => import('./pages/clinic/SettingsPage.jsx').then((m) => ({ default: m.ClinicSettingsPage })));
const TimeshareOwnersPage = lazy(() => import('./pages/timeshare/OwnersPage.jsx').then((m) => ({ default: m.OwnersPage })));
const TimeshareOwnerDetailPage = lazy(() => import('./pages/timeshare/OwnerDetailPage.jsx').then((m) => ({ default: m.OwnerDetailPage })));
const TimeshareCalendarPage = lazy(() => import('./pages/timeshare/CalendarPage.jsx').then((m) => ({ default: m.CalendarPage })));
const TimeshareSwapsPage = lazy(() => import('./pages/timeshare/SwapsPage.jsx').then((m) => ({ default: m.SwapsPage })));
const TimesharePointsPage = lazy(() => import('./pages/timeshare/PointsPage.jsx').then((m) => ({ default: m.PointsPage })));
const TimeshareDuesPage = lazy(() => import('./pages/timeshare/DuesPage.jsx').then((m) => ({ default: m.DuesPage })));
const TimeshareSettingsPage = lazy(() => import('./pages/timeshare/SettingsPage.jsx').then((m) => ({ default: m.TimeshareSettingsPage })));
const MarinaPlanPage = lazy(() => import('./pages/marina/PlanPage.jsx').then((m) => ({ default: m.PlanPage })));
const MarinaBoatsPage = lazy(() => import('./pages/marina/BoatsPage.jsx').then((m) => ({ default: m.BoatsPage })));
const MarinaBoatDetailPage = lazy(() => import('./pages/marina/BoatDetailPage.jsx').then((m) => ({ default: m.BoatDetailPage })));
const MarinaContractsPage = lazy(() => import('./pages/marina/ContractsPage.jsx').then((m) => ({ default: m.ContractsPage })));
const MarinaContractDetailPage = lazy(() => import('./pages/marina/ContractsPage.jsx').then((m) => ({ default: m.ContractDetailPage })));
const MarinaMeterSection = lazy(() => import('./pages/marina/MeterPages.jsx').then((m) => ({ default: m.MeterSection })));
const MarinaMeterIndex = lazy(() => import('./pages/marina/MeterPages.jsx').then((m) => ({ default: m.MeterIndex })));
const MarinaMeterRoundTab = lazy(() => import('./pages/marina/MeterPages.jsx').then((m) => ({ default: m.MeterRoundTab })));
const MarinaReadingsTab = lazy(() => import('./pages/marina/MeterPages.jsx').then((m) => ({ default: m.ReadingsTab })));
const MarinaOrdersPage = lazy(() => import('./pages/marina/OrdersPage.jsx').then((m) => ({ default: m.OrdersPage })));
const MarinaDefinitionSection = lazy(() => import('./pages/marina/DefinitionPages.jsx').then((m) => ({ default: m.DefinitionSection })));
const MarinaDefinitionIndex = lazy(() => import('./pages/marina/DefinitionPages.jsx').then((m) => ({ default: m.DefinitionIndex })));
const MarinaPiersTab = lazy(() => import('./pages/marina/DefinitionPages.jsx').then((m) => ({ default: m.PiersTab })));
const MarinaTariffsTab = lazy(() => import('./pages/marina/DefinitionPages.jsx').then((m) => ({ default: m.TariffsTab })));
const MarinaServiceCatalogTab = lazy(() => import('./pages/marina/DefinitionPages.jsx').then((m) => ({ default: m.ServiceCatalogTab })));
const MarinaSettingsTab = lazy(() => import('./pages/marina/DefinitionPages.jsx').then((m) => ({ default: m.MarinaSettingsTab })));
const ChannelSettingsTab = lazy(() => import('./pages/channels/ChannelSettingsTab.jsx').then((m) => ({ default: m.ChannelSettingsTab })));
const ChannelMappingTab = lazy(() => import('./pages/channels/ChannelMappingTab.jsx').then((m) => ({ default: m.ChannelMappingTab })));
const ChannelStopSaleTab = lazy(() => import('./pages/channels/ChannelStopSaleTab.jsx').then((m) => ({ default: m.ChannelStopSaleTab })));
const ChannelLogTab = lazy(() => import('./pages/channels/ChannelLogTab.jsx').then((m) => ({ default: m.ChannelLogTab })));
const ChannelBookingsTab = lazy(() => import('./pages/channels/ChannelBookingsTab.jsx').then((m) => ({ default: m.ChannelBookingsTab })));
const ContractPage = lazy(() => import('./pages/agencies/ContractPage.jsx').then((m) => ({ default: m.ContractPage })));
const ExpenseActualsPage = lazy(() => import('./pages/budget/ExpenseActualsPage.jsx').then((m) => ({ default: m.ExpenseActualsPage })));
const VariancePage = lazy(() => import('./pages/budget/VariancePage.jsx').then((m) => ({ default: m.VariancePage })));
const MinibarEntryTab = lazy(() => import('./pages/extras/MinibarEntryTab.jsx').then((m) => ({ default: m.MinibarEntryTab })));
const MinibarRecordsTab = lazy(() => import('./pages/extras/MinibarRecordsTab.jsx').then((m) => ({ default: m.MinibarRecordsTab })));
const LaundryTab = lazy(() => import('./pages/extras/LaundryTab.jsx').then((m) => ({ default: m.LaundryTab })));
const ExtrasReportTab = lazy(() => import('./pages/extras/ExtrasReportTab.jsx').then((m) => ({ default: m.ExtrasReportTab })));
const PriceListsTab = lazy(() => import('./pages/extras/PriceListsTab.jsx').then((m) => ({ default: m.PriceListsTab })));
const ReservationsPage = lazy(() =>
  import('./pages/reservations/ReservationsPage.jsx').then((m) => ({ default: m.ReservationsPage })),
);
const ReservationListTab = lazy(() =>
  import('./pages/reservations/ReservationListTab.jsx').then((m) => ({ default: m.ReservationListTab })),
);
const NewReservationTab = lazy(() =>
  import('./pages/reservations/NewReservationTab.jsx').then((m) => ({ default: m.NewReservationTab })),
);
const WaitlistTab = lazy(() => import('./pages/reservations/WaitlistTab.jsx').then((m) => ({ default: m.WaitlistTab })));
const ReservationDetailPage = lazy(() =>
  import('./pages/reservations/ReservationDetailPage.jsx').then((m) => ({ default: m.ReservationDetailPage })),
);
const FrontDeskPage = lazy(() => import('./pages/front-desk/FrontDeskPage.jsx').then((m) => ({ default: m.FrontDeskPage })));
const EvacuationPage = lazy(() => import('./pages/front-desk/EvacuationPage.jsx').then((m) => ({ default: m.EvacuationPage })));
const OfflineDeskPage = lazy(() => import('./pages/front-desk/OfflineDeskPage.jsx').then((m) => ({ default: m.OfflineDeskPage })));
const ArrivalsTab = lazy(() => import('./pages/front-desk/ArrivalsTab.jsx').then((m) => ({ default: m.ArrivalsTab })));
const DeparturesTab = lazy(() => import('./pages/front-desk/DeparturesTab.jsx').then((m) => ({ default: m.DeparturesTab })));
const OnlineCheckinTab = lazy(() => import('./pages/guest-portal/OnlineCheckinTab.jsx').then((m) => ({ default: m.OnlineCheckinTab })));
const GuestPortalSettingsPage = lazy(() => import('./pages/guest-portal/GuestPortalSettingsPage.jsx').then((m) => ({ default: m.GuestPortalSettingsPage })));
const ReviewsLayout = lazy(() => import('./pages/reviews/ReviewsLayout.jsx').then((m) => ({ default: m.ReviewsLayout })));
const ReviewsPage = lazy(() => import('./pages/reviews/ReviewsPage.jsx').then((m) => ({ default: m.ReviewsPage })));
const ReviewPage = lazy(() => import('./pages/reviews/ReviewPage.jsx').then((m) => ({ default: m.ReviewPage })));
const ReviewTrendsPage = lazy(() => import('./pages/reviews/TrendsPage.jsx').then((m) => ({ default: m.TrendsPage })));
const SurveysLayout = lazy(() => import('./pages/surveys/SurveysLayout.jsx').then((m) => ({ default: m.SurveysLayout })));
const SurveyReportPage = lazy(() => import('./pages/surveys/SurveyReportPage.jsx').then((m) => ({ default: m.SurveyReportPage })));
const SurveyResponsesPage = lazy(() => import('./pages/surveys/SurveyResponsesPage.jsx').then((m) => ({ default: m.SurveyResponsesPage })));
const FollowUpsPage = lazy(() => import('./pages/surveys/FollowUpsPage.jsx').then((m) => ({ default: m.FollowUpsPage })));
const FollowUpPage = lazy(() => import('./pages/surveys/FollowUpPage.jsx').then((m) => ({ default: m.FollowUpPage })));
const SurveyDesignPage = lazy(() => import('./pages/surveys/SurveyDesignPage.jsx').then((m) => ({ default: m.SurveyDesignPage })));
const SurveySettingsPage = lazy(() => import('./pages/surveys/SurveySettingsPage.jsx').then((m) => ({ default: m.SurveySettingsPage })));
const SpaLayout = lazy(() => import('./pages/spa/SpaLayout.jsx').then((m) => ({ default: m.SpaLayout })));
const SpaCalendarPage = lazy(() => import('./pages/spa/SpaCalendarPage.jsx').then((m) => ({ default: m.SpaCalendarPage })));
const SpaAppointmentsPage = lazy(() => import('./pages/spa/SpaAppointmentsPage.jsx').then((m) => ({ default: m.SpaAppointmentsPage })));
const SpaAppointmentPage = lazy(() => import('./pages/spa/SpaAppointmentPage.jsx').then((m) => ({ default: m.SpaAppointmentPage })));
const SpaSessionsPage = lazy(() => import('./pages/spa/SpaSessionsPage.jsx').then((m) => ({ default: m.SpaSessionsPage })));
const SpaSessionPage = lazy(() => import('./pages/spa/SpaSessionPage.jsx').then((m) => ({ default: m.SpaSessionPage })));
const SpaSetupPage = lazy(() => import('./pages/spa/SpaSetupPage.jsx').then((m) => ({ default: m.SpaSetupPage })));
const SpaReportPage = lazy(() => import('./pages/spa/SpaReportPage.jsx').then((m) => ({ default: m.SpaReportPage })));
const SpaSettingsPage = lazy(() => import('./pages/spa/SpaSettingsPage.jsx').then((m) => ({ default: m.SpaSettingsPage })));
const SpaPaymentRedirect = lazy(() => import('./pages/spa/SpaPaymentRedirect.jsx').then((m) => ({ default: m.SpaPaymentRedirect })));
const InHouseTab = lazy(() => import('./pages/front-desk/InHouseTab.jsx').then((m) => ({ default: m.InHouseTab })));
const ApprovalsPage = lazy(() => import('./pages/approvals/ApprovalsPage.jsx').then((m) => ({ default: m.ApprovalsPage })));
const PriceSuggestionsPage = lazy(() => import('./pages/pricing/PriceSuggestionsPage.jsx').then((m) => ({ default: m.PriceSuggestionsPage })));
const ApprovalsPendingTab = lazy(() => import('./pages/approvals/PendingTab.jsx').then((m) => ({ default: m.PendingTab })));
const ApprovalsHistoryTab = lazy(() => import('./pages/approvals/HistoryTab.jsx').then((m) => ({ default: m.HistoryTab })));

/**
 * Giriş yapılmamışsa login'e yönlendirir; girişten sonra kalınan sayfaya dönülür (`state.from`). İki adımlı giriş kurulum
 * süresi bitmişse sayfa yerine kurulum açılır (modül 71); kurulum bitince aynı sayfa gelir.
 */
function RequireAuth({ children }) {
  const setupRequired = useAuthStore((s) => s.security?.twoFactor?.setupRequired === true);
  const user = useAuthStore((s) => s.user);
  const signedOutByUser = useAuthStore((s) => s.signedOutByUser);
  const location = useLocation();
  if (user) return <LockGate>{setupRequired ? <TwoFactorGatePage /> : children}</LockGate>;
  // Kendi çıkışında dönüş adresi tutulmaz; oturum düşünce / ilk açılışta tutulur.
  return <Navigate to="/login" replace state={signedOutByUser ? null : { from: `${location.pathname}${location.search}` }} />;
}

/**
 * ⚠️ Rol kontrolü şu an yalnızca arayüz seviyesinde ve sahte oturuma dayanıyor
 * (modül 2 / RBAC bekleniyor). Sunucu tarafında karşılığı henüz yok — bu bir
 * güvenlik sınırı değil, yanlış menüye girmeyi önleyen kolaylık.
 */
function RequireRole({ role, children }) {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to="/" replace />;
  return children;
}

/**
 * İzni olmayan kullanıcı sayfayı açarsa ana sayfaya döner (menüde de
 * görünmez). Aynı ⚠️ geçerli: asıl kontrol sunucuda.
 */
function RequirePermission({ permission, children }) {
  const can = useCan();
  return can(permission) ? children : <Navigate to="/" replace />;
}

/** İzinlerden biri yeterli (ör. kasa bölümü: kasayı gören ya da kuru giren). */
function RequireAnyPermission({ permissions, children }) {
  const can = useCan();
  return permissions.some((permission) => can(permission)) ? children : <Navigate to="/" replace />;
}

/** Manuel görevler: işin modülüne yetkili olan kendi görevlerini görür (modül 12). */
function RequireTaskScope({ children }) {
  return useManualTaskScope().empty ? <Navigate to="/" replace /> : children;
}

/** Paketim: yönetici Ayarlar sekmeleriyle birlikte, diğer roller (müdür, muhasebe) tek başına. */
function MyPackageRoute() {
  const role = useAuthStore((s) => s.user?.role);
  return role === 'ADMIN' ? (
    <SettingsPage>
      <MyPackagePage embedded />
    </SettingsPage>
  ) : (
    <MyPackagePage />
  );
}

export default function App() {
  const t = useT();
  return (
    <>
      {/* Sayfa parçası inerken kısa bir bekleme göstergesi; yerel ağda göz
          kırpması kadar sürer ama boş ekran bırakmaz. */}
      <Suspense fallback={<Spinner label={t('common.pageLoading')} className="py-20" />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/sifremi-unuttum" element={<ForgotPasswordPage />} />
          <Route path="/sifre-yenile" element={<ResetPasswordPage />} />
          <Route path="/giris/kurumsal" element={<SsoCallbackPage />} />
          {/* Platform: AYRI oturum (store/platformAuth.js) ve kabuk; otel oturumu burada geçmez, platform oturumu otel rotalarını açmaz. */}
          <Route path="/platform/giris" element={<PlatformLoginPage />} />
          <Route
            path="/platform"
            element={
              <PlatformGuard>
                <PlatformLayout />
              </PlatformGuard>
            }
          >
            <Route index element={<Navigate to="/platform/oteller" replace />} />
            <Route path="oteller" element={<PlatformHotelsPage />} />
            <Route path="oteller/:id" element={<PlatformHotelDetailPage />} />
            <Route path="paketler" element={<PlatformPackagesPage />} />
            <Route path="demo" element={<PlatformDemoPage />} />
            <Route path="katalog" element={<PlatformCatalogPage />} />
            <Route path="sistem" element={<PlatformSystemHealthPage />} />
            <Route path="hesabim" element={<PlatformAccountPage />} />
          </Route>
          <Route
            path="/"
            element={
              <RequireAuth>
                <AppLayout />
              </RequireAuth>
            }
          >
            <Route index element={<HomePage />} />
            {/* Kılavuz: uygulama içi kullanım ve mimari dökümanı (herkes görür). */}
            <Route path="kilavuz" element={<GuidePage />} />
            <Route path="kilavuz/:slug" element={<GuidePage />} />
            {/* Hesabım (modül 71): herkesin kendi şifresi, iki adımlı girişi ve oturumları; menüde kullanıcı adının altında. */}
            <Route path="hesabim" element={<MyAccountPage />} />
            <Route
              path="gorevler"
              element={
                <RequireTaskScope>
                  <ManualTasksPage />
                </RequireTaskScope>
              }
            />
            <Route
              path="entegrasyonlar"
              element={
                <RequirePermission permission={PERMISSIONS.INTEGRATIONS_VIEW}>
                  <IntegrationsPage />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/entegrasyonlar/uygulamalar" replace />} />
              <Route path="uygulamalar" element={<ApiClientsTab />} />
              <Route path="teslimatlar" element={<DeliveriesTab />} />
            </Route>
            <Route
              path="kurulum"
              element={
                <RequirePermission permission={PERMISSIONS.SETTINGS_MANAGE}>
                  <SetupWizardPage />
                </RequirePermission>
              }
            />
            <Route
              path="zincir"
              element={
                <RequirePermission permission={PERMISSIONS.CHAIN_VIEW}>
                  <HotelChainPage />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/zincir/pano" replace />} />
              <Route path="pano" element={<ChainDashboardTab />} />
              <Route path="rapor" element={<ChainReportTab />} />
              <Route path="oteller" element={<ChainHotelsTab />} />
              <Route
                path="kullanicilar"
                element={
                  <RequirePermission permission={PERMISSIONS.CHAIN_USERS}>
                    <ChainUsersTab />
                  </RequirePermission>
                }
              />
            </Route>
            {/* Öğrenci yurdu (modül 65): ekranlar tesisin türünü de denetler (yurt değilse açıklama). */}
            <Route path="yurt" element={<Navigate to="/yurt/ogrenciler" replace />} />
            <Route path="yurt/ogrenciler" element={<RequirePermission permission={PERMISSIONS.DORM_VIEW}><DormStudentsPage /></RequirePermission>} />
            <Route path="yurt/ogrenciler/:id" element={<RequirePermission permission={PERMISSIONS.DORM_VIEW}><DormStudentDetailPage /></RequirePermission>} />
            <Route path="yurt/kayit" element={<RequirePermission permission={PERMISSIONS.DORM_VIEW}><DormEnrollmentSection /></RequirePermission>}>
              <Route index element={<DormEnrollmentIndex />} />
              <Route path="liste" element={<DormEnrollmentsTab />} />
              <Route path="taksitler" element={<DormInstallmentsTab />} />
              <Route path="donemler" element={<DormTermsTab />} />
            </Route>
            <Route path="yurt/kayit/:id" element={<RequirePermission permission={PERMISSIONS.DORM_VIEW}><DormEnrollmentDetailPage /></RequirePermission>} />
            <Route path="yurt/kapi" element={<RequireAnyPermission permissions={[PERMISSIONS.DORM_VIEW, PERMISSIONS.DORM_ACCESS]}><DormGateSection /></RequireAnyPermission>}>
              <Route index element={<DormGateIndex />} />
              <Route path="okut" element={<RequirePermission permission={PERMISSIONS.DORM_ACCESS}><DormGateScanTab /></RequirePermission>} />
              <Route path="yoklama" element={<RequirePermission permission={PERMISSIONS.DORM_VIEW}><DormRollCallTab /></RequirePermission>} />
              <Route path="kayitlar" element={<RequirePermission permission={PERMISSIONS.DORM_VIEW}><DormAccessLogTab /></RequirePermission>} />
              <Route path="izinler" element={<RequirePermission permission={PERMISSIONS.DORM_VIEW}><DormLeavesTab /></RequirePermission>} />
            </Route>
            <Route path="yurt/yemek" element={<RequireAnyPermission permissions={[PERMISSIONS.DORM_VIEW, PERMISSIONS.DORM_MEALS]}><DormMealsPage /></RequireAnyPermission>} />
            <Route path="yurt/odalar" element={<RequirePermission permission={PERMISSIONS.DORM_VIEW}><DormRoomsPage /></RequirePermission>} />
            {/* Klinik (modül 68): ekranlar tesisin türünü de denetler (klinik değilse açıklama). */}
            <Route path="klinik" element={<Navigate to="/klinik/takvim" replace />} />
            <Route path="klinik/takvim" element={<RequirePermission permission={PERMISSIONS.CLINIC_VIEW}><ClinicCalendarPage /></RequirePermission>} />
            <Route path="klinik/hastalar" element={<RequirePermission permission={PERMISSIONS.CLINIC_VIEW}><ClinicPatientsPage /></RequirePermission>} />
            <Route path="klinik/hastalar/:id" element={<RequirePermission permission={PERMISSIONS.CLINIC_VIEW}><ClinicPatientDetailPage /></RequirePermission>} />
            <Route path="klinik/tedavi-planlari" element={<RequirePermission permission={PERMISSIONS.CLINIC_VIEW}><ClinicPlansPage /></RequirePermission>} />
            <Route path="klinik/tedavi-planlari/:id" element={<RequirePermission permission={PERMISSIONS.CLINIC_VIEW}><ClinicPlanDetailPage /></RequirePermission>} />
            <Route path="klinik/tanimlar" element={<RequirePermission permission={PERMISSIONS.CLINIC_VIEW}><ClinicSetupPage /></RequirePermission>} />
            <Route path="klinik/ayar" element={<RequirePermission permission={PERMISSIONS.CLINIC_MANAGE}><ClinicSettingsPage /></RequirePermission>} />
            {/* Apart / rezidans (modül 64): ekranlar tesisin türünü de denetler (apart değilse açıklama). */}
            <Route path="apart" element={<Navigate to="/apart/daireler" replace />} />
            <Route path="apart/daireler" element={<RequirePermission permission={PERMISSIONS.APARTMENT_VIEW}><ApartmentUnitsPage /></RequirePermission>} />
            <Route path="apart/sozlesmeler" element={<RequirePermission permission={PERMISSIONS.APARTMENT_VIEW}><ApartmentLeasesPage /></RequirePermission>} />
            <Route path="apart/sozlesmeler/:id" element={<RequirePermission permission={PERMISSIONS.APARTMENT_VIEW}><ApartmentLeaseDetailPage /></RequirePermission>} />
            <Route path="apart/sayaclar" element={<RequirePermission permission={PERMISSIONS.APARTMENT_VIEW}><ApartmentMetersPage /></RequirePermission>} />
            <Route path="apart/ayar" element={<RequirePermission permission={PERMISSIONS.APARTMENT_MANAGE}><ApartmentSettingsPage /></RequirePermission>} />
            {/* Devremülk (modül 66): ekranlar tesisin türünü de denetler (devremülk değilse açıklama). */}
            <Route path="devremulk" element={<Navigate to="/devremulk/malikler" replace />} />
            <Route path="devremulk/malikler" element={<RequirePermission permission={PERMISSIONS.TIMESHARE_VIEW}><TimeshareOwnersPage /></RequirePermission>} />
            <Route path="devremulk/malikler/:id" element={<RequirePermission permission={PERMISSIONS.TIMESHARE_VIEW}><TimeshareOwnerDetailPage /></RequirePermission>} />
            <Route path="devremulk/takvim" element={<RequirePermission permission={PERMISSIONS.TIMESHARE_VIEW}><TimeshareCalendarPage /></RequirePermission>} />
            <Route path="devremulk/takas" element={<RequirePermission permission={PERMISSIONS.TIMESHARE_VIEW}><TimeshareSwapsPage /></RequirePermission>} />
            <Route path="devremulk/puan" element={<RequirePermission permission={PERMISSIONS.TIMESHARE_VIEW}><TimesharePointsPage /></RequirePermission>} />
            <Route path="devremulk/aidat" element={<RequirePermission permission={PERMISSIONS.TIMESHARE_VIEW}><TimeshareDuesPage /></RequirePermission>} />
            <Route path="devremulk/ayar" element={<RequirePermission permission={PERMISSIONS.TIMESHARE_VIEW}><TimeshareSettingsPage /></RequirePermission>} />
            {/* Marina (modül 67): ekranlar tesisin türünü de denetler (marina değilse açıklama). */}
            <Route path="marina" element={<Navigate to="/marina/plan" replace />} />
            <Route path="marina/plan" element={<RequirePermission permission={PERMISSIONS.MARINA_VIEW}><MarinaPlanPage /></RequirePermission>} />
            <Route path="marina/tekneler" element={<RequirePermission permission={PERMISSIONS.MARINA_VIEW}><MarinaBoatsPage /></RequirePermission>} />
            <Route path="marina/tekneler/:id" element={<RequirePermission permission={PERMISSIONS.MARINA_VIEW}><MarinaBoatDetailPage /></RequirePermission>} />
            <Route path="marina/sozlesmeler" element={<RequirePermission permission={PERMISSIONS.MARINA_VIEW}><MarinaContractsPage /></RequirePermission>} />
            <Route path="marina/sozlesmeler/:id" element={<RequirePermission permission={PERMISSIONS.MARINA_VIEW}><MarinaContractDetailPage /></RequirePermission>} />
            <Route path="marina/sayac" element={<RequirePermission permission={PERMISSIONS.MARINA_VIEW}><MarinaMeterSection /></RequirePermission>}>
              <Route index element={<MarinaMeterIndex />} />
              <Route path="tur" element={<RequirePermission permission={PERMISSIONS.MARINA_OPERATE}><MarinaMeterRoundTab /></RequirePermission>} />
              <Route path="gecmis" element={<MarinaReadingsTab />} />
            </Route>
            <Route path="marina/hizmetler" element={<RequirePermission permission={PERMISSIONS.MARINA_VIEW}><MarinaOrdersPage /></RequirePermission>} />
            <Route path="marina/tanimlar" element={<RequirePermission permission={PERMISSIONS.MARINA_VIEW}><MarinaDefinitionSection /></RequirePermission>}>
              <Route index element={<MarinaDefinitionIndex />} />
              <Route path="iskeleler" element={<MarinaPiersTab />} />
              <Route path="tarifeler" element={<MarinaTariffsTab />} />
              <Route path="hizmet-listesi" element={<MarinaServiceCatalogTab />} />
              <Route path="ayarlar" element={<MarinaSettingsTab />} />
            </Route>
            <Route
              path="entegrasyonlar/uygulamalar/:clientId"
              element={
                <RequirePermission permission={PERMISSIONS.INTEGRATIONS_VIEW}>
                  <ApiClientPage />
                </RequirePermission>
              }
            />
            <Route
              path="aktorler"
              element={
                <RequirePermission permission={PERMISSIONS.ACTORS_VIEW}>
                  <ActorsPage />
                </RequirePermission>
              }
            />
            <Route
              path="aktorler/:name"
              element={
                <RequirePermission permission={PERMISSIONS.ACTORS_VIEW}>
                  <ActorDetailPage />
                </RequirePermission>
              }
            />
            <Route
              path="rezervasyonlar"
              element={
                <RequirePermission permission={PERMISSIONS.RESERVATIONS_VIEW}>
                  <ReservationsPage />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/rezervasyonlar/liste" replace />} />
              <Route path="liste" element={<ReservationListTab />} />
              <Route
                path="yeni"
                element={
                  <RequirePermission permission={PERMISSIONS.RESERVATIONS_MANAGE}>
                    <NewReservationTab />
                  </RequirePermission>
                }
              />
              <Route path="bekleme-listesi" element={<WaitlistTab />} />
              <Route path=":reservationId" element={<ReservationDetailPage />} />
            </Route>
            {/* Grup dosyaları (modül 30): rooming list, toplu oda atama / giriş / çıkış. */}
            <Route
              path="gruplar"
              element={
                <RequirePermission permission={PERMISSIONS.RESERVATIONS_VIEW}>
                  <GroupsPage />
                </RequirePermission>
              }
            />
            <Route
              path="gruplar/:groupId"
              element={
                <RequirePermission permission={PERMISSIONS.RESERVATIONS_VIEW}>
                  <GroupFilePage />
                </RequirePermission>
              }
            />
            {/* Satış CRM (modül 36): fırsat panosu + dosyası. */}
            <Route
              path="satis"
              element={
                <RequirePermission permission={PERMISSIONS.SALES_VIEW}>
                  <SalesBoardPage />
                </RequirePermission>
              }
            />
            <Route
              path="satis/kontak-kisiler"
              element={
                <RequirePermission permission={PERMISSIONS.SALES_VIEW}>
                  <ContactPersonsPage />
                </RequirePermission>
              }
            />
            <Route
              path="satis/:leadId"
              element={
                <RequirePermission permission={PERMISSIONS.SALES_VIEW}>
                  <SalesLeadPage />
                </RequirePermission>
              }
            />
            {/* Modül 70: tahliye listesi ve çevrimdışı ön büro, ön büro kabuğunun dışında (özet kutuları canlı veri ister, yazdırılmasın). */}
            <Route
              path="on-buro/tahliye"
              element={
                <RequirePermission permission={PERMISSIONS.STAYS_VIEW}>
                  <EvacuationPage />
                </RequirePermission>
              }
            />
            <Route
              path="on-buro/cevrimdisi"
              element={
                <RequirePermission permission={PERMISSIONS.STAYS_VIEW}>
                  <OfflineDeskPage />
                </RequirePermission>
              }
            />
            <Route
              path="on-buro"
              element={
                <RequirePermission permission={PERMISSIONS.STAYS_VIEW}>
                  <FrontDeskPage />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/on-buro/gelecekler" replace />} />
              <Route path="gelecekler" element={<ArrivalsTab />} />
              <Route path="gidecekler" element={<DeparturesTab />} />
              <Route path="konaklayanlar" element={<InHouseTab />} />
              <Route
                path="online-check-in"
                element={
                  <RequirePermission permission={PERMISSIONS.GUEST_PORTAL_VIEW}>
                    <OnlineCheckinTab />
                  </RequirePermission>
                }
              />
              <Route
                path="online-check-in/ayarlar"
                element={
                  <RequirePermission permission={PERMISSIONS.GUEST_PORTAL_VIEW}>
                    <GuestPortalSettingsPage />
                  </RequirePermission>
                }
              />
            </Route>
            <Route path="oda-plani" element={<RoomPlanPage />} />
            <Route
              path="folyolar"
              element={
                <RequirePermission permission={PERMISSIONS.FOLIO_VIEW}>
                  <FoliosPage />
                </RequirePermission>
              }
            />
            <Route
              path="folyolar/:reservationId"
              element={
                <RequirePermission permission={PERMISSIONS.FOLIO_VIEW}>
                  <StayFolioPage />
                </RequirePermission>
              }
            />
            <Route
              path="musteri-hesaplari"
              element={
                <RequirePermission permission={PERMISSIONS.FOLIO_VIEW}>
                  <HouseAccountsPage />
                </RequirePermission>
              }
            />
            <Route
              path="musteri-hesaplari/:accountId"
              element={
                <RequirePermission permission={PERMISSIONS.FOLIO_VIEW}>
                  <HouseAccountPage />
                </RequirePermission>
              }
            />
            <Route
              path="kasa"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.CASH_VIEW, PERMISSIONS.EXCHANGE_RATES_MANAGE]}>
                  <CashPage />
                </RequireAnyPermission>
              }
            >
              <Route index element={<CashIndex />} />
              <Route
                path="gun"
                element={
                  <RequirePermission permission={PERMISSIONS.CASH_VIEW}>
                    <CashDayTab />
                  </RequirePermission>
                }
              />
              <Route path="kurlar" element={<ExchangeRatesTab />} />
            </Route>
            <Route
              path="ek-hizmetler"
              element={
                <RequireAnyPermission
                  permissions={[PERMISSIONS.EXTRAS_VIEW, PERMISSIONS.MINIBAR_POST, PERMISSIONS.LAUNDRY_POST, PERMISSIONS.EXTRAS_MANAGE]}
                >
                  <ExtrasPage />
                </RequireAnyPermission>
              }
            >
              <Route index element={<ExtrasIndex />} />
              <Route
                path="minibar"
                element={
                  <RequirePermission permission={PERMISSIONS.MINIBAR_POST}>
                    <MinibarEntryTab />
                  </RequirePermission>
                }
              />
              <Route
                path="minibar-kayitlari"
                element={
                  <RequirePermission permission={PERMISSIONS.EXTRAS_VIEW}>
                    <MinibarRecordsTab />
                  </RequirePermission>
                }
              />
              <Route
                path="camasir"
                element={
                  <RequirePermission permission={PERMISSIONS.EXTRAS_VIEW}>
                    <LaundryTab />
                  </RequirePermission>
                }
              />
              <Route
                path="rapor"
                element={
                  <RequirePermission permission={PERMISSIONS.EXTRAS_VIEW}>
                    <ExtrasReportTab />
                  </RequirePermission>
                }
              />
              <Route
                path="fiyatlar"
                element={
                  <RequirePermission permission={PERMISSIONS.EXTRAS_MANAGE}>
                    <PriceListsTab />
                  </RequirePermission>
                }
              />
            </Route>
            <Route
              path="kat-hizmetleri"
              element={
                <RequirePermission permission={PERMISSIONS.HOUSEKEEPING_VIEW}>
                  <HousekeepingPage />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/kat-hizmetleri/gorevler" replace />} />
              <Route path="gorevler" element={<HousekeepingTasksTab />} />
              <Route
                path="gorevlerim"
                element={
                  <RequirePermission permission={PERMISSIONS.HOUSEKEEPING_OPERATE}>
                    <MyHousekeepingTasksTab />
                  </RequirePermission>
                }
              />
              <Route
                path="kontrol"
                element={
                  <RequirePermission permission={PERMISSIONS.HOUSEKEEPING_INSPECT}>
                    <HousekeepingInspectionTab />
                  </RequirePermission>
                }
              />
              <Route path="harita" element={<HousekeepingFloorMapTab />} />
            </Route>
            <Route
              path="kayip-esya"
              element={
                <RequirePermission permission={PERMISSIONS.LOST_ITEMS_VIEW}>
                  <LostItemsPage />
                </RequirePermission>
              }
            />
            <Route
              path="raporlar/gelir"
              element={
                <RequirePermission permission={PERMISSIONS.REPORTS_VIEW}>
                  <RevenueReportPage />
                </RequirePermission>
              }
            />
            {/* Rapor asistanı (modül 24): soru → tablo + grafik + yorum; kayıtlı raporlar AI'sız çalışır. */}
            <Route
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.REPORTS_ASK, PERMISSIONS.REPORTS_VIEW]}>
                  <ReportChatLayout />
                </RequireAnyPermission>
              }
            >
              <Route
                path="raporlar/asistan"
                element={
                  <RequirePermission permission={PERMISSIONS.REPORTS_ASK}>
                    <ReportChatPage />
                  </RequirePermission>
                }
              />
              <Route
                path="raporlar/kayitli"
                element={
                  <RequirePermission permission={PERMISSIONS.REPORTS_VIEW}>
                    <SavedReportsPage />
                  </RequirePermission>
                }
              />
              {/* Rapor tasarımcısı (modül 26): kaynak → sütun → filtre → grupla → önizle / kaydet / Excel. */}
              <Route
                path="raporlar/tasarim"
                element={
                  <RequirePermission permission={PERMISSIONS.REPORTS_VIEW}>
                    <ReportDesignerPage />
                  </RequirePermission>
                }
              />
              <Route
                path="raporlar/tasarim/:id"
                element={
                  <RequirePermission permission={PERMISSIONS.REPORTS_VIEW}>
                    <ReportDesignerPage />
                  </RequirePermission>
                }
              />
            </Route>
            {/* Eski sistemden geçiş (modül 69): misafir ve gelecek rezervasyon aktarımı. */}
            <Route path="goc" element={<RequirePermission permission={PERMISSIONS.SETTINGS_MANAGE}><MigrationProjectsPage /></RequirePermission>} />
            <Route path="goc/:projectId" element={<RequirePermission permission={PERMISSIONS.SETTINGS_MANAGE}><MigrationProjectPage /></RequirePermission>} />
            {/* Excel'den toplu yükleme (modül 26): misafir listesi, fiyat planı. */}
            <Route
              path="ice-aktar"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.GUESTS_MANAGE, PERMISSIONS.SETTINGS_MANAGE]}>
                  <DataImportPage />
                </RequireAnyPermission>
              }
            />
            <Route
              path="gun-kapanis"
              element={
                <RequirePermission permission={PERMISSIONS.NIGHT_AUDIT_VIEW}>
                  <NightAuditPage />
                </RequirePermission>
              }
            />
            <Route
              path="gun-kapanis/gecmis"
              element={
                <RequirePermission permission={PERMISSIONS.NIGHT_AUDIT_VIEW}>
                  <ClosureHistoryPage />
                </RequirePermission>
              }
            />
            <Route path="teknik-servis" element={<RequirePermission permission={PERMISSIONS.MAINTENANCE_VIEW}><MaintenancePage /></RequirePermission>} />
            <Route path="teknik-servis/yeni" element={<RequirePermission permission={PERMISSIONS.MAINTENANCE_OPERATE}><TicketFormPage /></RequirePermission>} />
            <Route path="teknik-servis/benim" element={<RequirePermission permission={PERMISSIONS.MAINTENANCE_VIEW}><TechnicianPage /></RequirePermission>} />
            <Route path="teknik-servis/planlama" element={<RequirePermission permission={PERMISSIONS.MAINTENANCE_MANAGE}><PlansPage /></RequirePermission>} />
            <Route path="teknik-servis/:id" element={<RequirePermission permission={PERMISSIONS.MAINTENANCE_VIEW}><TicketDetailPage /></RequirePermission>} />
            <Route path="misafirler" element={<RequirePermission permission={PERMISSIONS.GUESTS_VIEW}><GuestsPage /></RequirePermission>} />
            <Route path="kvkk" element={<RequirePermission permission={PERMISSIONS.PRIVACY_VIEW}><PrivacyPage /></RequirePermission>}>
              <Route index element={<PrivacyRequestsTab />} />
              <Route path="saklama" element={<PrivacyRetentionTab />} />
              <Route path="tutanaklar" element={<PrivacyRecordsTab />} />
            </Route>
            <Route path="misafirler/:id" element={<RequirePermission permission={PERMISSIONS.GUESTS_VIEW}><GuestCardPage /></RequirePermission>} />
            <Route path="butce" element={<Navigate to="/butce/plan" replace />} />
            <Route
              path="butce/plan"
              element={
                <RequirePermission permission={PERMISSIONS.BUDGET_VIEW}>
                  <BudgetPage />
                </RequirePermission>
              }
            />
            <Route
              path="butce/gerceklesen"
              element={
                <RequirePermission permission={PERMISSIONS.BUDGET_VIEW}>
                  <ExpenseActualsPage />
                </RequirePermission>
              }
            />
            <Route
              path="butce/sapma"
              element={
                <RequirePermission permission={PERMISSIONS.BUDGET_VIEW}>
                  <VariancePage />
                </RequirePermission>
              }
            />
            {/* Acente ve kontrat (modül 29): kontrat adresi, acente sekmelerinden önce (statik parça önce eşleşir). */}
            <Route
              path="acenteler"
              element={
                <RequirePermission permission={PERMISSIONS.AGENCIES_VIEW}>
                  <AgenciesPage />
                </RequirePermission>
              }
            />
            <Route
              path="acenteler/kontrat/:contractId"
              element={
                <RequirePermission permission={PERMISSIONS.AGENCIES_VIEW}>
                  <ContractPage />
                </RequirePermission>
              }
            />
            <Route
              path="acenteler/:agencyId"
              element={
                <RequirePermission permission={PERMISSIONS.AGENCIES_VIEW}>
                  <AgencyPage />
                </RequirePermission>
              }
            >
              <Route index element={<AgencyOverviewTab />} />
              <Route path="kontratlar" element={<AgencyContractsTab />} />
              <Route path="kota" element={<AgencyAllotmentsTab />} />
              <Route path="cari" element={<AgencyAccountTab />} />
              <Route
                path="prim"
                element={
                  <RequirePermission permission={PERMISSIONS.AGENCY_BONUS_VIEW}>
                    <AgencyBonusTab />
                  </RequirePermission>
                }
              />
            </Route>
            {/* Acente bonusu (modül 35): "yeni", "kural" ve "hak-edis/:id" sekme kabuğunun dışında. */}
            <Route
              path="acente-primleri"
              element={
                <RequirePermission permission={PERMISSIONS.AGENCY_BONUS_VIEW}>
                  <AgencyBonusLayout />
                </RequirePermission>
              }
            >
              <Route index element={<BonusRulesTab />} />
              <Route path="hak-edis" element={<BonusSettlementsTab />} />
            </Route>
            <Route
              path="acente-primleri/yeni"
              element={
                <RequirePermission permission={PERMISSIONS.AGENCY_BONUS_MANAGE}>
                  <NewBonusRulePage />
                </RequirePermission>
              }
            />
            <Route
              path="acente-primleri/kural/:ruleId"
              element={
                <RequirePermission permission={PERMISSIONS.AGENCY_BONUS_VIEW}>
                  <BonusRulePage />
                </RequirePermission>
              }
            />
            <Route
              path="acente-primleri/kural/:ruleId/duzenle"
              element={
                <RequirePermission permission={PERMISSIONS.AGENCY_BONUS_MANAGE}>
                  <EditBonusRulePage />
                </RequirePermission>
              }
            />
            <Route
              path="acente-primleri/hak-edis/:bonusId"
              element={
                <RequirePermission permission={PERMISSIONS.AGENCY_BONUS_VIEW}>
                  <BonusSettlementPage />
                </RequirePermission>
              }
            />
            {/* Banket / etkinlik (modül 37): "yeni" ve "odeme/:id" statik parçaları kimlikli yoldan önce eşleşir. */}
            <Route
              path="etkinlikler"
              element={
                <RequirePermission permission={PERMISSIONS.BANQUET_VIEW}>
                  <BanquetLayout />
                </RequirePermission>
              }
            >
              <Route index element={<BanquetEventsTab />} />
              <Route path="takvim" element={<BanquetCalendarTab />} />
              <Route path="tanimlar" element={<BanquetSetupTab />} />
              {/* Banket F&B (modül 43): set menüler, malzeme ihtiyacı, mutfak üretim planı. */}
              <Route path="menuler" element={<BanquetMenusTab />} />
              <Route path="malzeme" element={<BanquetNeedsTab />} />
              <Route path="mutfak-plani" element={<BanquetProductionTab />} />
            </Route>
            <Route
              path="etkinlikler/yeni"
              element={
                <RequirePermission permission={PERMISSIONS.BANQUET_MANAGE}>
                  <NewEventPage />
                </RequirePermission>
              }
            />
            <Route
              path="etkinlikler/odeme/:paymentId"
              element={
                <RequirePermission permission={PERMISSIONS.BANQUET_VIEW}>
                  <EventPaymentRedirect />
                </RequirePermission>
              }
            />
            <Route
              path="etkinlikler/:eventId"
              element={
                <RequirePermission permission={PERMISSIONS.BANQUET_VIEW}>
                  <BanquetEventPage />
                </RequirePermission>
              }
            />
            {/* Restoran POS (modül 39): sekmeli kabuk; adisyon ve vardiya ekranı kabuğun dışında, tam genişlik. */}
            <Route
              path="pos"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT, PERMISSIONS.POS_SETUP]}>
                  <PosLayout />
                </RequireAnyPermission>
              }
            >
              <Route index element={<PosHome />} />
              <Route
                path="masalar"
                element={
                  <RequirePermission permission={PERMISSIONS.POS_OPERATE}>
                    <PosTerminalPage />
                  </RequirePermission>
                }
              />
              {/* Oda servisi (modül 41): pano, hazırlık listesi, geçmiş, rapor kabuğun içinde. */}
              <Route
                path="oda-servisi"
                element={
                  <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                    <RoomServiceBoardPage />
                  </RequireAnyPermission>
                }
              />
              <Route
                path="oda-servisi/hazirlik"
                element={
                  <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                    <RoomServicePrepPage />
                  </RequireAnyPermission>
                }
              />
              <Route
                path="oda-servisi/gecmis"
                element={
                  <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                    <RoomServiceHistoryPage />
                  </RequireAnyPermission>
                }
              />
              <Route
                path="oda-servisi/rapor"
                element={
                  <RequirePermission permission={PERMISSIONS.POS_REPORT}>
                    <RoomServiceReportPage />
                  </RequirePermission>
                }
              />
              {/* Paket servis (modül 42): pano ve geçmiş kabuğun içinde. */}
              <Route
                path="paket"
                element={
                  <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                    <DeliveryBoardPage />
                  </RequireAnyPermission>
                }
              />
              <Route
                path="paket/gecmis"
                element={
                  <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                    <DeliveryHistoryPage />
                  </RequireAnyPermission>
                }
              />
              {/* Online sipariş sayfasının ayarı (modül 42'nin public sayfası). */}
              <Route
                path="paket/online"
                element={
                  <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT, PERMISSIONS.POS_SETUP]}>
                    <OnlineOrderSettingsPage />
                  </RequireAnyPermission>
                }
              />
              <Route
                path="adisyonlar"
                element={
                  <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                    <PosChecksPage />
                  </RequireAnyPermission>
                }
              />
              <Route
                path="vardiyalar"
                element={
                  <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                    <PosShiftsPage />
                  </RequireAnyPermission>
                }
              />
              <Route
                path="vardiyalar/:shiftId"
                element={
                  <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                    <PosShiftPage />
                  </RequireAnyPermission>
                }
              />
              <Route
                path="rapor"
                element={
                  <RequirePermission permission={PERMISSIONS.POS_REPORT}>
                    <PosSalesReportPage />
                  </RequirePermission>
                }
              />
              <Route
                path="tanimlar"
                element={
                  <RequirePermission permission={PERMISSIONS.POS_SETUP}>
                    <PosSetupPage />
                  </RequirePermission>
                }
              />
            </Route>
            {/* Paket sipariş formu ve sipariş ekranı (modül 42) tam genişlik. */}
            <Route
              path="pos/paket/yeni"
              element={
                <RequirePermission permission={PERMISSIONS.POS_OPERATE}>
                  <DeliveryOrderForm />
                </RequirePermission>
              }
            />
            <Route
              path="pos/paket/siparis/:orderId"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                  <DeliveryOrderPage />
                </RequireAnyPermission>
              }
            />
            {/* Mutfak ekranı (modül 40): mutfak tabletinde açık duran pano, kabuksuz tam genişlik. */}
            <Route
              path="pos/mutfak-ekrani"
              element={
                <RequirePermission permission={PERMISSIONS.POS_OPERATE}>
                  <KitchenDisplayPage />
                </RequirePermission>
              }
            />
            {/* Oda servisi siparişi ve formu tam genişlik; tepsi listesi POS dışında (kat hizmetleri de toplar). */}
            <Route
              path="pos/oda-servisi/yeni"
              element={
                <RequirePermission permission={PERMISSIONS.POS_OPERATE}>
                  <RoomServiceOrderForm />
                </RequirePermission>
              }
            />
            <Route
              path="pos/oda-servisi/siparis/:orderId"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                  <RoomServiceOrderPage />
                </RequireAnyPermission>
              }
            />
            {/* Mutfak (38'in reçete kısmı — modül 43): reçeteler ve malzeme kartları; reçete ekranı kabuğun dışında. */}
            <Route
              path="mutfak"
              element={
                <RequirePermission permission={PERMISSIONS.RECIPES_VIEW}>
                  <KitchenLayout />
                </RequirePermission>
              }
            >
              <Route index element={<RecipesPage />} />
              <Route path="malzemeler" element={<StockItemsPage />} />
            </Route>
            <Route
              path="mutfak/receteler/yeni"
              element={
                <RequirePermission permission={PERMISSIONS.RECIPES_MANAGE}>
                  <RecipeEditorPage />
                </RequirePermission>
              }
            />
            <Route
              path="mutfak/receteler/:recipeId"
              element={
                <RequirePermission permission={PERMISSIONS.RECIPES_VIEW}>
                  <RecipeEditorPage />
                </RequirePermission>
              }
            />
            {/* Satın alma (modül 43 / 45): talep → teklif karşılaştırma → sipariş → mal kabul. */}
            <Route
              path="satin-alma"
              element={
                <RequirePermission permission={PERMISSIONS.PURCHASING_VIEW}>
                  <PurchasingLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="talepler" replace />} />
              <Route path="talepler" element={<PurchaseRequestsPage />} />
              <Route
                path="oneriler"
                element={
                  <RequireAnyPermission permissions={[PERMISSIONS.PURCHASING_REQUEST, PERMISSIONS.PURCHASING_MANAGE]}>
                    <SuggestionsPage />
                  </RequireAnyPermission>
                }
              />
              <Route path="acik-satirlar" element={<OpenLinesPage />} />
              <Route path="teklif-turlari" element={<RoundsPage />} />
              <Route path="siparisler" element={<OrdersPage />} />
              <Route path="mal-kabul" element={<ReceiptsPage />} />
              <Route path="tedarikciler" element={<SuppliersPage />} />
            </Route>
            <Route
              path="satin-alma/teklif-turlari/:roundId"
              element={
                <RequirePermission permission={PERMISSIONS.PURCHASING_VIEW}>
                  <RoundPage />
                </RequirePermission>
              }
            />
            <Route
              path="satin-alma/siparisler/:orderId"
              element={
                <RequirePermission permission={PERMISSIONS.PURCHASING_VIEW}>
                  <OrderPage />
                </RequirePermission>
              }
            />
            <Route
              path="satin-alma/mal-kabul/:receiptId"
              element={
                <RequirePermission permission={PERMISSIONS.PURCHASING_VIEW}>
                  <ReceiptPage />
                </RequirePermission>
              }
            />
            {/* Stok (modül 45 + 44): mevcut, hareketler (elle hareket), sayım (liste + ekran), maliyet raporu, depolar (+ satış noktası → depo). */}
            <Route
              path="stok"
              element={
                <RequirePermission permission={PERMISSIONS.STOCK_VIEW}>
                  <StockLayout />
                </RequirePermission>
              }
            >
              <Route index element={<StockLevelsPage />} />
              <Route path="hareketler" element={<StockMovementsPage />} />
              <Route path="sayim" element={<StockCountsPage />} />
              <Route path="sayim/:countId" element={<StockCountPage />} />
              <Route path="maliyet" element={<StockCostReportPage />} />
              <Route path="depolar" element={<WarehousesPage />} />
            </Route>
            {/* Demirbaş (modül 46): liste, sayım (etiket okutan personel de girer), amortisman, garanti, tanımlar; kart, QR bağlantısı, sayım ekranı. */}
            <Route
              path="demirbas"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.ASSETS_VIEW, PERMISSIONS.ASSETS_COUNT]}>
                  <AssetsLayout />
                </RequireAnyPermission>
              }
            >
              <Route
                index
                element={
                  <AssetsHome>
                    <AssetsPage />
                  </AssetsHome>
                }
              />
              <Route
                path="sayim"
                element={
                  <RequirePermission permission={PERMISSIONS.ASSETS_COUNT}>
                    <AssetCountsPage />
                  </RequirePermission>
                }
              />
              <Route
                path="amortisman"
                element={
                  <RequirePermission permission={PERMISSIONS.ASSETS_VIEW}>
                    <AssetDepreciationPage />
                  </RequirePermission>
                }
              />
              <Route
                path="garanti"
                element={
                  <RequirePermission permission={PERMISSIONS.ASSETS_VIEW}>
                    <AssetWarrantyPage />
                  </RequirePermission>
                }
              />
              <Route
                path="tanimlar"
                element={
                  <RequirePermission permission={PERMISSIONS.ASSETS_VIEW}>
                    <AssetDefinitionsPage />
                  </RequirePermission>
                }
              />
            </Route>
            <Route
              path="demirbas/sayim/:countId"
              element={
                <RequirePermission permission={PERMISSIONS.ASSETS_COUNT}>
                  <AssetCountPage />
                </RequirePermission>
              }
            />
            <Route
              path="demirbas/k/:code"
              element={
                <RequirePermission permission={PERMISSIONS.ASSETS_VIEW}>
                  <AssetQrRedirect />
                </RequirePermission>
              }
            />
            <Route
              path="demirbas/:assetId"
              element={
                <RequirePermission permission={PERMISSIONS.ASSETS_VIEW}>
                  <AssetPage />
                </RequirePermission>
              }
            />
            {/* Ön muhasebe (modül 47): cariler, yaşlandırma, kasa / banka, çek / senet, fişler, ayarlar. */}
            <Route
              path="muhasebe"
              element={
                <RequirePermission permission={PERMISSIONS.ACCOUNTING_VIEW}>
                  <AccountingLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="cariler" replace />} />
              <Route path="cariler" element={<AccountsPage />} />
              <Route path="yaslandirma" element={<AgingPage />} />
              <Route path="kasa-banka" element={<TreasuryPage />} />
              <Route path="cek-senet" element={<InstrumentsPage />} />
              <Route path="fisler" element={<VouchersPage />} />
              <Route path="ayarlar" element={<AccountingSettingsPage />} />
            </Route>
            <Route
              path="muhasebe/cariler/:accountId"
              element={
                <RequirePermission permission={PERMISSIONS.ACCOUNTING_VIEW}>
                  <AccountPage />
                </RequirePermission>
              }
            />
            {/* Genel muhasebe (modül 48): mizan, yevmiye, hesap planı, kurallar, ayarlar; fiş ve hesap ekstresi ayrı. */}
            <Route
              path="genel-muhasebe"
              element={
                <RequirePermission permission={PERMISSIONS.LEDGER_VIEW}>
                  <LedgerLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="mizan" replace />} />
              <Route path="mizan" element={<TrialBalancePage />} />
              <Route path="yevmiye" element={<JournalsPage />} />
              <Route path="hesap-plani" element={<ChartPage />} />
              <Route path="kurallar" element={<RulesPage />} />
              <Route path="ayarlar" element={<LedgerSettingsPage />} />
              <Route path="e-defter" element={<EDefterPage />} />
              <Route path="e-defter/ayarlar" element={<EDefterSettingsPage />} />
              <Route path="dis-aktarim" element={<AccountingExportPage />} />
              <Route path="dis-aktarim/ayarlar" element={<AccountingExportSettingsPage />} />
            </Route>
            <Route
              path="genel-muhasebe/yevmiye/:journalId"
              element={
                <RequirePermission permission={PERMISSIONS.LEDGER_VIEW}>
                  <JournalPage />
                </RequirePermission>
              }
            />
            <Route
              path="genel-muhasebe/hesaplar/:accountId"
              element={
                <RequirePermission permission={PERMISSIONS.LEDGER_VIEW}>
                  <GlAccountPage />
                </RequirePermission>
              }
            />
            {/* Anket ve memnuniyet (modül 55): rapor, cevaplar, takip, sorular, ayarlar. */}
            <Route
              path="anketler"
              element={
                <RequirePermission permission={PERMISSIONS.SURVEYS_VIEW}>
                  <SurveysLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="rapor" replace />} />
              <Route path="rapor" element={<SurveyReportPage />} />
              <Route path="cevaplar" element={<SurveyResponsesPage />} />
              <Route path="takip" element={<FollowUpsPage />} />
              <Route path="takip/:followUpId" element={<FollowUpPage />} />
              <Route path="tasarim" element={<SurveyDesignPage />} />
              <Route path="ayarlar" element={<SurveySettingsPage />} />
            </Route>
            {/* Misafir yorumları (modül 54): liste, ayrıntı, trend. */}
            <Route
              path="yorumlar"
              element={
                <RequirePermission permission={PERMISSIONS.REVIEWS_VIEW}>
                  <ReviewsLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/yorumlar/liste" replace />} />
              <Route path="liste" element={<ReviewsPage />} />
              <Route path="liste/:reviewId" element={<ReviewPage />} />
              <Route path="trend" element={<ReviewTrendsPage />} />
            </Route>
            {/* Spa ve spor salonu (modül 57): takvim, randevular, dersler, rapor, tanımlar, ayarlar. */}
            <Route
              path="spa"
              element={
                <RequirePermission permission={PERMISSIONS.SPA_VIEW}>
                  <SpaLayout />
                </RequirePermission>
              }
            >
              <Route index element={<SpaCalendarPage />} />
              <Route path="randevular" element={<SpaAppointmentsPage />} />
              <Route path="randevular/:appointmentId" element={<SpaAppointmentPage />} />
              <Route path="dersler" element={<SpaSessionsPage />} />
              <Route path="dersler/:sessionId" element={<SpaSessionPage />} />
              <Route path="rapor" element={<SpaReportPage />} />
              <Route path="tanimlar" element={<SpaSetupPage />} />
              <Route path="ayarlar" element={<SpaSettingsPage />} />
            </Route>
            {/* Onay ekranından spa ödemesinin randevusuna geçiş. */}
            <Route
              path="spa-odeme/:paymentId"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.SPA_VIEW, PERMISSIONS.APPROVALS_VIEW]}>
                  <SpaPaymentRedirect />
                </RequireAnyPermission>
              }
            />
            {/* Faturalar (modül 16 çekirdeği + 49): faturalanacaklar, taslaklar, kesilenler, ayarlar; fatura ekranı. */}
            <Route
              path="faturalar"
              element={
                <RequirePermission permission={PERMISSIONS.INVOICES_VIEW}>
                  <InvoicingLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="faturalanacaklar" replace />} />
              <Route path="faturalanacaklar" element={<InvoiceablesPage />} />
              <Route path="taslaklar" element={<InvoiceDraftsPage />} />
              <Route path="liste" element={<InvoicesPage />} />
              <Route
                path="ayarlar"
                element={
                  <RequirePermission permission={PERMISSIONS.INVOICES_SETUP}>
                    <InvoiceSettingsPage />
                  </RequirePermission>
                }
              />
            </Route>
            <Route
              path="faturalar/:invoiceId"
              element={
                <RequirePermission permission={PERMISSIONS.INVOICES_VIEW}>
                  <InvoicePage />
                </RequirePermission>
              }
            />
            {/* Personel ve bordro (modül 51): personel kartları; bordrolar, puantaj ve kalemler, servis payı, ayarlar; bordro ekranı. */}
            <Route
              path="personel"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.EMPLOYEES_VIEW, PERMISSIONS.PAYROLL_VIEW]}>
                  <EmployeesPage />
                </RequireAnyPermission>
              }
            />
            <Route
              path="personel/:employeeId"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.EMPLOYEES_VIEW, PERMISSIONS.PAYROLL_VIEW]}>
                  <EmployeePage />
                </RequireAnyPermission>
              }
            />
            <Route
              path="bordro"
              element={
                <RequirePermission permission={PERMISSIONS.PAYROLL_VIEW}>
                  <PayrollLayout />
                </RequirePermission>
              }
            >
              <Route index element={<PayrollRunsPage />} />
              <Route path="puantaj" element={<PayrollAttendancePage />} />
              <Route path="servis-payi" element={<ServiceChargePage />} />
              <Route path="ayarlar" element={<PayrollSettingsPage />} />
            </Route>
            <Route
              path="bordro/:runId"
              element={
                <RequirePermission permission={PERMISSIONS.PAYROLL_VIEW}>
                  <PayrollRunPage />
                </RequirePermission>
              }
            />
            {/* Sadakat programı (modül 56): üyeler, ayarlar; hesap sayfası kabuğun dışında. */}
            <Route
              path="sadakat"
              element={
                <RequirePermission permission={PERMISSIONS.LOYALTY_VIEW}>
                  <LoyaltyLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/sadakat/uyeler" replace />} />
              <Route path="uyeler" element={<LoyaltyMembersPage />} />
              <Route path="ayarlar" element={<LoyaltySettingsPage />} />
            </Route>
            <Route
              path="sadakat/uyeler/:accountId"
              element={
                <RequirePermission permission={PERMISSIONS.LOYALTY_VIEW}>
                  <LoyaltyAccountPage />
                </RequirePermission>
              }
            />
            {/* KBS kimlik bildirimi (modül 58): bildirimler (ayrıntı dahil), mutabakat, ayarlar. */}
            <Route
              path="kbs"
              element={
                <RequirePermission permission={PERMISSIONS.KBS_VIEW}>
                  <KbsLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/kbs/bildirimler" replace />} />
              <Route path="bildirimler" element={<KbsNotificationsPage />} />
              <Route path="bildirimler/:notificationId" element={<KbsNotificationPage />} />
              <Route path="mutabakat" element={<KbsReconciliationPage />} />
              <Route path="ayarlar" element={<KbsSettingsPage />} />
            </Route>
            {/* Donanım (modül 62): cihazlar (kilit, santral, POS), köprüler, kart / hat komutları. */}
            <Route
              path="donanim"
              element={
                <RequirePermission permission={PERMISSIONS.DEVICES_VIEW}>
                  <DevicesLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/donanim/cihazlar" replace />} />
              <Route path="cihazlar" element={<DevicesPage />} />
              <Route path="kopruler" element={<DeviceBridgesPage />} />
              <Route path="komutlar" element={<DeviceCommandsPage />} />
            </Route>
            {/* Sanal POS (modül 50): ödeme linkleri (ayrıntı dahil), ayarlar. */}
            <Route
              path="sanal-pos"
              element={
                <RequirePermission permission={PERMISSIONS.PAYMENT_GATEWAY_VIEW}>
                  <GatewayLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/sanal-pos/linkler" replace />} />
              <Route path="linkler" element={<GatewayLinksPage />} />
              <Route path="linkler/:linkId" element={<GatewayLinkPage />} />
              <Route path="ayarlar" element={<GatewaySettingsPage />} />
            </Route>
            {/* İK (modül 52): izinler, izin bakiyeleri, vardiya, puantaj, belgeler, ayarlar; personelin kendi sayfası ayrı. */}
            <Route
              path="ik/benim"
              element={
                <RequirePermission permission={PERMISSIONS.HR_SELF}>
                  <MyHrPage />
                </RequirePermission>
              }
            />
            <Route
              path="ik"
              element={
                <RequirePermission permission={PERMISSIONS.HR_VIEW}>
                  <HrLayout />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/ik/izinler" replace />} />
              <Route path="izinler" element={<HrLeavesPage />} />
              <Route path="izin-bakiyeleri" element={<HrLeaveBalancesPage />} />
              <Route path="vardiya" element={<HrShiftsPage />} />
              <Route path="puantaj" element={<HrTimesheetsPage />} />
              <Route path="belgeler" element={<HrDocumentsPage />} />
              <Route path="ayarlar" element={<HrSettingsPage />} />
            </Route>
            <Route
              path="muhasebe/fisler/:voucherId"
              element={
                <RequirePermission permission={PERMISSIONS.ACCOUNTING_VIEW}>
                  <VoucherPage />
                </RequirePermission>
              }
            />
            <Route
              path="satin-alma/talepler/:requestId"
              element={
                <RequirePermission permission={PERMISSIONS.PURCHASING_VIEW}>
                  <PurchaseRequestPage />
                </RequirePermission>
              }
            />
            <Route
              path="oda-servisi/tepsiler"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.REQUESTS_MANAGE]}>
                  <RoomServiceTraysPage />
                </RequireAnyPermission>
              }
            />
            <Route
              path="pos/adisyon/:checkId"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                  <PosCheckPage />
                </RequireAnyPermission>
              }
            />
            <Route
              path="pos/odeme/:paymentId"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                  <PosPaymentRedirect />
                </RequireAnyPermission>
              }
            />
            <Route
              path="pos/duzeltme/:adjustmentId"
              element={
                <RequireAnyPermission permissions={[PERMISSIONS.POS_OPERATE, PERMISSIONS.POS_REPORT]}>
                  <PosAdjustmentRedirect />
                </RequireAnyPermission>
              }
            />
            {/* Promosyon ve kupon (modül 31): "yeni" ve "rapor" statik parçaları kimlikli yoldan önce eşleşir. */}
            <Route
              path="promosyonlar"
              element={
                <RequirePermission permission={PERMISSIONS.PROMOTIONS_VIEW}>
                  <PromotionsLayout />
                </RequirePermission>
              }
            >
              <Route index element={<PromotionListTab />} />
              <Route path="rapor" element={<PromotionReportTab />} />
            </Route>
            <Route
              path="promosyonlar/yeni"
              element={
                <RequirePermission permission={PERMISSIONS.PROMOTIONS_MANAGE}>
                  <NewPromotionPage />
                </RequirePermission>
              }
            />
            <Route
              path="promosyonlar/:promotionId"
              element={
                <RequirePermission permission={PERMISSIONS.PROMOTIONS_VIEW}>
                  <PromotionPage />
                </RequirePermission>
              }
            >
              <Route index element={<PromotionRulesTab />} />
              <Route path="kuponlar" element={<PromotionCouponsTab />} />
              <Route path="kullanim" element={<PromotionUsageTab />} />
            </Route>
            {/* Kanal yönetimi (modül 33). */}
            <Route
              path="kanallar"
              element={
                <RequirePermission permission={PERMISSIONS.CHANNEL_MANAGER_VIEW}>
                  <ChannelListPage />
                </RequirePermission>
              }
            />
            <Route
              path="kanallar/:channelId"
              element={
                <RequirePermission permission={PERMISSIONS.CHANNEL_MANAGER_VIEW}>
                  <ChannelPage />
                </RequirePermission>
              }
            >
              <Route index element={<ChannelSettingsTab />} />
              <Route path="eslestirme" element={<ChannelMappingTab />} />
              <Route path="stop-sale" element={<ChannelStopSaleTab />} />
              <Route path="log" element={<ChannelLogTab />} />
              <Route path="rezervasyonlar" element={<ChannelBookingsTab />} />
            </Route>
            <Route
              path="kayip-esya/:id"
              element={
                <RequirePermission permission={PERMISSIONS.LOST_ITEMS_VIEW}>
                  <LostItemDetailPage />
                </RequirePermission>
              }
            />
            {/* Konuşma adreste: yenileyince açık kalır, bağlantı paylaşılabilir. */}
            <Route
              path="mesajlar/:conversationId?"
              element={
                <RequirePermission permission={PERMISSIONS.MESSAGES_VIEW}>
                  <MessagesPage />
                </RequirePermission>
              }
            />
            <Route
              path="istekler"
              element={
                <RequirePermission permission={PERMISSIONS.REQUESTS_VIEW}>
                  <GuestRequestsPage />
                </RequirePermission>
              }
            />
            <Route path="odalar" element={<RoomsPage />}>
              <Route index element={<Navigate to="/odalar/liste" replace />} />
              <Route path="liste" element={<RoomListTab />} />
              <Route path="musaitlik" element={<AvailabilityTab />} />
              <Route path="atama" element={<AssignmentTab />} />
            </Route>
            <Route
              path="onaylar"
              element={
                <RequirePermission permission={PERMISSIONS.APPROVALS_VIEW}>
                  <ApprovalsPage />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/onaylar/bekleyen" replace />} />
              <Route path="bekleyen" element={<ApprovalsPendingTab />} />
              <Route path="gecmis" element={<ApprovalsHistoryTab />} />
            </Route>
            <Route
              path="fiyat-onerileri"
              element={
                <RequirePermission permission={PERMISSIONS.APPROVALS_VIEW}>
                  <PriceSuggestionsPage />
                </RequirePermission>
              }
            />
            <Route
              path="bildirimler"
              element={
                <RequirePermission permission={PERMISSIONS.NOTIFICATIONS_VIEW}>
                  <NotificationsPage />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/bildirimler/gecmis" replace />} />
              <Route path="gecmis" element={<NotificationHistoryTab />} />
              <Route
                path="sablonlar"
                element={
                  <RequirePermission permission={PERMISSIONS.NOTIFICATIONS_MANAGE}>
                    <NotificationTemplatesTab />
                  </RequirePermission>
                }
              />
              <Route
                path="kanallar"
                element={
                  <RequirePermission permission={PERMISSIONS.NOTIFICATIONS_MANAGE}>
                    <NotificationChannelsTab />
                  </RequirePermission>
                }
              />
            </Route>
            <Route
              path="aktivite"
              element={
                <RequirePermission permission={PERMISSIONS.ACTIVITY_VIEW}>
                  <ActivityPage />
                </RequirePermission>
              }
            >
              <Route index element={<Navigate to="/aktivite/akis" replace />} />
              <Route path="akis" element={<LiveFeedTab />} />
              <Route path="olaylar" element={<EventsTab />} />
              <Route
                path="denetim"
                element={
                  <RequirePermission permission={PERMISSIONS.AUDIT_VIEW}>
                    <AuditTab />
                  </RequirePermission>
                }
              />
            </Route>
            <Route
              path="aktivite/zincir/:correlationId"
              element={
                <RequirePermission permission={PERMISSIONS.ACTIVITY_VIEW}>
                  <ChainPage />
                </RequirePermission>
              }
            />
            <Route
              path="aktivite/kayit/:entity/:entityId"
              element={
                <RequirePermission permission={PERMISSIONS.ACTIVITY_VIEW}>
                  <RecordChainsPage />
                </RequirePermission>
              }
            />
            {/* Paketim (modül 72): ayar görüntüleme izni olan herkes (zil uyarısı buraya bağlanır); yönetici ayar sekmeleriyle görür. */}
            <Route
              path="ayarlar/paketim"
              element={
                <RequirePermission permission={PERMISSIONS.SETTINGS_VIEW}>
                  <MyPackageRoute />
                </RequirePermission>
              }
            />
            <Route
              path="ayarlar"
              element={
                <RequireRole role="ADMIN">
                  <SettingsPage />
                </RequireRole>
              }
            >
              <Route index element={<Navigate to="/ayarlar/otel" replace />} />
              <Route element={<SettingsFormGate />}>
                <Route path="otel" element={<HotelInfoTab />} />
                <Route path="oda-tipleri" element={<RoomTypesTab />} />
                <Route path="vergiler" element={<TaxesTab />} />
                <Route path="sezonlar" element={<SeasonsTab />} />
                <Route path="fiyat-planlari" element={<RatePlansTab />} />
                <Route path="paketler" element={<PackagesTab />} />
                <Route path="dinamik-fiyat" element={<YieldSettingsTab />} />
                <Route path="genel" element={<GeneralTab />} />
              </Route>
              <Route
                path="kullanicilar"
                element={
                  <RequirePermission permission={PERMISSIONS.USERS_VIEW}>
                    <UsersTab />
                  </RequirePermission>
                }
              />
              <Route
                path="roller"
                element={
                  <RequirePermission permission={PERMISSIONS.ROLES_MANAGE}>
                    <RolePermissionsTab />
                  </RequirePermission>
                }
              />
              <Route
                path="guvenlik"
                element={
                  <RequirePermission permission={PERMISSIONS.USERS_VIEW}>
                    <SecurityTab />
                  </RequirePermission>
                }
              />
              <Route
                path="guvenlik-olaylari"
                element={
                  <RequirePermission permission={PERMISSIONS.AUDIT_VIEW}>
                    <SecurityEventsTab />
                  </RequirePermission>
                }
              />
              <Route
                path="ai"
                element={
                  <RequirePermission permission={PERMISSIONS.SETTINGS_VIEW}>
                    <AiAssistantTab />
                  </RequirePermission>
                }
              />
              <Route
                path="mesaj-kanallari"
                element={
                  <RequirePermission permission={PERMISSIONS.SETTINGS_VIEW}>
                    <MessagingChannelsTab />
                  </RequirePermission>
                }
              />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <UnlockedOnly>
        <ReauthHost />
        <ExportApprovalHost />
        <ToastHost />
      </UnlockedOnly>
    </>
  );
}
