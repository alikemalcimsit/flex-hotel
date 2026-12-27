import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, EmptyState, Icon } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { folioKeys } from '../../lib/folios.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { StandingBadges } from '../../components/StandingBadges.jsx';
import { StayAttentionPopup } from '../reservations/StayAttention.jsx';
import { cashKeys, methodLabel } from '../../lib/payments.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { RESERVATION_STATUS_TONES } from '../../lib/reservations.js';
import { FOLIOS_CHANNEL, RESERVATIONS_CHANNEL } from '../../lib/socket.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { EditPayerDialog, PostChargeDialog, ReopenFolioDialog, VoidItemDialog } from './FolioDialogs.jsx';
import { FolioItemsTable } from './FolioItemsTable.jsx';
import { folioStatusText, itemTypeText, reservationStatusText } from './labels.js';
import { FolioPanel, FolioTabs } from './FolioPanel.jsx';
import { RoutingDialog } from './FolioMoveDialogs.jsx';
import { AdvanceNightsDialog, ChargeBlockBar } from './StayExtras.jsx';
import { StayServicesCard } from './StayServicesCard.jsx';

const OFFLINE_REFRESH_MS = 60_000;
/** Bitmemiş konaklama: harcaması ve planı değişebilir. */
const LIVE_STATUSES = Object.freeze(['PENDING', 'CONFIRMED', 'CHECKED_IN']);

/** Başka konaklamanın kimliğiyle gelse de bu ekranı etkileyebilen haberler (kaynak / hedef folyo). */
const CROSS_STAY_EVENTS = new Set(['folio.items.transferred', 'folio.item.split', 'folio.merged', 'folio.routes.changed', 'folio.account.changed']);

/**
 * Konaklamanın hesabı tek ekranda (modül 15): folyolar (pencereler) sekme
 * olarak, seçili folyonun dökümü, toplamları, vergi özeti ve ödemeleri.
 *
 * İşlemler yetkiye göre: harcama işle, iptal iste (onaya gider), aktar, böl,
 * birleştir, yönlendir, kapat (`folio.post`); indirim ve yeniden açma
 * (`folio.adjust`); ödeme al (`payment.receive`), iade ve ödeme iptali iste
 * (`payment.refund`, onaya gider). Başka personelin işlemi canlı yansır.
 *
 * Paket B: kalan gecelerin ücretini peşin yazma, ara hesap, tek kalemi bölme, planlı hizmetler ve misafirin hesabına
 * harcama yazılmasını kapatma da buradadır.
 */
export function StayFolioPage() {
  const t = useT();
  const { reservationId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const can = useCan();
  const canPost = can(PERMISSIONS.FOLIO_POST);
  const [advancing, setAdvancing] = useState(false);

  // Yalnızca bu konaklamanın haberi (ya da konaklamalar arası işler: aktarma, birleştirme,
  // gecenin oda ücretleri) ekranı tazeler; otelin her ödemesinde 2500 panel sormasın.
  const { isLive } = useLiveChannel(FOLIOS_CHANNEL, {
    queryKeys: (payload) =>
      !payload || (!payload.reservationId && !payload.houseAccountId) || payload.reservationId === reservationId || CROSS_STAY_EVENTS.has(payload.event)
        ? [folioKeys.all]
        : [],
  });
  useLiveChannel(RESERVATIONS_CHANNEL, {
    queryKeys: (payload) => (payload && payload.reservationId !== reservationId ? [] : [folioKeys.stay(reservationId)]),
  });

  const stayQuery = useQuery({
    queryKey: folioKeys.stay(reservationId),
    queryFn: () => api(`/folios/stays/${reservationId}`),
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: folioKeys.all });

  const openFolio = useMutation({
    mutationFn: () => apiPost(`/folios/stays/${reservationId}`, {}),
    onSuccess: () => {
      toastSuccess(t('folio.stay.opened'));
      refresh();
    },
    onError: (error) => toastError(error.message),
  });
  const recordDeposit = useMutation({
    mutationFn: () => apiPost(`/payments/stays/${reservationId}/deposit`, {}),
    onSuccess: (result) => {
      if (result.skipped) toastSuccess(result.skipped);
      else if (result.status === 'PENDING') toastSuccess(t('folio.stay.depositSentForApproval'));
      else toastSuccess(t('folio.stay.depositPosted', { amount: formatMoney(result.amount, result.currency) }));
      refresh();
      queryClient.invalidateQueries({ queryKey: cashKeys.all });
    },
    onError: (error) => toastError(error.message),
  });
  const postNights = useMutation({
    mutationFn: () => apiPost(`/folios/stays/${reservationId}/room-charges`, {}),
    onSuccess: (result) => {
      toastSuccess(result.items ? t('folio.stay.nightsPosted', { count: result.items, amount: formatMoney(result.total) }) : t('folio.stay.noNightsToPost'));
      refresh();
    },
    onError: (error) => toastError(error.message),
  });

  if (!stayQuery.data) return <QueryFallback query={stayQuery} errorTitle={t('folio.stay.loadFailed')} />;
  const { stay, businessDate, folios, routes, roomCharges, payments } = stayQuery.data;
  // Kalan gece varsa (bugün ya da sonrası) peşin yazılabilir.
  const canAdvanceNights = canPost && LIVE_STATUSES.includes(stay.status) && stay.checkOut > businessDate;
  const requested = searchParams.get('folyo');
  const selected =
    folios.find((folio) => folio.id === requested) ?? folios.find((folio) => folio.status === 'OPEN') ?? folios[0] ?? null;
  const select = (folioId) =>
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set('folyo', folioId);
        return next;
      },
      { replace: true },
    );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('folio.stay.title', { guest: stay.guest.name })}
        description={t('folio.stay.description', {
          room: stay.room ? t('folio.stay.room', { number: stay.room.number }) : t('folio.stay.noRoom'),
          code: stay.confirmationCode,
          checkIn: formatDate(stay.checkIn),
          checkOut: formatDate(stay.checkOut),
        })}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StandingBadges standing={stay.standing} />
            <Badge tone={RESERVATION_STATUS_TONES[stay.status]}>{reservationStatusText(stay.status)}</Badge>
            <Badge tone={isLive ? 'success' : 'warning'}>{isLive ? t('common.live') : t('common.notLive')}</Badge>
            {can(PERMISSIONS.RESERVATIONS_VIEW) && (
              <Link to={`/rezervasyonlar/${stay.id}`}>
                <Button variant="outline" size="sm" icon="bookOpen">{t('folio.stay.reservation')}</Button>
              </Link>
            )}
          </div>
        }
      />

      {/* Konaklama sırasında okunacak uyarılar (paket A): yalnız rezervasyonları görebilene. */}
      {can(PERMISSIONS.RESERVATIONS_VIEW) && <StayAttentionPopup key={reservationId} reservationId={reservationId} screen="FOLIO" enabled={stay.status === 'CHECKED_IN'} />}

      {roomCharges.nights > 0 && (
        <Alert
          tone="warning"
          title={t('folio.stay.unpostedTitle', { count: roomCharges.nights, amount: formatMoney(roomCharges.amount, stay.currency) })}
          action={
            canPost && (
              <Button size="sm" icon="refresh" onClick={() => postNights.mutate()} disabled={postNights.isPending}>
                {postNights.isPending ? t('folio.stay.posting') : t('folio.stay.postMissingNights')}
              </Button>
            )
          }
        >
          {roomCharges.throughNight
            ? t('folio.stay.unpostedThrough', { date: formatDate(roomCharges.throughNight) })
            : t('folio.stay.unpostedAll')}{' '}
          {t('folio.stay.unpostedHint')}
        </Alert>
      )}

      {stay.chargesBlocked && <ChargeBlockBar stay={stay} canEdit={canPost} />}
      {canPost && (canAdvanceNights || !stay.chargesBlocked) && LIVE_STATUSES.includes(stay.status) && (
        <div className="-mt-2 flex flex-wrap items-center gap-2">
          {canAdvanceNights && (
            <Button size="sm" variant="outline" icon="calendar" onClick={() => setAdvancing(true)}>{t('folio.advance.button')}</Button>
          )}
          {!stay.chargesBlocked && <ChargeBlockBar stay={stay} canEdit />}
        </div>
      )}
      {advancing && <AdvanceNightsDialog stay={stay} businessDate={businessDate} onClose={() => setAdvancing(false)} onDone={refresh} />}

      <DepositNotice
        deposit={payments?.deposit}
        currency={stay.currency}
        canRecord={can(PERMISSIONS.PAYMENT_RECEIVE)}
        busy={recordDeposit.isPending}
        onRecord={() => recordDeposit.mutate()}
      />

      {folios.length === 0 ? (
        <EmptyState
          icon="fileText"
          title={t('folio.stay.emptyTitle')}
          description={t('folio.stay.emptyDescription')}
          action={
            canPost && (
              <Button icon="plus" onClick={() => openFolio.mutate()} disabled={openFolio.isPending}>
                {openFolio.isPending ? t('folio.stay.opening') : t('folio.stay.openFolio')}
              </Button>
            )
          }
        />
      ) : (
        <>
          <FolioTabs folios={folios} selectedId={selected?.id} onSelect={select} />
          <RoutesLine stay={stay} routes={routes} folios={folios} canEdit={canPost} onChanged={refresh} />
          {selected && (
            <FolioPanel
              key={selected.id}
              folio={selected}
              owner={{ inHouse: stay.status === 'CHECKED_IN', ended: stay.status === 'CHECKED_OUT', activeRoutes: 0, canAdvance: stay.status === 'CHECKED_IN' }}
              siblings={folios}
              onChanged={refresh}
              onSelect={select}
            />
          )}
          <StayServicesCard reservationId={stay.id} currency={stay.currency} />
        </>
      )}
    </div>
  );
}

/**
 * Hangi tip hangi folyoya düşüyor (yalnızca yönlendirme varsa).
 * @param {{ stay: object, routes: object[], folios: object[], canEdit: boolean, onChanged: () => void }} props
 */
function RoutesLine({ stay, routes, folios, canEdit, onChanged }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const hasOpen = folios.some((folio) => folio.status === 'OPEN');
  if (routes.length === 0 && (!canEdit || folios.filter((folio) => folio.status === 'OPEN').length < 2)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
      <Icon name="sliders" className="size-4" />
      {routes.length === 0 ? (
        <span>{t('folio.routes.default')}</span>
      ) : (
        routes.map((route) => (
          <span key={route.type} className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs">
            {itemTypeText(route.type)} →{' '}
            {route.folio.reservationId === stay.id ? (
              route.folio.name
            ) : (
              <Link className="text-info-ink underline-offset-2 hover:underline" to={route.folio.path}>
                {route.folio.houseAccountId
                  ? `${route.folio.confirmationCode} · ${route.folio.guestName}`
                  : t('folio.routes.otherStay', { room: route.folio.roomNumber ?? '—', name: route.folio.name })}
              </Link>
            )}
          </span>
        ))
      )}
      {canEdit && hasOpen && (
        <Button size="sm" variant="ghost" icon="pencil" onClick={() => setOpen(true)}>{t('folio.routes.edit')}</Button>
      )}
      {open && <RoutingDialog reservationId={stay.id} folios={folios} routes={routes} onClose={() => setOpen(false)} onDone={onChanged} />}
    </div>
  );
}

/**
 * Girişte alınan teminat (modül 17): nakit / havale teminatı ödeme olarak
 * işlenir (folyo aktörü; kapalıysa personel düğmeyle). Kart provizyonu ödeme
 * değildir: çıkışta kartla tahsil edilir.
 * @param {{ deposit: any, currency: string, canRecord: boolean, busy: boolean, onRecord: () => void }} props
 */
function DepositNotice({ deposit, currency, canRecord, busy, onRecord }) {
  const t = useT();
  if (!deposit) return null;
  const label = `${methodLabel(deposit.method === 'CARD_PREAUTH' ? 'CARD' : deposit.method)} · ${formatMoney(deposit.amount, currency)}${deposit.reference ? ` · ${deposit.reference}` : ''}`;
  if (deposit.recorded === null) {
    return (
      <Alert tone="info" title={
          deposit.reference
            ? t('folio.deposit.preauthTitleRef', { amount: formatMoney(deposit.amount, currency), reference: deposit.reference })
            : t('folio.deposit.preauthTitle', { amount: formatMoney(deposit.amount, currency) })
        }
      >
        {t('folio.deposit.preauthHint')}
      </Alert>
    );
  }
  if (deposit.recorded === 'POSTED') return null;
  if (deposit.recorded === 'PENDING') {
    return (
      <Alert tone="info" title={t('folio.deposit.pendingTitle')}>
        {t('folio.deposit.pendingBody', { deposit: label })}
      </Alert>
    );
  }
  return (
    <Alert
      tone="warning"
      title={t('folio.deposit.unpostedTitle')}
      action={
        canRecord && (
          <Button size="sm" icon="wallet" onClick={onRecord} disabled={busy}>
            {busy ? t('folio.stay.posting') : t('folio.deposit.post')}
          </Button>
        )
      }
    >
      {t('folio.deposit.unpostedBody', { deposit: label })}
    </Alert>
  );
}
