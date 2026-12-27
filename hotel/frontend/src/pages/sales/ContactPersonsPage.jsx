import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Input } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { contactText, guestPath } from '../../lib/crm.js';
import { formatDate } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { salesKeys } from '../../lib/sales.js';
import { LeadFormModal } from './LeadFormModal.jsx';

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;

/**
 * Kontak kişiler (107, paket C): misafir kartında şirketi adına görüşülen kişi olarak işaretlenenler. Oteli zaten
 * tanıyan kişiden potansiyel müşteri çıkar; fırsatı açık olmayana buradan fırsat açılır.
 */
export function ContactPersonsPage() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const canManage = can(PERMISSIONS.SALES_MANAGE);
  const canOpenGuest = can(PERMISSIONS.GUESTS_VIEW);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [chosen, setChosen] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const filters = { q: q || undefined, page, pageSize: PAGE_SIZE };
  const query = useQuery({ queryKey: salesKeys.contactPersons(filters), queryFn: () => api(withQuery('/sales/contact-persons', filters)), placeholderData: (previous) => previous });

  const columns = [
    {
      key: 'company',
      header: t('agencies.sales.contacts.company'),
      render: (row) => (
        <span className="block min-w-36">
          <span className="block font-semibold text-ink">{row.company}</span>
          {row.jobTitle && <span className="block text-xs text-ink-muted">{row.jobTitle}</span>}
        </span>
      ),
    },
    { key: 'name', header: t('agencies.sales.contacts.name'), render: (row) => (canOpenGuest ? <Link to={guestPath(row.id)} className="font-semibold text-info-ink hover:underline">{row.name}</Link> : row.name) },
    { key: 'contact', header: t('agencies.sales.contacts.reach'), render: (row) => <span className="text-ink-muted">{contactText(row)}</span> },
    { key: 'stayCount', header: t('agencies.sales.contacts.stays'), className: 'text-right tabular-nums', render: (row) => row.stayCount },
    { key: 'lastStayOn', header: t('agencies.sales.contacts.lastStay'), className: 'text-right', render: (row) => <span className="text-ink-muted">{row.lastStayOn ? formatDate(row.lastStayOn) : '—'}</span> },
    {
      key: 'lead',
      header: <span className="sr-only">{t('agencies.sales.contacts.lead')}</span>,
      className: 'text-right',
      render: (row) =>
        row.openLead ? (
          <Link to={`/satis/${row.openLead.id}`} className="inline-flex"><Badge tone="info">{t('agencies.sales.contacts.openLead', { status: t(`agencies.sales.leadStatus.${row.openLead.status}`) })}</Badge></Link>
        ) : canManage ? (
          <Button size="sm" variant="outline" icon="plus" onClick={() => setChosen(row)}>{t('agencies.sales.contacts.newLead')}</Button>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('agencies.sales.contacts.title')}
        description={t('agencies.sales.contacts.description')}
        actions={<Button variant="outline" icon="arrowLeft" onClick={() => navigate('/satis')}>{t('agencies.sales.contacts.back')}</Button>}
      />
      <Input label={t('agencies.sales.contacts.search')} name="search" type="search" placeholder={t('agencies.sales.contacts.searchPlaceholder')} value={text} onChange={(event) => setText(event.target.value)} className="w-full sm:w-80" />
      {query.isError ? (
        <Alert tone="danger" title={t('agencies.sales.contacts.loadFailed')}>{query.error.message}</Alert>
      ) : (
        <DataTable
          columns={columns}
          rows={query.data?.items ?? []}
          meta={query.data?.meta}
          isLoading={query.isPending}
          isFetching={query.isFetching}
          onPageChange={setPage}
          emptyTitle={q ? t('agencies.sales.contacts.noMatch') : t('agencies.sales.contacts.empty')}
          emptyHint={q ? undefined : t('agencies.sales.contacts.emptyHint')}
        />
      )}
      {chosen && (
        <LeadFormModal
          prefill={{ guestId: chosen.id, name: chosen.name, company: chosen.company, phone: chosen.phone, email: chosen.email }}
          onSaved={(lead) => navigate(`/satis/${lead.id}`)}
          onClose={() => setChosen(null)}
        />
      )}
    </div>
  );
}
