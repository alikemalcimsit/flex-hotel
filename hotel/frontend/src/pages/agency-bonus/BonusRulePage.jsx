import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatBonusPeriod } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Icon } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { PHASE_TONES, RULE_STATUS_TONES, SETTLEMENT_STATUS_TONES, agencyBonusKeys, formatQuantity, formatScore, monthLabel, useAgencyBonusLive, useBonusRule } from '../../lib/agencyBonus.js';
import { describeTiers } from '../../lib/agencyBonusForm.js';
import { useChannelTime } from '../../lib/channelManager.js';
import { apiPost } from '../../lib/api.js';
import { formatMoney, formatPercent } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ReasonDialog } from './BonusDialogs.jsx';
import { Figure, PaceBadge, TargetBar, TierLadder } from './BonusProgress.jsx';

/**
 * Prim kuralı ekranı (modül 35): kural, **canlı** hedef durumu (gerçekleşen,
 * eldeki, tahmin, zamana göre durum, sonraki kademe), şu ana kadarki ve
 * tahmini prim (dilim dökümüyle), kademe merdiveni, aylık üretim ve durum
 * eylemleri (yürürlüğe al, iptal, sil, hak edişi hesapla).
 */
export function BonusRulePage() {
  const t = useT();
  const { ruleId } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useBonusRule(ruleId);
  const timeOf = useChannelTime();
  useAgencyBonusLive();
  const [dialog, setDialog] = useState(null);

  const action = useMutation({
    mutationFn: ({ kind, body }) => apiPost(`/agency-bonus/rules/${ruleId}/${kind}`, body),
    onSuccess: (result, { kind }) => {
      setDialog(null);
      queryClient.invalidateQueries({ queryKey: agencyBonusKeys.all });
      if (kind === 'delete') {
        toastSuccess(t('agencyBonus.rule.deleted'));
        navigate('/acente-primleri');
        return;
      }
      if (kind === 'settle') {
        toastSuccess(t('agencyBonus.rule.settled'));
        navigate(`/acente-primleri/hak-edis/${result.id}`);
        return;
      }
      toastSuccess(kind === 'activate' ? t('agencyBonus.rule.activated') : t('agencyBonus.rule.cancelled'));
      queryClient.setQueryData(agencyBonusKeys.rule(ruleId), result);
    },
    onError: (error) => {
      toastError(error.code === 'STALE_WRITE' ? t('agencyBonus.rule.stale') : error.message);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: agencyBonusKeys.all });
    },
  });

  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink />
        <QueryFallback query={query} errorTitle={t('agencyBonus.rule.loadFailed')} />
      </div>
    );
  }

  const rule = query.data;
  const { live } = rule;
  const currency = rule.currency;
  const canManage = can(PERMISSIONS.AGENCY_BONUS_MANAGE);
  const busy = action.isPending;
  const locked = Boolean(rule.bonus && rule.bonus.status !== 'DRAFT');
  const ended = live.phase === 'ENDED';
  const run = (kind, body = {}) => action.mutate({ kind, body });
  const version = { expectedUpdatedAt: rule.updatedAt };
  const tierText = describeTiers(rule, currency);
  const quantity = (value) => formatQuantity(rule.metric, value, currency);

  const actions = canManage && (
    <div className="flex flex-wrap gap-2">
      {rule.status !== 'CANCELLED' && !locked && (
        <Button type="button" variant="outline" icon="pencil" onClick={() => navigate(`/acente-primleri/kural/${rule.id}/duzenle`)} disabled={busy}>
          {t('agencyBonus.rule.edit')}
        </Button>
      )}
      {rule.status === 'DRAFT' && (
        <>
          <Button type="button" icon="check" onClick={() => run('activate', version)} disabled={busy}>
            {t('agencyBonus.rule.activate')}
          </Button>
          <Button type="button" variant="ghost" icon="trash" onClick={() => setDialog('delete')} disabled={busy}>
            {t('agencyBonus.rule.delete')}
          </Button>
        </>
      )}
      {rule.status === 'ACTIVE' && ended && !locked && (
        <Button type="button" icon="refresh" onClick={() => run('settle')} disabled={busy}>
          {rule.bonus ? t('agencyBonus.rule.resettle') : t('agencyBonus.rule.settle')}
        </Button>
      )}
      {rule.status === 'ACTIVE' && !locked && (
        <Button type="button" variant="dangerSoft" icon="close" onClick={() => setDialog('cancel')} disabled={busy}>
          {t('agencyBonus.rule.cancel')}
        </Button>
      )}
    </div>
  );

  const maxMonth = Math.max(1, ...live.months.map((month) => month.nights + month.onBooksNights));

  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <PageHeader
        title={rule.name}
        description={
          <>
            <Link to={`/acenteler/${rule.agency.id}/prim`} className="font-semibold hover:underline">
              {rule.agency.name} ({rule.agency.code})
            </Link>
            {` · ${formatBonusPeriod(rule.startDate, rule.endDate)} · ${t(`agencyBonus.metric.${rule.metric}`)}`}
          </>
        }
        actions={actions}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={RULE_STATUS_TONES[rule.status]}>{t(`agencyBonus.ruleStatus.${rule.status}`)}</Badge>
        {rule.status !== 'CANCELLED' && <Badge tone={PHASE_TONES[live.phase]}>{t(`agencyBonus.phase.${live.phase}`)}</Badge>}
        {live.phase === 'RUNNING' && <PaceBadge pace={live.pace.pace} />}
        {rule.bonus && (
          <Link to={`/acente-primleri/hak-edis/${rule.bonus.id}`}>
            <Badge tone={SETTLEMENT_STATUS_TONES[rule.bonus.status]}>
              {t('agencyBonus.rule.settlementBadge', { status: t(`agencyBonus.status.${rule.bonus.status}`), amount: formatMoney(rule.bonus.amount, currency) })}
            </Badge>
          </Link>
        )}
      </div>

      {rule.status === 'DRAFT' && (
        <Alert tone="warning" title={t('agencyBonus.rule.draftTitle')}>
          {t('agencyBonus.rule.draftBody')}
        </Alert>
      )}
      {rule.status === 'CANCELLED' && (
        <Alert tone="warning" title={t('agencyBonus.rule.cancelledTitle')}>
          {rule.cancelledBy} · {timeOf(rule.cancelledAt)} — {rule.cancelReason}
        </Alert>
      )}
      {rule.status === 'ACTIVE' && ended && !rule.bonus && (
        <Alert tone="info" title={t('agencyBonus.rule.endedTitle')}>
          {canManage ? t('agencyBonus.rule.endedBodyManage') : t('agencyBonus.rule.endedBody')}
        </Alert>
      )}
      {locked && (
        <Alert tone="info" title={t('agencyBonus.rule.lockedTitle')}>
          {t('agencyBonus.rule.lockedBody')}
        </Alert>
      )}

      <Card>
        <section aria-label={t('agencyBonus.rule.targetStatus')} className="flex flex-col gap-4 p-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-bold text-ink">{t('agencyBonus.rule.targetStatus')}</h2>
            <span className="text-xs text-ink-muted">{t('agencyBonus.rule.businessDay', { date: live.businessDate })}</span>
          </div>
          <TargetBar
            scorePct={live.realized.scorePct}
            projectedPct={ended ? null : live.projected.scorePct}
            tiers={rule.tiers}
            target={rule.target}
            label={t('agencyBonus.rule.scoreLabel')}
          />
          <p className="text-xs text-ink-muted">
            {ended ? t('agencyBonus.rule.legend') : t('agencyBonus.rule.legendProjected')}
          </p>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Figure
              label={t('agencyBonus.rule.realized')}
              value={quantity(live.realized.achieved)}
              hint={
                rule.metric === 'NIGHTS'
                  ? t('agencyBonus.rule.revenueHint', { amount: formatMoney(live.realized.revenue, currency) })
                  : t('agencyBonus.nights', { count: live.realized.nights.toLocaleString(getIntlLocale()) })
              }
            />
            <Figure label={t('agencyBonus.rule.target')} value={quantity(rule.target)} hint={t('agencyBonus.rule.scoreHint', { score: formatScore(live.realized.scorePct) })} tone={Number(live.realized.scorePct) >= 100 ? 'success' : 'neutral'} />
            {ended ? (
              <Figure label={t('agencyBonus.rule.period')} value={t('agencyBonus.rule.periodEnded')} hint={formatBonusPeriod(rule.startDate, rule.endDate)} />
            ) : (
              <Figure
                label={t('agencyBonus.rule.projected')}
                value={quantity(live.projected.achieved)}
                hint={t('agencyBonus.rule.projectedHint', {
                  nights: t('agencyBonus.nights', { count: live.onBooks.nights.toLocaleString(getIntlLocale()) }),
                  amount: formatMoney(live.onBooks.revenue, currency),
                  score: formatScore(live.projected.scorePct),
                })}
              />
            )}
            {ended ? (
              <Figure
                label={t('agencyBonus.rule.result')}
                value={Number(live.realized.scorePct) >= 100 ? <Badge tone="success">{t('agencyBonus.rule.reachedTarget')}</Badge> : <Badge tone="warning">{t('agencyBonus.rule.missedTarget')}</Badge>}
                hint={live.earned.tierIndex ? t('agencyBonus.tierNo', { n: live.earned.tierIndex }) : t('agencyBonus.rule.noTierReached')}
              />
            ) : (
              <Figure
                label={t('agencyBonus.rule.pace')}
                value={live.pace.pace ? <PaceBadge pace={live.pace.pace} /> : '—'}
                hint={live.pace.elapsedDays ? t('agencyBonus.rule.paceHint', { elapsed: live.pace.elapsedDays, total: live.pace.totalDays, expected: quantity(live.pace.expected) }) : t('agencyBonus.rule.notStarted')}
              />
            )}
          </dl>
          {live.nextTier && (
            <p className="text-sm text-ink-soft">
              {t('agencyBonus.rule.nextTier', { tier: live.nextTier.tier, rate: formatPercent(live.nextTier.ratePct) })} <strong className="text-ink">{quantity(live.nextTier.remaining)}</strong>{' '}
              {t('agencyBonus.rule.remaining')}
            </p>
          )}
        </section>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card>
          <section aria-label={t('agencyBonus.rule.bonus')} className="flex flex-col gap-4 p-1">
            <h2 className="text-base font-bold text-ink">{t('agencyBonus.rule.bonus')}</h2>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Figure
                label={ended ? t('agencyBonus.rule.periodBonus') : t('agencyBonus.rule.earnedSoFar')}
                value={formatMoney(live.earned.amount, currency)}
                tone="success"
                hint={live.earned.tierIndex ? t('agencyBonus.rule.effectiveRate', { n: live.earned.tierIndex, rate: formatPercent(live.earned.effectiveRatePct ?? '0') }) : t('agencyBonus.rule.noTierReached')}
              />
              {!ended && (
                <Figure
                  label={t('agencyBonus.rule.forecast')}
                  value={formatMoney(live.forecast.amount, currency)}
                  hint={live.forecast.tierIndex ? t('agencyBonus.tierNo', { n: live.forecast.tierIndex }) : t('agencyBonus.rule.notReachable')}
                />
              )}
            </dl>
            {live.earned.capped && <Alert tone="warning" title={t('agencyBonus.rule.cappedTitle')}>
                {t('agencyBonus.rule.cappedBody', { gross: formatMoney(live.earned.grossAmount, currency), cap: formatMoney(rule.maxBonus, currency) })}
              </Alert>}
            {live.earned.slices.length > 0 && <SliceTable slices={live.earned.slices} metric={rule.metric} currency={currency} />}
          </section>
        </Card>
        <Card>
          <section aria-label={t('agencyBonus.rule.tiers')} className="flex flex-col gap-3 p-1">
            <h2 className="text-base font-bold text-ink">{t('agencyBonus.rule.tiers')}</h2>
            <p className="text-sm font-semibold text-success-ink">{tierText.headline}</p>
            <TierLadder metric={rule.metric} tiers={rule.tiers} reached={live.earned.tierIndex} projected={ended ? null : live.projectedTier} currency={currency} />
            <ul className="flex list-disc flex-col gap-1 pl-5 text-xs text-ink-soft">
              {tierText.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
              <li>{rule.roomTypes.length ? t('agencyBonus.rule.countedTypes', { list: rule.roomTypes.map((type) => type.name).join(', ') }) : t('agencyBonus.rule.allTypesCounted')}</li>
            </ul>
            {rule.notes && <p className="rounded-item bg-canvas p-2 text-xs text-ink-soft">{rule.notes}</p>}
          </section>
        </Card>
      </div>

      <Card>
        <section aria-label={t('agencyBonus.rule.monthly')} className="flex flex-col gap-3 p-1">
          <h2 className="text-base font-bold text-ink">{t('agencyBonus.rule.monthly')}</h2>
          {live.months.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('agencyBonus.rule.noStays')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-sm">
                <thead>
                  <tr className="text-left text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
                    <th className="py-2 pr-3">{t('agencyBonus.rule.colMonth')}</th>
                    <th className="py-2 pr-3">{t('agencyBonus.rule.colNights')}</th>
                    <th className="py-2 pr-3 text-right">{t('agencyBonus.rule.colRealized')}</th>
                    <th className="py-2 pr-3 text-right">{t('agencyBonus.rule.colRevenue')}</th>
                    <th className="py-2 text-right">{t('agencyBonus.rule.colOnBooks')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {live.months.map((month) => (
                    <tr key={month.month}>
                      <td className="py-2 pr-3 font-semibold text-ink">{monthLabel(month.month)}</td>
                      <td className="w-1/3 py-2 pr-3">
                        <span className="flex h-2.5 overflow-hidden rounded-full bg-canvas" aria-hidden="true">
                          <span className="bg-success" style={{ width: `${(month.nights / maxMonth) * 100}%` }} />
                          <span className="bg-info-line" style={{ width: `${(month.onBooksNights / maxMonth) * 100}%` }} />
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{t('agencyBonus.nights', { count: month.nights.toLocaleString(getIntlLocale()) })}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatMoney(month.revenue, currency)}</td>
                      <td className="py-2 text-right tabular-nums text-ink-muted">
                        {month.onBooksNights
                          ? `${t('agencyBonus.nights', { count: month.onBooksNights.toLocaleString(getIntlLocale()) })} · ${formatMoney(month.onBooksRevenue, currency)}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </Card>

      <p className="text-xs text-ink-muted">
        {t('agencyBonus.rule.createdBy', { name: rule.createdBy, time: timeOf(rule.createdAt) })}
        {rule.activatedAt && t('agencyBonus.rule.activatedBy', { name: rule.activatedBy, time: timeOf(rule.activatedAt) })}
      </p>

      <ConfirmDialog
        open={dialog === 'delete'}
        title={t('agencyBonus.rule.deleteTitle')}
        message={t('agencyBonus.rule.deleteMessage')}
        confirmLabel={t('agencyBonus.rule.delete')}
        onConfirm={() => run('delete', version)}
        onClose={() => setDialog(null)}
        isPending={busy}
      />
      {dialog === 'cancel' && (
        <ReasonDialog
          open
          title={t('agencyBonus.rule.cancelTitle')}
          intro={rule.bonus ? t('agencyBonus.rule.cancelIntroWithBonus') : t('agencyBonus.rule.cancelIntro')}
          label={t('agencyBonus.rule.cancelReason')}
          confirmLabel={t('agencyBonus.rule.cancel')}
          confirmIcon="close"
          version={rule.updatedAt}
          busy={busy}
          serverErrors={action.error?.fields}
          onConfirm={(body) => run('cancel', body)}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

/**
 * Dilim dökümü (kademe, oran, matrah, prim).
 * @param {{ slices: Array<{ tier: number, ratePct: string, from: string, to: string | null, base: string, amount: string, nights?: number }>, metric: 'NIGHTS' | 'REVENUE', currency: string }} props
 */
export function SliceTable({ slices, metric, currency }) {
  const t = useT();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] text-sm">
        <thead>
          <tr className="text-left text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
            <th className="py-2 pr-3">{t('agencyBonus.slice.colTier')}</th>
            <th className="py-2 pr-3">{t('agencyBonus.slice.colSlice')}</th>
            <th className="py-2 pr-3 text-right">{t('agencyBonus.slice.colBase')}</th>
            <th className="py-2 pr-3 text-right">{t('agencyBonus.slice.colRate')}</th>
            <th className="py-2 text-right">{t('agencyBonus.slice.colBonus')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {slices.map((slice) => (
            <tr key={slice.tier}>
              <td className="py-2 pr-3 font-semibold text-ink">{slice.tier}.</td>
              <td className="py-2 pr-3 text-xs text-ink-soft">
                {formatQuantity(metric, slice.from, currency)}
                {slice.to ? ` – ${formatQuantity(metric, slice.to, currency)}` : t('agencyBonus.slice.andAbove')}
                {slice.nights !== undefined && ` · ${t('agencyBonus.nights', { count: slice.nights.toLocaleString(getIntlLocale()) })}`}
              </td>
              <td className="py-2 pr-3 text-right tabular-nums">{formatMoney(slice.base, currency)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{formatPercent(slice.ratePct)}</td>
              <td className="py-2 text-right font-semibold tabular-nums">{formatMoney(slice.amount, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BackLink() {
  const t = useT();
  return (
    <Link to="/acente-primleri" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-ink">
      <Icon name="arrowLeft" className="size-4" />
      {t('agencyBonus.back.rules')}
    </Link>
  );
}
