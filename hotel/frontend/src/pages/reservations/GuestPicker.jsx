import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Icon, Input, Select, Spinner } from '@hotelos/ui';
import { StandingBadges } from '../../components/StandingBadges.jsx';
import { useI18n, useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { countryOptions } from '../../lib/countryNames.js';
import { formatDate } from '../../lib/format.js';
import { reservationKeys } from '../../lib/reservations.js';
import { statusLabel } from './reservationTheme.js';
import { GuestCrmPreview } from './GuestCrmPreview.jsx';
import { RecognitionFields, recognitionBody, recognitionForm } from '../guests/RecognitionFields.jsx';

const SEARCH_DEBOUNCE_MS = 300;
/** Sunucu 3 harften kısa ad aramaz; telefon/e-posta için en az 2 karakter yeter. */
const MIN_QUERY_LENGTH = 2;

export const EMPTY_GUEST_DRAFT = Object.freeze({ firstName: '', lastName: '', phone: '', email: '', nationality: '', ...recognitionForm() });

/** Yeni misafir formu → istek gövdesi. @param {typeof EMPTY_GUEST_DRAFT} draft */
export const guestDraftBody = (draft) => ({
  firstName: draft.firstName,
  lastName: draft.lastName,
  phone: draft.phone,
  email: draft.email,
  nationality: draft.nationality || null,
  ...recognitionBody(draft),
});

/**
 * Misafir seçimi: var olan kartı ara ya da yeni kart bilgisi gir.
 *
 * Arama ad soyad (en az 3 harfli kelime), telefon ya da tam e-posta ile
 * yapılır; her sonuç son konaklamasını ve kaç kez kaldığını gösterir.
 *
 * @param {{
 *   value: { mode: 'search' | 'existing' | 'new', guest: object | null, draft: typeof EMPTY_GUEST_DRAFT },
 *   onChange: (value: { mode: 'search' | 'existing' | 'new', guest: object | null, draft: typeof EMPTY_GUEST_DRAFT }) => void,
 *   errors?: Record<string, string>,
 *   disabled?: boolean,
 *   contactOptional?: boolean,
 * }} props `contactOptional`: oda arkadaşında yalnız ad soyad gerekir, form kısa kalır (paket C)
 */
export function GuestPicker({ value, onChange, errors = {}, disabled = false, contactOptional = false }) {
  const t = useT();
  const { locale } = useI18n();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const listId = useId();

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const search = useQuery({
    queryKey: reservationKeys.guests(query),
    queryFn: () => api(withQuery('/reservations/guests', { q: query })),
    enabled: value.mode === 'search' && query.length >= MIN_QUERY_LENGTH,
    staleTime: 30_000,
  });

  const setDraft = (field, fieldValue) => onChange({ ...value, draft: { ...value.draft, [field]: fieldValue } });

  if (value.mode === 'existing' && value.guest) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-item border border-line bg-canvas p-4">
        <span className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-full bg-info-soft text-info-ink">
            <Icon name="user" className="size-5" />
          </span>
          <span className="flex flex-col">
            <span className="flex flex-wrap items-center gap-2 font-semibold text-ink">
              {value.guest.name}
              <StandingBadges standing={value.guest.standing} />
            </span>
            <span className="text-xs text-ink-muted">{[value.guest.phone, value.guest.email].filter(Boolean).join(' · ') || t('reservations.guestPicker.noContact')}</span>
          </span>
        </span>
        <Button variant="outline" size="sm" icon="refresh" disabled={disabled} onClick={() => onChange({ ...value, mode: 'search', guest: null })}>
          {t('reservations.guestPicker.change')}
        </Button>
        <GuestCrmPreview guestId={value.guest.id} />
      </div>
    );
  }

  if (value.mode === 'new') {
    return (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={t('reservations.guestPicker.firstName')} name="guest.firstName" value={value.draft.firstName} onChange={(e) => setDraft('firstName', e.target.value)} error={errors['guest.firstName']} disabled={disabled} required />
          <Input label={t('reservations.guestPicker.lastName')} name="guest.lastName" value={value.draft.lastName} onChange={(e) => setDraft('lastName', e.target.value)} error={errors['guest.lastName']} disabled={disabled} required />
          <Input label={t('reservations.guestPicker.phone')} name="guest.phone" type="tel" placeholder="0532 111 22 33" value={value.draft.phone} onChange={(e) => setDraft('phone', e.target.value)} error={errors['guest.phone']} disabled={disabled} />
          <Input label={t('reservations.guestPicker.email')} name="guest.email" type="email" value={value.draft.email} onChange={(e) => setDraft('email', e.target.value)} error={errors['guest.email']} disabled={disabled} />
          <Select label={t('reservations.guestPicker.nationality')} name="guest.nationality" value={value.draft.nationality} onChange={(e) => setDraft('nationality', e.target.value)} options={[{ value: '', label: t('stay.guest.choose') }, ...countryOptions(locale)]} error={errors['guest.nationality']} disabled={disabled} />
        </div>
        <p className="text-xs text-ink-muted">{t(contactOptional ? 'stay.share.contactHint' : 'reservations.guestPicker.contactHint')}</p>
        {!contactOptional && (
          <div className="border-t border-line pt-3">
            <RecognitionFields value={value.draft} onChange={(draft) => onChange({ ...value, draft })} errors={errors} prefix="guest" disabled={disabled} />
          </div>
        )}
        <div>
          <Button variant="ghost" size="sm" icon="search" disabled={disabled} onClick={() => onChange({ ...value, mode: 'search' })}>
            {t('reservations.guestPicker.searchExisting')}
          </Button>
        </div>
      </div>
    );
  }

  const results = search.data ?? [];
  return (
    <div className="flex flex-col gap-3">
      <Input
        label={t('reservations.guestPicker.searchLabel')}
        name="guest-search"
        type="search"
        placeholder={t('reservations.guestPicker.searchPlaceholder')}
        value={text}
        onChange={(event) => setText(event.target.value)}
        error={errors.guestId}
        disabled={disabled}
        aria-controls={listId}
      />
      <div id={listId} aria-live="polite" className="flex flex-col gap-1.5">
        {query.length > 0 && query.length < MIN_QUERY_LENGTH && <p className="text-xs text-ink-muted">{t('reservations.guestPicker.minChars', { count: MIN_QUERY_LENGTH })}</p>}
        {search.isFetching && <Spinner label={t('reservations.guestPicker.searching')} />}
        {search.isError && <p className="text-xs text-sec-strong">{t('reservations.guestPicker.searchFailed', { message: search.error.message })}</p>}
        {search.data && results.length === 0 && (
          <p className="text-xs text-ink-muted">{t('reservations.guestPicker.noResults')}</p>
        )}
        {results.map((guest) => (
          <button
            key={guest.id}
            type="button"
            disabled={disabled}
            onClick={() => onChange({ ...value, mode: 'existing', guest })}
            className="flex w-full items-center justify-between gap-3 rounded-item border border-line bg-surface px-3 py-2 text-left transition-colors hover:border-ink"
          >
            <span className="flex flex-col">
              <span className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                {guest.name}
                <StandingBadges standing={guest.standing} />
              </span>
              <span className="text-xs text-ink-muted">{[guest.phone, guest.email].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="text-right text-xs text-ink-muted">
              {guest.stayCount > 0 ? t('reservations.guestPicker.stayCount', { count: guest.stayCount }) : t('reservations.guestPicker.noStays')}
              {guest.lastStay && (
                <span className="block">
                  {t('reservations.guestPicker.lastStay', { date: formatDate(guest.lastStay.checkIn), status: statusLabel(guest.lastStay.status) })}
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
      <div>
        <Button variant="outline" size="sm" icon="plus" disabled={disabled} onClick={() => onChange({ ...value, mode: 'new' })}>
          {t('reservations.guestPicker.newGuest')}
        </Button>
      </div>
    </div>
  );
}
