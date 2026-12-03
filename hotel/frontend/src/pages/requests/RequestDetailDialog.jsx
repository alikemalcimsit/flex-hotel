import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  GUEST_REQUEST_PRIORITIES,
  guestRequestTransitionError,
  MAX_REQUEST_DESCRIPTION_LENGTH,
  MAX_REQUEST_TITLE_LENGTH,
  updateGuestRequestSchema,
  utcToZonedWallTime,
  zonedWallTimeToUtc,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Icon, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { RoomPicker } from '../../components/RoomPicker.jsx';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { requestKeys, useAssignees } from '../../lib/frontOffice.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { NEW_ORDER_PATH } from '../../lib/roomService.js';
import { formatDateTime } from '../../lib/timeFormat.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { RequestTimingBadge } from './RequestRow.jsx';
import { CATEGORY_ICONS, PRIORITY_STYLES, STATUS_TONES } from './requestTheme.js';

const FORM_ID = 'edit-request-form';

/**
 * İstek detayı: kim açtı, kim üstlendi, ne zaman bitti; düzenleme ve durum
 * işlemleri.
 *
 * Düzenleme yalnızca değişen alanları gönderir ve kaydın ekrandaki sürümünü
 * taşır; başkası bu arada değiştirdiyse kayıt yenilenir, üstüne yazılmaz.
 * Öncelik ya da saat değişirse hizmet süresi sunucuda yeniden hesaplanır
 * (isteğin açıldığı andan).
 *
 * Durum düğmeleri pencereyi kapatıp işlemi sayfaya bırakır: tamamlama ve iptal
 * kendi not penceresini açar, iki pencere üst üste binmez.
 *
 * @param {{
 *   requestId: string,
 *   canManage: boolean,
 *   actions: ReturnType<typeof import('./useRequestActions.js').useRequestActions>,
 *   onStatus: (request: object, status: string) => void,
 *   onClose: () => void,
 * }} props
 */
export function RequestDetailDialog({ requestId, canManage, actions, onStatus, onClose }) {
  const t = useT();
  const { timeZone } = useHotelToday();
  const navigate = useNavigate();
  const canOrder = useCan()(PERMISSIONS.POS_OPERATE);
  const query = useQuery({
    queryKey: requestKeys.detail(requestId),
    queryFn: () => api(`/guest-requests/${requestId}`),
  });
  const [editing, setEditing] = useState(false);

  const request = query.data;
  const active = request && (request.status === 'OPEN' || request.status === 'IN_PROGRESS');
  const can = (status) =>
    request && request.status !== status && guestRequestTransitionError(request.status, status) === null;

  const statusButton = (status, label, props) =>
    can(status) && (
      <Button
        {...props}
        onClick={() => {
          onClose();
          onStatus(request, status);
        }}
      >
        {label}
      </Button>
    );

  return (
    <Modal
      open
      size="lg"
      title={request ? request.title : t('requests.detail.fallbackTitle')}
      onClose={actions.update.isPending ? () => {} : onClose}
      footer={
        editing ? (
          <>
            <Button variant="outline" onClick={() => setEditing(false)} disabled={actions.update.isPending}>
              {t('requests.common.cancel')}
            </Button>
            <Button type="submit" form={FORM_ID} icon="check" disabled={actions.update.isPending}>
              {actions.update.isPending ? t('requests.common.saving') : t('requests.common.save')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>
              {t('requests.common.close')}
            </Button>
            {request && canManage && (
              <>
                <Button variant="secondary" icon="pencil" onClick={() => setEditing(true)}>
                  {t('requests.detail.edit')}
                </Button>
                {statusButton('CANCELLED', t('requests.common.cancelRequest'), { variant: 'dangerSoft', icon: 'close' })}
                {request.status === 'IN_PROGRESS' &&
                  statusButton('OPEN', t('requests.common.putOnHold'), { variant: 'outline', icon: 'rotateCcw' })}
                {!active && statusButton('OPEN', t('requests.common.reopen'), { variant: 'outline', icon: 'rotateCcw' })}
                {statusButton('IN_PROGRESS', t('requests.common.start'), { variant: 'outline', icon: 'play' })}
                {statusButton('DONE', t('requests.common.complete'), { icon: 'check' })}
                {/* Oda servisi (modül 41): istek siparişe çevrilir; sipariş teslim edilince istek tamamlanır. */}
                {active && request.category === 'ROOM_SERVICE' && canOrder && (
                  <Button icon="utensils" onClick={() => navigate(`${NEW_ORDER_PATH}?istek=${request.id}`)}>
                    {t('requests.detail.toOrder')}
                  </Button>
                )}
              </>
            )}
          </>
        )
      }
    >
      {query.isPending && <Spinner label={t('requests.detail.loading')} className="py-8" />}

      {query.isError && (
        <Alert
          tone="danger"
          action={
            <Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>
              {t('requests.common.retry')}
            </Button>
          }
        >
          {query.error.message}
        </Alert>
      )}

      {request && !editing && <RequestSummary request={request} timeZone={timeZone} />}

      {request && editing && (
        <EditRequestForm
          key={request.updatedAt}
          request={request}
          timeZone={timeZone}
          actions={actions}
          onSaved={() => setEditing(false)}
        />
      )}
    </Modal>
  );
}

/** @param {{ request: object, timeZone: string }} props */
function RequestSummary({ request, timeZone }) {
  const t = useT();
  const priority = PRIORITY_STYLES[request.priority] ?? PRIORITY_STYLES.NORMAL;

  const timeline = [
    {
      key: 'created',
      icon: 'plus',
      label: t('requests.detail.createdVia', { source: t(`requests.source.${request.source}`) }),
      at: request.createdAt,
      by: request.createdBy,
    },
    // Başlatanın kimliği kayıtta yok (atanan kişi sonradan değişebilir); yalnızca zaman.
    request.startedAt && { key: 'started', icon: 'play', label: t('requests.detail.started'), at: request.startedAt },
    request.completedAt && {
      key: 'done',
      icon: 'checkCircle',
      label: t('requests.detail.completed'),
      at: request.completedAt,
      by: request.completedBy,
      note: request.resolutionNote,
    },
    request.status === 'CANCELLED' && {
      key: 'cancelled',
      icon: 'close',
      label: t('requests.detail.cancelled'),
      at: request.updatedAt,
      note: request.cancelledReason,
    },
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid size-9 place-items-center rounded-item bg-black/[0.05] text-ink-soft">
          <Icon name={CATEGORY_ICONS[request.category]} className="size-[18px]" />
        </span>
        <span className="text-sm font-bold text-ink">{t(`requests.category.${request.category}`)}</span>
        <Badge tone={STATUS_TONES[request.status]}>{t(`requests.status.${request.status}`)}</Badge>
        <Badge tone={priority.tone} dot={false}>
          {t(`requests.priority.${request.priority}`)}
        </Badge>
        <RequestTimingBadge request={request} timeZone={timeZone} />
      </div>

      {request.description && (
        <p className="whitespace-pre-wrap rounded-panel bg-surface-muted px-4 py-3 text-sm text-ink-soft">
          {request.description}
        </p>
      )}

      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <Field label={t('requests.common.room')}>
          {request.room ? t('requests.detail.roomFloor', { number: request.room.number, floor: request.room.floor }) : t('requests.detail.noRoom')}
        </Field>
        <Field label={t('requests.detail.guest')}>
          {request.guest?.name ?? <span className="text-ink-muted">{t('requests.detail.noGuest')}</span>}
          {request.reservation && <div className="text-xs text-ink-muted">{request.reservation.confirmationCode}</div>}
        </Field>
        <Field label={t('requests.page.assignee')}>{request.assignedTo?.name ?? <span className="text-ink-muted">{t('requests.common.unassigned')}</span>}</Field>
        <Field label={request.scheduledFor ? t('requests.detail.requestedTime') : t('requests.detail.target')}>
          {formatDateTime(request.scheduledFor ?? request.dueAt, timeZone)}
        </Field>
        {request.conversation && (
          <Field label={t('requests.detail.sourceConversation')}>
            <Link
              to={`/mesajlar/${request.conversation.id}`}
              className="inline-flex items-center gap-1.5 font-semibold text-info-ink underline-offset-2 hover:underline"
            >
              <Icon name="message" className="size-4" />
              {t('requests.detail.openConversation', { channel: t(`requests.channel.${request.conversation.channel}`) })}
            </Link>
          </Field>
        )}
      </dl>

      <section aria-label={t('requests.detail.history')}>
        <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('requests.detail.history')}</h3>
        <ol className="flex flex-col gap-2">
          {timeline.map((entry) => (
            <li key={entry.key} className="flex gap-3 text-sm">
              <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-black/[0.05] text-ink-soft">
                <Icon name={entry.icon} className="size-3.5" />
              </span>
              <span className="min-w-0">
                <span className="font-semibold text-ink">{entry.label}</span>
                <span className="text-ink-muted">
                  {' '}
                  · {formatDateTime(entry.at, timeZone)}
                  {entry.by ? ` · ${entry.by}` : ''}
                </span>
                {entry.note && <span className="block text-ink-soft">{entry.note}</span>}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/**
 * @param {{ request: object, timeZone: string, actions: object, onSaved: () => void }} props
 */
function EditRequestForm({ request, timeZone, actions, onSaved }) {
  const t = useT();
  const { options: assigneeOptions } = useAssignees();
  const initial = {
    title: request.title,
    description: request.description ?? '',
    priority: request.priority,
    scheduledWall: request.scheduledFor ? utcToZonedWallTime(request.scheduledFor, timeZone) : '',
    assignedToId: request.assignedTo?.id ?? '',
  };
  const [values, setValues] = useState(initial);
  const [room, setRoom] = useState(request.room);
  const [errors, setErrors] = useState({});

  const set = (key) => (event) => {
    setValues((current) => ({ ...current, [key]: event.target.value }));
    setErrors({});
  };

  const submit = (event) => {
    event.preventDefault();
    const changes = {};
    if (values.title !== initial.title) changes.title = values.title;
    if (values.description !== initial.description) changes.description = values.description.trim() || null;
    if (values.priority !== initial.priority) changes.priority = values.priority;
    if (values.assignedToId !== initial.assignedToId) changes.assignedToId = values.assignedToId || null;
    if (request.room && !room) {
      // Odayı boşaltmak içerideki misafir bağlantısını da siler; bilinçli bir seçim olmalı.
      setErrors({ roomId: t('requests.detail.chooseNewRoom') });
      return;
    }
    if ((room?.id ?? null) !== (request.room?.id ?? null)) changes.roomId = room.id;
    if (values.scheduledWall !== initial.scheduledWall) {
      const scheduledFor = values.scheduledWall ? zonedWallTimeToUtc(values.scheduledWall, timeZone) : null;
      if (values.scheduledWall && !scheduledFor) {
        setErrors({ scheduledFor: t('requests.common.invalidDateTime') });
        return;
      }
      changes.scheduledFor = scheduledFor;
    }

    if (Object.keys(changes).length === 0) {
      onSaved();
      return;
    }

    const result = updateGuestRequestSchema.safeParse({ ...changes, expectedUpdatedAt: request.updatedAt });
    if (!result.success) {
      const next = {};
      for (const issue of result.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }

    actions.update.mutate(
      {
        request,
        changes: { ...changes, ...(changes.scheduledFor !== undefined ? { scheduledFor: changes.scheduledFor?.toISOString() ?? null } : {}) },
        message: t('requests.toast.updated'),
      },
      {
        onSuccess: onSaved,
        onError: (error) => {
          const field = error.details?.field ?? Object.keys(error.fields ?? {})[0];
          if (field) setErrors({ [field]: error.fields?.[field] ?? error.message });
        },
      },
    );
  };

  return (
    <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Input
        label={t('requests.common.title')}
        name="title"
        value={values.title}
        maxLength={MAX_REQUEST_TITLE_LENGTH}
        error={errors.title}
        onChange={set('title')}
      />
      <Textarea
        label={t('requests.detail.description')}
        name="description"
        rows={3}
        value={values.description}
        maxLength={MAX_REQUEST_DESCRIPTION_LENGTH}
        error={errors.description}
        onChange={set('description')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label={t('requests.common.priority')}
          name="priority"
          value={values.priority}
          onChange={set('priority')}
          error={errors.priority}
          options={GUEST_REQUEST_PRIORITIES.map((priority) => ({
            value: priority,
            label: t(`requests.priority.${priority}`),
          }))}
        />
        <Select
          label={t('requests.common.assignedStaff')}
          name="assignedToId"
          value={values.assignedToId}
          onChange={set('assignedToId')}
          error={errors.assignedToId}
          options={[{ value: '', label: t('requests.common.unassigned') }, ...assigneeOptions]}
        />
        <RoomPicker
          label={t('requests.common.room')}
          value={room}
          onChange={(next) => {
            setRoom(next);
            setErrors({});
          }}
          error={errors.roomId}
          hint={room?.id !== request.room?.id ? t('requests.detail.roomChangeHint') : undefined}
        />
        <Input
          label={request.category === 'WAKE_UP' ? t('requests.common.wakeUpTime') : t('requests.detail.scheduledOptional')}
          name="scheduledFor"
          type="datetime-local"
          value={values.scheduledWall}
          error={errors.scheduledFor}
          onChange={set('scheduledWall')}
        />
      </div>
      <p className="text-xs text-ink-muted">
        {t('requests.detail.recalcHint', { timeZone })}
      </p>
      {actions.update.isError && !actions.update.error.details?.field && (
        <Alert tone="danger">{actions.update.error.message}</Alert>
      )}
    </form>
  );
}

function Field({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{label}</dt>
      <dd className="mt-1 text-ink">{children}</dd>
    </div>
  );
}
