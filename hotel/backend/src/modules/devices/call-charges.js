import { callChargeOf, callDurationSeconds, extensionFor } from '@hotelos/hotel-contracts';
import { writeWithEvents } from '../../lib/write.js';
import { deviceOptions } from './rules.js';
import { logDevice, prisma } from './shared.js';

/**
 * Santralden gelen konuşma kayıtlarının ücreti (modül 62): cihazda "konuşma ücretini folyoya işle" açıksa her ücretli kayıt
 * için `phone.call.charged` yayınlanır; billing-worker tutarı odadaki misafirin folyosuna yazar (içeride misafir yoksa iş
 * folyo yetkilisine görev olarak düşer). `reference` oda + arama zamanından türetilir: köprü aynı kaydı yeniden gönderirse
 * folyo kalemi tekrar yazılmaz (`sourceKey`).
 */

const REFERENCE_PREFIX = 'TEL';
const MAX_REFERENCE_LENGTH = 60;

/** "2026-12-04T10:15:30" → "20261204101530". @param {unknown} value */
const compactTime = (value) => String(value ?? '').replace(/[^0-9]/g, '').slice(0, 14);

/** @param {number} seconds */
function durationLabel(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes} dk ${seconds % 60} sn`;
}

/**
 * Santralin bildirdiği oda / dahili numarasından oda: doğrudan oda numarası ya da cihazın oda → dahili kalıbıyla eşleşen.
 * @param {Array<{ id: string, number: string }>} rooms @param {string} pattern @param {string} reported
 */
function roomFor(rooms, pattern, reported) {
  return rooms.find((room) => room.number === reported) ?? rooms.find((room) => extensionFor(pattern, room.number) === reported) ?? null;
}

/**
 * Bir konuşma kaydından olay gövdesi; ücret doğmuyorsa ya da oda bulunamıyorsa null.
 * @param {{ roomNumber?: string | null, dialed?: string | null, duration?: unknown, amountMinor?: unknown, sequence?: unknown, at?: unknown, occurredAt?: unknown }} event
 * @param {ReturnType<typeof deviceOptions>} options
 * @param {Array<{ id: string, number: string }>} rooms
 * @param {string} hotelId
 */
export function callChargePayload(event, options, rooms, hotelId) {
  const amount = callChargeOf(event, options);
  if (!amount || !event.roomNumber) return null;
  const room = roomFor(rooms, options.extensionPattern, String(event.roomNumber));
  if (!room) return null;
  const stamp = compactTime(event.at ?? event.occurredAt) || `S${String(event.sequence ?? '').slice(0, 12)}`;
  const seconds = callDurationSeconds(event.duration);
  const dialed = event.dialed ? String(event.dialed).slice(0, 30) : 'numara yok';
  return {
    hotelId,
    reservationId: null,
    roomId: room.id,
    reference: `${REFERENCE_PREFIX}-${room.number}-${stamp}`.slice(0, MAX_REFERENCE_LENGTH),
    items: [{ description: `Telefon ${dialed}${seconds ? ` · ${durationLabel(seconds)}` : ''}`, unitPrice: amount, quantity: 1, taxCategory: 'OTHER' }],
  };
}

/**
 * Köprünün getirdiği konuşma kayıtlarından ücretli olanları yayınlar. Hata köprünün turunu bozmaz: kayıtlar zaten günlükte,
 * yayınlanamadığı da cihaz günlüğüne yazılır (Donanım → Günlük), ücret oradan elle işlenir.
 * @param {{ id: string, hotelId: string, name: string }} bridge
 * @param {Array<{ id: string, category: string, options: unknown }>} devices köprünün cihazları
 * @param {Array<Record<string, any>>} events
 */
export async function publishCallCharges(bridge, devices, events) {
  const { hotelId } = bridge;
  const tariffs = new Map(
    devices.filter((device) => device.category === 'PBX').map((device) => [device.id, deviceOptions(device.options)]).filter(([, options]) => options.callCharging),
  );
  const calls = events.filter((event) => event.type === 'CALL_RECORD' && tariffs.has(event.deviceId));
  if (calls.length === 0) return 0;
  try {
    const rooms = await prisma.room.findMany({ where: { hotelId, deletedAt: null }, select: { id: true, number: true } });
    const payloads = calls.map((event) => callChargePayload(event, tariffs.get(event.deviceId), rooms, hotelId)).filter(Boolean);
    if (payloads.length === 0) return 0;
    await writeWithEvents(async (_tx, stage) => {
      for (const payload of payloads) await stage('phone.call.charged', payload);
    });
    return payloads.length;
  } catch (error) {
    await logDevice(prisma, {
      hotelId,
      bridgeId: bridge.id,
      kind: 'CALL_CHARGE_FAILED',
      message: `${calls.length} konuşma kaydının ücreti folyoya gönderilemedi; kayıtlardan elle işleyin (${String(error?.message ?? error).slice(0, 200)})`,
      actor: `köprü:${bridge.name}`.slice(0, 120),
    }).catch(() => {});
    return 0;
  }
}
