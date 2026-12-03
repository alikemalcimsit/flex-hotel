import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@hotelos/ui';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { DUES_TONES, SEASON_TONES, USAGE_TONES, duesStateLabel, formatCount, formatDay, seasonLabel, swapKindLabel, swapStatusLabel, timeshareKeys, usageLabel, weekText } from '../../lib/timeshare.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { OwnerPointsSection } from './OwnerPointsSection.jsx';
import { ShareDialog } from './ShareDialog.jsx';
import { SwapDialog } from './SwapDialog.jsx';
import { QueryState, Section, Tag, TimeshareGuard } from './TimeshareShared.jsx';

const TABLE = 'w-full text-left text-sm';
const TH = 'border-b border-line py-2 pr-3 text-xs font-bold uppercase tracking-[0.04em] text-ink-muted';
const TD = 'border-b border-line py-2 pr-3 align-top';

/**
 * Malik kartı (modül 66): hisseler (tapu), yılların haftaları (malik kullanımı / kiralama havuzu / engel / takas) ve hafta
 * işlemleri (kiraya ver, geri al, takas iste, kiralama payını hesapla), puan, aidat, takaslar.
 */
export function OwnerDetailPage() {
  const t = useT();
  const { id } = useParams();
  const can = useCan();
  const hotel = useHotelContext();
  const currency = hotel.data?.currency;
  const queryClient = useQueryClient();
  const [shareDialog, setShareDialog] = useState(null);
  const [swapFor, setSwapFor] = useState(null);
  const owner = useQuery({ queryKey: timeshareKeys.owner(id), queryFn: () => api(`/timeshare/owners/${id}`) });
  const action = useMutation({
    mutationFn: ({ usageId, verb }) => apiPost(`/timeshare/usages/${usageId}/${verb}`, {}),
    onSuccess: (usage, { verb }) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess({ release: t('timeshare.owner.released'), reclaim: t('timeshare.owner.reclaimed'), settle: t('timeshare.owner.settled', { amount: usage.ownerShare ?? '0.00' }) }[verb]);
    },
    onError: (error) => toastError(error.message),
  });
  const pending = QueryState({ query: owner, label: t('timeshare.owner.loading'), errorTitle: t('timeshare.owner.loadFailed') });
  const data = owner.data;
  const canOperate = can(PERMISSIONS.TIMESHARE_OPERATE);
  const canManage = can(PERMISSIONS.TIMESHARE_MANAGE);
  const usages = data ? data.shares.flatMap((share) => share.usages.map((usage) => ({ ...usage, deed: weekText(share.unit, share.weekNumber) }))).sort((a, b) => a.year - b.year || (a.checkIn ?? '').localeCompare(b.checkIn ?? '')) : [];

  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <Link to="/devremulk/malikler" className="text-sm font-semibold text-ink-muted hover:text-ink">{t('timeshare.owner.back')}</Link>
        {pending ?? (
          <>
            <PageHeader
              title={`${data.name} (${data.ownerNo})`}
              description={t('timeshare.owner.headerDescription', { contact: data.phone ?? data.email ?? t('timeshare.common.noContact'), account: data.ledgerAccount.code, notes: data.notes ? ` · ${data.notes}` : '' })}
              actions={canOperate ? <Button icon="plus" onClick={() => setShareDialog({ share: null })}>{t('timeshare.owner.addShare')}</Button> : null}
            />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryTile label={t('timeshare.owner.activeShares')} value={data.activeShares} hint={t('timeshare.owner.activeSharesHint')} icon="key" />
              <SummaryTile label={t('timeshare.owner.availablePoints')} value={data.points.enabled ? data.points.available : undefined} hint={data.points.enabled ? t('timeshare.owner.annualPoints', { points: data.annualPoints }) : t('timeshare.owner.pointsDisabled')} icon="star" />
              <SummaryTile label={t('timeshare.owner.openDues')} value={formatCount(data.dues.open)} hint={currency ?? ''} icon="wallet" tone={Number(data.dues.open) > 0 ? 'warning' : 'neutral'} />
              <SummaryTile label={t('timeshare.owner.overdue')} value={formatCount(data.dues.overdue)} hint={data.dues.blocked ? t('timeshare.owner.usageBlocked') : t('timeshare.owner.noBlock')} icon="alertTriangle" tone={Number(data.dues.overdue) > 0 ? 'danger' : 'neutral'} />
            </div>

            <Section title={t('timeshare.owner.sharesTitle')}>
              {data.shares.length === 0 ? (
                <p className="text-sm text-ink-muted">{t('timeshare.owner.noShares')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className={TABLE}>
                    <thead><tr><th className={TH}>{t('timeshare.owner.unitWeek')}</th><th className={TH}>{t('timeshare.owner.season')}</th><th className={TH}>{t('timeshare.owner.deedNo')}</th><th className={TH}>{t('timeshare.owner.years')}</th><th className={TH}>{t('timeshare.owner.customDues')}</th><th className={TH} /></tr></thead>
                    <tbody>
                      {data.shares.map((share) => (
                        <tr key={share.id}>
                          <td className={TD}><span className="font-semibold">{weekText(share.unit, share.weekNumber)}</span><span className="block text-xs text-ink-muted">{share.roomType}</span></td>
                          <td className={TD}><Tag tone={SEASON_TONES[share.season]}>{seasonLabel(share.season)}</Tag></td>
                          <td className={TD}>{share.deedNumber ?? '—'}</td>
                          <td className={TD}>{share.startYear} – {share.endYear ?? t('timeshare.owner.openEnded')}</td>
                          <td className={TD}>{share.annualDues ? <MoneyText value={share.annualDues} currency={currency} /> : t('timeshare.owner.seasonDues')}</td>
                          <td className={`${TD} text-right`}>{canOperate && <Button size="sm" variant="outline" icon="pencil" onClick={() => setShareDialog({ share })}>{t('timeshare.owner.editTransfer')}</Button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            <Section title={t('timeshare.owner.weeksTitle')}>
              {usages.length === 0 ? (
                <p className="text-sm text-ink-muted">{t('timeshare.owner.noWeeks')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className={TABLE}>
                    <thead><tr><th className={TH}>{t('timeshare.common.year')}</th><th className={TH}>{t('timeshare.common.week')}</th><th className={TH}>{t('timeshare.common.date')}</th><th className={TH}>{t('timeshare.common.status')}</th><th className={TH}>{t('timeshare.common.note')}</th><th className={TH} /></tr></thead>
                    <tbody>
                      {usages.map((usage) => (
                        <tr key={usage.id}>
                          <td className={TD}>{usage.year}</td>
                          <td className={TD}><span className="font-semibold">{weekText(usage.unit, usage.weekNumber)}</span>{usage.deed !== weekText(usage.unit, usage.weekNumber) && <span className="block text-xs text-ink-muted">{t('timeshare.owner.deedSwap', { deed: usage.deed })}</span>}</td>
                          <td className={TD}>{usage.checkIn ? `${formatDay(usage.checkIn)} – ${formatDay(usage.checkOut)}` : '—'}</td>
                          <td className={TD}><Tag tone={USAGE_TONES[usage.status]}>{usageLabel(usage.status)}</Tag>{usage.reservation && <span className="block text-xs text-ink-muted">{usage.reservation.confirmationCode} · {usage.reservation.status}</span>}</td>
                          <td className={`${TD} max-w-[16rem] text-xs text-ink-muted`}>{usage.message ?? (usage.ownerShare ? t('timeshare.owner.ownerShare', { amount: usage.ownerShare }) : '')}</td>
                          <td className={`${TD} whitespace-nowrap text-right`}>
                            <UsageActions usage={usage} canOperate={canOperate} canManage={canManage} busy={action.isPending} onAction={(verb) => action.mutate({ usageId: usage.id, verb })} onSwap={() => setSwapFor(usage)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            <OwnerPointsSection owner={data} />

            <Section title={t('timeshare.common.dues')}>
              {data.dues.items.length === 0 ? (
                <p className="text-sm text-ink-muted">{t('timeshare.owner.noDues')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className={TABLE}>
                    <thead><tr><th className={TH}>{t('timeshare.common.period')}</th><th className={TH}>{t('timeshare.common.share')}</th><th className={TH}>{t('timeshare.common.amount')}</th><th className={TH}>{t('timeshare.common.due')}</th><th className={TH}>{t('timeshare.common.unpaid')}</th></tr></thead>
                    <tbody>
                      {data.dues.items.map((item) => (
                        <tr key={item.id}>
                          <td className={TD}>{item.period}</td>
                          <td className={TD}>{weekText(item.unit, item.weekNumber)}</td>
                          <td className={TD}><MoneyText value={item.amount} currency={currency} /></td>
                          <td className={TD}>{formatDay(item.dueDate)}</td>
                          <td className={TD}><Tag tone={DUES_TONES[item.overdue ? 'OVERDUE' : Number(item.unpaid) > 0 ? 'UNPAID' : 'PAID']}>{Number(item.unpaid) > 0 ? item.unpaid : duesStateLabel('PAID')}</Tag></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-ink-muted">{t('timeshare.owner.duesHint', { account: data.ledgerAccount.code })}</p>
                </div>
              )}
            </Section>

            {data.swaps.length > 0 && (
              <Section title={t('timeshare.owner.swapsTitle')} actions={<Link to="/devremulk/takas" className="text-sm font-semibold text-ink hover:underline">{t('timeshare.owner.swapRequests')}</Link>}>
                <ul className="flex flex-col gap-1 text-sm">
                  {data.swaps.map((swap) => (
                    <li key={swap.id}>{swap.year} · {swapKindLabel(swap.kind)} — <span className="font-semibold">{swapStatusLabel(swap.status)}</span></li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}
      </div>
      {shareDialog && <ShareDialog ownerId={id} share={shareDialog.share} onClose={() => setShareDialog(null)} />}
      {swapFor && <SwapDialog usage={swapFor} ownerId={id} onClose={() => setSwapFor(null)} />}
    </TimeshareGuard>
  );
}

/**
 * Haftanın işlem düğmeleri: malik kullanımı → kiraya ver / takas iste; havuz, çakışma, engel → geri al; havuz → payı hesapla.
 * @param {{ usage: any, canOperate: boolean, canManage: boolean, busy: boolean, onAction: (verb: string) => void, onSwap: () => void }} props
 */
function UsageActions({ usage, canOperate, canManage, busy, onAction, onSwap }) {
  const t = useT();
  const open = usage.status === 'RESERVED' && usage.reservation && ['PENDING', 'CONFIRMED'].includes(usage.reservation.status);
  return (
    <div className="flex justify-end gap-2">
      {canOperate && open && <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction('release')}>{t('timeshare.owner.release')}</Button>}
      {canOperate && open && <Button size="sm" variant="outline" icon="rotateCcw" disabled={busy} onClick={onSwap}>{t('timeshare.owner.requestSwap')}</Button>}
      {canOperate && ['RENTAL', 'CONFLICT', 'BLOCKED'].includes(usage.status) && !usage.settled && <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction('reclaim')}>{t('timeshare.owner.reclaim')}</Button>}
      {canManage && usage.status === 'RENTAL' && !usage.settled && <Button size="sm" variant="outline" icon="coins" disabled={busy} onClick={() => onAction('settle')}>{t('timeshare.owner.settle')}</Button>}
    </div>
  );
}
