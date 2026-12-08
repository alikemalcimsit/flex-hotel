import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HOTEL_VERTICALS } from './verticals.js';
import { MODULE_KEYS, getModule, missingDependencies } from './modules.js';
import {
  SETUP_MAX_ROOMS,
  SETUP_STEPS,
  SETUP_TEMPLATES,
  parseRoomRanges,
  setupModuleProblems,
  setupTemplate,
  setupRoomsStepSchema,
  setupRoomsProblem,
  setupOpensRooms,
  expandSeasons,
  SETUP_INPUT_STEPS,
  SETUP_STEP_SCHEMAS,
  setupHotelStepSchema,
  setupModulesStepSchema,
  setupSeasonsStepSchema,
  setupTypeStepSchema,
  setupUsersStepSchema,
} from './setup.js';

describe('kurulum şablonları', () => {
  it('altı tesis türü şablonu var ve anahtarları tekil', () => {
    const keys = SETUP_TEMPLATES.map((template) => template.key);
    assert.deepEqual(keys, ['BOUTIQUE', 'CITY', 'RESORT', 'DORMITORY', 'MARINA', 'APARTMENT']);
    assert.equal(new Set(keys).size, keys.length);
  });

  for (const template of SETUP_TEMPLATES) {
    describe(template.key, () => {
      it('tesis türü geçerli, oda tipi kodları tekil ve fiyatlar pozitif', () => {
        assert.ok(HOTEL_VERTICALS.includes(template.vertical));
        const codes = template.roomTypes.map((type) => type.code);
        assert.equal(new Set(codes).size, codes.length);
        assert.ok(template.roomTypes.length > 0);
        for (const type of template.roomTypes) {
          assert.ok(type.basePrice > 0, type.code);
          assert.ok(type.capacityAdults >= 1, type.code);
        }
      });

      it('önerilen modüller katalogda, bağımlılıkları tam ve tesis türüne uygun', () => {
        for (const key of template.suggestedModules) assert.ok(MODULE_KEYS.includes(key), key);
        assert.deepEqual(setupModuleProblems(template.vertical, template.suggestedModules), []);
      });

      it('sezonlar geçerli ay-gün aralığı ve çarpanı pozitif', () => {
        for (const season of template.seasons) {
          assert.match(season.from, /^\d{2}-\d{2}$/);
          assert.match(season.to, /^\d{2}-\d{2}$/);
          assert.ok(season.multiplier > 0);
        }
      });

      it('vergiler oran 0–100 arasında', () => {
        for (const tax of template.taxes) assert.ok(tax.rate >= 0 && tax.rate <= 100, tax.name);
      });
    });
  }

  it('setupTemplate anahtardan şablonu bulur, bilinmeyende null verir', () => {
    assert.equal(setupTemplate('RESORT')?.vertical, 'HOTEL');
    assert.equal(setupTemplate('DORMITORY')?.vertical, 'DORMITORY');
    assert.equal(setupTemplate('YOK'), null);
  });

  it('adımlar sıralı ve ilki tesis türü, sonuncusu özet', () => {
    assert.equal(SETUP_STEPS[0], 'TYPE');
    assert.equal(SETUP_STEPS.at(-1), 'SUMMARY');
    assert.equal(new Set(SETUP_STEPS).size, SETUP_STEPS.length);
  });
});

describe('parseRoomRanges', () => {
  it('aralık ve tek oda: kat numaradan çıkar (yüzler basamağı)', () => {
    const { rooms, error } = parseRoomRanges('101-103, 205');
    assert.equal(error, null);
    assert.deepEqual(rooms, [
      { number: '101', floor: 1 },
      { number: '102', floor: 1 },
      { number: '103', floor: 1 },
      { number: '205', floor: 2 },
    ]);
  });

  it('uzun tire ve boşluklar kabul edilir', () => {
    const { rooms, error } = parseRoomRanges(' 101 – 102 ;  201 ');
    assert.equal(error, null);
    assert.deepEqual(rooms.map((room) => room.number), ['101', '102', '201']);
  });

  it('kat belirtilirse numaradan çıkarılan katın yerine geçer', () => {
    const { rooms } = parseRoomRanges('1-3', { floor: 4 });
    assert.deepEqual(rooms, [
      { number: '1', floor: 4 },
      { number: '2', floor: 4 },
      { number: '3', floor: 4 },
    ]);
  });

  it('100 altı numarada kat belirtilmemişse 1 kabul edilir', () => {
    assert.equal(parseRoomRanges('7').rooms[0].floor, 1);
  });

  it('harf önekli aralık: A101-A103', () => {
    const { rooms, error } = parseRoomRanges('A101-A102');
    assert.equal(error, null);
    assert.deepEqual(rooms, [
      { number: 'A101', floor: 1 },
      { number: 'A102', floor: 1 },
    ]);
  });

  it('başına sıfır korunur ve genişlik sabit kalır: 001-003', () => {
    const { rooms } = parseRoomRanges('001-003', { floor: 1 });
    assert.deepEqual(rooms.map((room) => room.number), ['001', '002', '003']);
  });

  it('ters aralık, geçersiz parça, öneki farklı uçlar, tekrar ve boş girdi hata verir', () => {
    assert.match(parseRoomRanges('120-101').error, /ters/i);
    assert.match(parseRoomRanges('10x').error, /geçersiz/i);
    assert.match(parseRoomRanges('A101-B105').error, /önek/i);
    assert.match(parseRoomRanges('101-103, 102').error, /tekrar/i);
    assert.match(parseRoomRanges('').error, /boş/i);
  });

  it('en çok SETUP_MAX_ROOMS oda; aşılırsa hata ve hiç oda dönmez', () => {
    const over = parseRoomRanges(`1-${SETUP_MAX_ROOMS + 1}`, { floor: 1 });
    assert.match(over.error, /en fazla/i);
    assert.deepEqual(over.rooms, []);
    assert.equal(parseRoomRanges(`1-${SETUP_MAX_ROOMS}`, { floor: 1 }).rooms.length, SETUP_MAX_ROOMS);
  });

  it('aşırı büyük aralık belleği şişirmeden reddedilir', () => {
    const huge = parseRoomRanges('1-999999999', { floor: 1 });
    assert.match(huge.error, /en fazla/i);
  });
});

describe('setupModuleProblems', () => {
  it('bağımlılığı eksik modülü yakalar', () => {
    const problems = setupModuleProblems('HOTEL', ['booking-engine']);
    assert.ok(problems.some((problem) => problem.code === 'MISSING_DEPENDENCY' && problem.module === 'booking-engine'));
  });

  it('bilinmeyen anahtarı yakalar', () => {
    const problems = setupModuleProblems('HOTEL', ['yok-boyle-modul']);
    assert.equal(problems[0].code, 'UNKNOWN_MODULE');
  });

  it('başka tesis türüne ait modülü reddeder', () => {
    assert.equal(getModule('dormitory').vertical, 'DORMITORY');
    const problems = setupModuleProblems('HOTEL', ['dormitory']);
    assert.ok(problems.some((problem) => problem.code === 'WRONG_VERTICAL' && problem.module === 'dormitory'));
    assert.deepEqual(setupModuleProblems('DORMITORY', ['dormitory']), []);
  });

  it('çekirdek modüller seçilmiş ya da seçilmemiş olması sorun değil', () => {
    assert.deepEqual(setupModuleProblems('HOTEL', []), []);
    assert.deepEqual(setupModuleProblems('HOTEL', ['rooms', 'housekeeping']), []);
  });

  it('bağımlılık denetimi katalogdaki missingDependencies ile uyumlu', () => {
    assert.ok(missingDependencies(['ledger']).length > 0);
    assert.ok(setupModuleProblems('HOTEL', ['ledger']).some((problem) => problem.module === 'ledger'));
  });
});

describe('setupRoomsStepSchema', () => {
  const type = { code: 'STD', name: 'Standart', capacityAdults: 2, capacityChildren: 1, basePrice: 1500 };

  it('oda grubu aralığını çözer ve oda tipine bağlar', () => {
    const parsed = setupRoomsStepSchema.safeParse({ roomTypes: [type], groups: [{ roomTypeCode: 'STD', range: '101-103' }] });
    assert.equal(parsed.success, true);
    assert.equal(parsed.data.rooms.length, 3);
    assert.ok(parsed.data.rooms.every((room) => room.roomTypeCode === 'STD'));
  });

  it('bilinmeyen oda tipi kodunu ve iki grupta aynı oda numarasını reddeder', () => {
    const unknown = setupRoomsStepSchema.safeParse({ roomTypes: [type], groups: [{ roomTypeCode: 'DLX', range: '101' }] });
    assert.equal(unknown.success, false);
    const dup = setupRoomsStepSchema.safeParse({
      roomTypes: [type, { ...type, code: 'DLX' }],
      groups: [{ roomTypeCode: 'STD', range: '101-102' }, { roomTypeCode: 'DLX', range: '102-103' }],
    });
    assert.equal(dup.success, false);
  });

  it('aynı koda sahip iki oda tipini reddeder', () => {
    const parsed = setupRoomsStepSchema.safeParse({ roomTypes: [type, type], groups: [{ roomTypeCode: 'STD', range: '101' }] });
    assert.equal(parsed.success, false);
  });
});

describe('expandSeasons', () => {
  it('ay-gün aralığını verilen yıla açar; yılı aşan sezon iki parçaya bölünür', () => {
    const rows = expandSeasons([{ name: 'Yaz', from: '06-01', to: '09-15', multiplier: 1.5 }, { name: 'Yılbaşı', from: '12-20', to: '01-05', multiplier: 1.8 }], 2027);
    assert.deepEqual(rows.map((row) => [row.name, row.startDate, row.endDate]), [
      ['Yaz', '2027-06-01', '2027-09-15'],
      ['Yılbaşı', '2027-01-01', '2027-01-05'],
      ['Yılbaşı', '2027-12-20', '2027-12-31'],
    ]);
  });

  it('29 Şubat artık olmayan yılda 28 Şubat olur', () => {
    const rows = expandSeasons([{ name: 'Kış', from: '02-01', to: '02-29', multiplier: 0.8 }], 2027);
    assert.equal(rows[0].endDate, '2027-02-28');
  });
});

describe('adım girdi şemaları', () => {
  it('her girdi adımının şeması var; özet yalnız okunur', () => {
    for (const step of SETUP_INPUT_STEPS) assert.ok(SETUP_STEP_SCHEMAS[step], step);
    assert.equal(SETUP_INPUT_STEPS.includes('SUMMARY'), false);
  });

  it('tesis türü yalnız şablon anahtarı olabilir', () => {
    assert.equal(setupTypeStepSchema.safeParse({ templateKey: 'RESORT' }).success, true);
    assert.equal(setupTypeStepSchema.safeParse({ templateKey: 'UZAY' }).success, false);
  });

  it('otel bilgileri: boş alanlar null olur, para birimi büyük harfe çevrilir, saat biçimi denetlenir', () => {
    const ok = setupHotelStepSchema.safeParse({
      name: ' Deniz Otel ', address: '', phone: undefined, email: 'info@deniz.test', timezone: 'Europe/Istanbul', currency: 'try', checkInTime: '14:00', checkOutTime: '12:00',
    });
    assert.equal(ok.success, true);
    assert.deepEqual(
      { name: ok.data.name, address: ok.data.address, phone: ok.data.phone, currency: ok.data.currency },
      { name: 'Deniz Otel', address: null, phone: null, currency: 'TRY' },
    );
    const bad = setupHotelStepSchema.safeParse({ name: 'X', email: 'yanlis', timezone: 'Europe/Istanbul', currency: 'TL', checkInTime: '25:00', checkOutTime: '12:00' });
    assert.equal(bad.success, false);
    assert.deepEqual(new Set(bad.error.issues.map((issue) => issue.path[0])), new Set(['email', 'currency', 'checkInTime']));
  });

  it('sezon adımı: yıla açılır, çarpan sayıya çevrilir, çakışma reddedilir', () => {
    const ok = setupSeasonsStepSchema.safeParse({ year: '2027', seasons: [{ name: 'Yaz', from: '06-15', to: '09-15', multiplier: '1.4' }, { name: 'Kış', from: '12-20', to: '01-05', multiplier: 1.6 }] });
    assert.equal(ok.success, true);
    assert.equal(ok.data.rows.length, 3);
    assert.equal(ok.data.rows[0].multiplier, 1.4);

    const clash = setupSeasonsStepSchema.safeParse({ year: 2027, seasons: [{ name: 'A', from: '06-01', to: '07-10', multiplier: 1.2 }, { name: 'B', from: '07-10', to: '08-01', multiplier: 1.3 }] });
    assert.equal(clash.success, false);
    assert.match(clash.error.issues[0].message, /çakış/i);
  });

  it('sezon adımı: geçersiz ay-gün ve sıfır çarpan reddedilir; sezonsuz kurulum olur', () => {
    assert.equal(setupSeasonsStepSchema.safeParse({ year: 2027, seasons: [{ name: 'A', from: '13-01', to: '01-05', multiplier: 1 }] }).success, false);
    assert.equal(setupSeasonsStepSchema.safeParse({ year: 2027, seasons: [{ name: 'A', from: '06-01', to: '07-01', multiplier: 0 }] }).success, false);
    assert.equal(setupSeasonsStepSchema.safeParse({ year: 2027, seasons: [] }).success, true);
  });

  it('modül adımı: tekrarlar tekilleşir', () => {
    const parsed = setupModulesStepSchema.parse({ modules: ['spa', 'spa', ' kbs '] });
    assert.deepEqual(parsed.modules, ['spa', 'kbs']);
  });

  it('kullanıcı adımı: e-posta küçük harfe çevrilir, rol geçerli olmalı, tekrar ve boş liste', () => {
    const ok = setupUsersStepSchema.safeParse({ users: [{ name: 'Ayşe Yılmaz', email: ' Ayse@Otel.TEST ', role: 'FRONT_DESK' }] });
    assert.equal(ok.success, true);
    assert.equal(ok.data.users[0].email, 'ayse@otel.test');
    assert.equal(setupUsersStepSchema.safeParse({ users: [] }).success, true, 'kullanıcısız kurulum olur');
    assert.equal(setupUsersStepSchema.safeParse({ users: [{ name: 'A', email: 'a@b.test', role: 'FRONT_DESK' }] }).success, false);
    assert.equal(setupUsersStepSchema.safeParse({ users: [{ name: 'Ayşe Yılmaz', email: 'a@b.test', role: 'KRAL' }] }).success, false);
    const dup = setupUsersStepSchema.safeParse({ users: [{ name: 'Ayşe Yılmaz', email: 'a@b.test', role: 'ADMIN' }, { name: 'Ali Veli', email: 'A@B.test', role: 'MANAGER' }] });
    assert.equal(dup.success, false);
    assert.match(dup.error.issues[0].message, /tekrar/i);
  });
});

describe('yurt ve marinada oda numarası sihirbazda açılmaz', () => {
  const type = { code: 'B10', name: 'Bağlama 10 m', capacityAdults: 4, capacityChildren: 0, basePrice: 1800 };

  it('yatak / bağlama yerleri kendi ekranında açılır; diğer türler oda ister', () => {
    assert.deepEqual(HOTEL_VERTICALS.filter((vertical) => !setupOpensRooms(vertical)), ['DORMITORY', 'MARINA']);
    const empty = setupRoomsStepSchema.parse({ roomTypes: [type], groups: [] });
    assert.deepEqual(empty.rooms, []);
    assert.equal(setupRoomsProblem('MARINA', empty.rooms), null);
    assert.match(setupRoomsProblem('HOTEL', empty.rooms), /En az bir oda/);
    const some = setupRoomsStepSchema.parse({ roomTypes: [type], groups: [{ roomTypeCode: 'B10', range: '101-102' }] });
    assert.equal(setupRoomsProblem('HOTEL', some.rooms), null);
    assert.match(setupRoomsProblem('DORMITORY', some.rooms), /Yurt › Odalar ve yataklar/);
    assert.match(setupRoomsProblem('MARINA', some.rooms), /Marina › İskeleler/);
  });
});
