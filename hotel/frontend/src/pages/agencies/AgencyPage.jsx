import { Link, Outlet, useOutletContext, useParams } from 'react-router-dom';
import { Badge, Icon } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { AGENCY_STATUS_TONES, useAgency, useAgencyLive } from '../../lib/agencies.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

/**
 * Acente sayfasının kabuğu (modül 29): başlık ve sekmeler (genel, kontratlar,
 * rezervasyonlar ve cari; prim izni olana prim ve hedef — modül 35). Acente bir
 * kez yüklenir, sekmelere bağlam olarak verilir; canlı kanal kartı ve
 * kontratları tazeler.
 */
export function AgencyPage() {
  const t = useT();
  const { agencyId } = useParams();
  const query = useAgency(agencyId);
  const can = useCan();
  useAgencyLive();

  const fallback = <QueryFallback query={query} errorTitle={t('agencies.page.loadFailed')} />;
  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink />
        {fallback}
      </div>
    );
  }

  const agency = query.data;
  const base = `/acenteler/${agency.id}`;
  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <PageHeader
        title={agency.name}
        description={[agency.code, agency.contactName, agency.phone].filter(Boolean).join(' · ')}
        actions={<Badge tone={AGENCY_STATUS_TONES[agency.status]}>{t(`agencies.status.${agency.status}`)}</Badge>}
      />
      <TabNav
        label={t('agencies.page.tabs')}
        tabs={[
          { to: base, label: t('agencies.page.tabGeneral'), icon: 'building', end: true },
          { to: `${base}/kontratlar`, label: t('agencies.page.tabContracts'), icon: 'fileText' },
          // Allotment / kota (modül 30): acenteye ayrılan oda kotası.
          { to: `${base}/kota`, label: t('agencies.page.tabAllotment'), icon: 'layers' },
          { to: `${base}/cari`, label: t('agencies.page.tabAccount'), icon: 'banknote' },
          // Hedef ve prim (modül 35) yalnızca prim izni olana.
          ...(can(PERMISSIONS.AGENCY_BONUS_VIEW) ? [{ to: `${base}/prim`, label: t('agencies.page.tabBonus'), icon: 'coins' }] : []),
        ]}
      />
      <Outlet context={{ agency }} />
    </div>
  );
}

function BackLink() {
  const t = useT();
  return (
    <Link to="/acenteler" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-ink">
      <Icon name="arrowLeft" className="size-4" />
      {t('agencies.page.back')}
    </Link>
  );
}

/** Sekmelerin acenteyi okuduğu kanca. */
export function useAgencyContext() {
  return useOutletContext();
}
