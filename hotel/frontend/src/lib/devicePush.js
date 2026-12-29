import { MOBILE_APP_PATH } from '@hotelos/hotel-contracts';

/**
 * Bu cihazın bildirim kaydını tarayıcıdan da siler (modül 73). Sunucu oturumla birlikte kendi kaydını siler; çıkış anında
 * bağlantı yoksa o istek gitmez, buradaki silme yine de bildirimi keser. Kayıt yoksa ya da desteklenmiyorsa bir şey yapmaz.
 */
export async function dropDevicePush() {
  try {
    const registration = await globalThis.navigator?.serviceWorker?.getRegistration(MOBILE_APP_PATH);
    await (await registration?.pushManager?.getSubscription())?.unsubscribe();
  } catch {
    // Çıkışı bekletmez.
  }
}
