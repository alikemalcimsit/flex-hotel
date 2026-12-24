import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PERMISSION_VALUES, SUPPORT_PERMISSIONS, navOwner } from '@hotelos/hotel-contracts';
import { hasModuleKey } from '../lib/licensedModules.js';
import { NAV_SECTIONS, childrenOf, findLocation, visibleSections } from './navigation.js';

/**
 * Menü tanımı: her madde ve alt sayfa bir yola sahip — gruplu madde (alt sayfaları olan) de yolunu bölümün kökü olarak
 * taşır (kenar menü açık / etkin durumunu ve anahtarı ondan türetir; yoksa menü çizilemez).
 */

describe('menü', () => {
  it('her madde ve alt sayfanın yolu var; aynı bölümde yol tekrarlanmaz', () => {
    for (const section of NAV_SECTIONS) {
      const paths = section.items.map((item) => item.to);
      assert.ok(paths.every(Boolean), `${section.title}: yolu olmayan madde`);
      assert.equal(new Set(paths).size, paths.length, `${section.title}: aynı yol iki kez`);
      for (const item of section.items) assert.ok((item.children ?? []).every((child) => child.to), `${item.label}: yolu olmayan alt sayfa`);
    }
  });
});

describe('menü ve lisans (modül 72)', () => {
  const walk = () =>
    NAV_SECTIONS.flatMap((section) => section.items.flatMap((item) => [item, ...(item.children ?? [])]));

  it('her menü maddesi ve alt sayfası TAM BİR modüle ait (kataloğa yazılmamış menü yok)', () => {
    const orphans = walk()
      .filter((entry) => !navOwner(entry.to))
      .map((entry) => entry.to);
    assert.deepEqual(orphans, [], `Sahibi olmayan menü yolları (hotel/contracts/modules.js navPaths): ${orphans.join(', ')}`);
  });

  it('lisanssız modülün maddesi ve sekmesi gizlenir; çekirdek her zaman görünür', () => {
    const everything = [...new Set(walk().map((entry) => navOwner(entry.to)))];
    const withoutPos = everything.filter((key) => key !== 'pos');
    const paths = (modules) => visibleSections('ADMIN', PERMISSION_VALUES, 'HOTEL', modules).flatMap((section) => section.items.map((item) => item.to));
    assert.ok(paths(everything).includes('/pos'));
    assert.ok(!paths(withoutPos).includes('/pos'));
    assert.ok(paths([]).includes('/rezervasyonlar'), 'çekirdek modül lisans listesi boş olsa da görünür');
    assert.ok(!paths([]).includes('/pos'));
  });

  it('lisans listesi bilinmiyorsa (null) hiçbir şey gizlenmez', () => {
    const all = visibleSections('ADMIN', PERMISSION_VALUES, 'HOTEL', null).flatMap((section) => section.items.map((item) => item.to));
    assert.ok(all.includes('/pos'));
    assert.ok(all.includes('/kasa'));
  });

  it('ayarlar sekmelerinde lisanssız modülün sekmesi (AI asistanı, dinamik fiyat) çıkmaz', () => {
    const tabs = (modules) => childrenOf('/ayarlar', undefined, undefined, modules).map((child) => child.to);
    assert.ok(tabs(null).includes('/ayarlar/ai'));
    assert.ok(!tabs([]).includes('/ayarlar/ai'));
    assert.ok(!tabs([]).includes('/ayarlar/dinamik-fiyat'));
    assert.ok(tabs([]).includes('/ayarlar/vergiler'));
  });

  it('hasModuleKey: bilinmeyen lisans hepsini açar, çekirdek hep açık', () => {
    assert.equal(hasModuleKey(null, 'pos'), true);
    assert.equal(hasModuleKey(['spa'], 'pos'), false);
    assert.equal(hasModuleKey(['spa'], 'spa'), true);
    assert.equal(hasModuleKey([], 'rooms'), true);
  });
});

describe('Paketim ve platform (modül 72)', () => {
  const walk = () => NAV_SECTIONS.flatMap((section) => section.items.flatMap((item) => [item, ...(item.children ?? [])]));

  it('Paketim yönetici için Ayarlar sekmesi, müdür ve muhasebe için kendi maddesi; hep çekirdek (lisanssız gizlenmez)', () => {
    const paths = (role, modules) => visibleSections(role, PERMISSION_VALUES, 'HOTEL', modules).flatMap((section) => section.items.flatMap((item) => [item.to, ...(item.children ?? []).map((child) => child.to)]));
    assert.ok(paths('ADMIN', []).includes('/ayarlar/paketim'));
    assert.ok(childrenOf('/ayarlar', 'ADMIN', PERMISSION_VALUES, []).some((child) => child.to === '/ayarlar/paketim'));
    assert.ok(visibleSections('MANAGER', PERMISSION_VALUES, 'HOTEL', []).some((section) => section.items.some((item) => item.to === '/ayarlar/paketim')), 'müdür menüde görür');
    assert.ok(visibleSections('ACCOUNTING', PERMISSION_VALUES, 'HOTEL', []).some((section) => section.items.some((item) => item.to === '/ayarlar/paketim')));
    assert.equal(navOwner('/ayarlar/paketim'), 'settings');
    assert.equal(hasModuleKey([], navOwner('/ayarlar/paketim')), true);
  });

  it('ayar görüntüleme izni olmayan rol Paketim\'i menüde görmez; yönetici maddeyi iki kez görmez', () => {
    const noPermission = visibleSections('MANAGER', [], 'HOTEL', null).flatMap((section) => section.items.map((item) => item.to));
    assert.ok(!noPermission.includes('/ayarlar/paketim'));
    const adminTopLevel = visibleSections('ADMIN', PERMISSION_VALUES, 'HOTEL', null).flatMap((section) => section.items.map((item) => item.to));
    assert.ok(!adminTopLevel.includes('/ayarlar/paketim'));
  });

  it('platform sayfaları otel menüsünde YOK (ayrı yönlendirme dalı)', () => {
    assert.deepEqual(walk().filter((entry) => entry.to.startsWith('/platform')).map((entry) => entry.to), []);
  });
});


describe('destek oturumunun menüsü (modül 71)', () => {
  it('personelin iş listesi görünmez, öteki sayfalar aynı kalır', () => {
    const paths = (options) => visibleSections('ADMIN', SUPPORT_PERMISSIONS, 'HOTEL', null, options).flatMap((section) => section.items.map((item) => item.to));
    assert.ok(paths().includes('/gorevler'));
    assert.deepEqual(paths({ isSupport: true }), paths().filter((path) => path !== '/gorevler'));
  });
});

describe('findLocation — konum satırı', () => {
  it('iç içe yollarda en özel madde seçilir (/ik/benim → İzinlerim, /ik/izinler → İK › İzinler)', () => {
    assert.equal(findLocation('/ik/benim').item.label, 'İzinlerim');
    const leaves = findLocation('/ik/izinler');
    assert.deepEqual([leaves.item.label, leaves.child?.label], ['İK', 'İzinler']);
    assert.equal(findLocation('/').item.label, 'Panel');
    assert.equal(findLocation('/olmayan-sayfa'), null);
  });
});
