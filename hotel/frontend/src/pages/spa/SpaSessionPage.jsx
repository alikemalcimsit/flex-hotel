import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SPA_MAX_ENROLL_GUESTS, SPA_SESSION_STATUS_TONES, spaEnrollSchema, spaSessionCancelSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, EmptyState, Icon, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { appointmentPath, dayLabel, spaKeys } from '../../lib/spa.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { AppointmentStatusBadge, CustomerField, customerPayload, emptyCustomer } from './SpaShared.jsx';

/**
 * Grup dersinin seansı (modül 57): kayıtlar (asıl, yedek, kapananlar), kayıt ekleme, seansı düzenleme / iptal etme ve
 * dersi tamamlama. Tamamlamak asıl listedekilerin ücretini işler (oteldeki misafirin odasına, diğerlerinin bakiyesine);
 * kalabalık derste iş parça parça yürür ve ekran kendiliğinden devam eder. Kayıt satırı kaydın sayfasını (ödeme,
 * gelmedi, iptal) açar.
 */
export function SpaSessionPage() {
  const t = useT();
  const { sessionId } = useParams();
  const can = useCan();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: spaKeys.session(sessionId), queryFn: () => api(`/spa/sessions/${sessionId}`) });
  const [dialog, setDialog] = useState(null);
  const [progress, setProgress] = useState(null);

  const applied = (message) => (data) => {
    queryClient.setQueryData(spaKeys.session(sessionId), { session: data.session, enrollments: data.enrollments, currency: data.currency });
    queryClient.invalidateQueries({ queryKey: spaKeys.all });
    setDialog(null);
    if (message) toastSuccess(typeof message === 'function' ? message(data) : message);
  };
  const failed = (error) => {
    toastError(error.message);
    if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: spaKeys.session(sessionId) });
  };

  /** Dersi tamamla: sunucu süre bütçesiyle çalışır; kalan varsa aynı istek yinelenir. */
  const complete = useMutation({
    mutationFn: async (expectedUpdatedAt) => {
      let totals = { completed: 0, charged: 0, failed: [] };
      for (;;) {
        const data = await apiPost(`/spa/sessions/${sessionId}/complete`, { expectedUpdatedAt });
        totals = { completed: totals.completed + data.completed, charged: totals.charged + data.charged, failed: [...totals.failed, ...data.failed] };
        setProgress({ ...totals, pending: data.pending });
        // Bütçe dolduysa kalanlar için yinele; ilerleme yoksa (hepsi hata) dur.
        if (!data.pending || data.completed === 0) return { ...data, ...totals };
      }
    },
    onSuccess: (data) => {
      applied()(data);
      setProgress(null);
      if (data.failed.length) toastError(t('spa.session.completeFailed', { count: data.failed.length, message: data.failed[0].message }));
      else toastSuccess(t('spa.session.completeDone', { completed: data.completed, charged: data.charged }));
    },
    onError: (error) => {
      setProgress(null);
      failed(error);
    },
  });

  if (!query.data) return <QueryFallback query={query} errorTitle={t('spa.session.notFound')} />;
  const { session, enrollments, currency } = query.data;
  const money = (value) => formatMoney(value, currency);
  const scheduled = session.status === 'SCHEDULED';
  const canBook = can(PERMISSIONS.SPA_BOOK);
  const canSetup = can(PERMISSIONS.SPA_SETUP);
  const context = { session, applied, failed, onClose: () => setDialog(null) };
  const openBalances = enrollments.filter((row) => !['BOOKED', 'WAITLISTED'].includes(row.status) && Number(row.balance) !== 0).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to="/spa/dersler" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-ink">
            <Icon name="arrowLeft" className="size-4" /> {t('spa.layout.sessions')}
          </Link>
          <h2 className="mt-1 flex flex-wrap items-center gap-2 text-xl font-bold text-ink">
            {session.serviceName}
            <Badge tone={SPA_SESSION_STATUS_TONES[session.status]}>{t(`spa.sessionStatus.${session.status}`)}</Badge>
          </h2>
          <p className="text-sm text-ink-soft">
            {dayLabel(session.day)} {session.time}–{session.endTime} · {session.instructor?.name ?? t('spa.session.noInstructorLower')}
            {session.room ? ` · ${session.room.name}` : ''} · {t('spa.session.perPersonPrice', { amount: money(session.priceTotal) })}
          </p>
          {session.note && <p className="text-sm text-ink-muted">{session.note}</p>}
        </div>
        {scheduled && (
          <div className="flex flex-wrap gap-2">
            {canBook && (
              <Button type="button" icon="plus" onClick={() => setDialog('enroll')}>
                {t('spa.session.enroll')}
              </Button>
            )}
            {canBook && (
              <Button type="button" variant="outline" icon="checkCheck" onClick={() => complete.mutate(session.updatedAt)} disabled={!session.started || complete.isPending} title={session.started ? undefined : t('spa.session.completeLater')}>
                {complete.isPending ? t('spa.session.completing') : t('spa.session.complete')}
              </Button>
            )}
            {canSetup && (
              <Button type="button" variant="outline" icon="pencil" onClick={() => setDialog('edit')}>
                {t('spa.session.edit')}
              </Button>
            )}
            {canSetup && (
              <Button type="button" variant="outline" icon="close" onClick={() => setDialog('cancel')}>
                {t('spa.session.cancelTitle')}
              </Button>
            )}
          </div>
        )}
      </div>

      {progress && (
        <Alert tone="info">
          {progress.pending ? t('spa.session.progressPending', { completed: progress.completed, pending: progress.pending }) : t('spa.session.progress', { completed: progress.completed })}
        </Alert>
      )}
      {session.status === 'CANCELLED' && (
        <Alert tone="warning" title={t('spa.session.cancelledTitle')}>
          {session.cancelReason} ({session.cancelledBy}). {t('spa.session.cancelledBody')}
        </Alert>
      )}
      {session.status === 'COMPLETED' && enrollments.some((row) => row.status === 'BOOKED') && (
        <Alert tone="warning" action={canBook && <Button type="button" size="sm" variant="outline" onClick={() => complete.mutate(session.updatedAt)} disabled={complete.isPending}>{t('spa.session.processRemaining')}</Button>}>
          {t('spa.session.remainingBody')}
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryTile label={t('spa.session.mainList')} value={session.bookedCount} hint={t('spa.session.capacityHint', { capacity: session.capacity })} icon="users" />
        <SummaryTile label={t('spa.session.freePlaces')} value={session.free} hint={session.free ? t('spa.session.canEnroll') : t('spa.common.full')} icon="plus" />
        <SummaryTile label={t('spa.session.waitlist')} value={session.waitlistCount} hint={t('spa.session.waitlistHint')} icon="clock" tone={session.waitlistCount ? 'warning' : 'neutral'} />
        <SummaryTile label={t('spa.common.openBalance')} value={openBalances} hint={t('spa.session.openBalanceHint')} icon="wallet" tone={openBalances ? 'warning' : 'neutral'} />
      </div>

      <Card title={t('spa.session.enrollmentsTitle')} description={t('spa.session.enrollmentsDescription')}>
        {enrollments.length === 0 ? (
          <EmptyState icon="users" title={t('spa.session.emptyTitle')} description={scheduled ? t('spa.session.emptyScheduled') : t('spa.session.emptyClosed')} />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-bold">{t('spa.shared.guest')}</th>
                  <th scope="col" className="px-3 py-2 font-bold">{t('spa.session.colGuests')}</th>
                  <th scope="col" className="px-3 py-2 font-bold">{t('spa.common.status')}</th>
                  <th scope="col" className="px-3 py-2 text-right font-bold">{t('spa.common.amount')}</th>
                  <th scope="col" className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {enrollments.map((row) => {
                  const closed = !['BOOKED', 'WAITLISTED'].includes(row.status);
                  const balance = Number(row.balance);
                  return (
                    <tr key={row.id} className={row.status === 'CANCELLED' ? 'text-ink-muted' : ''}>
                      <td className="px-3 py-2">
                        <Link to={appointmentPath(row.id)} className="font-semibold text-ink hover:underline">
                          {row.customerName}
                        </Link>
                        <span className="block text-xs text-ink-muted">
                          {row.code}
                          {row.roomNumber ? ` · ${t('spa.common.roomLower', { room: row.roomNumber })}` : row.reservationId ? '' : ` · ${t('spa.common.walkInLower')}`}
                          {row.source === 'PORTAL' ? ` · ${t('spa.session.fromPortalLower')}` : ''}
                        </span>
                      </td>
                      <td className="px-3 py-2 tabular-nums">{row.guestCount}</td>
                      <td className="px-3 py-2">
                        <AppointmentStatusBadge status={row.status} />
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {money(closed ? row.totalDue : row.priceTotal)}
                        {closed && balance !== 0 && <span className={`block text-xs ${balance > 0 ? 'text-warning-ink' : 'text-info-ink'}`}>{balance > 0 ? t('spa.common.balanceOpen', { amount: money(row.balance) }) : t('spa.common.balanceRefund', { amount: money(String(-balance)) })}</span>}
                        {!closed && Number(row.paidTotal) > 0 && <span className="block text-xs text-ink-muted">{t('spa.common.prepaid', { amount: money(row.paidTotal) })}</span>}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Link to={appointmentPath(row.id)} className="text-sm font-semibold text-info-ink hover:underline">
                          {t('spa.session.open')}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <EnrollDialog open={dialog === 'enroll'} {...context} />
      <EditDialog open={dialog === 'edit'} {...context} />
      <CancelDialog open={dialog === 'cancel'} enrolled={session.bookedCount + session.waitlistCount} {...context} />
    </div>
  );
}

/** Kayıt ekleme: misafir, kişi sayısı; ders doluysa yedek listeye. */
function EnrollDialog({ open, session, applied, failed, onClose }) {
  const t = useT();
  const [form, setForm] = useState({ customer: emptyCustomer(), guestCount: '1', waitlist: false, note: '' });
  const [errors, setErrors] = useState({});
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    if (open) {
      setForm({ customer: emptyCustomer(), guestCount: '1', waitlist: false, note: '' });
      setErrors({});
      setRequestId(crypto.randomUUID());
    }
  }, [open]);
  const enroll = useMutation({
    mutationFn: (body) => apiPost(`/spa/sessions/${session.id}/enroll`, body),
    onSuccess: applied((data) => (data.waitlisted ? t('spa.session.waitlisted') : t('spa.session.enrolled'))),
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      // Ders doluysa yedek seçeneği işaretlenmiş olarak yeniden sorulur.
      if (error.code === 'SPA_SESSION_FULL') setErrors({ guestCount: error.message });
      failed(error);
    },
  });
  const full = Number(form.guestCount) > session.free;
  function submit(event) {
    event.preventDefault();
    const body = { requestId, ...customerPayload(form.customer), guestCount: form.guestCount, waitlist: full && form.waitlist, note: form.note };
    const checked = validateWith(spaEnrollSchema, body);
    setErrors(checked.ok ? {} : checked.errors);
    if (!checked.ok) return;
    if (full && !form.waitlist) {
      setErrors({ guestCount: session.free ? t('spa.session.onlyFree', { count: session.free }) : t('spa.session.fullTick') });
      return;
    }
    enroll.mutate(body);
  }
  const busy = enroll.isPending;
  return (
    <Modal
      open={open}
      title={t('spa.session.enrollTitle')}
      onClose={busy ? () => {} : onClose}
      size="lg"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="spa-enroll-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : full && form.waitlist ? t('spa.session.toWaitlist') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="spa-enroll-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <CustomerField value={form.customer} onChange={(customer) => setForm((current) => ({ ...current, customer }))} errors={errors} disabled={busy} />
        <Select
          label={t('spa.session.guestCount')}
          value={form.guestCount}
          onChange={(event) => setForm((current) => ({ ...current, guestCount: event.target.value }))}
          error={errors.guestCount}
          disabled={busy}
          options={Array.from({ length: SPA_MAX_ENROLL_GUESTS }, (_, index) => ({ value: String(index + 1), label: t('spa.common.guests', { count: index + 1 }) }))}
        />
        {full && <Checkbox label={t('spa.session.waitlistTick')} hint={t('spa.session.waitlistTickHint')} checked={form.waitlist} onChange={(event) => setForm((current) => ({ ...current, waitlist: event.target.checked }))} disabled={busy} />}
        <Textarea label={t('spa.common.noteOptional')} rows={2} value={form.note} onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))} error={errors.note} disabled={busy} />
      </form>
    </Modal>
  );
}

/** Seansı düzenle: gün ve saat, eğitmen, salon, kontenjan, not. */
function EditDialog({ open, session, applied, failed, onClose }) {
  const t = useT();
  const setup = useQuery({ queryKey: spaKeys.setup, queryFn: () => api('/spa/setup'), enabled: open });
  const initial = () => ({ day: session.day, time: session.time, therapistId: session.instructor?.id ?? '', roomId: session.room?.id ?? '', capacity: String(session.capacity), note: session.note ?? '' });
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (open) {
      setForm(initial());
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, session.updatedAt]);
  const save = useMutation({
    mutationFn: (body) => apiPut(`/spa/sessions/${session.id}`, body),
    onSuccess: applied(t('spa.session.updated')),
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      failed(error);
    },
  });
  const service = setup.data?.services.find((item) => item.id === session.serviceId);
  const pick = (rows, ids) => (rows ?? []).filter((row) => row.isActive && (!ids || ids.includes(row.id)));
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  function submit(event) {
    event.preventDefault();
    const moved = form.day !== session.day || form.time !== session.time;
    save.mutate({
      expectedUpdatedAt: session.updatedAt,
      ...(moved ? { startsAt: `${form.day}T${form.time}` } : {}),
      ...(session.instructor && form.therapistId !== session.instructor.id ? { therapistId: form.therapistId } : {}),
      ...(session.room && form.roomId !== session.room.id ? { roomId: form.roomId } : {}),
      capacity: form.capacity,
      note: form.note,
    });
  }
  const busy = save.isPending;
  return (
    <Modal
      open={open}
      title={t('spa.session.editTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="spa-session-edit-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="spa-session-edit-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {session.bookedCount > 0 && <Alert tone="info">{t('spa.session.moveNote', { count: session.bookedCount })}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={t('spa.common.day')} type="date" value={form.day} onChange={set('day')} error={errors.startsAt} disabled={busy} />
          <Input label={t('spa.common.time')} type="time" step={300} value={form.time} onChange={set('time')} disabled={busy} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {session.instructor && <Select label={t('spa.common.instructor')} value={form.therapistId} onChange={set('therapistId')} error={errors.therapistId ?? errors.therapistIds} disabled={busy} options={pick(setup.data?.therapists, service?.therapistIds).map((item) => ({ value: item.id, label: item.name }))} />}
          {session.room && <Select label={t('spa.common.studio')} value={form.roomId} onChange={set('roomId')} error={errors.roomId} disabled={busy} options={pick(setup.data?.rooms, service?.roomIds).map((item) => ({ value: item.id, label: item.name }))} />}
        </div>
        <Input label={t('spa.common.capacity')} inputMode="numeric" value={form.capacity} onChange={set('capacity')} error={errors.capacity} disabled={busy} />
        <Textarea label={t('spa.common.note')} rows={2} value={form.note} onChange={set('note')} error={errors.note} disabled={busy} />
      </form>
    </Modal>
  );
}

/** Seans iptali: kayıtlar bedelsiz kapanır. */
function CancelDialog({ open, session, enrolled, applied, failed, onClose }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (open) {
      setReason('');
      setErrors({});
    }
  }, [open]);
  const cancel = useMutation({
    mutationFn: (body) => apiPost(`/spa/sessions/${session.id}/cancel`, body),
    onSuccess: applied((data) => (data.prepaid ? t('spa.session.cancelledPrepaid', { closed: data.closed, prepaid: data.prepaid }) : t('spa.session.cancelledToast', { closed: data.closed }))),
    onError: failed,
  });
  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: session.updatedAt, reason };
    const checked = validateWith(spaSessionCancelSchema, body);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) cancel.mutate(body);
  }
  const busy = cancel.isPending;
  return (
    <Modal
      open={open}
      title={t('spa.session.cancelTitle')}
      onClose={busy ? () => {} : onClose}
      size="sm"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="spa-session-cancel-form" variant="danger" icon="close" disabled={busy}>
            {busy ? t('spa.session.cancelling') : t('spa.session.cancelTitle')}
          </Button>
        </>
      }
    >
      <form id="spa-session-cancel-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        <Alert tone="warning">
          {enrolled ? t('spa.session.cancelEnrolled', { count: enrolled }) : t('spa.session.cancelNoEnrolled')} {t('spa.session.cancelNote')}
        </Alert>
        <Textarea label={t('spa.common.cancelReason')} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} disabled={busy} />
      </form>
    </Modal>
  );
}
