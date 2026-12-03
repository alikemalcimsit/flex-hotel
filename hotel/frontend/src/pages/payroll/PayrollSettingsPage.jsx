import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PAY_ELEMENT_EXEMPTIONS, PAY_ELEMENT_KINDS, PAYROLL_SECTORS, departmentSchema, payElementSchema, payrollSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, Input, Select } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost, apiPut } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { payrollKeys } from '../../lib/payroll.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ParameterSetDialog } from './ParameterSetDialog.jsx';

/**
 * Bordro ayarları (modül 51): işyeri, yasal parametre setleri (hazır setleri yükleme, düzeltme, teyit), ödeme /
 * kesinti kalemleri, departmanlar. Görmek `payroll.view`, değiştirmek `payroll.setup`.
 */
export function PayrollSettingsPage() {
  const can = useCan();
  const canSetup = can(PERMISSIONS.PAYROLL_SETUP);
  return (
    <div className="flex flex-col gap-6">
      <ParametersCard canSetup={canSetup} />
      <div className="grid gap-6 xl:grid-cols-2">
        <WorkplaceCard canSetup={canSetup} />
        <DepartmentsCard canSetup={canSetup} />
      </div>
      <ElementsCard canSetup={canSetup} />
    </div>
  );
}

function useSave(request, success, onDone) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toastSuccess(success);
      onDone?.();
    },
    onError: (error) => toastError(error.message),
  });
}

function ParametersCard({ canSetup }) {
  const t = useT();
  const query = useQuery({ queryKey: payrollKeys.parameters, queryFn: () => api('/payroll/parameters') });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const load = useSave(() => apiPost('/payroll/parameters/catalog', {}), t('payroll.settings.catalogLoaded'));
  const verify = useSave(({ id, verified }) => apiPost(`/payroll/parameters/${id}/verify`, { verified }), t('payroll.settings.verifyUpdated'));
  const remove = useSave((id) => apiDelete(`/payroll/parameters/${id}`), t('payroll.settings.setDeleted'), () => setDeleting(null));
  if (!query.isSuccess) return <QueryFallback query={query} errorTitle={t('payroll.settings.parametersLoadFailed')} />;
  const { items, catalog } = query.data;
  return (
    <Card
      title={t('payroll.settings.parametersTitle')}
      description={t('payroll.settings.parametersDescription')}
      actions={
        canSetup && (
          <div className="flex flex-wrap gap-2">
            {catalog.length > 0 && (
              <Button type="button" size="sm" icon="download" disabled={load.isPending} onClick={() => load.mutate()}>
                {t('payroll.settings.loadCatalog', { count: catalog.length })}
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" icon="plus" onClick={() => setEditing({ template: items[0] ?? null })}>
              {t('payroll.settings.newSet')}
            </Button>
          </div>
        )
      }
    >
      {items.length === 0 && (
        <Alert tone="warning" title={t('payroll.settings.noSetTitle')}>
          {t('payroll.settings.noSet')}
        </Alert>
      )}
      {catalog.length > 0 && items.length > 0 && <p className="mb-3 text-sm text-ink-muted">{t('payroll.settings.newCatalog', { labels: catalog.map((row) => row.label).join(', ') })}</p>}
      <ul className="flex flex-col">
        {items.map((set) => (
          <li key={set.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-3 first:border-0">
            <span className="flex flex-col">
              <span className="font-semibold text-ink">
                {set.label} <span className="font-normal text-ink-muted">· {t('payroll.settings.validFrom', { date: formatDate(set.validFrom) })}</span>
              </span>
              <span className="text-xs text-ink-muted">
                {t('payroll.settings.setSummary', { minWage: formatMoney(set.values.minWageGross), sgkCeiling: formatMoney(Number(set.values.sgkCeilingDaily) * 30), severance: formatMoney(set.values.severanceCeiling) })}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-2">
              {set.verifiedAt ? <Badge tone="success">{t('payroll.settings.verifiedBy', { name: set.verifiedBy })}</Badge> : <Badge tone="warning">{t('payroll.settings.notVerified')}</Badge>}
              {set.locked && <Badge tone="neutral">{t('payroll.settings.locked')}</Badge>}
              <Button type="button" size="sm" variant="ghost" icon="eye" onClick={() => setEditing({ set, readOnly: !canSetup || set.locked })}>
                {canSetup && !set.locked ? t('payroll.settings.edit') : t('payroll.settings.view')}
              </Button>
              {canSetup && (
                <Button type="button" size="sm" variant={set.verifiedAt ? 'ghost' : 'primary'} icon="check" disabled={verify.isPending || (set.locked && set.verifiedAt)} onClick={() => verify.mutate({ id: set.id, verified: !set.verifiedAt })}>
                  {set.verifiedAt ? t('payroll.settings.unverify') : t('payroll.settings.verify')}
                </Button>
              )}
              {canSetup && !set.locked && (
                <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => setDeleting(set)}>
                  {t('payroll.common.delete')}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {editing && (editing.readOnly ? <ParameterView set={editing.set} onClose={() => setEditing(null)} /> : <ParameterSetDialog set={editing.set} template={editing.template} onClose={() => setEditing(null)} />)}
      <ConfirmDialog open={Boolean(deleting)} title={t('payroll.settings.deleteSetTitle')} message={t('payroll.settings.deleteSetMessage', { label: deleting?.label ?? '' })} isPending={remove.isPending} onConfirm={() => remove.mutate(deleting.id)} onClose={() => setDeleting(null)} />
    </Card>
  );
}

/** Kilitli / salt okunur setin değerleri. */
function ParameterView({ set, onClose }) {
  const t = useT();
  const v = set.values;
  const locale = getIntlLocale();
  const pct = (value) => t('payroll.settings.percent', { value: (Number(value) * 100).toLocaleString(locale, { maximumFractionDigits: 3 }) });
  const rows = [
    [t('payroll.settings.viewMinWage'), formatMoney(v.minWageGross)],
    [t('payroll.settings.viewSgkLimits'), `${formatMoney(v.sgkFloorDaily)} / ${formatMoney(v.sgkCeilingDaily)}`],
    [t('payroll.settings.viewEmployeeRates'), `${pct(v.rates.NORMAL.employeeSgk)} + ${pct(v.rates.NORMAL.employeeUnemployment)}`],
    [t('payroll.settings.viewEmployerRates'), `${pct(v.rates.NORMAL.employerSgk)} + ${pct(v.rates.NORMAL.employerUnemployment)}`],
    [t('payroll.settings.viewRetiredRates'), `${pct(v.rates.RETIRED.employeeSgk)} / ${pct(v.rates.RETIRED.employerSgk)}`],
    [t('payroll.settings.viewTreasury'), t('payroll.settings.viewTreasuryValue', { general: Number(v.treasuryPoints.GENERAL).toLocaleString(locale), manufacturing: Number(v.treasuryPoints.MANUFACTURING).toLocaleString(locale) })],
    [t('payroll.settings.viewIncomeTax'), v.taxBrackets.map((row) => `${row.upTo ? formatMoney(row.upTo) : t('payroll.settings.viewAbove')} ${pct(row.rate)}`).join(' · ')],
    [t('payroll.settings.viewStampDuty'), t('payroll.settings.viewPermille', { value: (Number(v.stampDutyRate) * 1000).toLocaleString(locale) })],
    [t('payroll.settings.viewMeal'), `${formatMoney(v.mealGvDaily)} / ${formatMoney(v.mealSgkDaily)}`],
    [t('payroll.settings.viewTransport'), formatMoney(v.transportGvDaily)],
    [t('payroll.settings.viewDisability'), `${formatMoney(v.disability['1'])} / ${formatMoney(v.disability['2'])} / ${formatMoney(v.disability['3'])}`],
    [t('payroll.parameters.severanceCeiling'), formatMoney(v.severanceCeiling)],
    ['BES', pct(v.besRate)],
  ];
  return (
    <Modal open size="lg" title={set.label} onClose={onClose}>
      <dl className="flex flex-col text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 border-t border-line py-1.5 first:border-0">
            <dt className="text-ink-muted">{label}</dt>
            <dd className="text-right tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {set.sources?.length > 0 && (
        <ul className="mt-4 list-disc pl-4 text-xs text-ink-muted">
          {set.sources.map((source, index) => (
            <li key={index}>{source.url ? <a href={source.url} target="_blank" rel="noreferrer" className="underline">{source.label}</a> : source.label}</li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function WorkplaceCard({ canSetup }) {
  const t = useT();
  const query = useQuery({ queryKey: payrollKeys.settings, queryFn: () => api('/payroll/settings') });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (query.isSuccess) setForm({ workplaceName: query.data.workplaceName ?? '', sgkWorkplaceNo: query.data.sgkWorkplaceNo ?? '', taxOffice: query.data.taxOffice ?? '', taxNumber: query.data.taxNumber ?? '', sector: query.data.sector, treasuryDiscount: query.data.treasuryDiscount });
  }, [query.isSuccess, query.data]);
  const save = useSave((body) => apiPut('/payroll/settings', body), t('payroll.settings.workplaceSaved'));
  if (!query.isSuccess || !form) return <QueryFallback query={query} errorTitle={t('payroll.settings.settingsLoadFailed')} />;
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = (event) => {
    event.preventDefault();
    const checked = validateWith(payrollSettingsSchema, { ...form, expectedUpdatedAt: query.data.updatedAt });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data);
  };
  return (
    <Card title={t('payroll.settings.workplace')} description={t('payroll.settings.workplaceDescription')}>
      <form noValidate onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Input label={t('payroll.settings.workplaceName')} value={form.workplaceName} onChange={set('workplaceName')} error={errors.workplaceName} disabled={!canSetup} />
        <Input label={t('payroll.settings.sgkWorkplaceNo')} value={form.sgkWorkplaceNo} onChange={set('sgkWorkplaceNo')} error={errors.sgkWorkplaceNo} disabled={!canSetup} />
        <Input label={t('payroll.settings.taxOffice')} value={form.taxOffice} onChange={set('taxOffice')} error={errors.taxOffice} disabled={!canSetup} />
        <Input label={t('payroll.settings.taxNumber')} value={form.taxNumber} onChange={set('taxNumber')} error={errors.taxNumber} disabled={!canSetup} />
        <Select label={t('payroll.settings.sector')} options={PAYROLL_SECTORS.map((value) => ({ value, label: t(`payroll.sector.${value}`) }))} value={form.sector} onChange={set('sector')} disabled={!canSetup} />
        <div className="pt-6">
          <Checkbox label={t('payroll.settings.treasuryDiscount')} hint={t('payroll.settings.treasuryDiscountHint')} checked={form.treasuryDiscount} onChange={set('treasuryDiscount')} disabled={!canSetup} />
        </div>
        {canSetup && (
          <div className="sm:col-span-2">
            <Button type="submit" icon="check" disabled={save.isPending}>
              {t('common.save')}
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}

function DepartmentsCard({ canSetup }) {
  const t = useT();
  const query = useQuery({ queryKey: payrollKeys.departments, queryFn: () => api('/payroll/departments') });
  const [editing, setEditing] = useState(null);
  if (!query.isSuccess) return <QueryFallback query={query} errorTitle={t('payroll.settings.departmentsLoadFailed')} />;
  return (
    <Card
      title={t('payroll.serviceCharge.departments')}
      actions={
        canSetup && (
          <Button type="button" size="sm" variant="outline" icon="plus" onClick={() => setEditing({})}>
            {t('payroll.common.department')}
          </Button>
        )
      }
    >
      {query.data.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('payroll.settings.noDepartments')}</p>
      ) : (
        <ul className="flex flex-col text-sm">
          {query.data.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 border-t border-line py-2 first:border-0">
              <span>
                <span className="font-semibold text-ink">{row.name}</span> <span className="text-xs text-ink-muted">{t('payroll.settings.departmentMeta', { code: row.code, count: row.employeeCount })}{row.isActive ? '' : ` · ${t('payroll.settings.inactive')}`}</span>
              </span>
              {canSetup && (
                <Button type="button" size="sm" variant="ghost" icon="pencil" onClick={() => setEditing(row)}>
                  {t('payroll.settings.editButton')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <SimpleDialog title={editing.id ? t('payroll.settings.editDepartment') : t('payroll.settings.addDepartment')} schema={departmentSchema} initial={{ code: editing.code ?? '', name: editing.name ?? '', isActive: editing.isActive ?? true }} fields={[['code', t('payroll.settings.code')], ['name', t('payroll.parameters.label')]]} checkbox={['isActive', t('payroll.settings.active')]} request={(body) => (editing.id ? apiPut(`/payroll/departments/${editing.id}`, body) : apiPost('/payroll/departments', body))} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function ElementsCard({ canSetup }) {
  const t = useT();
  const query = useQuery({ queryKey: payrollKeys.elements, queryFn: () => api('/payroll/elements') });
  const [editing, setEditing] = useState(null);
  if (!query.isSuccess) return <QueryFallback query={query} errorTitle={t('payroll.settings.elementsLoadFailed')} />;
  const flag = (value) => (value ? '✓' : '—');
  return (
    <Card
      title={t('payroll.settings.elementsTitle')}
      description={t('payroll.settings.elementsDescription')}
      actions={
        canSetup && (
          <Button type="button" size="sm" variant="outline" icon="plus" onClick={() => setEditing({})}>
            {t('payroll.items.colElement')}
          </Button>
        )
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-muted">
              <th className="py-1.5 pr-3">{t('payroll.items.colElement')}</th>
              <th className="py-1.5 pr-3">{t('payroll.runs.kind')}</th>
              <th className="py-1.5 pr-3 text-center">SGK</th>
              <th className="py-1.5 pr-3 text-center">{t('payroll.settings.colGv')}</th>
              <th className="py-1.5 pr-3 text-center">{t('payroll.settings.colDv')}</th>
              <th className="py-1.5 pr-3">{t('payroll.settings.exemption')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {query.data.map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="py-2 pr-3">
                  <span className="font-semibold text-ink">{row.name}</span> <span className="text-xs text-ink-muted">{row.code}{row.system ? ` · ${t('payroll.settings.system')}` : ''}{row.isActive ? '' : ` · ${t('payroll.settings.inactive')}`}</span>
                </td>
                <td className="py-2 pr-3">{t(`payroll.elementKind.${row.kind}`)}</td>
                <td className="py-2 pr-3 text-center">{flag(row.sgk)}</td>
                <td className="py-2 pr-3 text-center">{flag(row.gv)}</td>
                <td className="py-2 pr-3 text-center">{flag(row.dv)}</td>
                <td className="py-2 pr-3">{row.exemption === 'NONE' ? '—' : t(`payroll.exemption.${row.exemption}`)}</td>
                <td className="py-2 text-right">
                  {canSetup && !row.system && (
                    <Button type="button" size="sm" variant="ghost" icon="pencil" onClick={() => setEditing(row)}>
                      {t('payroll.settings.editButton')}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <SimpleDialog
          title={editing.id ? t('payroll.settings.editElement') : t('payroll.items.add')}
          schema={payElementSchema}
          initial={{ code: editing.code ?? '', name: editing.name ?? '', kind: editing.kind ?? 'EARNING', sgk: editing.sgk ?? true, gv: editing.gv ?? true, dv: editing.dv ?? true, exemption: editing.exemption ?? 'NONE', isActive: editing.isActive ?? true }}
          fields={[['code', t('payroll.settings.code'), Boolean(editing.id)], ['name', t('payroll.parameters.label')]]}
          selects={[
            ['kind', t('payroll.runs.kind'), PAY_ELEMENT_KINDS.map((value) => ({ value, label: t(`payroll.elementKind.${value}`) }))],
            ['exemption', t('payroll.settings.exemption'), PAY_ELEMENT_EXEMPTIONS.map((value) => ({ value, label: t(`payroll.exemption.${value}`) }))],
          ]}
          checkboxes={[['sgk', t('payroll.settings.subjectSgk')], ['gv', t('payroll.settings.subjectGv')], ['dv', t('payroll.settings.subjectDv')], ['isActive', t('payroll.settings.active')]]}
          request={(body) => (editing.id ? apiPut(`/payroll/elements/${editing.id}`, body) : apiPost('/payroll/elements', body))}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

/** Küçük ayar formu: metin alanları, seçimler, kutular. */
function SimpleDialog({ title, schema, initial, fields = [], selects = [], checkbox = null, checkboxes = [], request, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const save = useMutation({
    mutationFn: request,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toastSuccess(t('payroll.settings.saved'));
      onClose();
    },
    onError: setServerError,
  });
  const boxes = checkbox ? [checkbox, ...checkboxes] : checkboxes;
  const submit = (event) => {
    event.preventDefault();
    const checked = validateWith(schema, values);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data);
  };
  return (
    <Modal
      open
      title={title}
      onClose={save.isPending ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="simple-settings-form" icon="check" disabled={save.isPending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="simple-settings-form" noValidate onSubmit={submit} className="flex flex-col gap-3">
        {serverError && <Alert tone="danger">{serverError.message}</Alert>}
        {fields.map(([key, label, disabled]) => (
          <Input key={key} label={label} value={values[key]} disabled={disabled} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} error={errors[key]} />
        ))}
        {selects.map(([key, label, options]) => (
          <Select key={key} label={label} options={options} value={values[key]} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} error={errors[key]} />
        ))}
        {boxes.map(([key, label]) => (
          <Checkbox key={key} label={label} checked={values[key]} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.checked }))} />
        ))}
      </form>
    </Modal>
  );
}
