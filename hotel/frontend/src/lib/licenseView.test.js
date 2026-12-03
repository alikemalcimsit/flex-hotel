import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CORE_MODULE_KEYS, MODULE_KEYS, dependentsOf, getModule, isCoreModule } from '@hotelos/hotel-contracts';
import {
  MODULE_CATEGORIES,
  addWithDependencies,
  categoryOf,
  daysLeftView,
  dependencyKeys,
  effectiveOf,
  emptyToNull,
  gainedModules,
  groupModules,
  inCatalogOrder,
  isLicenseEndingSoon,
  licenseStateView,
  lostModules,
  moduleLabel,
  problemsByModule,
  removeWithDependents,
  saveImpact,
  toDateInput,
  uncategorizedModuleKeys,
} from './licenseView.js';

/** Bağımlılığı olan ilk seçmeli modül çifti (katalog değişse de test kırılmasın). */
const dependentPair = () => {
  for (const key of MODULE_KEYS) {
    const module = getModule(key);
    const dependency = module.dependsOn.find((candidate) => !isCoreModule(candidate));
    if (!module.core && dependency) return { key, dependency };
  }
  throw new Error('katalogda çekirdek olmayan bağımlılık yok');
};

describe('kategoriler ve gruplama', () => {
  it('her lisanslanabilir modülün kategorisi tanımlı; çekirdek "core"', () => {
    assert.deepEqual(uncategorizedModuleKeys(), [], 'lib/licenseView.js CATEGORY_OF listesine ekleyin');
    for (const key of CORE_MODULE_KEYS) assert.equal(categoryOf(key), 'core');
    for (const key of MODULE_KEYS) assert.ok(MODULE_CATEGORIES.includes(categoryOf(key)), key);
  });

  it('groupModules kategori sırasında, boş grup atlanarak gruplar', () => {
    const groups = groupModules(MODULE_KEYS.map((key) => ({ key })));
    assert.equal(groups[0].category, 'core');
    assert.equal(groups.flatMap((group) => group.modules).length, MODULE_KEYS.length);
    assert.deepEqual(groupModules([{ key: 'pos' }]).map((group) => group.category), ['fnb']);
    assert.deepEqual(groupModules([]), []);
  });
});

describe('durum görünümü', () => {
  it('efektif duruma göre sözlük anahtarı ve ton; bilinmeyen durum eski kayıt sayılır', () => {
    assert.deepEqual(licenseStateView({ state: 'TRIAL' }), { key: 'license.state.TRIAL', tone: 'warning' });
    assert.equal(licenseStateView({ state: 'EXPIRED' }).tone, 'danger');
    assert.equal(licenseStateView({ state: 'LEGACY' }).key, 'license.state.LEGACY');
    assert.equal(licenseStateView(null).key, 'license.state.LEGACY');
    assert.equal(licenseStateView({ state: 'WHAT' }).key, 'license.state.LEGACY');
  });

  it('kalan gün metni: süresiz → yok, bugün, biten', () => {
    assert.equal(daysLeftView({ endsAt: null, daysLeft: null }), null);
    assert.deepEqual(daysLeftView({ endsAt: 'x', daysLeft: 5, full: true }), { key: 'license.days.left', vars: { days: 5 } });
    assert.equal(daysLeftView({ endsAt: 'x', daysLeft: 0, full: true }).key, 'license.days.today');
    assert.deepEqual(daysLeftView({ endsAt: 'x', daysLeft: -3, full: false }), { key: 'license.days.ended', vars: { days: 3 } });
  });

  it('"bitiyor" uyarısı yalnız tam lisansta ve eşik içinde', () => {
    assert.equal(isLicenseEndingSoon({ full: true, daysLeft: 7 }), true);
    assert.equal(isLicenseEndingSoon({ full: true, daysLeft: 8 }), false);
    assert.equal(isLicenseEndingSoon({ full: false, daysLeft: 1 }), false);
    assert.equal(isLicenseEndingSoon({ full: true, daysLeft: null }), false);
  });

  it('modül adı: Türkçede name, diğer dillerde nameEn (yoksa name)', () => {
    const module = { name: 'Kat hizmetleri', nameEn: 'Housekeeping' };
    assert.equal(moduleLabel(module, 'tr'), 'Kat hizmetleri');
    assert.equal(moduleLabel(module, 'en'), 'Housekeeping');
    assert.equal(moduleLabel({ name: 'A' }, 'en'), 'A');
    assert.equal(moduleLabel(undefined, 'en', 'x'), 'x');
  });
});

describe('bağımlılık yardımcıları', () => {
  it('modülü işaretlemek bağımlılıklarını da ekler ve eklenenleri bildirir', () => {
    const { key, dependency } = dependentPair();
    const { next, added } = addWithDependencies([], key);
    assert.ok(next.includes(key) && next.includes(dependency));
    assert.ok(added.includes(dependency));
    assert.ok(!added.includes(key));
    assert.ok(next.every((candidate) => !isCoreModule(candidate)), 'çekirdek pakete yazılmaz');
  });

  it('zaten seçili bağımlılık "eklendi" sayılmaz', () => {
    const { key, dependency } = dependentPair();
    assert.deepEqual(addWithDependencies([dependency], key).added.filter((candidate) => candidate === dependency), []);
  });

  it('modülü kaldırmak ona dayananları da kaldırır', () => {
    const { key, dependency } = dependentPair();
    const { next, dependents } = removeWithDependents([dependency, key], dependency);
    assert.ok(dependents.includes(key));
    assert.ok(!next.includes(dependency) && !next.includes(key));
    assert.deepEqual(removeWithDependents([dependency, key], key).next, [dependency]);
  });

  it('dependencyKeys ve dependentsOf tutarlı', () => {
    const { key, dependency } = dependentPair();
    assert.ok(dependencyKeys(key).includes(dependency));
    assert.ok(dependentsOf(dependency).includes(key));
    assert.deepEqual(dependencyKeys('yok-boyle-modul'), []);
  });

  it('etkin küme = çekirdek + paket + ek − çıkarılan; çekirdek çıkarılamaz', () => {
    const result = effectiveOf({ packageModules: ['pos'], extraModules: ['spa'], removedModules: ['pos', 'rooms'] });
    assert.ok(result.includes('spa') && !result.includes('pos'));
    assert.ok(result.includes('rooms'));
    assert.deepEqual(inCatalogOrder(['spa', 'rooms', 'pos']), MODULE_KEYS.filter((key) => ['spa', 'rooms', 'pos'].includes(key)));
  });

  it('lostModules / gainedModules çekirdeği saymaz', () => {
    const before = effectiveOf({ packageModules: ['pos', 'spa'] });
    const after = effectiveOf({ packageModules: ['spa', 'loyalty'] });
    assert.deepEqual(lostModules(before, after), ['pos']);
    assert.deepEqual(gainedModules(before, after), ['loyalty']);
    assert.deepEqual(lostModules(before, []), ['pos', 'spa'].sort((a, b) => MODULE_KEYS.indexOf(a) - MODULE_KEYS.indexOf(b)));
  });
});

describe('kayıt etkisi (onay penceresi)', () => {
  const full = effectiveOf({ packageModules: ['pos', 'spa'] });

  it('askıya alma / iptal: otelin kaybedeceği her modül listelenir', () => {
    const result = saveImpact({ previousStatus: 'ACTIVE', nextStatus: 'SUSPENDED', previousEffective: full, nextEffective: full });
    assert.equal(result.required, true);
    assert.equal(result.reason, 'STATUS');
    assert.deepEqual(result.lost.sort(), ['pos', 'spa']);
    assert.equal(saveImpact({ previousStatus: 'TRIAL', nextStatus: 'CANCELLED', previousEffective: full, nextEffective: full }).reason, 'STATUS');
  });

  it('zaten askıdaki otel tekrar askıya alınırken onay yok', () => {
    assert.equal(saveImpact({ previousStatus: 'SUSPENDED', nextStatus: 'SUSPENDED', previousEffective: full, nextEffective: full, previousFull: false }).required, false);
    assert.equal(saveImpact({ previousStatus: 'ACTIVE', nextStatus: 'SUSPENDED', previousEffective: full, nextEffective: full, previousFull: false }).required, false);
  });

  it('etkin otelden modül çıkarmak onay ister, ekleme istemez', () => {
    const removed = saveImpact({ previousStatus: 'ACTIVE', nextStatus: 'ACTIVE', previousEffective: full, nextEffective: effectiveOf({ packageModules: ['spa'] }) });
    assert.deepEqual({ required: removed.required, reason: removed.reason, lost: removed.lost }, { required: true, reason: 'MODULES', lost: ['pos'] });
    const added = saveImpact({ previousStatus: 'ACTIVE', nextStatus: 'ACTIVE', previousEffective: full, nextEffective: effectiveOf({ packageModules: ['pos', 'spa', 'loyalty'] }) });
    assert.equal(added.required, false);
  });

  it('eski kayıt (abonelik yok) kısıtlanırken onay ister', () => {
    const everything = [...MODULE_KEYS];
    const result = saveImpact({ previousStatus: null, nextStatus: 'ACTIVE', previousEffective: everything, nextEffective: effectiveOf({ packageModules: ['pos'] }) });
    assert.equal(result.required, true);
    assert.ok(result.lost.length > 10);
    assert.equal(saveImpact({ previousStatus: null, nextStatus: 'ACTIVE', previousEffective: everything, nextEffective: everything }).required, false);
  });
});

describe('küçük biçim yardımcıları', () => {
  it('422 problems → modüle göre ilk mesaj', () => {
    const map = problemsByModule({ problems: [{ module: 'a', message: 'ilk' }, { module: 'a', message: 'ikinci' }, { module: 'b', code: 'X' }] });
    assert.deepEqual(map, { a: 'ilk', b: 'X' });
    assert.deepEqual(problemsByModule(undefined), {});
    assert.deepEqual(problemsByModule({ problems: 'x' }), {});
  });

  it('tarih ve boş metin dönüşümleri', () => {
    assert.equal(toDateInput('2027-01-31T23:59:59.999Z'), '2027-01-31');
    assert.equal(toDateInput(null), '');
    assert.equal(toDateInput('bozuk'), '');
    assert.equal(emptyToNull('  '), null);
    assert.equal(emptyToNull(' a '), 'a');
  });
});
