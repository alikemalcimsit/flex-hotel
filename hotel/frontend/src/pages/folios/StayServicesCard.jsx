import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FOLIO_DESCRIPTION_MAX,
  MAX_STAY_SERVICES,
  STAY_SERVICE_TYPES,
  STAY_SERVICE_WEEKDAYS,
  createStayServiceSchema,
  stayServiceDates,
  stayServiceError,
  updateStayServiceSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input, Select, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MultiChips } from '../../components/MultiChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPatch, apiPost } from '../../lib/api.js';
import { folioKeys } from '../../lib/folios.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { addDaysIso, newRequestId } from '../../lib/reservations.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { itemTypeText } from './labels.js';

/** Sık planlanan hizmetler: ad ve türü birlikte doldurur; metin `folio.quick.<anahtar>` sözlükte. */
const QUICK_SERVICES = Object.freeze({ babysitting: 'OTHER', parking: 'OTHER', extraBed: 'OTHER', massage: 'SPA', laundry: 'LAUNDRY' });
const DAY_TONES = Object.freeze({ POSTED: 'success', DUE: 'warning', PLANNED: 'neutral' });

/**
 * Planlı hizmetler (paket B): "7 gece kalıyor, salı, perşembe ve cumartesi çocuk bakımı alacak." Bir kez yazılır,
 * günü gelince folyoya kendiliğinden işlenir. Rezervasyonun kartında ve folyo ekranında görünür.
 *
 * @param {{ reservationId: string, currency: string }} props
 */
export function StayServicesCard({ reservationId, currency }) {
  const t = useT();
  const can = useCan();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: folioKeys.services(reservationId), queryFn: () => api(`/folios/stays/${reservationId}/services`) });
  /** `{ service }` düzenleme, `{ service: null }` yeni */
  const [editing, setEditing] = useState(null);
  const [stopping, setStopping] = useState(null);
  const data = query.data;
  const canEdit = can(PERMISSIONS.FOLIO_POST) && data?.editable;
  const active = data?.services.filter((service) => !service.cancelledAt) ?? [];
  const refresh = () => queryClient.invalidateQueries({ queryKey: folioKeys.all });
  const stop = useMutation({
    mutationFn: (service) => apiDelete(`/folios/stays/${reservationId}/services/${service.id}`),
    onSuccess: () => {
      toastSuccess(t('folio.service.stopped'));
      setStopping(null);
      refresh();
    },
    onError: (error) => {
      setStopping(null);
      toastError(error.message);
    },
  });

  return (
    <Card
      title={t('folio.service.title')}
      description={t('folio.service.description')}
      actions={
        canEdit && active.length < MAX_STAY_SERVICES ? (
          <Button size="sm" variant="outline" icon="plus" onClick={() => setEditing({ service: null })}>{t('folio.service.add')}</Button>
        ) : null
      }
    >
      {query.isPending && <Spinner className="py-2" />}
      {query.isError && (
        <Alert tone="danger" title={t('folio.service.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      )}
      {data && data.services.length === 0 && <p className="text-sm text-ink-muted">{t('folio.service.empty')}</p>}
      {data?.services.length > 0 && (
        <ul className="flex flex-col divide-y divide-line">
          {data.services.map((service) => (
            <li key={service.id} className={`flex flex-col gap-2 py-3 first:pt-0 last:pb-0 ${service.cancelledAt ? 'opacity-70' : ''}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">{service.description}</span>
                  <span className="block text-xs text-ink-muted">
                    {t('folio.service.line', {
                      type: itemTypeText(service.type),
                      price: `${service.quantity > 1 ? `${service.quantity} × ` : ''}${formatMoney(service.amount, currency)}`,
                      total: formatMoney(service.total, currency),
                    })}
                  </span>
                </span>
                {service.cancelledAt ? (
                  <Badge tone="neutral" dot={false}>{t('folio.service.stoppedBadge')}</Badge>
                ) : (
                  canEdit && (
                    <span className="flex gap-2">
                      <Button size="sm" variant="ghost" icon="pencil" onClick={() => setEditing({ service })}>{t('folio.service.edit')}</Button>
                      <Button size="sm" variant="outline" icon="close" onClick={() => setStopping(service)}>{t('folio.service.stop')}</Button>
                    </span>
                  )
                )}
              </div>
              <span className="flex flex-wrap gap-1.5">
                {service.days.map((day) => (
                  <span key={day.day} title={t(`folio.service.day.${day.status}`)}><Badge tone={DAY_TONES[day.status]} dot={false}>
                    {dayText(t, day.day)}
                    {day.status === 'POSTED' ? ' ✓' : ''}
                  </Badge></span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <ServiceForm
          reservationId={reservationId}
          currency={currency}
          stay={data}
          service={editing.service}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(stopping)}
        title={t('folio.service.stopTitle')}
        message={stopping ? t('folio.service.stopMessage', { name: stopping.description }) : ''}
        confirmLabel={t('folio.service.stop')}
        confirmIcon="close"
        isPending={stop.isPending}
        onConfirm={() => stop.mutate(stopping)}
        onClose={() => setStopping(null)}
      />
    </Card>
  );
}

/** "Sal 29.12" @param {(key: string) => string} t @param {string} day */
const dayText = (t, day) => `${t(`folio.weekday.${new Date(`${day}T00:00:00Z`).getUTCDay() || 7}`)} ${formatDate(day).split(' ').slice(0, 2).join(' ')}`;

/** @param {{ reservationId: string, currency: string, stay: { checkIn: string, checkOut: string, businessDate: string }, service: any | null, onClose: () => void, onSaved: () => void }} props */
function ServiceForm({ reservationId, currency, stay, service, onClose, onSaved }) {
  const t = useT();
  const [requestId] = useState(newRequestId);
  const firstDay = stay.businessDate > stay.checkIn ? stay.businessDate : stay.checkIn;
  const [form, setForm] = useState(() => ({
    type: service?.type ?? 'OTHER',
    description: service?.description ?? '',
    amount: service?.amount ?? '',
    quantity: String(service?.quantity ?? 1),
    weekdays: service?.weekdays ?? [],
    fromDate: service?.fromDate ?? firstDay,
    // Varsayılan son gün konaklamanın son gecesi; çıkış günü de istenirse elle seçilir.
    toDate: service?.toDate ?? (addDaysIso(stay.checkOut, -1) > firstDay ? addDaysIso(stay.checkOut, -1) : firstDay),
  }));
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const mutation = useMutation({
    mutationFn: (body) => (service ? apiPatch(`/folios/stays/${reservationId}/services/${service.id}`, body) : apiPost(`/folios/stays/${reservationId}/services`, body)),
    onSuccess: () => {
      toastSuccess(t('folio.service.saved'));
      onSaved();
    },
    onError: (error) => {
      setFailure(error.message);
      if (error.fields) setErrors(error.fields);
    },
  });
  const busy = mutation.isPending;
  const dated = form.fromDate && form.toDate && form.fromDate <= form.toDate;
  const days = dated ? stayServiceDates(form, stay) : [];
  const unit = Number(String(form.amount).replace(',', '.')) * Number(form.quantity);

  function submit(event) {
    event.preventDefault();
    setFailure('');
    const body = { ...form, ...(service ? { expectedUpdatedAt: service.updatedAt } : { requestId }) };
    const result = validateWith(service ? updateStayServiceSchema : createStayServiceSchema, body);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    const problem = stayServiceError(result.data, stay);
    setErrors(problem ? { fromDate: problem } : {});
    if (!problem) mutation.mutate(body);
  }

  return (
    <Modal
      open
      size="md"
      title={service ? t('folio.service.editTitle') : t('folio.service.addTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="stay-service-form" icon="check" disabled={busy}>{busy ? t('common.saving') : t('common.save')}</Button>
        </>
      }
    >
      <form id="stay-service-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure && <Alert tone="danger" title={t('common.notSaved')}>{failure}</Alert>}
        <ChoiceChips
          label={t('folio.charge.quickDescriptions')}
          options={Object.keys(QUICK_SERVICES).map((key) => ({ value: key, label: t(`folio.quick.${key}`) }))}
          value={Object.keys(QUICK_SERVICES).find((key) => t(`folio.quick.${key}`) === form.description) ?? ''}
          onChange={(key) => set(key ? { description: t(`folio.quick.${key}`), type: QUICK_SERVICES[key] } : { description: '' })}
          disabled={busy}
        />
        <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
          <Input label={t('folio.service.name')} value={form.description} maxLength={FOLIO_DESCRIPTION_MAX} onChange={(event) => set({ description: event.target.value })} error={errors.description} disabled={busy} required />
          <Select label={t('folio.charge.type')} value={form.type} onChange={(event) => set({ type: event.target.value })} options={STAY_SERVICE_TYPES.map((type) => ({ value: type, label: itemTypeText(type) }))} disabled={busy} />
        </div>
        <div className="grid grid-cols-[1fr_7rem] gap-4">
          <Input label={t('folio.service.amount', { currency })} inputMode="decimal" placeholder={t('folio.charge.amountPlaceholder')} value={form.amount} onChange={(event) => set({ amount: event.target.value })} error={errors.amount} disabled={busy} required />
          <Input label={t('folio.charge.quantity')} type="number" min={1} value={form.quantity} onChange={(event) => set({ quantity: event.target.value })} error={errors.quantity} disabled={busy} />
        </div>
        <MultiChips
          label={t('folio.service.weekdays')}
          allLabel={t('folio.service.everyDay')}
          options={STAY_SERVICE_WEEKDAYS.map((day) => ({ value: day, label: t(`folio.weekday.${day}`) }))}
          values={form.weekdays}
          onChange={(weekdays) => set({ weekdays })}
          disabled={busy}
          error={errors.weekdays}
        />
        <div className="grid grid-cols-2 gap-4">
          <Input label={t('folio.service.from')} type="date" min={stay.checkIn} max={stay.checkOut} value={form.fromDate} onChange={(event) => set({ fromDate: event.target.value })} error={errors.fromDate} disabled={busy} />
          <Input label={t('folio.service.to')} type="date" min={stay.checkIn} max={stay.checkOut} value={form.toDate} onChange={(event) => set({ toDate: event.target.value })} error={errors.toDate} disabled={busy} />
        </div>
        <p className="rounded-item bg-surface-muted px-4 py-3 text-sm text-ink-soft" role="status">
          {days.length === 0
            ? t('folio.service.previewNone')
            : t('folio.service.preview', { count: days.length, days: days.map((day) => dayText(t, day)).join(', '), total: Number.isFinite(unit) && unit > 0 ? formatMoney((unit * days.length).toFixed(2), currency) : '—' })}
        </p>
      </form>
    </Modal>
  );
}
