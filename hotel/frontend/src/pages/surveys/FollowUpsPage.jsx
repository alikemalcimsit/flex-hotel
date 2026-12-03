import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SURVEY_FOLLOW_UP_STATUS_TONES, npsCategory } from '@hotelos/hotel-contracts';
import { Badge, Checkbox } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { surveyKeys } from '../../lib/surveys.js';
import { ScoreBadges } from './SurveyResponsesPage.jsx';

const PAGE_SIZE = 25;
const VIEWS = [
  { value: 'ACTIVE', key: 'surveys.followUps.viewOpen' },
  { value: 'RESOLVED', key: 'surveys.followUps.viewResolved' },
  { value: 'ALL', key: 'surveys.followUps.viewAll' },
];

/**
 * Düşük puan takipleri (modül 55): açıklar hedef süreye göre (geciken önce, işaretli), kapananlar son kapanan önce;
 * "benimkiler" süzgeci. Satır takibin sayfasını açar.
 */
export function FollowUpsPage() {
  const t = useT();
  const [view, setView] = useState('ACTIVE');
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [view, mine]);
  const filters = { view, mine: mine ? 'true' : undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: surveyKeys.followUps(filters), queryFn: () => api(withQuery('/surveys/follow-ups', filters)), placeholderData: keepPreviousData });
  const counts = list.data?.counts;

  const columns = [
    {
      key: 'guest',
      header: t('surveys.followUps.colGuest'),
      render: (row) => (
        <Link to={`/anketler/takip/${row.id}`} className="block hover:underline">
          <span className="block font-semibold text-ink">{row.reservation.guestName}</span>
          <span className="block text-xs text-ink-muted">
            {row.reservation.confirmationCode}
            {row.reservation.roomNumber ? ` · ${row.reservation.roomNumber}` : ''} · {t(`surveys.kind.${row.kind}`)}
          </span>
        </Link>
      ),
    },
    { key: 'score', header: t('surveys.followUps.colScore'), render: (row) => <ScoreBadges row={{ ...row.response, lowScore: false, npsCategory: npsCategory(row.response.npsScore) }} /> },
    { key: 'comment', header: t('surveys.followUps.colComment'), render: (row) => (row.response.comment ? <span className="block max-w-sm text-sm text-ink-soft line-clamp-2">{row.response.comment}</span> : <span className="text-ink-muted">—</span>) },
    {
      key: 'status',
      header: t('surveys.followUps.colStatus'),
      render: (row) => (
        <span className="flex flex-col items-start gap-1">
          <Badge tone={SURVEY_FOLLOW_UP_STATUS_TONES[row.status]}>{t(`surveys.followUpStatus.${row.status}`)}</Badge>
          <span className="text-xs text-ink-muted">{row.assignedTo ?? t('surveys.followUps.unassigned')}</span>
          {row.status === 'RESOLVED' && row.outcome && <span className="text-xs text-ink-muted">{t(`surveys.outcome.${row.outcome}`)}</span>}
        </span>
      ),
    },
    {
      key: 'due',
      header: view === 'RESOLVED' ? t('surveys.followUps.colResolved') : t('surveys.followUps.colDue'),
      className: 'whitespace-nowrap',
      render: (row) =>
        view === 'RESOLVED' || row.status === 'RESOLVED' ? (
          formatDateTime(row.resolvedAt)
        ) : (
          <span className="flex flex-col items-start gap-1">
            <span className="tabular-nums">{formatDateTime(row.dueAt)}</span>
            {row.overdue && <Badge tone="danger">{t('surveys.followUps.overdue')}</Badge>}
          </span>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {counts && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SummaryTile label={t('surveys.followUps.tileOpen')} value={counts.open} hint={t('surveys.followUps.tileOpenHint')} icon="alertCircle" tone={counts.open ? 'warning' : 'neutral'} />
          <SummaryTile label={t('surveys.followUps.tileInProgress')} value={counts.inProgress} hint={t('surveys.followUps.tileInProgressHint')} icon="users" />
          <SummaryTile label={t('surveys.followUps.tileOverdue')} value={counts.overdue} hint={t('surveys.followUps.tileOverdueHint')} icon="clock" tone={counts.overdue ? 'danger' : 'neutral'} />
        </div>
      )}
      <Toolbar>
        <ChoiceChips label={t('surveys.followUps.view')} options={VIEWS.map((option) => ({ value: option.value, label: t(option.key) }))} value={view} onChange={(value) => value && setView(value)} />
        <Checkbox name="followup-mine" label={t('surveys.followUps.mine')} checked={mine} onChange={(event) => setMine(event.target.checked)} />
      </Toolbar>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={view === 'ACTIVE' ? t('surveys.followUps.emptyOpen') : t('surveys.followUps.empty')}
        emptyHint={view === 'ACTIVE' ? t('surveys.followUps.emptyOpenHint') : undefined}
      />
    </div>
  );
}
