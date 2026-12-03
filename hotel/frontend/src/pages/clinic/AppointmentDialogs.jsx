import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Checkbox, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { APPOINTMENT_STATUS_TONES, NEXT_STATUSES, appointmentStatusLabel, clinicKeys, formatDay, formatMoney, newRequestId } from '../../lib/clinic.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { PatientField } from './PatientField.jsx';
import { Field, Tag } from './ClinicShared.jsx';

/**
 * Randevu formları (modül 68): yeni randevu / taşıma ve randevu ayrıntısı (durum düğmeleri).
 */

const none = (label) => ({ value: '', label });

/**
 * Yeni randevu ya da taşıma. Hizmet seçilince süre, cihaz ve fiyat hizmetten; plan seansı seçilince fiyat plandan. Seçilen
 * hekim ve gün için boş saatler önerilir.
 * @param {{ setup: any, initial?: { day: string, time?: string, doctorId?: string, patient?: any }, appointment?: any, onClose: () => void, onSaved?: (row: any) => void }} props
 */
export function AppointmentFormDialog({ setup, initial = { day: '' }, appointment = null, onClose, onSaved }) {
  const editing = Boolean(appointment);
  const queryClient = useQueryClient();
  const [requestId] = useState(newRequestId);
  const [patient, setPatient] = useState(appointment ? { id: appointment.patientId, name: appointment.patientName, fileNo: appointment.fileNo } : (initial.patient ?? null));
  const [form, setForm] = useState(() => ({
    doctorId: appointment?.doctorId ?? initial.doctorId ?? setup.doctors.find((doctor) => doctor.active)?.id ?? '',
    serviceId: appointment?.serviceId ?? '',
    planId: appointment?.planId ?? '',
    sessionId: appointment?.sessionId ?? '',
    roomId: appointment?.roomId ?? '',
    deviceId: appointment?.deviceId ?? '',
    day: appointment?.day ?? initial.day,
    time: appointment?.start ?? initial.time ?? '09:00',
    durationMinutes: String(appointment?.durationMinutes ?? ''),
    note: appointment?.note ?? '',
    allowOutsideHours: false,
  }));
  const [errors, setErrors] = useState({});
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const service = setup.services.find((row) => row.id === form.serviceId);
  const doctor = setup.doctors.find((row) => row.id === form.doctorId);

  // Hastanın kabul edilmiş planları ve bekleyen seansları (seans randevusu için).
  const plans = useQuery({
    queryKey: clinicKeys.plans({ patientId: patient?.id, status: 'ACCEPTED' }),
    queryFn: () => api(withQuery('/clinic/plans', { patientId: patient.id, status: 'ACCEPTED', pageSize: 20 })),
    enabled: Boolean(patient) && !editing,
  });
  const plan = useQuery({ queryKey: clinicKeys.plan(form.planId), queryFn: () => api(`/clinic/plans/${form.planId}`), enabled: Boolean(form.planId) && !editing });
  const openSessions = (plan.data?.sessions ?? []).filter((session) => session.status === 'PLANNED' && !session.appointment);

  const duration = Number(form.durationMinutes) || service?.durationMinutes || 30;
  const free = useQuery({
    queryKey: clinicKeys.availability({ doctorId: form.doctorId, day: form.day, duration }),
    queryFn: () => api(withQuery('/clinic/availability', { doctorId: form.doctorId, day: form.day, durationMinutes: duration })),
    enabled: Boolean(form.doctorId && /^\d{4}-\d{2}-\d{2}$/.test(form.day)),
  });

  const save = useMutation({
    mutationFn: (body) => (editing ? apiPut(`/clinic/appointments/${appointment.id}`, body) : apiPost('/clinic/appointments', body)),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: clinicKeys.all });
      toastSuccess(editing ? 'Randevu güncellendi' : 'Randevu açıldı');
      onSaved?.(row);
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    if (!patient) return setErrors({ patientId: 'Hastayı seçin' });
    const start = `${form.day}T${form.time}`;
    const common = { doctorId: form.doctorId, roomId: form.roomId || null, deviceId: form.deviceId || null, start, note: form.note || null, allowOutsideHours: form.allowOutsideHours };
    if (editing) return save.mutate({ ...common, expectedUpdatedAt: appointment.updatedAt, durationMinutes: duration });
    return save.mutate({
      ...common,
      requestId,
      patientId: patient.id,
      serviceId: form.sessionId ? null : form.serviceId || null,
      sessionId: form.sessionId || null,
      durationMinutes: form.durationMinutes ? Number(form.durationMinutes) : form.serviceId || form.sessionId ? null : duration,
      // Oda / cihaz boşsa sunucu hekimin varsayılan odasını ve hizmetin cihazını kullanır.
      ...(form.roomId ? {} : { roomId: undefined }),
      ...(form.deviceId ? {} : { deviceId: undefined }),
    });
  }

  const doctorOptions = setup.doctors.filter((row) => row.active || row.id === form.doctorId).map((row) => ({ value: row.id, label: `${row.displayName}${row.specialty ? ` · ${row.specialty}` : ''}` }));
  const serviceOptions = [none('Seçilmedi (süreyi girin)'), ...setup.services.filter((row) => row.active).map((row) => ({ value: row.id, label: `${row.name} · ${row.durationMinutes} dk · ${formatMoney(row.price)}` }))];
  const roomOptions = [none(doctor?.defaultRoomId ? 'Hekimin odası' : 'Oda yok'), ...setup.rooms.map((row) => ({ value: row.id, label: `${row.number}${row.roomType ? ` · ${row.roomType}` : ''}` }))];
  const deviceOptions = [none(service?.deviceId ? 'Hizmetin cihazı' : 'Cihaz yok'), ...setup.devices.filter((row) => row.active).map((row) => ({ value: row.id, label: row.name }))];

  return (
    <Modal
      open
      size="lg"
      title={editing ? 'Randevuyu taşı / düzenle' : 'Yeni randevu'}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" form="clinic-appointment-form" icon="check" disabled={save.isPending}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
        </div>
      }
    >
      <form id="clinic-appointment-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <PatientField value={patient} onChange={(value) => { setPatient(value); set('planId', ''); set('sessionId', ''); }} error={errors.patientId} disabled={editing} />
        </div>
        <Select label="Hekim" value={form.doctorId} onChange={(event) => set('doctorId', event.target.value)} options={doctorOptions} error={errors.doctorId} />
        {!editing && (
          <Select label="Hizmet" value={form.serviceId} onChange={(event) => set('serviceId', event.target.value)} options={serviceOptions} error={errors.serviceId} disabled={Boolean(form.sessionId)} />
        )}
        {!editing && (plans.data?.items?.length ?? 0) > 0 && (
          <>
            <Select label="Tedavi planı (seans randevusu)" value={form.planId} onChange={(event) => { set('planId', event.target.value); set('sessionId', ''); }} options={[none('Plansız randevu'), ...plans.data.items.map((row) => ({ value: row.id, label: `${row.code} · ${row.title}` }))]} />
            <Select label="Seans" value={form.sessionId} onChange={(event) => set('sessionId', event.target.value)} options={[none(form.planId ? 'Seans seçin' : '—'), ...openSessions.map((row) => ({ value: row.id, label: row.label }))]} disabled={!form.planId} error={errors.sessionId} />
          </>
        )}
        <Input label="Gün" type="date" value={form.day} onChange={(event) => set('day', event.target.value)} error={errors.start} />
        <Input label="Saat" type="time" step={300} value={form.time} onChange={(event) => set('time', event.target.value)} />
        <Input label="Süre (dakika)" inputMode="numeric" value={form.durationMinutes} placeholder={service ? String(service.durationMinutes) : '30'} onChange={(event) => set('durationMinutes', event.target.value.replace(/\D/g, ''))} error={errors.durationMinutes} />
        <Select label="Muayene odası" value={form.roomId} onChange={(event) => set('roomId', event.target.value)} options={roomOptions} error={errors.roomId} />
        <Select label="Cihaz" value={form.deviceId} onChange={(event) => set('deviceId', event.target.value)} options={deviceOptions} error={errors.deviceId} />
        <div className="sm:col-span-2">
          <p className="mb-1 text-xs font-semibold text-ink-muted">Boş saatler ({duration} dk)</p>
          {free.isPending ? (
            <p className="text-xs text-ink-muted">Hekim ve gün seçin…</p>
          ) : free.data?.slots?.length ? (
            <div className="flex flex-wrap gap-1.5">
              {free.data.slots.slice(0, 40).map((slot) => (
                <button key={slot} type="button" onClick={() => set('time', slot)} className={`rounded-item border px-2 py-1 text-xs font-semibold ${form.time === slot ? 'border-sec bg-sec text-white' : 'border-line-strong text-ink hover:bg-surface-muted'}`}>
                  {slot}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-ink-muted">Bu gün boş saat yok (çalışma saati, izin ya da dolu).</p>
          )}
        </div>
        <Textarea className="sm:col-span-2" label="İdari not (klinik bilgi yazmayın)" rows={2} value={form.note} onChange={(event) => set('note', event.target.value)} error={errors.note} />
        <div className="sm:col-span-2">
          <Checkbox id="clinic-outside-hours" label="Hekimin çalışma saati dışında (hekimle konuşuldu)" checked={form.allowOutsideHours} onChange={(event) => set('allowOutsideHours', event.target.checked)} />
        </div>
      </form>
    </Modal>
  );
}

/**
 * Randevu ayrıntısı: bilgiler, durum düğmeleri (geçişe uygun olanlar), taşıma, hasta kartı.
 * @param {{ id: string, setup: any, onClose: () => void, timezone?: string }} props
 */
export function AppointmentDetailDialog({ id, setup, onClose }) {
  const can = useCan();
  const canSchedule = can(PERMISSIONS.CLINIC_SCHEDULE);
  const queryClient = useQueryClient();
  const detail = useQuery({ queryKey: clinicKeys.appointment(id), queryFn: () => api(`/clinic/appointments/${id}`) });
  const [moving, setMoving] = useState(false);
  const [pending, setPending] = useState(null);
  const [reason, setReason] = useState('');
  const [waiveFee, setWaiveFee] = useState(false);
  const change = useMutation({
    mutationFn: (body) => apiPost(`/clinic/appointments/${id}/status`, body),
    onSuccess: (row) => {
      queryClient.setQueryData(clinicKeys.appointment(id), row);
      queryClient.invalidateQueries({ queryKey: ['clinic', 'calendar'] });
      toastSuccess(`Randevu: ${appointmentStatusLabel(row.status)}`);
      setPending(null);
      setReason('');
    },
    onError: (error) => toastError(error.message),
  });
  const row = detail.data;
  const next = useMemo(() => (row ? (NEXT_STATUSES[row.status] ?? []) : []), [row]);

  if (moving && row) return <AppointmentFormDialog setup={setup} appointment={row} onClose={() => setMoving(false)} />;
  return (
    <Modal open size="md" title="Randevu" onClose={onClose}>
      {detail.isPending && <p className="text-sm text-ink-muted">Yükleniyor…</p>}
      {detail.isError && <Alert tone="danger" title="Randevu alınamadı">{detail.error.message}</Alert>}
      {row && (
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Link to={`/klinik/hastalar/${row.patientId}`} className="text-base font-bold text-ink hover:underline">{row.patientName}</Link>
              <p className="text-xs text-ink-muted">{row.fileNo}{row.phone ? ` · ${row.phone}` : ''}</p>
            </div>
            <Tag tone={APPOINTMENT_STATUS_TONES[row.status]}>{row.statusLabel}</Tag>
          </div>
          <dl className="grid grid-cols-2 gap-3">
            <Field label="Gün / saat">{`${formatDay(row.day)} ${row.start}–${row.end}`}</Field>
            <Field label="Hekim">{row.doctorName}</Field>
            <Field label="Hizmet">{row.sessionLabel ?? row.serviceName}</Field>
            <Field label="Oda / cihaz">{[row.roomNumber, row.deviceName].filter(Boolean).join(' · ') || '—'}</Field>
            <Field label="Fiyat">{row.sessionLabel ? 'Plandan' : row.price ? formatMoney(row.price) : '—'}</Field>
            <Field label="Hesaba yazıldı">{row.charged ? 'Evet' : 'Hayır'}</Field>
          </dl>
          {row.note && <p className="rounded-item bg-surface-muted px-3 py-2 text-sm text-ink-soft">{row.note}</p>}
          {row.cancelReason && <p className="text-xs text-ink-muted">Gerekçe: {row.cancelReason}</p>}
          {canSchedule && next.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {['PLANNED', 'CONFIRMED'].includes(row.status) && <Button size="sm" variant="outline" icon="calendar" onClick={() => setMoving(true)}>Taşı</Button>}
              {next.map((status) => (
                <Button
                  key={status}
                  size="sm"
                  variant={status === 'CANCELLED' || status === 'NO_SHOW' ? 'dangerSoft' : 'secondary'}
                  disabled={change.isPending}
                  onClick={() => (status === 'CANCELLED' || status === 'NO_SHOW' ? setPending(status) : change.mutate({ expectedUpdatedAt: row.updatedAt, status }))}
                >
                  {appointmentStatusLabel(status)}
                </Button>
              ))}
            </div>
          )}
          {pending && (
            <div className="flex flex-col gap-2 rounded-item border border-line p-3">
              <Input label={pending === 'CANCELLED' ? 'İptal gerekçesi' : 'Not (isteğe bağlı)'} value={reason} onChange={(event) => setReason(event.target.value)} />
              {pending === 'NO_SHOW' && <Checkbox id="clinic-waive-fee" label="Gelmedi bedelini yazma" checked={waiveFee} onChange={(event) => setWaiveFee(event.target.checked)} />}
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setPending(null)}>Vazgeç</Button>
                <Button size="sm" variant="danger" disabled={change.isPending} onClick={() => change.mutate({ expectedUpdatedAt: row.updatedAt, status: pending, reason: reason || null, waiveFee })}>
                  {appointmentStatusLabel(pending)} olarak işaretle
                </Button>
              </div>
            </div>
          )}
          <p className="text-xs text-ink-muted">
            Muayene notu hasta kartının "Klinik" sekmesinden yazılır (yetkili hekim). Ödeme ve fatura: hasta kartı → Hesaplar.
          </p>
        </div>
      )}
    </Modal>
  );
}
