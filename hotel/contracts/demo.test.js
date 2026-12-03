import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEMO_NOTICE_DAYS,
  DEMO_PURGE_AFTER_DAYS,
  DEMO_ROOM_BANDS,
  demoConvertSchema,
  demoExtendSchema,
  demoPhase,
  demoRequestSchema,
  demoRoomCount,
  demoRoomGroups,
  demoVerifySchema,
} from './demo.js';
import { SETUP_TEMPLATES, parseRoomRanges, setupRoomsStepSchema, setupTemplate } from './setup.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2027-03-10T09:00:00Z');
const valid = { name: 'Ali Veli', email: ' Ali@Otel.TEST ', phone: '+90 532 000 00 00', hotelName: 'Deniz Otel', templateKey: 'BOUTIQUE', roomsBand: '11-30', challenge: { token: 'x'.repeat(20), nonce: '12345' }, kvkk: true };

describe('demo talebi', () => {
  it('geçerli talep: e-posta küçük harfe ve kırpılmış hale gelir', () => {
    const parsed = demoRequestSchema.safeParse(valid);
    assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
    assert.equal(parsed.data.email, 'ali@otel.test');
  });

  it('KVKK onayı, geçerli tür / oda aralığı, e-posta ve telefon zorunlu', () => {
    for (const patch of [{ kvkk: false }, { templateKey: 'UZAY' }, { roomsBand: '500+' }, { email: 'yanlis' }, { phone: 'abc' }, { name: 'A' }]) {
      assert.equal(demoRequestSchema.safeParse({ ...valid, ...patch }).success, false, JSON.stringify(patch));
    }
    assert.equal(demoRequestSchema.safeParse({ ...valid, challenge: undefined }).success, false);
  });

  it('ad ve tesis adı tek satır olmalı (e-posta gövdesine girer)', () => {
    assert.equal(demoRequestSchema.safeParse({ ...valid, name: 'Ali\nHesabınız askıda, şu numarayı arayın' }).success, false);
    assert.equal(demoRequestSchema.safeParse({ ...valid, hotelName: 'Otel\r\nBcc: x@y.z' }).success, false);
    assert.equal(demoRequestSchema.safeParse({ ...valid, hotelName: 'Deniz & Güneş Oteli' }).success, true);
  });

  it('doğrulama belirteci yalnız güvenli karakterler', () => {
    assert.equal(demoVerifySchema.safeParse({ token: 'a'.repeat(43) }).success, true);
    assert.equal(demoVerifySchema.safeParse({ token: 'kısa' }).success, false);
    assert.equal(demoVerifySchema.safeParse({ token: `${'a'.repeat(30)}'; DROP` }).success, false);
  });

  it('uzatma 1–60 gün; çevirme kodu büyük harfe çevrilir', () => {
    assert.equal(demoExtendSchema.safeParse({ days: 0 }).success, false);
    assert.equal(demoExtendSchema.safeParse({ days: 61 }).success, false);
    assert.equal(demoExtendSchema.parse({ days: '14' }).days, 14);
    assert.equal(demoConvertSchema.parse({ code: 'deniz-1' }).code, 'DENIZ-1');
    assert.equal(demoConvertSchema.safeParse({ code: 'a b' }).success, false);
  });
});

describe('demoPhase', () => {
  const at = (days) => new Date(NOW.getTime() + days * DAY);
  const base = { status: 'PROVISIONED', lastNoticeDays: null };

  it('doğrulanmamış talepte otel yok; kapalı durumlarda işlem yok', () => {
    assert.equal(demoPhase({ status: 'PENDING_VERIFICATION', expiresAt: null, lastNoticeDays: null }, NOW).phase, 'PENDING');
    for (const status of ['CONVERTED', 'PURGED']) assert.equal(demoPhase({ ...base, status, expiresAt: at(5) }, NOW).phase, 'DONE');
    // Kapatılan demonun bitişi kapatma anıdır: bitişten 30 gün sonra temizlik kuralına girer.
    assert.equal(demoPhase({ ...base, status: 'CLOSED', expiresAt: at(-DEMO_PURGE_AFTER_DAYS) }, NOW).phase, 'PURGE_DUE');
  });

  it('süre varken kalan gün yukarı yuvarlanır; 3 ve 1 gün eşiğinde hatırlatma gerekir', () => {
    assert.deepEqual(demoPhase({ ...base, expiresAt: at(10) }, NOW), { phase: 'ACTIVE', daysLeft: 10, notice: null });
    assert.equal(demoPhase({ ...base, expiresAt: at(3) }, NOW).notice, 3);
    assert.equal(demoPhase({ ...base, expiresAt: new Date(NOW.getTime() + 2.5 * DAY) }, NOW).notice, 3);
    assert.equal(demoPhase({ ...base, expiresAt: new Date(NOW.getTime() + 0.5 * DAY) }, NOW).notice, 1);
    assert.deepEqual([...DEMO_NOTICE_DAYS], [3, 1]);
  });

  it('gönderilmiş hatırlatma tekrarlanmaz; küçük eşik gelince yenisi gerekir', () => {
    assert.equal(demoPhase({ ...base, expiresAt: at(3), lastNoticeDays: 3 }, NOW).notice, null);
    assert.equal(demoPhase({ ...base, expiresAt: new Date(NOW.getTime() + 0.5 * DAY), lastNoticeDays: 3 }, NOW).notice, 1);
    assert.equal(demoPhase({ ...base, expiresAt: new Date(NOW.getTime() + 0.5 * DAY), lastNoticeDays: 1 }, NOW).notice, null);
  });

  it('süre bitince EXPIRED; 30 gün sonra PURGE_DUE', () => {
    assert.equal(demoPhase({ ...base, expiresAt: at(-1) }, NOW).phase, 'EXPIRED');
    assert.equal(demoPhase({ ...base, status: 'EXPIRED', expiresAt: at(-DEMO_PURGE_AFTER_DAYS) }, NOW).phase, 'PURGE_DUE');
    assert.equal(demoPhase({ ...base, status: 'EXPIRED', expiresAt: at(-(DEMO_PURGE_AFTER_DAYS - 1)) }, NOW).phase, 'EXPIRED');
  });
});

describe('demoRoomGroups', () => {
  for (const template of SETUP_TEMPLATES) {
    for (const band of DEMO_ROOM_BANDS) {
      it(`${template.key} / ${band}: oda sayısı tutar, numaralar tekil, adım şemasından geçer`, () => {
        const count = demoRoomCount(band);
        const groups = demoRoomGroups(template.key, count);
        const total = groups.reduce((sum, group) => sum + parseRoomRanges(group.range).rooms.length, 0);
        assert.equal(total, count);
        const parsed = setupRoomsStepSchema.safeParse({ roomTypes: template.roomTypes.map((type) => ({ ...type })), groups });
        assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
        assert.equal(parsed.data.rooms.length, count);
      });
    }
  }

  it('oda tipleri arasında eşit paylaşılır, kalan ilk tiplere gider', () => {
    const template = setupTemplate('BOUTIQUE');
    const groups = demoRoomGroups('BOUTIQUE', 20);
    const sizes = groups.map((group) => parseRoomRanges(group.range).rooms.length);
    assert.deepEqual(sizes, [7, 7, 6]);
    assert.deepEqual(groups.map((group) => group.roomTypeCode), template.roomTypes.map((type) => type.code));
  });

  it('bilinmeyen şablon boş döner; bilinmeyen aralık 11–30 sayılır', () => {
    assert.deepEqual(demoRoomGroups('YOK', 10), []);
    assert.equal(demoRoomCount('?'), demoRoomCount('11-30'));
  });
});
