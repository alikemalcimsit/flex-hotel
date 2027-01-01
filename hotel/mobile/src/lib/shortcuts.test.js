import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ROLES, defaultPermissionsForRole } from '@hotelos/hotel-contracts';
import { visibleSections } from '../../../frontend/src/layout/navigation.js';
import { searchMenu, shortcutsFor } from './shortcuts.js';

describe('ana ekran kısayolları', () => {
  it('her rolün kendi menüsünden, tekrarsız altı kısayolu var', () => {
    for (const role of ROLES) {
      const sections = visibleSections(role, defaultPermissionsForRole(role), 'HOTEL', null);
      const paths = shortcutsFor(role, sections).map((item) => item.to);
      assert.equal(new Set(paths).size, paths.length, role);
      assert.ok(paths.length >= 4, `${role}: ${paths.join(', ')}`);
    }
  });
  it('kat görevlisinin ilk kısayolu kendi görevleri', () => {
    const sections = visibleSections('HOUSEKEEPING', defaultPermissionsForRole('HOUSEKEEPING'), 'HOTEL', null);
    assert.deepEqual(shortcutsFor('HOUSEKEEPING', sections).slice(0, 2).map((item) => item.to), ['/kat-hizmetleri/gorevlerim', '/kat-hizmetleri']);
  });
  it('menüsünde olmayan ekran kısayol olmaz', () => {
    const sections = [{ items: [{ to: '/kilavuz', label: 'Kılavuz', icon: 'bookOpen' }] }];
    assert.deepEqual(shortcutsFor('ADMIN', sections).map((item) => item.to), ['/kilavuz']);
  });
  it('arama alt sayfayı da bulur, büyük İ / ı fark etmez', () => {
    const sections = [{ items: [{ to: '/ayarlar', label: 'Ayarlar', icon: 'settings', children: [{ to: '/ayarlar/izin', label: 'İZİNLER' }] }] }];
    const t = (_, fallback) => fallback;
    assert.deepEqual(searchMenu(sections, 'izin', t).map(({ to, parent }) => [to, parent]), [['/ayarlar/izin', 'Ayarlar']]);
    assert.deepEqual(searchMenu(sections, '  ', t), []);
  });
});
