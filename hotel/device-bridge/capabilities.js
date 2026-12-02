/**
 * Yetenek (capability) sözlüğü (modül 62). Adaptör sabit bir yöntem listesi değil, **yapabildiklerini** bildirir; kuyruk bir
 * komutu (eylem) ancak cihazın adaptörü o yeteneği taşıyorsa gönderir, taşımıyorsa eşdeğerini kurar (ör. oda taşıma yoksa
 * eski odayı kapat + yeni odayı aç). Yeni cihaz türleri (2.0'da ÖKC — modül 74, oda yönetimi GRMS — modül 89) aynı çerçeveye
 * yeni yetenek adlarıyla eklenir; mevcut adaptörler etkilenmez.
 *
 * Bu dosya sözleşmedeki (`@hotelos/hotel-contracts` → devices.js) eylem → yetenek eşlemesinin köprü tarafındaki kopyasıdır:
 * köprü otelin bilgisayarında tek başına çalışır, sözleşme paketine bağlı değildir. İkisinin aynı olduğunu arka ucun birim
 * testi denetler.
 */
export const ACTION_CAPABILITY = Object.freeze({
  TEST_CONNECTION: 'testConnection',
  ENCODE_KEY: 'encodeKey',
  DUPLICATE_KEY: 'duplicateKey',
  REVOKE_KEY: 'revokeKey',
  MOVE_KEY: 'moveKey',
  READ_KEY: 'readKey',
  OPEN_LINE: 'openLine',
  CLOSE_LINE: 'closeLine',
  MOVE_LINE: 'moveLine',
  SET_DND: 'setDnd',
  WAKEUP_CALL: 'wakeupCall',
  CHARGE_CARD: 'chargeCard',
});
