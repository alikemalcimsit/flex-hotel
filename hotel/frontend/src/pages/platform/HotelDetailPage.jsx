import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Alert, Button, Card, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDate } from '../../lib/format.js';
import { daysLeftView } from '../../lib/licenseView.js';
import { platformApi } from '../../lib/platformApi.js';
import { LicenseStateBadge } from './LicenseStateBadge.jsx';
import { SubscriptionEditor } from './SubscriptionEditor.jsx';
import { SupportCard } from './SupportCard.jsx';
import { UsageCard } from './UsageCard.jsx';

/** Otel ayrıntısı (`/platform/oteller/:id`): destek erişimi, abonelik düzenleyici, etkin modül önizlemesi, kullanım. */
export function HotelDetailPage() {
  const t = useT();
  const { id } = useParams();
  const detailQuery = useQuery({ queryKey: ['platform', 'hotel', id], queryFn: () => platformApi(`/platform/hotels/${id}/subscription`) });
  const packagesQuery = useQuery({ queryKey: ['platform', 'packages'], queryFn: () => platformApi('/platform/packages') });
  const catalogQuery = useQuery({ queryKey: ['platform', 'catalog'], queryFn: () => platformApi('/platform/catalog'), staleTime: 300_000 });

  const back = (
    <Link to="/platform/oteller" className="text-sm font-semibold text-ink-muted hover:text-ink">
      ← {t('platform.hotel.back')}
    </Link>
  );
  const failed = [detailQuery, packagesQuery, catalogQuery].find((query) => query.isError);
  if (failed) {
    return (
      <div className="flex flex-col gap-5">
        {back}
        <Alert tone="danger" title={t('platform.hotel.loadFailed')} action={<Button variant="outline" size="sm" icon="refresh" onClick={() => failed.refetch()}>{t('common.retry')}</Button>}>
          {failed.error.message}
        </Alert>
      </div>
    );
  }
  if (!detailQuery.data || !packagesQuery.data || !catalogQuery.data) return <Spinner className="py-16" />;

  const { hotel, license, subscription } = detailQuery.data;
  const remaining = daysLeftView(license);

  return (
    <div className="flex flex-col gap-7">
      {back}
      <PageHeader
        title={hotel.name}
        description={`${hotel.code} · ${t(`platform.hotel.vertical.${hotel.vertical}`, hotel.vertical)}`}
        actions={<LicenseStateBadge license={license} />}
      />
      <Card title={t('platform.hotel.currentTitle')}>
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-4 text-sm">
          <div>
            <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('platform.hotel.package')}</dt>
            <dd className="mt-1 font-bold text-ink">{subscription?.package?.name ?? (license.legacy ? t('platform.hotel.legacy') : t('platform.hotel.noPackage'))}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('platform.hotel.ends')}</dt>
            <dd className="mt-1 text-ink">
              {license.endsAt ? formatDate(license.endsAt) : t('license.my.noEnd')}
              {remaining && <span className="ml-2 text-xs text-ink-muted">({t(remaining.key, remaining.vars)})</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('platform.hotel.modulesOpen')}</dt>
            <dd className="mt-1 tabular-nums text-ink">{license.modules.length}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('platform.hotel.lastChange')}</dt>
            <dd className="mt-1 text-ink">{subscription ? `${formatDate(subscription.updatedAt)} · ${subscription.updatedBy ?? '—'}` : '—'}</dd>
          </div>
        </dl>
        {license.legacy && <Alert tone="info" className="mt-5">{t('platform.hotel.legacyNote')}</Alert>}
      </Card>

      <SupportCard hotelId={id} />
      <SubscriptionEditor key={`${id}:${subscription?.updatedAt ?? 'none'}`} hotelId={id} detail={detailQuery.data} packages={packagesQuery.data} catalog={catalogQuery.data} />
      <UsageCard hotelId={id} />
    </div>
  );
}
