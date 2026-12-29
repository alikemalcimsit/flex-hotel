import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_MIN_PASSWORD_LENGTH, MAX_TWO_FACTOR_GRACE_DAYS, MIN_PASSWORD_LENGTH, ROLES, ROLE_LABELS, graceDaysLeft, securityPolicySchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Card, Checkbox, Input } from '@hotelos/ui';
import { FormActions } from '../../components/FormActions.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { countText, securityKeys } from '../../lib/security.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { SsoCard } from './SsoCard.jsx';
import { SupportAccessCard } from './SupportAccessCard.jsx';

const formOf = (policy) => ({
  twoFactorRoles: policy.twoFactorRoles,
  twoFactorGraceDays: String(policy.twoFactorGraceDays),
  minPasswordLength: String(policy.minPasswordLength),
  exportApproval: policy.exportApproval,
});

/** Ayarlar › Güvenlik (modül 71): iki adımlı giriş kimlere zorunlu, kimler henüz kurmadı, en kısa şifre, dosya indirme onayı. */
export function SecurityTab() {
  const t = useT();
  const queryClient = useQueryClient();
  const canManage = useCan()(PERMISSIONS.USERS_MANAGE);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const query = useQuery({ queryKey: securityKeys.policy, queryFn: () => api('/security/policy') });
  const overview = query.data;

  useEffect(() => {
    if (!overview) return;
    setForm(formOf(overview.policy));
    setErrors({});
  }, [overview]);

  const save = useMutation({
    mutationFn: (values) => apiPut('/security/policy', values),
    onSuccess: (updated) => {
      queryClient.setQueryData(securityKeys.policy, updated);
      toastSuccess(t('settings.security.saved'));
    },
    onError: (error) => {
      toastError(error.message);
      if (Object.keys(error.fields ?? {}).length > 0) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: securityKeys.policy });
    },
  });

  if (!overview || !form) return <QueryFallback query={query} errorTitle={t('settings.security.loadFailed')} />;
  const { policy, exempt, people, enabled, pending, pendingTotal } = overview;
  const roleLabel = (role) => t(`layout.role.${role}`, ROLE_LABELS[role]);

  const toggleRole = (role) => (event) => {
    const { checked } = event.target;
    setForm((current) => ({ ...current, twoFactorRoles: checked ? [...current.twoFactorRoles, role] : current.twoFactorRoles.filter((item) => item !== role) }));
  };
  const setField = (key) => (event) => {
    const { type, value, checked } = event.target;
    setForm((current) => ({ ...current, [key]: type === 'checkbox' ? checked : value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(securityPolicySchema, { ...form, expectedUpdatedAt: policy.updatedAt });
    setErrors(result.ok ? {} : result.errors);
    if (result.ok) save.mutate(result.data);
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      {exempt && (
        <Alert tone="warning" title={t(`settings.security.exempt.${exempt}.title`)}>
          {t(`settings.security.exempt.${exempt}.text`)}
        </Alert>
      )}

      {/* En üstte: onay bekleyen istek ve açık erişim ilk görülen şey olsun (üst şerit ve zil buraya getirir). */}
      <SupportAccessCard />

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <Card title={t('settings.security.twoFactorTitle')} description={t('settings.security.twoFactorDescription')}>
          <fieldset disabled={!canManage}>
            <legend className="mb-3 text-sm font-bold text-ink">{t('settings.security.roles')}</legend>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {ROLES.map((role) => (
                <Checkbox key={role} name={`role-${role}`} label={roleLabel(role)} checked={form.twoFactorRoles.includes(role)} onChange={toggleRole(role)} />
              ))}
            </div>
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <Input
                label={t('settings.security.graceDays')}
                name="twoFactorGraceDays"
                type="number"
                min="0"
                max={MAX_TWO_FACTOR_GRACE_DAYS}
                value={form.twoFactorGraceDays}
                onChange={setField('twoFactorGraceDays')}
                error={errors.twoFactorGraceDays}
              />
            </div>
          </fieldset>
          <Alert tone="info" className="mt-5">
            {t('settings.security.graceHint')}
          </Alert>
        </Card>

        <Card title={t('settings.security.passwordTitle')} description={t('settings.security.passwordDescription')}>
          <fieldset disabled={!canManage} className="grid gap-5 sm:grid-cols-2">
            <Input
              label={t('settings.security.minPassword')}
              name="minPasswordLength"
              type="number"
              min={MIN_PASSWORD_LENGTH}
              max={MAX_MIN_PASSWORD_LENGTH}
              value={form.minPasswordLength}
              onChange={setField('minPasswordLength')}
              error={errors.minPasswordLength}
            />
          </fieldset>
        </Card>

        <Card title={t('settings.security.exportTitle')} description={t('settings.security.exportDescription')}>
          <fieldset disabled={!canManage}>
            <Checkbox
              name="exportApproval"
              label={t('settings.security.exportApproval')}
              hint={t('settings.security.exportApprovalHint')}
              checked={form.exportApproval}
              onChange={setField('exportApproval')}
            />
            {errors.exportApproval && (
              <Alert tone="danger" className="mt-4">
                {errors.exportApproval}
              </Alert>
            )}
          </fieldset>
        </Card>

        {canManage && <FormActions isPending={save.isPending} updatedAt={policy.updatedAt ?? undefined} />}
      </form>

      <SsoCard />

      <Card
        title={t('settings.security.statusTitle')}
        description={t('settings.security.statusText', { enabled, people })}
        actions={pendingTotal > 0 ? <Badge tone="warning">{countText(t, 'settings.security.pendingCount', pendingTotal)}</Badge> : <Badge tone="success">{t('settings.security.allSet')}</Badge>}
      >
        {pendingTotal === 0 ? (
          <p className="text-sm text-ink-muted">{t(policy.twoFactorRoles.length > 0 ? 'settings.security.allSetText' : 'settings.security.noRoles')}</p>
        ) : (
          <>
            <ul className="divide-y divide-line">
              {pending.map((person) => (
                <li key={person.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm first:pt-0 last:pb-0">
                  <span className="min-w-0">
                    <span className="block font-bold text-ink">{person.name}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {roleLabel(person.role)} · {person.email}
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-ink-soft">{deadlineText(t, person.graceUntil, exempt)}</span>
                </li>
              ))}
            </ul>
            {pendingTotal > pending.length && <p className="mt-4 text-xs text-ink-muted">{t('settings.security.more', { shown: pending.length, total: pendingTotal })}</p>}
          </>
        )}
      </Card>
    </div>
  );
}

/** Kişinin kurulum süresi: ilk girişinde başlar, bitince panel yerine kurulum açılır. */
function deadlineText(t, graceUntil, exempt) {
  if (exempt) return t('settings.security.deadline.exempt');
  if (!graceUntil) return t('settings.security.deadline.notStarted');
  const days = graceDaysLeft(graceUntil);
  return days > 0 ? countText(t, 'settings.security.deadline.left', days, { date: formatDate(graceUntil) }) : t('settings.security.deadline.over');
}
