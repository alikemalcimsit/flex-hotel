import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, EmptyState, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Switch } from '../../components/Switch.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDuration } from '../../lib/activity.js';
import { api } from '../../lib/api.js';
import { actorKeys, formatCount } from '../../lib/actors.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { ACTORS_CHANNEL, MANUAL_TASKS_CHANNEL } from '../../lib/socket.js';
import { formatDateTime, formatElapsed } from '../../lib/timeFormat.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { useNow } from '../../lib/useNow.js';
import { ChainLink, LevelBadge, QueryError, goBack } from '../activity/shared.jsx';
import { HealthBadge, TypeBadge } from './actorParts.jsx';
import { AgentUsageCard } from './AgentUsageCard.jsx';
import { DisableActorDialog, useActorToggle } from './ToggleActorDialog.jsx';

const STATS_REFRESH_MS = 60_000;
const CLOCK_TICK_MS = 60_000;
const TASKS_MIN_REFRESH_MS = 10_000;

/** Arka plan sırası taşınca ne olur (`actors.detail.overflow.*`). */
const OVERFLOW_KINDS = Object.freeze(['fallback', 'skip']);

/**
 * Aktör detayı (modül 12): açıklama, bu oteldeki durum, "kapatırsam ne
 * olur", dinlediği / yayınladığı olaylar (kim yayınlıyor, kim dinliyor),
 * onay gerektiren işler, yeniden deneme politikası, son işler; LLM ajanıysa
 * model ve kullanım kartı.
 */
export function ActorDetailPage() {
  const t = useT();
  const { name } = useParams();
  const navigate = useNavigate();
  const can = useCan();
  const canManage = can(PERMISSIONS.ACTORS_MANAGE);
  const canActivity = can(PERMISSIONS.ACTIVITY_VIEW);
  const { timeZone } = useHotelToday();
  const now = useNow(CLOCK_TICK_MS);
  const [disabling, setDisabling] = useState(false);
  const toggle = useActorToggle();

  useLiveChannel(ACTORS_CHANNEL, { queryKeys: [actorKeys.detail(name)] });
  useLiveChannel(MANUAL_TASKS_CHANNEL, { queryKeys: [actorKeys.detail(name)], minIntervalMs: TASKS_MIN_REFRESH_MS });
  const query = useQuery({
    queryKey: actorKeys.detail(name),
    queryFn: () => api(`/actors/${encodeURIComponent(name)}`),
    refetchInterval: STATS_REFRESH_MS,
  });

  const back = (
    <Button variant="outline" size="sm" icon="arrowLeft" onClick={() => goBack(navigate, '/aktorler')}>
      {t('actors.common.back')}
    </Button>
  );

  if (query.isPending) return <Spinner label={t('actors.detail.loading')} className="py-16" />;
  if (query.isError) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={t('actors.detail.title')} actions={back} />
        <QueryError query={query} title={query.error?.code === 'NOT_FOUND' ? t('actors.detail.notFound') : t('actors.detail.loadFailed')} />
      </div>
    );
  }

  const actor = query.data;
  const onToggle = (next) => {
    if (next) toggle.mutate({ name: actor.name, enabled: true });
    else setDisabling(true);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={actor.title}
        description={actor.description}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {canManage ? (
              <Switch
                checked={actor.enabled}
                onChange={onToggle}
                busy={toggle.isPending}
                showLabel
                label={actor.enabled ? t('actors.common.on') : t('actors.common.off')}
              />
            ) : (
              <Badge tone={actor.enabled ? 'success' : 'danger'}>{actor.enabled ? t('actors.common.on') : t('actors.common.off')}</Badge>
            )}
            {back}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <TypeBadge type={actor.type} />
        <HealthBadge health={actor.health} />
        <span className="font-mono">{actor.name}</span>
        {actor.packageName && <span className="font-mono">· {actor.packageName}</span>}
      </div>

      {!actor.registered && (
        <Alert tone="info" title={t('actors.detail.notInstalledTitle')}>
          {actor.unavailableReason} {t('actors.detail.notInstalledBody')}
        </Alert>
      )}
      {!actor.enabled && (
        <Alert tone="warning" title={t('actors.detail.offTitle')}>
          {t('actors.detail.offBody', { module: actor.fallbackModule })}
          {actor.changedBy && (
            <>
              {' '}
              {t('actors.detail.offBy', { user: actor.changedByLabel ?? actor.changedBy, time: formatDateTime(actor.changedAt, timeZone) })}
              {actor.note ? `: “${actor.note}”` : '.'}
            </>
          )}
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          label={t('actors.detail.runs24h')}
          value={formatCount(actor.stats.runs)}
          hint={actor.stats.lastAt ? t('actors.common.lastRun', { elapsed: formatElapsed(actor.stats.lastAt, now) }) : t('actors.common.noRuns')}
        />
        <Tile
          label={t('actors.detail.warnErrors')}
          value={`${formatCount(actor.stats.warnings)} · ${formatCount(actor.stats.errors)}`}
          hint={t('actors.detail.last24h')}
          tone={actor.stats.errors > 0 ? 'danger' : actor.stats.warnings > 0 ? 'warning' : null}
        />
        <Tile
          label={t('actors.detail.openTasks')}
          value={formatCount(actor.openTasks)}
          hint={actor.oldestOpenTaskAt ? t('actors.detail.oldestTask', { elapsed: formatElapsed(actor.oldestOpenTaskAt, now) }) : t('actors.detail.noTasks')}
          tone={actor.openTasks > 0 ? 'warning' : null}
          to={actor.openTasks > 0 ? `/gorevler?aktor=${encodeURIComponent(actor.name)}` : null}
        />
        <Tile
          label={t('actors.detail.queue')}
          value={actor.backlog ? `${formatCount(actor.backlog.running)} · ${formatCount(actor.backlog.queued)}` : '—'}
          hint={actor.backlog ? t('actors.detail.queueHint') : t('actors.detail.inline')}
          tone={actor.backlog?.queued > 0 ? 'warning' : null}
        />
      </div>

      {actor.llm && <AgentUsageCard actorName={actor.name} llm={actor.llm} />}

      <Card title={t('actors.detail.ifOffTitle')}>
        <ul className="list-inside list-disc space-y-1.5 text-sm text-ink-soft">
          <li>
            {t('actors.detail.ifOffBefore')} <strong className="text-ink">“{actor.fallbackModule}”</strong> {t('actors.detail.ifOffAfter')}
          </li>
          {actor.type === 'agent' && <li>{t('actors.detail.ifOffAgent')}</li>}
          {actor.downstream.length > 0 ? (
            <li>
              {t('actors.detail.downstream')}{' '}
              {actor.downstream.map((other, index) => (
                <span key={other.name}>
                  {index > 0 && ', '}
                  <Link to={`/aktorler/${encodeURIComponent(other.name)}`} className="font-semibold text-ink hover:underline">
                    {other.title}
                  </Link>
                </span>
              ))}
              .
            </li>
          ) : (
            <li>{t('actors.detail.noDownstream')}</li>
          )}
          <li>{t('actors.detail.approvedRuns')}</li>
        </ul>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t('actors.detail.subscribes')} description={t('actors.detail.subscribesDescription')}>
          <EventList links={actor.subscribes} related={(link) => link.publishedBy} relatedLabel={t('actors.detail.publisher')} empty={t('actors.detail.noSubscribes')} />
        </Card>
        <Card title={t('actors.detail.publishes')} description={t('actors.detail.publishesDescription')}>
          <EventList links={actor.publishes} related={(link) => link.consumedBy} relatedLabel={t('actors.detail.consumer')} empty={t('actors.detail.noPublishes')} />
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t('actors.detail.approvals')} description={t('actors.detail.approvalsDescription')}>
          {actor.requiresApproval.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('actors.detail.noApprovals')}</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {actor.requiresApproval.map((action) => (
                <li key={action}>
                  <Badge tone="info">{action}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={t('actors.detail.retryTitle')}>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <Fact label={t('actors.detail.attempts')}>{t('actors.detail.attemptsValue', { count: actor.retry.attempts })}</Fact>
            <Fact label={t('actors.detail.backoff')}>{t('actors.detail.backoffValue', { duration: formatDuration(actor.retry.backoffMs) })}</Fact>
            <Fact label={t('actors.detail.otherwise')}>{t('actors.detail.otherwiseValue', { module: actor.fallbackModule })}</Fact>
            {actor.backgroundLimits ? (
              <Fact label={t('actors.detail.background')}>
                {t('actors.detail.backgroundValue', {
                  concurrent: actor.backgroundLimits.maxConcurrent,
                  queued: formatCount(actor.backgroundLimits.maxQueued),
                  overflow: OVERFLOW_KINDS.includes(actor.backgroundLimits.onOverflow)
                    ? t(`actors.detail.overflow.${actor.backgroundLimits.onOverflow}`)
                    : actor.backgroundLimits.onOverflow,
                })}
              </Fact>
            ) : (
              <Fact label={t('actors.detail.execution')}>{t('actors.detail.executionValue')}</Fact>
            )}
          </dl>
          <p className="mt-3 text-xs text-ink-muted">{t('actors.detail.businessErrors')}</p>
        </Card>
      </div>

      <Card
        title={t('actors.detail.recent')}
        actions={
          canActivity && (
            <Button variant="outline" size="sm" icon="zap" onClick={() => navigate(`/aktivite/akis?aktor=${encodeURIComponent(actor.name)}`)}>
              {t('actors.detail.viewFeed')}
            </Button>
          )
        }
      >
        {actor.recent.length === 0 ? (
          <EmptyState icon="clock" title={t('actors.common.noRuns')} description={t('actors.detail.recentEmpty')} />
        ) : (
          <ol className="divide-y divide-line">
            {actor.recent.map((row) => (
              <li key={row.id} className="grid grid-cols-1 gap-x-4 gap-y-1 py-2.5 text-sm sm:grid-cols-[9rem_6.5rem_minmax(0,1fr)_5rem_5rem] sm:items-center">
                <time dateTime={row.createdAt} className="text-xs tabular-nums text-ink-muted">
                  {formatDateTime(row.createdAt, timeZone)}
                </time>
                <span>
                  <LevelBadge level={row.level} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-ink-soft" title={row.message}>
                    {row.message}
                  </span>
                  {row.eventName && (
                    <span className="block truncate text-xs text-ink-muted" title={row.eventName}>
                      {row.eventLabel}
                    </span>
                  )}
                </span>
                <span className="font-mono text-xs text-ink-muted sm:text-right">{row.durationMs !== null ? formatDuration(row.durationMs) : ''}</span>
                <span className="sm:text-right">{canActivity && <ChainLink correlationId={row.correlationId} compact />}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {disabling && <DisableActorDialog actor={actor} downstream={actor.downstream} onClose={() => setDisabling(false)} />}
    </div>
  );
}

/**
 * @param {{
 *   links: Array<{ event: string, label: string }>,
 *   related: (link: any) => Array<{ name: string, title: string }>,
 *   relatedLabel: string,
 *   empty: string,
 * }} props
 */
function EventList({ links, related, relatedLabel, empty }) {
  if (links.length === 0) return <p className="text-sm text-ink-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {links.map((link) => {
        const others = related(link);
        return (
          <li key={link.event} className="py-2.5">
            <p className="text-sm font-semibold text-ink">{link.label}</p>
            <p className="font-mono text-[0.7rem] text-ink-muted">{link.event}</p>
            {others.length > 0 && (
              <p className="mt-1 text-xs text-ink-soft">
                {relatedLabel}:{' '}
                {others.map((other, index) => (
                  <span key={other.name}>
                    {index > 0 && ', '}
                    <Link to={`/aktorler/${encodeURIComponent(other.name)}`} className="hover:underline">
                      {other.title}
                    </Link>
                  </span>
                ))}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** @param {{ label: string, value: string, hint: string, tone?: 'danger' | 'warning' | null, to?: string | null }} props */
function Tile({ label, value, hint, tone = null, to = null }) {
  const color = tone === 'danger' ? 'text-sec-strong' : tone === 'warning' ? 'text-warning-ink' : 'text-ink';
  const body = (
    <>
      <p className="text-xs font-semibold text-ink-muted">{label}</p>
      <p className={`mt-1 text-lg font-bold tabular-nums ${color}`}>{value}</p>
      <p className="text-xs text-ink-muted">{hint}</p>
    </>
  );
  const className = 'block rounded-card bg-surface px-4 py-3 shadow-card';
  return to ? (
    <Link to={to} className={`${className} hover:bg-black/[0.02]`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

/** @param {{ label: string, children: React.ReactNode }} props */
function Fact({ label, children }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-ink-muted">{label}</dt>
      <dd className="mt-0.5 text-ink">{children}</dd>
    </div>
  );
}
