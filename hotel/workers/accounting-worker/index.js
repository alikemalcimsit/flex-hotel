import { BaseWorker } from '@hotelos/actor-kit';
import { accountingWorkerManifest } from './manifest.js';

/**
 * Hata iş kuralından mı geliyor? Servisin tipli hataları HTTP durumu taşır; 4xx olanlar ("eşleme yok", "cari
 * seçilmemiş") tekrar denemekle düzelmez — beklemeden personelin önüne düşmeli.
 * @param {unknown} error
 */
function markBusinessErrorsFinal(error) {
  const status = /** @type {{ statusCode?: number }} */ (error)?.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    /** @type {{ retryable?: boolean }} */ (error).retryable = false;
  }
  return error;
}

/** @param {() => Promise<any>} work */
async function run(work) {
  try {
    return await work();
  } catch (error) {
    throw markBusinessErrorsFinal(error);
  }
}

/** Ödeme satırını muhasebe açısından değiştiren etkinlik / restoran ödeme haberleri. */
const POSTED_PAYMENT_CHANGES = Object.freeze(['RECEIVED', 'POSTED', 'VOIDED']);
/** Etkinlik bedelini değiştiren haberler: gerçekleşti, iptal edildi (iptal bedeli), kaybedildi (yazılmışsa geri alınır). */
const EVENT_CHARGE_CHANGES = Object.freeze(['COMPLETED', 'CANCELLED', 'LOST']);
/** Prim hak edişinin cari etkisini değiştiren haberler. */
const BONUS_CHANGES = Object.freeze(['APPROVED', 'PAID', 'PAYMENT_REVERTED', 'REOPENED']);

/** @param {{ posted?: boolean, skipped?: string, message?: string | null }} result @param {string} fallback */
const said = (result, fallback) => ({ message: result.message ?? result.skipped ?? fallback, meta: { posted: Boolean(result.posted) } });

/**
 * Olay → muhasebe işi eşlemesi. Aktör bununla çalışır; backend eşitlemesi de aynı eşlemeyle muhasebeye işlenemeyip
 * manuel göreve düşmüş olayları yeniden dener (eşleme ya da cari düzeltildikten sonra görev kendiliğinden kapanır).
 * @param {ConstructorParameters<typeof AccountingWorker>[0]} service
 * @returns {Record<string, (payload: any) => Promise<{ message: string, meta?: object }>>}
 */
export function accountingHandlers(service) {
  return {
    /** Folyo tahsilatı işlendi (doğrudan ya da onaylanınca): kasaya / bankaya ya da cariye. */
    'payment.received': async (payload) => said(await run(() => service.syncFolioPayment(payload.hotelId, payload.paymentId)), 'Folyo tahsilatı işlendi'),
    /** İade işlendi: kasadan / bankadan çıkış ya da carinin alacağı. */
    'payment.refunded': async (payload) => said(await run(() => service.syncFolioPayment(payload.hotelId, payload.paymentId)), 'Folyo iadesi işlendi'),
    /** Misafir adına kasadan ödeme: kasadan çıkış, misafirin borcu. */
    'payment.paid_out': async (payload) => said(await run(() => service.syncFolioPayment(payload.hotelId, payload.paymentId)), 'Misafir adına ödeme işlendi'),
    /** Hatalı ödeme iptal edildi: iptal kaydı ters hareketle düşer. */
    'payment.voided': async (payload) => said(await run(() => service.syncFolioPayment(payload.hotelId, payload.reversalId)), 'Ödeme iptali ters kayıtla düşüldü'),
    'banquet.payment.changed': async (payload) => {
      if (!POSTED_PAYMENT_CHANGES.includes(payload.change)) return { message: 'Muhasebe etkisi yok (onay bekliyor / reddedildi)' };
      return said(await run(() => service.syncEventPayment(payload.hotelId, payload.paymentId)), 'Etkinlik tahsilatı işlendi');
    },
    'pos.payment.changed': async (payload) => {
      if (!POSTED_PAYMENT_CHANGES.includes(payload.change)) return { message: 'Muhasebe etkisi yok (onay bekliyor / reddedildi)' };
      return said(await run(() => service.syncPosPayment(payload.hotelId, payload.paymentId)), 'Restoran tahsilatı işlendi');
    },
    'spa.payment.changed': async (payload) => {
      if (!POSTED_PAYMENT_CHANGES.includes(payload.change)) return { message: 'Muhasebe etkisi yok (onay bekliyor / reddedildi)' };
      return said(await run(() => service.syncSpaPayment(payload.hotelId, payload.paymentId)), 'Spa tahsilatı işlendi');
    },
    /** Mal kabul: tedarikçi carisine vadeli borcumuz. */
    'purchase.goods.received': async (payload) => said(await run(() => service.syncGoodsReceipt(payload.hotelId, payload.receiptId)), 'Mal kabul cariye işlendi'),
    /** Prim hak edişi onaylandı / ödendi / yeniden açıldı: acente carisi hedefe eşitlenir. */
    'agency.bonus.changed': async (payload) => {
      if (!BONUS_CHANGES.includes(payload.change)) return { message: 'Muhasebe etkisi yok' };
      return said(await run(() => service.syncAgencyBonus(payload.hotelId, payload.bonusId)), 'Prim hak edişi cariye işlendi');
    },
    /** Etkinlik gerçekleşti / iptal edildi / kaybedildi: müşteri carisi bedele eşitlenir. */
    'banquet.event.changed': async (payload) => {
      if (!EVENT_CHARGE_CHANGES.includes(payload.change)) return { message: 'Muhasebe etkisi yok' };
      return said(await run(() => service.syncEventCharge(payload.hotelId, payload.eventId)), 'Etkinlik bedeli cariye işlendi');
    },
    /** Fatura kesildi: numara alacağı doğuran cari harekete bağlanır; serbest fatura cariye borç. */
    'invoice.issued': async (payload) => said(await run(() => service.syncInvoice(payload.hotelId, payload.invoiceId)), 'Fatura cariye bağlandı'),
    /** Fatura iptal edildi: bağ çözülür; serbest faturanın borcu ters kayıtla düşer. */
    'invoice.cancelled': async (payload) => said(await run(() => service.syncInvoice(payload.hotelId, payload.invoiceId)), 'Fatura iptali cariye işlendi'),
    /** Bordro onaylandı: net ücret, SGK, vergi, BES ve icra / nafaka carilere tahakkuk. */
    'payroll.run.approved': async (payload) => said(await run(() => service.syncPayrollRun(payload.hotelId, payload.runId)), 'Bordro tahakkuku işlendi'),
    /** Maaş ödendi: kasadan / bankadan çıkış, personel carisi kapanır (diğer bordro haberlerinin muhasebe etkisi yok). */
    'payroll.run.changed': async (payload) => {
      if (payload.change !== 'PAID') return { message: 'Muhasebe etkisi yok' };
      return said(await run(() => service.syncPayrollRun(payload.hotelId, payload.runId)), 'Maaş ödemesi işlendi');
    },
    /** Ön muhasebe kaydı yazıldı (kendi yazdığı dahil): belgenin kayıtları yevmiye fişine (genel muhasebe, modül 48). */
    'accounting.posted': async (payload) => {
      if (!payload.sourceId) return { message: 'Yevmiye fişi için kaynak belge yok (eski yayın)' };
      return said(await run(() => service.journalizeSource(payload.hotelId, payload.sourceId)), 'Yevmiye fişi yazıldı');
    },
    /**
     * Gün kapandı: günün gelir fişi (folyo kalemleri, kapanan adisyonlar, spa); ardından — otel açtıysa — o güne kadarki
     * fişlerle dış muhasebe aktarım partisi (modül 96). Sıra önemli: parti gelir fişini de almalı.
     */
    'night.audit.closed': async (payload) => {
      const revenue = await run(() => service.journalizeDay(payload.hotelId, payload.businessDay));
      if (!service.exportAfterDay) return said(revenue, 'Günlük gelir fişi yazıldı');
      const exported = await run(() => service.exportAfterDay(payload.hotelId, payload.businessDay));
      const message = [revenue.message ?? revenue.skipped ?? 'Günlük gelir fişi yazıldı', exported.message ?? exported.skipped].filter(Boolean).join(' · ');
      return { message, meta: { posted: Boolean(revenue.posted), exported: Boolean(exported.posted) } };
    },
  };
}

/**
 * Muhasebe aktörü.
 *
 * Servisi dışarıdan alır: paket ne Prisma ne HTTP bilir, sahte servisle veritabanısız test edilir. Kararlar
 * (hangi hesap, hangi tutar, başlangıç gününden önce mi) serviste; aktör olayı doğru işe çevirir ve sonucu
 * okunur yazar. Servis kaynak belgeden okur ve idempotenttir: aynı olay iki kez gelse de kayıt bir kez yazılır.
 */
class AccountingWorker extends BaseWorker {
  /**
   * @param {{
   *   syncFolioPayment: (hotelId: string, paymentId: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   syncEventPayment: (hotelId: string, paymentId: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   syncPosPayment: (hotelId: string, paymentId: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   syncSpaPayment: (hotelId: string, paymentId: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   syncGoodsReceipt: (hotelId: string, receiptId: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   syncAgencyBonus: (hotelId: string, bonusId: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   syncEventCharge: (hotelId: string, eventId: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   syncInvoice: (hotelId: string, invoiceId: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   syncPayrollRun: (hotelId: string, runId: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   journalizeSource: (hotelId: string, sourceId: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   journalizeDay: (hotelId: string, day: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   *   exportAfterDay?: (hotelId: string, day: string) => Promise<{ posted?: boolean, skipped?: string, message?: string | null }>,
   * }} service
   * @param {object} deps BaseWorker bağımlılıkları
   */
  constructor(service, deps) {
    super(
      accountingWorkerManifest,
      accountingHandlers(service),
      deps,
    );
  }

  /**
   * Manuel görevin başlığı: hangi belge muhasebeye işlenecek. Muhasebeci sorunu (eşleme, cari) düzeltip
   * Muhasebe → Eşitle ile dönemi tamamlar.
   * @param {string} eventName @param {any} payload
   */
  describeFallback(eventName, payload) {
    switch (eventName) {
      case 'payment.received':
        return 'Folyo tahsilatı muhasebeye işlenecek (kasa / banka ya da cari)';
      case 'payment.refunded':
        return 'Folyo iadesi muhasebeye işlenecek';
      case 'payment.paid_out':
        return 'Misafir adına kasadan ödeme muhasebeye işlenecek';
      case 'payment.voided':
        return 'Ödeme iptali muhasebeye ters kayıtla işlenecek';
      case 'banquet.payment.changed':
        return 'Etkinlik tahsilatı kasaya / bankaya ve müşteri carisine işlenecek';
      case 'pos.payment.changed':
        return 'Restoran tahsilatı kasaya / bankaya işlenecek';
      case 'spa.payment.changed':
        return 'Spa tahsilatı kasaya / bankaya işlenecek';
      case 'purchase.goods.received':
        return 'Mal kabul tedarikçi carisine işlenecek';
      case 'agency.bonus.changed':
        return 'Acente prim hak edişi acente carisine işlenecek';
      case 'banquet.event.changed':
        return 'Etkinlik bedeli müşteri carisine işlenecek';
      case 'invoice.issued':
        return `Fatura ${payload?.number ?? ''} cariye bağlanacak`.trim();
      case 'invoice.cancelled':
        return `Fatura ${payload?.number ?? ''} iptali cariye işlenecek`.trim();
      case 'payroll.run.approved':
        return 'Onaylanan bordro carilere tahakkuk ettirilecek';
      case 'payroll.run.changed':
        return 'Maaş ödemesi kasaya / bankaya ve personel carilerine işlenecek';
      case 'accounting.posted':
        return `Ön muhasebe kaydı (${payload?.source ?? ''}) yevmiye fişine çevrilecek: kuralı / hesabı düzeltip Genel muhasebe → Ayarlar → Eşitle`.replace(' ()', '');
      case 'night.audit.closed':
        return `${payload?.businessDay ?? ''} gününün gelir fişi yazılacak (Genel muhasebe → Ayarlar → Eşitle)`.trim();
      default:
        return super.describeFallback(eventName, payload);
    }
  }
}

export { accountingWorkerManifest };

/**
 * @param {ConstructorParameters<typeof AccountingWorker>[0]} service
 * @param {ConstructorParameters<typeof AccountingWorker>[1]} deps
 */
export function createAccountingWorker(service, deps) {
  return new AccountingWorker(service, deps);
}
