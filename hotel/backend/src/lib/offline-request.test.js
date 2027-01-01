import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { OFFLINE_ACTION } from '@hotelos/hotel-contracts';
import { buildApp } from '../app.js';

/** İnternetsiz yapılabilen işlerin listesi (modül 73): sözleşmeyle uçlar birebir aynı olmalı, para ucu hiç girmemeli. */
describe('internetsiz yapılabilen uçlar', () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {Array<{ method: string, url: string, required: { permissions: string[] } | null, offline: string }>} */ let routes;

  before(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    routes = app.registeredRoutes.filter((route) => route.offline);
  });
  after(() => app.close());

  it('sözleşmedeki her işin tek ucu var, listede olmayan iş yok', () => {
    assert.deepEqual(routes.map((route) => route.offline).sort(), Object.values(OFFLINE_ACTION).sort());
  });

  it('hepsi izin ister; hiçbiri para ucu değil', () => {
    const money = /payment|folio|invoice|cash|refund|ledger|accounting|pos|checkout|check-out|payroll|gateway|house-account/i;
    for (const route of routes) {
      assert.ok(route.required?.permissions.length, `${route.url} izin istemiyor`);
      assert.doesNotMatch(route.url, money);
      for (const permission of route.required?.permissions ?? []) assert.doesNotMatch(permission, money);
    }
  });
});
