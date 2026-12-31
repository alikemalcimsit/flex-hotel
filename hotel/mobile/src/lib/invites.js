/**
 * Ana ekrandaki davetler (modül 73): "ana ekrana ekle", "bildirimleri aç" ve "yüzle / parmak iziyle aç". Aynı anda yalnız biri görünür,
 * "Sonra" denince bir süre susar: her açılışta otelin sayılarının önüne geçmesinler. Ayarlar sayfasında hepsi hep durur.
 */

export const INVITE = Object.freeze({ INSTALL: 'INSTALL', PUSH: 'PUSH', UNLOCK: 'UNLOCK' });
const SNOOZE_MS = 14 * 24 * 60 * 60_000;
const keyOf = (invite) => `hotelos.mobile.later.${invite}`;

/** @param {Storage} storage */
export const inviteSnooze = (storage) => ({
  /** @param {string} invite @param {number} [now] */
  isActive: (invite, now = Date.now()) => {
    try {
      const at = Number(storage.getItem(keyOf(invite)));
      // Saati ileri alınmış telefonda yazılan tarih daveti sonsuza dek susturmasın.
      return at > 0 && at <= now && now - at < SNOOZE_MS;
    } catch {
      return false;
    }
  },
  /** @param {string} invite @param {number} [now] */
  start: (invite, now = Date.now()) => {
    try {
      storage.setItem(keyOf(invite), String(now));
    } catch {
      // Depo kapalıysa davet yalnız bu açılışta gizlenir.
    }
  },
});

/** Sırada hangi davet var? @param {{ canInstall: boolean, canPush: boolean, canUnlock: boolean, isLater: (invite: string) => boolean }} input */
export function nextInvite({ canInstall, canPush, canUnlock, isLater }) {
  if (canInstall && !isLater(INVITE.INSTALL)) return INVITE.INSTALL;
  if (canPush && !isLater(INVITE.PUSH)) return INVITE.PUSH;
  if (canUnlock && !isLater(INVITE.UNLOCK)) return INVITE.UNLOCK;
  return null;
}
