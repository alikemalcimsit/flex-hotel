import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EVENT_CATALOG } from '@hotelos/core';
import {
  OFF_HOURS,
  PERMISSIONS,
  SECURITY_EVENT_NAMES,
  SUPPORT_ACCESS_STATES,
  SUPPORT_HIDDEN_PERMISSIONS,
  SUPPORT_PERMISSIONS,
  isOffHours,
  supportAccessRequestSchema,
  supportAccessState,
} from './index.js';

const NOW = new Date('2026-12-24T12:00:00Z');
const at = (minutes) => new Date(NOW.getTime() + minutes * 60_000);

describe('destek erişiminin durumu', () => {
  const row = (status, extra = {}) => ({ status, requestExpiresAt: at(60), expiresAt: null, ...extra });

  it('bitiş anı durumu belirler; tam bitiş anında kapalıdır', () => {
    assert.equal(supportAccessState(row('REQUESTED'), NOW), 'PENDING');
    assert.equal(supportAccessState(row('REQUESTED', { requestExpiresAt: NOW }), NOW), 'TIMED_OUT');
    assert.equal(supportAccessState(row('APPROVED', { expiresAt: at(1).toISOString() }), NOW), 'ACTIVE');
    assert.equal(supportAccessState(row('APPROVED', { expiresAt: NOW }), NOW), 'EXPIRED');
    assert.equal(supportAccessState(row('APPROVED'), NOW), 'EXPIRED', 'bitişi olmayan onay açık sayılmaz');
    for (const status of ['DENIED', 'CANCELLED', 'ENDED']) {
      assert.equal(supportAccessState(row(status, { expiresAt: at(60) }), NOW), status);
      assert.ok(SUPPORT_ACCESS_STATES.includes(status));
    }
  });
});

describe('destek izinleri', () => {
  it('yalnız görüntüleme izinleri vardır; gizli alanlar yoktur', () => {
    assert.ok(SUPPORT_PERMISSIONS.length > 20);
    for (const permission of SUPPORT_PERMISSIONS) {
      assert.ok(permission.endsWith('.view') || permission === PERMISSIONS.POS_REPORT, permission);
      assert.ok(!SUPPORT_HIDDEN_PERMISSIONS.includes(permission), permission);
    }
    for (const permission of SUPPORT_HIDDEN_PERMISSIONS) assert.ok(permission, 'tanımsız izin gizli listede');
  });

  it('sebepsiz ya da tek kelimelik istek gönderilemez', () => {
    assert.equal(supportAccessRequestSchema.safeParse({ reason: '  bakalım  ' }).success, false);
    assert.equal(supportAccessRequestSchema.parse({ reason: '  Fatura toplamı tutmuyor  ' }).reason, 'Fatura toplamı tutmuyor');
  });
});

describe('güvenlik olayları', () => {
  it('katalogdaki her security.* olayı ekranda bir gruba girer', () => {
    const catalog = Object.keys(EVENT_CATALOG).filter((name) => name.startsWith('security.'));
    assert.deepEqual([...SECURITY_EVENT_NAMES].sort(), catalog.sort());
  });

  it('mesai dışı otelin kendi saatine göredir', () => {
    // 20:30 UTC = İstanbul'da 23:30, Londra'da 20:30.
    const evening = new Date('2026-12-24T20:30:00Z');
    assert.equal(isOffHours(evening, 'Europe/Istanbul'), true);
    assert.equal(isOffHours(evening, 'Europe/London'), false);
    assert.equal(isOffHours(new Date(`2026-12-24T${String(OFF_HOURS.end).padStart(2, '0')}:00:00Z`), 'UTC'), false);
    assert.equal(isOffHours(new Date('2026-12-24T06:59:00Z'), 'UTC'), true);
  });
});
