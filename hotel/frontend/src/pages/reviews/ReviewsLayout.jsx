import { Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { reviewKeys, useReviewsLive } from '../../lib/reviews.js';

const SUMMARY_PARAMS = Object.freeze({ page: 1, pageSize: 1 });

/**
 * Misafir yorumları kabuğu (modül 54): liste ve trend. `reviews.view` ile görünür; yazma düğmeleri (`reviews.reply`,
 * `reviews.manage`) sayfalarda gizlenir. AI etiketi bekleyen yorum varsa her sekmede bilgi şeridi.
 */
export function ReviewsLayout() {
  const t = useT();
  useReviewsLive();
  const summary = useQuery({ queryKey: reviewKeys.list(SUMMARY_PARAMS), queryFn: () => api(withQuery('/reviews', SUMMARY_PARAMS)) });
  const pending = summary.data?.summary?.pendingAnalysis ?? 0;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('reviews.layout.title')}
        description={t('reviews.layout.description')}
      />
      {pending > 0 && (
        <Alert tone="info">
          {t('reviews.layout.pending', { count: pending })}
        </Alert>
      )}
      <TabNav
        label={t('reviews.layout.tabs')}
        tabs={[
          { to: '/yorumlar/liste', label: t('reviews.layout.tabList'), icon: 'message' },
          { to: '/yorumlar/trend', label: t('reviews.layout.tabTrend'), icon: 'chart' },
        ]}
      />
      <Outlet />
    </div>
  );
}
