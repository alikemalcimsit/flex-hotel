import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLINIC_BLOOD_TYPES, CLINIC_CONSENT_METHODS, CLINIC_GENDER_LABELS } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { APPOINTMENT_STATUS_TONES, PLAN_STATUS_TONES, clinicKeys, consentKindLabel, consentMethodLabel, formatDay, formatMoney, formatStamp } from '../../lib/clinic.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { AppointmentFormDialog } from './AppointmentDialogs.jsx';
import { ClinicGuard, Field, PlanLink, QueryState, Section, Tag } from './ClinicShared.jsx';

/**
 * Hasta kartı (modül 68): idari bilgi, KVKK onayları, randevular, tedavi planları, hesaplar (folyo bakiyesi, ödeme ve fatura
 * çekirdekte) ve — yalnız `clinic.clinical` ile — Klinik bölümü (alerji, ilaç, kronik hastalık, kan grubu, muayene notları,
 * erişim izi). Klinik bölüm açılınca okuma erişim izine yazılır; bu yüzden kendiliğinden açılmaz.
 */
export function PatientDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const hotel = useHotelContext();
  const timezone = hotel.data?.timezone;
  const patient = useQuery({ queryKey: clinicKeys.patient(id), queryFn: () => api(`/clinic/patients/${id}`) });
  const setup = useQuery({ queryKey: clinicKeys.setup(), queryFn: () => api('/clinic/setup') });
  const appointments = useQuery({ queryKey: clinicKeys.appointments({ patientId: id }), queryFn: () => api(withQuery('/clinic/appointments', { patientId: id, pageSize: 100 })) });
  const plans = useQuery({ queryKey: clinicKeys.plans({ patientId: id, status: 'ALL' }), queryFn: () => api(withQuery('/clinic/plans', { patientId: id, status: 'ALL', pageSize: 50 })) });
  const [booking, setBooking] = useState(false);
  const pending = QueryState({ query: patient, label: 'Hasta yükleniyor…', errorTitle: 'Hasta alınamadı' });
  const row = patient.data;

  return (
    <ClinicGuard>
      {pending ?? (
        <div className="flex flex-col gap-6">
          <PageHeader
            title={`${row.name} · ${row.fileNo}`}
            description={`${row.isTourist ? 'Sağlık turizmi hastası' : 'Hasta'} · kart ${formatStamp(row.createdAt, timezone)} (${row.createdBy})`}
            actions={can(PERMISSIONS.CLINIC_SCHEDULE) && setup.data ? <Button icon="plus" onClick={() => setBooking(true)}>Randevu ver</Button> : null}
          />
          <Section title="İdari bilgi">
            <dl className="grid gap-3 sm:grid-cols-4">
              <Field label="Telefon">{row.phone}</Field>
              <Field label="E-posta">{row.email}</Field>
              <Field label="Uyruk">{row.nationality}</Field>
              <Field label="Kimlik no">{row.idNumberMasked}</Field>
              <Field label="Doğum günü">{formatDay(row.birthDate)}</Field>
              <Field label="Cinsiyet">{CLINIC_GENDER_LABELS[row.gender] ?? null}</Field>
              <Field label="Tercüman">{row.interpreterLanguage}</Field>
              <Field label="Klinik veri saklama bitişi">{formatDay(row.retentionUntil)}</Field>
            </dl>
            {row.adminNote && <p className="rounded-item bg-surface-muted px-3 py-2 text-sm text-ink-soft">{row.adminNote}</p>}
            <p className="text-xs text-ink-muted">Ad, iletişim ve kimlik misafir kartındadır (CRM → misafir kartı); değişiklik oradan yapılır.</p>
          </Section>
          <ConsentSection patient={row} timezone={timezone} />
          <Section title="Randevular">
            <DataTable
              columns={[
                { key: 'day', header: 'Gün', render: (item) => `${formatDay(item.day)} ${item.start}` },
                { key: 'doctor', header: 'Hekim', render: (item) => item.doctorName },
                { key: 'service', header: 'Hizmet', render: (item) => item.sessionLabel ?? item.serviceName ?? '—' },
                { key: 'status', header: 'Durum', render: (item) => <Tag tone={APPOINTMENT_STATUS_TONES[item.status]}>{item.statusLabel}</Tag> },
              ]}
              rows={appointments.data?.items ?? []}
              isLoading={appointments.isPending}
              error={appointments.error}
              emptyTitle="Randevu yok"
            />
          </Section>
          <Section title="Tedavi planları" actions={can(PERMISSIONS.CLINIC_CLINICAL) ? <Link to={`/klinik/tedavi-planlari?hasta=${id}`} className="text-sm font-semibold text-ink hover:underline">Yeni plan →</Link> : null}>
            <DataTable
              columns={[
                { key: 'code', header: 'Plan', render: (item) => <PlanLink id={item.id}>{item.code} · {item.title}</PlanLink> },
                { key: 'status', header: 'Durum', render: (item) => <Tag tone={PLAN_STATUS_TONES[item.status]}>{item.statusLabel}</Tag> },
                { key: 'progress', header: 'Seans', render: (item) => `${item.progress.done}/${item.progress.total}` },
                { key: 'total', header: 'Toplam', className: 'text-right', render: (item) => formatMoney(item.total, hotel.data?.currency) },
              ]}
              rows={plans.data?.items ?? []}
              isLoading={plans.isPending}
              error={plans.error}
              emptyTitle="Plan yok"
            />
          </Section>
          <Section title="Hesaplar (folyo, ödeme, fatura)">
            {row.accounts.length === 0 ? (
              <p className="text-sm text-ink-muted">Henüz hesap yok. İlk ücretli işlemde (muayene, seans, transfer) kendiliğinden açılır.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {row.accounts.map((account) => (
                  <li key={account.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-semibold text-ink">{account.plan ?? 'Genel hesap (plansız işler)'}</span>
                      <span className="block text-xs text-ink-muted">{account.confirmationCode} · borç {formatMoney(account.charges, account.currency)} · ödenen {formatMoney(account.payments, account.currency)}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className={Number(account.balance) > 0 ? 'font-bold text-danger-ink' : 'font-semibold'}>{formatMoney(account.balance, account.currency)}</span>
                      {can(PERMISSIONS.FOLIO_VIEW) && <Link to={`/folyolar/${account.reservationId}`} className="text-sm font-semibold text-ink hover:underline">Folyo / ödeme →</Link>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-ink-muted">Ödeme, iade ve fatura çekirdeğin folyo ekranında (modül 15 / 16 / 17): bakiye sıfırlanıp folyo kapanınca fatura taslağı açılır.</p>
          </Section>
          {can(PERMISSIONS.CLINIC_CLINICAL) ? <ClinicalSection patient={row} setup={setup.data} timezone={timezone} /> : (
            <Alert tone="info" title="Klinik bilgi gizli">Alerji, ilaç ve muayene notları yalnız klinik yetkisi (clinic.clinical) olan personele açılır. {row.hasClinicalData ? 'Bu hastanın klinik kaydı var.' : ''}</Alert>
          )}
        </div>
      )}
      {booking && setup.data && row && <AppointmentFormDialog setup={setup.data} initial={{ day: new Date().toISOString().slice(0, 10), patient: { id: row.id, name: row.name, fileNo: row.fileNo } }} onClose={() => setBooking(false)} />}
    </ClinicGuard>
  );
}

/** KVKK onayları: güncel sürüm durumu, kayıt ve açık rızanın geri çekilmesi. @param {{ patient: any, timezone?: string }} props */
function ConsentSection({ patient, timezone }) {
  const can = useCan();
  const queryClient = useQueryClient();
  const [method, setMethod] = useState('WET_SIGNATURE');
  const [withdrawing, setWithdrawing] = useState(false);
  const [reason, setReason] = useState('');
  const settings = useQuery({ queryKey: clinicKeys.settings(), queryFn: () => api('/clinic/settings') });
  const onSaved = (row) => {
    queryClient.setQueryData(clinicKeys.patient(patient.id), row);
    toastSuccess('Onay kaydedildi');
    setWithdrawing(false);
  };
  const record = useMutation({ mutationFn: () => apiPost(`/clinic/patients/${patient.id}/consents`, { kinds: ['KVKK_NOTICE', 'KVKK_EXPLICIT'], method }), onSuccess: onSaved, onError: (error) => toastError(error.message) });
  const withdraw = useMutation({ mutationFn: () => apiPost(`/clinic/patients/${patient.id}/consents/withdraw`, { reason }), onSuccess: onSaved, onError: (error) => toastError(error.message) });
  const { consent } = patient;
  const canSchedule = can(PERMISSIONS.CLINIC_SCHEDULE);
  return (
    <Section title={`KVKK onayları (metin sürümü ${consent.version})`} actions={<Tag tone={consent.valid ? 'success' : 'danger'}>{consent.valid ? 'Güncel onay var' : consent.withdrawn ? 'Açık rıza geri çekildi' : 'Onay eksik'}</Tag>}>
      {!consent.valid && (
        <p className="text-sm text-ink-soft">
          Eksik: {consent.missing.map(consentKindLabel).join(', ')}. Onay olmadan klinik bilgi (alerji, ilaç, muayene notu) yazılamaz. Metni hastaya okutun / imzalatın, sonra kaydedin.
        </p>
      )}
      {settings.data && (
        <details className="rounded-item border border-line p-3 text-sm">
          <summary className="cursor-pointer font-semibold text-ink">Metinleri göster (hastaya verilecek)</summary>
          <p className="mt-2 whitespace-pre-line text-ink-soft"><strong>Aydınlatma metni:</strong> {settings.data.consentNoticeText}</p>
          <p className="mt-2 whitespace-pre-line text-ink-soft"><strong>Açık rıza:</strong> {settings.data.consentExplicitText}</p>
        </details>
      )}
      {canSchedule && !consent.valid && !consent.withdrawn && (
        <div className="flex flex-wrap items-end gap-3">
          <Select label="Nasıl alındı" value={method} onChange={(event) => setMethod(event.target.value)} options={CLINIC_CONSENT_METHODS.map((value) => ({ value, label: consentMethodLabel(value) }))} />
          <Button icon="check" disabled={record.isPending} onClick={() => record.mutate()}>Aydınlatma + açık rızayı kaydet</Button>
        </div>
      )}
      {canSchedule && consent.withdrawn && (
        <div className="flex flex-wrap items-end gap-3">
          <Select label="Nasıl alındı" value={method} onChange={(event) => setMethod(event.target.value)} options={CLINIC_CONSENT_METHODS.map((value) => ({ value, label: consentMethodLabel(value) }))} />
          <Button variant="outline" icon="check" disabled={record.isPending} onClick={() => record.mutate()}>Hasta yeniden rıza verdi — kaydet</Button>
        </div>
      )}
      {canSchedule && consent.valid && !withdrawing && <Button size="sm" variant="dangerSoft" className="self-start" onClick={() => setWithdrawing(true)}>Açık rızayı geri çek (hastanın başvurusu)</Button>}
      {withdrawing && (
        <div className="flex flex-wrap items-end gap-3">
          <Input label="Gerekçe / başvuru" value={reason} onChange={(event) => setReason(event.target.value)} className="min-w-[18rem]" />
          <Button variant="danger" disabled={withdraw.isPending || reason.trim().length < 3} onClick={() => withdraw.mutate()}>Geri çek</Button>
          <Button variant="outline" onClick={() => setWithdrawing(false)}>Vazgeç</Button>
        </div>
      )}
      {consent.records.length > 0 && (
        <ul className="divide-y divide-line text-sm">
          {consent.records.map((record) => (
            <li key={record.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span>{consentKindLabel(record.kind)} · sürüm {record.version} · {consentMethodLabel(record.method)}</span>
              <span className="text-xs text-ink-muted">
                {formatStamp(record.givenAt, timezone)} ({record.recordedBy}){record.withdrawnAt ? ` · geri çekildi ${formatStamp(record.withdrawnAt, timezone)}: ${record.withdrawReason}` : ''}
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
  const saveInfo = useMutation({ mutationFn: (body) => apiPut(`/clinic/patients/${patient.id}/clinical`, body), onSuccess: (data) => { onSaved(data, 'Klinik bilgi kaydedildi'); setEditing(null); }, onError: (error) => toastError(error.message) });
  const saveNote = useMutation({ mutationFn: (body) => apiPost(`/clinic/patients/${patient.id}/notes`, body), onSuccess: (data) => { onSaved(data, 'Muayene notu eklendi'); setNote(null); }, onError: (error) => toastError(error.message) });

  if (!open) {
    return (
      <Section title="Klinik bilgi (özel nitelikli veri)">
        <p className="text-sm text-ink-soft">Alerji, ilaç, kronik hastalık ve muayene notları şifreli saklanır. Açtığınızda okuma sizin adınızla erişim izine yazılır.</p>
        <div className="flex gap-2">
          <Button icon="eye" onClick={() => setOpen(true)}>Klinik bilgiyi göster</Button>
          <Button variant="outline" icon="list" onClick={() => setShowLog((value) => !value)}>Erişim izi</Button>
        </div>
        {showLog && <AccessLog log={log} timezone={timezone} />}
      </Section>
    );
  }
  const data = clinical.data;
  const doctorOptions = [{ value: '', label: 'Seçilmedi' }, ...(setup?.doctors ?? []).filter((row) => row.active).map((row) => ({ value: row.id, label: row.displayName }))];
  return (
    <Section title="Klinik bilgi (özel nitelikli veri)" actions={<div className="flex gap-2"><Button size="sm" variant="outline" icon="refresh" onClick={() => clinical.refetch()}>Yenile</Button><Button size="sm" variant="ghost" icon="eyeOff" onClick={() => { setOpen(false); queryClient.removeQueries({ queryKey: clinicKeys.clinical(patient.id) }); }}>Gizle</Button></div>}>
      {QueryState({ query: clinical, label: 'Klinik bilgi açılıyor…', errorTitle: 'Klinik bilgi alınamadı' }) ?? (
        <>
          {!patient.consent.valid && <Alert tone="warning" title="Onay eksik">Güncel KVKK onayı olmadan yeni klinik bilgi yazılamaz (var olan bilgi okunur).</Alert>}
          {data.purgedAt && <Alert tone="info" title="Saklama süresi doldu">Klinik veri {formatStamp(data.purgedAt, timezone)} tarihinde imha edildi.</Alert>}
          {editing ? (
            <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); saveInfo.mutate({ ...editing, bloodType: editing.bloodType || null, expectedUpdatedAt: data.version }); }}>
              <Select label="Kan grubu" value={editing.bloodType} onChange={(event) => setEditing({ ...editing, bloodType: event.target.value })} options={[{ value: '', label: 'Bilinmiyor' }, ...CLINIC_BLOOD_TYPES.map((value) => ({ value, label: value }))]} />
              <Textarea label="Alerjiler" rows={2} value={editing.allergies} onChange={(event) => setEditing({ ...editing, allergies: event.target.value })} />
              <Textarea label="Kullandığı ilaçlar" rows={2} value={editing.medications} onChange={(event) => setEditing({ ...editing, medications: event.target.value })} />
              <Textarea label="Kronik hastalıklar" rows={2} value={editing.chronicConditions} onChange={(event) => setEditing({ ...editing, chronicConditions: event.target.value })} />
              <Textarea className="sm:col-span-2" label="Genel klinik not" rows={3} value={editing.notes} onChange={(event) => setEditing({ ...editing, notes: event.target.value })} />
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>Vazgeç</Button>
                <Button type="submit" icon="check" disabled={saveInfo.isPending}>Kaydet</Button>
              </div>
            </form>
          ) : (
            <>
              <dl className="grid gap-3 sm:grid-cols-2">
                <Field label="Kan grubu">{data.bloodType}</Field>
                <Field label="Alerjiler">{data.allergies}</Field>
                <Field label="Kullandığı ilaçlar">{data.medications}</Field>
                <Field label="Kronik hastalıklar">{data.chronicConditions}</Field>
              </dl>
              {data.notes && <p className="whitespace-pre-line rounded-item bg-surface-muted px-3 py-2 text-sm">{data.notes}</p>}
              <p className="text-xs text-ink-muted">{data.updatedAt ? `Son değişiklik ${formatStamp(data.updatedAt, timezone)} · ${data.updatedBy}` : 'Henüz klinik bilgi girilmedi.'}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" icon="pencil" onClick={() => setEditing(Object.fromEntries(Object.keys(CLINICAL_FORM).map((key) => [key, data[key] ?? ''])))}>Bilgiyi düzenle</Button>
                <Button size="sm" icon="plus" onClick={() => setNote({ ...NOTE_FORM })}>Muayene notu ekle</Button>
              </div>
            </>
          )}
          {note && (
            <form className="grid gap-3 rounded-item border border-line p-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); saveNote.mutate({ ...Object.fromEntries(Object.entries(note).map(([key, value]) => [key, value || null])) }); }}>
              <Select label="Hekim" value={note.doctorId} onChange={(event) => setNote({ ...note, doctorId: event.target.value })} options={doctorOptions} />
              <Input label="ICD-10 kodu" value={note.icdCode} onChange={(event) => setNote({ ...note, icdCode: event.target.value })} placeholder="K04.0" />
              <Textarea label="Şikâyet" rows={2} value={note.complaint} onChange={(event) => setNote({ ...note, complaint: event.target.value })} />
              <Textarea label="Bulgular" rows={2} value={note.findings} onChange={(event) => setNote({ ...note, findings: event.target.value })} />
              <Textarea label="Tanı" rows={2} value={note.diagnosis} onChange={(event) => setNote({ ...note, diagnosis: event.target.value })} />
              <Textarea label="Tedavi / öneri" rows={2} value={note.treatment} onChange={(event) => setNote({ ...note, treatment: event.target.value })} />
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="outline" onClick={() => setNote(null)}>Vazgeç</Button>
                <Button type="submit" icon="check" disabled={saveNote.isPending}>Notu kaydet (silinemez)</Button>
              </div>
            </form>
          )}
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Muayene notları</h3>
          {data.notes.length === 0 ? (
            <p className="text-sm text-ink-muted">Not yok.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.notes.map((item) => (
                <li key={item.id} className="rounded-item border border-line p-3 text-sm">
                  <p className="text-xs text-ink-muted">{formatStamp(item.createdAt, timezone)} · {item.doctor ?? item.createdBy}{item.purged ? ' · imha edildi' : ''}</p>
                  {item.complaint && <p><strong>Şikâyet:</strong> {item.complaint}</p>}
                  {item.findings && <p><strong>Bulgular:</strong> {item.findings}</p>}
                  {item.diagnosis && <p><strong>Tanı:</strong> {item.diagnosis}{item.icdCode ? ` (${item.icdCode})` : ''}</p>}
                  {item.treatment && <p><strong>Tedavi / öneri:</strong> {item.treatment}</p>}
                </li>
              ))}
            </ul>
          )}
          <Button size="sm" variant="outline" icon="list" className="self-start" onClick={() => setShowLog((value) => !value)}>Erişim izi</Button>
          {showLog && <AccessLog log={log} timezone={timezone} />}
        </>
      )}
    </Section>
  );
}

/** @param {{ log: any, timezone?: string }} props */
function AccessLog({ log, timezone }) {
  return (
    QueryState({ query: log, label: 'Erişim izi yükleniyor…', errorTitle: 'Erişim izi alınamadı' }) ?? (
      <ul className="max-h-72 divide-y divide-line overflow-y-auto text-sm">
        {log.data.length === 0 && <li className="py-2 text-ink-muted">Kayıt yok.</li>}
        {log.data.map((entry) => (
          <li key={entry.id} className="flex flex-wrap justify-between gap-2 py-2">
            <span>{entry.actionLabel}{entry.detail ? ` · ${entry.detail}` : ''}</span>
            <span className="text-xs text-ink-muted">{entry.actor} · {formatStamp(entry.at, timezone)}</span>
          </li>
        ))}
      </ul>
    )
  );
}
