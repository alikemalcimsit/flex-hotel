import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SPA_SLOT_OPTIONS, spaSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Checkbox, Input, Select, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { spaKeys } from '../../lib/spa.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** @param {any} settings */
const toForm = (settings) => ({
  openTime: settings.openTime,
  closeTime: settings.closeTime,
  slotMinutes: String(settings.slotMinutes),
  freeCancelHours: String(settings.freeCancelHours),
  lateCancelFeePct: String(Number(settings.lateCancelFeePct)),
  noShowFeePct: String(Number(settings.noShowFeePct)),
  portalEnabled: settings.portalEnabled,
  portalLeadMinutes: String(settings.portalLeadMinutes),
  portalMaxActive: String(settings.portalMaxActive),
  reminderHours: String(settings.reminderHours),
});

/** Alanın altında açıklama. @param {{ hint?: string } & Record<string, any>} props */
function HintedInput({ hint, ...props }) {
  return (
    <div className="flex flex-col gap-1">
      <Input {...props} />
      {hint && <p className="text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

/**
 * Spa ayarları (modül 57): açılış / kapanış ve takvim aralığı, iptal ve gelmedi politikası, misafir portalından
 * randevu, hatırlatma. Herkes görür; değiştirmek `spa.setup` ister. İlk kayıtta satır yoktur (varsayılanlar gösterilir).
 */
export function SpaSettingsPage() {
  const t = useT();
  const canSetup = useCan()(PERMISSIONS.SPA_SETUP);
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: spaKeys.settings, queryFn: () => api('/spa/settings') });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (query.data && !form) setForm(toForm(query.data.settings));
  }, [query.data, form]);
  const save = useMutation({
    mutationFn: (body) => apiPut('/spa/settings', body),
    onSuccess: (data) => {
      queryClient.setQueryData(spaKeys.settings, data);
      queryClient.invalidateQueries({ queryKey: spaKeys.all });
      setForm(toForm(data.settings));
      toastSuccess(t('spa.settings.saved'));
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      toastError(error.message);
      if (error.code === 'STALE_WRITE') {
        setForm(null);
        queryClient.invalidateQueries({ queryKey: spaKeys.settings });
      }
    },
  });

  if (query.isPending || (!form && !query.isError)) return <Spinner label={t('spa.settings.loading')} className="py-10" />;
  if (query.isError) {
    return (
      <Alert tone="danger" action={<Button type="button" size="sm" variant="outline" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
        {query.error.message}
      </Alert>
    );
  }
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const field = (key, label, hint, extra = {}) => <HintedInput label={label} inputMode="numeric" value={form[key]} onChange={set(key)} error={errors[key]} hint={hint} disabled={!canSetup} {...extra} />;
  function submit(event) {
    event.preventDefault();
    const body = { ...form, expectedUpdatedAt: query.data.settings.updatedAt };
    const checked = validateWith(spaSettingsSchema, body);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) save.mutate(body);
  }

  return (
    <form className="flex flex-col gap-5" onSubmit={submit} noValidate>
      {!query.data.settings.updatedAt && <Alert tone="info">{t('spa.settings.defaults')}</Alert>}

      <Card title={t('spa.settings.hoursTitle')} description={t('spa.settings.hoursDescription')}>
        <div className="grid gap-4 sm:grid-cols-3">
          <HintedInput label={t('spa.settings.open')} type="time" step={900} value={form.openTime} onChange={set('openTime')} error={errors.openTime} disabled={!canSetup} />
          <HintedInput label={t('spa.settings.close')} type="time" step={900} value={form.closeTime === '24:00' ? '23:59' : form.closeTime} onChange={set('closeTime')} error={errors.closeTime} disabled={!canSetup} />
          <Select label={t('spa.settings.slot')} value={form.slotMinutes} onChange={set('slotMinutes')} error={errors.slotMinutes} disabled={!canSetup} options={SPA_SLOT_OPTIONS.map((minutes) => ({ value: String(minutes), label: t('spa.settings.slotMinutes', { minutes }) }))} />
        </div>
      </Card>

      <Card title={t('spa.settings.cancelTitle')} description={t('spa.settings.cancelDescription')}>
        <div className="grid gap-4 sm:grid-cols-3">
          {field('freeCancelHours', t('spa.settings.freeCancelHours'), t('spa.settings.freeCancelHoursHint'))}
          {field('lateCancelFeePct', t('spa.settings.lateCancelFee'), t('spa.settings.lateCancelFeeHint'), { inputMode: 'decimal' })}
          {field('noShowFeePct', t('spa.settings.noShowFee'), t('spa.settings.noShowFeeHint'), { inputMode: 'decimal' })}
        </div>
      </Card>

      <Card title={t('spa.settings.portalTitle')} description={t('spa.settings.portalDescription')}>
        <div className="flex flex-col gap-4">
          <Checkbox label={t('spa.settings.portalEnabled')} hint={t('spa.settings.portalEnabledHint')} checked={form.portalEnabled} onChange={set('portalEnabled')} disabled={!canSetup} />
          <div className="grid gap-4 sm:grid-cols-2">
            {field('portalLeadMinutes', t('spa.settings.portalLead'), t('spa.settings.portalLeadHint'))}
            {field('portalMaxActive', t('spa.settings.portalMax'), t('spa.settings.portalMaxHint'))}
          </div>
        </div>
      </Card>

      <Card title={t('spa.settings.reminderTitle')} description={t('spa.settings.reminderDescription')}>
        <div className="grid gap-4 sm:grid-cols-2">{field('reminderHours', t('spa.settings.reminderHours'), t('spa.settings.reminderHoursHint'))}</div>
      </Card>

      {canSetup && (
        <div className="flex justify-end">
          <Button type="submit" icon="check" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      )}
    </form>
  );
}
