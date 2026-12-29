import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { EXPORT_KINDS, SUPPORT_HIDDEN_PERMISSIONS, SUPPORT_PERMISSIONS } from '@hotelos/hotel-contracts';
import { buildApp } from '../../app.js';
import { EXPORT_ROUTES } from './export-routes.js';
import { CLOSED_ROUTES, MASK, maskPersonal } from './support-gate.js';

/** Dosya döndüren uçların adı böyle biter. Resimler (menü, arıza fotoğrafı) ekranda gösterilir, indirme sayılmaz. */
const DOWNLOAD_NAME = /(\/export|\/pdf|\.pdf|\/file|\/archive|\/csv|\/xlsx|\/signature|\/files\/:[a-zA-Z]+|\/documents\/:[a-zA-Z]+)$/;

describe('destek oturumunun kapısı', () => {
  let routes;
  let app;
  before(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    routes = app.registeredRoutes.filter((route) => [route.method].flat().includes('GET')).map((route) => route.url);
  });
  after(() => app.close());

  it('kapalı uçların hepsi gerçekten kayıtlı (adı değişen uç sessizce açılmasın)', () => {
    const missing = [...CLOSED_ROUTES, ...EXPORT_ROUTES.keys()].filter((url) => !routes.includes(url));
    assert.deepEqual(missing, []);
  });

  it('dosya indiren her uç ya toplu veri ya kapalı uç listesinde', () => {
    const known = new Set([...CLOSED_ROUTES, ...EXPORT_ROUTES.keys()]);
    const forgotten = routes.filter((url) => DOWNLOAD_NAME.test(url) && !url.startsWith('/public') && !url.startsWith('/v1') && !known.has(url));
    assert.deepEqual(forgotten, [], `Listelenmemiş indirme uçları: ${forgotten.join(', ')}`);
  });

  it('her toplu dosyanın türü sözleşmede var', () => {
    for (const kind of EXPORT_ROUTES.values()) assert.ok(EXPORT_KINDS.includes(kind), kind);
  });

  it('gizli izinle açılan uçların hiçbirini destek izinleri açmaz', () => {
    // İzinlerden biri yetiyorsa ('any') destek, gizli alana öteki izinle girebilirdi. Yazan uçlar destek kapısında zaten kapalı.
    const open = app.registeredRoutes.filter(
      ({ method, required }) =>
        [method].flat().some((name) => ['GET', 'HEAD'].includes(name)) &&
        required?.mode === 'any' &&
        required.permissions.some((permission) => SUPPORT_HIDDEN_PERMISSIONS.includes(permission)) &&
        required.permissions.some((permission) => SUPPORT_PERMISSIONS.includes(permission)),
    );
    assert.deepEqual(open.map(({ method, url }) => `${method} ${url}`), []);
  });
});

describe('kişisel alanların maskelenmesi', () => {
  it('iç içe nesne ve dizilerde kimlik, IBAN, doğum bilgisi ve T.C. numarası kapanır; gerisi aynen kalır', () => {
    const at = new Date('2026-12-24T10:00:00Z');
    const masked = maskPersonal({
      success: true,
      data: { items: [{ firstName: 'Ada', idNumber: '10000000146', birthDate: '1990-01-01', nested: { iban: 'TR00', taxNumber: '1234567890' } }, { buyerTaxNumber: '10000000146', idNumber: null }], at },
    });
    assert.deepEqual(masked, {
      success: true,
      data: { items: [{ firstName: 'Ada', idNumber: MASK, birthDate: null, nested: { iban: MASK, taxNumber: '1234567890' } }, { buyerTaxNumber: MASK, idNumber: null }], at },
    });
  });
});
