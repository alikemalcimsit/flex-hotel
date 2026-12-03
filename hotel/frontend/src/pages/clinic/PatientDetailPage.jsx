import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLINIC_BLOOD_TYPES, CLINIC_CONSENT_METHODS } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import {
  APPOINTMENT_STATUS_TONES,
  PLAN_STATUS_TONES,
  accessActionLabel,
  appointmentStatusLabel,
  clinicKeys,
  consentKindLabel,
  consentMethodLabel,
  formatDay,
  formatMoney,
  formatStamp,
  genderLabel,
  planStatusLabel,
} from '../../lib/clinic.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext, useHotelToday } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { AppointmentFormDialog } from './AppointmentDialogs.jsx';
import { ClinicGuard, Field, PlanLink, QueryState, Section, Tag } from './ClinicShared.jsx';

/**
 * Hasta kartı (modül 68): idari bilgi, KVKK onayları, randevular, tedavi planları, hesaplar (folyo bakiyesi, ödeme ve fatura
 * çekirdekte) ve — yalnız `clinic.clinical` ile — Klinik bölümü (alerji, ilaç, kronik hastalık, kan grubu, muayene notları,
 * erişim izi). Klinik bölüm açılınca okuma erişim izine yazılır; bu yüzden kendiliğinden açılmaz.
 */
export function PatientDetailPage() {
  const t = useT();
  const { id } = useParams();
  const can = useCan();
  const hotel = useHotelContext();
  // Otelin bugünü (gece yarısından sonra UTC bir gün geride kalır).
  const { today } = useHotelToday();
  const timezone = hotel.data?.timezone;
  const patient = useQuery({ queryKey: clinicKeys.patient(id), queryFn: () => api(`/clinic/patients/${id}`) });
  const setup = useQuery({ queryKey: clinicKeys.setup(), queryFn: () => api('/clinic/setup') });
  const appointments = useQuery({ queryKey: clinicKeys.appointments({ patientId: id }), queryFn: () => api(withQuery('/clinic/appointments', { patientId: id, pageSize: 100 })) });
  const plans = useQuery({ queryKey: clinicKeys.plans({ patientId: id, status: 'ALL' }), queryFn: () => api(withQuery('/clinic/plans', { patientId: id, status: 'ALL', pageSize: 50 })) });
  const [booking, setBooking] = useState(false);
  const pending = QueryState({ query: patient, label: t('clinic.patient.loading'), errorTitle: t('clinic.patient.loadFailed') });
  const row = patient.data;

  return (
    <ClinicGuard>
      {pending ?? (
        <div className="flex flex-col gap-6">
          <PageHeader
            title={`${row.name} · ${row.fileNo}`}
            description={t('clinic.patient.description', { kind: row.isTourist ? t('clinic.patient.touristPatient') : t('clinic.common.patient'), stamp: formatStamp(row.createdAt, timezone), by: row.createdBy })}
            actions={can(PERMISSIONS.CLINIC_SCHEDULE) && setup.data ? <Button icon="plus" onClick={() => setBooking(true)}>{t('clinic.common.book')}</Button> : null}
          />
          <Section title={t('clinic.patient.adminInfo')}>
            <dl className="grid gap-3 sm:grid-cols-4">
              <Field label={t('clinic.common.phone')}>{row.phone}</Field>
              <Field label={t('clinic.common.email')}>{row.email}</Field>
              <Field label={t('clinic.patient.nationality')}>{row.nationality}</Field>
              <Field label={t('clinic.patient.idNumber')}>{row.idNumberMasked}</Field>
              <Field label={t('clinic.common.birthDate')}>{formatDay(row.birthDate)}</Field>
              <Field label={t('clinic.common.gender')}>{row.gender ? genderLabel(row.gender) : null}</Field>
              <Field label={t('clinic.common.interpreter')}>{row.interpreterLanguage}</Field>
              <Field label={t('clinic.patient.retentionUntil')}>{formatDay(row.retentionUntil)}</Field>
            </dl>
            {row.adminNote && <p className="rounded-item bg-surface-muted px-3 py-2 text-sm text-ink-soft">{row.adminNote}</p>}
            <p className="text-xs text-ink-muted">{t('clinic.patient.adminHint')}</p>
          </Section>
          <ConsentSection patient={row} timezone={timezone} />
          <Section title={t('clinic.patient.appointments')}>
            <DataTable
              columns={[
                { key: 'day', header: t('clinic.common.day'), render: (item) => `${formatDay(item.day)} ${item.start}` },
                { key: 'doctor', header: t('clinic.common.doctor'), render: (item) => item.doctorName },
                { key: 'service', header: t('clinic.common.service'), render: (item) => item.sessionLabel ?? item.serviceName ?? '—' },
                { key: 'status', header: t('clinic.common.status'), render: (item) => <Tag tone={APPOINTMENT_STATUS_TONES[item.status]}>{appointmentStatusLabel(item.status)}</Tag> },
              ]}
              rows={appointments.data?.items ?? []}
              isLoading={appointments.isPending}
              error={appointments.error}
              emptyTitle={t('clinic.patient.noAppointments')}
            />
          </Section>
          <Section title={t('clinic.plans.title')} actions={can(PERMISSIONS.CLINIC_CLINICAL) ? <Link to={`/klinik/tedavi-planlari?hasta=${id}`} className="text-sm font-semibold text-ink hover:underline">{t('clinic.patient.newPlanLink')}</Link> : null}>
            <DataTable
              columns={[
                { key: 'code', header: t('clinic.common.plan'), render: (item) => <PlanLink id={item.id}>{item.code} · {item.title}</PlanLink> },
                { key: 'status', header: t('clinic.common.status'), render: (item) => <Tag tone={PLAN_STATUS_TONES[item.status]}>{planStatusLabel(item.status)}</Tag> },
                { key: 'progress', header: t('clinic.common.session'), render: (item) => `${item.progress.done}/${item.progress.total}` },
                { key: 'total', header: t('clinic.common.total'), className: 'text-right', render: (item) => formatMoney(item.total, hotel.data?.currency) },
              ]}
              rows={plans.data?.items ?? []}
              isLoading={plans.isPending}
              error={plans.error}
              emptyTitle={t('clinic.patient.noPlans')}
            />
          </Section>
          <Section title={t('clinic.patient.accounts')}>
            {row.accounts.length === 0 ? (
              <p className="text-sm text-ink-muted">{t('clinic.patient.noAccounts')}</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {row.accounts.map((account) => (
                  <li key={account.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-semibold text-ink">{account.plan ?? t('clinic.patient.generalAccount')}</span>
                      <span className="block text-xs text-ink-muted">{t('clinic.patient.accountLine', { code: account.confirmationCode, charges: formatMoney(account.charges, account.currency), payments: formatMoney(account.payments, account.currency) })}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className={Number(account.balance) > 0 ? 'font-bold text-danger-ink' : 'font-semibold'}>{formatMoney(account.balance, account.currency)}</span>
                      {can(PERMISSIONS.FOLIO_VIEW) && <Link to={`/folyolar/${account.reservationId}`} className="text-sm font-semibold text-ink hover:underline">{t('clinic.patient.folioLink')}</Link>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-ink-muted">{t('clinic.patient.accountsHint')}</p>
          </Section>
          {can(PERMISSIONS.CLINIC_CLINICAL) ? <ClinicalSection patient={row} setup={setup.data} timezone={timezone} /> : (
            <Alert tone="info" title={t('clinic.patient.clinicalHidden')}>{t('clinic.patient.clinicalHiddenBody')} {row.hasClinicalData ? t('clinic.patient.hasClinicalData') : ''}</Alert>
          )}
        </div>
      )}
      {booking && setup.data && row && <AppointmentFormDialog setup={setup.data} initial={{ day: today, patient: { id: row.id, name: row.name, fileNo: row.fileNo } }} onClose={() => setBooking(false)} />}
    </ClinicGuard>
  );
}

/** KVKK onayları: güncel sürüm durumu, kayıt ve açık rızanın geri çekilmesi. @param {{ patient: any, timezone?: string }} props */
function ConsentSection({ patient, timezone }) {
  const t = useT();
  const can = useCan();
  const queryClient = useQueryClient();
  const [method, setMethod] = useState('WET_SIGNATURE');
  const [withdrawing, setWithdrawing] = useState(false);
  const [reason, setReason] = useState('');
  const settings = useQuery({ queryKey: clinicKeys.settings(), queryFn: () => api('/clinic/settings') });
  const onSaved = (row) => {
    queryClient.setQueryData(clinicKeys.patient(patient.id), row);
    toastSuccess(t('clinic.consent.saved'));
    setWithdrawing(false);
  };
  const record = useMutation({ mutationFn: () => apiPost(`/clinic/patients/${patient.id}/consents`, { kinds: ['KVKK_NOTICE', 'KVKK_EXPLICIT'], method }), onSuccess: onSaved, onError: (error) => toastError(error.message) });
  const withdraw = useMutation({ mutationFn: () => apiPost(`/clinic/patients/${patient.id}/consents/withdraw`, { reason }), onSuccess: onSaved, onError: (error) => toastError(error.message) });
  const { consent } = patient;
  const canSchedule = can(PERMISSIONS.CLINIC_SCHEDULE);
  return (
    <Section title={t('clinic.consent.title', { version: consent.version })} actions={<Tag tone={consent.valid ? 'success' : 'danger'}>{consent.valid ? t('clinic.consent.valid') : consent.withdrawn ? t('clinic.consent.withdrawn') : t('clinic.consent.missingTag')}</Tag>}>
      {!consent.valid && (
        <p className="text-sm text-ink-soft">
          {t('clinic.consent.missing', { kinds: consent.missing.map(consentKindLabel).join(', ') })}
        </p>
      )}
      {settings.data && (
        <details className="rounded-item border border-line p-3 text-sm">
          <summary className="cursor-pointer font-semibold text-ink">{t('clinic.consent.showTexts')}</summary>
          <p className="mt-2 whitespace-pre-line text-ink-soft"><strong>{t('clinic.consent.noticeLabel')}</strong> {settings.data.consentNoticeText}</p>
          <p className="mt-2 whitespace-pre-line text-ink-soft"><strong>{t('clinic.consent.explicitLabel')}</strong> {settings.data.consentExplicitText}</p>
        </details>
      )}
      {canSchedule && !consent.valid && !consent.withdrawn && (
        <div className="flex flex-wrap items-end gap-3">
          <Select label={t('clinic.consent.method')} value={method} onChange={(event) => setMethod(event.target.value)} options={CLINIC_CONSENT_METHODS.map((value) => ({ value, label: consentMethodLabel(value) }))} />
          <Button icon="check" disabled={record.isPending} onClick={() => record.mutate()}>{t('clinic.consent.record')}</Button>
        </div>
      )}
      {canSchedule && consent.withdrawn && (
        <div className="flex flex-wrap items-end gap-3">
          <Select label={t('clinic.consent.method')} value={method} onChange={(event) => setMethod(event.target.value)} options={CLINIC_CONSENT_METHODS.map((value) => ({ value, label: consentMethodLabel(value) }))} />
          <Button variant="outline" icon="check" disabled={record.isPending} onClick={() => record.mutate()}>{t('clinic.consent.recordAgain')}</Button>
        </div>
      )}
      {canSchedule && consent.valid && !withdrawing && <Button size="sm" variant="dangerSoft" className="self-start" onClick={() => setWithdrawing(true)}>{t('clinic.consent.withdraw')}</Button>}
      {withdrawing && (
        <div className="flex flex-wrap items-end gap-3">
          <Input label={t('clinic.consent.withdrawReason')} value={reason} onChange={(event) => setReason(event.target.value)} className="min-w-[18rem]" />
          <Button variant="danger" disabled={withdraw.isPending || reason.trim().length < 3} onClick={() => withdraw.mutate()}>{t('clinic.consent.withdrawSubmit')}</Button>
          <Button variant="outline" onClick={() => setWithdrawing(false)}>{t('common.cancel')}</Button>
        </div>
      )}
      {consent.records.length > 0 && (
        <ul className="divide-y divide-line text-sm">
          {consent.records.map((record) => (
            <li key={record.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span>{t('clinic.consent.recordLine', { kind: consentKindLabel(record.kind), version: record.version, method: consentMethodLabel(record.method) })}</span>
              <span className="text-xs text-ink-muted">
                {formatStamp(record.givenAt, timezone)} ({record.recordedBy}){record.withdrawnAt ? ` · ${t('clinic.consent.withdrawnAt', { stamp: formatStamp(record.withdrawnAt, timezone), reason: record.withdrawReason })}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

const CLINICAL_FORM = Object.freeze({ bloodType: '', allergies: '', medications: '', chronicConditions: '', notes: '' });
const NOTE_FORM = Object.freeze({ complaint: '', findings: '', diagnosis: '', icdCode: '', treatment: '', doctorId: '' });

/**
 * Klinik bölüm: "Göster" ile okunur (okuma erişim izine yazılır). Bilgi düzenlenir, muayene notu eklenir (silinmez).
 * @param {{ patient: any, setup?: any, timezone?: string }} props
 */
function ClinicalSection({ patient, setup, timezone }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [note, setNote] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const clinical = useQuery({ queryKey: clinicKeys.clinical(patient.id), queryFn: () => api(`/clinic/patients/${patient.id}/clinical`), enabled: open, staleTime: Infinity, refetchOnWindowFocus: false });
  const log = useQuery({ queryKey: clinicKeys.accessLog(patient.id), queryFn: () => api(`/clinic/patients/${patient.id}/access-log`), enabled: showLog });
  const onSaved = (data, message) => {
    queryClient.setQueryData(clinicKeys.clinical(patient.id), data);
    queryClient.invalidateQueries({ queryKey: clinicKeys.accessLog(patient.id) });
    toastSuccess(message);
  };
  const saveInfo = useMutation({ mutationFn: (body) => apiPut(`/clinic/patients/${patient.id}/clinical`, body), onSuccess: (data) => { onSaved(data, t('clinic.clinical.saved')); setEditing(null); }, onError: (error) => toastError(error.message) });
  const saveNote = useMutation({ mutationFn: (body) => apiPost(`/clinic/patients/${patient.id}/notes`, body), onSuccess: (data) => { onSaved(data, t('clinic.clinical.noteAdded')); setNote(null); }, onError: (error) => toastError(error.message) });

  if (!open) {
    return (
      <Section title={t('clinic.clinical.title')}>
        <p className="text-sm text-ink-soft">{t('clinic.clinical.intro')}</p>
        <div className="flex gap-2">
          <Button icon="eye" onClick={() => setOpen(true)}>{t('clinic.clinical.show')}</Button>
          <Button variant="outline" icon="list" onClick={() => setShowLog((value) => !value)}>{t('clinic.clinical.accessLog')}</Button>
        </div>
        {showLog && <AccessLog log={log} timezone={timezone} />}
      </Section>
    );
  }
  const data = clinical.data;
  const doctorOptions = [{ value: '', label: t('clinic.common.notSelected') }, ...(setup?.doctors ?? []).filter((row) => row.active).map((row) => ({ value: row.id, label: row.displayName }))];
  return (
    <Section title={t('clinic.clinical.title')} actions={<div className="flex gap-2"><Button size="sm" variant="outline" icon="refresh" onClick={() => clinical.refetch()}>{t('clinic.clinical.refresh')}</Button><Button size="sm" variant="ghost" icon="eyeOff" onClick={() => { setOpen(false); queryClient.removeQueries({ queryKey: clinicKeys.clinical(patient.id) }); }}>{t('clinic.clinical.hide')}</Button></div>}>
      {QueryState({ query: clinical, label: t('clinic.clinical.loading'), errorTitle: t('clinic.clinical.loadFailed') }) ?? (
        <>
          {!patient.consent.valid && <Alert tone="warning" title={t('clinic.consent.missingTag')}>{t('clinic.clinical.consentMissing')}</Alert>}
          {data.purgedAt && <Alert tone="info" title={t('clinic.clinical.purgedTitle')}>{t('clinic.clinical.purgedBody', { stamp: formatStamp(data.purgedAt, timezone) })}</Alert>}
          {editing ? (
            <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); saveInfo.mutate({ ...editing, bloodType: editing.bloodType || null, expectedUpdatedAt: data.version }); }}>
              <Select label={t('clinic.clinical.bloodType')} value={editing.bloodType} onChange={(event) => setEditing({ ...editing, bloodType: event.target.value })} options={[{ value: '', label: t('clinic.clinical.unknown') }, ...CLINIC_BLOOD_TYPES.map((value) => ({ value, label: value }))]} />
              <Textarea label={t('clinic.clinical.allergies')} rows={2} value={editing.allergies} onChange={(event) => setEditing({ ...editing, allergies: event.target.value })} />
              <Textarea label={t('clinic.clinical.medications')} rows={2} value={editing.medications} onChange={(event) => setEditing({ ...editing, medications: event.target.value })} />
              <Textarea label={t('clinic.clinical.chronic')} rows={2} value={editing.chronicConditions} onChange={(event) => setEditing({ ...editing, chronicConditions: event.target.value })} />
              <Textarea className="sm:col-span-2" label={t('clinic.clinical.generalNote')} rows={3} value={editing.notes} onChange={(event) => setEditing({ ...editing, notes: event.target.value })} />
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
                <Button type="submit" icon="check" disabled={saveInfo.isPending}>{t('common.save')}</Button>
              </div>
            </form>
          ) : (
            <>
              <dl className="grid gap-3 sm:grid-cols-2">
                <Field label={t('clinic.clinical.bloodType')}>{data.bloodType}</Field>
                <Field label={t('clinic.clinical.allergies')}>{data.allergies}</Field>
                <Field label={t('clinic.clinical.medications')}>{data.medications}</Field>
                <Field label={t('clinic.clinical.chronic')}>{data.chronicConditions}</Field>
              </dl>
              {data.notes && <p className="whitespace-pre-line rounded-item bg-surface-muted px-3 py-2 text-sm">{data.notes}</p>}
              <p className="text-xs text-ink-muted">{data.updatedAt ? t('clinic.clinical.lastChange', { stamp: formatStamp(data.updatedAt, timezone), by: data.updatedBy }) : t('clinic.clinical.empty')}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" icon="pencil" onClick={() => setEditing(Object.fromEntries(Object.keys(CLINICAL_FORM).map((key) => [key, data[key] ?? ''])))}>{t('clinic.clinical.edit')}</Button>
                <Button size="sm" icon="plus" onClick={() => setNote({ ...NOTE_FORM })}>{t('clinic.clinical.addNote')}</Button>
              </div>
            </>
          )}
          {note && (
            <form className="grid gap-3 rounded-item border border-line p-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); saveNote.mutate({ ...Object.fromEntries(Object.entries(note).map(([key, value]) => [key, value || null])) }); }}>
              <Select label={t('clinic.common.doctor')} value={note.doctorId} onChange={(event) => setNote({ ...note, doctorId: event.target.value })} options={doctorOptions} />
              <Input label={t('clinic.clinical.icdCode')} value={note.icdCode} onChange={(event) => setNote({ ...note, icdCode: event.target.value })} placeholder="K04.0" />
              <Textarea label={t('clinic.clinical.complaint')} rows={2} value={note.complaint} onChange={(event) => setNote({ ...note, complaint: event.target.value })} />
              <Textarea label={t('clinic.clinical.findings')} rows={2} value={note.findings} onChange={(event) => setNote({ ...note, findings: event.target.value })} />
              <Textarea label={t('clinic.clinical.diagnosis')} rows={2} value={note.diagnosis} onChange={(event) => setNote({ ...note, diagnosis: event.target.value })} />
              <Textarea label={t('clinic.clinical.treatment')} rows={2} value={note.treatment} onChange={(event) => setNote({ ...note, treatment: event.target.value })} />
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="outline" onClick={() => setNote(null)}>{t('common.cancel')}</Button>
                <Button type="submit" icon="check" disabled={saveNote.isPending}>{t('clinic.clinical.saveNote')}</Button>
              </div>
            </form>
          )}
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('clinic.clinical.notes')}</h3>
          {data.notes.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('clinic.clinical.noNotes')}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.notes.map((item) => (
                <li key={item.id} className="rounded-item border border-line p-3 text-sm">
                  <p className="text-xs text-ink-muted">{formatStamp(item.createdAt, timezone)} · {item.doctor ?? item.createdBy}{item.purged ? ` · ${t('clinic.clinical.purged')}` : ''}</p>
                  {item.complaint && <p><strong>{t('clinic.clinical.complaintLabel')}</strong> {item.complaint}</p>}
                  {item.findings && <p><strong>{t('clinic.clinical.findingsLabel')}</strong> {item.findings}</p>}
                  {item.diagnosis && <p><strong>{t('clinic.clinical.diagnosisLabel')}</strong> {item.diagnosis}{item.icdCode ? ` (${item.icdCode})` : ''}</p>}
                  {item.treatment && <p><strong>{t('clinic.clinical.treatmentLabel')}</strong> {item.treatment}</p>}
                </li>
              ))}
            </ul>
          )}
          <Button size="sm" variant="outline" icon="list" className="self-start" onClick={() => setShowLog((value) => !value)}>{t('clinic.clinical.accessLog')}</Button>
          {showLog && <AccessLog log={log} timezone={timezone} />}
        </>
      )}
    </Section>
  );
}

/** @param {{ log: any, timezone?: string }} props */
function AccessLog({ log, timezone }) {
  const t = useT();
  return (
    QueryState({ query: log, label: t('clinic.clinical.accessLogLoading'), errorTitle: t('clinic.clinical.accessLogFailed') }) ?? (
      <ul className="max-h-72 divide-y divide-line overflow-y-auto text-sm">
        {log.data.length === 0 && <li className="py-2 text-ink-muted">{t('common.noRecords')}</li>}
        {log.data.map((entry) => (
          <li key={entry.id} className="flex flex-wrap justify-between gap-2 py-2">
            <span>{accessActionLabel(entry.action)}{entry.detail ? ` · ${entry.detail}` : ''}</span>
            <span className="text-xs text-ink-muted">{entry.actor} · {formatStamp(entry.at, timezone)}</span>
          </li>
        ))}
      </ul>
    )
  );
}
