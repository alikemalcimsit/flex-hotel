import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { EMPLOYEE_STATUSES } from '@hotelos/hotel-contracts';
import { Badge, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { EMPLOYEE_STATUS_TONES, payrollKeys, usePayrollLive } from '../../lib/payroll.js';
import { useDebounced } from '../../lib/pos.js';
import { EmployeeFormDialog } from './EmployeeFormDialog.jsx';

const PAGE_SIZE = 25;

/**
 * Personel listesi (modül 51): ad, sicil ya da T.C. kimlik no ile arama; departman ve durum süzgeci. Ücret sütunu
 * yalnız `payroll.view` ile gelir (sunucu göndermez); kimlik numarası izne göre maskeli.
 */
export function EmployeesPage() {
  usePayrollLive();
  const t = useT();
  const can = useCan();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [status, setStatus] = useState('ACTIVE');
  const [departmentId, setDepartmentId] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  useEffect(() => setPage(1), [search, status, departmentId]);

  const departments = useQuery({ queryKey: payrollKeys.departments, queryFn: () => api('/payroll/departments') });
  const filters = { search: search || undefined, status: status || undefined, departmentId: departmentId || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: payrollKeys.employees(filters), queryFn: () => api(withQuery('/payroll/employees', filters)), placeholderData: keepPreviousData });
  const withPay = can(PERMISSIONS.PAYROLL_VIEW);

  const columns = [
    {
      key: 'name',
      header: t('payroll.employees.colEmployee'),
      render: (row) => (
        <Link to={`/personel/${row.id}`} className="block hover:underline">
          <span className="block font-semibold text-ink">{row.name}</span>
          <span className="block text-xs text-ink-muted tabular-nums">
            {row.code} · {row.nationalId}
          </span>
        </Link>
      ),
    },
    {
      key: 'job',
      header: t('payroll.employees.colJob'),
      render: (row) => (
        <span className="block">
          <span className="block text-ink">{row.department?.name}</span>
          <span className="block text-xs text-ink-muted">{row.position}</span>
        </span>
      ),
    },
    { key: 'hire', header: t('payroll.employees.colHire'), className: 'whitespace-nowrap', render: (row) => formatDate(row.hireDate) },
    ...(withPay ? [{ key: 'salary', header: t('payroll.employees.colSalary'), className: 'text-right tabular-nums', render: (row) => <span>{formatMoney(row.salary)} <span className="text-xs text-ink-muted">{t(`payroll.payBasis.${row.payBasis}`)}</span></span> }] : []),
    {
      key: 'status',
      header: t('payroll.employees.colStatus'),
      render: (row) => (
        <span className="flex flex-col items-start gap-1">
          <Badge tone={EMPLOYEE_STATUS_TONES[row.status]}>{t(`payroll.employeeStatus.${row.status}`)}</Badge>
          {row.terminationDate && <span className="text-xs text-ink-muted">{t('payroll.employees.terminated', { date: formatDate(row.terminationDate) })}</span>}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('payroll.employees.title')} description={t('payroll.employees.description')} />
      <Toolbar
        actions={
          can(PERMISSIONS.EMPLOYEES_MANAGE) && (
            <Button type="button" icon="plus" onClick={() => setAdding(true)}>
              {t('payroll.employees.add')}
            </Button>
          )
        }
      >
        <Input label={t('payroll.common.search')} name="employee-search" placeholder={t('payroll.employees.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-60" />
        <Select label={t('payroll.employees.colStatus')} options={[{ value: '', label: t('payroll.common.all') }, ...EMPLOYEE_STATUSES.map((value) => ({ value, label: t(`payroll.employeeStatus.${value}`) }))]} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-36" />
        <Select label={t('payroll.common.department')} options={[{ value: '', label: t('payroll.common.all') }, ...(departments.data ?? []).map((row) => ({ value: row.id, label: row.name }))]} value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className="w-full sm:w-44" />
      </Toolbar>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={search || departmentId ? t('payroll.employees.emptyMatch') : status === 'TERMINATED' ? t('payroll.employees.emptyTerminated') : t('payroll.employees.empty')}
        emptyHint={can(PERMISSIONS.EMPLOYEES_MANAGE) && !search ? t('payroll.employees.emptyHint') : undefined}
      />
      {adding && <EmployeeFormDialog onClose={() => setAdding(false)} />}
    </div>
  );
}
