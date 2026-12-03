import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLINIC_SLOT_MINUTES, clinicSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { clinicKeys, formatDay, formatStamp } from '../../lib/clinic.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ClinicGuard, QueryState, Section } from './ClinicShared.jsx';

const comma = (value) => String(value ?? '').replace('.', ',');
const dot = (value) => String(value ?? '').trim().replace(',', '.');

/** Sunucudaki ayar → form. */
const formOf = (settings) => ({
  slotMinutes: String(settings.slotMinutes),
  dayStart: settings.dayStart,
  dayEnd: settings.dayEnd === '24:00' ? '23:59' : settings.dayEnd,
  reminderHours: String(settings.reminderHours),
  noShowGraceMinutes: String(settings.noShowGraceMinutes),
  noShowFee: comma(settings.noShowFee),
  depositPct: comma(settings.depositPct),
  quoteValidDays: String(settings.quoteValidDays),
  retentionYears: String(settings.retentionYears),
  consentNoticeText: settings.consentNoticeText,
  consentExplicitText: settings.consentExplicitText,
});

/**
 * Klinik ayarı (modül 68; klinik yönetimi): takvim adımı ve saatleri, hatırlatma, gelmedi süresi ve bedeli, depozito ve teklif
 * geçerliliği, KVKK metinleri (değişince sürüm artar; hastalardan yeni onay istenir), klinik verinin saklama süresi ve süresi
 * dolan verinin imhası.
 */
export function ClinicSettingsPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.CLINIC_MANAGE);
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const settings = useQuery({ queryKey: clinicKeys.settings(), queryFn: () => api('/clinic/settings') });
  const retention = useQuery({ queryKey: clinicKeys.retention(), queryFn: () => api('/clinic/retention'), enabled: canManage });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [confirmPurge, setConfirmPurge] = useState(false);
  useEffect(() => {
    if (settings.data && !form) setForm(formOf(settings.data));
  }, [settings.data, form]);
  const save = useMutation({
    mutationFn: (body) => apiPut('/clinic/settings', body),
    onSuccess: (saved) => {
      const bumped = saved.consentVersion !== settings.data.consentVersion;
      queryClient.setQueryData(clinicKeys.settings(), saved);
      setForm(formOf(saved));
      toastSuccess(bumped ? t('clinic.settings.savedBumped', { version: saved.consentVersion }) : t('clinic.settings.saved'));
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });
  const purge = useMutation({
    mutationFn: () => apiPost('/clinic/retention/purge', {}),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: clinicKeys.retention() });
      toastSuccess(t('clinic.settings.purged', { count: result.purged }));
      setConfirmPurge(false);
    },
    onError: (error) => toastError(error.message),
  });
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  function submit(event) {
    event.preventDefault();
    const body = {
      ...form,
      expectedUpdatedAt: settings.data.updatedAt,
      slotMinutes: Number(form.slotMinutes),
      reminderHours: Number(form.reminderHours),
      noShowGraceMinutes: Number(form.noShowGraceMinutes),
      noShowFee: dot(form.noShowFee) || '0',
      depositPct: dot(form.depositPct) || '0',
      quoteValidDays: Number(form.quoteValidDays),
      retentionYears: Number(form.retentionYears),
    };
    const checked = validateWith(clinicSettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    return save.mutate(body);
  }
  const pending = QueryState({ query: settings, label: t('clinic.settings.loading'), errorTitle: t('clinic.settings.loadFailed') });
  return (
    <ClinicGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title={t('clinic.settings.title')} description={t('clinic.settings.description')} />
        {pending ?? (!form ? null : (
          <form onSubmit={submit} noValidate className="flex max-w-4xl flex-col gap-6">
            <Section title={t('clinic.settings.calendarSection')}>
              <fieldset className="grid gap-4 sm:grid-cols-3" disabled={!canManage}>
                <Select label={t('clinic.settings.slotMinutes')} value={form.slotMinutes} onChange={(event) => set('slotMinutes', event.target.value)} options={CLINIC_SLOT_MINUTES.map((value) => ({ value: String(value), label: t('clinic.common.minutes', { minutes: value }) }))} error={errors.slotMinutes} />
                <Input label={t('clinic.settings.dayStart')} type="time" value={form.dayStart} onChange={(event) => set('dayStart', event.target.value)} error={errors.dayStart} />
                <Input label={t('clinic.settings.dayEnd')} type="time" value={form.dayEnd} onChange={(event) => set('dayEnd', event.target.value)} error={errors.dayEnd} />
                <Input label={t('clinic.settings.reminderHours')} inputMode="numeric" value={form.reminderHours} onChange={(event) => set('reminderHours', event.target.value)} error={errors.reminderHours} />
                <Input label={t('clinic.settings.noShowGrace')} inputMode="numeric" value={form.noShowGraceMinutes} onChange={(event) => set('noShowGraceMinutes', event.target.value)} error={errors.noShowGraceMinutes} />
                <Input label={t('clinic.settings.noShowFee', { currency: hotel.data?.currency ?? '' })} inputMode="decimal" value={form.noShowFee} onChange={(event) => set('noShowFee', event.target.value)} error={errors.noShowFee} />
              </fieldset>
            </Section>
            <Section title={t('clinic.settings.planSection')}>
              <fieldset className="grid gap-4 sm:grid-cols-3" disabled={!canManage}>
                <Input label={t('clinic.settings.depositPct')} inputMode="decimal" value={form.depositPct} onChange={(event) => set('depositPct', event.target.value)} error={errors.depositPct} />
                <Input label={t('clinic.settings.quoteValidDays')} inputMode="numeric" value={form.quoteValidDays} onChange={(event) => set('quoteValidDays', event.target.value)} error={errors.quoteValidDays} />
              </fieldset>
            </Section>
            <Section title={t('clinic.settings.consentSection', { version: settings.data.consentVersion })}>
              <Alert tone="info" title={t('clinic.settings.versionTitle')}>{t('clinic.settings.versionBody')}</Alert>
              <fieldset className="flex flex-col gap-4" disabled={!canManage}>
                <Textarea label={t('clinic.settings.noticeText')} rows={6} value={form.consentNoticeText} onChange={(event) => set('consentNoticeText', event.target.value)} error={errors.consentNoticeText} />
                <Textarea label={t('clinic.settings.explicitText')} rows={4} value={form.consentExplicitText} onChange={(event) => set('consentExplicitText', event.target.value)} error={errors.consentExplicitText} />
              </fieldset>
            </Section>
            <Section title={t('clinic.settings.retentionSection')}>
              <fieldset className="grid gap-4 sm:grid-cols-3" disabled={!canManage}>
                <Input label={t('clinic.settings.retentionYears')} inputMode="numeric" value={form.retentionYears} onChange={(event) => set('retentionYears', event.target.value)} error={errors.retentionYears} />
              </fieldset>
              {canManage && retention.data && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-item bg-surface-muted px-3 py-2 text-sm">
                  <span>{retention.data.length ? t('clinic.settings.retentionDue', { count: retention.data.length, fileNo: retention.data[0].fileNo, day: formatDay(retention.data[0].retentionUntil) }) : t('clinic.settings.retentionNone')}</span>
                  {retention.data.length > 0 && <Button type="button" size="sm" variant="danger" onClick={() => setConfirmPurge(true)}>{t('clinic.settings.purgeButton')}</Button>}
                </div>
              )}
              <p className="text-xs text-ink-muted">{t('clinic.settings.purgeHint')}</p>
            </Section>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-ink-muted">{settings.data.isDefault ? t('clinic.settings.defaults') : `${t('clinic.settings.lastChange', { stamp: formatStamp(settings.data.updatedAt, hotel.data?.timezone) })}${settings.data.updatedBy ? ` · ${settings.data.updatedBy}` : ''}`}</span>
              {canManage ? <Button type="submit" icon="check" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button> : <span className="text-xs text-ink-muted">{t('clinic.settings.readOnly')}</span>}
            </div>
          </form>
        ))}
      </div>
      <ConfirmDialog
        open={confirmPurge}
        title={t('clinic.settings.purgeTitle')}
        message={t('clinic.settings.purgeMessage')}
        confirmLabel={t('clinic.settings.purgeConfirm')}
        onConfirm={() => purge.mutate()}
        onClose={() => setConfirmPurge(false)}
        isPending={purge.isPending}
        error={purge.error}
      />
    </ClinicGuard>
  );
}
