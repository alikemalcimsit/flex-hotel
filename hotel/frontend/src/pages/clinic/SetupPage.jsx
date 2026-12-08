import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLINIC_TAX_CATEGORIES } from '@hotelos/hotel-contracts';
import { Button, Checkbox, Input, Select } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost, apiPut } from '../../lib/api.js';
import { clinicKeys, exceptionKindLabel, formatDay, formatMoney, toAmount, weekdayLabel } from '../../lib/clinic.js';
import { weekdayShort } from '../../lib/weekday.js';
import { TAX_APPLIES_TO_LABELS } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ClinicGuard, QueryState, Section, Tag } from './ClinicShared.jsx';

/**
 * Hizmetler & hekimler (modül 68): hizmet kataloğu (süre, fiyat, vergi, cihaz), hekimler ve haftalık çalışma saatleri,
 * hekim izni / ek çalışma, uzmanlıklar, cihazlar. Muayene odaları çekirdeğin odalarıdır ("Muayene odaları" menüsü).
 */
export function SetupPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.CLINIC_MANAGE);
  const setup = useQuery({ queryKey: clinicKeys.setup(), queryFn: () => api('/clinic/setup') });
  const [service, setService] = useState(null);
  const [doctor, setDoctor] = useState(null);
  const [exceptionsOf, setExceptionsOf] = useState(null);
  const pending = QueryState({ query: setup, label: t('clinic.common.setupLoading'), errorTitle: t('clinic.common.setupLoadFailed') });
  const data = setup.data;
  return (
    <ClinicGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title={t('clinic.setup.title')} description={t('clinic.setup.description')} />
        {pending ?? (
          <>
            <Section title={t('clinic.setup.services')} actions={canManage ? <Button size="sm" icon="plus" onClick={() => setService({})}>{t('clinic.setup.addService')}</Button> : null}>
              <ul className="divide-y divide-line text-sm">
                {data.services.length === 0 && <li className="py-2 text-ink-muted">{t('clinic.setup.noServices')}</li>}
                {data.services.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-semibold text-ink">{row.name}</span>
                      <span className="block text-xs text-ink-muted">{t('clinic.common.minutes', { minutes: row.durationMinutes })} · {formatMoney(row.price)} · {t('clinic.setup.taxPrefix', { tax: TAX_APPLIES_TO_LABELS[row.taxCategory] ?? row.taxCategory })}{row.specialty ? ` · ${row.specialty}` : ''}{row.device ? ` · ${t('clinic.setup.devicePrefix', { device: row.device })}` : ''}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      {!row.active && <Tag tone="neutral">{t('clinic.setup.inactive')}</Tag>}
                      {canManage && <Button size="sm" variant="ghost" icon="pencil" onClick={() => setService(row)}>{t('clinic.common.edit')}</Button>}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
            <Section title={t('clinic.setup.doctors')} actions={canManage ? <Button size="sm" icon="plus" onClick={() => setDoctor({})}>{t('clinic.setup.addDoctor')}</Button> : null}>
              <ul className="divide-y divide-line text-sm">
                {data.doctors.length === 0 && <li className="py-2 text-ink-muted">{t('clinic.setup.noDoctors')}</li>}
                {data.doctors.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-semibold text-ink">{row.displayName}</span>
                      <span className="block text-xs text-ink-muted">
                        {row.specialty ?? t('clinic.setup.noSpecialty')} · {row.hours.length ? summarizeHours(row.hours) : t('clinic.setup.noHours')}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      {!row.active && <Tag tone="neutral">{t('clinic.setup.inactive')}</Tag>}
                      <Button size="sm" variant="ghost" icon="calendar" onClick={() => setExceptionsOf(row)}>{t('clinic.setup.exceptions')}</Button>
                      {canManage && <Button size="sm" variant="ghost" icon="pencil" onClick={() => setDoctor(row)}>{t('clinic.common.edit')}</Button>}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
            <div className="grid gap-6 lg:grid-cols-2">
              <NameList title={t('clinic.setup.specialties')} path="specialties" rows={data.specialties} canManage={canManage} />
              <NameList title={t('clinic.setup.devices')} path="devices" rows={data.devices} canManage={canManage} />
            </div>
          </>
        )}
      </div>
      {service && data && <ServiceDialog row={service} setup={data} onClose={() => setService(null)} />}
      {doctor && data && <DoctorDialog row={doctor} setup={data} onClose={() => setDoctor(null)} />}
      {exceptionsOf && <ExceptionsDialog doctor={exceptionsOf} onClose={() => setExceptionsOf(null)} />}
    </ClinicGuard>
  );
}

/** "Pzt 09:00–12:30, 13:30–18:00 · Sal …" gibi kısa özet. @param {Array<{ weekday: number, start: string, end: string }>} hours */
function summarizeHours(hours) {
  const byDay = new Map();
  for (const hour of hours) byDay.set(hour.weekday, [...(byDay.get(hour.weekday) ?? []), `${hour.start}–${hour.end}`]);
  return [...byDay.entries()].map(([weekday, ranges]) => `${weekdayShort(weekday)} ${ranges.join(', ')}`).join(' · ');
}

/** Kaydet / güncelle ortak mutasyonu. */
function useSave(onClose, message) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ method, path, body }) => (method === 'PUT' ? apiPut(path, body) : apiPost(path, body)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: clinicKeys.setup() });
      toastSuccess(message);
      onClose?.();
    },
    onError: (error) => toastError(error.message),
  });
}

/** @param {{ title: string, path: string, rows: any[], canManage: boolean }} props */
function NameList({ title, path, rows, canManage }) {
  const t = useT();
  const [name, setName] = useState('');
  const save = useSave(() => setName(''), t('clinic.setup.nameListSaved', { title }));
  return (
    <Section title={title}>
      <ul className="divide-y divide-line text-sm">
        {rows.length === 0 && <li className="py-2 text-ink-muted">{t('common.noRecords')}</li>}
        {rows.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-3 py-2">
            <span className={row.active ? 'text-ink' : 'text-ink-muted line-through'}>{row.name}</span>
            {canManage && <Button size="sm" variant="ghost" onClick={() => save.mutate({ method: 'PUT', path: `/clinic/${path}/${row.id}`, body: { name: row.name, note: row.note ?? null, active: !row.active } })}>{row.active ? t('clinic.setup.deactivate') : t('clinic.setup.activate')}</Button>}
          </li>
        ))}
      </ul>
      {canManage && (
        <div className="flex items-end gap-2">
          <Input label={t('clinic.setup.newName')} value={name} onChange={(event) => setName(event.target.value)} className="flex-1" />
          <Button icon="plus" disabled={!name.trim() || save.isPending} onClick={() => save.mutate({ method: 'POST', path: `/clinic/${path}`, body: { name: name.trim() } })}>{t('clinic.common.add')}</Button>
        </div>
      )}
    </Section>
  );
}

/** @param {{ row: any, setup: any, onClose: () => void }} props */
function ServiceDialog({ row, setup, onClose }) {
  const t = useT();
  const editing = Boolean(row.id);
  const [form, setForm] = useState({ name: row.name ?? '', specialtyId: row.specialtyId ?? '', durationMinutes: String(row.durationMinutes ?? 30), price: row.price ? row.price.replace('.', ',') : '', taxCategory: row.taxCategory ?? 'OTHER', deviceId: row.deviceId ?? '', active: row.active ?? true });
  const save = useSave(onClose, t('clinic.setup.serviceSaved'));
  const submit = () =>
    save.mutate({
      method: editing ? 'PUT' : 'POST',
      path: editing ? `/clinic/services/${row.id}` : '/clinic/services',
      body: { ...(editing ? { expectedUpdatedAt: row.updatedAt } : {}), name: form.name, specialtyId: form.specialtyId || null, durationMinutes: Number(form.durationMinutes), price: toAmount(form.price) ?? form.price, taxCategory: form.taxCategory, deviceId: form.deviceId || null, active: form.active },
    });
  return (
    <Modal open title={editing ? t('clinic.setup.editService') : t('clinic.setup.newService')} onClose={onClose} footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button icon="check" disabled={save.isPending} onClick={submit}>{t('common.save')}</Button></div>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input className="sm:col-span-2" label={t('clinic.setup.name')} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={t('clinic.setup.serviceNamePlaceholder')} />
        <Input label={t('clinic.common.durationMinutes')} inputMode="numeric" value={form.durationMinutes} onChange={(event) => setForm({ ...form, durationMinutes: event.target.value.replace(/\D/g, '') })} />
        <Input label={t('clinic.setup.price')} inputMode="decimal" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
        <Select label={t('clinic.setup.taxCategory')} value={form.taxCategory} onChange={(event) => setForm({ ...form, taxCategory: event.target.value })} options={CLINIC_TAX_CATEGORIES.map((value) => ({ value, label: TAX_APPLIES_TO_LABELS[value] ?? value }))} />
        <Select label={t('clinic.setup.specialty')} value={form.specialtyId} onChange={(event) => setForm({ ...form, specialtyId: event.target.value })} options={[{ value: '', label: t('clinic.common.notSelected') }, ...setup.specialties.map((item) => ({ value: item.id, label: item.name }))]} />
        <Select label={t('clinic.setup.device')} value={form.deviceId} onChange={(event) => setForm({ ...form, deviceId: event.target.value })} options={[{ value: '', label: t('clinic.setup.noDevice') }, ...setup.devices.map((item) => ({ value: item.id, label: item.name }))]} />
        <Checkbox id="clinic-service-active" label={t('clinic.setup.serviceActive')} checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
        <p className="text-xs text-ink-muted sm:col-span-2">{t('clinic.setup.serviceHint')}</p>
      </div>
    </Modal>
  );
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/** @param {{ row: any, setup: any, onClose: () => void }} props */
function DoctorDialog({ row, setup, onClose }) {
  const t = useT();
  const editing = Boolean(row.id);
  const [form, setForm] = useState({ name: row.name ?? '', title: row.title ?? '', specialtyId: row.specialtyId ?? '', userId: row.userId ?? '', defaultRoomId: row.defaultRoomId ?? '', color: row.color ?? '', sortOrder: String(row.sortOrder ?? 0), active: row.active ?? true });
  const [hours, setHours] = useState(row.hours ?? WEEKDAYS.slice(0, 5).flatMap((weekday) => [{ weekday, start: '09:00', end: '12:30' }, { weekday, start: '13:30', end: '18:00' }]));
  const save = useSave(onClose, t('clinic.setup.doctorSaved'));
  const submit = () =>
    save.mutate({
      method: editing ? 'PUT' : 'POST',
      path: editing ? `/clinic/doctors/${row.id}` : '/clinic/doctors',
      body: { ...(editing ? { expectedUpdatedAt: row.updatedAt } : {}), name: form.name, title: form.title || null, specialtyId: form.specialtyId || null, userId: form.userId || null, defaultRoomId: form.defaultRoomId || null, color: form.color || null, sortOrder: Number(form.sortOrder) || 0, active: form.active, hours },
    });
  const setHour = (index, patch) => setHours((current) => current.map((hour, at) => (at === index ? { ...hour, ...patch } : hour)));
  return (
    <Modal open size="lg" title={editing ? t('clinic.setup.editDoctor') : t('clinic.setup.newDoctor')} onClose={onClose} footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button icon="check" disabled={save.isPending} onClick={submit}>{t('common.save')}</Button></div>}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label={t('clinic.setup.doctorTitle')} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder={t('clinic.setup.doctorTitlePlaceholder')} />
          <Input className="sm:col-span-2" label={t('clinic.setup.fullName')} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <Select label={t('clinic.setup.specialty')} value={form.specialtyId} onChange={(event) => setForm({ ...form, specialtyId: event.target.value })} options={[{ value: '', label: t('clinic.common.notSelected') }, ...setup.specialties.map((item) => ({ value: item.id, label: item.name }))]} />
          <Select label={t('clinic.setup.defaultRoom')} value={form.defaultRoomId} onChange={(event) => setForm({ ...form, defaultRoomId: event.target.value })} options={[{ value: '', label: t('common.none') }, ...setup.rooms.map((item) => ({ value: item.id, label: item.number }))]} />
          <Select label={t('clinic.setup.userAccount')} value={form.userId} onChange={(event) => setForm({ ...form, userId: event.target.value })} options={[{ value: '', label: t('clinic.setup.notLinked') }, ...setup.users.map((item) => ({ value: item.id, label: `${item.name} (${item.email})` }))]} />
          <Input label={t('clinic.setup.color')} type="color" value={form.color || '#4f46e5'} onChange={(event) => setForm({ ...form, color: event.target.value })} />
          <Input label={t('clinic.setup.sortOrder')} inputMode="numeric" value={form.sortOrder} onChange={(event) => setForm({ ...form, sortOrder: event.target.value.replace(/\D/g, '') })} />
          <Checkbox id="clinic-doctor-active" label={t('clinic.setup.doctorActive')} checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-bold text-ink">{t('clinic.setup.weeklyHours')}</span>
          {hours.map((hour, index) => (
            <div key={index} className="flex flex-wrap items-end gap-2">
              <Select label={t('clinic.common.day')} compact value={String(hour.weekday)} onChange={(event) => setHour(index, { weekday: Number(event.target.value) })} options={WEEKDAYS.map((weekday) => ({ value: String(weekday), label: weekdayLabel(weekday) }))} />
              <Input label={t('clinic.common.start')} type="time" value={hour.start} onChange={(event) => setHour(index, { start: event.target.value })} />
              <Input label={t('clinic.common.end')} type="time" value={hour.end === '24:00' ? '23:59' : hour.end} onChange={(event) => setHour(index, { end: event.target.value })} />
              <Button type="button" variant="ghost" icon="trash" aria-label={t('clinic.setup.removeSlice')} onClick={() => setHours((current) => current.filter((_, at) => at !== index))} />
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" icon="plus" className="self-start" onClick={() => setHours((current) => [...current, { weekday: 1, start: '09:00', end: '17:00' }])}>{t('clinic.setup.addSlice')}</Button>
          <p className="text-xs text-ink-muted">{t('clinic.setup.hoursHint')}</p>
        </div>
      </div>
    </Modal>
  );
}

/** @param {{ doctor: any, onClose: () => void }} props */
function ExceptionsDialog({ doctor, onClose }) {
  const t = useT();
  const can = useCan();
  const canEdit = can(PERMISSIONS.CLINIC_SCHEDULE) || can(PERMISSIONS.CLINIC_MANAGE);
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: clinicKeys.exceptions(doctor.id), queryFn: () => api(`/clinic/doctors/${doctor.id}/exceptions`) });
  const [form, setForm] = useState({ day: '', kind: 'OFF', allDay: true, start: '09:00', end: '13:00', note: '' });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: clinicKeys.exceptions(doctor.id) });
    queryClient.invalidateQueries({ queryKey: ['clinic', 'calendar'] });
  };
  const add = useMutation({
    mutationFn: () => apiPost(`/clinic/doctors/${doctor.id}/exceptions`, { day: form.day, kind: form.kind, allDay: form.kind === 'OFF' && form.allDay, start: form.allDay && form.kind === 'OFF' ? null : form.start, end: form.allDay && form.kind === 'OFF' ? null : form.end, note: form.note || null }),
    onSuccess: () => { refresh(); toastSuccess(t('clinic.setup.exceptionSaved')); },
    onError: (error) => toastError(error.message),
  });
  const remove = useMutation({ mutationFn: (id) => apiDelete(`/clinic/exceptions/${id}`), onSuccess: refresh, onError: (error) => toastError(error.message) });
  return (
    <Modal open size="lg" title={t('clinic.setup.exceptionsTitle', { doctor: doctor.displayName })} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {canEdit && (
          <div className="flex flex-wrap items-end gap-2">
            <Input label={t('clinic.common.day')} type="date" value={form.day} onChange={(event) => setForm({ ...form, day: event.target.value })} />
            <Select label={t('clinic.setup.kind')} compact value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })} options={['OFF', 'EXTRA'].map((value) => ({ value, label: exceptionKindLabel(value) }))} />
            {form.kind === 'OFF' && <Checkbox id="clinic-exception-all-day" label={t('clinic.setup.allDay')} checked={form.allDay} onChange={(event) => setForm({ ...form, allDay: event.target.checked })} />}
            {(form.kind === 'EXTRA' || !form.allDay) && (
              <>
                <Input label={t('clinic.common.start')} type="time" value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} />
                <Input label={t('clinic.common.end')} type="time" value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} />
              </>
            )}
            <Input label={t('clinic.setup.note')} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
            <Button icon="plus" disabled={!form.day || add.isPending} onClick={() => add.mutate()}>{t('clinic.common.add')}</Button>
          </div>
        )}
        {QueryState({ query: list, label: t('common.loading'), errorTitle: t('clinic.setup.loadFailed') }) ?? (
          <ul className="divide-y divide-line text-sm">
            {list.data.length === 0 && <li className="py-2 text-ink-muted">{t('common.noRecords')}</li>}
            {list.data.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-2">
                <span>{formatDay(row.day)} · {row.kind === 'OFF' ? t('clinic.setup.leave') : t('clinic.setup.extra')} {row.allDay ? t('clinic.setup.allDayParen') : `${row.start}–${row.end}`}{row.note ? ` · ${row.note}` : ''}</span>
                {canEdit && <Button size="sm" variant="ghost" icon="trash" onClick={() => remove.mutate(row.id)}>{t('clinic.setup.delete')}</Button>}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-ink-muted">{t('clinic.setup.exceptionsHint')}</p>
      </div>
    </Modal>
  );
}
