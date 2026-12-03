import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TEST_TAXPAYER_BEHAVIORS, invoiceSettingsSchema, testTaxpayerSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, Input, Select, Textarea } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost, apiPut } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { invoiceKeys } from '../../lib/invoicing.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const EMPTY = {
  legalName: '',
  taxNumber: '',
  taxOffice: '',
  mersisNo: '',
  tradeRegistryNo: '',
  street: '',
  district: '',
  city: '',
  postalCode: '',
  country: 'Türkiye',
  phone: '',
  email: '',
  website: '',
  eFaturaPrefix: '',
  eArsivPrefix: '',
  provider: 'TEST',
  environment: 'TEST',
  senderAlias: '',
  autoDraft: true,
  footerNote: '',
  bankInfo: '',
};

/**
 * Fatura ayarları (modül 16 / 49): satıcı (otelin işletmesi), e-Fatura ve e-Arşiv serileri, otomatik taslak,
 * entegratör ve ortam, otelin vergilerinin GİB vergi koduna eşlenmesi; test ortamının mükellef listesi.
 */
export function InvoiceSettingsPage() {
  const t = useT();
  const query = useQuery({ queryKey: invoiceKeys.settings, queryFn: () => api('/invoices/settings') });
  if (!query.data) return <QueryFallback query={query} errorTitle={t('invoices.settings.loadFailed')} />;
  return (
    <div className="flex flex-col gap-6">
      <SettingsForm key={query.data.settings?.updatedAt ?? 'yeni'} data={query.data} />
      <TestTaxpayers data={query.data} />
    </div>
  );
}

/** @param {{ data: any }} props */
function SettingsForm({ data }) {
  const t = useT();
  const queryClient = useQueryClient();
  const start = { ...EMPTY, startDate: data.today, ...Object.fromEntries(Object.entries(data.settings ?? {}).map(([key, value]) => [key, value ?? (typeof EMPTY[key] === 'boolean' ? EMPTY[key] : '')])) };
  const [form, setForm] = useState(start);
  const [codes, setCodes] = useState(() => Object.fromEntries(data.taxes.map((tax) => [tax.id, tax.code ?? tax.suggested ?? ''])));
  const [errors, setErrors] = useState({});
  const save = useMutation({
    mutationFn: (body) => apiPut('/invoices/settings', body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: invoiceKeys.all });
      toastSuccess(t('invoices.settings.saved'));
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      toastError(error.message);
    },
  });
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  function submit(event) {
    event.preventDefault();
    const body = {
      ...form,
      expectedUpdatedAt: data.settings?.updatedAt ?? null,
      taxCodes: Object.entries(codes)
        .filter(([, code]) => code)
        .map(([taxId, code]) => ({ taxId, code })),
    };
    delete body.updatedAt;
    delete body.updatedBy;
    const checked = validateWith(invoiceSettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    if (checked.data.startDate > data.today) return setErrors({ startDate: t('invoices.settings.startAfterToday') });
    setErrors({});
    save.mutate(checked.data);
  }
  const busy = save.isPending;
  const field = (name, label, props = {}) => <Input label={label} value={form[name] ?? ''} onChange={set(name)} error={errors[name]} disabled={busy} {...props} />;
  const unmapped = data.taxes.filter((tax) => !codes[tax.id]);
  const startMovesForward = Boolean(data.settings && form.startDate && form.startDate > data.settings.startDate);

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      {!data.settings && (
        <Alert tone="info" title={t('invoices.settings.notSetTitle')}>
          {t('invoices.settings.notSetText')}
        </Alert>
      )}
      <Card title={t('invoices.settings.sellerTitle')} description={t('invoices.settings.sellerDescription')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {field('legalName', t('invoices.settings.legalName'), { className: 'sm:col-span-2' })}
          {field('taxNumber', t('invoices.settings.taxNumber'), { inputMode: 'numeric' })}
          {field('taxOffice', t('invoices.settings.taxOffice'))}
          {field('mersisNo', t('invoices.settings.mersisNo'), { inputMode: 'numeric' })}
          {field('tradeRegistryNo', t('invoices.settings.tradeRegistryNo'))}
          {field('street', t('invoices.settings.street'), { className: 'sm:col-span-2' })}
          {field('district', t('invoices.settings.district'))}
          {field('city', t('invoices.settings.city'))}
          {field('postalCode', t('invoices.settings.postalCode'))}
          {field('country', t('invoices.settings.country'))}
          {field('phone', t('invoices.settings.phone'))}
          {field('email', t('invoices.settings.email'), { type: 'email' })}
          {field('website', t('invoices.settings.website'))}
        </div>
      </Card>

      <Card title={t('invoices.settings.seriesTitle')} description={t('invoices.settings.seriesDescription')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Input label={t('invoices.settings.startDate')} type="date" max={data.today} value={form.startDate ?? ''} onChange={set('startDate')} error={errors.startDate} disabled={busy} className="sm:max-w-xs" />
            {startMovesForward && (
              <p className="mt-1.5 text-xs text-warning-ink">
                {t('invoices.settings.startMovesForward', { from: formatDate(data.settings.startDate), to: formatDate(form.startDate) })}
              </p>
            )}
          </div>
          {field('eFaturaPrefix', t('invoices.settings.eFaturaPrefix'), { maxLength: 3 })}
          {field('eArsivPrefix', t('invoices.settings.eArsivPrefix'), { maxLength: 3 })}
          {field('footerNote', t('invoices.settings.footerNote'), { className: 'sm:col-span-2' })}
          <Textarea label={t('invoices.settings.bankInfo')} rows={2} className="sm:col-span-2" value={form.bankInfo ?? ''} onChange={set('bankInfo')} error={errors.bankInfo} disabled={busy} />
        </div>
        <div className="mt-3">
          <Checkbox name="invoice-auto-draft" label={t('invoices.settings.autoDraft')} checked={form.autoDraft} onChange={(event) => setForm((current) => ({ ...current, autoDraft: event.target.checked }))} disabled={busy} />
        </div>
        {data.issuedCount > 0 && <p className="mt-2 text-xs text-ink-muted">{t('invoices.settings.seriesChanged', { count: data.issuedCount })}</p>}
      </Card>

      <Card title={t('invoices.settings.integratorTitle')} description={t('invoices.settings.integratorDescription')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Select label={t('invoices.settings.integratorTitle')} options={data.providers.map((provider) => ({ value: provider.name, label: provider.label }))} value={form.provider} onChange={set('provider')} disabled={busy} />
          <Select
            label={t('invoices.settings.environment')}
            options={[
              { value: 'TEST', label: t('invoices.edocEnvironment.TEST') },
              { value: 'LIVE', label: t('invoices.settings.liveNeedsIntegrator', { label: t('invoices.edocEnvironment.LIVE') }) },
            ]}
            value={form.environment}
            onChange={set('environment')}
            error={errors.environment}
            disabled={busy}
          />
          {field('senderAlias', t('invoices.settings.senderAlias'), { placeholder: 'urn:mail:defaultgb@…' })}
        </div>
      </Card>

      <Card title={t('invoices.settings.taxCodesTitle')} description={t('invoices.settings.taxCodesDescription')}>
        {data.taxes.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('invoices.settings.noTaxes')}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th className="py-2">{t('invoices.settings.colTax')}</th>
                <th className="py-2">{t('invoices.settings.colRate')}</th>
                <th className="py-2">{t('invoices.settings.colPrice')}</th>
                <th className="py-2">{t('invoices.settings.colGibCode')}</th>
              </tr>
            </thead>
            <tbody>
              {data.taxes.map((tax) => (
                <tr key={tax.id} className="border-b border-line">
                  <td className="py-2 font-semibold">{tax.name}</td>
                  <td className="py-2 tabular-nums">%{tax.rate}</td>
                  <td className="py-2">{tax.isIncluded ? t('invoices.settings.included') : t('invoices.settings.excluded')}</td>
                  <td className="py-2">
                    <Select
                      aria-label={t('invoices.settings.gibCodeAria', { name: tax.name })}
                      compact
                      options={[{ value: '', label: t('invoices.settings.notMapped') }, ...data.taxCodes.map((row) => ({ value: row.code, label: `${row.code} · ${row.name}` }))]}
                      value={codes[tax.id] ?? ''}
                      onChange={(event) => setCodes((current) => ({ ...current, [tax.id]: event.target.value }))}
                      disabled={busy}
                      className="w-56"
                    />
                    {!tax.code && tax.suggested && <span className="ml-1 text-xs text-ink-muted">{t('invoices.settings.suggested')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {unmapped.length > 0 && <p className="mt-2 text-xs text-sec-strong">{t('invoices.settings.unmappedList', { names: unmapped.map((tax) => tax.name).join(', ') })}</p>}
        {errors.taxCodes && <p className="mt-2 text-xs font-semibold text-sec-strong">{errors.taxCodes}</p>}
      </Card>

      <div>
        <Button type="submit" icon="check" disabled={busy}>
          {busy ? t('common.saving') : t('common.save')}
        </Button>
      </div>
    </form>
  );
}

const EMPTY_TAXPAYER = { taxNumber: '', title: '', alias: '', behavior: 'ACCEPT' };

/** Test ortamının mükellef listesi: listede olan vergi no e-Fatura alıcısıdır; davranışı GİB cevabını belirler. @param {{ data: any }} props */
function TestTaxpayers({ data }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY_TAXPAYER);
  const [editing, setEditing] = useState(null);
  const [errors, setErrors] = useState({});
  const done = (message) => () => {
    queryClient.invalidateQueries({ queryKey: invoiceKeys.all });
    toastSuccess(message);
    setForm(EMPTY_TAXPAYER);
    setEditing(null);
  };
  const save = useMutation({
    mutationFn: (body) => (editing ? apiPut(`/invoices/settings/test-taxpayers/${editing}`, body) : apiPost('/invoices/settings/test-taxpayers', body)),
    onSuccess: done(t('invoices.settings.taxpayerSaved')),
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      toastError(error.message);
    },
  });
  const remove = useMutation({ mutationFn: (id) => apiDelete(`/invoices/settings/test-taxpayers/${id}`), onSuccess: done(t('invoices.settings.taxpayerDeleted')), onError: (error) => toastError(error.message) });
  if (data.settings?.provider !== 'TEST') return null;
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(testTaxpayerSchema, form);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data);
  }
  const busy = save.isPending || remove.isPending;
  return (
    <Card title={t('invoices.settings.testTitle')} description={t('invoices.settings.testDescription')}>
      {data.testTaxpayers.length > 0 && (
        <ul className="mb-4 flex flex-col gap-2 text-sm">
          {data.testTaxpayers.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-item border border-line px-3 py-2">
              <span>
                <span className="font-semibold">{row.title}</span> · <span className="tabular-nums">{row.taxNumber}</span>
                <span className="block text-xs text-ink-muted">{row.alias}</span>
              </span>
              <span className="flex items-center gap-2">
                <Badge tone={row.behavior === 'ACCEPT' ? 'success' : 'warning'}>{t(`invoices.testBehavior.${row.behavior}`)}</Badge>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  icon="pencil"
                  onClick={() => {
                    setEditing(row.id);
                    setForm({ taxNumber: row.taxNumber, title: row.title, alias: row.alias, behavior: row.behavior });
                  }}
                  disabled={busy}
                >
                  {t('invoices.common.edit')}
                </Button>
                <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => remove.mutate(row.id)} disabled={busy}>
                  {t('invoices.common.delete')}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Input label={t('invoices.settings.taxNo')} inputMode="numeric" value={form.taxNumber} onChange={(event) => setForm((current) => ({ ...current, taxNumber: event.target.value }))} error={errors.taxNumber} disabled={busy} />
        <Input label={t('invoices.settings.legalName')} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} error={errors.title} disabled={busy} />
        <Input label={t('invoices.settings.alias')} placeholder="urn:mail:defaultpk@…" value={form.alias} onChange={(event) => setForm((current) => ({ ...current, alias: event.target.value }))} error={errors.alias} disabled={busy} />
        <Select
          label={t('invoices.settings.behavior')}
          options={TEST_TAXPAYER_BEHAVIORS.map((value) => ({ value, label: t(`invoices.testBehavior.${value}`) }))}
          value={form.behavior}
          onChange={(event) => setForm((current) => ({ ...current, behavior: event.target.value }))}
          disabled={busy}
        />
        <div className="flex gap-2 sm:col-span-4">
          <Button type="submit" size="sm" icon={editing ? 'check' : 'plus'} disabled={busy}>
            {editing ? t('common.save') : t('invoices.common.add')}
          </Button>
          {editing && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setEditing(null);
                setForm(EMPTY_TAXPAYER);
              }}
              disabled={busy}
            >
              {t('common.cancel')}
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
