import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SETUP_STEPS, SETUP_STEP_SCHEMAS, setupTemplate } from '@hotelos/hotel-contracts';
import { defaultSetupYear, defaultsFor, hydrateForm, roomCountOf, stepPayload, suggestedModulesFor } from './setupForm.js';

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
});
