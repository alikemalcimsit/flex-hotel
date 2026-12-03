import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_EVENT_PAX, createSessionSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { banquetKeys, eventPath, useVenues, wallRange } from '../../lib/banquet.js';
import { sessionFormOf, sessionPayloadOf, venueLayouts } from '../../lib/banquetForm.js';
import { formatMoney } from '../../lib/format.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { validateWith } from '../../lib/validate.js';

const AVAILABILITY_DEBOUNCE_MS = 400;

/**
 * Program (modül 37): oturumlar — salon, düzen, kişi, saat (otelin saatiyle),
 * kurulum / söküm. Talep ve opsiyonda serbestçe, kesin etkinlikte salon boşsa
 * değişir; gerçekleşmiş / kapanmış dosyada salt okunur.
 *
 * @param {{ event: any, canManage: boolean }} props
 */
export function EventProgramTab({ event, canManage }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const editable = canManage && ['INQUIRY', 'TENTATIVE', 'DEFINITE'].includes(event.status);
  const linkedItems = (sessionId) => event.items.filter((item) => item.sessionId === sessionId).length;

  const remove = useMutation({
    mutationFn: (session) => api(`/banquet/events/${event.id}/sessions/${session.id}`, { method: 'DELETE', body: JSON.stringify({ expectedUpdatedAt: event.updatedAt }) }),
    onSuccess: (result) => {
      setRemoving(null);
      queryClient.setQueryData(banquetKeys.event(event.id), result);
      queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      toastSuccess(t('banquet.program.removed'));
    },
    onError: (error) => toastError(error.message),
  });

  return (
    <Card
      title={t('banquet.event.tab.program')}
      description={t('banquet.program.description')}
      actions={
        editable && (
          <Button type="button" size="sm" icon="plus" onClick={() => setEditing('new')}>
            {t('banquet.program.add')}
          </Button>
        )
      }
    >
      {event.sessions.length === 0 ? (
        <EmptyState icon="calendar" title={t('banquet.status.emptyProgram')} description={editable ? t('banquet.program.emptyHint') : t('banquet.program.emptyReadOnly')} />
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-bold">{t('banquet.menu.session')}</th>
                <th scope="col" className="px-3 py-2 font-bold">{t('banquet.program.venueLayout')}</th>
                <th scope="col" className="px-3 py-2 font-bold">{t('banquet.program.time')}</th>
                <th scope="col" className="px-3 py-2 text-right font-bold">{t('banquet.courses.guests')}</th>
                <th scope="col" className="px-3 py-2 font-bold">{t('banquet.program.prep')}</th>
                {editable && <th scope="col" className="px-3 py-2"><span className="sr-only">{t('banquet.docs.colActions')}</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {event.sessions.map((session) => (
                <tr key={session.id}>
                  <td className="px-3 py-2.5 align-top">
                    <span className="block font-semibold text-ink">{session.title}</span>
                    {session.notes && <span className="block text-xs text-ink-muted">{session.notes}</span>}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <span className="block">{session.venue.name}</span>
                    <span className="block text-xs text-ink-muted">{t(`banquet.venueLayout.${session.layout}`)}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 align-top tabular-nums">{wallRange(session.startLocal, session.endLocal)}</td>
                  <td className="px-3 py-2.5 text-right align-top tabular-nums">{session.pax}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 align-top text-xs text-ink-muted">
                    {t('banquet.program.setupTeardown', { setup: session.setupMinutes, teardown: session.teardownMinutes })}
                  </td>
                  {editable && (
                    <td className="whitespace-nowrap px-3 py-2.5 text-right align-top">
                      <Button type="button" size="sm" variant="ghost" icon="pencil" onClick={() => setEditing(session)}>
                        {t('kitchen.common.edit')}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => setRemoving(session)} disabled={linkedItems(session.id) > 0} title={linkedItems(session.id) > 0 ? t('banquet.program.hasItems') : undefined}>
                        {t('banquet.items.remove')}
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <SessionDialog event={event} session={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={Boolean(removing)}
        title={t('banquet.program.removeTitle')}
        message={removing ? t(event.status !== 'INQUIRY' ? 'banquet.program.removeMessageHeld' : 'banquet.program.removeMessage', { title: removing.title }) : ''}
        confirmLabel={t('banquet.items.remove')}
        onConfirm={() => remove.mutate(removing)}
        onClose={() => setRemoving(null)}
        isPending={remove.isPending}
        error={remove.error}
      />
    </Card>
  );
}

/**
 * Oturum ekle / düzenle. Salon, gün ve saat seçilince sunucuya "bu salon bu saatte
 * (kurulum / söküm dahil) kimde, bu oturum kaçıncı opsiyon olur, önerilen kira"
 * sorulur.
 *
 * @param {{ event: any, session: any | null, onClose: () => void }} props
 */
function SessionDialog({ event, session, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { today } = useHotelToday();
  const venues = useVenues();
  const defaultDay = event.firstStartLocal?.slice(0, 10) ?? today;
  const [values, setValues] = useState(() => sessionFormOf(session, { day: defaultDay }));
  const [errors, setErrors] = useState({});
  const set = (key) => (changeEvent) => setValues((current) => ({ ...current, [key]: changeEvent.target.value }));
  const venueList = (venues.data?.items ?? []).filter((venue) => venue.status === 'ACTIVE' || venue.id === session?.venueId);
  const venue = venueList.find((entry) => entry.id === values.venueId);
  const layouts = venueLayouts(venue);
  const capacity = venue?.capacities.find((entry) => entry.layout === values.layout)?.capacity;

  // Salon değişince düzen salonun tanımlı düzenlerinden birine çekilir.
  const layoutKey = layouts.join(',');
  useEffect(() => {
    const available = layoutKey ? layoutKey.split(',') : [];
    if (available.length && !available.includes(values.layout)) setValues((current) => ({ ...current, layout: available[0] }));
  }, [layoutKey, values.layout]);

  const body = sessionPayloadOf(values, event.updatedAt);
  const [probe, setProbe] = useState(null);
  useEffect(() => {
    const ready = values.venueId && body.startAt && body.endAt && body.endAt > body.startAt;
    const timer = setTimeout(
      () =>
        setProbe(
          ready
            ? {
                venueId: values.venueId,
                startAt: body.startAt,
                endAt: body.endAt,
                setupMinutes: body.setupMinutes ?? undefined,
                teardownMinutes: body.teardownMinutes ?? undefined,
                excludeSessionId: session?.id,
                eventId: event.id,
              }
            : null,
        ),
      AVAILABILITY_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [values.venueId, body.startAt, body.endAt, body.setupMinutes, body.teardownMinutes, session?.id, event.id]);
  const availability = useQuery({
    queryKey: banquetKeys.availability(probe ?? {}),
    queryFn: () => api(withQuery('/banquet/availability', probe)),
    enabled: Boolean(probe),
  });

  const save = useMutation({
    mutationFn: (payload) =>
      session ? api(`/banquet/events/${event.id}/sessions/${session.id}`, { method: 'PUT', body: JSON.stringify(payload) }) : apiPost(`/banquet/events/${event.id}/sessions`, payload),
    onSuccess: (result) => {
      queryClient.setQueryData(banquetKeys.event(event.id), result);
      queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      toastSuccess(session ? t('banquet.program.updated') : t('banquet.program.added'));
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: banquetKeys.event(event.id) });
      toastError(error.message);
    },
  });

  function submit(submitEvent) {
    submitEvent.preventDefault();
    const checked = validateWith(createSessionSchema, body);
    const next = checked.ok ? {} : { ...checked.errors };
    if (capacity && Number(values.pax) > capacity) next.pax = t('banquet.program.capacity', { capacity });
    if (!session && values.startDate && values.startDate < today) next.startAt = t('banquet.program.pastDay');
    if (Object.keys(next).length) {
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate(body);
  }

  const busy = save.isPending;
  const data = availability.data;
  return (
    <Modal
      open
      size="lg"
      title={session ? t('banquet.program.editTitle') : t('banquet.program.add')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="event-session-form" icon="check" disabled={busy || venues.isPending}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="event-session-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input label={t('banquet.program.title')} name="session-title" value={values.title} onChange={set('title')} error={errors.title} placeholder={t('banquet.program.titlePlaceholder')} required className="sm:col-span-2" disabled={busy} />
        {venues.isError ? (
          <p className="text-sm text-sec-strong sm:col-span-2">{t('banquet.program.venuesFailed', { message: venues.error.message })}</p>
        ) : (
          <Select
            label={t('banquet.calendar.venue')}
            name="session-venue"
            value={values.venueId}
            onChange={set('venueId')}
            error={errors.venueId}
            disabled={busy || venues.isPending}
            options={[
              { value: '', label: venues.isPending ? t('common.loading') : t('banquet.program.pickVenue') },
              ...venueList.map((entry) => ({ value: entry.id, label: `${entry.parentId ? '— ' : ''}${entry.name}${entry.partCount ? t('banquet.program.whole') : ''}${entry.status === 'PASSIVE' ? t('banquet.program.passive') : ''}` })),
            ]}
            required
          />
        )}
        <Select
          label={t('banquet.program.layout')}
          name="session-layout"
          value={values.layout}
          onChange={set('layout')}
          error={errors.layout}
          disabled={busy || !venue}
          options={(layouts.length ? layouts : [values.layout]).map((layout) => ({
            value: layout,
            label: `${t(`banquet.venueLayout.${layout}`)}${venue ? t('banquet.program.max', { max: venue.capacities.find((entry) => entry.layout === layout)?.capacity ?? '—' }) : ''}`,
          }))}
        />
        <Input label={t('banquet.courses.guests')} name="session-pax" type="number" min={1} max={capacity ?? MAX_EVENT_PAX} value={values.pax} onChange={set('pax')} error={errors.pax} required disabled={busy} />
        <div />
        <Input label={t('banquet.program.startDay')} name="session-start-date" type="date" value={values.startDate} min={session ? undefined : today} onChange={(changeEvent) => setValues((current) => ({ ...current, startDate: changeEvent.target.value, endDate: current.endDate < changeEvent.target.value ? changeEvent.target.value : current.endDate }))} error={errors.startAt} required disabled={busy} />
        <Input label={t('banquet.program.startTime')} name="session-start-time" type="time" value={values.startTime} onChange={set('startTime')} required disabled={busy} />
        <Input label={t('banquet.program.endDay')} name="session-end-date" type="date" value={values.endDate} min={values.startDate} onChange={set('endDate')} error={errors.endAt} required disabled={busy} />
        <Input label={t('banquet.program.endTime')} name="session-end-time" type="time" value={values.endTime} onChange={set('endTime')} required disabled={busy} />
        <Input label={t('banquet.program.setup')} name="session-setup" type="number" min={0} max={720} value={values.setupMinutes} onChange={set('setupMinutes')} error={errors.setupMinutes} placeholder={venue ? t('banquet.program.venueValue', { value: venue.setupMinutes }) : t('banquet.program.venueDefault')} disabled={busy} />
        <Input label={t('banquet.program.teardown')} name="session-teardown" type="number" min={0} max={720} value={values.teardownMinutes} onChange={set('teardownMinutes')} error={errors.teardownMinutes} placeholder={venue ? t('banquet.program.venueValue', { value: venue.teardownMinutes }) : t('banquet.program.venueDefault')} disabled={busy} />
        <Textarea label={t('kitchen.editor.colNote')} name="session-notes" rows={2} value={values.notes} onChange={set('notes')} error={errors.notes} className="sm:col-span-2" disabled={busy} />

        <div className="sm:col-span-2" aria-live="polite">
          {availability.isFetching && !data && <Spinner label={t('banquet.program.checking')} />}
          {availability.isError && <p className="text-sm text-sec-strong">{t('banquet.program.checkFailed', { message: availability.error.message })}</p>}
          {data && probe && (
            <Alert
              tone={data.definiteTaken ? 'danger' : data.conflicts.length ? 'warning' : 'success'}
              title={
                data.definiteTaken
                  ? t('banquet.program.taken')
                  : data.conflicts.length
                    ? t('banquet.program.optioned', { rank: data.wouldBeRank })
                    : t('banquet.program.free')
              }
            >
              <span className="block text-xs">{t('banquet.program.occupied', { range: wallRange(data.occupiedFromLocal, data.occupiedUntilLocal) })}</span>
              {data.conflicts.map((entry) => (
                <span key={entry.eventId} className="block text-sm">
                  <Link to={eventPath(entry.eventId)} className="font-semibold underline-offset-2 hover:underline">
                    {entry.name} ({entry.code})
                  </Link>{' '}
                  · {entry.venueName} · {wallRange(entry.startLocal, entry.endLocal)} · <Badge tone={entry.status === 'DEFINITE' ? 'danger' : 'warning'}>{entry.status === 'DEFINITE' ? t('banquet.program.definite') : t('banquet.program.option')}</Badge>
                </span>
              ))}
              {data.priceSuggestion && (
                <span className="mt-1 block text-sm">
                  {t('banquet.program.suggestedRent')} <strong>{formatMoney(data.priceSuggestion.total, event.currency)}</strong> ({t(`banquet.venuePriceBasis.${data.priceSuggestion.basis}`)} {data.priceSuggestion.quantity} ×{' '}
                  {formatMoney(data.priceSuggestion.unitPrice, event.currency)}) — {t('banquet.program.rentHint')}
                </span>
              )}
            </Alert>
          )}
        </div>
      </form>
    </Modal>
  );
}
