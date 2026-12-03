import { Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { banquetKeys, useBanquetLive } from '../../lib/banquet.js';
import { formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

const OFFLINE_REFRESH_MS = 60_000;

/**
 * Etkinlikler sayfasının kabuğu (modül 37): başlık, özet kutuları (açık dosyalar,
 * opsiyonu dolmak üzere olanlar, önümüzdeki hafta, gecikmiş ödeme, faturaya hazır)
 * ve sekmeler (dosyalar, salon takvimi, tanımlar). Etkinlik açmak `banquet.manage`.
 */
export function BanquetLayout() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const { isLive } = useBanquetLive();
  const summary = useQuery({
    queryKey: banquetKeys.summary,
    queryFn: () => api('/banquet/summary'),
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
  });
  const data = summary.data;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('banquet.page.title')}
        description={t('banquet.page.description')}
        actions={
          can(PERMISSIONS.BANQUET_MANAGE) && (
            <Button icon="plus" onClick={() => navigate('/etkinlikler/yeni')}>
              {t('banquet.page.newEvent')}
            </Button>
          )
        }
      />
      <section aria-label={t('banquet.page.summary')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryTile
          label={t('banquet.page.openFiles')}
          value={data ? data.open.inquiry + data.open.tentative + data.open.definite : undefined}
          hint={data ? t('banquet.page.openFilesHint', { inquiry: data.open.inquiry, tentative: data.open.tentative, definite: data.open.definite }) : t('common.loading')}
          icon="calendar"
        />
        <SummaryTile
          label={t('banquet.page.optionsExpiring')}
          value={data?.optionsExpiringSoon}
          hint={data ? t('banquet.page.optionsExpiringHint', { days: data.optionWarningDays }) : t('common.loading')}
          icon="clock"
          tone={data?.optionsExpiringSoon ? 'warning' : 'neutral'}
        />
        <SummaryTile
          label={t('banquet.page.overdue')}
          value={data?.overdue.events}
          hint={data ? t('banquet.page.overdueHint', { amount: formatMoney(data.overdue.amount, data.currency) }) : t('common.loading')}
          icon="alertTriangle"
          tone={data?.overdue.events ? 'danger' : 'neutral'}
        />
        <SummaryTile
          label={t('banquet.page.nextWeek')}
          value={data?.upcoming.events}
          hint={data ? t('banquet.page.nextWeekHint', { pax: data.upcoming.pax.toLocaleString(getIntlLocale()), ready: data.invoiceReady }) : t('common.loading')}
          icon="users"
        />
      </section>
      {summary.isError && <p className="text-sm text-sec-strong">{t('banquet.page.summaryFailed', { message: summary.error.message })}</p>}
      <TabNav
        label={t('banquet.page.tabs')}
        tabs={[
          { to: '/etkinlikler', label: t('banquet.page.files'), icon: 'list', end: true },
          { to: '/etkinlikler/takvim', label: t('banquet.page.calendar'), icon: 'calendar' },
          { to: '/etkinlikler/menuler', label: t('banquet.page.menus'), icon: 'utensils' },
          { to: '/etkinlikler/malzeme', label: t('banquet.page.needs'), icon: 'package' },
          { to: '/etkinlikler/mutfak-plani', label: t('banquet.page.production'), icon: 'clock' },
          { to: '/etkinlikler/tanimlar', label: t('banquet.page.setup'), icon: 'settings' },
        ]}
      />
      <Outlet context={{ isLive }} />
    </div>
  );
}
