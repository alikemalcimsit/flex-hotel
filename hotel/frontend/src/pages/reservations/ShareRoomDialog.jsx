import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Button, Input, Spinner, Textarea } from '@hotelos/ui';
import { SHARE_PRICE_MODES, createSharerSchema, sharerPreviewSchema } from '@hotelos/hotel-contracts';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { newRequestId, reservationKeys } from '../../lib/reservations.js';
import { validateWith } from '../../lib/validate.js';
import { EMPTY_GUEST_DRAFT, GuestPicker, guestDraftBody } from './GuestPicker.jsx';

const FORM_ID = 'share-room-form';
const SEARCH_DEBOUNCE_MS = 300;

/**
 * Odaya ikinci misafir (paket C): yeni bir misafir eklenir ya da zaten açılmış bir rezervasyon aynı odaya alınır.
 *
 * @param {{ reservation: any, onClose: () => void, onDone: (message: string) => void, onStale: () => void }} props
 */
export function ShareRoomDialog({ reservation, onClose, onDone, onStale }) {
  const t = useT();
  const [mode, setMode] = useState('NEW');
  const [busy, setBusy] = useState(false);
  const Form = mode === 'NEW' ? NewSharerForm : ExistingSharerForm;
  const [ready, setReady] = useState(false);
  return (
    <Modal
      open
      size="lg"
      title={t('stay.share.dialogTitle', { name: reservation.guest.name })}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form={FORM_ID} icon="check" disabled={busy || !ready}>{busy ? t('common.saving') : t('stay.share.submit')}</Button>
        </>
      }
    >
      <ChoiceChips
        label={t('stay.share.modeLabel')}
        options={[{ value: 'NEW', label: t('stay.share.modeNew') }, { value: 'EXISTING', label: t('stay.share.modeExisting') }]}
        value={mode}
        onChange={setMode}
        disabled={busy}
        required
        className="mb-4"
      />
      <Form key={mode} reservation={reservation} onBusy={setBusy} onReady={setReady} onDone={onDone} onStale={onStale} />
    </Modal>
  );
}

/** Yeni misafir: kendi tarihi, kişi sayısı ve odanın ücretinden payı. */
function NewSharerForm({ reservation, onBusy, onReady, onDone, onStale }) {
  const t = useT();
  const canOverridePrice = useCan()(PERMISSIONS.RESERVATIONS_PRICE_OVERRIDE);
  const [requestId] = useState(newRequestId);
  const [guest, setGuest] = useState({ mode: 'new', guest: null, draft: EMPTY_GUEST_DRAFT });
  const [guestMatch, setGuestMatch] = useState(null);
  const [form, setForm] = useState({ checkIn: reservation.checkIn, checkOut: reservation.checkOut, adults: '1', children: '0', priceMode: 'EQUAL', manualTotal: '', priceNote: '', notes: '' });
  const [errors, setErrors] = useState({});
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  const manual = form.priceMode === 'OWN' && canOverridePrice && form.manualTotal.trim() !== '';
  const stay = {
    checkIn: form.checkIn,
    checkOut: form.checkOut,
    adults: form.adults,
    children: form.children,
    priceMode: form.priceMode,
    manualTotal: manual ? form.manualTotal : null,
    priceNote: manual ? form.priceNote : null,
  };
  const previewInput = validateWith(sharerPreviewSchema, stay).ok ? stay : null;
  const preview = useQuery({
    queryKey: reservationKeys.sharePreview(reservation.id, previewInput ?? {}),
    queryFn: () => apiPost(`/reservations/${reservation.id}/share/preview`, previewInput),
    enabled: Boolean(previewInput),
    placeholderData: keepPreviousData,
    retry: false,
  });

  useEffect(() => onReady(guest.mode !== 'search'), [guest.mode, onReady]);

  const mutation = useMutation({
    mutationFn: (body) => apiPost(`/reservations/${reservation.id}/share`, body),
    onMutate: () => onBusy(true),
    onSettled: () => onBusy(false),
    onSuccess: ({ reservation: created }) => onDone(t('stay.share.added', { name: created.guest.name, code: created.confirmationCode })),
    onError: (error) => {
      if (error.code === 'GUEST_MATCH') setGuestMatch(error.details?.candidates ?? []);
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') onStale();
    },
  });

  function submit(event, { forceNewGuest = false, picked = guest } = {}) {
    event?.preventDefault();
    const body = {
      ...stay,
      guestId: picked.mode === 'existing' ? picked.guest?.id : null,
      guest: picked.mode === 'new' ? guestDraftBody(picked.draft) : null,
      forceNewGuest,
      notes: form.notes || null,
      requestId,
      expectedUpdatedAt: reservation.updatedAt,
    };
    const result = validateWith(createSharerSchema, body);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setGuestMatch(null);
    mutation.mutate(body);
  }

  const busy = mutation.isPending;
  const serverError = mutation.error && mutation.error.code !== 'GUEST_MATCH' ? mutation.error : null;
  return (
    <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-5" noValidate>
      {serverError && <Alert tone="danger" title={t('common.notSaved')}>{serverError.message}</Alert>}
      <GuestPicker value={guest} onChange={(value) => { setGuest(value); setGuestMatch(null); }} errors={errors} disabled={busy} contactOptional />
      {guestMatch && (
        <Alert tone="warning" title={t('reservations.new.guestMatchTitle')}>
          <div className="flex flex-col gap-1.5">
            {guestMatch.map((candidate) => (
              <div key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 rounded-item bg-surface px-3 py-2">
                <span className="font-semibold">{candidate.name}</span>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => { setGuest({ mode: 'existing', guest: candidate, draft: guest.draft }); setGuestMatch(null); mutation.reset(); }}>
                  {t('reservations.new.thisGuest')}
                </Button>
              </div>
            ))}
          </div>
          <Button className="mt-3" size="sm" disabled={busy} onClick={() => submit(null, { forceNewGuest: true })}>{t('reservations.new.differentGuest')}</Button>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 border-t border-line pt-4 sm:grid-cols-4">
        <Input label={t('reservations.detail.fieldCheckIn')} type="date" name="checkIn" value={form.checkIn} onChange={set('checkIn')} error={errors.checkIn} disabled={busy} />
        <Input label={t('reservations.detail.fieldCheckOut')} type="date" name="checkOut" value={form.checkOut} onChange={set('checkOut')} error={errors.checkOut} disabled={busy} />
        <Input label={t('stay.share.adults')} type="number" min="1" name="adults" value={form.adults} onChange={set('adults')} error={errors.adults} disabled={busy} />
        <Input label={t('stay.share.children')} type="number" min="0" name="children" value={form.children} onChange={set('children')} error={errors.children} disabled={busy} />
      </div>

      <fieldset className="flex flex-col gap-2" disabled={busy}>
        <legend className="mb-1 text-sm font-semibold text-ink">{t('stay.share.priceLegend')}</legend>
        {SHARE_PRICE_MODES.map((value) => (
          <label key={value} className="flex min-h-11 items-center gap-3 rounded-item border border-line px-3 py-2 text-sm has-[:checked]:border-ink">
            <input type="radio" name="priceMode" value={value} checked={form.priceMode === value} onChange={set('priceMode')} className="size-4 accent-[var(--color-ink)]" />
            {t(`stay.sharePrice.${value}`)}
          </label>
        ))}
      </fieldset>
      {form.priceMode === 'OWN' && canOverridePrice && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={t('stay.share.manualTotal')} name="manualTotal" inputMode="decimal" value={form.manualTotal} onChange={set('manualTotal')} error={errors.manualTotal} disabled={busy} />
          <Input label={t('stay.share.priceNote')} name="priceNote" value={form.priceNote} onChange={set('priceNote')} error={errors.priceNote} disabled={busy || !manual} />
        </div>
      )}
      <SharePreview preview={preview} enabled={Boolean(previewInput)} />
      <Textarea label={t('stay.share.notes')} name="notes" rows={2} value={form.notes} onChange={set('notes')} error={errors.notes} disabled={busy} />
    </form>
  );
}

/** Kaydetmeden: yeni misafirin ücreti ve odadakilerin değişen ücreti. */
function SharePreview({ preview, enabled }) {
  const t = useT();
  if (!enabled) return null;
  if (preview.isPending) return <Spinner label={t('stay.share.previewLoading')} />;
  if (preview.isError) return <Alert tone="warning">{preview.error.message}</Alert>;
  const { total, currency, members } = preview.data;
  return (
    <dl className={`flex flex-col gap-1.5 rounded-item bg-canvas p-3 text-sm transition-opacity ${preview.isFetching ? 'opacity-60' : ''}`} aria-live="polite">
      <div className="flex justify-between gap-3 font-semibold">
        <dt>{t('stay.share.previewNew')}</dt>
        <dd className="tabular-nums">{formatMoney(total, currency)}</dd>
      </div>
      {members.map((member) => (
        <div key={member.id} className="flex justify-between gap-3 text-ink-soft">
          <dt className="min-w-0 truncate">{member.name}</dt>
          <dd className="shrink-0 tabular-nums">
            {member.before === member.after ? formatMoney(member.after, currency) : `${formatMoney(member.before, currency)} → ${formatMoney(member.after, currency)}`}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Açılmış bir rezervasyonu bu odaya alma; fiyatlar değişmez. */
function ExistingSharerForm({ reservation, onBusy, onReady, onDone, onStale }) {
  const t = useT();
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => onReady(Boolean(picked)), [picked, onReady]);

  const query = useQuery({
    queryKey: reservationKeys.shareCandidates(reservation.id, search),
    queryFn: () => api(withQuery(`/reservations/${reservation.id}/share/candidates`, { search: search || undefined })),
    placeholderData: keepPreviousData,
  });
  const mutation = useMutation({
    mutationFn: () => apiPost(`/reservations/${reservation.id}/share/link`, { otherReservationId: picked.id, expectedUpdatedAt: reservation.updatedAt }),
    onMutate: () => onBusy(true),
    onSettled: () => onBusy(false),
    onSuccess: () => onDone(t('stay.share.linked', { name: picked.guestName })),
    onError: (error) => error.code === 'STALE_WRITE' && onStale(),
  });
  const busy = mutation.isPending;
  const items = query.data?.items ?? [];

  return (
    <form
      id={FORM_ID}
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (picked) mutation.mutate();
      }}
    >
      {mutation.error && <Alert tone="danger" title={t('common.notSaved')}>{mutation.error.message}</Alert>}
      <p className="text-sm text-ink-muted">{t('stay.share.existingHint', { roomType: reservation.roomType.name })}</p>
      <Input label={t('stay.share.search')} name="share-search" type="search" placeholder={t('stay.share.searchPlaceholder')} value={text} onChange={(event) => setText(event.target.value)} disabled={busy} />
      {query.isPending && <Spinner className="py-4" />}
      {query.isError && (
        <Alert tone="danger" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      )}
      {query.data && items.length === 0 && <p className="rounded-item bg-canvas p-4 text-sm text-ink-muted">{t(search ? 'stay.share.noMatch' : 'stay.share.noCandidates')}</p>}
      {items.length > 0 && (
        <fieldset className="flex flex-col gap-2" disabled={busy}>
          <legend className="sr-only">{t('stay.share.modeExisting')}</legend>
          {items.map((item) => (
            <label key={item.id} className="flex min-h-11 items-center gap-3 rounded-item border border-line px-3 py-2 text-sm has-[:checked]:border-ink">
              <input type="radio" name="other" checked={picked?.id === item.id} onChange={() => setPicked(item)} className="size-4 shrink-0 accent-[var(--color-ink)]" />
              <span className="min-w-0">
                <span className="font-semibold text-ink">{item.guestName}</span> <span className="font-mono text-xs text-ink-muted">{item.confirmationCode}</span>
                <span className="block text-xs text-ink-muted">
                  {formatDate(item.checkIn)} – {formatDate(item.checkOut)}
                  {item.roomNumber ? ` · ${t('stay.share.inRoom', { room: item.roomNumber })}` : ''}
                  {item.groupName ? ` · ${item.groupName}` : ''}
                </span>
              </span>
            </label>
          ))}
          {query.data.hasMore && <p className="text-xs text-ink-muted">{t('stay.share.more')}</p>}
        </fieldset>
      )}
    </form>
  );
}
