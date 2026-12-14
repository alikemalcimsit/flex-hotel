import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { exportableEntries, reconcileEntries, targetCodeOf } from './rules.js';

const entry = (id, extra = {}) => ({ id, status: 'POSTED', reversalOfId: null, reversalId: null, ...extra });

describe('partiye giren fişler', () => {
  const ids = (rows) => rows.map((row) => row.id);

  it('aktarılmamış fişlerin hepsi gider', () => {
    const result = exportableEntries([entry('a'), entry('b')]);
    assert.deepEqual([ids(result.entries), ids(result.skipped)], [['a', 'b'], []]);
  });

  it('iptal edilen fiş ve ters fişi ikisi de aktarılmamışsa dosyaya girmez, "atlandı" olarak işlenir (birbirini götürür)', () => {
    const result = exportableEntries([entry('a', { status: 'VOIDED', reversalId: 'r' }), entry('r', { reversalOfId: 'a' }), entry('b')]);
    assert.deepEqual([ids(result.entries), ids(result.skipped)], [['b'], ['a', 'r']]);
  });

  it('iptal edilen fiş daha önce gittiyse yalnız ters fişi gider', () => {
    assert.deepEqual(ids(exportableEntries([entry('r', { reversalOfId: 'a' })]).entries), ['r']);
  });

  it('ters fiş kesim gününden sonraysa iptal edilen fiş gider (ters fişi sonraki partide)', () => {
    assert.deepEqual(ids(exportableEntries([entry('a', { status: 'VOIDED', reversalId: 'r' })]).entries), ['a']);
  });
});

describe('mutabakat', () => {
  it('borç = alacak = kaynak fişlerin toplamı', () => {
    const entries = [
      { total: '4581.43', lines: [{ debit: '4581.43', credit: '0' }, { debit: '0', credit: '4581.43' }] },
      { total: '100.10', lines: [{ debit: '100.10', credit: '0' }, { debit: '0', credit: '50.05' }, { debit: '0', credit: '50.05' }] },
    ];
    assert.deepEqual(reconcileEntries(entries), { ok: true, debit: '4681.53', credit: '4681.53', source: '4681.53' });
  });

  it('satırlar fiş toplamını tutmuyorsa başarısız', () => {
    const broken = [{ total: '100.00', lines: [{ debit: '100.00', credit: '0' }, { debit: '0', credit: '99.99' }] }];
    assert.equal(reconcileEntries(broken).ok, false);
  });
});

describe('hedef kod', () => {
  const accounts = new Map([['gl-120', '120.01.000']]);
  const ledgers = new Map([['cari-1', '120.01.005']]);

  it('cari eşlemesi önce, sonra hesap eşlemesi, yoksa kendi kodu', () => {
    assert.equal(targetCodeOf({ accountId: 'gl-120', accountCode: '120.01', ledgerAccountId: 'cari-1' }, accounts, ledgers), '120.01.005');
    assert.equal(targetCodeOf({ accountId: 'gl-120', accountCode: '120.01', ledgerAccountId: 'cari-2' }, accounts, ledgers), '120.01.000');
    assert.equal(targetCodeOf({ accountId: 'gl-600', accountCode: '600.01', ledgerAccountId: null }, accounts, ledgers), '600.01');
  });
});
