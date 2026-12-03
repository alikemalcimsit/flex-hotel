import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { REVIEW_SOURCES } from '@hotelos/hotel-contracts';
import { Badge, Card, Icon, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { REVIEWS_BASE_PATH, anomalyText, negativeShare, reviewKeys, sortTopicsByNegative } from '../../lib/reviews.js';
import { WeeklyCountChart, WeeklySentimentChart } from './TrendCharts.jsx';

const WEEK_VALUES = ['8', '12', '26', '52'];
const TH = 'px-3 py-2 font-semibold';

/** @param {Record<string, string>} params */
const listLink = (params) => withQuery(`${REVIEWS_BASE_PATH}/liste`, params);

/**
 * Yorum trendi (modül 54): hafta sayısı ve kaynak; haftalık yorum + ortalama puan, haftalık duygu, konu tablosu (olumsuz paya
 * göre; tıklayınca listeye süzgeçle), departman tablosu, son anomaliler.
 */
export function TrendsPage() {
  const t = useT();
  const weekOptions = WEEK_VALUES.map((value) => ({ value, label: t('reviews.trend.weeks', { count: value }) }));
  const sourceOptions = [{ value: '', label: t('reviews.trend.allSources') }, ...REVIEW_SOURCES.map((value) => ({ value, label: t(`reviews.source.${value}`) }))];
  const [weeks, setWeeks] = useState('12');
  const [source, setSource] = useState('');
  const params = { weeks: Number(weeks), source: source || undefined };
  const query = useQuery({ queryKey: reviewKeys.trends(params), queryFn: () => api(withQuery('/reviews/trends', params)), placeholderData: keepPreviousData });
  const data = query.data;
  const empty = data && data.weeks.every((row) => row.count === 0);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <ChoiceChips label={t('reviews.trend.period')} options={weekOptions} value={weeks} onChange={(value) => value && setWeeks(value)} required />
        <Select label={t('reviews.trend.source')} name="reviews-trend-source" options={sourceOptions} value={source} onChange={(event) => setSource(event.target.value)} className="w-full sm:w-48" />
        {data && <span className="pb-2 text-xs text-ink-muted">{formatDate(data.from)} – {formatDate(data.to)}</span>}
      </div>
      {query.isPending || query.isError ? (
        <QueryFallback query={query} errorTitle={t('reviews.trend.loadFailed')} />
      ) : (
        <>
          <AnomalyList anomalies={data.anomalies} />
          {empty ? (
            <p className="rounded-card border border-line bg-surface p-6 text-sm text-ink-muted">{t('reviews.trend.empty')}</p>
          ) : (
            <div className="grid gap-5 xl:grid-cols-2">
              <Card title={t('reviews.trend.countTitle')} description={t('reviews.trend.countDescription')}>
                <WeeklyCountChart weeks={data.weeks} />
              </Card>
              <Card title={t('reviews.trend.sentimentTitle')} description={t('reviews.trend.sentimentDescription')}>
                <WeeklySentimentChart weeks={data.weeks} />
              </Card>
              <TopicTable topics={data.topics} />
              <DepartmentTable departments={data.departments} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** @param {{ topics: any[] }} props */
function TopicTable({ topics }) {
  const t = useT();
  return (
    <Card title={t('reviews.trend.topicsTitle')} description={t('reviews.trend.topicsDescription')}>
      {topics.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('reviews.trend.noTagged')}</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs uppercase tracking-wide text-ink-muted">
            <tr className="text-right">
              <th scope="col" className={`${TH} text-left`}>{t('reviews.trend.colTopic')}</th>
              <th scope="col" className={TH}>{t('reviews.trend.colNegative')}</th>
              <th scope="col" className={TH}>{t('reviews.trend.colPositive')}</th>
              <th scope="col" className={TH}>{t('reviews.trend.colTotal')}</th>
            </tr>
          </thead>
          <tbody>
            {sortTopicsByNegative(topics).map((row) => (
              <tr key={row.topic} className="border-t border-line text-right tabular-nums">
                <th scope="row" className="px-3 py-2 text-left font-semibold">
                  <Link to={listLink({ topic: row.topic, sentiment: row.negative ? 'NEGATIVE' : '' })} className="hover:underline">
                    {t(`reviews.topic.${row.topic}`, row.label)}
                  </Link>
                </th>
                <td className="px-3 py-2">
                  {row.negative ? <Badge tone="danger">{t('reviews.trend.negativeShare', { count: row.negative, pct: negativeShare(row) })}</Badge> : <span className="text-ink-muted">0</span>}
                </td>
                <td className="px-3 py-2">{row.positive}</td>
                <td className="px-3 py-2">
                  <Link to={listLink({ topic: row.topic })} className="hover:underline">
                    {row.count}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/** @param {{ departments: Array<{ department: string, count: number, negative: number }> }} props */
function DepartmentTable({ departments }) {
  const t = useT();
  return (
    <Card title={t('reviews.trend.departmentsTitle')} description={t('reviews.trend.departmentsDescription')}>
      {departments.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('reviews.trend.noTagged')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {departments.map((row) => (
            <li key={row.department} className="flex items-center gap-3 text-sm">
              <Link to={listLink({ department: row.department })} className="w-32 shrink-0 font-semibold text-ink hover:underline">
                {t(`reviews.department.${row.department}`, row.department)}
              </Link>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted">
                <span className="block h-full bg-danger" style={{ width: `${row.count ? (row.negative / row.count) * 100 : 0}%` }} />
              </span>
              <span className="w-24 text-right text-xs tabular-nums text-ink-muted">
                {t('reviews.trend.negativeOf', { negative: row.negative, count: row.count })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** @param {{ anomalies: any[] }} props */
function AnomalyList({ anomalies }) {
  const t = useT();
  if (!anomalies.length) return null;
  return (
    <Card title={t('reviews.trend.anomaliesTitle')} description={t('reviews.trend.anomaliesDescription')}>
      <ul className="flex flex-col divide-y divide-line">
        {anomalies.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <Link to={listLink({ topic: row.topic })} className="inline-flex items-center gap-2 font-semibold text-ink hover:underline">
              <Icon name="alertTriangle" className="size-4 text-warning-ink" />
              {anomalyText(row)}
            </Link>
            <span className="text-xs text-ink-muted">
              {t('reviews.trend.week', { date: formatDate(row.weekStart), time: formatDateTime(row.createdAt) })}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
