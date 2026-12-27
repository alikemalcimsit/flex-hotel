import { Alert, Badge } from '@hotelos/ui';
import { useI18n, useT } from '../../i18n/index.jsx';
import { languageName } from '../../lib/countryNames.js';
import { formatDate } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { allergenLabel, prefCategoryLabel, useGuestPreview } from '../../lib/crm.js';

/**
 * Rezervasyon formunda seçili misafirin CRM önizlemesi (modül 22): etiketler ve
 * tercihler personelin gözüne girsin (alerji, kat / yastık). Sorunlu işaretliyse
 * sebebi rezervasyon açılmadan okunur (paket A). Yalnız okuma; CRM yetkisi
 * yoksa gösterilmez.
 */
export function GuestCrmPreview({ guestId }) {
  const t = useT();
  const { locale } = useI18n();
  const can = useCan();
  const query = useGuestPreview(can(PERMISSIONS.GUESTS_VIEW) ? guestId : null);
  const guest = query.data;
  if (!guest) return null;

  const tags = guest.tags ?? [];
  const prefs = guest.preferences ?? [];
  const memberships = guest.memberships ?? [];
  const facts = [guest.language ? `${t('stay.guest.language')}: ${languageName(guest.language, locale)}` : null, ...memberships.map((entry) => `${entry.program}: ${entry.number}`)].filter(Boolean);
  if (tags.length === 0 && prefs.length === 0 && facts.length === 0 && !guest.problem) return null;

  return (
    <div className="flex w-full basis-full flex-col gap-2 rounded-item border border-dashed border-line-strong bg-canvas p-3">
      {guest.problem && (
        <Alert tone="danger" title={t('stay.notice.problem')}>
          <p className="whitespace-pre-wrap text-sm text-ink">{guest.problem.reason ?? t('stay.notice.noReason')}</p>
          <p className="mt-1 text-xs">{t('stay.notice.problemAt', { date: formatDate(guest.problem.at) })}</p>
        </Alert>
      )}
      {facts.length > 0 && <p className="text-xs text-ink-soft">{facts.join(' · ')}</p>}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tags.map((tag) => <Badge key={tag} tone="neutral">{tag}</Badge>)}
        </div>
      )}
      {prefs.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
          {prefs.slice(0, 8).map((p) => (
            <li key={p.id}>
              <span className="font-semibold text-ink-soft">{prefCategoryLabel(p.category)}:</span> {p.category === 'ALLERGY' ? allergenLabel(p.value) : p.value}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
