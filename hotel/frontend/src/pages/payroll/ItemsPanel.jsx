import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PAYROLL_DEDUCTION_LINE_LABELS, payrollItemSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Checkbox, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost, withQuery } from '../../lib/api.js';
import { getIntlLocale } from '../../i18n/current.js';
import { formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { payrollKeys } from '../../lib/payroll.js';
import { useDebounced } from '../../lib/pos.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Elle girilebilen sistem kalemleri (diğerleri ücretten, puantajdan, çıkıştan, servis payından gelir). */
const MANUAL_SYSTEM = Object.freeze(['BONUS', 'MEAL', 'TRANSPORT', 'RETRO_PAY', 'OTHER_EARNING', 'OTHER_DEDUCTION']);
const PAGE_SIZE = 20;

/**
 * Ayın ek ödeme / kesinti kalemleri (modül 51): aylık bordroya ya da (runId ile) fark bordrosuna. Netten girilen
 * ödeme brüte çevrilir (çalışanın eline tam o tutar geçer); kesinti hep netten düşer.
 *
 * @param {{ year: number, month: number, runId?: string | null, locked?: boolean }} props
 */
export function ItemsPanel({ year, month, runId = null, locked = false }) {
  const t = useT();
  const can = useCan();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [year, month, runId]);
  const filters = { year, month, runId: runId ?? undefined, page, pageSize: PAGE_SIZE };
  const items = useQuery({ queryKey: payrollKeys.items(filters), queryFn: () => api(withQuery('/payroll/items', filters)), placeholderData: keepPreviousData });
  const remove = useMutation({
    mutationFn: (id) => apiDelete(`/payroll/items/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toastSuccess(t('payroll.items.deleted'));
    },
    onError: (error) => toastError(error.message),
  });
  const canEdit = can(PERMISSIONS.PAYROLL_MANAGE) && !locked;
  const columns = [
    { key: 'employee', header: t('payroll.common.employee'), render: (row) => row.employee },
    { key: 'element', header: t('payroll.items.colElement'), render: (row) => <span>{row.element.name}<span className="block text-xs text-ink-muted">{t(`payroll.items.source.${row.source}`)}{row.note ? ` · ${row.note}` : ''}</span></span> },
    { key: 'amount', header: t('payroll.common.amount'), className: 'text-right tabular-nums', render: (row) => `${row.element.kind === 'DEDUCTION' ? '− ' : ''}${formatMoney(row.amount)}${row.isNet && row.element.kind === 'EARNING' ? ` ${t('payroll.items.netSuffix')}` : ''}` },
    {
      key: 'action',
      header: '',
      className: 'text-right',
      render: (row) =>
        canEdit && row.source === 'MANUAL' ? (
          <Button type="button" size="sm" variant="ghost" icon="trash" disabled={remove.isPending} onClick={() => remove.mutate(row.id)}>
            {t('payroll.common.delete')}
          </Button>
        ) : null,
    },
  ];
  return (
    <Card
      title={runId ? t('payroll.items.supplementaryTitle') : t('payroll.items.title')}
      description={runId ? t('payroll.items.supplementaryDescription') : t('payroll.items.description', { lines: Object.keys(PAYROLL_DEDUCTION_LINE_LABELS).map((code) => t(`payroll.deductionLine.${code}`)).join(', ').toLocaleLowerCase(getIntlLocale()) })}
      actions={
        canEdit && (
          <Button type="button" size="sm" icon="plus" onClick={() => setAdding(true)}>
            {t('payroll.items.add')}
          </Button>
        )
      }
    >
      <DataTable columns={columns} rows={items.data?.items} meta={items.data?.meta} isLoading={items.isPending} isFetching={items.isFetching} error={items.isError ? items.error : null} onRetry={() => items.refetch()} onPageChange={setPage} emptyTitle={t('payroll.items.empty')} />
      {adding && <ItemDialog year={year} month={month} runId={runId} onClose={() => setAdding(false)} />}
    </Card>
  );
}

/** @param {{ year: number, month: number, runId: string | null, onClose: () => void }} props */
function ItemDialog({ year, month, runId, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [employeeText, setEmployeeText] = useState('');
  const search = useDebounced(employeeText);
  const [values, setValues] = useState({ employeeId: '', elementId: '', amount: '', isNet: false, note: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const elements = useQuery({ queryKey: payrollKeys.elements, queryFn: () => api('/payroll/elements') });
  const people = useQuery({ queryKey: payrollKeys.attendance({ year, month, search, page: 1, pageSize: 20 }), queryFn: () => api(withQuery('/payroll/attendance', { year, month, search: search || undefined, page: 1, pageSize: 20 })) });
  const usable = (elements.data ?? []).filter((row) => row.isActive && (!row.system || MANUAL_SYSTEM.includes(row.code)));
  const element = usable.find((row) => row.id === values.elementId);
  const save = useMutation({
    mutationFn: (body) => apiPost('/payroll/items', body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toastSuccess(t('payroll.items.added'));
      onClose();
    },
    onError: (error) => {
      setServerError(error);
      if (error.details?.fields) setErrors(error.details.fields);
    },
  });
  const submit = (event) => {
    event.preventDefault();
    const checked = validateWith(payrollItemSchema, { year, month, runId, ...values, note: values.note || null });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data);
  };
  return (
    <Modal
      open
      title={t('payroll.items.add')}
      onClose={save.isPending ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="item-form" icon="check" disabled={save.isPending}>
            {t('payroll.items.submit')}
          </Button>
        </>
      }
    >
      <form id="item-form" noValidate onSubmit={submit} className="flex flex-col gap-3">
        {serverError && <Alert tone="danger">{serverError.message}</Alert>}
        <Input label={t('payroll.items.searchEmployee')} value={employeeText} onChange={(event) => setEmployeeText(event.target.value)} placeholder={t('payroll.common.nameOrCode')} />
        <Select label={t('payroll.common.employee')} options={[{ value: '', label: t('payroll.common.choose') }, ...(people.data?.items ?? []).map((row) => ({ value: row.employeeId, label: `${row.code} · ${row.name} (${row.department})` }))]} value={values.employeeId} onChange={(event) => setValues((current) => ({ ...current, employeeId: event.target.value }))} error={errors.employeeId} />
        <Select label={t('payroll.items.colElement')} options={[{ value: '', label: t('payroll.common.choose') }, ...usable.map((row) => ({ value: row.id, label: row.kind === 'DEDUCTION' ? t('payroll.items.deductionOption', { name: row.name }) : row.name }))]} value={values.elementId} onChange={(event) => setValues((current) => ({ ...current, elementId: event.target.value }))} error={errors.elementId} />
        <Input label={t('payroll.common.amount')} inputMode="decimal" value={values.amount} onChange={(event) => setValues((current) => ({ ...current, amount: event.target.value }))} error={errors.amount} />
        {element?.kind === 'EARNING' && <Checkbox label={t('payroll.items.isNet')} checked={values.isNet} onChange={(event) => setValues((current) => ({ ...current, isNet: event.target.checked }))} />}
        {element?.exemption === 'MEAL' && <p className="text-xs text-ink-muted">{t('payroll.items.mealHint')}</p>}
        <Input label={t('payroll.common.note')} value={values.note} onChange={(event) => setValues((current) => ({ ...current, note: event.target.value }))} error={errors.note} />
      </form>
    </Modal>
  );
}
