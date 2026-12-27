import { defineActor } from '@hotelos/actor-kit';

/**
 * Muhasebe aktörü (modül 47): sistemin para olaylarını ön muhasebeye işler — cari ve kasa / banka hareketleri.
 *
 * Kapatılırsa hiçbir şey kaybolmaz: kayıtlar yazılmaz, iş "Ön muhasebe" manuel görevine düşer; muhasebeci
 * eşleme / cari sorununu düzeltip Muhasebe → Eşitle ile dönemi tamamlar (aynı servis, aynı kaynak anahtarı:
 * aktör sonradan açılıp olay yeniden gelse de kayıt ikinci kez yazılmaz).
 */
export const accountingWorkerManifest = defineActor({
  name: 'accounting-worker',
  module: 'accounting',
  title: 'Muhasebe aktörü',
  packageName: '@hotelos/accounting-worker',
  type: 'worker',
  description:
    'Ön büro, etkinlik, restoran ve spa tahsilatlarını yöntem eşlemesine göre kasaya / bankaya işler; "Acente / cari" ve ' +
    "voucher'la kapatılan folyoyu seçilen cariye borç yazar. Etkinlik tahsilatını müşteri carisinden düşer, gerçekleşen " +
    'etkinliğin bedelini (iptalde iptal bedelini) müşteri carisine borç yazar. Mal kabulü tedarikçi carisine vadeli ' +
    'borcumuz olarak, onaylanan acente primini acente carisine alacak olarak işler. Ödeme iptalini ters kayıtla düşer. ' +
    'Kesilen faturanın numarasını alacağı doğuran cari harekete bağlar; serbest faturayı cariye borç yazar, iptalinde ' +
    'bağı çözer ve serbest faturanın borcunu ters kayıtla düşer. ' +
    'Onaylanan bordroyu personel (net ücret), SGK, vergi dairesi, BES ve icra / nafaka carilerine tahakkuk ettirir; maaş ödemesini kasadan / ' +
    'bankadan çıkış ve personel carisine borç olarak işler. ' +
    'Genel muhasebe (48): yazdığı her cari / kasa-banka hareketini belgenin yevmiye fişine çevirir (kasa hesabı, cari kontrol hesabı, ' +
    'gelir / KDV / stok / gider karşı hesapları kurallardan); gün kapanışında günün gelir fişini yazar (folyo kalemleri, adisyonlar, spa). ' +
    'Dış muhasebe aktarımı (96): otel açtıysa gün kapanışından sonra o güne kadarki fişlerle Logo / Luca / Netsis … partisi açar. ' +
    'Kapalıyken ya da işleyemediğinde iş manuel görev olarak düşer.',
  subscribes: [
    'payment.received',
    'payment.refunded',
    'payment.paid_out',
    'payment.voided',
    'banquet.payment.changed',
    'pos.payment.changed',
    'spa.payment.changed',
    'purchase.goods.received',
    'agency.bonus.changed',
    'banquet.event.changed',
    'invoice.issued',
    'invoice.cancelled',
    'payroll.run.approved',
    'payroll.run.changed',
    'accounting.posted',
    'night.audit.closed',
  ],
  publishes: ['accounting.posted', 'ledger.changed', 'accounting.export.changed'],
  retry: { attempts: 3, backoffMs: 400 },
  fallbackModule: 'Ön muhasebe',
});
