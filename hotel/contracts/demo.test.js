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
  demoUnitPlan,
  demoVerifySchema,
} from './demo.js';
import { SETUP_TEMPLATES, parseRoomRanges, setupOpensRooms, setupRoomsProblem, setupRoomsStepSchema, setupTemplate } from './setup.js';
import { DORM_MAX_BEDS_PER_ROOM, bedLabels, bedNumber, dormRoomCreateSchema } from './dormitory.js';
import { berthNumber, marinaBerthBulkSchema, marinaPierSchema } from './marina.js';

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
      it(`${template.key} / ${band}: oda sayısı tutar, numaralar tekil, adım şemasından ve türün oda kuralından geçer`, () => {
        const count = demoRoomCount(band);
        const groups = demoRoomGroups(template.key, count);
        const expected = setupOpensRooms(template.vertical) ? count : 0;
        const total = groups.reduce((sum, group) => sum + parseRoomRanges(group.range).rooms.length, 0);
        assert.equal(total, expected);
        const parsed = setupRoomsStepSchema.safeParse({ roomTypes: template.roomTypes.map((type) => ({ ...type })), groups });
        assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
        assert.equal(parsed.data.rooms.length, expected);
        // Sihirbaz bu adımı türe göre de denetler (yurt / marinada oda açılmaz) — demo aynı kuraldan geçmeli.
        assert.equal(setupRoomsProblem(template.vertical, parsed.data.rooms), null);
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

describe('demoUnitPlan (yurt ve marina örnek birimleri)', () => {
  const FAKE_ID = '00000000-0000-4000-8000-000000000001';

  for (const band of DEMO_ROOM_BANDS) {
    it(`yurt / ${band}: yatak sayısı tutar, odalar tipin kişi sayısı kadar, iki cinsiyet, numaralar tekil, ekranın şemasından geçer`, () => {
      const count = demoRoomCount(band);
      const template = setupTemplate('DORMITORY');
      const plan = demoUnitPlan('DORMITORY', count);
      assert.equal(plan.kind, 'DORMITORY');
      assert.equal(plan.rooms.reduce((sum, room) => sum + room.bedCount, 0), count);
      const capacity = new Map(template.roomTypes.map((type) => [type.code, type.capacityAdults]));
      for (const [index, room] of plan.rooms.entries()) {
        assert.ok(room.bedCount >= 1 && room.bedCount <= Math.min(capacity.get(room.roomTypeCode), DORM_MAX_BEDS_PER_ROOM));
        if (index < plan.rooms.length - 1) assert.equal(room.bedCount, capacity.get(room.roomTypeCode), 'yalnız son oda eksik yataklı olabilir');
        const parsed = dormRoomCreateSchema.safeParse({ number: room.number, floor: room.floor, gender: room.gender, roomTypeId: FAKE_ID, bedCount: room.bedCount });
        assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
      }
      const beds = plan.rooms.flatMap((room) => bedLabels(room.bedCount).map((label) => bedNumber(room.number, label)));
      assert.equal(new Set(beds).size, count);
      assert.equal(new Set(plan.rooms.map((room) => room.number)).size, plan.rooms.length);
      if (plan.rooms.length >= 3) assert.deepEqual(new Set(plan.rooms.map((room) => room.gender)), new Set(['FEMALE', 'MALE']));
    });

    it(`marina / ${band}: yer sayısı tutar, sınıf başına iskele, ölçüler sınıfa göre, ekranın şemasından geçer`, () => {
      const count = demoRoomCount(band);
      const template = setupTemplate('MARINA');
      const plan = demoUnitPlan('MARINA', count);
      assert.equal(plan.kind, 'MARINA');
      assert.equal(plan.piers.reduce((sum, pier) => sum + pier.count, 0), count);
      assert.deepEqual(new Set(plan.piers.map((pier) => pier.roomTypeCode)), new Set(template.roomTypes.map((type) => type.code)));
      const numbers = new Set();
      for (const pier of plan.piers) {
        assert.equal(marinaPierSchema.safeParse({ code: pier.code, name: pier.name }).success, true);
        const parsed = marinaBerthBulkSchema.safeParse({ pierId: FAKE_ID, roomTypeId: FAKE_ID, from: pier.from, count: pier.count, maxLength: pier.maxLength, maxBeam: pier.maxBeam, maxDraft: pier.maxDraft, powerAmps: pier.powerAmps });
        assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
        for (let no = pier.from; no < pier.from + pier.count; no += 1) numbers.add(berthNumber(pier.code, String(no)));
      }
      assert.equal(numbers.size, count);
      const b10 = plan.piers.find((pier) => pier.roomTypeCode === 'B10');
      const b15 = plan.piers.find((pier) => pier.roomTypeCode === 'B15');
      assert.ok(b10.maxLength < b15.maxLength, 'büyük sınıfın yeri daha uzun');
    });
  }

  it('odasını sihirbazda açan türlerde ve bilinmeyen şablonda null', () => {
    for (const template of SETUP_TEMPLATES.filter((item) => setupOpensRooms(item.vertical))) assert.equal(demoUnitPlan(template.key, 20), null);
    assert.equal(demoUnitPlan('YOK', 20), null);
  });

  it('odasını kendi ekranında açan her şablonun bir planı var (yeni tür eklenirse burada da ele alınmalı)', () => {
    for (const template of SETUP_TEMPLATES.filter((item) => !setupOpensRooms(item.vertical))) assert.ok(demoUnitPlan(template.key, 8), template.key);
  });
});
