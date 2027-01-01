import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { enterContext } from '@hotelos/core';
import { checkDb, disconnectDb } from './db.js';
import { asBusyError } from './lib/errors.js';
import { applyGuestIpCeiling } from './lib/guest-rate-limit.js';
import { assertGuardsBeforeValidation, requiredPermissionsOf } from './lib/permissions.js';
import { cache } from './lib/cache.js';
import { actorRegistry, registerActors, setActorLogger } from './lib/actors.js';
import { registerCoreSubscribers, setEventLogger } from './lib/events.js';
import {
  actorFrom,
  allowedOrigins,
  CORS_ALLOWED_HEADERS,
  CORS_METHODS,
  correlationIdFrom,
  demoSignupOrigins,
  rateLimitKey,
  requestLogSerializer,
  resolveJwtSecret,
  resolveTrustProxy,
} from './lib/http-security.js';
import { activityRoutes, auditRoutes } from './modules/activity/routes.js';
import { actorRoutes } from './modules/actors/routes.js';
import { approvalRoutes } from './modules/approvals/routes.js';
import { dashboardRoutes } from './modules/dashboard/routes.js';
import { dashboardCacheStats } from './modules/dashboard/service.js';
import { agencyRoutes } from './modules/agencies/routes.js';
import { agencyBonusRoutes } from './modules/agency-bonus/routes.js';
import { registerAgencyBonusSubscribers } from './modules/agency-bonus/subscribers.js';
import { banquetRoutes } from './modules/banquet/routes.js';
import { registerBanquetSubscribers } from './modules/banquet/subscribers.js';
import { posRoutes } from './modules/pos/routes.js';
import { purchasingRoutes } from './modules/purchasing/routes.js';
import { registerPurchasingSubscribers } from './modules/purchasing/subscribers.js';
import { stockRoutes } from './modules/stock/routes.js';
import { accountingRoutes } from './modules/accounting/routes.js';
import { registerAccountingSubscribers } from './modules/accounting/subscribers.js';
import { ledgerRoutes } from './modules/ledger/routes.js';
import { edefterRoutes } from './modules/edefter/routes.js';
import { accountingExportRoutes } from './modules/accounting-export/routes.js';
import { registerLedgerSubscribers } from './modules/ledger/subscribers.js';
import { hrRoutes } from './modules/hr/routes.js';
import { registerHrSubscribers } from './modules/hr/subscribers.js';
import { loyaltyRoutes } from './modules/loyalty/routes.js';
import { kbsRoutes } from './modules/kbs/routes.js';
import { deviceBridgeRoutes } from './modules/devices/bridge-routes.js';
import { deviceRoutes } from './modules/devices/routes.js';
import { registerDeviceSubscribers } from './modules/devices/subscribers.js';
import { reviewRoutes } from './modules/reviews/routes.js';
import { paymentGatewayRoutes, publicPaymentRoutes } from './modules/payment-gateway/routes.js';
import { registerPaymentGatewaySubscribers } from './modules/payment-gateway/subscribers.js';
import { registerMigrationSubscribers } from './modules/migration/commit.js';
import { invoiceRoutes } from './modules/invoicing/routes.js';
import { registerInvoiceSubscribers } from './modules/invoicing/subscribers.js';
import { payrollRoutes } from './modules/payroll/routes.js';
import { registerPayrollSubscribers } from './modules/payroll/subscribers.js';
import { registerGuestPortalSubscribers } from './modules/guest-portal/jobs.js';
import { guestPortalRoutes, publicGuestPortalRoutes } from './modules/guest-portal/routes.js';
import { publicSurveyRoutes, surveyRoutes } from './modules/surveys/routes.js';
import { publicSpaRoutes, spaRoutes } from './modules/spa/routes.js';
import { registerSpaSubscribers } from './modules/spa/subscribers.js';
import { recipeRoutes } from './modules/recipes/routes.js';
import { publicRoomServiceRoutes } from './modules/pos/room-service-routes.js';
import { publicMenuRoutes } from './modules/pos/menu-public-routes.js';
import { publicOnlineOrderRoutes } from './modules/pos/online-order-routes.js';
import { registerPosSubscribers } from './modules/pos/subscribers.js';
import { promotionRoutes } from './modules/promotions/routes.js';
import { channelManagerRoutes, channexWebhookRoutes, icalExportRoutes } from './modules/channel-manager/routes.js';
import { budgetRoutes } from './modules/budget/routes.js';
import { budgetCacheStats } from './modules/budget/variance.js';
import { forecastRoutes } from './modules/forecast/routes.js';
import { forecastCacheStats } from './modules/forecast/service.js';
import { manualTaskRoutes } from './modules/manual-tasks/routes.js';
import { approvalCacheStats } from './modules/approvals/service.js';
import { registerApprovalSubscribers, setApprovalSubscriberLogger } from './modules/approvals/subscribers.js';
import { folioRoutes } from './modules/folios/routes.js';
import { houseAccountRoutes } from './modules/house-accounts/routes.js';
import { registerFolioSubscribers } from './modules/folios/subscribers.js';
import { housekeepingRoutes } from './modules/housekeeping/routes.js';
import { registerHousekeepingSubscribers } from './modules/housekeeping/subscribers.js';
import { exchangeRateRoutes, paymentRoutes } from './modules/payments/routes.js';
import { exchangeRateSettingsRoutes } from './modules/exchange-rates/routes.js';
import { extrasRoutes } from './modules/extras/routes.js';
import { lostItemRoutes } from './modules/lost-items/routes.js';
import { reportRoutes } from './modules/reports/routes.js';
import { nightAuditRoutes } from './modules/night-audit/routes.js';
import { maintenanceRoutes } from './modules/maintenance/routes.js';
import { assetRoutes } from './modules/assets/routes.js';
import { reportChatRoutes } from './modules/report-chat/routes.js';
import { reportDesignerRoutes } from './modules/report-designer/routes.js';
import { dataImportRoutes } from './modules/data-import/routes.js';
import { guestRoutes } from './modules/guests/routes.js';
import { reportCacheStats } from './modules/reports/service.js';
import { registerPaymentSubscribers } from './modules/payments/subscribers.js';
import { authRoutes } from './modules/auth/routes.js';
import { chainRoutes } from './modules/chain/routes.js';
import { setupRoutes } from './modules/setup/routes.js';
import { jobRoutes } from './modules/jobs/routes.js';
import { migrationRoutes } from './modules/migration/routes.js';
import { dormitoryRoutes } from './modules/dormitory/routes.js';
import { marinaRoutes } from './modules/marina/routes.js';
import { apartmentRoutes } from './modules/apartment/routes.js';
import { timeshareRoutes } from './modules/timeshare/routes.js';
import { clinicRoutes } from './modules/clinic/routes.js';
import { messagingChannelRoutes, webchatWidgetRoutes, webhookRoutes } from './modules/channels/routes.js';
import { publicBookingRoutes } from './modules/public-booking/routes.js';
import { webchatOrigins } from './modules/channels/service.js';
import { conciergeRoutes } from './modules/concierge/routes.js';
import { roleRoutes } from './modules/roles/routes.js';
import { tokenIdentity } from './lib/sessions.js';
import { resolveEffectivePermissions } from './modules/roles/service.js';
import { registerTwoFactorGate } from './modules/security/gate.js';
import { registerSupportGate } from './modules/security/support-gate.js';
import { registerDataWatch } from './modules/security/data-watch.js';
import { registerExportApprovalSubscribers, registerExportGate } from './modules/security/export-approval.js';
import { privacyRoutes } from './modules/privacy/routes.js';
import { securityRoutes } from './modules/security/routes.js';
import { userRoutes } from './modules/users/routes.js';
import { guestRequestRoutes } from './modules/guest-requests/routes.js';
import { frontDeskRoutes } from './modules/front-desk/routes.js';
import { frontDeskCacheStats } from './modules/front-desk/service.js';
import { reservationRoutes } from './modules/reservations/routes.js';
import { reservationCacheStats } from './modules/reservations/service.js';
import { registerReservationSubscribers, setReservationSubscriberLogger } from './modules/reservations/subscribers.js';
import { requestCacheStats } from './modules/guest-requests/service.js';
import { messagingRoutes } from './modules/messaging/routes.js';
import { messagingCacheStats } from './modules/messaging/service.js';
import { notificationRoutes, staffAlertRoutes } from './modules/notifications/routes.js';
import { registerNotificationSubscribers } from './modules/notifications/subscribers.js';
import { registerPushSubscribers } from './modules/push/dispatcher.js';
import { pushRoutes } from './modules/push/routes.js';
import { planRoutes } from './modules/plan/routes.js';
import { planCacheStats } from './modules/plan/service.js';
import { roomsRoutes } from './modules/rooms/routes.js';
import { settingsRoutes } from './modules/settings/routes.js';
import { pricingRoutes } from './modules/pricing/routes.js';
import { salesRoutes } from './modules/sales/routes.js';
import { integrationRoutes } from './modules/integrations/routes.js';
import { registerWebhookSubscribers } from './modules/integrations/outbox.js';
import { publicApiRoutes } from './modules/public-api/routes.js';
import { registerPricingSubscribers, setPricingSubscriberLogger } from './modules/pricing/subscribers.js';
import { registerLicenseGate } from './modules/licensing/gate.js';
import { registerOfflineRequests } from './lib/offline-request.js';
import { licenseRoutes } from './modules/licensing/routes.js';
import { platformRoutes } from './modules/licensing/platform-routes.js';
import { registerDemoGuard } from './modules/demo/guard.js';
import { demoPublicRoutes } from './modules/demo/routes.js';
import { setLicenseLogger } from './modules/licensing/service.js';
import { registerLicenseSubscribers } from './modules/licensing/subscribers.js';

/**
 * Bir personelin (IP + kullanıcı) dakikada atabileceği istek sayısı. Canlı
 * ekranlar (gelen kutusu, istekler, oda planı) yoğun otelde değişiklik
 * başına birkaç sorgu atar; sınır cömert ama sınırsız değil.
 */
const DEFAULT_RATE_LIMIT_MAX = 600;

/**
 * Hız sınırının bellekte tuttuğu en fazla sayaç (IP + personel başına bir).
 * Eklentinin varsayılanı 5000: 2500 personel birden fazla cihazdan girince
 * sayaçlar erken atılıyor, sınır fiilen işlemez hâle geliyordu.
 */
const RATE_LIMIT_TRACKED_KEYS = 20_000;

/**
 * Sağlık ucunun veritabanı kontrolü bu süre paylaşılır: açık her panel
 * ucu sorar; her soruda havuzdan bağlantı alıp `SELECT 1` çalıştırmak 2500
 * panelde saniyede yüzlerce gereksiz sorgu demek.
 */
const HEALTH_DB_CHECK_TTL_MS = 5_000;

/** @type {{ at: number, result: Promise<'ok' | 'error'> | null }} */
let lastDbCheck = { at: 0, result: null };

function sharedDbCheck() {
  const now = Date.now();
  if (!lastDbCheck.result || now - lastDbCheck.at >= HEALTH_DB_CHECK_TTL_MS) {
    lastDbCheck = { at: now, result: checkDb() };
  }
  return lastDbCheck.result;
}

/**
 * Zod doğrulama hatasını kullanıcıya gösterilebilir tek satıra çevirir.
 * @param {{ validation?: Array<{ instancePath?: string, params?: { issue?: { path?: (string|number)[], message?: string } }, message?: string }> }} error
 * @returns {{ message: string, fields: Record<string, string> }}
 */
function formatValidationError(error) {
  const fields = {};
  for (const item of error.validation ?? []) {
    const issue = item.params?.issue;
    const path = (issue?.path ?? []).join('.') || (item.instancePath ?? '').replace(/^\//, '') || '_';
    if (!fields[path]) fields[path] = issue?.message ?? item.message ?? 'Geçersiz değer';
  }
  const first = Object.entries(fields)[0];
  return {
    message: first ? `${first[1]}${first[0] !== '_' ? ` (${first[0]})` : ''}` : 'Gönderilen veri geçersiz',
    fields,
  };
}

/**
 * Fastify uygulamasını kurar (dinlemeye başlamaz).
 *
 * `server.js`'den ayrı durmasının sebebi test edilebilirlik: testler bu
 * fonksiyonu çağırıp `app.inject()` ile gerçek port açmadan istek atabiliyor.
 *
 * @param {{ logger?: boolean | object, rateLimitMax?: number }} [options]
 * @returns {import('fastify').FastifyInstance}
 */
export async function buildApp({ logger = true, rateLimitMax } = {}) {
  const maxRequests = rateLimitMax ?? Number(process.env.RATE_LIMIT_MAX ?? DEFAULT_RATE_LIMIT_MAX);

  const app = Fastify({
    // İstek günlüğünde yolundaki belirteç maskeli (misafir oda servisi bağlantısı, iCal).
    logger: logger === true ? { serializers: { req: requestLogSerializer } } : logger,
    genReqId: (request) => correlationIdFrom(request.headers['x-correlation-id']),
    trustProxy: resolveTrustProxy(),
  });

  setEventLogger(app.log);
  setActorLogger(app.log);
  setLicenseLogger(app.log);
  registerLicenseSubscribers();
  registerCoreSubscribers();
  registerActors();
  registerNotificationSubscribers();
  registerPushSubscribers();
  setApprovalSubscriberLogger(app.log);
  setPricingSubscriberLogger(app.log);
  registerApprovalSubscribers();
  setReservationSubscriberLogger(app.log);
  registerReservationSubscribers();
  registerFolioSubscribers();
  registerPaymentSubscribers();
  registerPaymentGatewaySubscribers();
  registerMigrationSubscribers();
  registerAgencyBonusSubscribers();
  registerExportApprovalSubscribers();
  registerBanquetSubscribers();
  registerPosSubscribers();
  registerPurchasingSubscribers();
  registerAccountingSubscribers();
  registerLedgerSubscribers();
  registerHrSubscribers();
  registerInvoiceSubscribers();
  registerPayrollSubscribers();
  registerGuestPortalSubscribers();
  registerHousekeepingSubscribers();
  registerSpaSubscribers(app.log);
  registerPricingSubscribers();
  // Donanım (modül 62): giriş / çıkış / oda değişikliği → kart ve hat komutları.
  registerDeviceSubscribers();
  // Webhook (modül 61): dışarıya açılan iş olayları teslimat kuyruğuna.
  registerWebhookSubscribers();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Kimlik/yetki guard'ı `preHandler`'a yazılmış route kaydedilemez: orada
  // şema doğrulamasından sonra çalışır, anonim istek 401 yerine 400 + alan
  // listesi alır. Hook route'lardan önce eklenir ki tüm alt eklentilere geçsin.
  app.addHook('onRoute', assertGuardsBeforeValidation);
  // Kayıtlı uçların listesi: lisans kapısının kapsama testi (her uç bir modüle ait olmalı) buradan okur (modül 72).
  const registeredRoutes = [];
  app.decorate('registeredRoutes', registeredRoutes);
  app.addHook('onRoute', (route) => {
    registeredRoutes.push({ method: route.method, url: route.url, required: requiredPermissionsOf(route.preValidation), offline: route.config?.offline ?? null });
  });

  const origins = allowedOrigins();
  // socket.io aynı listeyi kullansın diye (bkz. server.js).
  app.decorate('allowedOrigins', origins);

  await app.register(cors, {
    // Panel origin'leri + web chat / rezervasyon widget'ının izinli siteleri
    // (modül 8/32; kanal ayarından, 60 sn önbellekli). Widget uçları dışındaki
    // her şey yine oturum ister — CORS tek başına kapı değildir.
    origin: (origin, callback) => {
      if (!origin || origins.includes(origin) || demoSignupOrigins().includes(origin)) return callback(null, true);
      webchatOrigins()
        .then((set) => callback(null, set.has(origin)))
        .catch(() => callback(null, false));
    },
    methods: [...CORS_METHODS],
    allowedHeaders: [...CORS_ALLOWED_HEADERS],
    // Açık API (modül 61): hız sınırı başlıkları tarayıcıdan da okunabilsin.
    exposedHeaders: ['x-correlation-id', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'retry-after'],
  });
  await app.register(jwt, { secret: resolveJwtSecret(app.log) });

  // Tek bir istemcinin sunucuyu boğmasını engeller. Sayaç kişi başınadır
  // (bkz. `rateLimitKey`, doğrulanmış token'dan): aynı otel ağındaki paneller birbirinin kotasını yemez.
  await app.register(rateLimit, {
    max: maxRequests,
    timeWindow: '1 minute',
    keyGenerator: rateLimitKey((token) => app.jwt.verify(token)),
    cache: RATE_LIMIT_TRACKED_KEYS,
    // Eklenti bu nesneyi hata olarak error handler'a devrediyor; `statusCode`
    // ve `message` olmazsa handler onu 500 sanıyor. Zarfı tek yerde (error
    // handler'da) kurmak için sadece bu üç alanı veriyoruz.
    errorResponseBuilder: () => ({
      statusCode: 429,
      code: 'RATE_LIMITED',
      message: 'Çok fazla istek gönderdiniz. Lütfen biraz bekleyip tekrar deneyin.',
    }),
  });

  /**
   * Her isteğe bir correlationId bağlanır, kimlik çözülür ve async bağlam kurulur.
   *
   * Bearer token varsa doğrulanır: geçerliyse `request.auth`
   * (`{ userId, email, hotelId, role, permissions }`) dolar ve `actor` kullanıcının
   * e-postası olur. Token yoksa/geçersizse istek anonim kalır (throw etmeyiz —
   * `/auth/login`, `/auth/refresh` ve `/health` herkese açık olmalı); korumalı
   * route'ları `withHotelContext`/`requirePermission` guard'ları 401/403 yapar.
   * Guard'lar `preValidation`'dadır: anonim/yetkisiz istek şema doğrulamasına
   * hiç varmaz, bozuk gövdeyle de 400 + alan listesi değil 401/403 alır
   * (bkz. aşağıdaki `onRoute` denetimi ve `lib/permissions.js`).
   *
   * Bundan sonra servis katmanındaki audit kaydı ve yayınlanan event'ler bu
   * kimliği kendiliğinden taşır (modül 10 zincir ekranı bunun üstüne kurulacak).
   */
  app.addHook('onRequest', async (request, reply) => {
    const correlationId = String(request.id);
    reply.header('x-correlation-id', correlationId);

    // Bağlam **ilk `await`ten önce** kurulur: `enterWith` ile `await`ten sonra
    // kurulan bağlam route işleyicisine geçmiyordu — HTTP'den yapılan her
    // değişikliğin denetim izinde kişi "system", zincir kimliği rastgele
    // görünüyordu (modül 10 zincir ekranı bunu yakaladı). Kimlik doğrulanınca
    // aynı bağlam nesnesinde güncellenir.
    const context = enterContext({ correlationId, actor: actorFrom(request.headers['x-actor']) });

    request.auth = null;
    let payload;
    try {
      payload = await request.jwtVerify();
    } catch {
      // Token yok ya da geçersiz: bağlamda başlıktaki kimlik kalır (geriye dönük).
      return;
    }
    try {
      // Oturum (modül 71) hâlâ açık mı, kişi etkin mi; rol token'dan değil veritabanından. Zincirde (modül 63) ana otel
      // dışındaki otelin rolü erişimden okunur. Oturum kapatılınca / rol değişince hemen etkili (önbellekli, değişiklikte silinir).
      const identity = await tokenIdentity(payload);
      if (!identity) return;
      request.auth = { ...identity, permissions: identity.limited ? [] : (identity.permissions ?? (await resolveEffectivePermissions(identity.hotelId, identity.role))) };
      context.actor = identity.email;
    } catch (error) {
      // Kimlik okunamadı (veritabanı yoğun / kapalı): korumalı uç 401 değil bu hatayı verir; panel oturumu bitti sanmasın.
      request.authError = error;
    }
  });

  // İki adımlı giriş kurulum kapısı (modül 71): sınırlı token yalnız giriş / hesap uçlarını açar.
  registerTwoFactorGate(app);
  // Destek oturumu (modül 71): yalnız okur, her isteği otelin göreceği kayda yazılır, kişisel alanlar maskelenir.
  registerSupportGate(app);
  // Toplu veri dosyası ve toplu misafir kartı okuma: güvenlik olayı, mesai dışında zil uyarısı (modül 71).
  registerDataWatch(app);
  // Kişisel veri dosyası: şifre yeniden sorulur, otel kuralı açtıysa ikinci yetkili onaylar (modül 71).
  registerExportGate(app);
  // Lisans kapısı (modül 72): kimlik çözüldükten sonra; lisanssız modülün ucu 403 MODULE_NOT_LICENSED.
  registerLicenseGate(app);
  // Demo oteli (modül 105): süre + dış bağlantı kilidi + kota. Lisans kapısı gibi KİMLİKTEN SONRA ve HİÇBİR ROTADAN ÖNCE kaydedilir:
  // Fastify kancaları kendinden önce kaydedilmiş rotalara (ör. /auth, /license) uygulanmaz.
  registerDemoGuard(app);
  // İnternetsiz yapılmış iş (modül 73): numarası tanınan iş ikinci kez yapılmaz, izin verilmeyen uç geri çevirir.
  registerOfflineRequests(app);

  /**
   * Tüm hatalar aynı zarfla döner: `{ success, error, code, fields? }`.
   * `code` frontend'in dallanması içindir — mesaj metnine göre dallanmak kırılgan.
   */
  app.setErrorHandler((error, request, reply) => {
    if (error.validation) {
      const { message, fields } = formatValidationError(error);
      request.log.info({ fields }, 'Doğrulama hatası');
      return reply.status(400).send({ success: false, error: message, code: 'VALIDATION', fields });
    }

    // Havuz dolu / transaction zaman aşımı: "beklenmeyen hata" değil, "yoğun".
    const busy = asBusyError(error);
    if (busy) {
      request.log.warn({ err: error }, 'Veritabanı yoğun; istek 503 ile döndü');
      reply.header('retry-after', String(busy.retryAfterSeconds));
      return reply.status(503).send({ success: false, error: busy.message, code: busy.code });
    }

    const status = error.statusCode ?? 500;

    if (status >= 500) {
      // İç hata detayı (SQL, dosya yolu, stack) istemciye sızmaz; log'da tam hali durur.
      request.log.error({ err: error }, 'Beklenmeyen sunucu hatası');
      return reply.status(status).send({
        success: false,
        error: 'Sunucuda beklenmeyen bir hata oluştu',
        code: 'INTERNAL',
      });
    }

    request.log.info({ code: error.code, msg: error.message }, 'İş kuralı hatası');
    return reply.status(status).send({
      success: false,
      error: error.message ?? 'İstek işlenemedi',
      code: error.code ?? 'ERROR',
      ...(error.details ? { details: error.details } : {}),
      ...(error.fields ? { fields: error.fields } : {}),
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({ success: false, error: 'Bulunamadı', code: 'NOT_FOUND' });
  });

  app.get('/health', async () => {
    const db = await sharedDbCheck();
    return {
      success: true,
      data: {
        status: 'ok',
        db,
        cache: cache.stats(),
        planCache: planCacheStats(),
        messagingCache: messagingCacheStats(),
        requestCache: requestCacheStats(),
        approvalCache: approvalCacheStats(),
        reservationCache: reservationCacheStats(),
        frontDeskCache: frontDeskCacheStats(),
        dashboardCache: dashboardCacheStats(),
        reportCache: reportCacheStats(),
        forecastCache: forecastCacheStats(),
        budgetCache: budgetCacheStats(),
        // Arka planda çalışan aktörlerin (AI ajanları, kanal geçitleri) iş sırası.
        actorBacklog: Object.fromEntries(
          actorRegistry
            .list()
            .filter((manifest) => manifest.background)
            .map((manifest) => [manifest.name, actorRegistry.get(manifest.name).backlog()]),
        ),
      },
    };
  });

  await app.register(authRoutes, { prefix: '/auth' });
  // Paket ve lisans (modül 72): otelin salt okunur lisansı + FlexAI ekibinin ayrı kimlikli platform alanı.
  await app.register(licenseRoutes, { prefix: '/license' });
  await app.register(platformRoutes, { prefix: '/platform' });
  // Self-servis demo (modül 105): herkese açık talep / doğrulama uçları ve demo otelinin süre + dış bağlantı kapısı.
  await app.register(demoPublicRoutes, { prefix: '/demo' });
  await app.register(userRoutes, { prefix: '/users' });
  await app.register(securityRoutes, { prefix: '/security' });
  await app.register(privacyRoutes, { prefix: '/privacy' });
  await app.register(roleRoutes, { prefix: '/roles' });
  await app.register(settingsRoutes, { prefix: '/settings' });
  await app.register(pricingRoutes, { prefix: '/pricing' });
  await app.register(salesRoutes, { prefix: '/sales' });
  await app.register(roomsRoutes, { prefix: '/rooms' });
  await app.register(reservationRoutes, { prefix: '/reservations' });
  await app.register(frontDeskRoutes, { prefix: '/front-desk' });
  await app.register(planRoutes, { prefix: '/plan' });
  await app.register(messagingRoutes, { prefix: '/messaging' });
  await app.register(guestRequestRoutes, { prefix: '/guest-requests' });
  await app.register(notificationRoutes, { prefix: '/notifications' });
  await app.register(staffAlertRoutes, { prefix: '/staff-alerts' });
  await app.register(pushRoutes, { prefix: '/push' });
  await app.register(approvalRoutes, { prefix: '/approvals' });
  await app.register(activityRoutes, { prefix: '/activity' });
  await app.register(auditRoutes, { prefix: '/audit' });
  await app.register(actorRoutes, { prefix: '/actors' });
  await app.register(dashboardRoutes, { prefix: '/dashboard' });
  await app.register(folioRoutes, { prefix: '/folios' });
  await app.register(houseAccountRoutes, { prefix: '/house-accounts' });
  await app.register(paymentRoutes, { prefix: '/payments' });
  await app.register(exchangeRateRoutes, { prefix: '/exchange-rates' });
  await app.register(exchangeRateSettingsRoutes, { prefix: '/exchange-rates' });
  await app.register(extrasRoutes, { prefix: '/extras' });
  await app.register(housekeepingRoutes, { prefix: '/housekeeping' });
  await app.register(lostItemRoutes, { prefix: '/lost-items' });
  await app.register(maintenanceRoutes, { prefix: '/maintenance' });
  await app.register(assetRoutes, { prefix: '/assets' });
  await app.register(reportChatRoutes, { prefix: '/report-chat' });
  await app.register(reportDesignerRoutes, { prefix: '/report-designer' });
  await app.register(dataImportRoutes, { prefix: '/imports' });
  await app.register(guestRoutes, { prefix: '/guests' });
  await app.register(reportRoutes, { prefix: '/reports' });
  await app.register(nightAuditRoutes, { prefix: '/night-audit' });
  await app.register(forecastRoutes, { prefix: '/forecast' });
  await app.register(budgetRoutes, { prefix: '/budgets' });
  await app.register(agencyRoutes, { prefix: '/agencies' });
  await app.register(agencyBonusRoutes, { prefix: '/agency-bonus' });
  await app.register(banquetRoutes, { prefix: '/banquet' });
  await app.register(posRoutes, { prefix: '/pos' });
  await app.register(recipeRoutes, { prefix: '/recipes' });
  await app.register(purchasingRoutes, { prefix: '/purchasing' });
  await app.register(stockRoutes, { prefix: '/stock' });
  await app.register(accountingRoutes, { prefix: '/accounting' });
  await app.register(ledgerRoutes, { prefix: '/ledger' });
  await app.register(edefterRoutes, { prefix: '/edefter' });
  await app.register(accountingExportRoutes, { prefix: '/accounting-export' });
  await app.register(hrRoutes, { prefix: '/hr' });
  await app.register(loyaltyRoutes, { prefix: '/loyalty' });
  await app.register(kbsRoutes, { prefix: '/kbs' });
  // Donanım (modül 62): panel uçları ve otelin köprüsünün anahtarla bağlandığı uçlar.
  await app.register(deviceRoutes, { prefix: '/devices' });
  await app.register(deviceBridgeRoutes, { prefix: '/device-bridge' });
  await app.register(reviewRoutes, { prefix: '/reviews' });
  await app.register(paymentGatewayRoutes, { prefix: '/payment-gateway' });
  await app.register(invoiceRoutes, { prefix: '/invoices' });
  await app.register(payrollRoutes, { prefix: '/payroll' });
  await app.register(guestPortalRoutes, { prefix: '/guest-portal' });
  await app.register(surveyRoutes, { prefix: '/surveys' });
  await app.register(spaRoutes, { prefix: '/spa' });
  await app.register(promotionRoutes, { prefix: '/promotions' });
  await app.register(channelManagerRoutes, { prefix: '/channel-manager' });
  await app.register(manualTaskRoutes, { prefix: '/manual-tasks' });
  // Açık API ve webhook yönetimi (modül 61): panel uçları + dış sistemlerin anahtarla bağlandığı `/v1`.
  await app.register(integrationRoutes, { prefix: '/integrations' });
  await app.register(chainRoutes, { prefix: '/chain' });
  await app.register(setupRoutes, { prefix: '/setup' });
  await app.register(jobRoutes, { prefix: '/jobs' });
  await app.register(migrationRoutes, { prefix: '/migration' });
  // Öğrenci yurdu (modül 65, ilk dikey paket): yalnız türü "yurt" olan tesiste çalışır.
  await app.register(dormitoryRoutes, { prefix: '/dormitory' });
  await app.register(marinaRoutes, { prefix: '/marina' });
  await app.register(apartmentRoutes, { prefix: '/apartment' });
  // Devremülk (modül 66): yalnız türü "devremülk" olan tesiste çalışır.
  await app.register(timeshareRoutes, { prefix: '/timeshare' });
  // Klinik (modül 68): yalnız türü "klinik" olan tesiste çalışır.
  await app.register(clinicRoutes, { prefix: '/clinic' });
  await app.register(publicApiRoutes);
  await app.register(conciergeRoutes, { prefix: '/ai' });
  await app.register(messagingChannelRoutes, { prefix: '/messaging-channels' });
  await app.register(webhookRoutes, { prefix: '/webhooks' });
  // Kanal yönetimi (modül 33): Channex bildirimi ve kanalın okuduğu takvim (oturumsuz, sır / belirteçle).
  await app.register(channexWebhookRoutes, { prefix: '/webhooks/channex' });
  await app.register(icalExportRoutes, { prefix: '/channel-ical' });
  await app.register(webchatWidgetRoutes, { prefix: '/webchat' });
  // Misafirin oturumsuz uçları (imzalı bağlantıyla). Ortak kapsam: bağlantı başına sınırların üstünde tek IP tavanı
  // (otel Wi-Fi'ı misafirleri tek adresten çıkarır; bkz. lib/guest-rate-limit.js).
  await app.register(async (guestApp) => {
    applyGuestIpCeiling(guestApp);
    // Oda servisi (modül 41): QR sipariş uçları (sayfası modül 53).
    await guestApp.register(publicRoomServiceRoutes, { prefix: '/public/room-service' });
    // QR menü (modül 38): otel koduyla herkese açık menü ve ürün görselleri.
    await guestApp.register(publicMenuRoutes, { prefix: '/public/menu' });
    // Online paket sipariş sayfası (modül 42): otel koduyla menü + sipariş, imzalı bağlantıyla takip.
    await guestApp.register(publicOnlineOrderRoutes, { prefix: '/public/online-order' });
    // Misafir portalı (modül 53): online check-in, folyo, istek, oda servisine geçiş.
    await guestApp.register(publicGuestPortalRoutes, { prefix: '/public/portal' });
    // Spa (modül 57): portaldan randevu ve ders kaydı (aynı portal bağlantısıyla).
    await guestApp.register(publicSpaRoutes, { prefix: '/public/portal' });
    // Anket (modül 55): misafirin anket sayfası.
    await guestApp.register(publicSurveyRoutes, { prefix: '/public/survey' });
    // Online rezervasyon motoru (modül 32): widget'ın options / quote / reserve uçları.
    await guestApp.register(publicBookingRoutes, { prefix: '/public/booking' });
    // Sanal POS (modül 50): misafirin ödeme sayfası, sağlayıcının geri dönüşü.
    await guestApp.register(publicPaymentRoutes, { prefix: '/public/pay' });
  });

  app.addHook('onClose', async () => {
    await disconnectDb();
  });

  return app;
}
