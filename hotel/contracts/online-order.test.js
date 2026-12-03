import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  FOOD_PLATFORMS,
  isWithinOnlineHours,
  onlineCartPreview,
  onlineCustomerStatus,
  onlineMinimumError,
  onlineOrderSettingsSchema,
  onlineSlotStart,
  onlineTrackStepIndex,
  onlineWeekMinute,
  powLeadingZeroBits,
  publicOnlineOrderSchema,
  resolveOnlineZone,
} from './online-order.js';

const IST = 'Europe/Istanbul';
const ITEM = '11111111-1111-4111-8111-111111111111';

const baseSettings = {
  isEnabled: false,
  outletId: null,
  allowDoorCash: true,
  allowDoorCard: true,
  allowOnlinePay: false,
  hours: [],
  slotMinutes: 30,
  maxOrdersPerSlot: 0,
  zones: [],
  paymentMinutes: 15,
  confirmMinutes: 20,
  maxActivePerPhone: 2,
  notice: null,
};

const order = (extra = {}) => ({
  requestId: '22222222-2222-4222-8222-222222222222',
  customerName: 'Ayşe Demir',
  phone: '0532 111 22 33',
  address: 'Lara Cad. No 12 D:4',
  lines: [{ menuItemId: ITEM, quantity: 2 }],
  payment: 'DOOR_CASH',
  challenge: { token: '1700000000000.abc.signature', nonce: '12345' },
  consent: true,
  ...extra,
});

describe('açık saatler', () => {
  it('otelin saat diliminde gün ve dakika (Pazartesi = 1)', () => {
    // 2026-12-07 Pazartesi 08:30 UTC = 11:30 İstanbul.
    assert.deepEqual(onlineWeekMinute(new Date('2026-12-07T08:30:00Z'), IST), { day: 1, minute: 690, wall: '2026-12-07T11:30' });
    // Pazar → 7.
    assert.equal(onlineWeekMinute(new Date('2026-12-06T10:00:00Z'), IST).day, 7);
  });

  it('liste boşsa her zaman açık; başlangıç dahil, bitiş hariç', () => {
    const hours = [{ day: 1, from: '11:00', to: '22:30' }];
    assert.equal(isWithinOnlineHours([], new Date(), IST), true);
    assert.equal(isWithinOnlineHours(hours, new Date('2026-12-07T08:00:00Z'), IST), true); // 11:00
    assert.equal(isWithinOnlineHours(hours, new Date('2026-12-07T07:59:00Z'), IST), false); // 10:59
    assert.equal(isWithinOnlineHours(hours, new Date('2026-12-07T19:30:00Z'), IST), false); // 22:30
    assert.equal(isWithinOnlineHours(hours, new Date('2026-12-08T09:00:00Z'), IST), false); // Salı
  });

  it('dilim başı saate hizalı', () => {
    assert.equal(onlineSlotStart(new Date('2026-12-07T08:44:59Z'), 30).toISOString(), '2026-12-07T08:30:00.000Z');
    assert.equal(onlineSlotStart(new Date('2026-12-07T08:44:59Z'), 15).toISOString(), '2026-12-07T08:30:00.000Z');
    assert.equal(onlineSlotStart(new Date('2026-12-07T08:45:00Z'), 15).toISOString(), '2026-12-07T08:45:00.000Z');
  });
});

describe('bölge ve tutar', () => {
  const fallback = { fee: '25.00', minOrder: '150.00', minutes: 45 };
  const zones = [{ code: 'LARA', name: 'Lara', fee: '40.00', minOrder: '300.00', minutes: 50 }];

  it('bölge yoksa paket politikası; varsa seçim şart ve listede olmalı', () => {
    assert.deepEqual(resolveOnlineZone([], null, fallback).zone, { code: null, name: null, ...fallback });
    assert.equal(resolveOnlineZone(zones, null, fallback).error, 'Teslim bölgesini seçin');
    assert.equal(resolveOnlineZone(zones, 'KUNDU', fallback).error, 'Bu bölgeye teslimat yapılmıyor');
    assert.equal(resolveOnlineZone(zones, 'LARA', fallback).zone.fee, '40.00');
  });

  it('en az tutar paket ücreti hariç ürün toplamına bakar; 0 sınır yok', () => {
    assert.match(onlineMinimumError('299.99', '300.00'), /En az sipariş tutarı 300.00/);
    assert.equal(onlineMinimumError('300.00', '300.00'), null);
    assert.equal(onlineMinimumError('10.00', '0.00'), null);
  });

  it('sepet önizlemesi kuruşla (0,1 + 0,2 hatası yok); boş sepette ücret yok', () => {
    assert.deepEqual(onlineCartPreview([{ unitPrice: '0.10', quantity: 1 }, { unitPrice: '0.20', quantity: 1 }], '40.00'), { itemsTotal: '0.30', fee: '40.00', total: '40.30' });
    assert.deepEqual(onlineCartPreview([], '40.00'), { itemsTotal: '0.00', fee: '0.00', total: '0.00' });
  });
});

describe('işlem sorusu', () => {
  it('baştaki sıfır bitleri sayar', () => {
    assert.equal(powLeadingZeroBits('ffff'), 0);
    assert.equal(powLeadingZeroBits('0fff'), 4);
    assert.equal(powLeadingZeroBits('00ff'), 8);
    assert.equal(powLeadingZeroBits('001f'), 11);
    assert.equal(powLeadingZeroBits('0000'), 16);
  });

  it('gerçek bir çözüm bulunur ve doğrulanır (12 bit)', () => {
    let nonce = 0;
    while (powLeadingZeroBits(createHash('sha256').update(`token:${nonce}`).digest('hex')) < 12) nonce += 1;
    assert.ok(powLeadingZeroBits(createHash('sha256').update(`token:${nonce}`).digest('hex')) >= 12);
  });
});

describe('müşteri durumu', () => {
  it('mutfağa düşene dek online sipariş, sonra paket siparişin durumu', () => {
    assert.equal(onlineCustomerStatus('PENDING_PAYMENT', null), 'PENDING_PAYMENT');
    assert.equal(onlineCustomerStatus('RELEASED', 'ON_THE_WAY'), 'ON_THE_WAY');
    assert.equal(onlineTrackStepIndex('PAID'), 0);
    assert.equal(onlineTrackStepIndex('READY'), 2);
    assert.equal(onlineTrackStepIndex('DELIVERED'), 4);
    assert.equal(onlineTrackStepIndex('CANCELLED'), -1);
  });
});

describe('şemalar', () => {
  it('ayar: açıkken satış noktası ve en az bir ödeme şart; bölge kodu tekil', () => {
    assert.equal(onlineOrderSettingsSchema.safeParse(baseSettings).success, true);
    const open = onlineOrderSettingsSchema.safeParse({ ...baseSettings, isEnabled: true });
    assert.equal(open.success, false);
    const noPay = onlineOrderSettingsSchema.safeParse({ ...baseSettings, isEnabled: true, outletId: ITEM, allowDoorCash: false, allowDoorCard: false });
    assert.equal(noPay.success, false);
    const dup = onlineOrderSettingsSchema.safeParse({ ...baseSettings, zones: [{ code: 'a', name: 'A', fee: '0', minOrder: '0', minutes: 30 }, { code: 'A', name: 'B', fee: '0', minOrder: '0', minutes: 30 }] });
    assert.equal(dup.success, false);
    assert.equal(onlineOrderSettingsSchema.safeParse({ ...baseSettings, slotMinutes: 20 }).success, false);
    assert.equal(onlineOrderSettingsSchema.safeParse({ ...baseSettings, hours: [{ day: 1, from: '22:00', to: '02:00' }] }).success, false);
  });

  it('sipariş: fiyat alanı yok sayılır, bozuk para yalnız kapıda nakitte, aydınlatma onayı şart', () => {
    const parsed = publicOnlineOrderSchema.parse({ ...order(), total: '1.00', lines: [{ menuItemId: ITEM, quantity: 2, unitPrice: '0.01' }] });
    assert.equal('total' in parsed, false);
    assert.equal('unitPrice' in parsed.lines[0], false);
    assert.equal(publicOnlineOrderSchema.safeParse(order({ payment: 'ONLINE', changeFor: '500' })).success, false);
    assert.equal(publicOnlineOrderSchema.safeParse(order({ consent: false })).success, false);
    assert.equal(publicOnlineOrderSchema.safeParse(order({ address: '4111 1111 1111 1111' })).success, false);
  });
});

describe('platform kaydı', () => {
  it('dört platform, hepsi doküman bekliyor (uydurma API yok)', () => {
    assert.deepEqual(FOOD_PLATFORMS.map((platform) => platform.code), ['YEMEKSEPETI', 'GETIR_YEMEK', 'TRENDYOL_YEMEK', 'MIGROS_YEMEK']);
    assert.ok(FOOD_PLATFORMS.every((platform) => platform.status === 'DOCS_PENDING'));
  });
});
