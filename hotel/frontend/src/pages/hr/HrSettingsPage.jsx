import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_PUBLIC_HOLIDAYS, WEEKDAY_LABELS, fixedPublicHolidays, hrSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Checkbox, Input, Select } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { hrKeys } from '../../lib/hr.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';

/** Dakika ↔ saat metni ("7,5"). */
const hoursText = (minutes) => (minutes / 60).toLocaleString(getIntlLocale(), { maximumFractionDigits: 2 });
const minutesOfHours = (text) => Math.round(Number(String(text).replace(',', '.')) * 60);
const WEEKDAYS = WEEKDAY_LABELS.map((_, value) => String(value));

/**
 * İK ayarları (modül 52, `hr.manage`): hafta tatili günü, günlük ve haftalık çalışma normu (saat olarak girilir,
 * dakika saklanır), izin onayı, belge hatırlatma günü; resmî tatiller tablosu (ekle / sil, sabit tatilleri yılla
 * doldur — dinî bayramlar elle). Eşzamanlı yazımda bayat kayıt reddedilir.
 */
export function HrSettingsPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.HR_MANAGE);
  const query = useQuery({ queryKey: hrKeys.settings, queryFn: () => api('/hr/settings') });
  if (!query.data) return <QueryFallback query={query} errorTitle={t('hr.settings.loadFailed')} />;
  return <SettingsForm key={query.data.settings.updatedAt ?? 'default'} data={query.data} canManage={canManage} />;
}

/** @param {{ data: { settings: any, today: string }, canManage: boolean }} props */
function SettingsForm({ data, canManage }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { settings } = data;
  const [values, setValues] = useState({
    weeklyRestDay: String(settings.weeklyRestDay),
    dailyHours: hoursText(settings.dailyWorkMinutes),
    weeklyHours: hoursText(settings.weeklyWorkMinutes),
    leaveApprovalRequired: settings.leaveApprovalRequired,
    documentReminderDays: String(settings.documentReminderDays),
  });
  const [holidays, setHolidays] = useState(settings.publicHolidays);
  const [newHoliday, setNewHoliday] = useState({ date: '', name: '' });
  const [year, setYear] = useState(data.today.slice(0, 4));
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const disabled = !canManage;

  const save = useMutation({
    mutationFn: (body) => apiPut('/hr/settings', body),
    onSuccess: (result) => {
      queryClient.setQueryData(hrKeys.settings, result);
      queryClient.invalidateQueries({ queryKey: hrKeys.all });
      toastSuccess(t('hr.settings.saved'));
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: hrKeys.settings });
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = {
      expectedUpdatedAt: settings.updatedAt ?? null,
      weeklyRestDay: Number(values.weeklyRestDay),
      dailyWorkMinutes: minutesOfHours(values.dailyHours),
      weeklyWorkMinutes: minutesOfHours(values.weeklyHours),
      publicHolidays: holidays,
      leaveApprovalRequired: values.leaveApprovalRequired,
      documentReminderDays: values.documentReminderDays,
    };
    const checked = validateWith(hrSettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data);
  }

  function addHoliday() {
    if (!newHoliday.date || newHoliday.name.trim().length < 2) return setErrors((current) => ({ ...current, newHoliday: t('hr.settings.holidayInvalid') }));
    if (holidays.some((holiday) => holiday.date === newHoliday.date)) return setErrors((current) => ({ ...current, newHoliday: t('hr.settings.holidayDuplicate') }));
    setHolidays((current) => [...current, { date: newHoliday.date, name: newHoliday.name.trim() }].sort((a, b) => a.date.localeCompare(b.date)));
    setNewHoliday({ date: '', name: '' });
    setErrors(({ newHoliday: _removed, ...rest }) => rest);
  }

  function addFixed() {
    const existing = new Set(holidays.map((holiday) => holiday.date));
    const added = fixedPublicHolidays(Number(year)).filter((holiday) => !existing.has(holiday.date));
    setHolidays((current) => [...current, ...added].sort((a, b) => a.date.localeCompare(b.date)));
  }

  const dirty = JSON.stringify(holidays) !== JSON.stringify(settings.publicHolidays) || values.weeklyRestDay !== String(settings.weeklyRestDay) || minutesOfHours(values.dailyHours) !== settings.dailyWorkMinutes || minutesOfHours(values.weeklyHours) !== settings.weeklyWorkMinutes || values.leaveApprovalRequired !== settings.leaveApprovalRequired || values.documentReminderDays !== String(settings.documentReminderDays);

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {save.isError && (
        <Alert tone="danger" title={save.error.code === 'STALE_WRITE' ? t('hr.settings.stale') : t('common.notSaved')}>
          {save.error.message}
        </Alert>
      )}
      {settings.isDefault && (
        <Alert tone="info" title={t('hr.settings.defaultTitle')}>
          {t('hr.settings.default')}
        </Alert>
      )}
      <Card title={t('hr.settings.workTitle')} description={t('hr.settings.workDescription')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select label={t('hr.settings.restDay')} name="hr-rest-day" options={WEEKDAYS.map((value) => ({ value, label: t(`hr.weekday.${value}`) }))} value={values.weeklyRestDay} onChange={set('weeklyRestDay')} error={errors.weeklyRestDay} disabled={disabled} />
          <Input label={t('hr.settings.dailyHours')} name="hr-daily-hours" inputMode="decimal" value={values.dailyHours} onChange={set('dailyHours')} error={errors.dailyWorkMinutes} disabled={disabled} />
          <Input label={t('hr.settings.weeklyHours')} name="hr-weekly-hours" inputMode="decimal" value={values.weeklyHours} onChange={set('weeklyHours')} error={errors.weeklyWorkMinutes} disabled={disabled} />
          <Input label={t('hr.settings.reminderDays')} name="hr-reminder-days" inputMode="numeric" value={values.documentReminderDays} onChange={set('documentReminderDays')} error={errors.documentReminderDays} disabled={disabled} />
        </div>
        <Checkbox label={t('hr.settings.approval')} hint={t('hr.settings.approvalHint')} name="hr-leave-approval" checked={values.leaveApprovalRequired} onChange={set('leaveApprovalRequired')} disabled={disabled} className="mt-4" />
      </Card>
      <Card
        title={t('hr.settings.holidaysTitle')}
        description={t('hr.settings.holidaysDescription', { max: MAX_PUBLIC_HOLIDAYS })}
        actions={
          canManage && (
            <span className="flex items-center gap-2">
              <Input aria-label={t('hr.settings.year')} name="hr-fixed-year" inputMode="numeric" value={year} onChange={(event) => setYear(event.target.value.replace(/\D/g, '').slice(0, 4))} className="w-24" />
              <Button type="button" size="sm" variant="outline" icon="plus" onClick={addFixed} disabled={year.length !== 4}>
                {t('hr.settings.addFixed')}
              </Button>
            </span>
          )
        }
      >
        {errors.publicHolidays && <p className="mb-2 text-xs font-bold text-sec-strong">{errors.publicHolidays}</p>}
        {holidays.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('hr.settings.noHolidays')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {holidays.map((holiday) => (
              <li key={holiday.date} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span>
                  <span className="font-semibold tabular-nums text-ink">{formatDate(holiday.date)}</span> <span className="text-ink-soft">· {holiday.name}</span>
                </span>
                {canManage && <Button type="button" size="sm" variant="ghost" icon="trash" aria-label={t('hr.settings.deleteHoliday', { name: holiday.name })} onClick={() => setHolidays((current) => current.filter((row) => row.date !== holiday.date))} />}
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <Input label={t('hr.settings.date')} name="hr-holiday-date" type="date" value={newHoliday.date} onChange={(event) => setNewHoliday((current) => ({ ...current, date: event.target.value }))} className="w-full sm:w-40" />
            <Input label={t('hr.settings.name')} name="hr-holiday-name" placeholder={t('hr.settings.namePlaceholder')} value={newHoliday.name} onChange={(event) => setNewHoliday((current) => ({ ...current, name: event.target.value }))} error={errors.newHoliday} className="w-full sm:w-72" />
            <Button type="button" variant="outline" icon="plus" onClick={addHoliday}>
              {t('hr.common.add')}
            </Button>
          </div>
        )}
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-muted">{settings.updatedAt ? `${t('hr.settings.lastSaved', { date: formatDateTime(settings.updatedAt) })}${settings.updatedBy ? ` · ${settings.updatedBy}` : ''}` : t('hr.settings.neverSaved')}</p>
        {canManage && (
          <Button type="submit" icon="check" disabled={save.isPending || !dirty}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        )}
      </div>
    </form>
  );
}
