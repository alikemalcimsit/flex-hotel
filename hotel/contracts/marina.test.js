import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FOLIO_ITEM_SOURCES,
  HOTEL_VERTICALS,
  PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  STAFF_ALERT_KINDS,
  VERTICAL_MANIFESTS,
  berthNumber,
  berthSortKey,
  boatFitProblems,
  marinaBerthBulkSchema,
  marinaBerthCreateSchema,
  marinaBilledLength,
  marinaBoatCreateSchema,
  marinaContractCreateSchema,
  marinaContractPeriod,
  marinaContractState,
  marinaContractTotal,
  marinaMeterCharge,
  marinaMeterReadingSchema,
  marinaServiceCharge,
  marinaSettingsSchema,
  marinaTariffSchema,
} from './index.js';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('marina (modül 67) — saf kurallar', () => {
  it('faturalanan boy: bir üst metre / yarım metre; tarifenin en küçük boyu', () => {
    assert.equal(marinaBilledLength('11.20'), '12.00');
    assert.equal(marinaBilledLength('12.00'), '12.00');
    assert.equal(marinaBilledLength('12.01'), '13.00');
    assert.equal(marinaBilledLength('11.20', { rounding: 'HALF_METER' }), '11.50');
    assert.equal(marinaBilledLength('11.60', { rounding: 'HALF_METER' }), '12.00');
    assert.equal(marinaBilledLength('6.40', { minLength: '8' }), '8.00');
  });

  it('tekne bağlama yerine sığıyor mu (boy, en, su çekimi; sınır girilmemişse denetlenmez)', () => {
    const berth = { maxLength: '12.00', maxBeam: '4.20', maxDraft: '2.50' };
    assert.deepEqual(boatFitProblems({ length: '11.80', beam: '4.10', draft: '2.10' }, berth), []);
    assert.deepEqual(boatFitProblems({ length: '12.40', beam: '4.30', draft: '2.60' }, berth), ['boy 12,40 m > 12,00 m', 'en 4,30 m > 4,20 m', 'su çekimi 2,60 m > 2,50 m']);
    assert.deepEqual(boatFitProblems({ length: '11.00', beam: '4.00', draft: null }, berth), [], 'su çekimi bilinmiyorsa geçer');
    assert.deepEqual(boatFitProblems({ length: '11.00', beam: '4.00', draft: '3.00' }, { ...berth, maxDraft: null }), []);
  });

  it('sözleşme dönemi: günlük gece, aylık ay (ay sonu kırpılır), sezonluk sezon sonuna', () => {
    assert.deepEqual(marinaContractPeriod({ kind: 'DAILY', startDate: '2027-06-10', endDate: '2027-06-17' }), { startDate: '2027-06-10', endDate: '2027-06-17', units: 7, nights: 7 });
    assert.deepEqual(marinaContractPeriod({ kind: 'MONTHLY', startDate: '2027-01-31', months: 1 }), { startDate: '2027-01-31', endDate: '2027-02-28', units: 1, nights: 28 });
    assert.equal(marinaContractPeriod({ kind: 'MONTHLY', startDate: '2026-12-01', months: 3 }).endDate, '2027-03-01');
    const season = { start: '2026-11-01', end: '2027-04-01' };
    assert.deepEqual(marinaContractPeriod({ kind: 'SEASONAL', startDate: '2026-10-20', season }), { startDate: '2026-11-01', endDate: '2027-04-01', units: 1, nights: 151 });
    assert.equal(marinaContractPeriod({ kind: 'SEASONAL', startDate: '2026-12-15', season }).startDate, '2026-12-15', 'sezon ortasında başlar');
    assert.throws(() => marinaContractPeriod({ kind: 'DAILY', startDate: '2027-06-10' }), /bitiş/);
  });

  it('tutar: metre fiyatı × boy × birim; sezon ortasında kalan geceye öneri', () => {
    assert.equal(marinaContractTotal({ kind: 'DAILY', ratePerMeter: '3.50', billedLength: '12.00', units: 30 }).total, '1260.00');
    assert.equal(marinaContractTotal({ kind: 'MONTHLY', ratePerMeter: '62.75', billedLength: '14.50', units: 3 }).total, '2729.63');
    const season = { start: '2026-11-01', end: '2027-04-01' };
    const full = marinaContractTotal({ kind: 'SEASONAL', ratePerMeter: '240', billedLength: '12.00', units: 1, season, startDate: '2026-11-01' });
    assert.equal(full.total, '2880.00');
    assert.equal(full.suggestedProRata, null);
    const late = marinaContractTotal({ kind: 'SEASONAL', ratePerMeter: '240', billedLength: '12.00', units: 1, season, startDate: '2026-12-31' });
    assert.equal(late.suggestedProRata.nights, 91);
    assert.equal(late.suggestedProRata.suggested, '1735.63', '2880 × 91 / 151');
  });

  it('sayaç: tüketim × fiyat (4 ondalık); ilk okuma başlangıç; geri giden değer; sayaç değişimi; olağan dışı tüketim', () => {
    assert.deepEqual(marinaMeterCharge({ value: '1620.00', previousValue: '1500.00', unitPrice: '0.4550', kind: 'ELECTRICITY' }), { consumption: '120.00', amount: '54.60', problem: null });
    assert.deepEqual(marinaMeterCharge({ value: '1500.00', previousValue: null, unitPrice: '0.4550', kind: 'ELECTRICITY' }), { consumption: '0.00', amount: '0.00', problem: null });
    assert.match(marinaMeterCharge({ value: '1400.00', previousValue: '1500.00', unitPrice: '0.45', kind: 'ELECTRICITY' }).problem, /küçük/);
    assert.deepEqual(marinaMeterCharge({ value: '12.50', previousValue: '1500.00', meterReplaced: true, unitPrice: '4.80', kind: 'WATER' }), { consumption: '12.50', amount: '60.00', problem: null });
    assert.match(marinaMeterCharge({ value: '9000.00', previousValue: '10.00', unitPrice: '4.80', kind: 'WATER' }).problem, /olağan dışı/);
  });

  it('kara hizmeti: adet başına ya da metre başına × adet', () => {
    assert.equal(marinaServiceCharge({ unit: 'FIXED', price: '75.00', quantity: '1.00', billedLength: '12.00' }), '75.00');
    assert.equal(marinaServiceCharge({ unit: 'PER_METER', price: '18.50', quantity: '1.00', billedLength: '12.00' }), '222.00');
    assert.equal(marinaServiceCharge({ unit: 'PER_METER', price: '1.20', quantity: '14.00', billedLength: '12.00' }), '201.60', 'karada bekleme: 14 gün × 12 m');
  });

  it('numara ve durum', () => {
    assert.equal(berthNumber('A', '12'), 'A-12');
    // Metin sırası doğal sıra: A-2 < A-10 < A-10A < AB-1 < B-1.
    const keys = [['B', '1'], ['A', '10A'], ['AB', '1'], ['A', '10'], ['A', '2']].map(([pier, no]) => berthSortKey(pier, no));
    assert.deepEqual([...keys].sort(), [berthSortKey('A', '2'), berthSortKey('A', '10'), berthSortKey('A', '10A'), berthSortKey('AB', '1'), berthSortKey('B', '1')]);
    assert.equal(marinaContractState('CHECKED_IN'), 'BERTHED');
    assert.equal(marinaContractState('CONFIRMED'), 'UPCOMING');
    assert.equal(marinaContractState('NO_SHOW'), 'CANCELLED');
  });
});

describe('marina (modül 67) — şemalar', () => {
  it('bağlama yeri: ölçüler virgülle de girilir, iki ondalık; numara biçimi; toplu ekleme sınırı', () => {
    const berth = marinaBerthCreateSchema.parse({ pierId: uuid(1), number: '12', roomTypeId: uuid(2), maxLength: '12,5', maxBeam: 4.2 });
    assert.equal(berth.maxLength, '12.50');
    assert.equal(berth.maxBeam, '4.20');
    assert.equal(berth.maxDraft, null);
    assert.equal(marinaBerthCreateSchema.safeParse({ pierId: uuid(1), number: 'A-12', roomTypeId: uuid(2), maxLength: '12', maxBeam: '4' }).success, false);
    assert.equal(marinaBerthCreateSchema.safeParse({ pierId: uuid(1), number: '12', roomTypeId: uuid(2), maxLength: '0', maxBeam: '4' }).success, false);
    assert.equal(marinaBerthBulkSchema.safeParse({ pierId: uuid(1), from: 9990, count: 20, roomTypeId: uuid(2), maxLength: '12', maxBeam: '4' }).success, false);
  });

  it('tekne: sahip var olan kart ya da yeni bilgi (biri); bayrak listeden', () => {
    const boat = { name: 'Mavi Rüya', type: 'SAILBOAT', length: '12.4', beam: '4.1', flag: 'tr', owner: { firstName: 'Ayşe', lastName: 'Demir', phone: '+90 532 111 22 33' } };
    assert.equal(marinaBoatCreateSchema.parse(boat).flag, 'TR');
    assert.equal(marinaBoatCreateSchema.safeParse({ ...boat, ownerGuestId: uuid(1) }).success, false);
    assert.equal(marinaBoatCreateSchema.safeParse({ ...boat, owner: undefined }).success, false);
    assert.equal(marinaBoatCreateSchema.safeParse({ ...boat, flag: 'XX' }).success, false);
    assert.equal(marinaBoatCreateSchema.safeParse({ ...boat, owner: { firstName: 'A', lastName: 'B' } }).success, false, 'sahibin iletişimi');
  });

  it('tarife: sezon tarihleri yalnız sezonlukta ve zorunlu', () => {
    const base = { name: 'Kışlama', kind: 'SEASONAL', ratePerMeter: '240', seasonStart: '2026-11-01', seasonEnd: '2027-04-01' };
    assert.equal(marinaTariffSchema.safeParse(base).success, true);
    assert.equal(marinaTariffSchema.safeParse({ ...base, seasonEnd: undefined }).success, false);
    assert.equal(marinaTariffSchema.safeParse({ ...base, seasonEnd: '2026-10-01' }).success, false);
    assert.equal(marinaTariffSchema.safeParse({ name: 'Günlük', kind: 'DAILY', ratePerMeter: '3.5', seasonStart: '2026-11-01' }).success, false);
  });

  it('sözleşme: indirim gerekçesiz olmaz; ayrılış başlangıçtan sonra', () => {
    const input = { requestId: uuid(1), boatId: uuid(2), berthId: uuid(3), tariffId: uuid(4), startDate: '2027-06-10', endDate: '2027-06-17' };
    assert.equal(marinaContractCreateSchema.safeParse(input).success, true);
    assert.equal(marinaContractCreateSchema.safeParse({ ...input, endDate: '2027-06-10' }).success, false);
    assert.equal(marinaContractCreateSchema.safeParse({ ...input, discountAmount: '100' }).success, false);
  });

  it('sayaç okuması ve ayar', () => {
    assert.equal(marinaMeterReadingSchema.parse({ berthId: uuid(1), kind: 'WATER', value: '1234,5', requestId: uuid(2) }).value, '1234.50');
    assert.equal(marinaMeterReadingSchema.safeParse({ berthId: uuid(1), kind: 'WATER', value: '-3', requestId: uuid(2) }).success, false);
    assert.equal(marinaSettingsSchema.parse({ electricityPrice: '0,4550', waterPrice: '4.8', lengthRounding: 'WHOLE_METER', expiryAlertDays: '7' }).electricityPrice, '0.4550');
    assert.equal(marinaSettingsSchema.safeParse({ electricityPrice: '0.45501', waterPrice: '4.8', lengthRounding: 'WHOLE_METER', expiryAlertDays: 7 }).success, false);
  });
});

describe('marina (modül 67) — katalog', () => {
  it('izinler etiketli ve bir grupta; zil ve folyo kaynağı tanımlı; tür bildirgesi', () => {
    const marina = Object.values(PERMISSIONS).filter((value) => value.startsWith('marina.'));
    assert.equal(marina.length, 4);
    const grouped = new Set(PERMISSION_GROUPS.flatMap((group) => group.permissions));
    for (const permission of marina) {
      assert.ok(PERMISSION_LABELS[permission], permission);
      assert.ok(grouped.has(permission), permission);
    }
    assert.ok(STAFF_ALERT_KINDS.includes('MARINA'));
    assert.ok(FOLIO_ITEM_SOURCES.includes('MARINA'));
    assert.ok(HOTEL_VERTICALS.includes('MARINA'));
    assert.equal(VERTICAL_MANIFESTS.MARINA.skipsStayoverCleaning, true, 'bağlama yerinin günlük temizliği yok; ayrılışta yer kontrolü görevi açılır');
    // Diğer paketler kendi testlerinde; burada her paketin gecelik kalem adının ayrı olduğu ve ilk dördünün adı.
    const labels = Object.fromEntries(Object.entries(VERTICAL_MANIFESTS).map(([key, manifest]) => [key, manifest.chargeLabel]));
    assert.deepEqual({ HOTEL: labels.HOTEL, DORMITORY: labels.DORMITORY, MARINA: labels.MARINA, APARTMENT: labels.APARTMENT }, { HOTEL: 'Oda ücreti', DORMITORY: 'Yurt ücreti', MARINA: 'Bağlama ücreti', APARTMENT: 'Kira' });
    assert.equal(labels.CLINIC, 'Hizmet bedeli');
  });
});
