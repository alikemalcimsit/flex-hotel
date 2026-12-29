import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  RETENTION_KEYS,
  RETENTION_RULES,
  privacyDaysLeft,
  privacyDueOn,
  privacyPolicySchema,
  privacyRequestAnswerSchema,
  privacyRequestCreateSchema,
  resolveRetention,
  retentionCutoff,
  retentionLastDay,
} from './privacy.js';
import { DATA_INVENTORY, INVENTORY_KEYS, INVENTORY_TEXTS, NOT_PERSONAL_FIELDS } from './privacy-inventory.js';

describe('saklama süreleri', () => {
  it('konaklama kaydı izleyen takvim yılından 5 yıl saklanır', () => {
    // 2020 içinde çıkan: 2021'den başlar, 31.12.2025'e kadar tutulur; 1.1.2026'da süresi dolmuştur.
    assert.equal(retentionLastDay('GUEST_CARD', 60, '2020-01-05'), '2025-12-31');
    assert.equal(retentionLastDay('GUEST_CARD', 60, '2020-12-31'), '2025-12-31');
    assert.equal(retentionCutoff('GUEST_CARD', 60, '2025-12-31'), '2020-01-01');
    assert.equal(retentionCutoff('GUEST_CARD', 60, '2026-01-01'), '2021-01-01');
  });

  it('son gün ile kesim günü aynı kuralı söyler', () => {
    for (const key of RETENTION_KEYS) {
      const months = RETENTION_RULES[key].months;
      for (const day of ['2020-02-29', '2021-08-31', '2022-12-31', '2023-01-01']) {
        const last = retentionLastDay(key, months, day);
        const next = new Date(Date.parse(`${last}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
        assert.ok(!(day < retentionCutoff(key, months, last)), `${key} ${day}: son gününde silinmemeli`);
        // Ay sonu kayması (31 Ağustos − 6 ay = 28 Şubat) süreyi uzatabilir, kısaltamaz.
        const slack = new Date(Date.parse(`${next}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);
        assert.ok(day < retentionCutoff(key, months, slack), `${key} ${day}: süre dolunca silinmeli`);
      }
    }
  });

  it('kayıtlı süre sınırlara çekilir, eksik olan varsayılanla dolar', () => {
    const result = resolveRetention({ GUEST_CARD: 12, MESSAGES: 6, ORDERS: 9999, CHANNEL: 'x' });
    assert.equal(result.GUEST_CARD, 60);
    assert.equal(result.MESSAGES, 6);
    assert.equal(result.ORDERS, 120);
    assert.equal(result.CHANNEL, 24);
    assert.deepEqual(Object.keys(result), [...RETENTION_KEYS]);
  });

  it('yasal sürenin altı kaydedilemez', () => {
    const retention = resolveRetention({});
    assert.ok(privacyPolicySchema.safeParse({ autoErase: true, retention, expectedUpdatedAt: null }).success);
    const short = privacyPolicySchema.safeParse({ autoErase: true, retention: { ...retention, GUEST_CARD: 36 }, expectedUpdatedAt: null });
    assert.equal(short.success, false);
    assert.match(short.error.issues[0].message, /60 ay/);
  });

  it('varsayılan süre sınırların içinde', () => {
    for (const [key, rule] of Object.entries(RETENTION_RULES)) assert.ok(rule.min <= rule.months && rule.months <= rule.max, key);
  });
});

describe('başvuru', () => {
  it('cevap süresi 30 gün', () => {
    assert.equal(privacyDueOn('2026-12-24'), '2027-01-23');
    assert.equal(privacyDaysLeft('2027-01-23', '2026-12-24'), 30);
    assert.equal(privacyDaysLeft('2026-12-20', '2026-12-24'), -4);
  });

  it('telefonla başvuru kaydedilemez; portal başvurusunu personel açamaz', () => {
    const input = { kind: 'ERASE', name: 'Ayşe Yılmaz', contact: 'ayse@example.com', message: 'Verilerimi silin', receivedOn: '2026-12-24' };
    assert.ok(privacyRequestCreateSchema.safeParse({ ...input, channel: 'EMAIL' }).success);
    assert.equal(privacyRequestCreateSchema.safeParse({ ...input, channel: 'EMAIL', contact: 'Atatürk Cad. 5' }).success, false, 'e-postayla gelenin adresi e-postadır');
    assert.equal(privacyRequestCreateSchema.safeParse({ ...input, channel: 'PHONE' }).success, false);
    assert.equal(privacyRequestCreateSchema.safeParse({ ...input, channel: 'PORTAL' }).success, false);
  });

  it('gerekçesiz cevap verilemez', () => {
    assert.equal(privacyRequestAnswerSchema.safeParse({ outcome: 'REJECTED', answer: '  ' }).success, false);
  });
});

describe('veri envanteri', () => {
  it('her satır ya ayarlanan ya sabit bir süreye bağlı', () => {
    for (const row of DATA_INVENTORY) {
      assert.notEqual(Boolean(row.rule), Boolean(row.fixed), row.key);
      if (row.rule) assert.ok(RETENTION_RULES[row.rule], row.key);
    }
    assert.equal(new Set(INVENTORY_KEYS).size, INVENTORY_KEYS.length);
  });

  it('ayarlanan her sürenin envanterde karşılığı var', () => {
    const used = new Set(DATA_INVENTORY.map((row) => row.rule).filter(Boolean));
    assert.deepEqual(RETENTION_KEYS.filter((key) => !used.has(key)), []);
  });

  it('iki dilde de açıklaması var', () => {
    for (const language of ['tr', 'en']) {
      assert.deepEqual(Object.keys(INVENTORY_TEXTS[language]).sort(), [...INVENTORY_KEYS].sort());
      for (const [key, value] of Object.entries(INVENTORY_TEXTS[language])) assert.deepEqual(Object.keys(value), ['title', 'data', 'purpose', 'basis'], key);
    }
  });

  it('kişisel sayılmayan tablo envanterde de geçmez', () => {
    const listed = new Set(DATA_INVENTORY.flatMap((row) => Object.keys(row.sources)));
    assert.deepEqual(Object.keys(NOT_PERSONAL_FIELDS).filter((model) => listed.has(model)), []);
  });
});
