import { actorRegistry } from '@hotelos/actor-kit';
import { budgetAgentManifest, createBudgetAgent } from '@hotelos/budget-agent';
import { createInsightAgent, insightAgentManifest } from '@hotelos/insight-agent';
import { createPricingAgent, pricingAgentManifest } from '@hotelos/pricing-agent';
import { createReportAgent, reportAgentManifest } from '@hotelos/report-agent';
import { conciergeAgentManifest, createConciergeAgent } from '@hotelos/concierge-agent';
import {
  NOTIFICATION_CHANNEL_LABELS,
  NOTIFICATION_SOURCE_LABELS,
  NOTIFICATION_TRIGGER_EVENTS,
  manualTaskPermission,
} from '@hotelos/hotel-contracts';
import { createAccountingWorker } from '@hotelos/accounting-worker';
import { createBillingWorker } from '@hotelos/billing-worker';
import { CHANNEL_SYNC_WORKER_NAME, createChannelSyncWorker } from '@hotelos/channel-sync-worker';
import { parseToolArguments } from '@hotelos/llm';
import { createNotificationWorker, NOTIFICATION_WORKER_NAME } from '@hotelos/notification-worker';
import { createReservationWorker } from '@hotelos/reservation-worker';
import { createHousekeepingWorker } from '@hotelos/housekeeping-worker';
import { createFnbWorker } from '@hotelos/fnb-worker';
import { createInventoryWorker } from '@hotelos/inventory-worker';
import { createRoomWorker } from '@hotelos/room-worker';
import { createRouterAgent, routerAgentManifest } from '@hotelos/router-agent';
import { createWebchatGateway } from '@hotelos/webchat-gateway';
import { createWhatsAppGateway } from '@hotelos/whatsapp-gateway';
import { prismaUnfiltered } from '../db.js';
import { webchatGatewayService, webchatTransport } from '../modules/channels/webchat.js';
import { whatsappGatewayService } from '../modules/channels/whatsapp.js';
import { completeCommentary, explainVariance } from '../modules/budget/variance.js';
import { analysisInput, completeAnalysis, completeInsight, insightInput } from '../modules/surveys/responses.js';
import { completeReview, reviewInput, setReviewAgentProbe } from '../modules/reviews/analysis.js';
import { agentReviewInputs, createSuggestions } from '../modules/pricing/yield-service.js';
import { completeQuestion, failQuestion, handOffQuestion, prepareQuestion, runToolForAgent } from '../modules/report-chat/questions.js';
import { createLlmDeps } from '../modules/concierge/llm.js';
import { getAiSettingsCached } from '../modules/concierge/settings.js';
import { conciergeService, routerService } from '../modules/concierge/service.js';
import * as folioService from '../modules/folios/service.js';
import * as paymentService from '../modules/payments/service.js';
import * as accountingPostings from '../modules/accounting/postings.js';
import { syncPayrollRun } from '../modules/payroll/postings.js';
import { journalizeDay, journalizeSource } from '../modules/ledger/journalize.js';
import { createLoyaltyWorker } from '@hotelos/loyalty-worker';
import { createKbsWorker } from '@hotelos/kbs-worker';
import { onCheckInReverted, onCheckOutReverted, onCheckedIn, onCheckedOut, onRoomAssigned } from '../modules/kbs/queue.js';
import { onFolioItemVoided, syncFolioPoints, syncSpaPoints } from '../modules/loyalty/earning.js';
import { releasePaidOnlineOrder } from '../modules/pos/online-order.js';
import { consumeSale } from '../modules/stock/sales.js';
import { suggestPurchases } from '../modules/stock/suggestions.js';
import * as invoiceService from '../modules/invoicing/invoices.js';
import { enqueueTriggerNotifications } from '../modules/notifications/service.js';
import { raiseStaffAlert } from '../modules/notifications/staff-alerts.js';
import { requestApprovalStandalone } from '../modules/approvals/service.js';
import { createFromChannelRequest } from '../modules/reservations/service.js';
import {
  cancelOpenCheckoutTasks,
  createRequestTask,
  createSystemCleaningTask,
} from '../modules/housekeeping/service.js';
import { changeRequestStatus } from '../modules/guest-requests/service.js';
import { channelSyncService } from '../modules/channel-manager/service.js';
import { applySystemRoomState, autoAssignRoom } from '../modules/rooms/service.js';
import { registerAutoResponder, registerChannel } from './channels.js';
import { publishActivity } from './activity-stream.js';
import { readActorEnabled } from './actor-settings.js';
import { eventBus } from './events.js';
import { writeWithEvents } from './write.js';

/**
 * Aktörlerin veritabanına bağlandığı yer.
 *
 * `shared/actor-kit` ve worker paketleri altyapı bilmez; Prisma'ya dokunan
 * her şey burada. Açma/kapama ayarı `ActorSetting` tablosundan okunur
 * (`isEnabled`); yönetim paneli (modül 12) aynı tabloya yazar.
 */

let logger = { warn: () => {}, error: () => {} };

/** @param {{ warn: Function, error: Function }} next */
export function setActorLogger(next) {
  logger = next;
}

/**
 * Aktör bağımlılıkları. Hepsi filtresiz istemciyi kullanır: bu kayıtlar
 * (işlenmiş event, aktivite izi, manuel görev) sistemin defteri, soft-delete
 * filtresine tabi değil.
 */
const deps = {
  /**
   * Aynı event ikinci kez geldiyse işlenmemeli. `ProcessedEvent` üzerindeki
   * `(actorName, eventId)` unique kısıtı bunu veritabanı seviyesinde tutar.
   */
  isProcessed: async (actorName, eventId) => {
    const existing = await prismaUnfiltered.processedEvent.findFirst({
      where: { actorName, eventId },
      select: { id: true },
    });
    return Boolean(existing);
  },

  markProcessed: async (actorName, eventId, hotelId) => {
    try {
      await prismaUnfiltered.processedEvent.create({ data: { actorName, eventId, hotelId } });
    } catch (error) {
      // Yarış durumunda ikinci yazım unique kısıtına takılır; zaten işaretli
      // olması istediğimiz sonuç, hata değil.
      if (error?.code !== 'P2002') throw error;
    }
  },

  /**
   * Aktör açık mı? Kayıt yoksa varsayılan açıktır — yeni bir aktör eklendiğinde
   * kimse ayar girmeden çalışsın diye. Önbelleksiz: panelden kapatılan aktör
   * bir sonraki olayda durur.
   */
  isEnabled: (hotelId, actorName) => readActorEnabled(hotelId, actorName),

  /** Aktivite satırı (modül 10): yazılır, sonra canlı akışa haber verilir. */
  logActivity: async (entry) => {
    if (!entry.hotelId) return;
    const row = await prismaUnfiltered.activityLog.create({ data: entry, select: { id: true, hotelId: true, level: true } });
    publishActivity(row);
  },

  /**
   * İş personele düştü: görev yazılır ve işin modülüne yetkili personelin
   * ziline uyarı gider (aynı transaction — görev varsa uyarı da vardır).
   * Uyarı görevin kendisine götürür (modül 12'nin görev ekranı).
   */
  createManualTask: async (task) => {
    if (!task.hotelId) return;
    await writeWithEvents(async (tx, stage) => {
      const created = await tx.manualTask.create({
        data: {
          hotelId: task.hotelId,
          module: task.module,
          title: task.title,
          description: task.description ?? null,
          originalEvent: task.originalEvent ?? undefined,
          actorName: task.actorName ?? null,
          correlationId: task.correlationId ?? null,
        },
        select: { id: true },
      });
      await raiseStaffAlert(tx, stage, {
        hotelId: task.hotelId,
        kind: 'MANUAL_TASK',
        severity: 'WARNING',
        title: task.title,
        body: task.description ?? null,
        link: `/gorevler?gorev=${created.id}`,
        permission: manualTaskPermission(task.module),
        entityType: 'ManualTask',
        entityId: created.id,
      });
      await stage('manual_task.created', {
        hotelId: task.hotelId,
        taskId: created.id,
        module: task.module,
        actorName: task.actorName ?? null,
      });
    });
  },

  /**
   * Aktör "personel karar versin" dedi (modül 11): onay isteği ve bekleyen iş
   * aynı transaction'da açılır; yöneticinin ziline uyarı düşer. Aynı olay
   * yeniden gelirse ikinci istek açılmaz.
   */
  requestApproval: (request) => requestApprovalStandalone(request),

  logger: {
    warn: (...args) => logger.warn(...args),
    error: (...args) => logger.error(...args),
  },
};

/** Onay kuyruğunun "aktör artık yok" yolu için (bkz. `modules/approvals/subscribers.js`). */
export const createManualTaskForActor = (task) => deps.createManualTask(task);

/**
 * Aktör bu otelde açık mı (zamanlanmış işler için: ör. bekleyen mesajları
 * gönderen iş, geçit kapatıldıysa o otelin mesajını göndermez).
 * @param {string} hotelId
 * @param {string} actorName
 */
export const isActorEnabled = (hotelId, actorName) => deps.isEnabled(hotelId, actorName);

/**
 * Kayıtlı olmayabilen aktörler: sunucuda model anahtarı yoksa AI ajanları
 * kaydedilmez (bkz. `registerAiAgents`). Panel onları yine gösterir — neden
 * çalışmadıklarıyla — ve ayarları değiştirilebilir (anahtar gelince geçerli).
 */
const OPTIONAL_ACTORS = Object.freeze([
  { manifest: routerAgentManifest, reason: 'Sunucuda OPENAI_API_KEY tanımlı değil; ajan çalışmıyor' },
  { manifest: conciergeAgentManifest, reason: 'Sunucuda OPENAI_API_KEY tanımlı değil; ajan çalışmıyor' },
  { manifest: budgetAgentManifest, reason: 'Sunucuda OPENAI_API_KEY tanımlı değil; ajan çalışmıyor' },
  { manifest: insightAgentManifest, reason: 'Sunucuda OPENAI_API_KEY tanımlı değil; ajan çalışmıyor' },
  { manifest: pricingAgentManifest, reason: 'Sunucuda OPENAI_API_KEY tanımlı değil; ajan çalışmıyor (kural tabanlı yield çalışır)' },
  { manifest: reportAgentManifest, reason: 'Sunucuda OPENAI_API_KEY tanımlı değil; ajan çalışmıyor (sorular rapor talebi olarak personele düşer)' },
]);

/**
 * Geri bildirim ajanının servisi (modül 55): anket yorumunun etiketi ve dönem özeti. Model otelin ana modeli.
 */
const insightAgentService = {
  model: async (hotelId) => (await getAiSettingsCached(hotelId)).conciergeModel || null,
  sentiments: ['POSITIVE', 'NEUTRAL', 'NEGATIVE', 'MIXED'],
  analysisInput,
  completeAnalysis,
  insightInput,
  completeInsight,
  // Yorum sitesi yorumu (modül 54).
  reviewInput,
  completeReview,
};
// Yorum analiz kuyruğu yalnız ajan kayıtlıyken (sunucuda model anahtarı varken) ister.
setReviewAgentProbe(async (hotelId) => Boolean(actorRegistry.get('insight-agent')) && (await isActorEnabled(hotelId, 'insight-agent')));

/**
 * Bütçe yorum ajanının servisi (modül 27). Model otelin ana modeli
 * (concierge ile aynı ayar): fiyatı ve günlük AI bütçesi aynı yerden denetlenir.
 */
const budgetAgentService = {
  model: async (hotelId) => (await getAiSettingsCached(hotelId)).conciergeModel || null,
  explainVariance,
  completeCommentary,
};

/**
 * Fiyat ajanının servisi (modül 34). Model otelin ana modeli (bütçe ajanı
 * gibi). Öneriler kural tabanlı yield ile aynı kapıdan girer: `createSuggestions`
 * → M11 onayı; ajan fiyatı doğrudan DEĞİŞTİREMEZ.
 */
const pricingAgentService = {
  model: async (hotelId) => (await getAiSettingsCached(hotelId)).conciergeModel || null,
  reviewInputs: agentReviewInputs,
  submitSuggestions: (hotelId, proposals) => createSuggestions(hotelId, proposals, { requestedBy: 'pricing-agent' }),
};

/**
 * Rapor ajanının servisi (modül 24). Model otelin ana modeli; raporu ajan değil servis çalıştırır (MCP araçları),
 * cevabın tablosu sistemden gelir.
 */
const reportAgentService = {
  prepare: prepareQuestion,
  runData: runToolForAgent,
  complete: completeQuestion,
  fail: failQuestion,
  handOff: handOffQuestion,
};

/**
 * Yönetim panelinin aktör listesi (modül 12): kayıtlı aktörler ve kayıtlı
 * olmayan bilinen aktörler.
 *
 * @returns {Array<{ manifest: any, worker: any | null, registered: boolean, unavailableReason: string | null }>}
 */
export function actorCatalog() {
  const registered = actorRegistry.list().map((manifest) => ({
    manifest,
    worker: actorRegistry.get(manifest.name) ?? null,
    registered: true,
    unavailableReason: null,
  }));
  const names = new Set(registered.map((entry) => entry.manifest.name));
  const missing = OPTIONAL_ACTORS.filter(({ manifest }) => !names.has(manifest.name)).map(({ manifest, reason }) => ({
    manifest,
    worker: null,
    registered: false,
    unavailableReason: reason,
  }));
  return [...registered, ...missing];
}

/**
 * Aktörleri kaydeder ve event bus'a bağlar.
 *
 * İdempotent: `buildApp()` birden fazla kez çağrılabildiği için aynı aktör
 * ikinci kez kaydedilmez. `bindAll` da önce eski aboneliği kaldırır — aksi
 * hâlde tek rezervasyon için iki kez oda atanmaya çalışılırdı.
 */
/** Olay → misafir bildirimi eşlemesi (notification-worker'a verilir). */
const NOTIFICATION_TRIGGERS = Object.freeze(
  Object.fromEntries(
    Object.entries(NOTIFICATION_TRIGGER_EVENTS).flatMap(([trigger, eventNames]) =>
      [eventNames].flat().map((eventName) => [eventName, { trigger, label: NOTIFICATION_SOURCE_LABELS[trigger] }]),
    ),
  ),
);

export function registerActors() {
  if (!actorRegistry.get('room-worker')) {
    actorRegistry.register(createRoomWorker({ autoAssignRoom, applySystemRoomState }, deps));
  }
  if (!actorRegistry.get('housekeeping-worker')) {
    actorRegistry.register(
      createHousekeepingWorker(
        {
          createCleaningTask: createSystemCleaningTask,
          createRequestTask,
          cancelOpenCheckoutTasks,
          applySystemRoomState,
          completeGuestRequest: (hotelId, requestId, note) =>
            changeRequestStatus(hotelId, requestId, { status: 'DONE', note }),
        },
        deps,
      ),
    );
  }
  if (!actorRegistry.get('reservation-worker')) {
    actorRegistry.register(createReservationWorker({ createFromChannelRequest }, deps));
  }
  if (!actorRegistry.get('billing-worker')) {
    actorRegistry.register(
      createBillingWorker(
        {
          openStayOnCheckIn: folioService.openStayOnCheckIn,
          settleStayOnCheckOut: folioService.settleStayOnCheckOut,
          reverseCheckInFees: folioService.reverseCheckInFees,
          reopenStayOnCheckOutRevert: folioService.reopenStayOnCheckOutRevert,
          postReservationFee: folioService.postReservationFee,
          reverseReservationFees: folioService.reverseReservationFees,
          runRoomCharges: folioService.runRoomCharges,
          postExternalCharge: folioService.postExternalCharge,
          recordCheckInDeposit: paymentService.recordCheckInDeposit,
          reverseCheckInDeposits: paymentService.reverseCheckInDeposits,
          closeFolioIfSettled: folioService.closeFolioIfSettled,
          createFolioInvoiceDraft: invoiceService.createFolioInvoiceDraft,
        },
        deps,
      ),
    );
  }
  if (!actorRegistry.get(NOTIFICATION_WORKER_NAME)) {
    actorRegistry.register(
      createNotificationWorker(
        {
          triggers: NOTIFICATION_TRIGGERS,
          enqueue: enqueueTriggerNotifications,
          channelLabels: NOTIFICATION_CHANNEL_LABELS,
        },
        deps,
      ),
    );
  }
  // Muhasebe aktörü (modül 47): tahsilat, folyo aktarımı, mal kabul, prim ve etkinlik bedeli → cari / kasa-banka.
  if (!actorRegistry.get('accounting-worker')) {
    actorRegistry.register(
      createAccountingWorker(
        {
          syncFolioPayment: accountingPostings.syncFolioPayment,
          syncEventPayment: accountingPostings.syncEventPayment,
          syncPosPayment: accountingPostings.syncPosPayment,
          syncSpaPayment: accountingPostings.syncSpaPayment,
          syncGoodsReceipt: accountingPostings.syncGoodsReceipt,
          syncAgencyBonus: accountingPostings.syncAgencyBonus,
          syncEventCharge: accountingPostings.syncEventCharge,
          syncInvoice: accountingPostings.syncInvoice,
          syncPayrollRun,
          journalizeSource,
          journalizeDay,
        },
        deps,
      ),
    );
  }
  // Sadakat aktörü (modül 56): kapanan folyo / spa kasası → puan; yeniden açılan folyo → geri alma; iptal edilen puan indirimi → iade.
  if (!actorRegistry.get('loyalty-worker')) {
    actorRegistry.register(createLoyaltyWorker({ syncFolioPoints, syncSpaPoints, onFolioItemVoided }, deps));
  }
  // KBS aktörü (modül 58): giriş / çıkış / oda değişikliği / geri alma → kişi başına kimlik bildirimi kuyruğu.
  if (!actorRegistry.get('kbs-worker')) {
    actorRegistry.register(createKbsWorker({ onCheckedIn, onCheckedOut, onCheckInReverted, onCheckOutReverted, onRoomAssigned }, deps));
  }
  // Stok aktörü (modül 44): kapanan adisyon → reçeteden düşüm; miktarı düşen malzeme minimum altındaysa → stok talebi.
  if (!actorRegistry.get('inventory-worker')) {
    actorRegistry.register(createInventoryWorker({ consumeSale, suggestPurchases }, deps));
  }
  // Restoran aktörü (modül 39): Sanal POS ile ödenen online paket sipariş → mutfağa (modül 42'nin public sayfası).
  if (!actorRegistry.get('fnb-worker')) {
    actorRegistry.register(createFnbWorker({ releasePaidOnlineOrder }, deps));
  }
  // Kanal aktörü (modül 33): envanter / fiyat değişikliğini kanallara işaretler, kanal rezervasyonunu işler.
  if (!actorRegistry.get(CHANNEL_SYNC_WORKER_NAME)) {
    actorRegistry.register(createChannelSyncWorker(channelSyncService, deps));
  }
  registerChannelGateways();
  registerAiAgents();
  actorRegistry.bindAll(eventBus);
  return actorRegistry;
}

/**
 * WhatsApp ve web chat geçitleri (modül 8). Her zaman kayıtlı: kanalın bir
 * otelde açık olup olmadığı o otelin kanal ayarından okunur.
 */
function registerChannelGateways() {
  if (!actorRegistry.get('whatsapp-gateway')) {
    actorRegistry.register(createWhatsAppGateway(whatsappGatewayService, deps));
    registerChannel('WHATSAPP', { name: 'whatsapp-gateway' });
  }
  if (!actorRegistry.get('webchat-gateway')) {
    actorRegistry.register(createWebchatGateway(webchatGatewayService, webchatTransport, deps));
    registerChannel('WEBCHAT', { name: 'webchat-gateway' });
  }
}

/**
 * Router ve concierge ajanları (modül 8) — yalnızca model istemcisi varsa
 * (sunucuda `OPENAI_API_KEY`). Yoksa kaydedilmez: gelen kutusu yeni
 * konuşmaları personel modunda açar, AI modundaki konuşmaya gelen mesaj
 * konuşmayı personele alır (bkz. `aiActiveFor`).
 *
 * Testler sahte istemciyle kaydeder (`client`); kayıt bir kez yapılır.
 *
 * @param {{ client?: object | null }} [options]
 * @returns {boolean} ajanlar kayıtlı mı
 */
export function registerAiAgents({ client } = {}) {
  if (actorRegistry.get('concierge-agent')) return true;
  const llm = createLlmDeps(client !== undefined ? { client } : {});
  if (!llm.client) return false;
  actorRegistry.register(createRouterAgent(routerService, { ...deps, llm }));
  actorRegistry.register(createConciergeAgent(conciergeService, { ...deps, llm, parseArguments: parseToolArguments }));
  registerAutoResponder({ name: 'concierge-agent' });
  actorRegistry.register(createBudgetAgent(budgetAgentService, { ...deps, llm }));
  actorRegistry.register(createInsightAgent(insightAgentService, { ...deps, llm }));
  actorRegistry.register(createPricingAgent(pricingAgentService, { ...deps, llm }));
  actorRegistry.register(createReportAgent(reportAgentService, { ...deps, llm, parseArguments: parseToolArguments }));
  // Sonradan (testte) kaydedildiyse de bus'a bağlansın; bağlama tekrar edilebilir.
  actorRegistry.bindAll(eventBus);
  return true;
}

export { actorRegistry };
