import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CLINICAL_FIELDS, NOTE_FIELDS, openFields, sealFields } from './crypto.js';

const env = { SETTINGS_SECRET_KEY: Buffer.alloc(32, 9).toString('base64') };

describe('klinik veri şifreleme', () => {
  it('mühür düz metin içermez ve aynı alanlarla açılır', () => {
    const sealed = sealFields({ allergies: 'Penisilin', medications: 'Metformin 1000 mg', notes: '' }, CLINICAL_FIELDS, env);
    assert.ok(sealed.startsWith('v1:'));
    assert.ok(!sealed.includes('Penisilin') && !sealed.includes('allergies'));
    assert.deepEqual(openFields(sealed, CLINICAL_FIELDS, env), { bloodType: null, allergies: 'Penisilin', medications: 'Metformin 1000 mg', chronicConditions: null, notes: null });
  });

  it('aynı içerik her seferinde farklı mühür (rastgele IV); boş içerik mühürlenmez', () => {
    const a = sealFields({ diagnosis: 'K02.1 diş çürüğü' }, NOTE_FIELDS, env);
    const b = sealFields({ diagnosis: 'K02.1 diş çürüğü' }, NOTE_FIELDS, env);
    assert.notEqual(a, b);
    assert.equal(sealFields({ complaint: null }, NOTE_FIELDS, env), null);
    assert.deepEqual(openFields(null, NOTE_FIELDS, env), { complaint: null, findings: null, diagnosis: null, icdCode: null, treatment: null });
  });

  it('anahtar yoksa yazılamaz; yanlış anahtar açamaz', () => {
    assert.throws(() => sealFields({ notes: 'x' }, CLINICAL_FIELDS, {}), { code: 'SECRET_KEY_MISSING' });
    const sealed = sealFields({ notes: 'gizli' }, CLINICAL_FIELDS, env);
    assert.throws(() => openFields(sealed, CLINICAL_FIELDS, { SETTINGS_SECRET_KEY: Buffer.alloc(32, 1).toString('base64') }));
  });
});
