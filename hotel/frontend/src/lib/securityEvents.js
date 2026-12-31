import { ROLE_LABELS, SSO_PROVIDER_LABELS } from '@hotelos/hotel-contracts';

/** Girişin cümlesi: kurumsal hesap, yüz / parmak izi, telefondaki kod ya da yalnız şifre. */
const loginKey = (detail) => (SSO_PROVIDER_LABELS[detail.method] ? 'loginSso' : detail.method === 'PASSKEY' ? 'loginPasskey' : detail.twoFactor ? 'loginTwoFactor' : 'login');
const FAILED_KEYS = Object.freeze({ PASSWORD: 'loginFailed', TWO_FACTOR: 'loginFailedCode', SSO: 'loginFailedSso' });

/**
 * Güvenlik olayını okunur cümleye çevirir (modül 71; saf, testte de yüklenir).
 *
 * @param {(key: string, vars?: any) => string} t
 * @param {{ name: string, person: { name: string } | null, actor: string, actorName: string | null, detail: Record<string, any> }} event
 * @returns {{ title: string, icon: string, tone: 'neutral' | 'warning' | 'danger' }}
 */
export function describeSecurityEvent(t, { name, person, actor, actorName, detail }) {
  const who = person?.name ?? t('settings.events.unknownPerson');
  const by = actorName ?? actor;
  const role = (value) => (value ? t(`layout.role.${value}`, ROLE_LABELS[value] ?? value) : '');
  const text = (key, vars = {}) => t(`settings.events.${key}`, { who, by, ...vars });

  switch (name) {
    case 'security.login.succeeded':
      return { title: text(loginKey(detail), { provider: SSO_PROVIDER_LABELS[detail.method] }), icon: 'check', tone: 'neutral' };
    case 'security.login.failed':
      return { title: text(detail.locked ? 'loginLocked' : (FAILED_KEYS[detail.step] ?? 'loginFailed'), { count: detail.failures }), icon: 'alertTriangle', tone: detail.locked ? 'danger' : 'warning' };
    case 'security.session.revoked':
      return { title: text(`revoked.${detail.reason}`, { count: detail.sessions }), icon: 'logout', tone: detail.reason === 'TOKEN_REUSE' ? 'danger' : 'neutral' };
    case 'security.password.reset':
      return { title: text(`passwordReset.${detail.step}`), icon: 'key', tone: 'neutral' };
    case 'security.two_factor.changed':
      return { title: text(`twoFactor.${detail.change}`), icon: 'phone', tone: ['DISABLED', 'RESET', 'RECOVERY_CODE_USED'].includes(detail.change) ? 'warning' : 'neutral' };
    case 'security.passkey.changed':
      return { title: text(`passkey.${detail.change}`, { device: detail.device ?? t('auth.sessions.unknownDevice') }), icon: 'phone', tone: 'neutral' };
    case 'security.policy.updated':
      return { title: text('policy', { roles: detail.twoFactorRoles.map(role).join(', ') || t('settings.events.noRole') }), icon: 'sliders', tone: 'neutral' };
    case 'security.sso.updated':
      return {
        title: text(detail.providers.length === 0 ? 'ssoOff' : detail.trusted ? 'ssoTrusted' : 'sso', { providers: detail.providers.map((provider) => SSO_PROVIDER_LABELS[provider]).join(', ') }),
        icon: 'key',
        tone: 'warning',
      };
    case 'security.permission.changed':
      return { title: text(`permission.${detail.change}`, { role: role(detail.role), previousRole: role(detail.previousRole) }), icon: 'users', tone: 'warning' };
    case 'security.data.exported':
      return { title: text(detail.offHours ? 'exportedOffHours' : 'exported', { file: t(`settings.events.export.${detail.kind}`) }), icon: 'download', tone: detail.offHours ? 'danger' : 'neutral' };
    case 'security.data.bulk_read':
      return { title: text('bulkRead', { count: detail.guests }), icon: 'users', tone: 'danger' };
    case 'security.access.requested':
      return { title: text('access.requested', { name: detail.supportName }), icon: 'eye', tone: 'warning' };
    case 'security.access.granted':
      return { title: text('access.granted', { name: detail.supportName }), icon: 'eye', tone: 'warning' };
    case 'security.access.closed':
      return { title: text(`access.${detail.outcome === 'ENDED' ? `ENDED_${detail.by}` : detail.outcome}`, { name: detail.supportName }), icon: 'eye', tone: 'neutral' };
    default:
      return { title: name, icon: 'info', tone: 'neutral' };
  }
}
