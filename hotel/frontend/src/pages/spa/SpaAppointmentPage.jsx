import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  SPA_PAYMENT_METHODS,
  spaAppointmentPriceSchema,
  spaCancelSchema,
  spaPaymentSchema,
  spaPaymentVoidSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, EmptyState, Icon, Input, Select, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { formatDateTime, formatMoney, formatPercent } from '../../lib/format.js';
import { PAYMENT_METHOD_ICONS, PAYMENT_STATUS_TONES, absolute, kindLabel, methodLabel, paymentStatusLabel } from '../../lib/payments.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { dayLabel, sessionPath, spaKeys } from '../../lib/spa.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { AppointmentStatusBadge, SlotPicker, genderTherapistLabel } from './SpaShared.jsx';

const POSTING_TONES = Object.freeze({ POSTED: 'success', MANUAL: 'warning', PENDING: 'neutral' });

/**
 * Randevunun sayfası (modül 57): kayıt, hesap (fiyat, borç, alınan, odaya yazılan, bakiye), ödeme satırları ve
 * işlemler. Her işlem randevunun gördüğümüz sürümüyle gider; kayıt bu arada değiştiyse sayfa yenilenir. Grup dersi
 * kaydında saat seansa bağlıdır (yeniden planlama yok).
 */
export function SpaAppointmentPage() {
  const t = useT();
  const { appointmentId } = useParams();
  const can = useCan();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: spaKeys.appointment(appointmentId), queryFn: () => api(`/spa/appointments/${appointmentId}`) });
  const [dialog, setDialog] = useState(null);

  /** İşlem bitince sayfanın verisi sunucunun döndüğüyle değişir; listeler ve takvim yenilenir. */
  const applied = (message) => (data) => {
    queryClient.setQueryData(spaKeys.appointment(appointmentId), data);
    queryClient.invalidateQueries({ queryKey: spaKeys.all });
    setDialog(null);
    if (message) toastSuccess(message);
  };
  const failed = (error) => {
    toastError(error.message);
    if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: spaKeys.appointment(appointmentId) });
  };
  const restore = useMutation({
    mutationFn: (body) => apiPost(`/spa/appointments/${appointmentId}/restore`, body),
    onSuccess: applied(t('spa.appointment.restored')),
    onError: failed,
  });
  const roomCharge = useMutation({
    mutationFn: (body) => apiPost(`/spa/appointments/${appointmentId}/room-charge`, body),
    onSuccess: applied(t('spa.appointment.chargedToRoom')),
    onError: failed,
  });

  if (!query.data) return <QueryFallback query={query} errorTitle={t('spa.appointment.notFound')} />;
  const { appointment, payments, roomCharges, summary, currency } = query.data;
  const money = (value) => formatMoney(value, currency);
  const open = appointment.status === 'BOOKED' || appointment.status === 'WAITLISTED';
  const closed = !open;
  const canBook = can(PERMISSIONS.SPA_BOOK);
  const canPay = can(PERMISSIONS.SPA_PAYMENT);
  const canSupervise = can(PERMISSIONS.SPA_SUPERVISE);
  const balance = Number(appointment.balance);
  const noDeskMoney = Number(summary.postedNet) === 0 && Number(summary.pendingPayments) === 0 && Number(summary.pendingRefunds) === 0;
  const canChargeRoom = closed && Number(appointment.amountDue) > 0 && Number(appointment.roomChargeTotal) === 0 && noDeskMoney && appointment.inHouse;
  const context = { appointment, summary, currency, money, applied, failed, onClose: () => setDialog(null) };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to={appointment.sessionId ? sessionPath(appointment.sessionId) : '/spa/randevular'} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-ink">
            <Icon name="arrowLeft" className="size-4" /> {appointment.sessionId ? t('spa.appointment.backToSession') : t('spa.layout.appointments')}
          </Link>
          <h2 className="mt-1 flex flex-wrap items-center gap-2 text-xl font-bold text-ink">
            {appointment.customerName}
            <AppointmentStatusBadge status={appointment.status} />
            {appointment.source === 'PORTAL' && <Badge tone="sky">{t('spa.source.PORTAL')}</Badge>}
          </h2>
          <p className="text-sm text-ink-soft">
            {appointment.code} · {appointment.serviceName} · {dayLabel(appointment.day)} {appointment.time}–{appointment.endTime}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {open && canBook && !appointment.sessionId && (
            <Button type="button" variant="outline" icon="calendar" onClick={() => setDialog('move')}>
              {t('spa.appointment.reschedule')}
            </Button>
          )}
          {appointment.status === 'BOOKED' && canBook && (
            <Button type="button" icon="check" onClick={() => setDialog('complete')} disabled={!appointment.started} title={appointment.started ? undefined : t('spa.appointment.completeLater')}>
              {appointment.sessionId ? t('spa.appointment.attended') : t('spa.appointment.complete')}
            </Button>
          )}
          {appointment.status === 'BOOKED' && canBook && appointment.started && (
            <Button type="button" variant="outline" icon="alertCircle" onClick={() => setDialog('no-show')}>
              {t('spa.common.noShow')}
            </Button>
          )}
          {open && canBook && (
            <Button type="button" variant="outline" icon="close" onClick={() => setDialog('cancel')}>
              {t('spa.appointment.cancel')}
            </Button>
          )}
          {closed && canBook && (
            <Button
              type="button"
              variant="outline"
              icon="rotateCcw"
              onClick={() => restore.mutate({ expectedUpdatedAt: appointment.updatedAt })}
              disabled={restore.isPending || Boolean(summary.restoreBlock)}
              title={summary.restoreBlock ?? t('spa.appointment.restoreHint')}
            >
              {t('spa.appointment.restore')}
            </Button>
          )}
        </div>
      </div>

      {appointment.status === 'WAITLISTED' && <Alert tone="warning">{t('spa.appointment.waitlistedNote')}</Alert>}
      {closed && balance > 0 && (
        <Alert tone="warning" title={t('spa.appointment.unpaidBalance', { amount: money(appointment.balance) })}>
          {canChargeRoom ? t('spa.appointment.unpaidInHouse') : t('spa.appointment.unpaidDesk')}
        </Alert>
      )}
      {balance < 0 && closed && (
        <Alert tone="info" title={t('spa.appointment.overpaid', { amount: money(absolute(appointment.balance)) })}>
          {t('spa.appointment.overpaidBody')}
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('spa.appointment.cardTitle')}>
          <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-sm">
            <Row label={t('spa.common.service')}>
              {appointment.serviceName} <span className="text-ink-muted">· {t(`spa.category.${appointment.category}`, appointment.category)} · {t('spa.common.minutes', { minutes: appointment.durationMinutes })}</span>
            </Row>
            <Row label={t('spa.shared.guest')}>
              {appointment.customerName}
              {appointment.guestCount > 1 ? ` · ${t('spa.common.guests', { count: appointment.guestCount })}` : ''}
              {appointment.reservation ? (
                <span className="block text-xs text-ink-muted">
                  {appointment.reservation.confirmationCode}
                  {appointment.reservation.roomNumber ? ` · ${t('spa.common.roomLower', { room: appointment.reservation.roomNumber })}` : ''} ·{' '}
                  {appointment.inHouse ? t('spa.appointment.inHouse') : appointment.reservation.status === 'CHECKED_OUT' ? t('spa.appointment.checkedOut') : t('spa.shared.notArrivedLower')}
                </span>
              ) : (
                <span className="block text-xs text-ink-muted">{t('spa.shared.kindWalkIn')}{appointment.customerPhone ? ` · ${appointment.customerPhone}` : ''}</span>
              )}
            </Row>
            <Row label={appointment.sessionId ? t('spa.common.instructor') : t('spa.common.therapist')}>{appointment.therapists.length ? appointment.therapists.map((item) => item.name).join(', ') : '—'}</Row>
            <Row label={appointment.sessionId ? t('spa.common.studio') : t('spa.calendar.room')}>{appointment.room?.name ?? '—'}</Row>
            {appointment.therapistPreference && <Row label={t('spa.appointment.preference')}>{genderTherapistLabel(t, appointment.therapistPreference)}</Row>}
            {appointment.note && <Row label={t('spa.common.note')}>{appointment.note}</Row>}
            <Row label={t('spa.appointment.createdBy')}>
              {appointment.createdBy} · {formatDateTime(appointment.createdAt)}
            </Row>
            {appointment.completedAt && (
              <Row label={t('spa.appointment.completedBy')}>
                {appointment.completedBy} · {formatDateTime(appointment.completedAt)}
              </Row>
            )}
            {appointment.cancelledAt && (
              <Row label={appointment.status === 'NO_SHOW' ? t('spa.common.noShow') : t('spa.common.cancelled')}>
                {appointment.cancelledBy} · {formatDateTime(appointment.cancelledAt)}
                <span className="block text-xs text-ink-muted">{appointment.cancelReason}</span>
              </Row>
            )}
          </dl>
        </Card>

        <Card
          title={t('spa.appointment.accountTitle')}
          actions={
            <div className="flex flex-wrap gap-2">
              {canSupervise && (appointment.status === 'BOOKED' || (appointment.status === 'COMPLETED' && Number(appointment.roomChargeTotal) === 0)) && (
                <Button type="button" size="sm" variant="outline" icon="pencil" onClick={() => setDialog('price')}>
                  {t('spa.appointment.price')}
                </Button>
              )}
              {canChargeRoom && canBook && (
                <Button type="button" size="sm" variant="outline" icon="bed" onClick={() => roomCharge.mutate({ requestId: crypto.randomUUID(), expectedUpdatedAt: appointment.updatedAt })} disabled={roomCharge.isPending}>
                  {t('spa.appointment.chargeRoom')}
                </Button>
              )}
              {canPay && Number(summary.payable) > 0 && (
                <Button type="button" size="sm" icon="wallet" onClick={() => setDialog('pay')}>
                  {t('spa.appointment.payment')}
                </Button>
              )}
              {canPay && Number(summary.refundable) > 0 && (
                <Button type="button" size="sm" variant="outline" icon="rotateCcw" onClick={() => setDialog('refund')}>
                  {t('spa.appointment.refund')}
                </Button>
              )}
            </div>
          }
        >
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-sm">
            <Row label={t('spa.appointment.price')} plain>
              <span className="tabular-nums">{money(appointment.priceTotal)}</span>
              {appointment.price !== appointment.listPrice && (
                <span className="block text-right text-xs text-ink-muted">
                  {t('spa.appointment.listPriceNote', { amount: money(appointment.listPrice), reason: appointment.priceReason, by: appointment.priceBy })}
                </span>
              )}
            </Row>
            {closed && (
              <Row label={appointment.status === 'COMPLETED' ? t('spa.appointment.due') : t('spa.appointment.feeRow', { pct: formatPercent(Number(appointment.feePct ?? 0)) })} plain>
                <span className="tabular-nums">{money(appointment.totalDue)}</span>
                {appointment.feeWaivedBy && (
                  <span className="block text-right text-xs text-ink-muted">
                    {t('spa.appointment.feeWaived', { reason: appointment.feeWaiveReason, by: appointment.feeWaivedBy })}
                  </span>
                )}
              </Row>
            )}
            <Row label={open ? t('spa.appointment.prepaidDesk') : t('spa.appointment.paidDesk')} plain>
              <span className="tabular-nums">{money(appointment.paidTotal)}</span>
            </Row>
            {Number(appointment.roomChargeTotal) > 0 && (
              <Row label={t('spa.appointment.chargedRoom')} plain>
                <span className="tabular-nums">{money(appointment.roomChargeTotal)}</span>
              </Row>
            )}
            {closed && (
              <Row label={t('spa.appointment.balance')} plain>
                <strong className={`tabular-nums ${balance > 0 ? 'text-warning-ink' : balance < 0 ? 'text-info-ink' : 'text-ink'}`}>{money(appointment.balance)}</strong>
              </Row>
            )}
            {open && appointment.cancelFee && Number(appointment.cancelFee.total) > 0 && (
              <Row label={t('spa.appointment.ifCancelledNow')} plain>
                <span className="tabular-nums text-warning-ink">
                  {t('spa.appointment.cancelFeeNow', { amount: money(appointment.cancelFee.total), pct: formatPercent(Number(appointment.cancelFee.pct)) })}
                </span>
              </Row>
            )}
          </dl>
          {roomCharges.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1.5 border-t border-line pt-3 text-sm">
              {roomCharges.map((charge) => (
                <li key={charge.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {t('spa.shared.room', { room: charge.roomNumber })} · {charge.guestName} · <span className="tabular-nums">{money(charge.total)}</span>
                    <span className="block text-xs text-ink-muted">
                      {charge.chargedBy} · {formatDateTime(charge.chargedAt)}
                    </span>
                  </span>
                  <Badge tone={POSTING_TONES[charge.posting.status]}>{t(`spa.appointment.posting.${charge.posting.status}`)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title={t('spa.appointment.deskTitle')} description={t('spa.appointment.deskDescription')}>
        {payments.length === 0 ? (
          <EmptyState icon="wallet" title={t('spa.appointment.deskEmpty')} description={Number(appointment.roomChargeTotal) > 0 ? t('spa.appointment.deskEmptyRoom') : t('spa.appointment.deskEmptyHint')} />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-bold">{t('spa.appointment.colKind')}</th>
                  <th scope="col" className="px-3 py-2 font-bold">{t('spa.appointment.colMethod')}</th>
                  <th scope="col" className="px-3 py-2 text-right font-bold">{t('spa.common.amount')}</th>
                  <th scope="col" className="px-3 py-2 font-bold">{t('spa.common.status')}</th>
                  <th scope="col" className="px-3 py-2 font-bold">{t('spa.appointment.colReceivedBy')}</th>
                  <th scope="col" className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {payments.map((row) => (
                  <tr key={row.id} className={row.voided || row.status === 'DECLINED' ? 'text-ink-muted' : ''}>
                    <td className="px-3 py-2 font-semibold">
                      {kindLabel(row.kind)}
                      {row.note && <span className="block text-xs font-normal text-ink-muted">{row.note}</span>}
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5">
                        <Icon name={PAYMENT_METHOD_ICONS[row.method] ?? 'wallet'} className="size-4 text-ink-muted" /> {methodLabel(row.method)}
                      </span>
                      {row.reference && <span className="block text-xs text-ink-muted">{row.reference}</span>}
                    </td>
                    <td className={`px-3 py-2 text-right tabular-nums ${row.voided ? 'line-through' : ''}`}>{money(row.amount)}</td>
                    <td className="px-3 py-2">
                      <Badge tone={row.voided ? 'neutral' : PAYMENT_STATUS_TONES[row.status]}>{row.voided ? t('spa.appointment.voided') : paymentStatusLabel(row.status)}</Badge>
                      {row.voidPending && <span className="block text-xs text-warning-ink">{t('spa.appointment.voidPending')}</span>}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {row.receivedBy}
                      <span className="block text-ink-muted">{formatDateTime(row.receivedAt)}</span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {canPay && row.kind !== 'REVERSAL' && row.status === 'POSTED' && !row.voided && !row.voidPending && (
                        <Button type="button" size="sm" variant="ghost" onClick={() => setDialog({ void: row })}>
                          {t('spa.appointment.wrongEntry')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <MoveDialog open={dialog === 'move'} {...context} />
      <CompleteDialog open={dialog === 'complete'} canChargeRoom={appointment.inHouse && noDeskMoney && Number(appointment.price) > 0} {...context} />
      <CloseDialog open={dialog === 'cancel' || dialog === 'no-show'} outcome={dialog === 'no-show' ? 'no-show' : 'cancel'} canWaive={canSupervise} {...context} />
      <PriceDialog open={dialog === 'price'} {...context} />
      <PaymentDialog open={dialog === 'pay' || dialog === 'refund'} kind={dialog === 'refund' ? 'REFUND' : 'PAYMENT'} {...context} />
      <VoidDialog payment={dialog?.void ?? null} {...context} />
    </div>
  );
}

/** @param {{ label: string, plain?: boolean, children: React.ReactNode }} props */
function Row({ label, plain = false, children }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className={plain ? 'text-right text-ink' : 'min-w-0 text-ink'}>{children}</dd>
    </>
  );
}

/** Ortak pencere altlığı: vazgeç + gönder. */
function DialogFooter({ form, busy, onClose, label, icon = 'check', variant = 'primary' }) {
  const t = useT();
  return (
    <>
      <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
        {t('common.cancel')}
      </Button>
      <Button type="submit" form={form} icon={icon} variant={variant} disabled={busy}>
        {busy ? t('spa.appointment.processing') : label}
      </Button>
    </>
  );
}

/** Yeniden planlama: gün, boş saat ve terapist (aynı kalsın / uygun olan atansın / seçilen). */
function MoveDialog({ open, appointment, applied, failed, onClose }) {
  const t = useT();
  const setup = useQuery({ queryKey: spaKeys.setup, queryFn: () => api('/spa/setup'), enabled: open });
  const single = appointment.therapists.length === 1;
  const [form, setForm] = useState({ day: appointment.day, time: '', therapist: 'KEEP' });
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) {
      setForm({ day: appointment.day, time: '', therapist: 'KEEP' });
      setError('');
    }
  }, [open, appointment.day]);
  const eligible = useMemo(() => {
    const service = setup.data?.services.find((item) => item.id === appointment.serviceId);
    return (setup.data?.therapists ?? []).filter((therapist) => therapist.isActive && (service ? service.therapistIds.includes(therapist.id) : true));
  }, [setup.data, appointment.serviceId]);
  const move = useMutation({
    mutationFn: (body) => apiPut(`/spa/appointments/${appointment.id}`, body),
    onSuccess: applied(t('spa.appointment.moved')),
    onError: (issue) => {
      setForm((current) => ({ ...current, time: '' }));
      failed(issue);
    },
  });
  // Boş saatler: aynı terapist kalacaksa onun, seçildiyse seçilenin, otomatikte herhangi birinin.
  const therapistId = !single ? '' : form.therapist === 'KEEP' ? appointment.therapists[0].id : form.therapist === 'AUTO' ? '' : form.therapist;
  function submit(event) {
    event.preventDefault();
    if (!form.time) {
      setError(t('spa.common.pickSlot'));
      return;
    }
    move.mutate({
      expectedUpdatedAt: appointment.updatedAt,
      startsAt: `${form.day}T${form.time}`,
      ...(form.therapist === 'KEEP' ? {} : { therapistIds: form.therapist === 'AUTO' ? null : [form.therapist] }),
    });
  }
  return (
    <Modal open={open} title={t('spa.appointment.moveTitle')} onClose={move.isPending ? () => {} : onClose} size="lg" footer={<DialogFooter form="spa-move-form" busy={move.isPending} onClose={onClose} label={t('spa.appointment.move')} />}>
      <form id="spa-move-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-ink-soft">
          {t('spa.appointment.moveNow')} {dayLabel(appointment.day)} {appointment.time} · {appointment.therapists.map((item) => item.name).join(', ') || t('spa.appointment.noTherapistLower')}
          {appointment.room ? ` · ${appointment.room.name}` : ''}. {t('spa.appointment.moveRoomNote')}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={t('spa.common.day')} type="date" min={setup.data?.today} value={form.day} onChange={(event) => setForm((current) => ({ ...current, day: event.target.value, time: '' }))} disabled={move.isPending} />
          {single && (
            <Select
              label={t('spa.common.therapist')}
              value={form.therapist}
              onChange={(event) => setForm((current) => ({ ...current, therapist: event.target.value, time: '' }))}
              disabled={move.isPending}
              options={[
                { value: 'KEEP', label: t('spa.appointment.keepTherapist', { name: appointment.therapists[0].name }) },
                { value: 'AUTO', label: t('spa.common.autoAssign') },
                ...eligible.filter((therapist) => therapist.id !== appointment.therapists[0].id).map((therapist) => ({ value: therapist.id, label: therapist.name })),
              ]}
            />
          )}
        </div>
        <SlotPicker serviceId={appointment.serviceId} day={form.day} therapistId={therapistId} ignoreAppointmentId={appointment.id} value={form.time} onChange={(time) => setForm((current) => ({ ...current, time }))} error={error} />
      </form>
    </Modal>
  );
}

/** Tamamlama: ücret oda hesabına mı, spa kasasına mı. */
function CompleteDialog({ open, appointment, canChargeRoom, money, applied, failed, onClose }) {
  const t = useT();
  const [settle, setSettle] = useState('DESK');
  useEffect(() => {
    if (open) setSettle(canChargeRoom ? 'ROOM' : 'DESK');
  }, [open, canChargeRoom]);
  const complete = useMutation({
    mutationFn: (body) => apiPost(`/spa/appointments/${appointment.id}/complete`, body),
    onSuccess: applied(appointment.sessionId ? t('spa.appointment.attendanceDone') : t('spa.appointment.completed')),
    onError: failed,
  });
  const free = Number(appointment.price) === 0;
  return (
    <Modal
      open={open}
      title={appointment.sessionId ? t('spa.appointment.attendanceTitle') : t('spa.appointment.completeTitle')}
      onClose={complete.isPending ? () => {} : onClose}
      size="sm"
      footer={<DialogFooter form="spa-complete-form" busy={complete.isPending} onClose={onClose} label={t('spa.appointment.complete')} />}
    >
      <form
        id="spa-complete-form"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          complete.mutate({ expectedUpdatedAt: appointment.updatedAt, settle });
        }}
      >
        <p className="text-sm text-ink-soft">
          {appointment.serviceName} · {appointment.customerName}. {t('spa.appointment.chargeLabel')} <strong className="text-ink">{money(appointment.priceTotal)}</strong>
          {Number(appointment.paidTotal) > 0 ? ` ${t('spa.appointment.prepaidDeducted', { amount: money(appointment.paidTotal) })}` : ''}
        </p>
        {free ? (
          <Alert tone="info">{t('spa.appointment.free')}</Alert>
        ) : (
          <>
            <ChoiceChips
              label={t('spa.appointment.settleLabel')}
              options={[
                { value: 'ROOM', label: t('spa.settleMode.ROOM') },
                { value: 'DESK', label: t('spa.settleMode.DESK') },
              ].filter((option) => option.value === 'DESK' || canChargeRoom)}
              value={settle}
              onChange={setSettle}
              required
            />
            {!canChargeRoom && (
              <p className="text-xs text-ink-muted">
                {appointment.inHouse ? t('spa.appointment.settleDeskPaid') : t('spa.appointment.settleNotInHouse')}
              </p>
            )}
          </>
        )}
      </form>
    </Modal>
  );
}

/** İptal / gelmedi: gerekçe; yetkili bedeli gerekçeyle silebilir. */
function CloseDialog({ open, outcome, appointment, canWaive, money, applied, failed, onClose }) {
  const t = useT();
  const noShow = outcome === 'no-show';
  const [form, setForm] = useState({ reason: '', waiveFee: false, waiveReason: '' });
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (open) {
      setForm({ reason: noShow ? t('spa.appointment.noShowReason') : '', waiveFee: false, waiveReason: '' });
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dil değişince ağaç yeniden kurulur
  }, [open, noShow]);
  const close = useMutation({
    mutationFn: (body) => apiPost(`/spa/appointments/${appointment.id}/${outcome}`, body),
    onSuccess: applied(noShow ? t('spa.appointment.markedNoShow') : t('spa.appointment.cancelled')),
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      failed(error);
    },
  });
  const fee = appointment.cancelFee && Number(appointment.cancelFee.total) > 0 ? appointment.cancelFee : null;
  const waitlisted = appointment.status === 'WAITLISTED';
  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: appointment.updatedAt, reason: form.reason, waiveFee: form.waiveFee, waiveReason: form.waiveFee ? form.waiveReason : null };
    const checked = validateWith(spaCancelSchema, body);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) close.mutate(body);
  }
  return (
    <Modal
      open={open}
      title={noShow ? t('spa.appointment.noShowTitle') : t('spa.appointment.cancelTitle')}
      onClose={close.isPending ? () => {} : onClose}
      footer={<DialogFooter form="spa-close-form" busy={close.isPending} onClose={onClose} label={noShow ? t('spa.appointment.markNoShow') : t('spa.appointment.cancel')} variant="danger" icon={noShow ? 'alertCircle' : 'close'} />}
    >
      <form id="spa-close-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        {waitlisted ? (
          <Alert tone="info">{t('spa.appointment.waitlistCancelFree')}</Alert>
        ) : noShow ? (
          <Alert tone="warning">{t('spa.appointment.noShowFeeNote')}</Alert>
        ) : fee ? (
          <Alert tone="warning" title={t('spa.appointment.lateFeeTitle', { amount: money(fee.total), pct: formatPercent(Number(fee.pct)) })}>
            {t('spa.appointment.lateFeeBody')}
          </Alert>
        ) : (
          <Alert tone="info">{t('spa.appointment.freeCancel')}</Alert>
        )}
        <Textarea label={t('spa.appointment.reason')} rows={2} value={form.reason} onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))} error={errors.reason} disabled={close.isPending} />
        {canWaive && !waitlisted && (noShow || fee) && (
          <>
            <Checkbox label={t('spa.appointment.waiveFee')} hint={t('spa.appointment.waiveFeeHint')} checked={form.waiveFee} onChange={(event) => setForm((current) => ({ ...current, waiveFee: event.target.checked }))} disabled={close.isPending} />
            {form.waiveFee && <Input label={t('spa.appointment.waiveReason')} value={form.waiveReason} onChange={(event) => setForm((current) => ({ ...current, waiveReason: event.target.value }))} error={errors.waiveReason} disabled={close.isPending} />}
          </>
        )}
      </form>
    </Modal>
  );
}

/** Fiyatı elle belirleme (ikram, paket, VIP). */
function PriceDialog({ open, appointment, money, applied, failed, onClose }) {
  const t = useT();
  const [form, setForm] = useState({ price: '', reason: '' });
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (open) {
      setForm({ price: appointment.price, reason: '' });
      setErrors({});
    }
  }, [open, appointment.price]);
  const save = useMutation({
    mutationFn: (body) => apiPost(`/spa/appointments/${appointment.id}/price`, body),
    onSuccess: applied(t('spa.appointment.priceUpdated')),
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      failed(error);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: appointment.updatedAt, price: form.price, reason: form.reason };
    const checked = validateWith(spaAppointmentPriceSchema, body);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) save.mutate(body);
  }
  return (
    <Modal open={open} title={t('spa.appointment.priceTitle')} onClose={save.isPending ? () => {} : onClose} size="sm" footer={<DialogFooter form="spa-price-form" busy={save.isPending} onClose={onClose} label={t('common.save')} />}>
      <form id="spa-price-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        <p className="text-sm text-ink-soft">{t('spa.appointment.priceNote', { amount: money(appointment.listPrice) })}</p>
        {appointment.status === 'COMPLETED' && (
          <Alert tone="info">{t('spa.appointment.priceCompletedNote')}</Alert>
        )}
        <Input label={t('spa.appointment.price')} inputMode="decimal" value={form.price} onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))} error={errors.price} disabled={save.isPending} />
        <Input label={t('spa.appointment.reason')} value={form.reason} onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))} error={errors.reason} disabled={save.isPending} placeholder={t('spa.appointment.pricePlaceholder')} />
      </form>
    </Modal>
  );
}

/** Tahsilat ya da iade. */
function PaymentDialog({ open, kind, appointment, summary, money, applied, failed, onClose }) {
  const t = useT();
  const refund = kind === 'REFUND';
  const methodOptions = SPA_PAYMENT_METHODS.map((value) => ({ value, label: methodLabel(value) }));
  const limit = refund ? summary.refundable : summary.payable;
  const [form, setForm] = useState({ method: 'CASH', amount: '', reference: '', note: '' });
  const [errors, setErrors] = useState({});
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    if (open) {
      setForm({ method: 'CASH', amount: limit, reference: '', note: '' });
      setErrors({});
      setRequestId(crypto.randomUUID());
    }
  }, [open, limit]);
  const pay = useMutation({
    mutationFn: (body) => apiPost(`/spa/appointments/${appointment.id}/payments`, body),
    onSuccess: (data) => {
      const row = data.payments.find((item) => item.id === data.paymentId);
      applied(row?.status === 'PENDING' ? t('spa.appointment.sentForApproval') : refund ? t('spa.appointment.refunded') : t('spa.appointment.paid'))(data);
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      failed(error);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { requestId, kind, method: form.method, amount: form.amount, reference: form.reference, note: form.note };
    const checked = validateWith(spaPaymentSchema, body);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) pay.mutate(body);
  }
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  return (
    <Modal open={open} title={refund ? t('spa.appointment.refund') : t('spa.appointment.payment')} onClose={pay.isPending ? () => {} : onClose} size="sm" footer={<DialogFooter form="spa-payment-form" busy={pay.isPending} onClose={onClose} label={refund ? t('spa.appointment.refundSubmit') : t('spa.appointment.paySubmit')} />}>
      <form id="spa-payment-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        <p className="text-sm text-ink-soft">
          {refund ? t('spa.appointment.refundable') : appointment.status === 'BOOKED' ? t('spa.appointment.prepayable') : t('spa.appointment.remaining')}: <strong className="text-ink">{money(limit)}</strong>
          {refund ? `. ${t('spa.appointment.refundApprovalNote')}` : ''}
        </p>
        <ChoiceChips label={t('spa.appointment.colMethod')} options={methodOptions} value={form.method} onChange={(method) => setForm((current) => ({ ...current, method }))} required disabled={pay.isPending} />
        <Input label={t('spa.common.amount')} inputMode="decimal" value={form.amount} onChange={set('amount')} error={errors.amount} disabled={pay.isPending} />
        {form.method === 'CARD' && <Input label={t('spa.appointment.slip')} value={form.reference} onChange={set('reference')} error={errors.reference} disabled={pay.isPending} />}
        <Input label={refund ? t('spa.appointment.refundReason') : t('spa.common.noteOptional')} value={form.note} onChange={set('note')} error={errors.note} disabled={pay.isPending} />
      </form>
    </Modal>
  );
}

/** Hatalı girişin iptali (onaya gider). */
function VoidDialog({ payment, appointment, money, applied, failed, onClose }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  useEffect(() => {
    setReason('');
    setErrors({});
  }, [payment?.id]);
  const request = useMutation({
    mutationFn: (body) => apiPost(`/spa/appointments/${appointment.id}/payments/${payment.id}/void`, body),
    onSuccess: applied(t('spa.appointment.voidRequested')),
    onError: failed,
  });
  // Vurgulu kelime cümlenin içinde: çeviri `{refund}` yerinden bölünür.
  const voidHint = t('spa.appointment.voidHint').split('{refund}');
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(spaPaymentVoidSchema, { reason });
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) request.mutate({ reason });
  }
  return (
    <Modal open={Boolean(payment)} title={t('spa.appointment.voidTitle')} onClose={request.isPending ? () => {} : onClose} size="sm" footer={<DialogFooter form="spa-void-form" busy={request.isPending} onClose={onClose} label={t('spa.appointment.voidSubmit')} variant="danger" icon="trash" />}>
      <form id="spa-void-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        {payment && (
          <p className="text-sm text-ink-soft">
            {kindLabel(payment.kind)} {money(absolute(payment.amount))} · {methodLabel(payment.method)}. {voidHint[0]}
            <strong>{t('spa.appointment.voidHintRefund')}</strong>
            {voidHint[1]}
          </p>
        )}
        <Textarea label={t('spa.common.cancelReason')} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} disabled={request.isPending} />
      </form>
    </Modal>
  );
}
