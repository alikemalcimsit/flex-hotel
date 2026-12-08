import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SETUP_STEPS, SETUP_STEP_SCHEMAS, setupTemplate } from '@hotelos/hotel-contracts';
import { defaultSetupYear, defaultsFor, groupsFromPaste, hydrateForm, roomCountOf, stepPayload, suggestedModulesFor } from './setupForm.js';

const boutique = setupTemplate('BOUTIQUE');

describe('kurulum formu', () => {
  it('varsayılan yıl: yılın son çeyreğinde bir sonraki yıl', () => {
    assert.equal(defaultSetupYear(new Date('2026-03-10')), 2026);
    assert.equal(defaultSetupYear(new Date('2026-10-01')), 2027);
  });

  it('şablondan varsayılan form: saatler, oda tipleri, sezonlar ve önerilen modüller gelir', () => {
    const form = defaultsFor(boutique, 2027);
    assert.equal(form.HOTEL.checkInTime, '14:00');
    assert.equal(form.HOTEL.currency, 'TRY');
    assert.deepEqual(form.ROOMS.roomTypes.map((type) => type.code), ['STD', 'DLX', 'SUITE']);
    assert.equal(form.ROOMS.groups.length, 0, 'oda aralığını kullanıcı yazar');
    assert.equal(form.SEASONS.year, 2027);
    assert.equal(form.SEASONS.seasons.length, boutique.seasons.length);
    assert.deepEqual(form.MODULES.modules, [...boutique.suggestedModules]);
  });

  it('tesisin mevcut bilgileri (zincirden açılan otel) form başında gelir; saatler şablondan', () => {
    const current = { name: 'Göcek Marina', address: 'Göcek', phone: null, email: 'info@marina.test', timezone: 'Europe/Berlin', currency: 'EUR' };
    const form = defaultsFor(boutique, 2027, current);
    assert.deepEqual(form.HOTEL, { name: 'Göcek Marina', address: 'Göcek', phone: '', email: 'info@marina.test', timezone: 'Europe/Berlin', currency: 'EUR', checkInTime: '14:00', checkOutTime: boutique.checkOutTime });
    assert.equal(hydrateForm(boutique, {}, 2027, current).HOTEL.currency, 'EUR', 'taslak yoksa da mevcut bilgi');
    assert.equal(hydrateForm(boutique, { HOTEL: { ...form.HOTEL, currency: 'USD' } }, 2027, current).HOTEL.currency, 'USD', 'kayıtlı taslak önce gelir');
  });

  it('kayıtlı taslak varsayılanın üstüne biner; olmayan adım varsayılanda kalır', () => {
    const draft = { HOTEL: { name: 'Deniz Otel', timezone: 'Europe/Istanbul', currency: 'EUR', checkInTime: '15:00', checkOutTime: '11:00', address: null, phone: null, email: null } };
    const form = hydrateForm(boutique, draft, 2027);
    assert.equal(form.HOTEL.name, 'Deniz Otel');
    assert.equal(form.HOTEL.currency, 'EUR');
    assert.equal(form.HOTEL.address, '', 'null alan metin kutusunda boş');
    assert.deepEqual(form.ROOMS.roomTypes.map((type) => type.code), ['STD', 'DLX', 'SUITE']);
  });

  it('adım yükleri sunucu şemalarından geçer (tür, otel, oda, sezon, modül)', () => {
    const form = defaultsFor(boutique, 2027);
    form.HOTEL.name = 'Deniz Otel';
    form.ROOMS.groups = [{ roomTypeCode: 'STD', range: '101-105', floor: '' }, { roomTypeCode: 'DLX', range: '201-203', floor: '2' }, { roomTypeCode: 'SUITE', range: '  ', floor: '' }];
    for (const step of SETUP_STEPS.filter((name) => name !== 'SUMMARY')) {
      const payload = stepPayload(step, form, 'BOUTIQUE');
      assert.equal(SETUP_STEP_SCHEMAS[step].safeParse(payload).success, true, step);
    }
    const rooms = stepPayload('ROOMS', form, 'BOUTIQUE');
    assert.equal(rooms.groups.length, 2, 'boş aralıklı grup gönderilmez');
    assert.equal(rooms.groups[1].floor, 2);
    assert.equal('floor' in rooms.groups[0], false);
    assert.equal(typeof rooms.roomTypes[0].capacityAdults, 'number');
  });

  it('oda sayısı grupların aralıklarından hesaplanır; hatalı aralık hata verir', () => {
    assert.deepEqual(roomCountOf([{ roomTypeCode: 'STD', range: '101-105', floor: '' }, { roomTypeCode: 'DLX', range: '201-203', floor: '' }]), { count: 8, error: null });
    assert.equal(roomCountOf([{ roomTypeCode: 'STD', range: '105-101', floor: '' }]).error !== null, true);
    assert.deepEqual(roomCountOf([]), { count: 0, error: null });
  });

  it('kiracı için önerilen modüller lisanslı olanlarla sınırlanır', () => {
    const licensed = ['housekeeping', 'kbs'];
    assert.deepEqual(suggestedModulesFor(boutique, licensed), ['housekeeping', 'kbs']);
    assert.deepEqual(suggestedModulesFor(boutique, null), [...boutique.suggestedModules], 'lisans bilinmiyorsa (platform kurulumu) hepsi');
  });

  it('kullanıcı adımı: boş satırlar gönderilmez; taslaktan geri yüklenir', () => {
    const form = defaultsFor(boutique, 2027);
    form.USERS.users = [{ name: 'Ayşe Yılmaz', email: 'ayse@otel.test', role: 'FRONT_DESK' }, { name: '', email: '', role: 'MANAGER' }];
    assert.equal(stepPayload('USERS', form, 'BOUTIQUE').users.length, 1);
    const restored = hydrateForm(boutique, { USERS: { users: [{ name: 'Ali', email: 'ali@otel.test', role: 'MANAGER' }] } }, 2027);
    assert.equal(restored.USERS.users[0].email, 'ali@otel.test');
  });
});

describe('Excel yapıştırma', () => {
  const codes = ['STD', 'DLX'];

  it('tab ayırıcılı satırlar tip ve kata göre gruplanır; başlık satırı atlanır', () => {
    const text = 'No\tTip\tKat\n101\tstd\n102\tSTD\n201\tDLX\n202\tDLX\t5';
    const result = groupsFromPaste(text, codes);
    assert.equal(result.error, null);
    assert.equal(result.count, 4);
    assert.deepEqual(result.groups, [
      { roomTypeCode: 'STD', range: '101, 102', floor: '' },
      { roomTypeCode: 'DLX', range: '201', floor: '' },
      { roomTypeCode: 'DLX', range: '202', floor: '5' },
    ]);
  });

  it('çıktı oda aralığı çözücüden geçer', () => {
    const { groups } = groupsFromPaste('101;STD\n102;STD\nA7;DLX', codes);
    assert.equal(roomCountOf(groups).count, 3);
    assert.equal(roomCountOf(groups).error, null);
  });

  it('hatalar satır numarasıyla: tanımsız tip, geçersiz numara, tekrar, kat, boş', () => {
    assert.match(groupsFromPaste('101\tXXX', codes).error, /Satır 1.*tanımsız/);
    assert.match(groupsFromPaste('101\tSTD\n10x\tSTD', codes).error, /Satır 2.*geçersiz/);
    assert.match(groupsFromPaste('101\tSTD\n101\tDLX', codes).error, /Satır 2.*tekrar/);
    assert.match(groupsFromPaste('101\tSTD\tüç', codes).error, /Satır 1.*kat/);
    assert.match(groupsFromPaste('   ', codes).error, /satır yok/);
    assert.match(groupsFromPaste('Başlık\tTip', codes).error, /oda satırı yok/);
    assert.deepEqual(groupsFromPaste('101\tXXX', codes).groups, []);
  });

  it('en çok 500 oda', () => {
    const lines = Array.from({ length: 501 }, (_, index) => `${1000 + index}\tSTD`).join('\n');
    assert.match(groupsFromPaste(lines, codes).error, /En fazla 500/);
  });
});

describe('yurt ve marina', () => {
  it('oda adımı oda numarası göndermez (yataklar / bağlama yerleri kendi ekranında açılır)', () => {
    const form = { ...defaultsFor(setupTemplate('MARINA'), 2027), ROOMS: { roomTypes: [{ code: 'B10', name: 'Bağlama 10 m', capacityAdults: 4, capacityChildren: 0, basePrice: '1800' }], groups: [{ roomTypeCode: 'B10', range: 'A01-A05', floor: '' }] } };
    assert.deepEqual(stepPayload('ROOMS', form, 'MARINA').groups, []);
    assert.equal(stepPayload('ROOMS', form, 'BOUTIQUE').groups.length, 1);
  });
});
