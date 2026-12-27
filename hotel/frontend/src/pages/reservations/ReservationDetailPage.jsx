import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, EmptyState, Icon, Spinner } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { MoneyText } from '../../components/MoneyText.jsx';
import { AlertCountBadge, StandingBadges } from '../../components/StandingBadges.jsx';
import { countryName } from '../../lib/countryNames.js';
import { methodLabel } from '../../lib/payments.js';
import { segmentLabel, vipLabel } from '../../lib/stayProfile.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { GuestPortalCard } from '../guest-portal/GuestPortalCard.jsx';
import { LoyaltyReservationCard } from '../loyalty/LoyaltyReservationCard.jsx';
import { KbsReservationCard } from '../kbs/KbsReservationCard.jsx';
import { DeviceReservationCard } from '../devices/DeviceReservationCard.jsx';
import { GatewayReservationCard } from '../payment-gateway/GatewayReservationCard.jsx';
import { reservationKeys } from '../../lib/reservations.js';
import { RESERVATIONS_CHANNEL } from '../../lib/socket.js';
import { formatDateTime } from '../../lib/timeFormat.js';
import { useI18n, useT } from '../../i18n/index.jsx';
import { useHotelToday } from '../../lib/useHotel.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { CheckInDialog } from '../front-desk/CheckInDialog.jsx';
import { CheckOutDialog } from '../front-desk/CheckOutDialog.jsx';
import { RegistrationCardDialog } from '../front-desk/RegistrationCardDialog.jsx';
import { StayServicesCard } from '../folios/StayServicesCard.jsx';
import { FolioSummaryCard } from '../folios/FolioSummaryCard.jsx';
import { CancelReservationDialog } from './CancelReservationDialog.jsx';
import { EditReservationDialog } from './EditReservationDialog.jsx';
import { NoShowDialog } from './NoShowDialog.jsx';
import { ReservationAlertsCard } from './ReservationAlertsCard.jsx';
import { RoomShareCard } from './RoomShareCard.jsx';
import { StayAttentionPopup } from './StayAttention.jsx';
import { RoomServiceLinkDialog } from '../pos/RoomServiceLinkDialog.jsx';
import { RESERVATION_STATUS_TONES, boardLong, errorHint, partyLabel, sourceLabel, statusLabel } from './reservationTheme.js';

/** Denetim izinde ekrana yazılan alanlar; etiketleri `reservations.historyField.<alan>`. */
const HISTORY_FIELDS = new Set([
  'status', 'checkIn', 'checkOut', 'roomTypeId', 'roomId', 'adults', 'children', 'boardType', 'totalPrice', 'discountTotal',
  'promotionId', 'couponId', 'priceMode', 'priceNote', 'notes', 'cancelReason', 'cancellationFee', 'noShowFee', 'roomNumber',
  'checkedInAt', 'checkedOutAt', 'earlyCheckInFee', 'lateCheckOutFee', 'vehiclePlate', 'depositMethod', 'depositAmount',
  'depositReference', 'checkoutOpenBalance', 'openBalanceReason',
  'marketSegment', 'vipLevel', 'plannedPayment', 'voucherNo', 'agencyReservationNo', 'expectedArrivalTime', 'expectedDepartureTime',
]);

/**
 * Rezervasyon detayı (modül 4): bilgiler, gece gece fiyat, durum geçmişi ve
 * işlemler. İşlem düğmeleri sunucunun söylediği izinli işlemlerden
 * (`actions`) çizilir; aynı kural sunucuda yazmadan önce yeniden denetlenir.
 *
 * Başka personel değiştirince (oda atandı, iptal edildi) sayfa canlı tazelenir.
 */
export function ReservationDetailPage() {
  const t = useT();
  const { locale } = useI18n();
  const { reservationId } = useParams();
  const queryClient = useQueryClient();
  const can = useCan();
  const canManage = can(PERMISSIONS.RESERVATIONS_MANAGE);
  const canStay = can(PERMISSIONS.STAYS_MANAGE);
  const { timeZone } = useHotelToday();
  /** `edit` | `cancel` | `cancelGroup` | `noShow` | `confirm` | `reinstate` | `checkIn` | `checkOut` */
  const [dialog, setDialog] = useState(null);
  /** Sorunlu misafir uyarısı bu sayfada okunan rezervasyon: giriş penceresi aynı şeyi ikinci kez sormaz. */
  const [problemReadFor, setProblemReadFor] = useState(null);

  useLiveChannel(RESERVATIONS_CHANNEL, {
    queryKeys: (payload) =>
      !payload || payload.reservationId === reservationId || (payload.reservationId && detail?.groupMembers?.some((member) => member.id === payload.reservationId))
        ? [reservationKeys.detail(reservationId), reservationKeys.history(reservationId), reservationKeys.attention(reservationId), reservationKeys.share(reservationId)]
        : [],
  });

  const query = useQuery({
    queryKey: reservationKeys.detail(reservationId),
    queryFn: () => api(`/reservations/${reservationId}`),
  });
  const detail = query.data;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: reservationKeys.detail(reservationId) });
    queryClient.invalidateQueries({ queryKey: reservationKeys.history(reservationId) });
    queryClient.invalidateQueries({ queryKey: reservationKeys.share(reservationId) });
    queryClient.invalidateQueries({ queryKey: reservationKeys.lists });
  };

  /** Ortak hata ele alma: eski sürümse sayfayı tazeler. */
  const onActionError = (error) => {
    const hint = errorHint(error.code);
    toastError(hint ? `${error.message} ${hint}` : error.message);
    if (error.code === 'STALE_WRITE' || error.code === 'INVALID_STATUS') refresh();
  };

  const simpleAction = useMutation({
    mutationFn: ({ path }) => apiPost(`/reservations/${reservationId}/${path}`, { expectedUpdatedAt: detail.updatedAt }),
    onSuccess: (updated, { success }) => {
      queryClient.setQueryData(reservationKeys.detail(reservationId), updated);
      refresh();
      setDialog(null);
      toastSuccess(success);
    },
    onError: (error) => {
      setDialog(null);
      onActionError(error);
    },
  });

  if (query.isPending) {
    return (
      <Card>
        <Spinner label={t('reservations.detail.loading')} className="py-10" />
      </Card>
    );
  }
  if (query.isError) {
    return (
      <Alert
        tone="danger"
        title={query.error.code === 'NOT_FOUND' ? t('reservations.detail.notFound') : t('reservations.detail.loadFailed')}
        action={
          query.error.code === 'NOT_FOUND' ? (
            <Link to="/rezervasyonlar/liste">
              <Button variant="outline" size="sm">{t('reservations.detail.backToList')}</Button>
            </Link>
          ) : (
            <Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>
          )
        }
      >
        {query.error.message}
      </Alert>
    );
  }

  // Giriş / çıkış ayrı izin (ön büro, modül 6); diğerleri rezervasyon yönetimi.
  const actions = new Set(
    detail.actions.filter((action) => (['checkIn', 'checkOut'].includes(action) ? canStay : canManage)),
  );
  const currency = detail.currency;
  const closed = ['CANCELLED', 'NO_SHOW'].includes(detail.status);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-card bg-surface p-6 shadow-card">
        <div className="flex flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-lg font-bold text-ink">{detail.confirmationCode}</span>
            <Badge tone={RESERVATION_STATUS_TONES[detail.status]}>{statusLabel(detail.status)}</Badge>
            {detail.group && <Badge tone="violet">{t('reservations.detail.groupName', { name: detail.group.name })}</Badge>}
            {detail.fromWaitlist && <Badge tone="neutral">{t('reservations.detail.fromWaitlist')}</Badge>}
          </span>
          <span className="flex flex-wrap items-center gap-2 text-xl font-bold text-ink">
            {detail.guest?.name}
            <StandingBadges standing={detail.standing} />
            <AlertCountBadge count={detail.alertCount} />
          </span>
          <span className="text-sm text-ink-muted">
            {t('reservations.detail.summary', { checkIn: formatDate(detail.checkIn), checkOut: formatDate(detail.checkOut), nights: detail.nights, roomType: detail.roomType.name })}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {actions.has('checkIn') && <Button icon="key" onClick={() => setDialog('checkIn')}>{t('reservations.detail.checkIn')}</Button>}
          {actions.has('checkOut') && <Button icon="logout" onClick={() => setDialog('checkOut')}>{t('reservations.detail.checkOut')}</Button>}
          {actions.has('confirm') && <Button icon="check" onClick={() => setDialog('confirm')}>{t('reservations.detail.confirm')}</Button>}
          {actions.has('edit') && <Button variant="outline" icon="pencil" onClick={() => setDialog('edit')}>{t('reservations.detail.edit')}</Button>}
          {actions.has('noShow') && <Button variant="outline" icon="alertCircle" onClick={() => setDialog('noShow')}>{t('reservations.detail.noShow')}</Button>}
          {actions.has('cancel') && <Button variant="dangerSoft" icon="close" onClick={() => setDialog('cancel')}>{t('reservations.detail.cancel')}</Button>}
          {actions.has('reinstate') && <Button variant="outline" icon="rotateCcw" onClick={() => setDialog('reinstate')}>{t('reservations.detail.reinstate')}</Button>}
          {canStay && !closed && <Button variant="outline" icon="fileText" onClick={() => setDialog('registrationCard')}>{t('frontDesk.card.button')}</Button>}
          {/* Oda servisi (modül 41): misafirin QR sipariş bağlantısı girişte verilir. */}
          {detail.status === 'CHECKED_IN' && (can(PERMISSIONS.POS_OPERATE) || can(PERMISSIONS.REQUESTS_MANAGE)) && (
            <Button variant="outline" icon="link" onClick={() => setDialog('roomServiceLink')}>{t('reservations.detail.roomServiceLink')}</Button>
          )}
        </div>
      </div>

      {/* Kart her açıldığında okunacak uyarılar (paket A); biten konaklamada çıkmaz. */}
      <StayAttentionPopup
        key={reservationId}
        reservationId={reservationId}
        screen="RESERVATION"
        enabled={!closed && detail.status !== 'CHECKED_OUT'}
        onRead={(notices) => notices.problem && setProblemReadFor(reservationId)}
      />

      {closed && (
        <Alert tone={detail.status === 'CANCELLED' ? 'danger' : 'warning'} title={detail.status === 'CANCELLED' ? t('reservations.detail.cancelledTitle') : t('reservations.detail.noShowTitle')}>
          {detail.status === 'CANCELLED' ? (
            t('reservations.detail.cancelledText', {
              at: formatDateTime(detail.cancelledAt, timeZone),
              by: detail.cancelledBy,
              reason: detail.cancelReason,
              fee: formatMoney(detail.cancellationFee ?? '0', currency),
            })
          ) : (
            t('reservations.detail.noShowText', { at: formatDateTime(detail.noShowAt, timeZone), fee: formatMoney(detail.noShowFee ?? '0', currency) })
          )}{' '}
          {t('reservations.detail.feeCollectionHint')}
        </Alert>
      )}

      {detail.checkedInAt && (
        <Alert tone={detail.status === 'CHECKED_OUT' ? 'info' : 'success'} title={detail.status === 'CHECKED_OUT' ? t('reservations.detail.checkedOutTitle') : t('reservations.detail.inHouseTitle')}>
          {t('reservations.detail.checkedInAt', { at: formatDateTime(detail.checkedInAt, timeZone), by: detail.checkedInBy })}
          {detail.earlyCheckInFee ? ` · ${t('reservations.detail.earlyCheckInFee', { fee: formatMoney(detail.earlyCheckInFee, currency) })}` : ''}
          {detail.checkedOutAt ? `. ${t('reservations.detail.checkedOutAt', { at: formatDateTime(detail.checkedOutAt, timeZone), by: detail.checkedOutBy })}` : ''}
          {detail.lateCheckOutFee ? ` · ${t('reservations.detail.lateCheckOutFee', { fee: formatMoney(detail.lateCheckOutFee, currency) })}` : ''}
          {detail.checkoutOpenBalance
            ? `. ${t('reservations.detail.openBalance', { amount: formatMoney(detail.checkoutOpenBalance, currency), reason: detail.openBalanceReason })}`
            : ''}
          .
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex flex-col gap-5">
          <Card title={t('reservations.detail.stayCard')}>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Field label={t('reservations.detail.fieldCheckIn')}>{formatDate(detail.checkIn)}</Field>
              <Field label={t('reservations.detail.fieldCheckOut')}>{formatDate(detail.checkOut)}</Field>
              <Field label={t('reservations.detail.fieldRoomType')}>{detail.roomType.code} — {detail.roomType.name}</Field>
              <Field label={t('reservations.detail.fieldRoom')}>
                {detail.room ? (
                  <span className="font-semibold">{detail.room.number}</span>
                ) : (
                  <span className="text-ink-muted">{t('reservations.detail.unassigned')}</span>
                )}{' '}
                <Link to={`/oda-plani?from=${detail.checkIn}`} className="ml-2 text-xs font-semibold text-info-ink underline-offset-2 hover:underline">
                  {t('reservations.detail.viewOnPlan')}
                </Link>
              </Field>
              <Field label={t('reservations.detail.fieldParty')}>{partyLabel(detail.adults, detail.children)}</Field>
              <Field label={t('reservations.detail.fieldBoard')}>{boardLong(detail.boardType)}</Field>
              {/* Paket (modül 28): seçiliyse pansiyon ve fiyat paketten gelir. */}
              {detail.package && (
                <Field label={t('reservations.detail.fieldPackage')}>
                  <span className="font-semibold">{detail.package.name}</span>
                  <span className="ml-2 font-mono text-xs text-ink-muted">{detail.package.code}</span>
                </Field>
              )}
              <Field label={t('reservations.detail.fieldSource')}>{sourceLabel(detail.source)}</Field>
              <Field label={t('stay.field.segment')}>{segmentLabel(detail.marketSegment)}</Field>
              <Field label={t('stay.field.payment')}>{detail.plannedPayment ? methodLabel(detail.plannedPayment) : <span className="text-ink-muted">{t('stay.form.paymentNone')}</span>}</Field>
              {detail.vipLevel && <Field label={t('stay.field.vip')}>{vipLabel(detail.vipLevel)}</Field>}
              {detail.expectedArrivalTime && <Field label={t('stay.field.arrivalTime')}>{detail.expectedArrivalTime}</Field>}
              {detail.expectedDepartureTime && <Field label={t('stay.field.departureTime')}>{detail.expectedDepartureTime}</Field>}
              {detail.agency && (
                <Field label={t('reservations.detail.fieldAgency')}>
                  {can(PERMISSIONS.AGENCIES_VIEW) ? (
                    <Link to={`/acenteler/${detail.agency.id}`} className="font-semibold text-info-ink underline-offset-2 hover:underline">
                      {detail.agency.name}
                    </Link>
                  ) : (
                    <span className="font-semibold">{detail.agency.name}</span>
                  )}
                  <span className="ml-2 font-mono text-xs text-ink-muted">{detail.agency.code}</span>
                </Field>
              )}
              {detail.voucherNo && <Field label={t('stay.field.voucher')}><span className="font-mono">{detail.voucherNo}</span></Field>}
              {detail.agencyReservationNo && <Field label={t('stay.field.agencyNo')}><span className="font-mono">{detail.agencyReservationNo}</span></Field>}
              {/* Kanaldan geldiyse (modül 33): kanal, kanaldaki kod ve bizdeki işlenme durumu. */}
              {detail.channel && (
                <Field label={t('reservations.detail.fieldChannel')}>
                  {can(PERMISSIONS.CHANNEL_MANAGER_VIEW) ? (
                    <Link to={`/kanallar/${detail.channel.channelId}/rezervasyonlar`} className="font-semibold text-info-ink underline-offset-2 hover:underline">
                      {detail.channel.channelName ?? t('reservations.detail.fieldChannel')}
                    </Link>
                  ) : (
                    <span className="font-semibold">{detail.channel.channelName ?? t('reservations.detail.fieldChannel')}</span>
                  )}
                  {(detail.channel.otaName || detail.channel.externalCode) && (
                    <span className="ml-2 text-xs text-ink-muted">
                      {/* Kanalın adı OTA'nınkiyle aynıysa ("Airbnb") tekrar yazılmaz. */}
                      {[detail.channel.otaName !== detail.channel.channelName ? detail.channel.otaName : null, detail.channel.externalCode].filter(Boolean).join(' · ')}
                    </span>
                  )}
                  {['REVIEW', 'ATTENTION'].includes(detail.channel.state) && (
                    <span className={`mt-1 block text-xs font-semibold ${detail.channel.state === 'ATTENTION' ? 'text-danger-ink' : 'text-warning-ink'}`}>
                      {detail.channel.stateReason}
                    </span>
                  )}
                </Field>
              )}
              <Field label={t('reservations.detail.fieldCreatedBy')}>{detail.createdBy} · {formatDateTime(detail.createdAt, timeZone)}</Field>
              {detail.confirmedAt && <Field label={t('reservations.detail.fieldConfirmedAt')}>{formatDateTime(detail.confirmedAt, timeZone)}</Field>}
              {detail.roomSince && <Field label={t('reservations.detail.fieldRoomSince')}>{t('reservations.detail.roomSinceValue', { date: formatDate(detail.roomSince) })}</Field>}
            </dl>
            {detail.notes && (
              <p className="mt-4 whitespace-pre-wrap rounded-item bg-canvas p-3 text-sm text-ink">{detail.notes}</p>
            )}
          </Card>

          <Card title={t('reservations.detail.guestCard')}>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Field label={t('reservations.detail.fieldGuestName')}>
                {can(PERMISSIONS.GUESTS_VIEW) ? (
                  <Link to={`/misafirler/${detail.guest.id}`} className="font-semibold text-info-ink underline-offset-2 hover:underline">{detail.guest.name}</Link>
                ) : (
                  detail.guest.name
                )}
              </Field>
              <Field label={t('reservations.detail.fieldNationality')}>{detail.guest.nationality ? countryName(detail.guest.nationality, locale) : '—'}</Field>
              <Field label={t('reservations.detail.fieldPhone')}>{detail.guest.phone ?? '—'}</Field>
              <Field label={t('reservations.detail.fieldEmail')}>{detail.guest.email ?? '—'}</Field>
            </dl>
          </Card>

          <RoomShareCard reservation={detail} canManage={canManage} onChanged={refresh} />

          {can(PERMISSIONS.GUEST_PORTAL_VIEW) && <GuestPortalCard reservationId={detail.id} />}

          {can(PERMISSIONS.LOYALTY_VIEW) && <LoyaltyReservationCard reservationId={detail.id} />}

          {can(PERMISSIONS.KBS_VIEW) && <KbsReservationCard reservationId={detail.id} />}

          {can(PERMISSIONS.DEVICES_VIEW) && <DeviceReservationCard reservationId={detail.id} inHouse={detail.status === 'CHECKED_IN'} />}

          {can(PERMISSIONS.PAYMENT_GATEWAY_VIEW) && <GatewayReservationCard reservationId={detail.id} />}

          {detail.groupMembers.length > 0 && (
            <Card
              title={t('reservations.detail.groupName', { name: detail.group.name })}
              description={t('reservations.detail.groupDescription', { code: detail.group.code, count: detail.groupRooms })}
              actions={
                <span className="flex flex-wrap gap-2">
                  <Link to={`/gruplar/${detail.group.id}`}><Button size="sm" variant="outline" icon="users">{t('houseAccount.page.group')}</Button></Link>
                  {canManage && detail.groupMembers.some((member) => ['PENDING', 'CONFIRMED'].includes(member.status)) && (
                    <Button size="sm" variant="dangerSoft" icon="close" onClick={() => setDialog('cancelGroup')}>
                      {t('reservations.detail.cancelGroup')}
                    </Button>
                  )}
                </span>
              }
            >
              <ul className="divide-y divide-line text-sm">
                {detail.groupMembers.map((member) => (
                  <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <Link to={`/rezervasyonlar/${member.id}`} className={`font-mono text-xs font-bold underline-offset-2 hover:underline ${member.id === detail.id ? 'text-ink' : 'text-info-ink'}`}>
                      {member.confirmationCode}
                    </Link>
                    <span className="min-w-32 flex-1">{member.guestName}</span>
                    <span>{member.roomType.code}{member.roomNumber ? ` · ${member.roomNumber}` : ''}</span>
                    <span className="text-xs text-ink-muted">{partyLabel(member.adults, member.children)}</span>
                    <span className="font-semibold">{formatMoney(member.totalPrice, currency)}</span>
                    <Badge tone={RESERVATION_STATUS_TONES[member.status]}>{statusLabel(member.status)}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <History reservationId={reservationId} timeZone={timeZone} currency={currency} />
        </div>

        <div className="flex flex-col gap-5">
          <ReservationAlertsCard reservationId={reservationId} canManage={canManage && !closed && detail.status !== 'CHECKED_OUT'} timeZone={timeZone} />
          <Card title={t('reservations.detail.priceCard')}>
            <table className="w-full text-sm">
              <caption className="sr-only">{t('reservations.detail.nightlyCaption')}</caption>
              <tbody className="divide-y divide-line">
                {detail.nightlyRates.map((night) => (
                  <tr key={night.date}>
                    <td className="py-1.5">{formatDate(night.date)}</td>
                    <td className="py-1.5 text-xs text-ink-muted">
                      {/* Sezon çarpanlı gece: "Yaz ×1,3"; acente kontratı gecesi çarpansız: "Kontrat: Yaz 2027"; elle / aktarılan gece etiketsiz. */}
                      {night.seasonName
                        ? night.multiplier
                          ? `${night.seasonName} ×${night.multiplier.replace('.', ',')}`
                          : t('reservations.detail.contractNight', { season: night.seasonName })
                        : night.multiplier === null && !detail.splitPrice
                          ? t('reservations.detail.manualNight')
                          : ''}
                    </td>
                    <td className="py-1.5 text-right font-semibold">
                      {night.discount !== '0.00' && <span className="mr-1.5 text-xs font-normal text-success-ink">−{formatMoney(night.discount, currency)}</span>}
                      {formatMoney(night.amount, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {/* Promosyon (modül 31): açılıştaki kopyanın adı ve indirimi; kuponla geldiyse kod. */}
            {detail.promotion && (
              <div className="mt-3 flex flex-col gap-0.5 rounded-item bg-canvas p-2.5 text-xs">
                <span className="flex justify-between gap-2">
                  <span>{t('reservations.detail.listPrice')}</span>
                  <span>{formatMoney(detail.promotion.listTotal, currency)}</span>
                </span>
                <span className="flex justify-between gap-2 font-semibold text-success-ink">
                  <span className="min-w-0">
                    {can(PERMISSIONS.PROMOTIONS_VIEW) ? (
                      <Link to={`/promosyonlar/${detail.promotion.id}`} className="underline-offset-2 hover:underline">{detail.promotion.name}</Link>
                    ) : (
                      detail.promotion.name
                    )}{' '}
                    ({detail.promotion.label}){detail.promotion.couponCode && <span className="font-mono"> · {detail.promotion.couponCode}</span>}
                  </span>
                  <span className="shrink-0">−{formatMoney(detail.discountTotal, currency)}</span>
                </span>
                {detail.promotion.bookedOn && <span className="text-ink-muted">{t('reservations.detail.bookedOn', { date: formatDate(detail.promotion.bookedOn) })}</span>}
              </div>
            )}
            <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3">
              <span className="font-semibold">{t('reservations.detail.total')}</span>
              <MoneyText value={detail.totalPrice} currency={currency} className="text-right text-lg font-bold" block />
            </div>
            {detail.priceMode === 'MANUAL' && (
              <p className="mt-1 text-xs text-warning-ink">{detail.splitPrice ? detail.priceNote : t('reservations.detail.manualPrice', { note: detail.priceNote })}</p>
            )}
            {detail.taxes.included.map((tax) => (
              <p key={tax.name} className="text-xs text-ink-muted">{t('reservations.detail.taxIncluded', { rate: tax.rate, name: tax.name, amount: formatMoney(tax.amount, currency) })}</p>
            ))}
            {detail.taxes.added.map((tax) => (
              <p key={tax.name} className="text-xs text-ink-muted">{t('reservations.detail.taxAdded', { rate: tax.rate, name: tax.name, amount: formatMoney(tax.amount, currency) })}</p>
            ))}
            {detail.cancellationPreview && (
              <p className="mt-2 text-xs text-ink-muted">
                {detail.cancellationPreview.freeUntil
                  ? detail.cancellationPreview.penaltyApplies
                    ? t('reservations.detail.penaltyNow', { fee: formatMoney(detail.cancellationPreview.fee, currency) })
                    : t('reservations.detail.freeCancelUntil', { date: formatDate(detail.cancellationPreview.freeUntil) })
                  : t('reservations.detail.noPenalty')}
              </p>
            )}
          </Card>
          {can(PERMISSIONS.FOLIO_VIEW) && <FolioSummaryCard reservationId={reservationId} />}
          {can(PERMISSIONS.FOLIO_VIEW) && !closed && <StayServicesCard reservationId={reservationId} currency={currency} />}
        </div>
      </div>

      {dialog === 'edit' && (
        <EditReservationDialog
          reservation={detail}
          onClose={() => setDialog(null)}
          onSaved={(updated) => {
            queryClient.setQueryData(reservationKeys.detail(reservationId), updated);
            refresh();
            setDialog(null);
          }}
          onError={onActionError}
        />
      )}
      {(dialog === 'cancel' || dialog === 'cancelGroup') && (
        <CancelReservationDialog
          reservation={detail}
          group={dialog === 'cancelGroup'}
          onClose={() => setDialog(null)}
          onDone={() => {
            refresh();
            setDialog(null);
          }}
          onError={onActionError}
        />
      )}
      {dialog === 'checkIn' && (
        <CheckInDialog
          reservationId={reservationId}
          problemRead={problemReadFor === reservationId}
          onClose={() => setDialog(null)}
          onDone={(updated) => {
            queryClient.setQueryData(reservationKeys.detail(reservationId), updated);
            refresh();
          }}
        />
      )}
      {dialog === 'checkOut' && (
        <CheckOutDialog
          reservationId={reservationId}
          onClose={() => setDialog(null)}
          onDone={(updated) => {
            queryClient.setQueryData(reservationKeys.detail(reservationId), updated);
            refresh();
          }}
        />
      )}
      {dialog === 'registrationCard' && <RegistrationCardDialog ids={[reservationId]} onClose={() => setDialog(null)} />}
      {dialog === 'noShow' && (
        <NoShowDialog
          reservation={detail}
          onClose={() => setDialog(null)}
          onDone={(updated) => {
            queryClient.setQueryData(reservationKeys.detail(reservationId), updated);
            refresh();
            setDialog(null);
          }}
          onError={onActionError}
        />
      )}
      {dialog === 'roomServiceLink' && <RoomServiceLinkDialog reservationId={reservationId} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog === 'confirm'}
        title={t('reservations.detail.confirmTitle')}
        message={t('reservations.detail.confirmMessage')}
        confirmLabel={t('reservations.detail.confirm')}
        confirmVariant="primary"
        confirmIcon="check"
        isPending={simpleAction.isPending}
        onConfirm={() => simpleAction.mutate({ path: 'confirm', success: t('reservations.detail.confirmed') })}
        onClose={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === 'reinstate'}
        title={t('reservations.detail.reinstateTitle')}
        message={t('reservations.detail.reinstateMessage')}
        confirmLabel={t('reservations.detail.reinstate')}
        confirmVariant="primary"
        confirmIcon="rotateCcw"
        isPending={simpleAction.isPending}
        onConfirm={() => simpleAction.mutate({ path: 'reinstate', success: t('reservations.detail.reinstated') })}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}

/** @param {{ label: string, children: React.ReactNode }} props */
function Field({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}

/**
 * Durum geçmişi (denetim izi), en yeni önce, "daha eski" ile.
 * @param {{ reservationId: string, timeZone: string, currency: string }} props
 */
function History({ reservationId, timeZone, currency }) {
  const t = useT();
  const can = useCan();
  const query = useInfiniteQuery({
    queryKey: reservationKeys.history(reservationId),
    queryFn: ({ pageParam }) => api(withQuery(`/reservations/${reservationId}/history`, { cursor: pageParam })),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Card
      title={t('reservations.history.title')}
      actions={
        can(PERMISSIONS.ACTIVITY_VIEW) ? (
          <Link
            to={`/aktivite/kayit/Reservation/${reservationId}`}
            className="inline-flex items-center gap-1.5 rounded-control border border-line px-3 py-1.5 text-xs font-semibold text-ink-soft hover:bg-black/[0.04] hover:text-ink"
            title={t('reservations.history.chainHint')}
          >
            <Icon name="link" className="size-3.5" />
            {t('reservations.history.chain')}
          </Link>
        ) : null
      }
    >
      {query.isPending && <Spinner className="py-6" />}
      {query.isError && (
        <Alert tone="danger" title={t('reservations.history.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      )}
      {query.data && items.length === 0 && <EmptyState icon="clock" title={t('reservations.history.empty')} />}
      <ol className="flex flex-col gap-3">
        {items.map((entry) => (
          <li key={entry.id} className="flex gap-3">
            <span className="mt-1 grid size-7 shrink-0 place-items-center rounded-full bg-canvas text-ink-muted">
              <Icon name={entry.action === 'CREATE' ? 'plus' : 'pencil'} className="size-3.5" />
            </span>
            <span className="flex flex-col text-sm">
              <span className="font-semibold text-ink">{describeEntry(entry, currency, t)}</span>
              <span className="text-xs text-ink-muted">{entry.actor} · {formatDateTime(entry.at, timeZone)}</span>
            </span>
          </li>
        ))}
      </ol>
      {query.hasNextPage && (
        <Button className="mt-3" variant="outline" size="sm" icon="arrowDown" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
          {query.isFetchingNextPage ? t('common.loading') : t('reservations.history.older')}
        </Button>
      )}
    </Card>
  );
}

/**
 * @param {{ action: string, before: any, after: any, changedFields: string[] }} entry
 * @param {string} currency
 * @param {(key: string, vars?: object) => string} t
 */
function describeEntry(entry, currency, t) {
  if (entry.action === 'CREATE') return t('reservations.history.created', { status: statusLabel(entry.after?.status) });
  const before = entry.before ?? {};
  const after = entry.after ?? {};
  if (before.status && after.status && before.status !== after.status) {
    const fee = after.status === 'CANCELLED' ? after.cancellationFee : after.status === 'NO_SHOW' ? after.noShowFee : null;
    const change = t('reservations.history.statusChange', { from: statusLabel(before.status), to: statusLabel(after.status) });
    return `${change}${fee ? ` · ${t('reservations.history.fee', { fee: formatMoney(fee, currency) })}` : ''}${after.feeWaived ? ` ${t('reservations.history.feeWaived')}` : ''}`;
  }
  // Rezervasyon uyarısı (paket A): yalnız `before` varsa kapatılmış, yalnız `after` varsa yeni yazılmıştır.
  if ('alert' in before || 'alert' in after) {
    if (!after.alert) return t('stay.history.alertClosed', { message: before.alert?.message ?? '' });
    return t(before.alert ? 'stay.history.alertChanged' : 'stay.history.alertAdded', { message: after.alert.message });
  }
  if ('shareId' in after) return t(after.shareId ? 'stay.history.shareJoined' : 'stay.history.shareLeft');
  const show = (field, value) => {
    if (value === null || value === undefined) return '—';
    if (field === 'marketSegment') return segmentLabel(value);
    if (field === 'vipLevel') return vipLabel(value);
    if (field === 'plannedPayment') return methodLabel(value);
    if (field === 'checkIn' || field === 'checkOut') return formatDate(value);
    if (field === 'totalPrice' || field === 'discountTotal') return formatMoney(value, currency);
    // Promosyon / kupon kimlik olarak tutulur: eklendi mi kaldırıldı mı yeter (ad, detayın fiyat kartında).
    if (field === 'promotionId' || field === 'couponId') return t('reservations.history.present');
    return String(value);
  };
  const fields = entry.changedFields.length ? entry.changedFields : Object.keys(after).filter((key) => HISTORY_FIELDS.has(key));
  const parts = fields
    .filter((field) => HISTORY_FIELDS.has(field) && !['roomTypeId', 'roomId', 'roomNumber'].includes(field))
    .map((field) => `${t(`reservations.historyField.${field}`)}: ${show(field, before[field])} → ${show(field, after[field])}`);
  if (fields.includes('roomTypeId')) parts.push(t('reservations.history.roomTypeChanged'));
  if (fields.includes('roomId') || 'roomNumber' in after) {
    parts.push(after.roomNumber ? t('reservations.history.room', { room: after.roomNumber }) : t('reservations.history.roomUnassigned'));
  }
  return parts.length ? parts.join(' · ') : t('reservations.history.updated');
}
