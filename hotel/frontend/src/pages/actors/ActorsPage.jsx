import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, EmptyState, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Switch } from '../../components/Switch.jsx';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { actorKeys, formatCount, formatUsd } from '../../lib/actors.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { ACTORS_CHANNEL, MANUAL_TASKS_CHANNEL } from '../../lib/socket.js';
import { formatElapsed } from '../../lib/timeFormat.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { useNow } from '../../lib/useNow.js';
import { QueryError } from '../activity/shared.jsx';
import { BudgetBar, HealthBadge, TypeBadge } from './actorParts.jsx';
import { DisableActorDialog, useActorToggle } from './ToggleActorDialog.jsx';

/** Son 24 saat sayaçları ve "son iş" zamanla eskir; bağlantı olsa da dakikada bir tazelenir. */
const STATS_REFRESH_MS = 60_000;
const CLOCK_TICK_MS = 60_000;
/** Görev sayıları her görev haberinde değil, en fazla bu aralıkla tazelenir. */
const TASKS_MIN_REFRESH_MS = 10_000;

/**
 * Aktör paneli (modül 12): her aktör tek satırda — ne olduğu, bu otelde açık
 * mı, son 24 saatte ne yaptı, personele iş düşürüyor mu. Yönetici anahtarla
 * açar / kapatır (kapatma neyin duracağını söyleyip gerekçe sorar). LLM
 * ajanlarının bugünkü harcaması üstte, bütçeyle birlikte.
 */
export function ActorsPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.ACTORS_MANAGE);
  const now = useNow(CLOCK_TICK_MS);
  const [disabling, setDisabling] = useState(null);
  const toggle = useActorToggle();

  useLiveChannel(ACTORS_CHANNEL, { queryKeys: [actorKeys.all] });
  useLiveChannel(MANUAL_TASKS_CHANNEL, { queryKeys: [actorKeys.list], minIntervalMs: TASKS_MIN_REFRESH_MS });
  const query = useQuery({ queryKey: actorKeys.list, queryFn: () => api('/actors'), refetchInterval: STATS_REFRESH_MS });

  const onToggle = (actor) => (next) => {
    if (next) toggle.mutate({ name: actor.name, enabled: true });
    else setDisabling(actor);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('actors.list.title')}
        description={t('actors.list.description')}
      />

      {query.isPending && <Spinner label={t('actors.list.loading')} className="py-16" />}
      {query.isError && <QueryError query={query} title={t('actors.list.loadFailed')} />}

      {query.data && (
        <>
          <LlmSummary data={query.data} />
          <Card
            title={t('actors.list.title')}
            description={t('actors.list.cardDescription', { hours: query.data.windowHours })}
          >
            {query.data.items.length === 0 ? (
              <EmptyState icon="server" title={t('actors.list.emptyTitle')} description={t('actors.list.emptyDescription')} />
            ) : (
              <div className="-mx-2 overflow-x-auto">
                <table className="w-full min-w-[56rem] text-sm">
                  <thead className="text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                    <tr>
                      <th scope="col" className="px-2 py-2 font-bold">{t('actors.list.actor')}</th>
                      <th scope="col" className="px-2 py-2 font-bold">{t('actors.list.type')}</th>
                      <th scope="col" className="px-2 py-2 font-bold">{t('actors.list.package')}</th>
                      <th scope="col" className="px-2 py-2 font-bold">{t('actors.list.status')}</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">{t('actors.list.counts')}</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">{t('actors.list.openTasks')}</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">{t('actors.list.toggle')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.map((actor) => (
                      <tr key={actor.name} className="border-t border-line align-top">
                        <td className="max-w-[22rem] px-2 py-3">
                          <Link to={`/aktorler/${encodeURIComponent(actor.name)}`} className="font-bold text-ink hover:underline">
                            {actor.title}
                          </Link>
                          <p className="font-mono text-[0.7rem] text-ink-muted">{actor.name}</p>
                          <p className="mt-1 line-clamp-2 text-xs text-ink-soft">{actor.description}</p>
                        </td>
                        <td className="px-2 py-3">
                          <TypeBadge type={actor.type} />
                        </td>
                        <td className="px-2 py-3 font-mono text-xs text-ink-soft">{actor.packageName ?? '—'}</td>
                        <td className="px-2 py-3">
                          <HealthBadge health={actor.health} />
                          <p className="mt-1 text-xs text-ink-muted">
                            {actor.stats.lastAt ? t('actors.common.lastRun', { elapsed: formatElapsed(actor.stats.lastAt, now) }) : t('actors.common.noRuns')}
                          </p>
                          {!actor.enabled && actor.changedBy && (
                            <p className="text-xs text-ink-muted" title={actor.note ?? undefined}>
                              {actor.note
                                ? t('actors.list.disabledByNote', { user: actor.changedByLabel ?? actor.changedBy, note: actor.note })
                                : t('actors.list.disabledBy', { user: actor.changedByLabel ?? actor.changedBy })}
                            </p>
                          )}
                          {actor.unavailableReason && <p className="text-xs text-ink-muted">{actor.unavailableReason}</p>}
                          {actor.backlog && actor.backlog.queued > 0 && (
                            <p className="text-xs font-semibold text-warning-ink">{t('actors.list.queued', { count: formatCount(actor.backlog.queued) })}</p>
                          )}
                        </td>
                        <td className="px-2 py-3 text-right tabular-nums">
                          {formatCount(actor.stats.runs)} ·{' '}
                          <span className={actor.stats.warnings > 0 ? 'font-semibold text-warning-ink' : ''}>{formatCount(actor.stats.warnings)}</span> ·{' '}
                          <span className={actor.stats.errors > 0 ? 'font-semibold text-sec-strong' : ''}>{formatCount(actor.stats.errors)}</span>
                        </td>
                        <td className="px-2 py-3 text-right tabular-nums">
                          {actor.openTasks > 0 ? (
                            <Link to={`/gorevler?aktor=${encodeURIComponent(actor.name)}`} className="font-semibold text-ink underline-offset-2 hover:underline">
                              {formatCount(actor.openTasks)}
                            </Link>
                          ) : (
                            <span className="text-ink-muted">0</span>
                          )}
                        </td>
                        <td className="px-2 py-3 text-right">
                          {canManage ? (
                            <Switch
                              checked={actor.enabled}
                              onChange={onToggle(actor)}
                              busy={toggle.isPending && toggle.variables?.name === actor.name}
                              label={t(actor.enabled ? 'actors.list.switchOn' : 'actors.list.switchOff', { actor: actor.title })}
                            />
                          ) : (
                            <Badge tone={actor.enabled ? 'success' : 'danger'}>{actor.enabled ? t('actors.common.on') : t('actors.common.off')}</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {disabling && <DisableActorDialog actor={disabling} onClose={() => setDisabling(null)} />}
    </div>
  );
}

/**
 * LLM ajanları: otelin bugünkü AI harcaması, bütçesi ve ajan başına pay.
 * @param {{ data: { llm: any, items: any[] } }} props
 */
function LlmSummary({ data }) {
  const t = useT();
  const navigate = useNavigate();
  const canSeeSettings = useCan()(PERMISSIONS.SETTINGS_VIEW);
  const agents = data.items.filter((actor) => actor.type === 'agent');
  if (agents.length === 0) return null;
  const { llm } = data;
  return (
    <Card
      title={t('actors.list.llmTitle')}
      description={t('actors.list.llmDescription')}
      actions={
        canSeeSettings && (
          <Button variant="outline" size="sm" icon="settings" onClick={() => navigate('/ayarlar/ai')}>
            {t('actors.list.aiSettings')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {!llm.keyConfigured && (
          <Alert tone="info" title={t('actors.list.noKeyTitle')}>
            {t('actors.list.noKeyBody')}
          </Alert>
        )}
        {llm.keyConfigured && !llm.aiEnabled && (
          <Alert tone="info">{t('actors.list.aiOff')}</Alert>
        )}
        <BudgetBar spent={llm.spentUsd} budget={llm.budgetUsd} label={t('actors.common.budgetLabel')} />
        <ul className="grid gap-3 sm:grid-cols-2">
          {agents.map((agent) => (
            <li key={agent.name} className="flex items-center justify-between gap-3 rounded-control border border-line px-4 py-3">
              <div>
                <Link to={`/aktorler/${encodeURIComponent(agent.name)}`} className="text-sm font-bold text-ink hover:underline">
                  {agent.title}
                </Link>
                <p className="text-xs text-ink-muted">{agent.enabled ? t('actors.common.on') : t('actors.common.off')}</p>
              </div>
              <span className="text-sm font-bold tabular-nums text-ink">{formatUsd(agent.costTodayUsd)}</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
