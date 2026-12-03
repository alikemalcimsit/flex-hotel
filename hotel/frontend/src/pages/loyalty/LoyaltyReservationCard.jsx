import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { loyaltyKeys, pointsText, pointsTone, signedPoints, tierTone, useLoyaltyLive } from '../../lib/loyalty.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { RedeemDialog } from './RedeemDialog.jsx';

/** Kartta gösterilen son hareket sayısı. */
const HISTORY_LIMIT = 5;

/**
 * Rezervasyon ayrıntısındaki sadakat kartı (modül 56, `loyalty.view`; program kapalıysa çizilmez): misafirin hesap
 * özeti, açık folyo(lar) için "Puan kullan" (`loyalty.redeem`) ve bu konaklamanın son puan hareketleri.
 * @param {{ reservationId: string }} props
 */
export function LoyaltyReservationCard({ reservationId }) {
  const t = useT();
  useLoyaltyLive();
  const can = useCan();
  const [folio, setFolio] = useState(null);
  const query = useQuery({ queryKey: loyaltyKeys.reservation(reservationId), queryFn: () => api(`/loyalty/reservations/${reservationId}`) });

  if (query.isPending) return <Card title={t('loyalty.title')}><Spinner label={t('loyalty.loading')} className="py-4" /></Card>;
  if (query.isError) {
    return (
      <Card title={t('loyalty.title')}>
        <Alert tone="danger" action={<Button type="button" size="sm" variant="outline" onClick={() => query.refetch()}>{t('loyalty.retry')}</Button>}>
          {query.error.message}
        </Alert>
      </Card>
    );
  }
  const { program, currency, guestId, account, folios, history } = query.data;
  if (!program.isEnabled) return null;
  const isMember = account?.status === 'ACTIVE';
  const canRedeem = can(PERMISSIONS.LOYALTY_REDEEM) && isMember;

  return (
    <Card
      title={program.programName}
      description={isMember ? t('loyalty.memberNo', { number: account.number }) : undefined}
      actions={isMember ? <Badge tone={tierTone(account.tier.code)}>{account.tier.name}</Badge> : <Badge tone="neutral">{t('loyalty.notMember')}</Badge>}
    >
      <div className="flex flex-col gap-3 text-sm">
        {!isMember && (
          <p className="text-ink-soft">
            {program.autoEnroll ? t('loyalty.reservation.notMemberAuto') : t('loyalty.reservation.notMemberManual')}{' '}
            <Link to={`/misafirler/${guestId}`} className="font-semibold text-ink hover:underline">
              {t('loyalty.reservation.guestCard')}
            </Link>
          </p>
        )}
        {isMember && (
          <>
            <p>
              <span className="text-xl font-bold tabular-nums text-ink">{pointsText(account.balance)}</span>
              <span className="ml-2 text-ink-muted">{t('loyalty.worth', { amount: formatMoney(account.balanceValue, currency) })}</span>
              <Link to={`/sadakat/uyeler/${account.id}`} className="ml-3 text-xs font-semibold text-ink-muted hover:text-ink hover:underline">
                {t('loyalty.account')}
              </Link>
            </p>
            {account.tier.perks && <p className="text-ink-soft">{account.tier.perks}</p>}
            {folios.length === 0 ? (
              <p className="text-xs text-ink-muted">{t('loyalty.reservation.noFolio')}</p>
            ) : (
              <ul className="divide-y divide-line">
                {folios.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-semibold text-ink">{t('loyalty.reservation.folio', { window: row.window })}</span>
                      <span className="ml-2 text-xs text-ink-muted">
                        {row.maxPoints > 0
                          ? t('loyalty.reservation.maxUse', { points: pointsText(row.maxPoints), amount: formatMoney(row.maxAmount, currency) })
                          : t('loyalty.reservation.cannotUse', { points: pointsText(program.minRedeemPoints), pct: program.maxRedeemPct })}
                      </span>
                    </span>
                    {canRedeem && row.maxPoints > 0 && (
                      <Button type="button" size="sm" variant="outline" icon="star" onClick={() => setFolio(row)}>
                        {t('loyalty.reservation.redeem')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {history.length > 0 && (
          <ul className="flex flex-col gap-1 border-t border-line pt-3 text-xs">
            {history.slice(0, HISTORY_LIMIT).map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2">
                <span className="text-ink-soft">
                  {t(`loyalty.txKind.${row.kind}`, row.kind)} · {formatDateTime(row.createdAt)}
                </span>
                <span className={`font-semibold tabular-nums ${pointsTone(row.points)}`}>{signedPoints(row.points)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {folio && <RedeemDialog reservationId={reservationId} folio={folio} program={program} balance={account.balance} currency={currency} onClose={() => setFolio(null)} />}
    </Card>
  );
}
