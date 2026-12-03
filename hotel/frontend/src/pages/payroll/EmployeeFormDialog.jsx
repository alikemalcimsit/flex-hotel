import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DISABILITY_DEGREES, EMPLOYEE_PAYMENT_METHODS, INSURANCE_TYPES, PAY_BASES, employeeCreateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { payrollKeys } from '../../lib/payroll.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';

/** Kartın form değerleri (düzenlemede mevcut karttan). @param {any} employee */
function initialValues(employee) {
  return {
    firstName: employee?.firstName ?? '',
    lastName: employee?.lastName ?? '',
    nationality: employee?.nationality ?? 'TR',
    nationalId: employee?.nationalId ?? '',
    birthDate: employee?.birthDate ?? '',
    phone: employee?.phone ?? '',
    email: employee?.email ?? '',
    address: employee?.address ?? '',
    departmentId: employee?.department?.id ?? '',
    position: employee?.position ?? '',
    hireDate: employee?.hireDate ?? '',
    insuranceType: employee?.insuranceType ?? 'NORMAL',
    disabilityDegree: employee?.disabilityDegree ? String(employee.disabilityDegree) : '',
    serviceChargePoints: employee?.serviceChargePoints ?? '0',
    notes: employee?.notes ?? '',
    userId: employee?.userId ?? '',
    payBasis: employee?.payBasis ?? 'GROSS',
    salary: employee?.salary ?? '',
    paymentMethod: employee?.paymentMethod ?? 'BANK',
    iban: employee?.iban ?? '',
    besEnrolled: employee?.besEnrolled ?? false,
    besRate: employee?.besRate ?? '',
    besOptOutOn: employee?.besOptOutOn ?? '',
  };
}

/**
 * Personel kartı ekle / düzenle (modül 51). Ücret bölümü yalnız `payroll.manage` ile görünür ve gönderilir; kimlik
 * numarası T.C. uyrukluda denetim haneleriyle doğrulanır (sunucu aynı şemayla tekrar doğrular).
 *
 * @param {{ employee?: any, onClose: () => void, onSaved?: (employee: any) => void }} props
 */
export function EmployeeFormDialog({ employee = null, onClose, onSaved }) {
  const t = useT();
  const can = useCan();
  const withPay = can(PERMISSIONS.PAYROLL_MANAGE);
  const queryClient = useQueryClient();
  const [values, setValues] = useState(() => initialValues(employee));
  // Kart ↔ kullanıcı bağı: personel kendi izin / vardiya sayfasını bu bağla görür (modül 52).
  const userOptions = useQuery({ queryKey: ['payroll', 'user-options'], queryFn: () => api('/hr/user-options') });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const departments = useQuery({ queryKey: payrollKeys.departments, queryFn: () => api('/payroll/departments') });
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));

  const save = useMutation({
    mutationFn: (body) => (employee ? apiPut(`/payroll/employees/${employee.id}`, body) : apiPost('/payroll/employees', body)),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toastSuccess(employee ? t('payroll.employeeForm.saved') : t('payroll.employeeForm.added', { code: data.code }));
      onSaved?.(data);
      onClose();
    },
    onError: (error) => {
      setServerError(error);
      if (error.details?.fields) setErrors(error.details.fields);
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = {
      ...values,
      birthDate: values.birthDate || null,
      phone: values.phone || null,
      email: values.email || null,
      address: values.address || null,
      notes: values.notes || null,
      userId: values.userId || null,
      disabilityDegree: values.disabilityDegree ? Number(values.disabilityDegree) : null,
      ...(withPay ? { iban: values.iban || null, besRate: values.besRate || null, besOptOutOn: values.besOptOutOn || null } : {}),
    };
    if (!withPay) for (const key of ['payBasis', 'salary', 'paymentMethod', 'iban', 'besEnrolled', 'besRate', 'besOptOutOn']) delete body[key];
    const checked = validateWith(employeeCreateSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    setServerError(null);
    save.mutate(employee ? { ...checked.data, expectedUpdatedAt: employee.updatedAt } : checked.data);
  }

  const busy = save.isPending;
  const departmentOptions = [{ value: '', label: t('payroll.common.choose') }, ...(departments.data ?? []).filter((row) => row.isActive || row.id === values.departmentId).map((row) => ({ value: row.id, label: row.name }))];
  return (
    <Modal
      open
      size="xl"
      title={employee ? `${employee.code} · ${employee.name}` : t('payroll.employees.add')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="employee-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="employee-form" onSubmit={submit} noValidate className="flex flex-col gap-5">
        {serverError && (
          <Alert tone="danger" title={t('common.notSaved')}>
            {serverError.message}
          </Alert>
        )}
        {departments.isSuccess && departments.data.length === 0 && (
          <Alert tone="warning" title={t('payroll.employeeForm.noDepartmentTitle')}>
            {t('payroll.employeeForm.noDepartment')}
          </Alert>
        )}
        <fieldset className="grid gap-3 sm:grid-cols-3" disabled={busy}>
          <legend className="mb-2 text-sm font-bold text-ink">{t('payroll.employeeForm.identity')}</legend>
          <Input label={t('payroll.employeeForm.firstName')} value={values.firstName} onChange={set('firstName')} error={errors.firstName} autoComplete="off" />
          <Input label={t('payroll.employeeForm.lastName')} value={values.lastName} onChange={set('lastName')} error={errors.lastName} autoComplete="off" />
          <Input label={t('payroll.employeeForm.nationality')} value={values.nationality} maxLength={2} onChange={set('nationality')} error={errors.nationality} />
          <Input label={values.nationality.toUpperCase() === 'TR' ? t('payroll.employeeForm.nationalIdTr') : t('payroll.employeeForm.nationalIdOther')} value={values.nationalId} inputMode={values.nationality.toUpperCase() === 'TR' ? 'numeric' : 'text'} onChange={set('nationalId')} error={errors.nationalId} autoComplete="off" />
          <Input label={t('payroll.employeeForm.birthDate')} type="date" value={values.birthDate} onChange={set('birthDate')} error={errors.birthDate} />
          <Input label={t('payroll.employeeForm.phone')} value={values.phone} onChange={set('phone')} error={errors.phone} />
          <Input label={t('payroll.employeeForm.email')} type="email" value={values.email} onChange={set('email')} error={errors.email} className="sm:col-span-2" />
          <Input label={t('payroll.employeeForm.address')} value={values.address} onChange={set('address')} error={errors.address} />
        </fieldset>
        <fieldset className="grid gap-3 sm:grid-cols-3" disabled={busy}>
          <legend className="mb-2 text-sm font-bold text-ink">{t('payroll.employeeForm.job')}</legend>
          <Select label={t('payroll.common.department')} options={departmentOptions} value={values.departmentId} onChange={set('departmentId')} error={errors.departmentId} />
          <Input label={t('payroll.employeeForm.position')} value={values.position} onChange={set('position')} error={errors.position} />
          <Select
            label={t('payroll.employeeForm.userAccount')}
            options={[{ value: '', label: t('payroll.employeeForm.notLinked') }, ...(userOptions.data?.items ?? []).filter((user) => !user.employeeId || user.employeeId === employee?.id || user.id === values.userId).map((user) => ({ value: user.id, label: `${user.name} · ${user.email}` }))]}
            value={values.userId}
            onChange={set('userId')}
            error={errors.userId}
          />
          <Input label={t('payroll.employees.colHire')} type="date" value={values.hireDate} onChange={set('hireDate')} error={errors.hireDate} />
          <Select label={t('payroll.employeeForm.insurance')} options={INSURANCE_TYPES.map((value) => ({ value, label: t(`payroll.insuranceType.${value}`) }))} value={values.insuranceType} onChange={set('insuranceType')} error={errors.insuranceType} />
          <Select label={t('payroll.employeeForm.disability')} options={[{ value: '', label: t('payroll.common.none') }, ...DISABILITY_DEGREES.map((value) => ({ value: String(value), label: t('payroll.employeeForm.disabilityDegree', { degree: value }) }))]} value={values.disabilityDegree} onChange={set('disabilityDegree')} error={errors.disabilityDegree} />
          <Input label={t('payroll.employeeForm.serviceChargePoints')} inputMode="decimal" value={values.serviceChargePoints} onChange={set('serviceChargePoints')} error={errors.serviceChargePoints} />
        </fieldset>
        {withPay && (
          <fieldset className="grid gap-3 sm:grid-cols-3" disabled={busy}>
            <legend className="mb-2 text-sm font-bold text-ink">{t('payroll.employeeForm.pay')}</legend>
            <Select label={t('payroll.employeeForm.payBasis')} options={PAY_BASES.map((value) => ({ value, label: t(`payroll.payBasis.${value}`) }))} value={values.payBasis} onChange={set('payBasis')} error={errors.payBasis} />
            <Input label={values.payBasis === 'NET' ? t('payroll.employeeForm.salaryNet') : t('payroll.employeeForm.salaryGross')} inputMode="decimal" value={values.salary} onChange={set('salary')} error={errors.salary} />
            <Select label={t('payroll.employeeForm.paymentMethod')} options={EMPLOYEE_PAYMENT_METHODS.map((value) => ({ value, label: t(`payroll.paymentMethod.${value}`) }))} value={values.paymentMethod} onChange={set('paymentMethod')} error={errors.paymentMethod} />
            <Input label="IBAN" value={values.iban} onChange={set('iban')} error={errors.iban} placeholder="TR.." className="sm:col-span-2" autoComplete="off" />
            <div className="flex flex-col gap-2 pt-6">
              <Checkbox label={t('payroll.employeeForm.besEnrolled')} checked={values.besEnrolled} onChange={set('besEnrolled')} />
            </div>
            {values.besEnrolled && (
              <>
                <Input label={t('payroll.employeeForm.besRate')} inputMode="decimal" placeholder="0.03" value={values.besRate} onChange={set('besRate')} error={errors.besRate} />
                <Input label={t('payroll.employeeForm.besOptOut')} type="date" value={values.besOptOutOn} onChange={set('besOptOutOn')} error={errors.besOptOutOn} />
              </>
            )}
            {values.payBasis === 'NET' && <p className="text-xs text-ink-muted sm:col-span-3">{t('payroll.employeeForm.netHint')}</p>}
          </fieldset>
        )}
        <Textarea label={t('payroll.common.note')} rows={2} value={values.notes} onChange={set('notes')} error={errors.notes} disabled={busy} />
      </form>
    </Modal>
  );
}
