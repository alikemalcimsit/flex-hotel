import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { timeshareDuesGenerateSchema, timeshareDuesPeriods } from '@hotelos/hotel-contracts';
import { Button, Input, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { DUES_TONES, duesPeriodLabel, duesStateLabel, formatCount, formatDay, frequencyLabel, lowerText, timeshareKeys } from '../../lib/timeshare.js';
import { useHotelContext, useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { OwnerLink, Section, Tag, TimeshareGuard, fieldErrorsOf } from './TimeshareShared.jsx';

const STATE_FILTERS = ['ALL', 'OVERDUE', 'UNPAID', 'PAID'];

/**
 * Aidat (modül 66): dönem tahakkuku (yönetim), hisse başına aidat, vade, ödenmemiş kısım (malik carisinin bakiyesinden; ödemeler
 * en eski aidatı önce kapatır), gecikme günü. Tahsilat ön muhasebenin tahsilat fişiyle.
 */
export function DuesPage() {
  const t = useT();
  const can = useCan();
  const hotel = useHotelContext();
  const currency = hotel.data?.currency;
  const { today } = useHotelToday();
  const [state, setState] = useState('ALL');
  const [period, setPeriod] = useState('');
  const settings = useQuery({ queryKey: timeshareKeys.settings(), queryFn: () => api('/timeshare/settings') });
  const list = useQuery({ queryKey: timeshareKeys.dues({ state, period }), queryFn: () => api(withQuery('/timeshare/dues', { state, period: period || undefined })) });
  const year = Number(today.slice(0, 4));
  const frequency = settings.data?.duesFrequency ?? 'YEARLY';
  const periods = [year - 1, year, year + 1].flatMap((value) => timeshareDuesPeriods(value, frequency));

  const stateOptions = STATE_FILTERS.map((value) => ({ value, label: value === 'ALL' ? t('timeshare.common.all') : duesStateLabel(value) }));
  const columns = [
    { key: 'owner', header: t('timeshare.common.owner'), render: (row) => <span><OwnerLink id={row.ownerId}>{row.owner}</OwnerLink><span className="block text-xs text-ink-muted">{row.ownerNo} · {row.phone ?? '—'}</span></span> },
    { key: 'share', header: t('timeshare.common.share'), render: (row) => t('timeshare.weekText', { unit: row.unit, week: row.weekNumber }) },
    { key: 'period', header: t('timeshare.common.period'), render: (row) => duesPeriodLabel(row.period) },
    { key: 'amount', header: t('timeshare.common.amount'), className: 'text-right', render: (row) => <MoneyText value={row.amount} currency={currency} /> },
    { key: 'due', header: t('timeshare.common.due'), render: (row) => <span className="whitespace-nowrap">{formatDay(row.dueDate)}{row.daysLate > 0 && <span className="block text-xs text-danger-ink">{t('timeshare.dues.daysLate', { days: row.daysLate })}</span>}</span> },
    { key: 'unpaid', header: t('timeshare.common.unpaid'), className: 'text-right', render: (row) => <span><Tag tone={DUES_TONES[row.state]}>{duesStateLabel(row.state)}</Tag><span className="block"><MoneyText value={row.unpaid} /></span></span> },
  ];

  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title={t('timeshare.common.dues')} description={t('timeshare.dues.description', { frequency: lowerText(frequencyLabel(frequency)) })} />
        {list.data && (
          <div className="grid gap-4 sm:grid-cols-3">
            <SummaryTile label={t('timeshare.dues.assessed')} value={formatCount(list.data.totals.assessed)} hint={currency ?? ''} icon="fileText" />
            <SummaryTile label={t('timeshare.common.unpaid')} value={formatCount(list.data.totals.unpaid)} hint={currency ?? ''} icon="wallet" tone={Number(list.data.totals.unpaid) > 0 ? 'warning' : 'neutral'} />
            <SummaryTile label={duesStateLabel('OVERDUE')} value={formatCount(list.data.totals.overdue)} hint={currency ?? ''} icon="alertTriangle" tone={Number(list.data.totals.overdue) > 0 ? 'danger' : 'neutral'} />
          </div>
        )}
        {can(PERMISSIONS.TIMESHARE_MANAGE) && <GenerateForm periods={periods} defaultPeriod={timeshareDuesPeriods(year + 1, frequency)[0]} defaultDue={`${year + 1}-03-31`} />}
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
          <ChoiceChips label={t('timeshare.common.show')} options={stateOptions} value={state} onChange={setState} />
          <Select label={t('timeshare.common.period')} value={period} onChange={(event) => setPeriod(event.target.value)} options={[{ value: '', label: t('timeshare.dues.allPeriods') }, ...periods.map((value) => ({ value, label: duesPeriodLabel(value) }))]} className="lg:w-56" />
        </div>
        <DataTable columns={columns} rows={list.data?.items ?? []} isLoading={list.isPending} isFetching={list.isFetching} error={list.error} onRetry={() => list.refetch()} emptyTitle={t('timeshare.dues.empty')} />
      </div>
    </TimeshareGuard>
  );
}

/** Dönem tahakkuku (yönetim). @param {{ periods: string[], defaultPeriod: string, defaultDue: string }} props */
function GenerateForm({ periods, defaultPeriod, defaultDue }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ period: defaultPeriod, dueDate: defaultDue });
  const [errors, setErrors] = useState({});
  const run = useMutation({
    mutationFn: (body) => apiPost('/timeshare/dues/generate', body),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess(t('timeshare.dues.generated', { period: duesPeriodLabel(result.period), created: result.created, total: result.total, skipped: result.skipped }));
    },
    onError: (error) => {
      setErrors(fieldErrorsOf(error));
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(timeshareDuesGenerateSchema, form);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    run.mutate(form);
  }
  return (
    <Section title={t('timeshare.dues.generateTitle')}>
      <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-3 sm:items-end">
        <Select label={t('timeshare.common.period')} value={form.period} onChange={(event) => setForm((current) => ({ ...current, period: event.target.value }))} options={periods.map((value) => ({ value, label: duesPeriodLabel(value) }))} error={errors.period} />
        <Input label={t('timeshare.common.due')} type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} error={errors.dueDate} />
        <Button type="submit" icon="check" disabled={run.isPending}>{run.isPending ? t('timeshare.dues.generating') : t('timeshare.dues.generate')}</Button>
      </form>
      <p className="text-xs text-ink-muted">{t('timeshare.dues.generateHint')}</p>
    </Section>
  );
}
