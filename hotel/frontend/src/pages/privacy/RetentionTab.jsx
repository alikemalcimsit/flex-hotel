import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DATA_INVENTORY, RETENTION_KEYS, RETENTION_RULES, privacyPolicySchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Card, Checkbox, Input } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { FormActions } from '../../components/FormActions.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { dataGroup, dueTotal, policyFormOf, privacyKeys, retentionNumbers } from '../../lib/privacy.js';
import { countText } from '../../lib/security.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const PREVIEW_DEBOUNCE_MS = 500;
const MONTHS_IN_YEAR = 12;
const FIXED_GROUPS = DATA_INVENTORY.filter((group) => group.fixed);
const retentionSchema = privacyPolicySchema.pick({ retention: true });
/** Alan hataları iç içe gelir (`retention.MESSAGES`); kutunun altına yazılır. */
const fieldOf = (key) => `retention.${key}`;

/** Yazma durunca değişen değer. @template T @param {T} value @returns {T} */
function useSettled(value) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

/**
 * KVKK › Saklama ve silme: her veri grubunun süresi, o süreyle şu an kaç kaydın süresinin dolduğu ve gecelik silme anahtarı.
 * Anahtar ilk kez açılırken ne kadar verinin gideceği ayrıca onaylatılır.
 */
export function RetentionTab() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const canManage = useCan()(PERMISSIONS.PRIVACY_MANAGE);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [confirming, setConfirming] = useState(null);
  const query = useQuery({ queryKey: privacyKeys.policy, queryFn: () => api('/privacy/policy') });
  const policy = query.data?.policy;
  const stamp = policy ? `${policy.updatedAt}` : null;

  // Yalnız kayıtlı kural değişince: gecelik iş ya da başvuru haberi, yazılmakta olan süreleri silmesin.
  useEffect(() => {
    if (!policy) return;
    setForm(policyFormOf(policy));
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp]);

  const settled = useSettled(form?.retention);
  const typed = settled ? validateWith(retentionSchema, { retention: retentionNumbers(settled) }) : null;
  const changed = Boolean(policy && typed?.ok && RETENTION_KEYS.some((key) => typed.data.retention[key] !== policy.retention[key]));
  const preview = useQuery({
    queryKey: [...privacyKeys.policy, 'preview', settled],
    queryFn: () => apiPost('/privacy/policy/preview', typed.data),
    enabled: canManage && changed,
    placeholderData: keepPreviousData,
  });

  const save = useMutation({
    mutationFn: (values) => apiPut('/privacy/policy', values),
    onSuccess: (data) => {
      queryClient.setQueryData(privacyKeys.policy, data);
      setConfirming(null);
      toastSuccess(t('privacy.policy.saved'));
    },
    onError: (error) => {
      setConfirming(null);
      toastError(error.message);
      if (Object.keys(error.fields ?? {}).length > 0) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: privacyKeys.policy });
    },
  });

  if (!policy || !form) return <QueryFallback query={query} errorTitle={t('privacy.policy.loadFailed')} />;

  // Geçersiz süreyle sayım yapılamaz; eski sayıyı yeni süreninmiş gibi göstermeyiz.
  const due = !typed?.ok ? null : changed ? preview.data : query.data.due;
  const counting = settled !== form.retention || (changed && preview.isFetching);
  const waiting = dueTotal(query.data.due);

  async function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(privacyPolicySchema, { autoErase: form.autoErase, retention: retentionNumbers(form.retention), expectedUpdatedAt: policy.updatedAt });
    setErrors(result.ok ? {} : result.errors);
    if (!result.ok) return;
    if (!result.data.autoErase || policy.autoErase) {
      save.mutate(result.data);
      return;
    }
    try {
      // Onayda yazan sayı, kaydedilecek sürelerin sayısıdır (ekrandaki sayım henüz yetişmemiş olabilir).
      setConfirming({ values: result.data, count: dueTotal(await apiPost('/privacy/policy/preview', { retention: result.data.retention })) });
    } catch (error) {
      toastError(error.message);
    }
  }
  const setMonths = (key) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, retention: { ...current.retention, [key]: value } }));
    setErrors((current) => ({ ...current, [fieldOf(key)]: undefined }));
  };

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      {!policy.autoErase && <Alert tone={waiting > 0 ? 'warning' : 'info'}>{waiting > 0 ? t('privacy.policy.offWarning', { count: waiting }) : t('privacy.policy.offClean')}</Alert>}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        <Card title={t('privacy.policy.autoTitle')} description={t('privacy.policy.autoDescription')}>
          <fieldset disabled={!canManage}>
            <Checkbox name="autoErase" label={t('privacy.policy.auto')} hint={t('privacy.policy.autoHint')} checked={form.autoErase} onChange={(event) => setForm((current) => ({ ...current, autoErase: event.target.checked }))} />
          </fieldset>
          {policy.autoErase && <p className="mt-4 text-xs font-semibold text-ink-muted">{policy.lastRunOn ? t('privacy.policy.lastRun', { date: formatDate(policy.lastRunOn) }) : t('privacy.policy.neverRun')}</p>}
        </Card>

        <Card title={t('privacy.policy.periodsTitle')} description={t('privacy.policy.periodsDescription')}>
          <fieldset disabled={!canManage}>
            <ul className="divide-y divide-line">
              {RETENTION_KEYS.map((key) => {
                const group = dataGroup(locale, key);
                const rule = RETENTION_RULES[key];
                const months = Number(form.retention[key]);
                const isWholeYear = months > 0 && months % MONTHS_IN_YEAR === 0;
                return (
                  <li key={key} className="grid gap-x-6 gap-y-3 py-5 first:pt-0 last:pb-0 sm:grid-cols-[1fr_9rem] lg:grid-cols-[1fr_9rem_13rem]">
                    <div className="min-w-0">
                      <p className="font-bold text-ink">{group.title}</p>
                      <p className="mt-0.5 text-sm text-ink-muted">{group.data}</p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {t('privacy.policy.range', { min: rule.min, max: rule.max })}
                        {rule.calendarYear && ` · ${t('privacy.policy.calendarYear')}`}
                      </p>
                    </div>
                    <div>
                      <Input
                        aria-label={t('privacy.policy.monthsFor', { title: group.title })}
                        label={t('privacy.policy.months')}
                        name={`months-${key}`}
                        type="number"
                        min={rule.min}
                        max={rule.max}
                        value={form.retention[key]}
                        onChange={setMonths(key)}
                        error={errors[fieldOf(key)]}
                      />
                      {isWholeYear && <p className="mt-1 text-xs text-ink-muted">{countText(t, 'privacy.policy.years', months / MONTHS_IN_YEAR)}</p>}
                    </div>
                    <div className="flex flex-col items-start gap-1 sm:col-span-2 lg:col-span-1 lg:items-end lg:pt-6 lg:text-right">
                      <DueCount item={due?.[key]} counting={counting} failed={changed && preview.isError} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        </Card>

        {canManage && <FormActions isPending={save.isPending} updatedAt={policy.updatedAt ?? undefined} />}
      </form>

      <Card title={t('privacy.policy.fixedTitle')} description={t('privacy.policy.fixedDescription')}>
        <ul className="divide-y divide-line">
          {FIXED_GROUPS.map((group) => (
            <li key={group.key} className="py-3.5 text-sm first:pt-0 last:pb-0">
              <p className="font-bold text-ink">{dataGroup(locale, group.key).title}</p>
              <p className="mt-0.5 text-ink-muted">{t(`privacy.fixed.${group.fixed}`)}</p>
            </li>
          ))}
        </ul>
      </Card>

      {confirming && (
        <ConfirmDialog
          open
          title={t('privacy.policy.confirmTitle')}
          message={confirming.count > 0 ? t('privacy.policy.confirmText', { count: confirming.count }) : t('privacy.policy.confirmTextNone')}
          confirmLabel={t('privacy.policy.confirmYes')}
          isPending={save.isPending}
          onConfirm={() => save.mutate(confirming.values)}
          onClose={() => setConfirming(null)}
        />
      )}
    </div>
  );
}

/** Bu süreyle şu an kaç kaydın süresi dolmuş. */
function DueCount({ item, counting, failed }) {
  const { t } = useI18n();
  if (counting) return <span className="text-xs text-ink-muted">{t('privacy.policy.counting')}</span>;
  if (failed || !item) return <span className="text-xs text-ink-muted">{t('privacy.policy.countFailed')}</span>;
  return (
    <>
      <Badge tone={item.records > 0 ? 'warning' : 'neutral'}>{item.records > 0 ? countText(t, 'privacy.policy.due', item.records) : t('privacy.policy.dueNone')}</Badge>
      <span className="text-xs text-ink-muted">{t('privacy.policy.dueBefore', { date: formatDate(item.cutoff) })}</span>
    </>
  );
}
