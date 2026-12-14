import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CORE_MODULE_KEYS,
  MODULE_CATALOG,
  MODULE_KEYS,
  dependentsOf,
  effectiveModules,
  isLicenseExempt,
  missingDependencies,
  moduleClosure,
  navOwner,
  routeOwner,
  subscriberOwner,
  validateLicenseModules,
} from './modules.js';
import { PERMISSION_GROUPS } from './permissions.js';

/**
 * Modül kataloğu kapsama testleri: yeni bir izin grubu / modül / menü yolu eklenip kataloğa yazılmazsa lisans kapısı o
 * özelliği sessizce herkese açık bırakır. Bu testler unutmayı kırar.
 */

const ownersOf = (collect) => {
  const map = new Map();
  for (const module of MODULE_CATALOG) {
    for (const item of collect(module)) map.set(item, [...(map.get(item) ?? []), module.key]);
  }
  return map;
};

describe('modül kataloğu bütünlüğü', () => {
  it('anahtarlar tekil ve kebab-case; numaralar 1–68 aralığında tekil kapsanır', () => {
    assert.equal(new Set(MODULE_KEYS).size, MODULE_KEYS.length);
    for (const key of MODULE_KEYS) assert.match(key, /^[a-z]+(-[a-z]+)*$/);
    const covered = MODULE_CATALOG.flatMap((module) => [module.number, ...module.includes]);
    assert.equal(new Set(covered).size, covered.length, 'bir numara iki modülde');
    for (let number = 1; number <= 68; number += 1) assert.ok(covered.includes(number), `modül ${number} katalogda yok`);
  });

  it('her modülün adı (TR + EN) ve açıklaması var', () => {
    for (const module of MODULE_CATALOG) {
      assert.ok(module.name && module.nameEn && module.description, module.key);
    }
  });

  it('bağımlılıklar katalogda var, kendine bağlı değil, döngü yok, çekirdek modül çekirdek olmayana bağlı değil', () => {
    for (const module of MODULE_CATALOG) {
      for (const dependency of module.dependsOn) {
        assert.ok(MODULE_KEYS.includes(dependency), `${module.key} → ${dependency} bilinmiyor`);
        assert.notEqual(dependency, module.key);
        if (module.core) assert.ok(MODULE_CATALOG.find((m) => m.key === dependency).core, `${module.key} çekirdek ama ${dependency} değil`);
      }
      assert.ok(!moduleClosure(module.dependsOn).includes(module.key), `${module.key} döngüde`);
    }
  });

  it('her izin grubu TAM BİR modüle ait', () => {
    const owners = ownersOf((module) => module.permissionGroups);
    for (const group of PERMISSION_GROUPS) {
      assert.equal(owners.get(group.key)?.length, 1, `izin grubu "${group.key}" ${owners.get(group.key)?.length ?? 0} modülde`);
    }
    for (const key of owners.keys()) assert.ok(PERMISSION_GROUPS.some((group) => group.key === key), `bilinmeyen izin grubu ${key}`);
  });

  it('uç önekleri, menü yolları, aktörler ve dinleyiciler iki modülde birden yazılmamış', () => {
    for (const [label, collect] of [
      ['uç öneki', (m) => [...m.routePrefixes, ...m.publicPrefixes, ...m.ungatedPrefixes]],
      ['menü yolu', (m) => m.navPaths],
      ['aktör', (m) => m.actors],
      ['dinleyici', (m) => m.subscribers],
    ]) {
      for (const [item, keys] of ownersOf(collect)) assert.equal(keys.length, 1, `${label} "${item}" birden çok modülde: ${keys}`);
    }
  });

  it('dikey türü olan modül çekirdek değil', () => {
    for (const module of MODULE_CATALOG.filter((m) => m.vertical)) assert.equal(module.core, false);
  });

  it('çekirdek listesi beklenen (silinemez) modülleri içerir', () => {
    for (const key of ['settings', 'access', 'rooms', 'reservations', 'front-desk', 'folios', 'notifications', 'approvals', 'activity', 'actors']) {
      assert.ok(CORE_MODULE_KEYS.includes(key), key);
    }
  });
});

describe('uç ve menü sahipliği', () => {
  it('en uzun önek kazanır', () => {
    assert.equal(routeOwner('/pricing/rate-plans').module, 'settings');
    assert.equal(routeOwner('/pricing/suggestions/:id').module, 'dynamic-pricing');
    assert.equal(routeOwner('/public/portal/:token/spa/availability').module, 'spa');
    assert.equal(routeOwner('/public/portal/:token').module, 'guest-portal');
    assert.equal(routeOwner('/v1/dorm/students').module, 'dormitory');
    assert.equal(routeOwner('/v1/guests').module, 'integrations');
    assert.equal(routeOwner('/pos/checks').kind, 'staff');
    assert.equal(routeOwner('/public/menu/:hotelCode').kind, 'public');
    assert.equal(routeOwner('/device-bridge/poll').kind, 'ungated');
  });

  it('önek segment bazında eşleşir ("/posx" pos değildir)', () => {
    assert.equal(routeOwner('/posx'), null);
    assert.equal(routeOwner('/unknown'), null);
  });

  it('kimlik, sağlık, lisans ve platform muaf', () => {
    for (const url of ['/health', '/auth/login', '/license/me', '/platform/packages', '/*']) assert.ok(isLicenseExempt(url), url);
    assert.equal(isLicenseExempt('/pos'), false);
  });

  it('menü yolu en uzun öneke göre; kök yalnız tam eşleşir', () => {
    assert.equal(navOwner('/'), 'dashboard');
    assert.equal(navOwner('/ayarlar/ai'), 'conversational-booking');
    assert.equal(navOwner('/ayarlar/vergiler'), 'settings');
    assert.equal(navOwner('/butce/plan'), 'budget');
    assert.equal(navOwner('/on-buro/online-check-in'), 'guest-portal');
    assert.equal(navOwner('/on-buro/gelecekler'), 'front-desk');
    assert.equal(navOwner('/yok'), null);
  });

  it('aktör ve dinleyici sahipliği', () => {
    assert.equal(subscriberOwner('fnb-worker'), 'pos');
    assert.equal(subscriberOwner('devices:check-in'), 'devices');
    assert.equal(subscriberOwner('webhook-outbox'), 'integrations');
    assert.equal(subscriberOwner('settings-cache'), null);
  });
});

describe('modül kümesi yardımcıları', () => {
  it('moduleClosure bağımlılıkları (dolaylı dahil) katalog sırasında toplar', () => {
    assert.deepEqual(moduleClosure(['ledger']), ['accounting', 'ledger']);
    assert.deepEqual(moduleClosure(['unknown']), []);
    assert.deepEqual(moduleClosure(['booking-engine']), ['messaging', 'conversational-booking', 'booking-engine']);
  });

  it('missingDependencies eksik bağımlılığı bildirir', () => {
    assert.deepEqual(missingDependencies(['hr']), [{ module: 'hr', missing: ['personnel'] }]);
    assert.deepEqual(missingDependencies(['hr', 'personnel']), []);
  });

  it('dependentsOf dolaylı bağlıları verir', () => {
    assert.deepEqual(dependentsOf('accounting'), ['ledger', 'accounting-export']);
    assert.deepEqual(dependentsOf('messaging'), ['conversational-booking', 'booking-engine']);
    assert.deepEqual(dependentsOf('messaging', ['booking-engine']), ['booking-engine']);
    assert.deepEqual(dependentsOf('pos'), []);
  });

  it('effectiveModules: çekirdek her zaman var; çıkarılan çekirdek geri gelir; bilinmeyen yok sayılır', () => {
    const result = effectiveModules({ packageModules: ['pos', 'ghost'], extraModules: ['spa'], removedModules: ['pos', 'rooms'] });
    assert.ok(result.includes('rooms'));
    assert.ok(result.includes('spa'));
    assert.ok(!result.includes('pos'));
    assert.ok(!result.includes('ghost'));
    assert.deepEqual(effectiveModules(), [...CORE_MODULE_KEYS]);
  });

  it('effectiveModules katalog sırasında ve tekrarsız', () => {
    const result = effectiveModules({ packageModules: ['spa', 'spa', 'pos'], extraModules: ['pos'] });
    assert.equal(new Set(result).size, result.length);
    assert.deepEqual(result, MODULE_KEYS.filter((key) => result.includes(key)));
  });

  it('validateLicenseModules: bilinmeyen, çekirdek çıkarma ve eksik bağımlılık', () => {
    assert.deepEqual(validateLicenseModules({ packageModules: ['spa'] }), []);
    assert.equal(validateLicenseModules({ packageModules: ['ghost'] })[0].code, 'UNKNOWN_MODULE');
    assert.equal(validateLicenseModules({ removedModules: ['rooms'] })[0].code, 'CORE_REMOVAL');
    const missing = validateLicenseModules({ packageModules: ['ledger'] });
    assert.equal(missing[0].code, 'MISSING_DEPENDENCY');
    assert.deepEqual(missing[0].missing, ['accounting']);
    // başkasının bağımlılığını çıkarmak
    const removal = validateLicenseModules({ packageModules: ['messaging', 'conversational-booking'], removedModules: ['messaging'] });
    assert.equal(removal[0].code, 'MISSING_DEPENDENCY');
    assert.equal(removal[0].module, 'conversational-booking');
  });
});
