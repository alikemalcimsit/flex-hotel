import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EXPORT_KINDS, PERMISSION_CHANGES, SECURITY_EVENT_NAMES, SUPPORT_ACCESS_STATES } from '@hotelos/hotel-contracts';
import { DICTIONARIES } from '../i18n/dictionaries.js';
import { translate } from '../i18n/translate.js';
import { describeSecurityEvent } from './securityEvents.js';

/** Her olay adının üretebileceği bütün ayrıntılar. */
const DETAILS = {
  'security.login.succeeded': [{ twoFactor: true }, { twoFactor: false }, { twoFactor: false, method: 'PASSWORD' }, { twoFactor: true, method: 'GOOGLE' }, { twoFactor: false, method: 'PASSKEY' }],
  'security.login.failed': [
    { step: 'PASSWORD', failures: 2, locked: false },
    { step: 'TWO_FACTOR', failures: 2, locked: false },
    { step: 'SSO', failures: 1, locked: false },
    { step: 'PASSWORD', failures: 5, locked: true },
  ],
  'security.session.revoked': ['USER', 'ADMIN', 'PASSWORD_CHANGED', 'DEACTIVATED', 'TWO_FACTOR_RESET', 'TOKEN_REUSE'].map((reason) => ({ reason, sessions: 2 })),
  'security.password.reset': [{ step: 'REQUESTED' }, { step: 'COMPLETED' }],
  'security.two_factor.changed': ['ENABLED', 'REPLACED', 'DISABLED', 'RESET', 'CODES_REGENERATED', 'RECOVERY_CODE_USED'].map((change) => ({ change })),
  'security.passkey.changed': [{ change: 'ADDED', device: 'Safari · iPhone' }, { change: 'REMOVED', device: null }],
  'security.policy.updated': [{ twoFactorRoles: ['ADMIN', 'MANAGER'] }, { twoFactorRoles: [] }],
  'security.sso.updated': [{ providers: ['GOOGLE', 'MICROSOFT'], trusted: true }, { providers: ['GOOGLE'], trusted: false }, { providers: [], trusted: false }],
  'security.permission.changed': PERMISSION_CHANGES.map((change) => ({ change, role: 'MANAGER', previousRole: 'FRONT_DESK' })),
  'security.data.exported': EXPORT_KINDS.flatMap((kind) => [{ kind, offHours: false }, { kind, offHours: true }]),
  'security.data.bulk_read': [{ guests: 600, windowMinutes: 60, offHours: true }],
  'security.access.requested': [{ supportName: 'Ekip' }],
  'security.access.granted': [{ supportName: 'Ekip' }],
  'security.access.closed': [
    { supportName: 'Ekip', outcome: 'DENIED', by: 'HOTEL' },
    { supportName: 'Ekip', outcome: 'CANCELLED', by: 'SUPPORT' },
    { supportName: 'Ekip', outcome: 'ENDED', by: 'HOTEL' },
    { supportName: 'Ekip', outcome: 'ENDED', by: 'SUPPORT' },
  ],
};

describe('güvenlik olayı cümlesi', () => {
  it('her olayın her hali iki dilde de tam cümle olur', () => {
    assert.deepEqual(Object.keys(DETAILS).sort(), [...SECURITY_EVENT_NAMES].sort(), 'yeni olay buraya da yazılmalı');
    for (const locale of ['tr', 'en']) {
      const missing = [];
      const t = (key, ...rest) => {
        if (!(key in DICTIONARIES[locale])) missing.push(key);
        return translate(locale, key, ...rest);
      };
      for (const [name, details] of Object.entries(DETAILS)) {
        for (const detail of details) {
          const { title } = describeSecurityEvent(t, { name, person: { name: 'Ayşe' }, actor: 'a@b.c', actorName: 'Can', detail });
          assert.doesNotMatch(title, /[{}]|undefined|null|settings\./, `${locale} ${name} ${JSON.stringify(detail)}`);
        }
      }
      for (const state of SUPPORT_ACCESS_STATES) t(`settings.support.state.${state}`);
      assert.deepEqual(missing, [], locale);
    }
  });

  it('silinmiş kişi ve adsız yapan boş kalmaz', () => {
    const t = (key, ...rest) => translate('tr', key, ...rest);
    const { title } = describeSecurityEvent(t, { name: 'security.permission.changed', person: null, actor: 'system', actorName: null, detail: { change: 'DEACTIVATED', role: null, previousRole: null } });
    assert.equal(title, 'Silinmiş kullanıcı: hesabı kapatıldı, kapatan system');
  });
});
