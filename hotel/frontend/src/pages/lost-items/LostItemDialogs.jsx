import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  LOST_ITEM_DISPOSALS,
  LOST_ITEM_MAX_RETENTION_DAYS,
  LOST_ITEM_MIN_RETENTION_DAYS,
  LOST_ITEM_SHIPPING_PAYERS,
  lostItemDisposeSchema,
  lostItemReturnError,
  lostItemReturnSchema,
  lostItemSettingsSchema,
  lostItemUnmatchSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Checkbox, EmptyState, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { disposalLabel, lostItemKeys, shippingPayerLabel } from '../../lib/lost-items.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';

const SEARCH_DEBOUNCE_MS = 300;
const OWNER_SEARCH_MIN = 2;

/** Bayat kayıt hatası tek cümleyle; diğerleri sunucunun mesajı. */
const errorText = (error) => (error?.code === 'STALE_WRITE' ? tNow('lostItems.staleWrite') : error?.message);

/**
 * Ayrılış ile bulunma arası, insan diliyle.
 * @param {string | null} leftAt
 * @param {string} foundAt
 */
function departedText(leftAt, foundAt) {
  if (!leftAt) return tNow('lostItems.match.departed');
  const hours = Math.round((new Date(foundAt).getTime() - new Date(leftAt).getTime()) / 3_600_000);
  if (hours < 1) return tNow('lostItems.match.departedJustBefore');
  if (hours < 48) return tNow('lostItems.match.departedHours', { hours });
  return tNow('lostItems.match.departedDays', { days: Math.round(hours / 24) });
}

/* ─────────────── Eşleştirme ─────────────── */

/**
 * Sahibini bul: odadaki / odadan son günlerde ayrılan konaklamalar (refakatçiler
 * dahil) ya da misafir araması (ad, telefon, e-posta).
 * @param {{ item: any, onClose: () => void, onDone: () => void }} props
 */
export function MatchDialog({ item, onClose, onDone }) {
  const t = useT();
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  const candidates = useQuery({
    queryKey: lostItemKeys.candidates(item.id),
    queryFn: () => api(`/lost-items/${item.id}/candidates`),
    enabled: Boolean(item.roomId),
  });
  const owners = useQuery({
    queryKey: lostItemKeys.owners(search),
    queryFn: () => api(withQuery('/lost-items/owners', { q: search })),
    enabled: search.length >= OWNER_SEARCH_MIN,
  });

  const match = useMutation({
    mutationFn: ({ guestId, reservationId }) => apiPost(`/lost-items/${item.id}/match`, { expectedUpdatedAt: item.updatedAt, guestId, reservationId: reservationId ?? null }),
    onSuccess: (updated) => {
      toastSuccess(t('lostItems.match.done', { reference: updated.reference, name: updated.guest.name }));
      onDone();
      onClose();
    },
    onError: () => onDone(),
  });

  return (
    <Modal open size="lg" title={t('lostItems.match.title', { reference: item.reference })} onClose={onClose}>
      <div className="flex flex-col gap-5">
        {match.error && <Alert tone="danger" title={t('lostItems.match.failed')}>{errorText(match.error)}</Alert>}

        {item.roomId && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-bold">{t('lostItems.match.roomHeading', { room: item.roomNumber })}</h3>
            {candidates.isPending ? (
              <Spinner className="py-4" />
            ) : candidates.isError ? (
              <Alert tone="danger" title={t('lostItems.match.candidatesFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => candidates.refetch()}>{t('common.retry')}</Button>}>
                {candidates.error.message}
              </Alert>
            ) : candidates.data.candidates.length === 0 ? (
              <EmptyState icon="users" title={t('lostItems.match.noCandidates')} description={t('lostItems.match.noCandidatesHint', { days: candidates.data.lookbackDays })} />
            ) : (
              <ul className="flex flex-col divide-y divide-line rounded-item border border-line">
                {candidates.data.candidates.map((candidate) => (
                  <li key={candidate.reservationId} className="flex flex-col gap-2 px-3 py-2.5 text-sm">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-ink-muted">{candidate.confirmationCode}</span>
                      <span>{formatDate(candidate.checkIn)} – {formatDate(candidate.checkOut)}</span>
                      {candidate.relation === 'IN_ROOM' ? (
                        <Badge tone="success">{t('lostItems.match.inRoom')}</Badge>
                      ) : (
                        <Badge tone="info">{departedText(candidate.leftAt, candidates.data.foundAt)}</Badge>
                      )}
                      {candidate.currentRoomNumber && candidate.currentRoomNumber !== item.roomNumber && candidate.status === 'CHECKED_IN' && (
                        <Badge tone="neutral">{t('lostItems.match.nowRoom', { room: candidate.currentRoomNumber })}</Badge>
                      )}
                    </span>
                    <ul className="flex flex-col gap-1.5">
                      {candidate.guests.map((guest) => (
                        <li key={guest.id} className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <span className="font-semibold">{guest.name}</span>
                            {!guest.isPrimary && <span className="ml-1 text-xs text-ink-muted">{t('lostItems.match.companion')}</span>}
                            <span className="ml-2 text-xs text-ink-muted">{[guest.phone, guest.email].filter(Boolean).join(' · ') || t('lostItems.match.noContact')}</span>
                          </span>
                          <Button size="sm" icon="check" disabled={match.isPending} onClick={() => match.mutate({ guestId: guest.id, reservationId: candidate.reservationId })}>
                            {t('lostItems.match.isOwner')}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-bold">{item.roomId ? t('lostItems.match.anotherGuest') : t('lostItems.match.searchGuest')}</h3>
          <Input label={t('lostItems.match.searchLabel')} placeholder={t('lostItems.match.searchPlaceholder', { min: OWNER_SEARCH_MIN })} value={searchText} onChange={(event) => setSearchText(event.target.value)} />
          {search.length >= OWNER_SEARCH_MIN &&
            (owners.isPending ? (
              <Spinner className="py-3" />
            ) : owners.isError ? (
              <Alert tone="danger" title={t('lostItems.match.searchFailed')}>{owners.error.message}</Alert>
            ) : owners.data.length === 0 ? (
              <p className="text-sm text-ink-muted">{t('lostItems.match.noResults')}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-line rounded-item border border-line">
                {owners.data.map((guest) => (
                  <li key={guest.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span>
                      <span className="font-semibold">{guest.name}</span>
                      <span className="ml-2 text-xs text-ink-muted">
                        {[guest.phone, guest.email].filter(Boolean).join(' · ')}
                        {guest.lastStay ? ` · ${t('lostItems.match.lastStay', { date: formatDate(guest.lastStay.checkIn) })}` : ''}
                      </span>
                    </span>
                    <Button size="sm" variant="outline" icon="check" disabled={match.isPending} onClick={() => match.mutate({ guestId: guest.id })}>
                      {t('lostItems.match.isOwner')}
                    </Button>
                  </li>
                ))}
              </ul>
            ))}
        </section>
      </div>
    </Modal>
  );
}

/* ─────────────── Basit gerekçeli işlemler ─────────────── */

/**
 * Yanlış eşleşmeyi kaldır.
 * @param {{ item: any, onClose: () => void, onDone: () => void }} props
 */
export function UnmatchDialog({ item, onClose, onDone }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const mutation = useMutation({
    mutationFn: (body) => apiPost(`/lost-items/${item.id}/unmatch`, body),
    onSuccess: () => {
      toastSuccess(t('lostItems.unmatch.done'));
      onDone();
      onClose();
    },
    onError: () => onDone(),
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(lostItemUnmatchSchema, { expectedUpdatedAt: item.updatedAt, reason });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    mutation.mutate(checked.data);
  }
  return (
    <Modal
      open
      size="sm"
      title={t('lostItems.unmatch.title', { reference: item.reference })}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="unmatch-form" variant="danger" disabled={mutation.isPending}>{t('lostItems.unmatch.submit')}</Button>
        </>
      }
    >
      <form id="unmatch-form" className="flex flex-col gap-3" onSubmit={submit} noValidate>
        {mutation.error && <Alert tone="danger" title={t('lostItems.unmatch.failed')}>{errorText(mutation.error)}</Alert>}
        <p className="text-sm text-ink-soft">{t('lostItems.unmatch.hint', { name: item.guest?.name ?? '' })}</p>
        <Textarea label={t('lostItems.reason')} rows={2} placeholder={t('lostItems.unmatch.placeholder')} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} />
      </form>
    </Modal>
  );
}

/* ─────────────── Teslim ─────────────── */

/** @param {(key: string) => string} t */
const methodOptions = (t) => [
  { value: 'IN_PERSON', label: t('lostItems.return.inPerson') },
  { value: 'SHIPPED', label: t('lostItems.detail.carrier') },
];

/**
 * Teslim: elden (değerli eşyada kimlik görülmeli) ya da kargo.
 * @param {{ item: any, onClose: () => void, onDone: () => void }} props
 */
export function ReturnDialog({ item, onClose, onDone }) {
  const t = useT();
  const payerOptions = LOST_ITEM_SHIPPING_PAYERS.map((value) => ({ value, label: shippingPayerLabel(value) }));
  const [values, setValues] = useState({
    method: 'IN_PERSON',
    receiverName: item.guest?.name ?? '',
    receiverIdChecked: false,
    carrier: '',
    trackingNumber: '',
    shippingAddress: '',
    shippingCost: '',
    shippingPayer: 'GUEST',
    note: '',
  });
  const [errors, setErrors] = useState({});
  const set = (field) => (value) => setValues((current) => ({ ...current, [field]: value }));

  const mutation = useMutation({
    mutationFn: (body) => apiPost(`/lost-items/${item.id}/return`, body),
    onSuccess: (updated) => {
      toastSuccess(values.method === 'SHIPPED' ? t('lostItems.return.shippedToast', { reference: updated.reference }) : t('lostItems.return.returnedToast', { reference: updated.reference }));
      onDone();
      onClose();
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      onDone();
    },
  });

  function submit(event) {
    event.preventDefault();
    const shipped = values.method === 'SHIPPED';
    const body = {
      expectedUpdatedAt: item.updatedAt,
      method: values.method,
      receiverName: values.receiverName,
      receiverIdChecked: !shipped && values.receiverIdChecked,
      note: values.note,
      ...(shipped
        ? { carrier: values.carrier, trackingNumber: values.trackingNumber, shippingAddress: values.shippingAddress, shippingCost: values.shippingCost, shippingPayer: values.shippingPayer }
        : {}),
    };
    const checked = validateWith(lostItemReturnSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    const blocked = lostItemReturnError(item, checked.data);
    if (blocked) return setErrors({ receiverIdChecked: blocked });
    setErrors({});
    mutation.mutate(checked.data);
  }

  const shipped = values.method === 'SHIPPED';
  return (
    <Modal
      open
      size="md"
      title={t('lostItems.return.title', { reference: item.reference })}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="return-form" icon={shipped ? 'truck' : 'checkCheck'} disabled={mutation.isPending}>
            {shipped ? t('lostItems.return.shippedSubmit') : t('lostItems.return.returnedSubmit')}
          </Button>
        </>
      }
    >
      <form id="return-form" className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {mutation.error && !mutation.error.fields && <Alert tone="danger" title={t('lostItems.saveFailed')}>{errorText(mutation.error)}</Alert>}
        {!item.guest && <Alert tone="info" title={t('lostItems.return.unmatchedTitle')}>{t('lostItems.return.unmatchedHint')}</Alert>}
        <ChoiceChips label={t('lostItems.return.method')} required options={methodOptions(t)} value={values.method} onChange={set('method')} />
        {shipped ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label={t('lostItems.return.carrier')} value={values.carrier} onChange={(event) => set('carrier')(event.target.value)} error={errors.carrier} />
              <Input label={t('lostItems.return.tracking')} value={values.trackingNumber} onChange={(event) => set('trackingNumber')(event.target.value)} error={errors.trackingNumber} />
            </div>
            <Input label={t('lostItems.return.recipient')} placeholder={t('lostItems.return.recipientPlaceholder')} value={values.receiverName} onChange={(event) => set('receiverName')(event.target.value)} error={errors.receiverName} />
            <Textarea label={t('lostItems.return.address')} rows={3} value={values.shippingAddress} onChange={(event) => set('shippingAddress')(event.target.value)} error={errors.shippingAddress} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label={t('lostItems.return.shippingFee')} value={values.shippingPayer} onChange={(event) => set('shippingPayer')(event.target.value)} options={payerOptions} error={errors.shippingPayer} />
              <Input label={t('lostItems.return.amount')} inputMode="decimal" placeholder={t('lostItems.return.amountPlaceholder')} value={values.shippingCost} onChange={(event) => set('shippingCost')(event.target.value)} error={errors.shippingCost} />
            </div>
          </>
        ) : (
          <>
            <Input label={t('lostItems.return.receiver')} value={values.receiverName} onChange={(event) => set('receiverName')(event.target.value)} error={errors.receiverName} />
            <div>
              <Checkbox
                label={t('lostItems.return.idChecked')}
                hint={item.valuable ? t('lostItems.return.idRequired') : t('lostItems.return.idRecommended')}
                checked={values.receiverIdChecked}
                onChange={(event) => set('receiverIdChecked')(event.target.checked)}
              />
              {errors.receiverIdChecked && <p className="mt-1 text-xs font-semibold text-danger-ink">{errors.receiverIdChecked}</p>}
            </div>
          </>
        )}
        <Textarea label={t('lostItems.noteOptional')} rows={2} value={values.note} onChange={(event) => set('note')(event.target.value)} error={errors.note} />
      </form>
    </Modal>
  );
}

/* ─────────────── Kapatma ─────────────── */


/**
 * Sahibi çıkmayan eşyayı kapat (bağış, imha, polis) ya da hatalı kaydı kapat.
 * @param {{ item: any, onClose: () => void, onDone: () => void }} props
 */
export function DisposeDialog({ item, onClose, onDone }) {
  const t = useT();
  const disposalOptions = LOST_ITEM_DISPOSALS.map((value) => ({ value, label: disposalLabel(value) }));
  const [method, setMethod] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const mutation = useMutation({
    mutationFn: (body) => apiPost(`/lost-items/${item.id}/dispose`, body),
    onSuccess: (updated) => {
      toastSuccess(t('lostItems.dispose.done', { reference: updated.reference, method: disposalLabel(updated.disposal.method).toLocaleLowerCase(getIntlLocale()) }));
      onDone();
      onClose();
    },
    onError: () => onDone(),
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(lostItemDisposeSchema, { expectedUpdatedAt: item.updatedAt, method, reason });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    mutation.mutate(checked.data);
  }
  const early = !item.expired && method && method !== 'RECORD_ERROR';
  return (
    <Modal
      open
      size="sm"
      title={t('lostItems.dispose.title', { reference: item.reference })}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="dispose-form" variant="danger" disabled={mutation.isPending}>{t('lostItems.detail.dispose')}</Button>
        </>
      }
    >
      <form id="dispose-form" className="flex flex-col gap-3" onSubmit={submit} noValidate>
        {mutation.error && <Alert tone="danger" title={t('lostItems.dispose.failed')}>{errorText(mutation.error)}</Alert>}
        <Select label={t('lostItems.dispose.method')} value={method} onChange={(event) => setMethod(event.target.value)} options={[{ value: '', label: t('lostItems.choose'), disabled: true }, ...disposalOptions]} error={errors.method} />
        {early && (
          <Alert tone="warning" title={t('lostItems.dispose.earlyTitle')}>
            {t('lostItems.dispose.earlyHint', { date: formatDate(item.retainUntil) })}
          </Alert>
        )}
        <Textarea label={t('lostItems.reason')} rows={2} placeholder={t('lostItems.dispose.placeholder')} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} />
        <p className="text-xs text-ink-muted">{t('lostItems.dispose.footnote')}</p>
      </form>
    </Modal>
  );
}

/* ─────────────── Saklama süreleri ─────────────── */

/**
 * @param {{ onClose: () => void, onDone: () => void }} props
 */
export function RetentionDialog({ onClose, onDone }) {
  const t = useT();
  const current = useQuery({ queryKey: lostItemKeys.settings(), queryFn: () => api('/lost-items/settings') });
  return (
    <Modal open size="sm" title={t('lostItems.retention.title')} onClose={onClose}>
      {current.isPending ? (
        <Spinner className="py-6" />
      ) : current.isError ? (
        <Alert tone="danger" title={t('lostItems.retention.loadFailed')}>{current.error.message}</Alert>
      ) : (
        <RetentionForm initial={current.data} onClose={onClose} onDone={onDone} />
      )}
    </Modal>
  );
}

/** @param {{ initial: { retentionDays: number, valuableRetentionDays: number, updatedAt: string }, onClose: () => void, onDone: () => void }} props */
function RetentionForm({ initial, onClose, onDone }) {
  const t = useT();
  const [values, setValues] = useState({ retentionDays: String(initial.retentionDays), valuableRetentionDays: String(initial.valuableRetentionDays) });
  const [errors, setErrors] = useState({});
  const mutation = useMutation({
    mutationFn: (body) => apiPut('/lost-items/settings', body),
    onSuccess: () => {
      toastSuccess(t('lostItems.retention.saved'));
      onDone();
      onClose();
    },
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(lostItemSettingsSchema, { ...values, expectedUpdatedAt: initial.updatedAt });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    mutation.mutate(checked.data);
  }
  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      {mutation.error && (
        <Alert tone="danger" title={t('lostItems.saveFailed')}>
          {mutation.error.code === 'STALE_WRITE' ? t('lostItems.retention.stale') : mutation.error.message}
        </Alert>
      )}
      <p className="text-sm text-ink-soft">
        {t('lostItems.retention.hint', { min: LOST_ITEM_MIN_RETENTION_DAYS, max: LOST_ITEM_MAX_RETENTION_DAYS })}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('lostItems.retention.normalDays')} inputMode="numeric" value={values.retentionDays} onChange={(event) => setValues({ ...values, retentionDays: event.target.value })} error={errors.retentionDays} />
        <Input label={t('lostItems.retention.valuableDays')} inputMode="numeric" value={values.valuableRetentionDays} onChange={(event) => setValues({ ...values, valuableRetentionDays: event.target.value })} error={errors.valuableRetentionDays} />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" icon="check" disabled={mutation.isPending}>{t('common.save')}</Button>
      </div>
    </form>
  );
}

