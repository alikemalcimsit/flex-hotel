import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { timeshareDuesGenerateSchema, timeshareDuesPeriodLabel, timeshareDuesPeriods } from '@hotelos/hotel-contracts';
import { Button, Input, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { DUES_STATE_LABELS, DUES_TONES, formatDay, frequencyLabel, timeshareKeys } from '../../lib/timeshare.js';
import { useHotelContext, useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { OwnerLink, Section, Tag, TimeshareGuard, fieldErrorsOf } from './TimeshareShared.jsx';

const STATE_OPTIONS = [
  { value: 'ALL', label: 'Tümü' },
  { value: 'OVERDUE', label: 'Gecikmiş' },
  { value: 'UNPAID', label: 'Vadesi gelmedi' },
  { value: 'PAID', label: 'Ödendi' },
];

/**
 * Aidat (modül 66): dönem tahakkuku (yönetim), hisse başına aidat, vade, ödenmemiş kısım (malik carisinin bakiyesinden; ödemeler
 * en eski aidatı önce kapatır), gecikme günü. Tahsilat ön muhasebenin tahsilat fişiyle.
 */
export function DuesPage() {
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

  const columns = [
    { key: 'owner', header: 'Malik', render: (row) => <span><OwnerLink id={row.ownerId}>{row.owner}</OwnerLink><span className="block text-xs text-ink-muted">{row.ownerNo} · {row.phone ?? '—'}</span></span> },
    { key: 'share', header: 'Hisse', render: (row) => `${row.unit} · ${row.weekNumber}. hafta` },
    { key: 'period', header: 'Dönem', render: (row) => row.periodLabel },
    { key: 'amount', header: 'Tutar', className: 'text-right', render: (row) => <MoneyText value={row.amount} currency={currency} /> },
    { key: 'due', header: 'Vade', render: (row) => <span className="whitespace-nowrap">{formatDay(row.dueDate)}{row.daysLate > 0 && <span className="block text-xs text-danger-ink">{row.daysLate} gün gecikme</span>}</span> },
    { key: 'unpaid', header: 'Ödenmemiş', className: 'text-right', render: (row) => <span><Tag tone={DUES_TONES[row.state]}>{DUES_STATE_LABELS[row.state]}</Tag><span className="block"><MoneyText value={row.unpaid} /></span></span> },
  ];

  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title="Aidat" description={`Hisse başına ${frequencyLabel(frequency).toLocaleLowerCase('tr')} aidat malikin carisine borç yazılır (vadeli). Tahsilat: Ön muhasebe → Fişler → Tahsilat. Vadesi geçen ödenmemiş aidat zil çalar; ayar açıksa malikin haftası, takası ve puanla konaklaması ödenene kadar açılmaz.`} />
        {list.data && (
          <div className="grid gap-4 sm:grid-cols-3">
            <SummaryTile label="Tahakkuk" value={Number(list.data.totals.assessed).toLocaleString('tr-TR')} hint={currency ?? ''} icon="fileText" />
            <SummaryTile label="Ödenmemiş" value={Number(list.data.totals.unpaid).toLocaleString('tr-TR')} hint={currency ?? ''} icon="wallet" tone={Number(list.data.totals.unpaid) > 0 ? 'warning' : 'neutral'} />
            <SummaryTile label="Gecikmiş" value={Number(list.data.totals.overdue).toLocaleString('tr-TR')} hint={currency ?? ''} icon="alertTriangle" tone={Number(list.data.totals.overdue) > 0 ? 'danger' : 'neutral'} />
          </div>
        )}
        {can(PERMISSIONS.TIMESHARE_MANAGE) && <GenerateForm periods={periods} defaultPeriod={timeshareDuesPeriods(year + 1, frequency)[0]} defaultDue={`${year + 1}-03-31`} />}
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
          <ChoiceChips label="Göster" options={STATE_OPTIONS} value={state} onChange={setState} />
          <Select label="Dönem" value={period} onChange={(event) => setPeriod(event.target.value)} options={[{ value: '', label: 'Tüm dönemler' }, ...periods.map((value) => ({ value, label: timeshareDuesPeriodLabel(value) }))]} className="lg:w-56" />
        </div>
        <DataTable columns={columns} rows={list.data?.items ?? []} isLoading={list.isPending} isFetching={list.isFetching} error={list.error} onRetry={() => list.refetch()} emptyTitle="Bu süzgeçte aidat yok" />
      </div>
    </TimeshareGuard>
  );
}

/** Dönem tahakkuku (yönetim). @param {{ periods: string[], defaultPeriod: string, defaultDue: string }} props */
function GenerateForm({ periods, defaultPeriod, defaultDue }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ period: defaultPeriod, dueDate: defaultDue });
  const [errors, setErrors] = useState({});
  const run = useMutation({
    mutationFn: (body) => apiPost('/timeshare/dues/generate', body),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess(`${timeshareDuesPeriodLabel(result.period)}: ${result.created} hisseye ${result.total} tahakkuk (${result.skipped} atlandı)`);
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
    <Section title="Aidat tahakkuku">
      <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-3 sm:items-end">
        <Select label="Dönem" value={form.period} onChange={(event) => setForm((current) => ({ ...current, period: event.target.value }))} options={periods.map((value) => ({ value, label: timeshareDuesPeriodLabel(value) }))} error={errors.period} />
        <Input label="Vade" type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} error={errors.dueDate} />
        <Button type="submit" icon="check" disabled={run.isPending}>{run.isPending ? 'Yazılıyor…' : 'Tahakkuk et'}</Button>
      </form>
      <p className="text-xs text-ink-muted">O yıl geçerli her hisseye: hissenin özel aidatı ya da sezon sınıfının ayardaki yıllık aidatı ÷ dönem sayısı. Aynı hisse + dönem ikinci kez yazılmaz; tutarı 0 olan atlanır.</p>
    </Section>
  );
}
