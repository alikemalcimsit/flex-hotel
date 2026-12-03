import { mergeAreas } from './keys.js';
import trAuth from './tr/auth.js';
import trCash from './tr/cash.js';
import trCommon from './tr/common.js';
import trInvoices from './tr/invoices.js';
import trLayout from './tr/layout.js';
import trNav from './tr/nav.js';
import trPayments from './tr/payments.js';
import trFrontDesk from './tr/frontDesk.js';
import trReservations from './tr/reservations.js';
import trRoomPlan from './tr/roomPlan.js';
import trFolio from './tr/folio.js';
import enAuth from './en/auth.js';
import enCash from './en/cash.js';
import enCommon from './en/common.js';
import enInvoices from './en/invoices.js';
import enLayout from './en/layout.js';
import enNav from './en/nav.js';
import enPayments from './en/payments.js';
import enFrontDesk from './en/frontDesk.js';
import enReservations from './en/reservations.js';
import enRoomPlan from './en/roomPlan.js';
import enFolio from './en/folio.js';
import trAccounting from './tr/accounting.js';
import trActivity from './tr/activity.js';
import trActors from './tr/actors.js';
import trAgencies from './tr/agencies.js';
import trAgencyBonus from './tr/agencyBonus.js';
import trApartment from './tr/apartment.js';
import trApprovals from './tr/approvals.js';
import trAssets from './tr/assets.js';
import trBanquet from './tr/banquet.js';
import trBudget from './tr/budget.js';
import trChain from './tr/chain.js';
import trChannels from './tr/channels.js';
import trDashboard from './tr/dashboard.js';
import trDataImport from './tr/dataImport.js';
import trDevices from './tr/devices.js';
import trDormitory from './tr/dormitory.js';
import trExtras from './tr/extras.js';
import trGuestPortal from './tr/guestPortal.js';
import trGuests from './tr/guests.js';
import trGuide from './tr/guide.js';
import trHousekeeping from './tr/housekeeping.js';
import trHr from './tr/hr.js';
import trIntegrations from './tr/integrations.js';
import trKbs from './tr/kbs.js';
import trKitchen from './tr/kitchen.js';
import trLedger from './tr/ledger.js';
import trLostItems from './tr/lostItems.js';
import trLoyalty from './tr/loyalty.js';
import trMaintenance from './tr/maintenance.js';
import trMarina from './tr/marina.js';
import trMessages from './tr/messages.js';
import trNightAudit from './tr/nightAudit.js';
import trNotifications from './tr/notifications.js';
import trPaymentGateway from './tr/paymentGateway.js';
import trPayroll from './tr/payroll.js';
import trPos from './tr/pos.js';
import trPricing from './tr/pricing.js';
import trPromotions from './tr/promotions.js';
import trPurchasing from './tr/purchasing.js';
import trReportChat from './tr/reportChat.js';
import trReportDesigner from './tr/reportDesigner.js';
import trReports from './tr/reports.js';
import trRequests from './tr/requests.js';
import trReviews from './tr/reviews.js';
import trRooms from './tr/rooms.js';
import trSettings from './tr/settings.js';
import trSpa from './tr/spa.js';
import trStock from './tr/stock.js';
import trSurveys from './tr/surveys.js';
import trTasks from './tr/tasks.js';
import trComponents from './tr/components.js';
import trHome from './tr/home.js';
import trTimeshare from './tr/timeshare.js';
import trClinic from './tr/clinic.js';
import enAccounting from './en/accounting.js';
import enActivity from './en/activity.js';
import enActors from './en/actors.js';
import enAgencies from './en/agencies.js';
import enAgencyBonus from './en/agencyBonus.js';
import enApartment from './en/apartment.js';
import enApprovals from './en/approvals.js';
import enAssets from './en/assets.js';
import enBanquet from './en/banquet.js';
import enBudget from './en/budget.js';
import enChain from './en/chain.js';
import enChannels from './en/channels.js';
import enDashboard from './en/dashboard.js';
import enDataImport from './en/dataImport.js';
import enDevices from './en/devices.js';
import enDormitory from './en/dormitory.js';
import enExtras from './en/extras.js';
import enGuestPortal from './en/guestPortal.js';
import enGuests from './en/guests.js';
import enGuide from './en/guide.js';
import enHousekeeping from './en/housekeeping.js';
import enHr from './en/hr.js';
import enIntegrations from './en/integrations.js';
import enKbs from './en/kbs.js';
import enKitchen from './en/kitchen.js';
import enLedger from './en/ledger.js';
import enLostItems from './en/lostItems.js';
import enLoyalty from './en/loyalty.js';
import enMaintenance from './en/maintenance.js';
import enMarina from './en/marina.js';
import enMessages from './en/messages.js';
import enNightAudit from './en/nightAudit.js';
import enNotifications from './en/notifications.js';
import enPaymentGateway from './en/paymentGateway.js';
import enPayroll from './en/payroll.js';
import enPos from './en/pos.js';
import enPricing from './en/pricing.js';
import enPromotions from './en/promotions.js';
import enPurchasing from './en/purchasing.js';
import enReportChat from './en/reportChat.js';
import enReportDesigner from './en/reportDesigner.js';
import enReports from './en/reports.js';
import enRequests from './en/requests.js';
import enReviews from './en/reviews.js';
import enRooms from './en/rooms.js';
import enSettings from './en/settings.js';
import enSpa from './en/spa.js';
import enStock from './en/stock.js';
import enSurveys from './en/surveys.js';
import enTasks from './en/tasks.js';
import enComponents from './en/components.js';
import enHome from './en/home.js';
import enTimeshare from './en/timeshare.js';
import enClinic from './en/clinic.js';

/**
 * Alan dosyaları. Yeni alan: `tr/<alan>.js` + `en/<alan>.js` yazın, ikisini de buraya ekleyin (aynı adla).
 * Alan adı anahtarın ilk parçasıdır (`frontDesk.arrivals.title` → `frontDesk`); test bunu ve TR = EN anahtar
 * kümesini denetler.
 */
export const AREAS = Object.freeze({
  tr: Object.freeze({ common: trCommon, nav: trNav, auth: trAuth, layout: trLayout, payments: trPayments, cash: trCash, invoices: trInvoices, frontDesk: trFrontDesk, reservations: trReservations, roomPlan: trRoomPlan, folio: trFolio, accounting: trAccounting, activity: trActivity, actors: trActors, agencies: trAgencies, agencyBonus: trAgencyBonus, apartment: trApartment, approvals: trApprovals, assets: trAssets, banquet: trBanquet, budget: trBudget, chain: trChain, channels: trChannels, dashboard: trDashboard, dataImport: trDataImport, devices: trDevices, dormitory: trDormitory, extras: trExtras, guestPortal: trGuestPortal, guests: trGuests, guide: trGuide, housekeeping: trHousekeeping, hr: trHr, integrations: trIntegrations, kbs: trKbs, kitchen: trKitchen, ledger: trLedger, lostItems: trLostItems, loyalty: trLoyalty, maintenance: trMaintenance, marina: trMarina, messages: trMessages, nightAudit: trNightAudit, notifications: trNotifications, paymentGateway: trPaymentGateway, payroll: trPayroll, pos: trPos, pricing: trPricing, promotions: trPromotions, purchasing: trPurchasing, reportChat: trReportChat, reportDesigner: trReportDesigner, reports: trReports, requests: trRequests, reviews: trReviews, rooms: trRooms, settings: trSettings, spa: trSpa, stock: trStock, surveys: trSurveys, tasks: trTasks, components: trComponents, home: trHome, timeshare: trTimeshare, clinic: trClinic }),
  en: Object.freeze({ common: enCommon, nav: enNav, auth: enAuth, layout: enLayout, payments: enPayments, cash: enCash, invoices: enInvoices, frontDesk: enFrontDesk, reservations: enReservations, roomPlan: enRoomPlan, folio: enFolio, accounting: enAccounting, activity: enActivity, actors: enActors, agencies: enAgencies, agencyBonus: enAgencyBonus, apartment: enApartment, approvals: enApprovals, assets: enAssets, banquet: enBanquet, budget: enBudget, chain: enChain, channels: enChannels, dashboard: enDashboard, dataImport: enDataImport, devices: enDevices, dormitory: enDormitory, extras: enExtras, guestPortal: enGuestPortal, guests: enGuests, guide: enGuide, housekeeping: enHousekeeping, hr: enHr, integrations: enIntegrations, kbs: enKbs, kitchen: enKitchen, ledger: enLedger, lostItems: enLostItems, loyalty: enLoyalty, maintenance: enMaintenance, marina: enMarina, messages: enMessages, nightAudit: enNightAudit, notifications: enNotifications, paymentGateway: enPaymentGateway, payroll: enPayroll, pos: enPos, pricing: enPricing, promotions: enPromotions, purchasing: enPurchasing, reportChat: enReportChat, reportDesigner: enReportDesigner, reports: enReports, requests: enRequests, reviews: enReviews, rooms: enRooms, settings: enSettings, spa: enSpa, stock: enStock, surveys: enSurveys, tasks: enTasks, components: enComponents, home: enHome, timeshare: enTimeshare, clinic: enClinic }),
});

/** Dil → düz sözlük (anahtar → metin). */
export const DICTIONARIES = Object.freeze({
  tr: mergeAreas(AREAS.tr),
  en: mergeAreas(AREAS.en),
});
