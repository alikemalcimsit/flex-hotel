import { HOUSEKEEPING_CLEANING_TYPES, effectiveVipLevel } from '@hotelos/hotel-contracts';

const DAY_MS = 86_400_000;

/**
 * Kat hizmetleri (modül 14) — saf kurallar. Veritabanı bilmez; servis veriyi
 * toplar, karar buradan çıkar. Böylece sabah görev üretimi ve kat haritası
 * veritabanısız test edilir.
 */

/**
 * Sabah STAYOVER planı: hangi odalara konaklama temizliği görevi açılacak?
 *
 * Kural: içeride misafiri olan (`CHECKED_IN`) ve **bugün çıkmayacak** her oda
 * konaklama temizliği alır. Bugün çıkacak oda almaz — çıkışta zaten çıkış
 * temizliği açılacak; ikisini birden açmak görevliyi aynı odaya iki kez
 * gönderir. O gün için görevi (hangi durumda olursa olsun — şef iptal
 * ettiyse kararına saygı) ya da hâlâ açık bir temizlik görevi olan oda da
 * atlanır: üretim her 10 dakikada bir koştuğu için aynı görevi iki kez
 * açmamak üretimin kendisinin işidir, veritabanı kısıtı son emniyettir.
 *
 * @param {{
 *   businessDate: Date,
 *   stays: Array<{ roomId: string | null, checkOut: Date }>,
 *   skipRoomIds: Iterable<string>,
 * }} input
 * @returns {string[]} görev açılacak oda id'leri (tekrarsız)
 */
export function buildStayoverPlan({ businessDate, stays, skipRoomIds }) {
  const skip = new Set(skipRoomIds);
  const rooms = new Set();
  for (const stay of stays) {
    if (!stay.roomId || skip.has(stay.roomId)) continue;
    // Gün bazında: çıkış saatli tutulabilir (12:00 çıkış = 09:00Z); çıkış günü bugün ya da önceyse oda kalmıyor.
    if (stay.checkOut.getTime() < businessDate.getTime() + DAY_MS) continue;
    rooms.add(stay.roomId);
  }
  return [...rooms];
}

/**
 * Odanın bugünü: giriş / çıkış var mı, misafir saat bildirdi mi, odadaki ya da gelecek misafir VIP mi (paket A).
 * @typedef {{ arrivalToday: boolean, arrivalTime: string | null, departureToday: boolean, departureTime: string | null, vipLevel: number | null }} RoomDay
 */

/** @type {Readonly<RoomDay>} */
const PLAIN_DAY = Object.freeze({ arrivalToday: false, arrivalTime: null, departureToday: false, departureTime: null, vipLevel: null });

/**
 * Bugünkü girişler ve içerideki konaklamalardan oda başına gün bilgisi. Aynı odada çıkan ve gelen varsa ikisi de
 * işlenir; VIP seviyesi ikisinin üstünü olanıdır (çıkan VIP için de gelen VIP için de özen gerekir).
 *
 * @param {{
 *   arrivals: Array<{ roomId: string | null, time: string | null, vipLevel: number | null }>,
 *   inHouse: Array<{ roomId: string | null, departsToday: boolean, time: string | null, vipLevel: number | null }>,
 * }} input
 * @returns {Map<string, RoomDay>}
 */
export function buildRoomDays({ arrivals, inHouse }) {
  const days = new Map();
  const merge = (roomId, vipLevel, patch) => {
    if (!roomId) return;
    const day = days.get(roomId) ?? PLAIN_DAY;
    days.set(roomId, { ...day, ...patch, vipLevel: effectiveVipLevel(day.vipLevel, vipLevel) });
  };
  for (const stay of inHouse) merge(stay.roomId, stay.vipLevel, stay.departsToday ? { departureToday: true, departureTime: stay.time } : {});
  for (const stay of arrivals) merge(stay.roomId, stay.vipLevel, { arrivalToday: true, arrivalTime: stay.time });
  return days;
}

/** @param {Map<string, RoomDay> | undefined} days @param {string} roomId @returns {RoomDay} */
export const roomDayOf = (days, roomId) => days?.get(roomId) ?? { ...PLAIN_DAY };

/**
 * Oda durum haritası: odalar kat kat gruplanır, her kutuya açık görevi ve
 * bugünkü giriş / çıkış işaretleri iliştirilir.
 *
 * Giriş bekleyen odanın kutusu öne çıkar: temizliğin zamanında bitmesi o
 * odanın akşam satılabilmesi demek (oda atama temiz odayı öne alıyor).
 *
 * @param {Array<{ id: string, number: string, floor: number, occupancy: string, housekeepingStatus: string }>} rooms
 * @param {Map<string, object>} openTaskByRoom oda id → açık görev özeti
 * @param {Map<string, RoomDay>} dayByRoom oda id → bugünkü giriş / çıkış ve VIP bilgisi
 * @param {Set<string>} blockedRoomIds bugün arızalı / hizmet dışı odalar
 * @returns {Array<{ floor: number, rooms: object[] }>} kat numarasına göre artan
 */
export function buildFloorMap(rooms, openTaskByRoom, dayByRoom, blockedRoomIds) {
  const floors = new Map();
  for (const room of rooms) {
    const entry = {
      id: room.id,
      number: room.number,
      floor: room.floor,
      occupancy: room.occupancy,
      housekeepingStatus: room.housekeepingStatus,
      openTask: openTaskByRoom.get(room.id) ?? null,
      ...roomDayOf(dayByRoom, room.id),
      blocked: blockedRoomIds.has(room.id),
    };
    const list = floors.get(room.floor) ?? [];
    floors.set(room.floor, [...list, entry]);
  }

  return [...floors.entries()]
    .sort(([a], [b]) => a - b)
    .map(([floor, floorRooms]) => ({
      floor,
      rooms: [...floorRooms].sort((a, b) => a.number.localeCompare(b.number, 'tr', { numeric: true })),
    }));
}

/**
 * Görev odanın kat hizmeti durumunu sürer mi? Misafir isteği görevi (havlu)
 * odayı "Temizleniyor" yapmaz.
 *
 * @param {string} type
 */
export function isCleaningTask(type) {
  return HOUSEKEEPING_CLEANING_TYPES.includes(type);
}

/**
 * Günlük özet sayaçları. Liste sorgusunun grup sonuçları tek nesneye iner;
 * ekran kartları (bekleyen / temizlenen / kontrol bekleyen / biten) bunu okur.
 *
 * @param {Array<{ status: string, _count: number | { _all: number } }>} groups
 * @param {{ awaitingInspection?: number, issues?: number }} [extras]
 */
export function summarizeTasks(groups, extras = {}) {
  const counts = { PENDING: 0, IN_PROGRESS: 0, DONE: 0, CANCELLED: 0 };
  for (const group of groups) {
    const count = typeof group._count === 'number' ? group._count : (group._count?._all ?? 0);
    if (group.status in counts) counts[group.status] = count;
  }
  return {
    pending: counts.PENDING,
    inProgress: counts.IN_PROGRESS,
    done: counts.DONE,
    cancelled: counts.CANCELLED,
    open: counts.PENDING + counts.IN_PROGRESS,
    awaitingInspection: extras.awaitingInspection ?? 0,
    issues: extras.issues ?? 0,
  };
}
