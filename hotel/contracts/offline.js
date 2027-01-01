/**
 * İnternetsiz çalışma (modül 73, 3. parça): telefonda yapılan iş sıraya yazılır, bağlantı gelince sırayla gönderilir.
 *
 * Her iş telefonda bir numara alır. Bağlantı tam kayıt sırasında koparsa telefon aynı işi yeniden yollar; sunucu numarayı tanır ve
 * ikinci kez yapmaz. İşin yaşı da gelir: "Bitti" 14.05'te basılıp 14.40'ta ulaştıysa kayda 14.05 yazılır. Saat değil yaş yollanır,
 * çünkü telefonun saati yanlış olabilir.
 *
 * Yalnız aşağıdaki işler sıraya girer. Para işlemi (tahsilat, iade, folyo, kasa, fatura) hiçbir zaman eklenmez: bakiyeyi görmeden,
 * iki kişi birden işlem yapabilir.
 */

/** İşin numarası (uuid). */
export const OFFLINE_REQUEST_HEADER = 'x-offline-request';
/** İşin yapılmasından bu yana geçen süre (ms). */
export const OFFLINE_AGE_HEADER = 'x-offline-age';

/** Sunucuda bu işi kabul eden uç aynı adı `config.offline` ile taşır; telefonda karşılığı `lib/offline/actions.js`. */
export const OFFLINE_ACTION = Object.freeze({
  HOUSEKEEPING_START: 'housekeeping.start',
  HOUSEKEEPING_COMPLETE: 'housekeeping.complete',
  HOUSEKEEPING_ISSUE: 'housekeeping.issue',
});

/** Bundan eski iş kendiliğinden gönderilmez, kişiye sorulur. */
export const OFFLINE_MAX_AGE_HOURS = 72;
export const OFFLINE_MAX_AGE_MS = OFFLINE_MAX_AGE_HOURS * 60 * 60_000;
