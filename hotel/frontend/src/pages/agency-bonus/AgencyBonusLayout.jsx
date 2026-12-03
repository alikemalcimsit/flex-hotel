import { Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { agencyBonusKeys, useAgencyBonusLive } from '../../lib/agencyBonus.js';
import { api } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

const OFFLINE_REFRESH_MS = 60_000;

/**
 * Acente primleri sayfasının kabuğu (modül 35): başlık, özet kutuları (sürmekte
 * olan / gerisinde kalan kural, dönemi bitip hak edişi bekleyen, onay bekleyen,
 * onaylı ödenmemiş, bu yıl ödenen) ve sekmeler (hedef durumu, hak ediş raporu).
 * Kural açmak `agency_bonus.manage` ister.
 */
export function AgencyBonusLayout() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const { isLive } = useAgencyBonusLive();
  const summary = useQuery({
    queryKey: agencyBonusKeys.summary,
    queryFn: () => api('/agency-bonus/summary'),
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
  });
  const data = summary.data;
  const money = (value) => (data ? formatMoney(value, data.currency) : '—');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('agencyBonus.layout.title')}
        description={t('agencyBonus.layout.description')}
        actions={
          can(PERMISSIONS.AGENCY_BONUS_MANAGE) && (
            <Button icon="plus" onClick={() => navigate('/acente-primleri/yeni')}>
              {t('agencyBonus.layout.newRule')}
            </Button>
          )
        }
      />
      <section aria-label={t('agencyBonus.layout.summary')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryTile label={t('agencyBonus.layout.running')} value={data?.rules.running} hint={data ? t('agencyBonus.layout.upcoming', { count: data.rules.upcoming }) : t('agencyBonus.layout.loading')} icon="chart" />
        <SummaryTile
          label={t('agencyBonus.layout.behind')}
          value={data?.rules.behind}
          hint={t('agencyBonus.layout.behindHint')}
          icon="alertTriangle"
          tone={data?.rules.behind ? 'warning' : 'neutral'}
        />
        <SummaryTile
          label={t('agencyBonus.layout.awaiting')}
          value={data ? data.rules.awaitingSettlement : undefined}
          hint={data ? t('agencyBonus.layout.awaitingHint', { count: data.bonuses.pending.count, amount: money(data.bonuses.pending.amount) }) : t('agencyBonus.layout.loading')}
          icon="clipboard"
          tone={data?.rules.awaitingSettlement ? 'warning' : 'neutral'}
        />
        <SummaryTile
          label={t('agencyBonus.layout.payable')}
          value={data?.bonuses.approvedUnpaid.count}
          hint={data ? t('agencyBonus.layout.payableHint', { amount: money(data.bonuses.approvedUnpaid.amount), paid: money(data.bonuses.paidThisYear.amount) }) : t('agencyBonus.layout.loading')}
          icon="wallet"
        />
      </section>
      {summary.isError && <p className="text-sm text-sec-strong">{t('agencyBonus.layout.summaryFailed', { message: summary.error.message })}</p>}
      <TabNav
        label={t('agencyBonus.layout.tabs')}
        tabs={[
          { to: '/acente-primleri', label: t('agencyBonus.layout.tabTargets'), icon: 'chart', end: true },
          { to: '/acente-primleri/hak-edis', label: t('agencyBonus.layout.tabSettlements'), icon: 'fileText' },
        ]}
      />
      <Outlet context={{ isLive }} />
    </div>
  );
}
