import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EMPLOYEE_PAYMENT_METHODS, MAX_PAYSLIPS_PER_PDF, payrollPaySchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, Input, Select } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { PAYROLL_RUN_STATUS_TONES, downloadAccountantFile, downloadBankFile, openPayrollPdf, payrollKeys, usePayrollLive } from '../../lib/payroll.js';
import { useDebounced } from '../../lib/pos.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ItemsPanel } from './ItemsPanel.jsx';

const PAGE_SIZE = 50;

/**
 * Bordro ekranı (modül 51): hesapla → onaya gönder (dört göz) → öde. Uyarılar: yeniden hesaplanmalı, parametre seti
 * teyitsiz, onay bekliyor / reddedildi. Toplamlar, departman icmali, personel satırları (hesap izi açılır), çıktılar
 * (bordro ve pusula PDF'i, banka ve müşavir Excel'i) ve ödemeler.
 */
export function RunPage() {
  usePayrollLive();
  const t = useT();
  const { runId } = useParams();
  const navigate = useNavigate();
  const can = useCan();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null);
  const [entryId, setEntryId] = useState(null);
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [departmentId, setDepartmentId] = useState('');
  const [unpaid, setUnpaid] = useState(false);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, departmentId, unpaid]);
  const run = useQuery({ queryKey: payrollKeys.run(runId), queryFn: () => api(`/payroll/runs/${runId}`) });
  const filters = { search: search || undefined, departmentId: departmentId || undefined, unpaid: unpaid ? 'true' : undefined, page, pageSize: PAGE_SIZE };
  const entries = useQuery({ queryKey: payrollKeys.entries(runId, filters), queryFn: () => api(withQuery(`/payroll/runs/${runId}/entries`, filters)), placeholderData: keepPreviousData, enabled: run.isSuccess && run.data.employeeCount > 0 });

  const useRunAction = (path, success) =>
    useMutation({
      mutationFn: () => apiPost(`/payroll/runs/${runId}/${path}`, {}),
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: payrollKeys.all });
        toastSuccess(success);
      },
      onError: (error) => toastError(error.message),
    });
  const calculate = useRunAction('calculate', t('payroll.run.calculated'));
  const submit = useRunAction('submit', t('payroll.run.submitted'));
  const remove = useMutation({
    mutationFn: () => apiDelete(`/payroll/runs/${runId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      navigate('/bordro');
    },
  });
  const exportFile = useMutation({
    mutationFn: async (kind) => {
      const data = await api(withQuery(`/payroll/runs/${runId}/export`, { kind }));
      if (kind === 'BANK') await downloadBankFile(data);
      else await downloadAccountantFile(data);
    },
    onError: (error) => toastError(error.message),
  });

  if (!run.isSuccess) return <QueryFallback query={run} errorTitle={t('payroll.run.loadFailed')} />;
  const data = run.data;
  const editable = data.status === 'DRAFT' || data.status === 'CALCULATED';
  const canManage = can(PERMISSIONS.PAYROLL_MANAGE);
  const busy = calculate.isPending || submit.isPending;
  const totals = data.totals;
  const insurance = Number(totals.employeeSgk) + Number(totals.employeeUnemployment) + Number(totals.employerSgk) + Number(totals.employerUnemployment) - Number(totals.discounts);
  const payslipPages = Math.max(1, Math.ceil(data.employeeCount / MAX_PAYSLIPS_PER_PDF));

  const columns = [
    {
      key: 'name',
      header: t('payroll.common.employee'),
      render: (row) => (
        <button type="button" className="block text-left hover:underline" onClick={() => setEntryId(row.id)}>
          <span className="block font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted">
            {row.code} · {t(`payroll.payBasis.${row.payBasis}`)} · {t('payroll.run.days', { days: row.sgkDays })}{row.missingDays ? ` ${t('payroll.run.missing', { days: row.missingDays })}` : ''}
          </span>
        </button>
      ),
    },
    { key: 'gross', header: t('payroll.runs.colGross'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.gross) },
    { key: 'insurance', header: t('payroll.run.colInsurance'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.insurance) },
    { key: 'taxes', header: t('payroll.run.colTaxes'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.taxes) },
    { key: 'net', header: t('payroll.accountantFile.net'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.net) },
    { key: 'deductions', header: t('payroll.run.colDeductions'), className: 'text-right tabular-nums', render: (row) => (Number(row.deductions) ? formatMoney(row.deductions) : '—') },
    { key: 'payable', header: t('payroll.runs.colPayable'), className: 'text-right tabular-nums font-semibold', render: (row) => formatMoney(row.payable) },
    { key: 'paid', header: t('payroll.employeeForm.paymentMethod'), render: (row) => (row.paidAt ? <Badge tone="success">{t('payroll.run.paid')}</Badge> : <span className="text-xs text-ink-muted">{t(`payroll.paymentMethod.${row.paymentMethod}`)}</span>) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={data.kind === 'MONTHLY' ? t('payroll.run.titleMonthly', { period: data.period }) : t('payroll.run.titleSupplementary', { period: data.period })}
        description={`${data.number} · ${t(`payroll.runKind.${data.kind}`)}${data.note ? ` · ${data.note}` : ''}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/bordro" className="self-center text-sm text-ink-muted hover:underline">
              ← {t('payroll.layout.runs')}
            </Link>
            {canManage && editable && (
              <Button type="button" variant={data.status === 'DRAFT' || data.stale ? 'primary' : 'outline'} icon="refresh" disabled={busy} onClick={() => calculate.mutate()}>
                {calculate.isPending ? t('payroll.run.calculating') : data.status === 'DRAFT' ? t('payroll.run.calculate') : t('payroll.run.recalculate')}
              </Button>
            )}
            {canManage && data.status === 'CALCULATED' && (
              <Button type="button" icon="send" disabled={busy || data.stale || !data.parameterSet?.verified} onClick={() => submit.mutate()}>
                {t('payroll.run.submit')}
              </Button>
            )}
            {can(PERMISSIONS.PAYROLL_PAY) && data.status === 'APPROVED' && Number(data.totals.paid) < Number(data.totals.payable) && (
              <Button type="button" icon="banknote" onClick={() => setDialog('pay')}>
                {t('payroll.run.pay')}
              </Button>
            )}
            {canManage && editable && (
              <Button type="button" variant="outline" icon="trash" onClick={() => setDialog('delete')}>
                {t('payroll.common.delete')}
              </Button>
            )}
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={PAYROLL_RUN_STATUS_TONES[data.status]}>{t(`payroll.runStatus.${data.status}`)}</Badge>
        {data.parameterSet && (
          <Badge tone={data.parameterSet.verified ? 'neutral' : 'warning'}>
            {data.parameterSet.label} · {data.parameterSet.verified ? t('payroll.run.verifiedBy', { name: data.parameterSet.verifiedBy }) : t('payroll.run.notVerified')}
          </Badge>
        )}
        {data.calculatedAt && <span className="text-xs text-ink-muted">{t('payroll.run.calculatedAt', { date: formatDate(data.calculatedAt), name: data.calculatedBy })}</span>}
        {data.approvedBy && <span className="text-xs text-ink-muted">{t('payroll.run.approvedBy', { name: data.approvedBy })}</span>}
      </div>

      {data.stale && editable && (
        <Alert tone="warning" title={t('payroll.runs.stale')}>
          {t('payroll.run.staleText')}
        </Alert>
      )}
      {!data.parameterSet && (
        <Alert tone="danger" title={t('payroll.run.noSetTitle')} action={<Link to="/bordro/ayarlar" className="text-sm font-semibold underline">{t('payroll.layout.settings')}</Link>}>
          {t('payroll.run.noSet')}
        </Alert>
      )}
      {data.parameterSet && !data.parameterSet.verified && data.status === 'CALCULATED' && (
        <Alert tone="warning" title={t('payroll.run.unverifiedTitle')} action={<Link to="/bordro/ayarlar" className="text-sm font-semibold underline">{t('payroll.settings.verify')}</Link>}>
          {t('payroll.run.unverified', { label: data.parameterSet.label })}
        </Alert>
      )}
      {data.status === 'PENDING_APPROVAL' && (
        <Alert tone="info" title={t('payroll.runStatus.PENDING_APPROVAL')}>
          {t('payroll.run.pending', { name: data.submittedBy })}
        </Alert>
      )}
      {data.approval?.status === 'DENIED' && data.status === 'CALCULATED' && (
        <Alert tone="danger" title={t('payroll.run.denied')}>
          {data.approval.decidedBy}: {data.approval.note ?? '—'}
        </Alert>
      )}

      {data.employeeCount > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <SummaryTile label={t('payroll.common.employee')} value={data.employeeCount} icon="users" />
          <SummaryTile label={t('payroll.runs.colGross')} value={formatMoney(totals.gross)} icon="coins" />
          <SummaryTile label={t('payroll.accountantFile.net')} value={formatMoney(totals.net)} hint={Number(totals.deductions) ? t('payroll.run.deductionHint', { amount: formatMoney(totals.deductions) }) : undefined} icon="wallet" />
          <SummaryTile label={t('payroll.runs.colPayable')} value={formatMoney(totals.payable)} hint={Number(totals.paid) ? t('payroll.run.paidHint', { amount: formatMoney(totals.paid) }) : undefined} icon="banknote" tone={data.status === 'APPROVED' && Number(totals.paid) < Number(totals.payable) ? 'warning' : 'neutral'} />
          <SummaryTile label={t('payroll.run.insuranceTile')} value={formatMoney(insurance)} hint={Number(totals.discounts) ? t('payroll.run.discountHint', { amount: formatMoney(totals.discounts) }) : undefined} icon="building" />
          <SummaryTile label={t('payroll.runs.colCost')} value={formatMoney(totals.cost)} hint={t('payroll.run.taxHint', { gv: formatMoney(totals.gv), dv: formatMoney(totals.dv) })} icon="chart" />
        </div>
      )}

      {data.kind === 'SUPPLEMENTARY' && <ItemsPanel year={data.year} month={data.month} runId={data.id} locked={!editable} />}

      {data.employeeCount > 0 && (
        <Card
          title={t('payroll.run.outputs')}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" icon="fileText" onClick={() => openPayrollPdf(runId, { kind: 'PAYROLL', departmentId }, `${data.number}-bordro`)}>
                {t('payroll.run.payrollPdf')}
              </Button>
              {Array.from({ length: payslipPages }, (_, index) => (
                <Button key={index} type="button" size="sm" variant="outline" icon="fileText" onClick={() => openPayrollPdf(runId, { kind: 'PAYSLIPS', departmentId, page: index + 1 }, `${data.number}-pusula-${index + 1}`)}>
                  {t('payroll.run.payslips')}{payslipPages > 1 ? ` ${index + 1}` : ''}
                </Button>
              ))}
              <Button type="button" size="sm" variant="outline" icon="download" disabled={exportFile.isPending} onClick={() => exportFile.mutate('BANK')}>
                {t('payroll.run.bankList')}
              </Button>
              <Button type="button" size="sm" variant="outline" icon="download" disabled={exportFile.isPending} onClick={() => exportFile.mutate('ACCOUNTANT')}>
                {t('payroll.run.accountantExcel')}
              </Button>
            </div>
          }
        >
          {data.status !== 'APPROVED' && <p className="mb-3 text-xs text-ink-muted">{t('payroll.run.draftHint')}</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-muted">
                  <th className="py-1.5 pr-3">{t('payroll.run.colDepartmentSummary')}</th>
                  <th className="py-1.5 pr-3 text-right">{t('payroll.common.employee')}</th>
                  <th className="py-1.5 pr-3 text-right">{t('payroll.runs.colGross')}</th>
                  <th className="py-1.5 pr-3 text-right">{t('payroll.accountantFile.net')}</th>
                  <th className="py-1.5 pr-3 text-right">{t('payroll.runs.colPayable')}</th>
                  <th className="py-1.5 pr-3 text-right">{t('payroll.run.colCost')}</th>
                </tr>
              </thead>
              <tbody>
                {data.departments.map((row) => (
                  <tr key={row.departmentId} className="border-t border-line">
                    <td className="py-2 pr-3">
                      <button type="button" className="hover:underline" onClick={() => setDepartmentId((current) => (current === row.departmentId ? '' : row.departmentId))}>
                        {row.name}
                        {departmentId === row.departmentId ? ' ✓' : ''}
                      </button>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{row.count}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatMoney(row.gross)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatMoney(row.net)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatMoney(row.payable)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatMoney(row.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {data.employeeCount > 0 ? (
        <>
          <Toolbar>
            <Input label={t('payroll.common.search')} name="entry-search" placeholder={t('payroll.bankFile.name')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-52" />
            <Select label={t('payroll.common.department')} options={[{ value: '', label: t('payroll.common.all') }, ...data.departments.map((row) => ({ value: row.departmentId, label: row.name }))]} value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className="w-full sm:w-44" />
            {data.status === 'APPROVED' && <Checkbox label={t('payroll.run.onlyUnpaid')} checked={unpaid} onChange={(event) => setUnpaid(event.target.checked)} />}
          </Toolbar>
          <DataTable columns={columns} rows={entries.data?.items} meta={entries.data?.meta} isLoading={entries.isPending} isFetching={entries.isFetching} error={entries.isError ? entries.error : null} onRetry={() => entries.refetch()} onPageChange={setPage} emptyTitle={t('payroll.run.emptyMatch')} />
        </>
      ) : (
        data.status === 'DRAFT' && (
          <Alert tone="info" title={t('payroll.run.notCalculatedTitle')}>
            {t('payroll.run.notCalculated')}
          </Alert>
        )
      )}

      {data.payments.length > 0 && (
        <Card title={t('payroll.run.payments')}>
          <ul className="flex flex-col gap-2 text-sm">
            {data.payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap justify-between gap-2 border-t border-line pt-2 first:border-0 first:pt-0">
                <span>
                  {formatDate(payment.date)} · {t(`payroll.paymentMethod.${payment.method}`)} · {payment.account} · {t('payroll.run.paymentCount', { count: payment.count })}
                </span>
                <span className="font-semibold tabular-nums">{formatMoney(payment.amount)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {entryId && <EntryDialog runId={runId} entryId={entryId} onClose={() => setEntryId(null)} />}
      {dialog === 'pay' && <PayDialog run={data} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog === 'delete'}
        title={t('payroll.run.deleteTitle')}
        message={data.kind === 'SUPPLEMENTARY' ? t('payroll.run.deleteSupplementary') : t('payroll.run.deleteMonthly')}
        isPending={remove.isPending}
        error={remove.error}
        onConfirm={() => remove.mutate()}
        onClose={() => {
          remove.reset();
          setDialog(null);
        }}
      />
    </div>
  );
}

/** Satırın ayrıntısı: kalemler, yasal kesintiler, diğer kesintiler, hesap izi, pusula. */
function EntryDialog({ runId, entryId, onClose }) {
  const t = useT();
  const entry = useQuery({ queryKey: payrollKeys.entry(runId, entryId), queryFn: () => api(`/payroll/runs/${runId}/entries/${entryId}`) });
  const row = (label, value, strong = false) => (
    <div className={`flex justify-between gap-4 border-t border-line py-1.5 first:border-0 ${strong ? 'font-semibold text-ink' : ''}`}>
      <span className="text-ink-muted">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
  return (
    <Modal open size="lg" title={entry.data ? `${entry.data.code} · ${entry.data.name}` : t('payroll.entry.title')} onClose={onClose}>
      {!entry.isSuccess ? (
        <QueryFallback query={entry} errorTitle={t('payroll.entry.loadFailed')} />
      ) : (
        <div className="flex flex-col gap-5 text-sm">
          <p className="text-ink-muted">
            {t('payroll.entry.summary', { position: entry.data.position, basis: t(`payroll.payBasis.${entry.data.payBasis}`), insurance: t(`payroll.insuranceType.${entry.data.insuranceType}`), days: entry.data.sgkDays })}
            {entry.data.missingDays ? ` · ${t('payroll.entry.missing', { days: entry.data.missingDays, reason: entry.data.missingReasonLabel })}` : ''}
            {entry.data.incentiveCode ? ` · ${t('payroll.entry.incentive', { code: entry.data.incentiveCode })}` : ''}
          </p>
          <section>
            <h3 className="mb-1 font-bold text-ink">{t('payroll.entry.earnings')}</h3>
            {entry.data.lines
              .filter((line) => line.kind === 'EARNING')
              .map((line, index) => (
                <div key={index}>{row(`${line.label}${line.quantity ? ` (${line.quantity})` : ''}${line.isNet ? ` · ${t('payroll.entry.fromNet')}` : ''}`, formatMoney(line.amount))}</div>
              ))}
            {row(t('payroll.entry.totalGross'), formatMoney(entry.data.gross), true)}
          </section>
          <section>
            <h3 className="mb-1 font-bold text-ink">{t('payroll.entry.statutory')}</h3>
            {row(`${t('payroll.entry.pek')}${entry.data.trace?.pekAtFloor ? ` ${t('payroll.entry.floor')}` : entry.data.trace?.pekAtCeiling ? ` ${t('payroll.entry.ceiling')}` : ''}`, formatMoney(entry.data.pek))}
            {row(t('payroll.entry.employeeSgk'), formatMoney(entry.data.employeeSgk))}
            {row(t('payroll.entry.employeeUnemployment'), formatMoney(entry.data.employeeUnemployment))}
            {Number(entry.data.trace?.disabilityDeduction) > 0 && row(t('payroll.entry.disability'), formatMoney(entry.data.trace.disabilityDeduction))}
            {row(t('payroll.employee.colGvBase'), formatMoney(entry.data.gvBase))}
            {row(t('payroll.entry.gvCumulative'), `${formatMoney(entry.data.gvBefore)} → ${formatMoney(entry.data.trace?.gvAfter)}`)}
            {row(t('payroll.accountantFile.gvComputed'), formatMoney(entry.data.gvComputed))}
            {row(t('payroll.entry.minWageGv'), `− ${formatMoney(entry.data.minWageGvExemption)}`)}
            {row(t('payroll.accountantFile.gvPayable'), formatMoney(entry.data.gvPayable))}
            {row(t('payroll.entry.stampDuty'), `${formatMoney(entry.data.dvComputed)} − ${formatMoney(entry.data.minWageDvExemption)} = ${formatMoney(entry.data.dvPayable)}`)}
            {row(t('payroll.entry.netPay'), formatMoney(entry.data.net), true)}
          </section>
          {entry.data.lines.some((line) => line.kind === 'DEDUCTION') && (
            <section>
              <h3 className="mb-1 font-bold text-ink">{t('payroll.entry.otherDeductions')}</h3>
              {entry.data.lines
                .filter((line) => line.kind === 'DEDUCTION')
                .map((line, index) => (
                  <div key={index}>{row(line.label, `− ${formatMoney(line.amount)}`)}</div>
                ))}
              {entry.data.trace?.shortfall?.length > 0 && <p className="mt-1 text-xs text-sec-strong">{t('payroll.entry.shortfall')}</p>}
            </section>
          )}
          <section>
            {row(t('payroll.runs.colPayable'), formatMoney(entry.data.payable), true)}
            <h3 className="mb-1 mt-4 font-bold text-ink">{t('payroll.entry.employer')}</h3>
            {row(t('payroll.entry.employerSgk'), formatMoney(entry.data.employerSgk))}
            {row(t('payroll.entry.employerUnemployment'), formatMoney(entry.data.employerUnemployment))}
            {Number(entry.data.treasuryDiscount) > 0 && row(t('payroll.entry.treasury', { points: Number(entry.data.trace?.treasuryPoints ?? 0).toLocaleString(getIntlLocale()) }), `− ${formatMoney(entry.data.treasuryDiscount)}`)}
            {Number(entry.data.incentiveDiscount) > 0 && row(t('payroll.entry.incentiveDiscount', { code: entry.data.incentiveCode }), `− ${formatMoney(entry.data.incentiveDiscount)}`)}
            {row(t('payroll.runs.colCost'), formatMoney(entry.data.employerCost), true)}
          </section>
          <p className="text-xs text-ink-muted">{t('payroll.entry.parameterSet', { label: entry.data.trace?.parameterSet ?? '' })}</p>
          <div>
            <Button type="button" size="sm" variant="outline" icon="fileText" onClick={() => openPayrollPdf(runId, { kind: 'PAYSLIPS', employeeId: entry.data.employeeId }, `pusula-${entry.data.code}`)}>
              {t('payroll.entry.payslip')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Maaş ödemesi: yöntem (banka / elden), hesap, gün. */
function PayDialog({ run, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { today } = useHotelToday();
  const [values, setValues] = useState({ method: 'BANK', treasuryAccountId: '', date: today });
  const [error, setError] = useState(null);
  const accounts = useQuery({ queryKey: ['accounting', 'treasury', 'payroll-picker'], queryFn: () => api(withQuery('/accounting/treasury', { pageSize: 100, page: 1 })) });
  const pay = useMutation({
    mutationFn: (body) => apiPost(`/payroll/runs/${run.id}/pay`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toastSuccess(t('payroll.pay.saved'));
      onClose();
    },
    onError: setError,
  });
  const kind = values.method === 'BANK' ? 'BANK' : 'CASH';
  const options = (accounts.data?.items ?? []).filter((row) => row.isActive && row.kind === kind);
  const submit = (event) => {
    event.preventDefault();
    const checked = validateWith(payrollPaySchema, values);
    if (!checked.ok) return setError({ message: Object.values(checked.errors)[0] });
    pay.mutate(checked.data);
  };
  return (
    <Modal
      open
      title={t('payroll.pay.title', { number: run.number })}
      onClose={pay.isPending ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={pay.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="pay-form" icon="banknote" disabled={pay.isPending}>
            {pay.isPending ? t('common.saving') : t('payroll.pay.submit')}
          </Button>
        </>
      }
    >
      <form id="pay-form" noValidate onSubmit={submit} className="flex flex-col gap-3">
        {error && <Alert tone="danger">{error.message}</Alert>}
        {accounts.isError && <Alert tone="warning">{t('payroll.pay.accountsFailed')}</Alert>}
        <Select label={t('payroll.serviceCharge.method')} options={EMPLOYEE_PAYMENT_METHODS.map((value) => ({ value, label: t(`payroll.paymentMethod.${value}`) }))} value={values.method} onChange={(event) => setValues((current) => ({ ...current, method: event.target.value, treasuryAccountId: '' }))} />
        <Select label={kind === 'BANK' ? t('payroll.pay.bankAccount') : t('payroll.pay.cashAccount')} options={[{ value: '', label: t('payroll.common.choose') }, ...options.map((row) => ({ value: row.id, label: `${row.name} (${row.currency})` }))]} value={values.treasuryAccountId} onChange={(event) => setValues((current) => ({ ...current, treasuryAccountId: event.target.value }))} />
        <Input label={t('payroll.dialogs.paidOn')} type="date" value={values.date} max={today} onChange={(event) => setValues((current) => ({ ...current, date: event.target.value }))} />
        <p className="text-xs text-ink-muted">{t('payroll.pay.hint')}</p>
      </form>
    </Modal>
  );
}
