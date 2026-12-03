import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  appointmentConflicts,
  canTransitionAppointment,
  clinicAppointmentCreateSchema,
  clinicAppointmentStatusSchema,
  clinicDoctorSchema,
  clinicExceptionSchema,
  clinicTourismSchema,
  consentStatus,
  depositFor,
  depositStatus,
  doctorWindows,
  freeSlots,
  noShowDue,
  planPricing,
  reminderDue,
  retentionExpired,
  retentionUntil,
  sessionAmounts,
  windowsCover,
} from './clinic.js';

const HOURS = [
  { weekday: 1, startMinute: 540, endMinute: 750 }, // Pzt 09:00–12:30
  { weekday: 1, startMinute: 810, endMinute: 1080 }, // Pzt 13:30–18:00
  { weekday: 3, startMinute: 540, endMinute: 1020 },
];

describe('hekim takvimi: çalışma aralıkları', () => {
  it('haftalık dilimler güne göre gelir; çalışmadığı gün boş', () => {
    // 2026-12-07 Pazartesi, 2026-12-08 Salı
    assert.deepEqual(doctorWindows({ day: '2026-12-07', hours: HOURS }), [{ start: 540, end: 750 }, { start: 810, end: 1080 }]);
    assert.deepEqual(doctorWindows({ day: '2026-12-08', hours: HOURS }), []);
  });

  it('saatli izin aralığı keser, ek çalışma ekler; saatsiz izin günü tamamen kapatır', () => {
    const exceptions = [
      { day: '2026-12-07', kind: 'OFF', startMinute: 600, endMinute: 660 },
      { day: '2026-12-07', kind: 'EXTRA', startMinute: 1080, endMinute: 1200 },
    ];
    assert.deepEqual(doctorWindows({ day: '2026-12-07', hours: HOURS, exceptions }), [
      { start: 540, end: 600 },
      { start: 660, end: 750 },
      { start: 810, end: 1200 },
    ]);
    const allDay = [{ day: '2026-12-09', kind: 'OFF', startMinute: null, endMinute: null }, { day: '2026-12-09', kind: 'EXTRA', startMinute: 1080, endMinute: 1140 }];
    assert.deepEqual(doctorWindows({ day: '2026-12-09', hours: HOURS, exceptions: allDay }), []);
  });

  it('randevu bütünüyle bir aralığın içinde olmalı (öğle arasına taşan sığmaz)', () => {
    const windows = doctorWindows({ day: '2026-12-07', hours: HOURS });
    assert.equal(windowsCover(windows, 540, 570), true);
    assert.equal(windowsCover(windows, 720, 780), false);
  });

  it('boş saatler: adım ızgarası, meşguller ve süre', () => {
    const windows = [{ start: 540, end: 660 }];
    const busy = [{ start: 570, end: 600 }];
    assert.deepEqual(freeSlots({ windows, busy, durationMinutes: 30, stepMinutes: 15 }), [540, 600, 615, 630]);
    assert.deepEqual(freeSlots({ windows: [{ start: 550, end: 620 }], busy: [], durationMinutes: 30, stepMinutes: 15 }), [555, 570, 585]);
    assert.deepEqual(freeSlots({ windows, busy: [], durationMinutes: 60, stepMinutes: 30, notBefore: 570 }), [570, 600]);
  });
});

describe('randevu çakışması ve durumlar', () => {
  const existing = [
    { id: 'a', doctorId: 'd1', roomId: 'r1', deviceId: null, start: 600, end: 630, status: 'PLANNED' },
    { id: 'b', doctorId: 'd2', roomId: 'r2', deviceId: 'laser', start: 600, end: 660, status: 'CONFIRMED' },
    { id: 'c', doctorId: 'd1', roomId: 'r1', deviceId: null, start: 700, end: 730, status: 'CANCELLED' },
  ];

  it('hekim, oda ve cihaz ayrı ayrı denetlenir; bitişik randevu çakışmaz', () => {
    assert.deepEqual(appointmentConflicts({ candidate: { doctorId: 'd1', roomId: 'r2', deviceId: 'laser', start: 615, end: 645 }, existing }), [
      { resource: 'DOCTOR', appointmentId: 'a' },
      { resource: 'ROOM', appointmentId: 'b' },
      { resource: 'DEVICE', appointmentId: 'b' },
    ]);
    assert.deepEqual(appointmentConflicts({ candidate: { doctorId: 'd1', roomId: 'r1', start: 630, end: 660 }, existing }), []);
  });

  it('iptal / gelmedi yer tutmaz; taşınan randevu kendisiyle çakışmaz', () => {
    assert.deepEqual(appointmentConflicts({ candidate: { doctorId: 'd1', roomId: 'r1', start: 700, end: 730 }, existing }), []);
    assert.deepEqual(appointmentConflicts({ candidate: { doctorId: 'd1', roomId: 'r1', start: 610, end: 640 }, existing, ignoreId: 'a' }), []);
  });

  it('durum geçişleri: kapanmış randevu değişmez; muayenedeki iptal edilemez', () => {
    assert.equal(canTransitionAppointment('PLANNED', 'ARRIVED'), true);
    assert.equal(canTransitionAppointment('ARRIVED', 'IN_PROGRESS'), true);
    assert.equal(canTransitionAppointment('IN_PROGRESS', 'CANCELLED'), false);
    assert.equal(canTransitionAppointment('DONE', 'CANCELLED'), false);
    assert.equal(canTransitionAppointment('NO_SHOW', 'ARRIVED'), false);
  });

  it('gelmedi: bitiş + bekleme süresi; 0 kapalı; gelmiş hasta düşmez', () => {
    const endsAt = new Date('2026-12-07T10:00:00Z');
    assert.equal(noShowDue({ status: 'PLANNED', endsAt, graceMinutes: 30, now: new Date('2026-12-07T10:29:00Z') }), false);
    assert.equal(noShowDue({ status: 'CONFIRMED', endsAt, graceMinutes: 30, now: new Date('2026-12-07T10:30:00Z') }), true);
    assert.equal(noShowDue({ status: 'ARRIVED', endsAt, graceMinutes: 30, now: new Date('2026-12-08T10:30:00Z') }), false);
    assert.equal(noShowDue({ status: 'PLANNED', endsAt, graceMinutes: 0, now: new Date('2026-12-08T10:30:00Z') }), false);
  });

  it('hatırlatma: süre içinde, bir kez, geçmiş randevuya değil', () => {
    const startsAt = new Date('2026-12-08T09:00:00Z');
    assert.equal(reminderDue({ status: 'PLANNED', startsAt, reminderHours: 24, reminderSentAt: null, now: new Date('2026-12-07T09:00:00Z') }), true);
    assert.equal(reminderDue({ status: 'PLANNED', startsAt, reminderHours: 24, reminderSentAt: null, now: new Date('2026-12-07T08:59:00Z') }), false);
    assert.equal(reminderDue({ status: 'PLANNED', startsAt, reminderHours: 24, reminderSentAt: new Date(), now: new Date('2026-12-07T10:00:00Z') }), false);
    assert.equal(reminderDue({ status: 'PLANNED', startsAt, reminderHours: 24, reminderSentAt: null, now: new Date('2026-12-08T09:01:00Z') }), false);
  });
});

describe('tedavi planı fiyatı ve depozito', () => {
  it('seans tutarları satır tutarına eşit; kuruş farkı son seansta', () => {
    assert.deepEqual(sessionAmounts({ unitPrice: '1000.00', sessions: 3, discountPct: '10' }), ['900.00', '900.00', '900.00']);
    assert.deepEqual(sessionAmounts({ unitPrice: '100.00', sessions: 3, discountPct: '33.33' }), ['66.67', '66.67', '66.67']);
    const odd = sessionAmounts({ unitPrice: '1000.00', sessions: 3, discountPct: '7.5' });
    assert.deepEqual(odd, ['925.00', '925.00', '925.00']);
    assert.deepEqual(sessionAmounts({ unitPrice: '10.00', sessions: 3, discountPct: '0' }), ['10.00', '10.00', '10.00']);
    assert.deepEqual(sessionAmounts({ unitPrice: '100.01', sessions: 3, discountPct: '50' }), ['50.00', '50.00', '50.02']);
  });

  it('implant planı: 3 seans × 15.000 + 1 muayene, %10 indirim', () => {
    const pricing = planPricing({ items: [{ unitPrice: '15000.00', sessions: 3 }, { unitPrice: '1000.00', sessions: 1 }], discountPct: '10' });
    assert.deepEqual(pricing, { gross: '46000.00', discount: '4600.00', subtotal: '41400.00' });
  });

  it('depozito vergili toplamın yüzdesi; alınan karşılıyorsa tamam', () => {
    assert.equal(depositFor('49680.00', '30'), '14904.00');
    assert.equal(depositFor('1000.00', '33.33'), '333.30');
    assert.deepEqual(depositStatus({ depositAmount: '14904.00', paid: '10000.00' }), { due: '4904.00', satisfied: false });
    assert.deepEqual(depositStatus({ depositAmount: '14904.00', paid: '15000.00' }), { due: '0.00', satisfied: true });
    assert.deepEqual(depositStatus({ depositAmount: '0.00', paid: '0' }), { due: '0.00', satisfied: true });
  });
});

describe('KVKK: onay sürümü ve saklama', () => {
  it('iki onay da güncel sürümde ve geri çekilmemiş olmalı', () => {
    const records = [
      { kind: 'KVKK_NOTICE', version: 1, withdrawnAt: null },
      { kind: 'KVKK_EXPLICIT', version: 1, withdrawnAt: null },
    ];
    assert.deepEqual(consentStatus(records, 1), { valid: true, missing: [], withdrawn: false, version: 1 });
    assert.deepEqual(consentStatus(records, 2).missing, ['KVKK_NOTICE', 'KVKK_EXPLICIT']);
    const withdrawn = [records[0], { ...records[1], withdrawnAt: new Date() }];
    assert.deepEqual(consentStatus(withdrawn, 1), { valid: false, missing: ['KVKK_EXPLICIT'], withdrawn: true, version: 1 });
    assert.equal(consentStatus([], 1).valid, false);
  });

  it('saklama bitişi: son işlem + yıl; 29 Şubat → 28 Şubat', () => {
    assert.equal(retentionUntil('2026-12-07', 15), '2041-12-07');
    assert.equal(retentionUntil('2024-02-29', 1), '2025-02-28');
    assert.equal(retentionExpired('2010-01-01', 15, '2025-01-01'), true);
    assert.equal(retentionExpired('2010-01-02', 15, '2025-01-01'), false);
  });
});

describe('şemalar', () => {
  const id = '00000000-0000-4000-8000-000000000001';

  it('randevu: hizmet, seans ya da süre şart; saat biçimi', () => {
    assert.equal(clinicAppointmentCreateSchema.safeParse({ requestId: id, patientId: id, doctorId: id, start: '2026-12-07T09:00' }).success, false);
    assert.equal(clinicAppointmentCreateSchema.safeParse({ requestId: id, patientId: id, doctorId: id, start: '2026-12-07T09:00', durationMinutes: 30 }).success, true);
    assert.equal(clinicAppointmentCreateSchema.safeParse({ requestId: id, patientId: id, doctorId: id, start: '2026-12-07 09:00', durationMinutes: 30 }).success, false);
  });

  it('iptal gerekçe ister', () => {
    const at = new Date().toISOString();
    assert.equal(clinicAppointmentStatusSchema.safeParse({ expectedUpdatedAt: at, status: 'CANCELLED' }).success, false);
    assert.equal(clinicAppointmentStatusSchema.safeParse({ expectedUpdatedAt: at, status: 'CANCELLED', reason: 'Hasta aradı' }).success, true);
  });

  it('hekimin aynı gündeki dilimleri çakışamaz; 24:00 bitiş geçerli', () => {
    assert.equal(clinicDoctorSchema.safeParse({ name: 'Dt. Ayşe', hours: [{ weekday: 1, start: '09:00', end: '13:00' }, { weekday: 1, start: '12:00', end: '18:00' }] }).success, false);
    assert.equal(clinicDoctorSchema.safeParse({ name: 'Dt. Ayşe', hours: [{ weekday: 1, start: '09:00', end: '13:00' }, { weekday: 1, start: '13:00', end: '24:00' }] }).success, true);
  });

  it('istisna: bütün gün izin saatsiz; ek çalışma saatli', () => {
    assert.equal(clinicExceptionSchema.safeParse({ day: '2026-12-07', kind: 'OFF', allDay: true }).success, true);
    assert.equal(clinicExceptionSchema.safeParse({ day: '2026-12-07', kind: 'EXTRA', allDay: true }).success, false);
    assert.equal(clinicExceptionSchema.safeParse({ day: '2026-12-07', kind: 'EXTRA', start: '18:00', end: '17:00' }).success, false);
  });

  it('turizm paketi: elle fiyatlı konaklama not ister; boş paket reddedilir', () => {
    const stay = { roomTypeId: id, checkIn: '2026-12-10', checkOut: '2026-12-14', manualTotal: '12000' };
    assert.equal(clinicTourismSchema.safeParse({ requestId: id, stay }).success, false);
    assert.equal(clinicTourismSchema.safeParse({ requestId: id, stay: { ...stay, priceNote: 'Anlaşmalı otel' } }).success, true);
    assert.equal(clinicTourismSchema.safeParse({ requestId: id }).success, false);
  });
});
