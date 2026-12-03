import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { EMPLOYEE_STATUS_TONES, payrollKeys, periodLabel, usePayrollLive } from '../../lib/payroll.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { AdvanceDialog, GarnishmentDialog, IncentiveDialog, OpeningDialog, ReasonDialog, TerminationDialog } from './EmployeeDialogs.jsx';
import { EmployeeFormDialog } from './EmployeeFormDialog.jsx';
import { HrEmployeeCard } from '../hr/HrEmployeeCard.jsx';

/** Anahtar / değer satırı. */
function Field({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="font-medium text-ink">{children ?? '—'}</dd>
    </div>
  );
}

/** Küçük liste tablosu (kartın alt bölümleri). */
function MiniTable({ columns, rows, empty }) {
  if (!rows?.length) return <p className="text-sm text-ink-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-ink-muted">
            {columns.map((column) => (
              <th key={column.key} className={`py-1.5 pr-3 font-semibold ${column.className ?? ''}`}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-line">
              {columns.map((column) => (
                <td key={column.key} className={`py-2 pr-3 align-top ${column.className ?? ''}`}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Personel kartı (modül 51): kimlik, iş, ücret (izinle), teşvikler, avanslar, icra / nafaka, matrah devri ve işten
 * çıkış. Her yazma düğmesi izne göre görünür; sunucu aynı izinleri ayrıca denetler.
 */
export function EmployeePage() {
  usePayrollLive();
  const t = useT();
  const { employeeId } = useParams();
  const navigate = useNavigate();
  const can = useCan();
  const { today } = useHotelToday();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null);
  const query = useQuery({ queryKey: payrollKeys.employee(employeeId), queryFn: () => api(`/payroll/employees/${employeeId}`) });
  const canManage = can(PERMISSIONS.EMPLOYEES_MANAGE);
  const canPayroll = can(PERMISSIONS.PAYROLL_MANAGE);

  const remove = useMutation({
    mutationFn: () => apiDelete(`/payroll/employees/${employeeId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toastSuccess(t('payroll.employee.deleted'));
      navigate('/personel');
    },
  });
  const reinstate = useMutation({
    mutationFn: () => apiDelete(`/payroll/employees/${employeeId}/termination`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toastSuccess(t('payroll.employee.reinstated'));
      setDialog(null);
    },
    onError: (error) => toastError(error.message),
  });
  const removeIncentive = useMutation({
    mutationFn: (id) => apiDelete(`/payroll/employees/${employeeId}/incentives/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: payrollKeys.all }),
    onError: (error) => toastError(error.message),
  });

  if (!query.isSuccess) return <QueryFallback query={query} errorTitle={t('payroll.employee.loadFailed')} />;
  const employee = query.data;
  const withPay = 'iban' in employee;
  const active = employee.status === 'ACTIVE';
  const locale = getIntlLocale();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={employee.name}
        description={`${employee.code} · ${employee.department?.name ?? ''} · ${employee.position}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/personel" className="self-center text-sm text-ink-muted hover:underline">
              ← {t('payroll.employees.title')}
            </Link>
            {canManage && (
              <Button type="button" variant="outline" icon="pencil" onClick={() => setDialog('edit')}>
                {t('payroll.settings.editButton')}
              </Button>
            )}
            {canManage && canPayroll && active && (
              <Button type="button" variant="outline" icon="logout" onClick={() => setDialog('terminate')}>
                {t('payroll.employee.terminate')}
              </Button>
            )}
            {canManage && canPayroll && !active && (
              <Button type="button" variant="outline" icon="rotateCcw" onClick={() => setDialog('reinstate')}>
                {t('payroll.employee.reinstate')}
              </Button>
            )}
            {canManage && (
              <Button type="button" variant="outline" icon="trash" onClick={() => setDialog('delete')}>
                {t('payroll.common.delete')}
              </Button>
            )}
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={EMPLOYEE_STATUS_TONES[employee.status]}>{t(`payroll.employeeStatus.${employee.status}`)}</Badge>
        <Badge tone="neutral">{t(`payroll.insuranceType.${employee.insuranceType}`)}</Badge>
        {employee.disabilityDegree && <Badge tone="info">{t('payroll.employee.disabled', { degree: employee.disabilityDegree })}</Badge>}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t('payroll.employee.identityAndJob')}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <Field label={t('payroll.employee.nationalId')}>{employee.nationalId}</Field>
            <Field label={t('payroll.employee.nationality')}>{employee.nationality}</Field>
            <Field label={t('payroll.employeeForm.birthDate')}>{employee.birthDate ? formatDate(employee.birthDate) : null}</Field>
            <Field label={t('payroll.employeeForm.phone')}>{employee.phone}</Field>
            <Field label={t('payroll.employeeForm.email')}>{employee.email}</Field>
            <Field label={t('payroll.employeeForm.address')}>{employee.address}</Field>
            <Field label={t('payroll.employees.colHire')}>{formatDate(employee.hireDate)}</Field>
            <Field label={t('payroll.employee.userAccount')}>{employee.user ? `${employee.user.name} (${employee.user.email})` : null}</Field>
            <Field label={t('payroll.employeeForm.serviceChargePoints')}>{Number(employee.serviceChargePoints).toLocaleString(locale)}</Field>
            <Field label={t('payroll.common.note')}>{employee.notes}</Field>
          </dl>
        </Card>
        {withPay ? (
          <Card title={t('payroll.employeeForm.pay')}>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <Field label={employee.payBasis === 'NET' ? t('payroll.employeeForm.salaryNet') : t('payroll.employeeForm.salaryGross')}>
                <span className="tabular-nums">{formatMoney(employee.salary)}</span> <span className="text-xs text-ink-muted">{t(`payroll.payBasis.${employee.payBasis}`)}</span>
              </Field>
              <Field label={t('payroll.employeeForm.paymentMethod')}>{t(`payroll.paymentMethod.${employee.paymentMethod}`)}</Field>
              <Field label="IBAN">{employee.iban ? <span className="tabular-nums">{employee.iban.replace(/(.{4})(?=.)/g, '$1 ')}</span> : null}</Field>
              <Field label="BES">{employee.besEnrolled ? `${t('payroll.employee.besEnrolled', { rate: t('payroll.settings.percent', { value: (Number(employee.besRate ?? 0.03) * 100).toLocaleString(locale) }) })}${employee.besOptOutOn ? ` · ${t('payroll.employee.besOptOut', { date: formatDate(employee.besOptOutOn) })}` : ''}` : t('payroll.common.none')}</Field>
            </dl>
          </Card>
        ) : (
          <Alert tone="info" title={t('payroll.employee.payHiddenTitle')}>
            {t('payroll.employee.payHidden')}
          </Alert>
        )}
      </div>

      <HrEmployeeCard employeeId={employee.id} />

      {employee.termination && (
        <Card title={t('payroll.employee.terminate')}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
            <Field label={t('payroll.employee.terminationDate')}>{formatDate(employee.termination.terminationDate)}</Field>
            <Field label={t('payroll.attendance.colReason')}>{`${employee.termination.reasonCode} · ${employee.termination.reasonLabel}`}</Field>
            <Field label={t('payroll.dialogs.service')}>{t('payroll.dialogs.serviceValue', { years: employee.termination.service.years, months: employee.termination.service.months, days: employee.termination.service.days })}</Field>
            <Field label={t('payroll.dialogs.notice')}>{t('payroll.employee.noticeValue', { mode: t(`payroll.noticeMode.${employee.termination.noticeMode}`), weeks: employee.termination.noticeWeeks })}</Field>
            {withPay && (
              <>
                <Field label={t('payroll.dialogs.severanceAmount')}>{employee.termination.severanceEligible ? formatMoney(employee.termination.severanceAmount) : t('payroll.employee.noEntitlement')}</Field>
                <Field label={t('payroll.employee.noticeAmount')}>{formatMoney(employee.termination.noticeAmount)}</Field>
                <Field label={t('payroll.dialogs.leaveAmount')}>{t('payroll.employee.leaveValue', { amount: formatMoney(employee.termination.leaveAmount), days: employee.termination.unusedLeaveDays })}</Field>
                <Field label={t('payroll.employee.severanceBaseCeiling')}>{`${formatMoney(employee.termination.severanceBase)} / ${formatMoney(employee.termination.severanceCeiling)}`}</Field>
              </>
            )}
            {employee.termination.overrideReason && <Field label={t('payroll.employee.overrideReason')}>{employee.termination.overrideReason}</Field>}
          </dl>
        </Card>
      )}

      {withPay && (
        <>
          <Card
            title={t('payroll.employee.advances')}
            actions={
              canPayroll &&
              active && (
                <Button type="button" size="sm" variant="outline" icon="plus" onClick={() => setDialog('advance')}>
                  {t('payroll.employee.advance')}
                </Button>
              )
            }
          >
            <MiniTable
              empty={t('payroll.employee.noAdvances')}
              rows={employee.advances}
              columns={[
                { key: 'paidOn', header: t('payroll.employeeForm.paymentMethod'), render: (row) => formatDate(row.paidOn) },
                { key: 'amount', header: t('payroll.common.amount'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.amount) },
                { key: 'plan', header: t('payroll.employee.colOffset'), render: (row) => t('payroll.employee.offsetPlan', { count: row.installments, amount: formatMoney(row.installmentAmount), period: periodLabel(row.firstYear, row.firstMonth) }) },
                { key: 'deducted', header: t('payroll.employee.colOffsetDone'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.deducted) },
                { key: 'status', header: t('payroll.employees.colStatus'), render: (row) => t(`payroll.advanceStatus.${row.status}`) },
                {
                  key: 'action',
                  header: '',
                  className: 'text-right',
                  render: (row) =>
                    canPayroll && row.status === 'OPEN' && Number(row.deducted) === 0 ? (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setDialog({ kind: 'cancelAdvance', id: row.id })}>
                        {t('payroll.employee.cancel')}
                      </Button>
                    ) : null,
                },
              ]}
            />
          </Card>
          <Card
            title={t('payroll.employee.garnishments')}
            actions={
              canPayroll && (
                <Button type="button" size="sm" variant="outline" icon="plus" onClick={() => setDialog('garnishment')}>
                  {t('payroll.employee.record')}
                </Button>
              )
            }
          >
            <MiniTable
              empty={t('payroll.employee.noGarnishments')}
              rows={employee.garnishments}
              columns={[
                { key: 'type', header: t('payroll.runs.kind'), render: (row) => t(`payroll.garnishmentType.${row.type}`) },
                { key: 'file', header: t('payroll.employee.colFile'), render: (row) => <span>{row.fileNumber}<span className="block text-xs text-ink-muted">{row.authority} · {row.creditor}</span></span> },
                { key: 'notified', header: t('payroll.employee.colNotified'), render: (row) => formatDate(row.notifiedOn) },
                { key: 'amount', header: t('payroll.common.amount'), className: 'text-right tabular-nums', render: (row) => (row.type === 'ICRA' ? `${formatMoney(row.totalAmount)} (${t('payroll.settings.percent', { value: Number(row.rate) * 100 })})` : t('payroll.employee.perMonth', { amount: formatMoney(row.monthlyAmount) })) },
                { key: 'deducted', header: t('payroll.employee.colDeducted'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.deducted) },
                { key: 'status', header: t('payroll.employees.colStatus'), render: (row) => t(`payroll.garnishmentStatus.${row.status}`) },
                {
                  key: 'action',
                  header: '',
                  className: 'text-right',
                  render: (row) =>
                    canPayroll && row.status === 'ACTIVE' ? (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setDialog({ kind: 'closeGarnishment', id: row.id })}>
                        {t('payroll.employee.close')}
                      </Button>
                    ) : null,
                },
              ]}
            />
          </Card>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card
              title={t('payroll.employee.incentives')}
              actions={
                canPayroll && (
                  <Button type="button" size="sm" variant="outline" icon="plus" onClick={() => setDialog('incentive')}>
                    {t('payroll.employee.incentive')}
                  </Button>
                )
              }
            >
              <MiniTable
                empty={t('payroll.employee.noIncentives')}
                rows={employee.incentives}
                columns={[
                  { key: 'code', header: t('payroll.settings.code'), render: (row) => <span>{row.code}<span className="block text-xs text-ink-muted">{row.label}</span></span> },
                  { key: 'method', header: t('payroll.dialogs.incentiveMethod'), render: (row) => `${t(`payroll.incentiveMethod.${row.method}`)}${row.points ? ` · ${t('payroll.employee.points', { points: Number(row.points).toLocaleString(locale) })}` : ''}${row.amount ? ` · ${formatMoney(row.amount)}` : ''}` },
                  { key: 'range', header: t('payroll.employee.colValidity'), render: (row) => `${formatDate(row.validFrom)} – ${row.validTo ? formatDate(row.validTo) : t('payroll.employee.openEnded')}` },
                  {
                    key: 'action',
                    header: '',
                    className: 'text-right',
                    render: (row) =>
                      canPayroll ? (
                        <Button type="button" size="sm" variant="ghost" icon="trash" disabled={removeIncentive.isPending} onClick={() => removeIncentive.mutate(row.id)}>
                          {t('payroll.common.delete')}
                        </Button>
                      ) : null,
                  },
                ]}
              />
            </Card>
            <Card
              title={t('payroll.dialogs.openingTitle')}
              actions={
                canPayroll && (
                  <Button type="button" size="sm" variant="outline" icon="pencil" onClick={() => setDialog('opening')}>
                    {t('payroll.employee.openingButton', { year: today.slice(0, 4) })}
                  </Button>
                )
              }
            >
              <MiniTable
                empty={t('payroll.employee.noOpenings')}
                rows={employee.openings}
                columns={[
                  { key: 'year', header: t('payroll.runs.year'), render: (row) => row.year },
                  { key: 'gv', header: t('payroll.employee.colGvBase'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.gvCumulative) },
                  { key: 'mw', header: t('payroll.employee.colMinWageBase'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.minWageCumulative) },
                ]}
              />
            </Card>
          </div>
        </>
      )}

      {dialog === 'edit' && <EmployeeFormDialog employee={employee} onClose={() => setDialog(null)} />}
      {dialog === 'terminate' && <TerminationDialog employee={employee} today={today} onClose={() => setDialog(null)} />}
      {dialog === 'incentive' && <IncentiveDialog employee={employee} onClose={() => setDialog(null)} />}
      {dialog === 'advance' && <AdvanceDialog employee={employee} today={today} onClose={() => setDialog(null)} />}
      {dialog === 'garnishment' && <GarnishmentDialog employee={employee} onClose={() => setDialog(null)} />}
      {dialog === 'opening' && <OpeningDialog employee={employee} year={Number(today.slice(0, 4))} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'cancelAdvance' && <ReasonDialog title={t('payroll.employee.cancelAdvanceTitle')} url={`/payroll/advances/${dialog.id}/cancel`} success={t('payroll.employee.advanceCancelled')} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'closeGarnishment' && <ReasonDialog title={t('payroll.employee.closeGarnishmentTitle')} url={`/payroll/garnishments/${dialog.id}/cancel`} success={t('payroll.employee.garnishmentClosed')} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog === 'reinstate'}
        title={t('payroll.employee.reinstate')}
        message={t('payroll.employee.reinstateMessage')}
        confirmLabel={t('payroll.serviceCharge.undo')}
        confirmVariant="primary"
        confirmIcon="rotateCcw"
        isPending={reinstate.isPending}
        onConfirm={() => reinstate.mutate()}
        onClose={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        title={t('payroll.employee.deleteTitle')}
        message={t('payroll.employee.deleteMessage')}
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
