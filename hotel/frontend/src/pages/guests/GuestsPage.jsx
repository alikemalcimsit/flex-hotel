import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GUEST_LIST_FILTERS } from '@hotelos/hotel-contracts';
import { Badge, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { StandingBadges } from '../../components/StandingBadges.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDate, formatMoney } from '../../lib/format.js';
import { contactText, guestPath, useGuests } from '../../lib/crm.js';

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;

/**
 * Misafir listesi + arama (modül 22): ad / telefon / e-posta ile aranır;
 * her kart konaklama sayısı, toplam harcama ve son konaklamayı gösterir.
 */
export function GuestsPage() {
  const t = useT();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  /** VIP | PROBLEM | LOYAL (paket A) | CONTACT_PERSON (paket C) */
  const [standing, setStanding] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => { setQ(text.trim()); setPage(1); }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const query = useGuests({ q: q || undefined, tag: tag || undefined, standing: standing || undefined, page, pageSize: PAGE_SIZE });

  const columns = [
    { key: 'name', header: t('guests.list.guest'), className: 'font-semibold', render: (row) => <span className="flex min-w-40 flex-wrap items-center gap-1.5">{row.name}<StandingBadges standing={row.standing} />{(row.company || row.jobTitle) && <span className="basis-full text-xs font-normal text-ink-muted">{[row.company, row.jobTitle].filter(Boolean).join(' · ')}</span>}</span> },
    { key: 'contact', header: t('guests.list.contact'), render: (row) => <span className="text-ink-muted">{contactText(row)}</span> },
    {
      key: 'tags',
      header: t('guests.list.tags'),
      render: (row) => (
        <span className="flex flex-wrap gap-1">
          {(row.tags ?? []).map((tag) => <Badge key={tag} tone="neutral">{tag}</Badge>)}
        </span>
      ),
    },
    { key: 'stayCount', header: t('guests.list.stays'), className: 'text-right tabular-nums', render: (row) => row.stayCount ?? 0 },
    { key: 'totalSpend', header: t('guests.list.totalSpend'), className: 'text-right tabular-nums', render: (row) => formatMoney(row.totalSpend) },
    { key: 'lastStay', header: t('guests.list.lastStay'), className: 'text-right', render: (row) => <span className="text-ink-muted">{row.lastStay ? formatDate(row.lastStay.checkIn) : '—'}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('guests.list.title')} description={t('guests.list.description')} />

      <div className="flex flex-wrap items-end gap-3">
        <Input label={t('guests.list.search')} name="guest-search" type="search" placeholder={t('guests.list.searchPlaceholder')} value={text} onChange={(e) => setText(e.target.value)} className="min-w-64" />
        <Select
          label={t('stay.guest.standingFilter')}
          name="standing"
          value={standing}
          onChange={(e) => { setStanding(e.target.value); setPage(1); }}
          options={[{ value: '', label: t('stay.guest.standingAll') }, ...GUEST_LIST_FILTERS.map((value) => ({ value, label: value === 'CONTACT_PERSON' ? t('guests.contact.person') : t(`stay.standing.${value}`) }))]}
          className="w-44"
        />
        <Input label={t('guests.list.tag')} name="tag" type="search" placeholder={t('guests.list.tagPlaceholder')} value={tag} onChange={(e) => { setTag(e.target.value); setPage(1); }} className="w-40" />
      </div>

      <DataTable
        columns={columns}
        rows={query.data?.items ?? []}
        meta={query.data?.meta}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.error}
        onRetry={() => query.refetch()}
        onPageChange={setPage}
        emptyTitle={t('guests.list.emptyTitle')}
        emptyHint={t('guests.list.emptyHint')}
        rowActions={(row) => (
          <Button variant="outline" size="sm" icon="arrowRight" onClick={() => navigate(guestPath(row.id))}>
            {t('guests.list.card')}
          </Button>
        )}
      />
    </div>
  );
}
