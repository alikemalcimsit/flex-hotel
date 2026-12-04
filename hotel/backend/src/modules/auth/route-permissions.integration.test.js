import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import { ROLES, defaultPermissionsForRole } from '@hotelos/hotel-contracts';

/**
 * Bütün izinli uçların yetki taraması: her uç × her rol. Rolün varsayılan izinleri ucun istediğini karşılamıyorsa
 * istek 403 almalı — gövde ya da yol ne olursa olsun (guard şema doğrulamasından ve handler'dan önce). Yeni bir uç
 * yanlış izinle (ya da izinsiz) yazılırsa burada görünür.
 */

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = TEST_DB ? false : 'TEST_DATABASE_URL tanımlı değil — entegrasyon testleri atlandı';
const PASSWORD = 'Tarama-Parola-2026';
const ZERO_UUID = '00000000-0000-4000-8000-000000000000';

/** @param {{ mode: 'all' | 'any', permissions: string[] }} required @param {readonly string[]} granted */
const allows = (required, granted) =>
  required.mode === 'any' ? required.permissions.some((permission) => granted.includes(permission)) : required.permissions.every((permission) => granted.includes(permission));

describe('uç × rol yetki taraması (entegrasyon)', { skip }, () => {
  /** @type {import('fastify').FastifyInstance} */ let app;
  /** @type {any} */ let db;
  const tokens = new Map();

  before(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_RATE_LIMIT_MAX = '10000';
    const { resetDatabase } = await import('../../test-support/reset-database.js');
    db = (await import('../../db.js')).prismaUnfiltered;
    const { buildApp } = await import('../../app.js');
    app = await buildApp({ logger: false, rateLimitMax: 1_000_000 });
    await app.ready();

    await resetDatabase(db);
    const hotel = await db.hotel.create({ data: { name: 'Tarama Otel', code: `T-${randomUUID().slice(0, 8)}` } });
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    const roles = ROLES.filter((role) => role !== 'ADMIN');
    await db.user.createMany({ data: roles.map((role) => ({ hotelId: hotel.id, email: `${role.toLowerCase()}@tarama.local`, name: role, role, passwordHash })) });
    for (const role of roles) {
      const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: `${role.toLowerCase()}@tarama.local`, password: PASSWORD } });
      assert.equal(response.statusCode, 200, response.body);
      tokens.set(role, response.json().data.accessToken);
    }
  });

  after(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  it('yetkisiz rol her izinli uçta 403 alır', async () => {
    const guarded = app.registeredRoutes.filter((route) => route.required);
    assert.ok(guarded.length > 900, `izinli uç sayısı beklenenden az: ${guarded.length}`);
    const leaks = [];
    let checked = 0;
    for (const [role, token] of tokens) {
      const granted = defaultPermissionsForRole(role);
      for (const route of guarded) {
        if (allows(route.required, granted)) continue;
        for (const method of [route.method].flat().filter((value) => value !== 'HEAD' && value !== 'OPTIONS')) {
          const response = await app.inject({
            method,
            url: route.url.replace(/:[A-Za-z]+/g, ZERO_UUID),
            payload: method === 'GET' || method === 'DELETE' ? undefined : {},
            headers: { authorization: `Bearer ${token}` },
          });
          checked += 1;
          if (response.statusCode !== 403) leaks.push(`${role} ${method} ${route.url} → ${response.statusCode} (${route.required.permissions.join(route.required.mode === 'any' ? ' | ' : ' + ')})`);
        }
      }
    }
    assert.ok(checked > 1000, `denenen istek az: ${checked}`);
    assert.deepEqual(leaks, []);
  });
});
