import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EDEFTER_PROVIDERS,
  EDEFTER_PROVIDER_LABELS,
  EDEFTER_PROVIDER_STATUS,
  edefterBeratUploadSchema,
  edefterFileName,
  edefterMonthBounds,
  edefterPartNumber,
  edefterPeriodLabel,
  edefterSettingsSchema,
  edefterShiftPeriod,
} from './edefter.js';

describe('e-Defter sözleşmesi', () => {
  it('ay sınırları (artık yıl dahil), kaydırma, etiket', () => {
    assert.deepEqual(edefterMonthBounds('2028-02'), { first: '2028-02-01', last: '2028-02-29', compact: '202802', year: 2028, month: 2 });
    assert.equal(edefterMonthBounds('2026-04').last, '2026-04-30');
    assert.equal(edefterShiftPeriod('2026-01', -1), '2025-12');
    assert.equal(edefterShiftPeriod('2026-12', 1), '2027-01');
    assert.equal(edefterPeriodLabel('2026-04'), 'Nisan 2026');
  });

  it('dosya adı ve parça numarası (Teknik Kılavuz 2.4.1)', () => {
    assert.equal(edefterFileName({ taxNumber: '1234567808', period: '2026-04', kind: 'YB', part: '000000' }), '1234567808-202604-YB-000000.xml');
    assert.equal(edefterFileName({ taxNumber: '1234567808', period: '2026-04', kind: 'KB', part: '000002', gib: true }), 'GIB-1234567808-202604-KB-000002.xml');
    assert.deepEqual([edefterPartNumber(0, 1), edefterPartNumber(0, 3), edefterPartNumber(2, 3)], ['000000', '000001', '000003']);
  });

  it('her sağlayıcının etiketi ve durumu var; yalnız Test ve Elle yükleme hazır', () => {
    for (const code of EDEFTER_PROVIDERS) assert.ok(EDEFTER_PROVIDER_LABELS[code] && EDEFTER_PROVIDER_STATUS[code], code);
    assert.deepEqual(EDEFTER_PROVIDERS.filter((code) => EDEFTER_PROVIDER_STATUS[code] === 'READY'), ['TEST', 'MANUAL']);
  });

  it('ayar: doküman bekleyen entegratör ve Test canlıda seçilemez; VKN / NACE / posta kodu biçimi', () => {
    const base = { expectedUpdatedAt: null, provider: 'MANUAL', environment: 'LIVE' };
    assert.equal(edefterSettingsSchema.safeParse(base).success, true);
    assert.match(edefterSettingsSchema.safeParse({ ...base, provider: 'UYUMSOFT' }).error.issues[0].message, /doküman/);
    assert.equal(edefterSettingsSchema.safeParse({ ...base, provider: 'UYUMSOFT', environment: 'TEST', username: 'otel' }).success, true);
    assert.equal(edefterSettingsSchema.safeParse({ ...base, provider: 'TEST' }).success, false);
    const bad = edefterSettingsSchema.safeParse({ ...base, taxNumber: '123', naceCode: '5510', postalCode: '7070' });
    assert.deepEqual(bad.error.issues.map((issue) => issue.path[0]).sort(), ['naceCode', 'postalCode', 'taxNumber']);
    const parsed = edefterSettingsSchema.parse({ ...base, taxNumber: '', phone: '(0242) 123 45 67', accountants: [{ name: 'SMMM Ali Can', engagement: 'SMMM sözleşmesi, 2026-01-01, M1' }] });
    assert.deepEqual([parsed.taxNumber, parsed.phone, parsed.carryEntryCounter], [null, '02421234567', 0]);
    assert.equal(edefterSettingsSchema.safeParse({ ...base, carryEntryCounter: 10, carryLineCounter: 5 }).success, false);
  });

  it('berat yükleme: GİB önekli YB / KB dosya adı', () => {
    const content = '<x>'.padEnd(300, ' ');
    assert.equal(edefterBeratUploadSchema.safeParse({ fileName: 'GIB-1234567808-202604-YB-000000.xml', content }).success, true);
    assert.equal(edefterBeratUploadSchema.safeParse({ fileName: '1234567808-202604-YB-000000.xml', content }).success, false);
    assert.equal(edefterBeratUploadSchema.safeParse({ fileName: 'GIB-1234567808-202604-Y-000000.xml', content }).success, false);
  });
});
