import { SearchPicker } from '../../components/SearchPicker.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { privacyKeys } from '../../lib/privacy.js';

const MIN_SEARCH_LENGTH = 2;

/** @param {{ phone: string | null, email: string | null }} guest */
export const guestContact = (guest) => [guest.phone, guest.email].filter(Boolean).join(' · ');

/** Başvuranın misafir kartını arama. @param {{ label: string, onPick: (guest: { id: string, name: string, phone: string | null, email: string | null }) => void, disabled?: boolean }} props */
export function GuestPicker({ label, onPick, disabled = false }) {
  const t = useT();
  return (
    <SearchPicker
      label={label}
      placeholder={t('privacy.guest.placeholder')}
      disabled={disabled}
      queryOf={(search) => ({
        queryKey: [...privacyKeys.all, 'guests', search],
        queryFn: () => (search.length < MIN_SEARCH_LENGTH ? [] : api(withQuery('/privacy/guests', { q: search }))),
      })}
      renderItem={(guest) => (
        <span className="flex flex-col">
          <span className="font-semibold text-ink">{guest.name}</span>
          <span className="text-xs text-ink-muted">{guestContact(guest) || t('privacy.guest.noContact')}</span>
        </span>
      )}
      onPick={onPick}
      emptyText={t('privacy.guest.empty')}
    />
  );
}
