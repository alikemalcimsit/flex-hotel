import { Server as SocketServer } from 'socket.io';
import { buildApp } from './app.js';
import { actorRegistry } from './lib/actors.js';
import { originChecker, resolveJwtSecret, resolveTrustProxy, socketIpResolver } from './lib/http-security.js';
import { startMaintenanceJobs } from './lib/maintenance-jobs.js';
import { onSessionsClosed, tokenIdentity } from './lib/sessions.js';
import { dropSessionSockets, registerActivityBridge, registerRealtimeBridge, registerSocketHandlers, stopRealtimeBridge } from './lib/realtime.js';
import { resolveEffectivePermissions } from './modules/roles/service.js';
import { startApprovalJobs } from './modules/approvals/jobs.js';
import { startFolioJobs } from './modules/folios/jobs.js';
import { startHousekeepingJobs } from './modules/housekeeping/jobs.js';
import { startPricingJobs } from './modules/pricing/jobs.js';
import { startSalesJobs } from './modules/sales/jobs.js';
import { startAssetJobs } from './modules/assets/jobs.js';
import { startReservationJobs } from './modules/reservations/jobs.js';
import { startChannelJobs } from './modules/channels/jobs.js';
import { webchatOrigins } from './modules/channels/service.js';
import { registerWebchatNamespace, setWebchatTransport, webchatSessionSecret } from './modules/channels/webchat.js';
import { startConciergeJobs } from './modules/concierge/jobs.js';
import { startNotificationJobs } from './modules/notifications/jobs.js';
import { startPushJobs } from './modules/push/dispatcher.js';
import { startInvoiceJobs } from './modules/invoicing/dispatcher.js';
import { startLostItemJobs } from './modules/lost-items/jobs.js';
import { startMaintenanceModuleJobs } from './modules/maintenance/jobs.js';
import { startHrModuleJobs } from './modules/hr/jobs.js';
import { startLoyaltyModuleJobs } from './modules/loyalty/jobs.js';
import { startKbsJobs } from './modules/kbs/dispatcher.js';
import { startDeviceJobs } from './modules/devices/dispatcher.js';
import { startReviewJobs } from './modules/reviews/jobs.js';
import { startDormitoryJobs } from './modules/dormitory/jobs.js';
import { startMarinaJobs } from './modules/marina/jobs.js';
import { startApartmentJobs } from './modules/apartment/jobs.js';
import { startTimeshareJobs } from './modules/timeshare/jobs.js';
import { startClinicJobs } from './modules/clinic/jobs.js';
import { startExchangeRateJobs } from './modules/exchange-rates/jobs.js';
import { startPaymentGatewayJobs } from './modules/payment-gateway/jobs.js';
import { startGuestPortalJobs } from './modules/guest-portal/jobs.js';
import { startPrivacyJobs } from './modules/privacy/jobs.js';
import { startSurveyJobs } from './modules/surveys/jobs.js';
import { startSpaJobs } from './modules/spa/jobs.js';
import { startReportJobs } from './modules/reports/jobs.js';
import { startChannelManagerJobs } from './modules/channel-manager/jobs.js';
import { startAgencyBonusJobs } from './modules/agency-bonus/jobs.js';
import { startBanquetJobs } from './modules/banquet/jobs.js';
import { startPosJobs } from './modules/pos/jobs.js';
import { startIntegrationJobs } from './modules/integrations/jobs.js';
import { startLicenseJobs } from './modules/licensing/jobs.js';
import { startDemoJobs } from './modules/demo/lifecycle.js';
import { startJobRunner } from './modules/jobs/runner.js';
import { purgeExpiredRows } from './modules/migration/commit.js';
import { startRecurringJobs } from './lib/recurring.js';
import { runHealthAlarm } from './modules/system-health/service.js';
import { demoStateOf } from './modules/demo/guard.js';
import { disconnectReporting } from './modules/reports/queries.js';
import { closeProviders } from './modules/notifications/providers/index.js';

/**
 * Sunucu önyüklemesi. Uygulamanın kendisi `app.js`'te — testler oradan
 * `buildApp()` çağırıp port açmadan istek atabilsin diye ayrı duruyor.
 */

const PORT = Number(process.env.PORT ?? 3000);

/**
 * Dinlenecek adres. Varsayılan yalnızca bu makine: üretimde nginx aynı
 * makineden bağlanır, geliştirmede panel de localhost'tan. `0.0.0.0` iken
 * kimlik doğrulaması henüz olmayan API yerel ağdaki herkese açık kalıyordu.
 * Konteyner gibi dışarıdan erişim gereken kurulumlarda `HOST=0.0.0.0` verilir.
 */
const HOST = process.env.HOST ?? '127.0.0.1';

/**
 * Kapanışta arka plan aktörlerinin (AI turu, kanal gönderimi) bitmesi için
 * beklenen en uzun süre. Dolarsa kalan işler bırakılır: takılan AI konuşmasını
 * süpüren iş ve bekleyen mesaj gönderici açılışta onları toplar.
 */
const SHUTDOWN_DRAIN_MS = 10_000;

const app = await buildApp();

// socket.io aynı HTTP sunucusuna bağlanır. Panelin adreslerine ek olarak web
// chat balonunun gömülü olduğu otel siteleri (yalnızca `/webchat` ad alanına
// bağlanabilir; her bağlantı kendi otelinin listesiyle ayrıca denetlenir).
const staffOrigin = originChecker(app.allowedOrigins);
const io = new SocketServer(app.server, {
  cors: {
    origin: (origin, callback) =>
      staffOrigin(origin, (error, allowed) => {
        if (error || allowed) return callback(error, allowed);
        webchatOrigins().then(
          (origins) => callback(null, origins.has(origin)),
          () => callback(null, false),
        );
      }),
  },
});

/**
 * Soket kimliği: erişim token'ı doğrulanır, oturum ve otel erişimi HTTP'deki gibi denetlenir (`tokenIdentity`); izinler o
 * otelin rol matrisinden. İki adımlı giriş kurulumunu bekleyen (sınırlı) token canlı akışa bağlanamaz.
 * @param {string} token
 */
async function socketIdentity(token) {
  let payload;
  try {
    payload = app.jwt.verify(token);
  } catch {
    return null;
  }
  const identity = await tokenIdentity(payload);
  // Destek oturumu da bağlanamaz: canlı akış, isteklerin yazıldığı kayda düşmez.
  if (!identity || identity.limited || identity.support) return null;
  // Süresi dolmuş demo oteli canlı akışa bağlanamaz (bağlantı sırasında kontrol; açık bağlantı yeniden bağlanınca düşer).
  if ((await demoStateOf(payload.hotelId)).expired) return null;
  const { hotelId, userId, sessionId, role } = identity;
  return { hotelId, userId, sessionId, permissions: await resolveEffectivePermissions(hotelId, role) };
}

registerSocketHandlers(io, { authenticate: socketIdentity, logger: app.log });
// Kapatılan oturumun canlı bağlantısı da hemen kesilir (modül 71).
onSessionsClosed((sessionIds) => dropSessionSockets(io, sessionIds, app.log));
registerRealtimeBridge(io, app.log);
const stopActivityBridge = registerActivityBridge(io);
setWebchatTransport(
  registerWebchatNamespace(io, {
    secret: webchatSessionSecret(resolveJwtSecret(app.log)),
    clientIp: socketIpResolver(resolveTrustProxy()),
    logger: app.log,
  }),
);
app.decorate('io', io);

// Bildirim göndericisi ve zamanlanmış işler yalnızca sunucu sürecinde çalışır
// (testler ve betikler `buildApp` ile açıp kapatır, arka plan işi başlatmaz).
const stopNotificationJobs = startNotificationJobs(app.log);
// Zildeki uyarıyı telefonlara ulaştıran gönderici (modül 73).
const stopPushJobs = startPushJobs(app.log);
// e-belge gönderimi, GİB durum sorgusu, takılı gönderim kurtarma (modül 49).
const stopInvoiceJobs = startInvoiceJobs(app.log);
const stopMaintenanceJobs = startMaintenanceJobs(app.log);
const stopPricingJobs = startPricingJobs(app.log);
const stopSalesJobs = startSalesJobs(app.log);
// Garantisi bitecek demirbaşların zili (modül 46).
const stopAssetJobs = startAssetJobs(app.log);
const stopApprovalJobs = startApprovalJobs(app.log);
const stopFolioJobs = startFolioJobs(app.log);
const stopHousekeepingJobs = startHousekeepingJobs(app.log);
const stopReservationJobs = startReservationJobs(app.log);
const stopChannelJobs = startChannelJobs(app.log);
const stopConciergeJobs = startConciergeJobs(app.log);
const stopLostItemJobs = startLostItemJobs(app.log);
const stopMaintenanceModuleJobs = startMaintenanceModuleJobs(app.log);
const stopHrModuleJobs = startHrModuleJobs(app.log);
const stopLoyaltyModuleJobs = startLoyaltyModuleJobs(app.log);
const stopKbsJobs = startKbsJobs(app.log);
const stopDeviceJobs = startDeviceJobs(app.log);
const stopReviewJobs = startReviewJobs(app.log);
const stopDormitoryJobs = startDormitoryJobs(app.log);
const stopMarinaJobs = startMarinaJobs(app.log);
const stopApartmentJobs = startApartmentJobs(app.log);
const stopTimeshareJobs = startTimeshareJobs(app.log);
const stopClinicJobs = startClinicJobs(app.log);
const stopExchangeRateJobs = startExchangeRateJobs(app.log);
const stopPaymentGatewayJobs = startPaymentGatewayJobs(app.log);
const stopGuestPortalJobs = startGuestPortalJobs(app.log);
const stopPrivacyJobs = startPrivacyJobs(app.log);
const stopSurveyJobs = startSurveyJobs(app.log);
const stopSpaJobs = startSpaJobs(app.log);
const stopReportJobs = startReportJobs(app.log);
const stopChannelManagerJobs = startChannelManagerJobs(app.log);
const stopAgencyBonusJobs = startAgencyBonusJobs(app.log);
const stopBanquetJobs = startBanquetJobs(app.log);
const stopPosJobs = startPosJobs(app.log);
// Webhook gönderimi ve teslimat temizliği (modül 61).
const stopIntegrationJobs = startIntegrationJobs(app.log);
// Lisans bitiş zili ve aylık kullanım ölçümü (modül 72).
const stopLicenseJobs = startLicenseJobs(app.log);
const stopDemoJobs = startDemoJobs(app.log);
// Modül 70: yedek / WAL arşivi / tatbikat kötüleşince platform ekibine e-posta.
const stopHealthAlarm = startRecurringJobs(app.log, [{ name: 'system-health-alarm', intervalMs: 15 * 60 * 1000, run: () => runHealthAlarm(app.log) }]);
// Uzun iş çalıştırıcısı (modül 69): göç aktarımı ve diğer uzun işler arka planda, turlar hâlinde.
const stopJobRunner = startJobRunner(app.log);
// Göç projelerinin yüklenen satırları (kişisel veri) kapanıştan 30 gün sonra silinir.
const stopMigrationJobs = startRecurringJobs(app.log, [{ name: 'migration-row-retention', intervalMs: 6 * 60 * 60 * 1000, run: () => purgeExpiredRows() }]);

// Açık socket bağlantıları kapatılmazsa HTTP sunucusu kapanmayı bekler ve
// süreç yöneticisi (systemd) onu zorla öldürene kadar asılı kalır.
app.addHook('onClose', async () => {
  stopNotificationJobs();
  stopPushJobs();
  stopInvoiceJobs();
  stopMaintenanceJobs();
  stopPricingJobs();
  stopSalesJobs();
  stopAssetJobs();
  stopApprovalJobs();
  stopFolioJobs();
  stopHousekeepingJobs();
  stopReservationJobs();
  stopChannelJobs();
  stopConciergeJobs();
  stopLostItemJobs();
  stopMaintenanceModuleJobs();
  stopHrModuleJobs();
  stopLoyaltyModuleJobs();
  stopKbsJobs();
  stopDeviceJobs();
  stopReviewJobs();
  stopDormitoryJobs();
  stopMarinaJobs();
  stopApartmentJobs();
  stopTimeshareJobs();
  stopClinicJobs();
  stopExchangeRateJobs();
  stopPaymentGatewayJobs();
  stopGuestPortalJobs();
  stopPrivacyJobs();
  stopSurveyJobs();
  stopSpaJobs();
  stopReportJobs();
  stopChannelManagerJobs();
  stopAgencyBonusJobs();
  stopBanquetJobs();
  stopPosJobs();
  stopIntegrationJobs();
  stopLicenseJobs();
  stopDemoJobs();
  stopJobRunner();
  stopMigrationJobs();
  stopHealthAlarm();
  if (!(await actorRegistry.idle(SHUTDOWN_DRAIN_MS))) {
    app.log.warn('Arka plan aktörleri kapanış süresinde bitmedi; kalan işler açılışta toplanacak');
  }
  setWebchatTransport(null);
  closeProviders();
  stopRealtimeBridge();
  stopActivityBridge();
  // Ayrı rapor bağlantısı (REPORTING_DATABASE_URL) açıldıysa bırakılır.
  await disconnectReporting();
  await new Promise((resolve) => {
    io.close(() => resolve());
  });
});

// Kapanışta açık bağlantılar ve veritabanı havuzu düzgün bırakılır.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    app.log.info(`${signal} alındı, kapanılıyor...`);
    await app.close();
    process.exit(0);
  });
}

try {
  await app.listen({ port: PORT, host: HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
