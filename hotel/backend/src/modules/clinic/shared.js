import { randomUUID } from 'node:crypto';
import { currentActor, toMoneyString } from '@hotelos/core';
import { CLINIC_ACCOUNT_ROOM_TYPE_CODE, CLINIC_DEFAULT_EXPLICIT_TEXT, CLINIC_DEFAULT_NOTICE_TEXT, CLINIC_DEFAULT_SETTINGS, FOLIO_MAX_WINDOWS, clinicTimeOfMinute, createReservationSchema, utcToZonedWallTime } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { ConflictError } from '../../lib/errors.js';
import { lockReservations } from '../../lib/locks.js';
import { addIsoDays, assertVertical, businessToday } from '../../lib/vertical.js';
import { chargeLine } from '../folios/rules.js';
import { postSpecs } from '../folios/posting.js';
import { createReservation } from '../reservations/service.js';
import { createRoomType, getActiveRoomTypes, getActiveTaxes, getHotelSettings } from '../settings/service.js';
import { dayBounds, wallParts, wallToUtc } from '../spa/shared.js';

/**
 * Klinik (modül 68) ortak parçaları: tür denetimi, ayar, ekran olayı, numara serisi, saat çevirimi, hasta hesabı
 * (odasız rezervasyon) ve folyoya kalem.
 *
 * ### Para nerede?
 *
 * Çekirdekte folyo bir rezervasyona bağlıdır. Ayakta tedavide konaklama yok; bu yüzden her tedavi planı (ve hastanın
 * plansız randevuları için bir "genel hesap") çekirdekte **odasız, opsiyonlu (PENDING), 0 TL'lik bir rezervasyon** açar
 * (`ClinicAccount`). Oda tipi kliniğe özel "KLINIK-HESAP" (odası yok → envanteri, doluluğu, oda planını etkilemez).
 * Seans / muayene / transfer bu rezervasyonun folyosuna kalem olur; depozito ve ödeme çekirdeğin ödeme ucuyla (17),
 * folyo kapanınca fatura taslağı çekirdekten (16). Hesap rezervasyonu gün kapanışında "gelmedi" sayılmaz ve ön büronun
 * geliş listesinde görünmez (çekirdekteki iki süzgeç).
 */

export { prisma, wallParts, wallToUtc, dayBounds };
export { addIsoDays, businessToday };

export const CLINIC_SYSTEM_ACTOR = 'sistem · klinik';

export const assertClinic = (hotelId) => assertVertical(hotelId, 'CLINIC', 'NOT_CLINIC');

/** @param {Date | null | undefined} value */
export const iso = (value) => (value ? value.toISOString() : null);
export const money = (value) => (value === null || value === undefined ? null : toMoneyString(String(value)));
/** `@db.Date` → "YYYY-AA-GG". */
export const isoDay = (value) => (value ? value.toISOString().slice(0, 10) : null);
export const dayDate = (text) => new Date(`${text}T00:00:00.000Z`);
export const fullName = (guest) => [guest?.firstName, guest?.lastName].filter(Boolean).join(' ').trim();
export const sameVersion = (actual, expected) => actual.getTime() === new Date(expected).getTime();

/**
 * Otelin saat dilimi, para birimi, vergileri, otelin şimdiki duvar saati.
 * @param {string} hotelId @param {Date} [now]
 */
export async function clinicContext(hotelId, now = new Date()) {
  const [hotel, taxes] = await Promise.all([getHotelSettings(hotelId), getActiveTaxes(hotelId)]);
  const wall = /** @type {string} */ (utcToZonedWallTime(now, hotel.timezone));
  return { hotel, timezone: hotel.timezone, currency: hotel.currency, taxes, now, today: wall.slice(0, 10), wallNow: wall };
}

/**
 * Klinik ayarı (satır yoksa sözleşmedeki varsayılanlar).
 * @param {any} client @param {string} hotelId
 */
export async function loadClinicSettings(client, hotelId) {
  const row = await client.clinicSettings.findUnique({ where: { hotelId } });
  const source = row ?? CLINIC_DEFAULT_SETTINGS;
  return {
    slotMinutes: source.slotMinutes,
    dayStartMinute: source.dayStartMinute,
    dayEndMinute: source.dayEndMinute,
    dayStart: clinicTimeOfMinute(source.dayStartMinute),
    dayEnd: clinicTimeOfMinute(source.dayEndMinute),
    reminderHours: source.reminderHours,
    noShowGraceMinutes: source.noShowGraceMinutes,
    noShowFee: money(source.noShowFee),
    depositPct: Number(source.depositPct).toFixed(2),
    quoteValidDays: source.quoteValidDays,
    retentionYears: source.retentionYears,
    consentVersion: source.consentVersion,
    consentNoticeText: row?.consentNoticeText ?? CLINIC_DEFAULT_NOTICE_TEXT,
    consentExplicitText: row?.consentExplicitText ?? CLINIC_DEFAULT_EXPLICIT_TEXT,
    accountRoomTypeId: row?.accountRoomTypeId ?? null,
    isDefault: !row,
    updatedAt: iso(row?.updatedAt),
    updatedBy: row?.updatedBy ?? null,
  };
}

/** Ekranları tazeleyen olay (hasta adı ve klinik bilgi taşımaz). @param {Function} stage @param {string} hotelId @param {string} area @param {string | null} [entityId] */
export const stageClinicChange = (stage, hotelId, area, entityId = null) => stage('clinic.changed', { hotelId, area, entityId });

/**
 * Sıradaki numara (otel × tür × yıl), tek ifadede.
 * @param {any} tx @param {string} hotelId @param {'PATIENT' | 'PLAN'} kind @param {number} year
 */
export async function nextClinicNumber(tx, hotelId, kind, year) {
  const [row] = await tx.$queryRaw`
    INSERT INTO "ClinicSequence" ("hotelId", "kind", "year", "last") VALUES (${hotelId}, ${kind}, ${year}, 1)
    ON CONFLICT ("hotelId", "kind", "year") DO UPDATE SET "last" = "ClinicSequence"."last" + 1
    RETURNING "last"`;
  return Number(row.last);
}

/** Satır kilidi (kimlik sırasıyla). Tablo adı yalnız bu dosyadaki sabitlerden. @param {any} tx @param {'ClinicAppointment' | 'ClinicPlan' | 'ClinicPatient'} table @param {string} hotelId @param {string[]} ids */
export async function lockClinicRows(tx, table, hotelId, ids) {
  const unique = [...new Set(ids.filter(Boolean))].sort();
  if (!unique.length) return new Set();
  const rows = await tx.$queryRawUnsafe(`SELECT id FROM "${table}" WHERE id = ANY($1::text[]) AND "hotelId" = $2 ORDER BY id FOR UPDATE`, unique, hotelId);
  return new Set(/** @type {Array<{ id: string }>} */ (rows).map((row) => row.id));
}

/**
 * Esas tutarın vergili toplamı (folyonun vergi motoruyla; hastanın ödeyeceği).
 * @param {string} amount @param {string} taxCategory @param {any[]} taxes
 */
export const grossOf = (amount, taxCategory, taxes) => (Number(amount) === 0 ? '0.00' : chargeLine({ amount: toMoneyString(amount), quantity: 1, taxCategory, taxes }).total);

/* ══════════════════ Hasta hesabı ══════════════════ */

const ACCOUNT_LIVE_STATUSES = Object.freeze(['PENDING', 'CONFIRMED']);

/**
 * Hesap rezervasyonlarının oda tipi: ayardaki tip silinmemişse o, değilse "KLINIK-HESAP" kodlu tip (yoksa açılır, odası
 * olmaz). Kendi transaction'ı vardır; hesap açmadan önce çağrılır.
 * @param {string} hotelId
 */
export async function ensureAccountRoomType(hotelId) {
  const settings = await loadClinicSettings(prisma, hotelId);
  const types = await getActiveRoomTypes(hotelId);
  const configured = settings.accountRoomTypeId ? types.find((type) => type.id === settings.accountRoomTypeId) : null;
  if (configured) return configured.id;
  let type = types.find((row) => row.code === CLINIC_ACCOUNT_ROOM_TYPE_CODE);
  if (!type) {
    try {
      type = await createRoomType(hotelId, {
        code: CLINIC_ACCOUNT_ROOM_TYPE_CODE,
        name: 'Klinik hasta hesabı (odasız)',
        capacityAdults: 1,
        capacityChildren: 0,
        basePrice: '0',
        description: 'Klinik modülünün hasta hesapları içindir; bu tipe oda eklemeyin ve satışa açmayın.',
        amenities: [],
      });
    } catch (error) {
      // Eşzamanlı ilk hesap: öteki açmış olabilir.
      type = (await getActiveRoomTypes(hotelId)).find((row) => row.code === CLINIC_ACCOUNT_ROOM_TYPE_CODE);
      if (!type) throw error;
    }
  }
  await prisma.clinicSettings.upsert({ where: { hotelId }, create: { hotelId, accountRoomTypeId: type.id, updatedBy: currentActor() }, update: { accountRoomTypeId: type.id } });
  return type.id;
}

/**
 * Hesap hâlâ kalem alabilir mi: rezervasyonu iptal / gelmedi değil ve folyo penceresi kalmış (açık folyo ya da sınırın altında).
 * @param {any} client @param {string} hotelId @param {string} reservationId
 */
async function accountUsable(client, hotelId, reservationId) {
  const stay = await client.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { status: true, folios: { select: { status: true } } } });
  if (!stay || !ACCOUNT_LIVE_STATUSES.includes(stay.status)) return false;
  return stay.folios.some((folio) => folio.status === 'OPEN') || stay.folios.length < FOLIO_MAX_WINDOWS;
}

/**
 * Hastanın hesabı: plan verilirse planın hesabı (planda tek), verilmezse hastanın genel hesabı (kullanılabilir olanı; yoksa
 * yeni). Hesap = çekirdekte `createReservation` ile açılan odasız 0 TL rezervasyon; `ClinicAccount` aynı transaction'da.
 *
 * @param {string} hotelId
 * @param {{ patientId: string, planId?: string | null, label?: string }} input
 * @returns {Promise<{ accountId: string, reservationId: string }>}
 */
export async function ensureAccount(hotelId, { patientId, planId = null, label = null }) {
  const find = () => prisma.clinicAccount.findMany({ where: { hotelId, patientId, planId }, orderBy: { createdAt: 'desc' }, select: { id: true, reservationId: true } });
  for (const row of await find()) {
    if (planId || (await accountUsable(prisma, hotelId, row.reservationId))) return { accountId: row.id, reservationId: row.reservationId };
  }
  const patient = await prisma.clinicPatient.findFirst({ where: { id: patientId, hotelId }, select: { id: true, guestId: true, fileNo: true } });
  if (!patient) throw new ConflictError('Hasta kartı bulunamadı', 'PATIENT_NOT_FOUND');
  const roomTypeId = await ensureAccountRoomType(hotelId);
  const today = await businessToday(hotelId);
  const input = createReservationSchema.parse({
    guestId: patient.guestId,
    roomTypeId,
    adults: 1,
    children: 0,
    boardType: 'RO',
    checkIn: today,
    checkOut: addIsoDays(today, 1),
    // Opsiyonlu: "rezervasyon onayı" bildirimi gitmez; hesap konaklama değildir.
    status: 'PENDING',
    source: 'UI',
    requestId: randomUUID(),
    notes: `Klinik hasta hesabı — ${patient.fileNo}${label ? ` · ${label}` : ''} (konaklama değildir; folyo / ödeme / fatura içindir)`.slice(0, 1000),
    manualTotal: '0',
    // Konaklama değil hasta hesabı: "ücretsiz oda" sayılmaz.
    marketSegment: 'OTHER',
    priceNote: 'Klinik hasta hesabı',
  });
  const actor = currentActor();
  let accountId = null;
  try {
    const result = await createReservation(hotelId, input, {
      canOverridePrice: true,
      approvalAllowed: false,
      allowOverbooking: true,
      onCreated: async (tx, stage, reservationId) => {
        await lockClinicRows(tx, 'ClinicPatient', hotelId, [patientId]);
        if (planId) {
          const existing = await tx.clinicAccount.findFirst({ where: { hotelId, planId }, select: { id: true } });
          if (existing) throw new ConflictError('Planın hesabı az önce açıldı', 'ACCOUNT_RACE');
        }
        const created = await tx.clinicAccount.create({ data: { hotelId, patientId, planId, reservationId, createdBy: actor }, select: { id: true } });
        accountId = created.id;
        await stageClinicChange(stage, hotelId, planId ? 'PLAN' : 'PATIENT', planId ?? patientId);
      },
    });
    if (!accountId) {
      const row = await prisma.clinicAccount.findFirst({ where: { hotelId, reservationId: result.reservationId }, select: { id: true } });
      accountId = row?.id ?? null;
    }
    if (!accountId) throw new ConflictError('Hasta hesabı açılamadı', 'ACCOUNT_NOT_CREATED');
    return { accountId, reservationId: result.reservationId };
  } catch (error) {
    if (error?.code === 'ACCOUNT_RACE') {
      const [row] = await find();
      if (row) return { accountId: row.id, reservationId: row.reservationId };
    }
    throw error;
  }
}

/**
 * Hesabın folyosuna klinik kalemi (çağıranın transaction'ında; rezervasyon kilitlenir). Açık folyo yoksa yenisi açılır.
 * Kaynak anahtarı tekil: aynı iş iki kez yazılmaz (`ON CONFLICT DO NOTHING`, yazılmazsa `null`).
 * @param {any} tx @param {Function} stage @param {string} hotelId
 * @param {{ reservationId: string, description: string, amount: string, taxCategory: string, serviceDate: string, sourceKey: string }} charge
 * @returns {Promise<string | null>} kalem kimliği
 */
export async function postClinicCharge(tx, stage, hotelId, { reservationId, description, amount, taxCategory, serviceDate, sourceKey }) {
  if (Number(amount) <= 0) return null;
  await lockReservations(tx, hotelId, [reservationId]);
  const stay = await tx.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { id: true, guestId: true, currency: true, status: true } });
  if (!stay || !ACCOUNT_LIVE_STATUSES.includes(stay.status)) throw new ConflictError('Hasta hesabı (rezervasyonu) iptal edilmiş; kalem yazılamaz. Ön büroda hesabı kontrol edin.', 'CLINIC_ACCOUNT_CLOSED');
  const taxes = await getActiveTaxes(hotelId);
  const { items } = await postSpecs(tx, stage, {
    hotelId,
    specs: [{ reservationId, type: 'OTHER', taxCategory, description: description.slice(0, 200), amount, quantity: 1, serviceDate, source: 'CLINIC', sourceKey }],
    stays: new Map([[stay.id, { id: stay.id, guestId: stay.guestId, currency: stay.currency }]]),
    taxes,
  });
  return items[0]?.id ?? null;
}

/**
 * Hesabın folyo özeti (bütün pencereler): borç, ödenen, bakiye, açık folyo.
 * @param {any} client @param {string} hotelId @param {string} reservationId
 */
export async function accountSummary(client, hotelId, reservationId) {
  const [stay, folios] = await Promise.all([
    client.reservation.findFirst({ where: { id: reservationId, hotelId }, select: { id: true, confirmationCode: true, status: true, currency: true } }),
    client.folio.findMany({ where: { hotelId, reservationId, status: { not: 'TRANSFERRED' } }, orderBy: { window: 'asc' }, select: { id: true, window: true, status: true, chargesTotal: true, paymentsTotal: true, balance: true } }),
  ]);
  const sum = (key) => toMoneyString(String(folios.reduce((acc, folio) => acc + Math.round(Number(folio[key]) * 100), 0) / 100));
  return {
    reservationId,
    confirmationCode: stay?.confirmationCode ?? null,
    status: stay?.status ?? null,
    currency: stay?.currency ?? null,
    charges: sum('chargesTotal'),
    payments: sum('paymentsTotal'),
    balance: sum('balance'),
    folios: folios.map((folio) => ({ id: folio.id, window: folio.window, status: folio.status, balance: money(folio.balance) })),
  };
}
