/**
 * Online sipariş takibinin saf yardımcıları (modül 42'nin public sayfası). Sözleşmenin `onlineTrackStepIndex`'iyle
 * aynı kural (misafir paketi sözleşmeyi taşımaz; `src/lib/guestOnlineOrder.test.js` karşılaştırır).
 */

/** Takip çizgisinin adımları. */
export const TRACK_STEPS = Object.freeze(['PLACED', 'RECEIVED', 'PREPARING', 'ON_THE_WAY', 'DELIVERED']);

/** Durumun takip çizgisindeki sırası (iptalde -1). @param {string} status */
export function stepIndex(status) {
  if (status === 'CANCELLED') return -1;
  if (status === 'RECEIVED') return 1;
  if (status === 'PREPARING' || status === 'READY') return 2;
  if (status === 'ON_THE_WAY') return 3;
  if (status === 'DELIVERED') return 4;
  return 0;
}
