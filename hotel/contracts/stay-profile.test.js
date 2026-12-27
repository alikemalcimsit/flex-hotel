import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { guestCardUpdateSchema } from './crm.js';
import { PAYMENT_METHODS } from './folios.js';
import { RESERVATION_SOURCES, createGroupReservationSchema, createReservationSchema, updateReservationSchema } from './reservations.js';
import {
  ALERT_SCREENS,
  MARKET_SEGMENTS,
  MARKET_SEGMENT_LABELS,
  MAX_GUEST_MEMBERSHIPS,
  RESERVATION_ALERT_STAGES,
  RESERVATION_ALERT_STAGE_LABELS,
  VIP_LEVELS,
  VIP_LEVEL_LABELS,
  alertStagesFor,
  alertsForScreen,
  defaultMarketSegment,
  effectiveVipLevel,
  hasLoyalTag,
  mergeMemberships,
  normalizeVoucher,
  reservationAlertSchema,
  splitStandingTags,
  vouchersMatch,
} from './stay-profile.js';

const ID = '11111111-1111-4111-8111-111111111111';
const issuesOf = (schema, value) => {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
};
const has = (issues, path) => issues.some((line) => line.startsWith(`${path}:`));
const base = { guestId: ID, roomTypeId: ID, adults: 2, boardType: 'BB', checkIn: '2027-05-01', checkOut: '2027-05-03', requestId: ID };

describe('VIP, sorunlu, sadık', () => {
  it('geçerli seviye kartla konaklamanın üstünü olanıdır (1 en üst)', () => {
    assert.equal(effectiveVipLevel(3, 1), 1);
    assert.equal(effectiveVipLevel(1, 3), 1);
    assert.equal(effectiveVipLevel(null, 2), 2);
    assert.equal(effectiveVipLevel(2, undefined), 2);
    assert.equal(effectiveVipLevel(null, null), null);
    assert.equal(effectiveVipLevel(0, 9), null);
  });

  it('eski etiketler işarete ayrılır, kalan etiketlerin sırası korunur', () => {
    assert.deepEqual(splitStandingTags(['Balayı', 'vip', ' SORUNLU ', 'Sadık']), { tags: ['Balayı', 'Sadık'], vip: true, problem: true });
    // Türkçe büyük İ ve benzer yazım: "VİP" de VIP'tir; "VIP oda istiyor" ise serbest etikettir.
    assert.deepEqual(splitStandingTags(['VİP', 'VIP oda istiyor']), { tags: ['VIP oda istiyor'], vip: true, problem: false });
    assert.deepEqual(splitStandingTags(null), { tags: [], vip: false, problem: false });
    assert.equal(hasLoyalTag(['sadık']), true);
    assert.equal(hasLoyalTag(['SADIK']), true);
    assert.equal(hasLoyalTag(['Kurumsal']), false);
  });

  it('kartta VIP ve sorunlu etiketle değil kendi alanıyla verilir; sorunluda sebep zorunlu', () => {
    assert.ok(has(issuesOf(guestCardUpdateSchema, { tags: ['VIP'] }), 'tags'));
    assert.ok(has(issuesOf(guestCardUpdateSchema, { tags: ['sorunlu'] }), 'tags'));
    assert.ok(has(issuesOf(guestCardUpdateSchema, { problem: { reason: '  ' } }), 'problem.reason'));
    const parsed = guestCardUpdateSchema.parse({ vipLevel: '2', problem: null, residenceCountry: 'de', language: '', memberships: [{ program: 'Honors', number: '123' }] });
    assert.deepEqual([parsed.vipLevel, parsed.problem, parsed.residenceCountry, parsed.language], [2, null, 'DE', null]);
    // Gönderilmeyen alan "değişmez" demektir, "temizle" değil.
    const untouched = guestCardUpdateSchema.parse({ firstName: 'Ada' });
    for (const field of ['vipLevel', 'problem', 'residenceCountry', 'language', 'memberships']) assert.equal(untouched[field], undefined, field);
  });
});

describe('misafir kartında kimlik', () => {
  it('uyruk tek başına yazılır; belge ise ya hiç yok ya eksiksiz', () => {
    const none = { idType: null, idNumber: null };
    assert.deepEqual(issuesOf(guestCardUpdateSchema, { ...none, nationality: 'NL' }), []);
    assert.deepEqual(issuesOf(guestCardUpdateSchema, { ...none, nationality: null }), []);
    assert.ok(has(issuesOf(guestCardUpdateSchema, { idType: 'PASSPORT', idNumber: null, nationality: 'NL' }), 'idNumber'));
    assert.ok(has(issuesOf(guestCardUpdateSchema, { idType: null, idNumber: 'AB12345', nationality: 'NL' }), 'idType'));
    assert.ok(has(issuesOf(guestCardUpdateSchema, { idType: 'PASSPORT', idNumber: 'AB12345', nationality: null }), 'nationality'));
  });
});

describe('pazar bölümü', () => {
  it('her değerin adı var; kaynak listesi walk-in içerir', () => {
    assert.deepEqual(Object.keys(MARKET_SEGMENT_LABELS), [...MARKET_SEGMENTS]);
    assert.deepEqual(Object.keys(VIP_LEVEL_LABELS).map(Number), [...VIP_LEVELS]);
    assert.ok(RESERVATION_SOURCES.includes('WALK_IN'));
  });

  it('seçilmediyse kaynaktan çıkarılır; walk-in ile münferit ayrı sayılır', () => {
    assert.equal(defaultMarketSegment({ source: 'WALK_IN' }), 'WALK_IN');
    assert.equal(defaultMarketSegment({ source: 'UI' }), 'INDIVIDUAL');
    assert.equal(defaultMarketSegment({ source: 'PHONE' }), 'INDIVIDUAL');
    assert.equal(defaultMarketSegment({ source: 'OTA' }), 'ONLINE');
    assert.equal(defaultMarketSegment({ source: 'UI', hasAgency: true }), 'TOUR');
    assert.equal(defaultMarketSegment({ source: 'UI', isGroup: true }), 'GROUP');
    assert.equal(defaultMarketSegment({ source: 'AGENCY', hasAgency: true, isGroup: true }), 'TOUR');
    assert.equal(defaultMarketSegment({ source: 'AGENCY', hasAgency: true, isFree: true }), 'COMPLIMENTARY');
  });

  it('ücretsiz konaklama ancak elle 0 fiyatla açılır', () => {
    assert.ok(has(issuesOf(createReservationSchema, { ...base, marketSegment: 'COMPLIMENTARY' }), 'marketSegment'));
    assert.ok(has(issuesOf(createReservationSchema, { ...base, marketSegment: 'HOUSE_USE', manualTotal: '100', priceNote: 'x' }), 'marketSegment'));
    assert.deepEqual(issuesOf(createReservationSchema, { ...base, marketSegment: 'COMPLIMENTARY', manualTotal: '0', priceNote: 'Genel müdür misafiri' }), []);
    const group = { guestId: ID, groupName: 'Kongre', checkIn: base.checkIn, checkOut: base.checkOut, requestId: ID, lines: [{ roomTypeId: ID, adults: 2, boardType: 'BB', quantity: 2 }] };
    assert.deepEqual(issuesOf(createGroupReservationSchema, { ...group, marketSegment: 'CONGRESS' }), []);
    assert.ok(has(issuesOf(createGroupReservationSchema, { ...group, marketSegment: 'COMPLIMENTARY' }), 'marketSegment'));
  });
});

describe('aşamalı uyarılar', () => {
  it('her aşama en az bir ekranda çıkar; "konaklarken" yalnız içerideyken', () => {
    const reachable = new Set(ALERT_SCREENS.flatMap((screen) => alertStagesFor(screen, 'CHECKED_IN')));
    assert.deepEqual([...reachable].sort(), [...RESERVATION_ALERT_STAGES].sort());
    assert.deepEqual(Object.keys(RESERVATION_ALERT_STAGE_LABELS), [...RESERVATION_ALERT_STAGES]);
    assert.deepEqual(alertStagesFor('RESERVATION', 'CONFIRMED'), ['RESERVATION']);
    assert.deepEqual(alertStagesFor('FOLIO', 'CONFIRMED'), []);
  });

  it('ekrana yalnız o ana seçilen uyarılar gelir', () => {
    const alerts = [
      { id: 'a', stages: ['CHECK_OUT'] },
      { id: 'b', stages: ['RESERVATION', 'CHECK_OUT'] },
      { id: 'c', stages: ['IN_HOUSE'] },
    ];
    const ids = (screen, status) => alertsForScreen(alerts, screen, status).map((alert) => alert.id);
    assert.deepEqual(ids('CHECK_OUT', 'CHECKED_IN'), ['a', 'b']);
    assert.deepEqual(ids('CHECK_IN', 'CONFIRMED'), []);
    assert.deepEqual(ids('RESERVATION', 'CHECKED_IN'), ['b', 'c']);
    assert.deepEqual(alertsForScreen(undefined, 'CHECK_IN', 'CONFIRMED'), []);
  });

  it('metin ve en az bir aşama ister; aşamalar akış sırasına dizilir', () => {
    assert.ok(has(issuesOf(reservationAlertSchema, { message: ' ', stages: ['CHECK_IN'] }), 'message'));
    assert.ok(has(issuesOf(reservationAlertSchema, { message: 'x', stages: [] }), 'stages'));
    assert.deepEqual(reservationAlertSchema.parse({ message: 'x', stages: ['CHECK_OUT', 'CHECK_IN', 'CHECK_OUT'] }).stages, ['CHECK_IN', 'CHECK_OUT']);
  });
});

describe('voucher', () => {
  it('yazım farkı sayılmaz, rakam farkı sayılır', () => {
    assert.equal(normalizeVoucher(' atl-2026/145 '), 'ATL2026145');
    assert.equal(vouchersMatch('ATL 2026-145', 'atl2026145'), true);
    assert.equal(vouchersMatch('Bİ-7', 'bi7'), true);
    assert.equal(vouchersMatch('ATL-145', 'ATL-154'), false);
    assert.equal(vouchersMatch(null, 'ATL-154'), null);
    assert.equal(vouchersMatch('ATL-154', '  '), null);
  });

  it('voucher ve cari ödeme acente ister', () => {
    const issues = issuesOf(createReservationSchema, { ...base, voucherNo: 'A1', agencyReservationNo: 'B2', plannedPayment: 'AGENCY' });
    for (const field of ['voucherNo', 'agencyReservationNo', 'plannedPayment']) assert.ok(has(issues, field), field);
    assert.deepEqual(issuesOf(createReservationSchema, { ...base, agencyId: ID, source: 'AGENCY', voucherNo: 'A1', agencyReservationNo: 'B2', plannedPayment: 'AGENCY' }), []);
    assert.ok(has(issuesOf(createReservationSchema, { ...base, agencyId: ID, voucherNo: '--' }), 'voucherNo'));
  });
});

describe('rezervasyon kartı alanları', () => {
  it('düzenlemede gönderilmeyen alan değişmez, boş alan temizlenir', () => {
    const stamp = '2027-01-01T00:00:00.000Z';
    const empty = updateReservationSchema.parse({ expectedUpdatedAt: stamp });
    for (const field of ['marketSegment', 'vipLevel', 'plannedPayment', 'voucherNo', 'agencyReservationNo', 'expectedArrivalTime', 'expectedDepartureTime']) {
      assert.equal(empty[field], undefined, field);
    }
    const cleared = updateReservationSchema.parse({ expectedUpdatedAt: stamp, vipLevel: '', plannedPayment: '', voucherNo: ' ', expectedArrivalTime: '' });
    assert.deepEqual([cleared.vipLevel, cleared.plannedPayment, cleared.voucherNo, cleared.expectedArrivalTime], [null, null, null, null]);
  });

  it('saat SS:DD; ödeme şekli gerçek ödeme yöntemlerinden biri', () => {
    assert.ok(has(issuesOf(createReservationSchema, { ...base, expectedArrivalTime: '25:00' }), 'expectedArrivalTime'));
    assert.ok(has(issuesOf(createReservationSchema, { ...base, expectedDepartureTime: '9:00' }), 'expectedDepartureTime'));
    for (const method of PAYMENT_METHODS.filter((value) => value !== 'AGENCY')) {
      assert.deepEqual(issuesOf(createReservationSchema, { ...base, plannedPayment: method }), [], method);
    }
  });

  it('üyelikler: tekrar reddedilir, birleştirmede atılır, sınır aşılmaz', () => {
    const twice = [{ program: 'Honors', number: '12 34' }, { program: 'honors', number: '1234' }];
    assert.ok(has(issuesOf(guestCardUpdateSchema, { memberships: twice }), 'memberships.1.number'));
    assert.deepEqual(mergeMemberships([twice[0]], [twice[1], { program: 'Miles', number: '9' }]), [{ program: 'Honors', number: '12 34' }, { program: 'Miles', number: '9' }]);
    const many = Array.from({ length: MAX_GUEST_MEMBERSHIPS + 2 }, (_, index) => ({ program: 'P', number: String(index) }));
    assert.equal(mergeMemberships([], many).length, MAX_GUEST_MEMBERSHIPS);
  });
});
