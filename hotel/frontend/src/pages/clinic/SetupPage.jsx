import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLINIC_TAX_CATEGORIES } from '@hotelos/hotel-contracts';
import { Button, Checkbox, Input, Select } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiDelete, apiPost, apiPut } from '../../lib/api.js';
import { WEEKDAY_LABELS, clinicKeys, formatDay, formatMoney, toAmount } from '../../lib/clinic.js';
import { TAX_APPLIES_TO_LABELS } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ClinicGuard, QueryState, Section, Tag } from './ClinicShared.jsx';

/**
 * Hizmetler & hekimler (modül 68): hizmet kataloğu (süre, fiyat, vergi, cihaz), hekimler ve haftalık çalışma saatleri,
 * hekim izni / ek çalışma, uzmanlıklar, cihazlar. Muayene odaları çekirdeğin odalarıdır ("Muayene odaları" menüsü).
 */
export function SetupPage() {
  const can = useCan();
  const canManage = can(PERMISSIONS.CLINIC_MANAGE);
  const setup = useQuery({ queryKey: clinicKeys.setup(), queryFn: () => api('/clinic/setup') });
  const [service, setService] = useState(null);
  const [doctor, setDoctor] = useState(null);
  const [exceptionsOf, setExceptionsOf] = useState(null);
  const pending = QueryState({ query: setup, label: 'Tanımlar yükleniyor…', errorTitle: 'Tanımlar alınamadı' });
  const data = setup.data;
  return (
    <ClinicGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title="Hizmetler & hekimler" description="Hizmet kataloğu, hekimler ve çalışma saatleri, izinler, uzmanlıklar ve cihazlar. Muayene odaları / yataklar çekirdeğin odalarıdır." />
        {pending ?? (
          <>
            <Section title="Hizmetler" actions={canManage ? <Button size="sm" icon="plus" onClick={() => setService({})}>Hizmet ekle</Button> : null}>
              <ul className="divide-y divide-line text-sm">
                {data.services.length === 0 && <li className="py-2 text-ink-muted">Hizmet yok.</li>}
                {data.services.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-semibold text-ink">{row.name}</span>
                      <span className="block text-xs text-ink-muted">{row.durationMinutes} dk · {formatMoney(row.price)} · vergi: {TAX_APPLIES_TO_LABELS[row.taxCategory] ?? row.taxCategory}{row.specialty ? ` · ${row.specialty}` : ''}{row.device ? ` · cihaz: ${row.device}` : ''}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      {!row.active && <Tag tone="neutral">Pasif</Tag>}
                      {canManage && <Button size="sm" variant="ghost" icon="pencil" onClick={() => setService(row)}>Düzenle</Button>}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
            <Section title="Hekimler" actions={canManage ? <Button size="sm" icon="plus" onClick={() => setDoctor({})}>Hekim ekle</Button> : null}>
              <ul className="divide-y divide-line text-sm">
                {data.doctors.length === 0 && <li className="py-2 text-ink-muted">Hekim yok.</li>}
                {data.doctors.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-semibold text-ink">{row.displayName}</span>
                      <span className="block text-xs text-ink-muted">
                        {row.specialty ?? 'Uzmanlık yok'} · {row.hours.length ? summarizeHours(row.hours) : 'çalışma saati girilmedi'}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      {!row.active && <Tag tone="neutral">Pasif</Tag>}
                      <Button size="sm" variant="ghost" icon="calendar" onClick={() => setExceptionsOf(row)}>İzin / ek çalışma</Button>
                      {canManage && <Button size="sm" variant="ghost" icon="pencil" onClick={() => setDoctor(row)}>Düzenle</Button>}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
            <div className="grid gap-6 lg:grid-cols-2">
              <NameList title="Uzmanlıklar" path="specialties" rows={data.specialties} canManage={canManage} />
              <NameList title="Cihazlar" path="devices" rows={data.devices} canManage={canManage} />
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

/** "Pzt–Cum 09:00–12:30, 13:30–18:00" gibi kısa özet. @param {Array<{ weekday: number, start: string, end: string }>} hours */
function summarizeHours(hours) {
  const byDay = new Map();
  for (const hour of hours) byDay.set(hour.weekday, [...(byDay.get(hour.weekday) ?? []), `${hour.start}–${hour.end}`]);
  return [...byDay.entries()].map(([weekday, ranges]) => `${WEEKDAY_LABELS[weekday].slice(0, 3)} ${ranges.join(', ')}`).join(' · ');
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
  const [name, setName] = useState('');
  const save = useSave(() => setName(''), `${title}: kaydedildi`);
  return (
    <Section title={title}>
      <ul className="divide-y divide-line text-sm">
        {rows.length === 0 && <li className="py-2 text-ink-muted">Kayıt yok.</li>}
        {rows.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-3 py-2">
            <span className={row.active ? 'text-ink' : 'text-ink-muted line-through'}>{row.name}</span>
            {canManage && <Button size="sm" variant="ghost" onClick={() => save.mutate({ method: 'PUT', path: `/clinic/${path}/${row.id}`, body: { name: row.name, note: row.note ?? null, active: !row.active } })}>{row.active ? 'Pasif yap' : 'Etkinleştir'}</Button>}
          </li>
        ))}
      </ul>
      {canManage && (
        <div className="flex items-end gap-2">
          <Input label="Yeni" value={name} onChange={(event) => setName(event.target.value)} className="flex-1" />
          <Button icon="plus" disabled={!name.trim() || save.isPending} onClick={() => save.mutate({ method: 'POST', path: `/clinic/${path}`, body: { name: name.trim() } })}>Ekle</Button>
        </div>
      )}
    </Section>
  );
}

/** @param {{ row: any, setup: any, onClose: () => void }} props */
function ServiceDialog({ row, setup, onClose }) {
  const editing = Boolean(row.id);
  const [form, setForm] = useState({ name: row.name ?? '', specialtyId: row.specialtyId ?? '', durationMinutes: String(row.durationMinutes ?? 30), price: row.price ? row.price.replace('.', ',') : '', taxCategory: row.taxCategory ?? 'OTHER', deviceId: row.deviceId ?? '', active: row.active ?? true });
  const save = useSave(onClose, 'Hizmet kaydedildi');
  const submit = () =>
    save.mutate({
      method: editing ? 'PUT' : 'POST',
      path: editing ? `/clinic/services/${row.id}` : '/clinic/services',
      body: { ...(editing ? { expectedUpdatedAt: row.updatedAt } : {}), name: form.name, specialtyId: form.specialtyId || null, durationMinutes: Number(form.durationMinutes), price: toAmount(form.price) ?? form.price, taxCategory: form.taxCategory, deviceId: form.deviceId || null, active: form.active },
    });
  return (
    <Modal open title={editing ? 'Hizmeti düzenle' : 'Yeni hizmet'} onClose={onClose} footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Vazgeç</Button><Button icon="check" disabled={save.isPending} onClick={submit}>Kaydet</Button></div>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input className="sm:col-span-2" label="Ad" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="İmplant seansı" />
        <Input label="Süre (dakika)" inputMode="numeric" value={form.durationMinutes} onChange={(event) => setForm({ ...form, durationMinutes: event.target.value.replace(/\D/g, '') })} />
        <Input label="Fiyat (otelin vergi ayarına göre)" inputMode="decimal" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
        <Select label="Vergi kategorisi" value={form.taxCategory} onChange={(event) => setForm({ ...form, taxCategory: event.target.value })} options={CLINIC_TAX_CATEGORIES.map((value) => ({ value, label: TAX_APPLIES_TO_LABELS[value] ?? value }))} />
        <Select label="Uzmanlık" value={form.specialtyId} onChange={(event) => setForm({ ...form, specialtyId: event.target.value })} options={[{ value: '', label: 'Seçilmedi' }, ...setup.specialties.map((item) => ({ value: item.id, label: item.name }))]} />
        <Select label="Cihaz (randevuda tutulur)" value={form.deviceId} onChange={(event) => setForm({ ...form, deviceId: event.target.value })} options={[{ value: '', label: 'Cihaz gerekmez' }, ...setup.devices.map((item) => ({ value: item.id, label: item.name }))]} />
        <Checkbox id="clinic-service-active" label="Etkin (randevu / planda seçilir)" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
        <p className="text-xs text-ink-muted sm:col-span-2">Fiyat değişikliği yalnız yeni randevu ve planlara yansır. Vergi oranı Ayarlar → Vergiler'de kategoriye bağlanır (sağlık hizmeti için "Diğer").</p>
      </div>
    </Modal>
  );
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/** @param {{ row: any, setup: any, onClose: () => void }} props */
function DoctorDialog({ row, setup, onClose }) {
  const editing = Boolean(row.id);
  const [form, setForm] = useState({ name: row.name ?? '', title: row.title ?? '', specialtyId: row.specialtyId ?? '', userId: row.userId ?? '', defaultRoomId: row.defaultRoomId ?? '', color: row.color ?? '', sortOrder: String(row.sortOrder ?? 0), active: row.active ?? true });
  const [hours, setHours] = useState(row.hours ?? WEEKDAYS.slice(0, 5).flatMap((weekday) => [{ weekday, start: '09:00', end: '12:30' }, { weekday, start: '13:30', end: '18:00' }]));
  const save = useSave(onClose, 'Hekim kaydedildi');
  const submit = () =>
    save.mutate({
      method: editing ? 'PUT' : 'POST',
      path: editing ? `/clinic/doctors/${row.id}` : '/clinic/doctors',
      body: { ...(editing ? { expectedUpdatedAt: row.updatedAt } : {}), name: form.name, title: form.title || null, specialtyId: form.specialtyId || null, userId: form.userId || null, defaultRoomId: form.defaultRoomId || null, color: form.color || null, sortOrder: Number(form.sortOrder) || 0, active: form.active, hours },
    });
  const setHour = (index, patch) => setHours((current) => current.map((hour, at) => (at === index ? { ...hour, ...patch } : hour)));
  return (
    <Modal open size="lg" title={editing ? 'Hekimi düzenle' : 'Yeni hekim'} onClose={onClose} footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Vazgeç</Button><Button icon="check" disabled={save.isPending} onClick={submit}>Kaydet</Button></div>}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Unvan" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Dt. / Uzm. Dr." />
          <Input className="sm:col-span-2" label="Ad soyad" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <Select label="Uzmanlık" value={form.specialtyId} onChange={(event) => setForm({ ...form, specialtyId: event.target.value })} options={[{ value: '', label: 'Seçilmedi' }, ...setup.specialties.map((item) => ({ value: item.id, label: item.name }))]} />
          <Select label="Varsayılan oda" value={form.defaultRoomId} onChange={(event) => setForm({ ...form, defaultRoomId: event.target.value })} options={[{ value: '', label: 'Yok' }, ...setup.rooms.map((item) => ({ value: item.id, label: item.number }))]} />
          <Select label="Personel hesabı" value={form.userId} onChange={(event) => setForm({ ...form, userId: event.target.value })} options={[{ value: '', label: 'Bağlı değil' }, ...setup.users.map((item) => ({ value: item.id, label: `${item.name} (${item.email})` }))]} />
          <Input label="Renk" type="color" value={form.color || '#4f46e5'} onChange={(event) => setForm({ ...form, color: event.target.value })} />
          <Input label="Sıra" inputMode="numeric" value={form.sortOrder} onChange={(event) => setForm({ ...form, sortOrder: event.target.value.replace(/\D/g, '') })} />
          <Checkbox id="clinic-doctor-active" label="Etkin (takvimde sütun)" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-bold text-ink">Haftalık çalışma saatleri</span>
          {hours.map((hour, index) => (
            <div key={index} className="flex flex-wrap items-end gap-2">
              <Select label="Gün" compact value={String(hour.weekday)} onChange={(event) => setHour(index, { weekday: Number(event.target.value) })} options={WEEKDAYS.map((weekday) => ({ value: String(weekday), label: WEEKDAY_LABELS[weekday] }))} />
              <Input label="Başlangıç" type="time" value={hour.start} onChange={(event) => setHour(index, { start: event.target.value })} />
              <Input label="Bitiş" type="time" value={hour.end === '24:00' ? '23:59' : hour.end} onChange={(event) => setHour(index, { end: event.target.value })} />
              <Button type="button" variant="ghost" icon="trash" aria-label="Dilimi sil" onClick={() => setHours((current) => current.filter((_, at) => at !== index))} />
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" icon="plus" className="self-start" onClick={() => setHours((current) => [...current, { weekday: 1, start: '09:00', end: '17:00' }])}>Dilim ekle</Button>
          <p className="text-xs text-ink-muted">Bir güne birden çok dilim (öğle arası için iki dilim). Saat değişikliği var olan randevuları taşımaz.</p>
        </div>
      </div>
    </Modal>
  );
}

/** @param {{ doctor: any, onClose: () => void }} props */
function ExceptionsDialog({ doctor, onClose }) {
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
    onSuccess: () => { refresh(); toastSuccess('Kaydedildi'); },
    onError: (error) => toastError(error.message),
  });
  const remove = useMutation({ mutationFn: (id) => apiDelete(`/clinic/exceptions/${id}`), onSuccess: refresh, onError: (error) => toastError(error.message) });
  return (
    <Modal open size="lg" title={`${doctor.displayName} — izin / ek çalışma`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {canEdit && (
          <div className="flex flex-wrap items-end gap-2">
            <Input label="Gün" type="date" value={form.day} onChange={(event) => setForm({ ...form, day: event.target.value })} />
            <Select label="Tür" compact value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })} options={[{ value: 'OFF', label: 'İzin / kapalı' }, { value: 'EXTRA', label: 'Ek çalışma' }]} />
            {form.kind === 'OFF' && <Checkbox id="clinic-exception-all-day" label="Bütün gün" checked={form.allDay} onChange={(event) => setForm({ ...form, allDay: event.target.checked })} />}
            {(form.kind === 'EXTRA' || !form.allDay) && (
              <>
                <Input label="Başlangıç" type="time" value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} />
                <Input label="Bitiş" type="time" value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} />
              </>
            )}
            <Input label="Not" value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
            <Button icon="plus" disabled={!form.day || add.isPending} onClick={() => add.mutate()}>Ekle</Button>
          </div>
        )}
        {QueryState({ query: list, label: 'Yükleniyor…', errorTitle: 'Alınamadı' }) ?? (
          <ul className="divide-y divide-line text-sm">
            {list.data.length === 0 && <li className="py-2 text-ink-muted">Kayıt yok.</li>}
            {list.data.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-2">
                <span>{formatDay(row.day)} · {row.kind === 'OFF' ? 'İzin' : 'Ek çalışma'} {row.allDay ? '(bütün gün)' : `${row.start}–${row.end}`}{row.note ? ` · ${row.note}` : ''}</span>
                {canEdit && <Button size="sm" variant="ghost" icon="trash" onClick={() => remove.mutate(row.id)}>Sil</Button>}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-ink-muted">İzin, o saatte açık randevusu olan hekime verilmez: önce randevuları taşıyın.</p>
      </div>
    </Modal>
  );
}
