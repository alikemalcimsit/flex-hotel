import { defineActor } from '@hotelos/actor-kit';

/**
 * Restoran aktörü (modül 39'un fnb-worker'ı): restoran tarafının kural tabanlı işleri.
 *
 * **Sahip olduğu iş:** Sanal POS ile ödenen online paket sipariş (`fnb.online_order.paid`, modül 42'nin public
 * sayfası) → mutfağa düşürür (paket servis noktasının vardiyasında adisyon + tur + paket sipariş, Sanal POS ön
 * ödemesi adisyona). Sipariş bu arada iptal edildiyse düşürmez, iade için kritik zil çalar.
 *
 * **Bilinçli olarak dinlemedikleri** (çift işlem olmasın):
 * - `fnb.order.placed` — mutfak fişi turun kendisidir (`PosOrder` NEW, POS aynı transaction'da yazar); mutfak ekranı
 *   (modül 40) onu okur, olay yalnız ekranı tazeler. Fişi olaydan sonra ayrıca açmak gecikme ve kayıp fiş riski olurdu.
 * - `fnb.order.paid` — stok düşümü stok aktörünün (inventory-worker, modül 44); yazarkasa fişi kuralı 74'te buraya gelir.
 * - `fnb.order.charged` — folyo kalemi folyo aktörünün (billing-worker).
 *
 * Kapatılırsa ödenmiş online sipariş **"Restoran" manuel görevine** düşer (garson; paket panosunda "Mutfağa gönder").
 */
export const fnbWorkerManifest = defineActor({
  name: 'fnb-worker',
  module: 'pos',
  title: 'Restoran aktörü',
  packageName: '@hotelos/fnb-worker',
  type: 'worker',
  description:
    'Online sipariş sayfasından kartla (Sanal POS) ödenen paket siparişi mutfağa düşürür: paket servis noktasının açık ' +
    'vardiyasında adisyon ve tur açar (kalemler müşterinin ödediği fiyatla), ön ödemeyi adisyona yazar, garsona haber verir. ' +
    'Sipariş bu arada iptal edildiyse mutfağa göndermez, iade için uyarı çalar. Açık vardiya yoksa ya da toplam tutmazsa ' +
    'iş garsonun önüne düşer. Kapalıyken ödenmiş sipariş garsona manuel görev olarak düşer (panoda "Mutfağa gönder").',
  subscribes: ['fnb.online_order.paid'],
  publishes: ['fnb.order.placed', 'pos.delivery.changed', 'pos.online_order.changed', 'staff.alert.raised'],
  retry: { attempts: 3, backoffMs: 400 },
  fallbackModule: 'Restoran',
});
