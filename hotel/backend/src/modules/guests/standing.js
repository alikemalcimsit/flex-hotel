import { effectiveVipLevel, hasLoyalTag } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { createReadCache } from '../../lib/read-cache.js';
import { loadLoyaltySettings } from '../loyalty/shared.js';

/**
 * Misafirin ekranlarda işaretlenen durumu (paket A): VIP seviyesi, sorunlu, sadık. Rezervasyon listesi, ön büro,
 * oda planı, folyo ve panel aynı okuyucuyu kullanır; işaretler hiçbir yerde ayrı ayrı hesaplanmaz.
 *
 * Sebep (`problemReason`) burada dönmez: yalnız misafir kartını görebilen kullanıcıya, `attention` ucundan gider.
 */

/** Rezervasyonun `guest` seçimine eklenir. */
export const GUEST_STANDING_SELECT = Object.freeze({
  vipLevel: true,
  problemAt: true,
  tags: true,
  loyaltyAccount: { select: { status: true, tierCode: true } },
});

const TIER_TTL_MS = 60_000;
const entryTierCache = createReadCache({ ttlMs: TIER_TTL_MS, maxEntries: 2000 });

/**
 * "Sadık": otelin "Sadık" etiketi ya da sadakat programında giriş seviyesinin üstü. Program herkesi kendiliğinden üye
 * yapabildiği için üyelik tek başına sadakat sayılmaz (yoksa her misafir işaretlenirdi).
 *
 * @param {{ tags?: string[], loyaltyAccount?: { status: string, tierCode: string | null } | null } | null | undefined} guest
 * @param {string | null} entryTier programın ilk seviyesi
 */
export function isLoyalGuest(guest, entryTier) {
  if (hasLoyalTag(guest?.tags)) return true;
  const account = guest?.loyaltyAccount;
  return Boolean(account && account.status === 'ACTIVE' && account.tierCode && account.tierCode !== entryTier);
}

/**
 * Otelin işaret okuyucusu: `(guest, stayVipLevel) → { vipLevel, isProblem, isLoyal }`. Liste başına bir kez alınır.
 * @param {string} hotelId
 */
export async function guestStandingReader(hotelId) {
  const entryTier = await entryTierCache.get(hotelId, async () => (await loadLoyaltySettings(prisma, hotelId)).tiers[0]?.code ?? null);
  /** @param {any} guest `GUEST_STANDING_SELECT` @param {number | null} [stayVipLevel] yalnız bu konaklamanın seviyesi */
  return (guest, stayVipLevel = null) => ({
    vipLevel: effectiveVipLevel(guest?.vipLevel, stayVipLevel),
    isProblem: Boolean(guest?.problemAt),
    isLoyal: isLoyalGuest(guest, entryTier),
  });
}

/** VIP süzgecinde kartından VIP olan en fazla misafir (daha fazlası varsa süzgeç anlamını yitirmiştir). */
const MAX_VIP_CARDS = 5000;

/**
 * VIP konaklama koşulu: konaklamaya özel seviye ya da karttaki kalıcı seviye. Kartlar önce kısmi index'ten
 * (`Guest_hotelId_vip_idx`) okunur; rezervasyon tablosu misafirle birleştirilip taranmaz.
 * @param {import('@prisma/client').Prisma.TransactionClient | typeof prisma} db @param {string} hotelId
 */
export async function vipStayCondition(db, hotelId) {
  const cards = await db.guest.findMany({
    where: { hotelId, deletedAt: null, vipLevel: { not: null } },
    orderBy: { updatedAt: 'desc' },
    take: MAX_VIP_CARDS,
    select: { id: true },
  });
  return { OR: [{ vipLevel: { not: null } }, ...(cards.length ? [{ guestId: { in: cards.map((card) => card.id) } }] : [])] };
}
