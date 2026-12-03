import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOST_ITEM_CONTACT_CHANNELS, LOST_ITEM_OPEN_STATUSES, lostItemContactSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState, Icon, Select, Spinner, Textarea } from '@hotelos/ui';
import { api, apiPost } from '../../lib/api.js';
import { useT } from '../../i18n/index.jsx';
import { formatDate, formatDateTime, formatMoney } from '../../lib/format.js';
import {
  STATUS_TONES,
  categoryLabel,
  channelLabel,
  disposalLabel,
  lostItemKeys,
  placeText,
  returnMethodLabel,
  shippingPayerLabel,
  statusLabel,
} from '../../lib/lost-items.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { LOST_ITEMS_CHANNEL } from '../../lib/socket.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';
import { DisposeDialog, MatchDialog, ReturnDialog, UnmatchDialog } from './LostItemDialogs.jsx';
import { LostItemFormDialog } from './LostItemFormDialog.jsx';
import { LostItemGallery } from './LostItemPhotos.jsx';

const LIVE_MIN_INTERVAL_MS = 1000;
const formatTime = formatDateTime;

/**
 * Kayıp eşya ekranı (modül 21): etiket no, fotoğraflar, bilgiler, sahibi
 * (eşleştirme ve iletişim bilgisi), iletişim notları; teslim, kapatma ve
 * düzeltme yetkiye ve duruma göre. Canlı: başkası değiştirince tazelenir.
 */
export function LostItemDetailPage() {
  const t = useT();
  const { id } = useParams();
  const can = useCan();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null);

  useLiveChannel(LOST_ITEMS_CHANNEL, {
    queryKeys: (payload) => (!payload || payload.itemId === id || payload.event === 'lost_items.settings.changed' ? [lostItemKeys.detail(id)] : []),
    minIntervalMs: LIVE_MIN_INTERVAL_MS,
  });
  const detail = useQuery({ queryKey: lostItemKeys.detail(id), queryFn: () => api(`/lost-items/${id}`) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: lostItemKeys.all });

  if (detail.isPending) return <Spinner className="py-10" />;
  if (detail.isError) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink />
        <Alert
          tone="danger"
          title={detail.error.status === 404 ? t('lostItems.detail.notFound') : t('lostItems.detail.loadFailed')}
          action={detail.error.status === 404 ? null : <Button size="sm" variant="outline" icon="refresh" onClick={() => detail.refetch()}>{t('common.retry')}</Button>}
        >
          {detail.error.message}
        </Alert>
      </div>
    );
  }

  const item = detail.data;
  const open = LOST_ITEM_OPEN_STATUSES.includes(item.status);
  const canRecord = can(PERMISSIONS.LOST_ITEMS_RECORD) && open;
  const canRelease = can(PERMISSIONS.LOST_ITEMS_RELEASE);
  const canManage = can(PERMISSIONS.LOST_ITEMS_MANAGE) && open;

  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-2xl font-bold tracking-wider">{item.reference}</p>
          <h1 className="mt-1 text-lg font-bold text-ink">{item.description}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONES[item.status]}>{statusLabel(item.status)}</Badge>
            {item.valuable && <Badge tone="violet">{t('lostItems.valuable')}</Badge>}
            {item.expired && <Badge tone="danger">{t('lostItems.detail.retentionExpired')}</Badge>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRecord && <Button variant="outline" icon="pencil" onClick={() => setDialog('edit')}>{t('lostItems.detail.edit')}</Button>}
          {canRelease && open && (
            <Button variant="outline" icon="users" onClick={() => setDialog('match')}>{item.guest ? t('lostItems.detail.otherGuest') : t('lostItems.detail.findOwner')}</Button>
          )}
          {canRelease && open && <Button icon="checkCheck" onClick={() => setDialog('return')}>{t('lostItems.detail.return')}</Button>}
          {canManage && <Button variant="dangerSoft" icon="lock" onClick={() => setDialog('dispose')}>{t('lostItems.detail.dispose')}</Button>}
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-6">
          <Card title={t('lostItems.photos')}>
            <LostItemGallery item={item} canEdit={can(PERMISSIONS.LOST_ITEMS_RECORD) && open} onChanged={refresh} />
          </Card>
          <Notes item={item} canWrite={canRelease} />
        </div>
        <div className="flex flex-col gap-6">
          <Card title={t('lostItems.detail.info')}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <Field label={t('lostItems.category')}>{categoryLabel(item.category)}</Field>
              <Field label={t('lostItems.foundPlace')}>{placeText(item)}</Field>
              <Field label={t('lostItems.detail.found')}>{formatTime(item.foundAt)}</Field>
              <Field label={t('lostItems.foundBy')}>{item.foundByName}</Field>
              <Field label={t('lostItems.storageLocation')}>{item.storageLocation}</Field>
              <Field label={t('lostItems.detail.recordedBy')}>{item.recordedBy}</Field>
              {open && (
                <Field label={t('lostItems.detail.retention')}>
                  {t('lostItems.detail.retainUntil', { date: formatDate(item.retainUntil) })}
                  {item.expired ? <span className="ml-1 font-semibold text-danger-ink">{t('lostItems.detail.expiredMark')}</span> : null}
                </Field>
              )}
            </dl>
          </Card>
          <Owner item={item} canRelease={canRelease} onUnmatch={() => setDialog('unmatch')} />
          <Outcome item={item} />
        </div>
      </div>

      {dialog === 'edit' && <LostItemFormDialog item={item} onClose={() => setDialog(null)} onSaved={() => { refresh(); setDialog(null); }} />}
      {dialog === 'match' && <MatchDialog item={item} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'unmatch' && <UnmatchDialog item={item} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'return' && <ReturnDialog item={item} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'dispose' && <DisposeDialog item={item} onClose={() => setDialog(null)} onDone={refresh} />}
    </div>
  );
}

function BackLink() {
  const t = useT();
  return (
    <Link to="/kayip-esya" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-ink">
      <Icon name="arrowLeft" className="size-4" /> {t('lostItems.list.title')}
    </Link>
  );
}

/** @param {{ label: string, children: React.ReactNode }} props */
function Field({ label, children }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words font-medium text-ink">{children}</dd>
    </>
  );
}

/**
 * Sahibi: eşleşen misafir, konaklaması, iletişim bilgisi (teslim yetkisiyle).
 * @param {{ item: any, canRelease: boolean, onUnmatch: () => void }} props
 */
function Owner({ item, canRelease, onUnmatch }) {
  const t = useT();
  if (!item.guest) {
    return (
      <Card title={t('lostItems.detail.owner')}>
        <p className="text-sm text-ink-muted">
          {LOST_ITEM_OPEN_STATUSES.includes(item.status) ? t('lostItems.detail.notMatchedYet') : t('lostItems.detail.closedUnmatched')}
        </p>
      </Card>
    );
  }
  return (
    <Card title={t('lostItems.detail.owner')}>
      <div className="flex flex-col gap-2 text-sm">
        <p className="text-base font-bold">{item.guest.name}</p>
        {item.stay && (
          <p className="text-ink-soft">
            <span className="font-mono text-xs">{item.stay.confirmationCode}</span> · {t('lostItems.detail.stayRoom', { room: item.stay.roomNumber ?? '—' })} · {formatDate(item.stay.checkIn)} – {formatDate(item.stay.checkOut)}
          </p>
        )}
        {canRelease && (
          <p className="flex flex-wrap gap-3">
            {item.guest.phone ? (
              <a className="inline-flex items-center gap-1 font-semibold text-info-ink hover:underline" href={`tel:${item.guest.phone}`}>
                <Icon name="phone" className="size-4" /> {item.guest.phone}
              </a>
            ) : null}
            {item.guest.email ? (
              <a className="inline-flex items-center gap-1 font-semibold text-info-ink hover:underline" href={`mailto:${item.guest.email}`}>
                <Icon name="mail" className="size-4" /> {item.guest.email}
              </a>
            ) : null}
            {!item.guest.phone && !item.guest.email && <span className="text-ink-muted">{t('lostItems.detail.noContact')}</span>}
          </p>
        )}
        <p className="text-xs text-ink-muted">{t('lostItems.detail.matchedBy', { name: item.matchedBy, time: formatTime(item.matchedAt) })}</p>
        {canRelease && item.status === 'MATCHED' && (
          <div>
            <Button size="sm" variant="ghost" icon="close" onClick={onUnmatch}>{t('lostItems.unmatch.submit')}</Button>
          </div>
        )}
      </div>
    </Card>
  );
}

/** @param {{ item: any }} props */
function Outcome({ item }) {
  const t = useT();
  if (item.returned) {
    const shipped = item.returned.method === 'SHIPPED';
    return (
      <Card title={returnMethodLabel(item.returned.method)}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <Field label={shipped ? t('lostItems.return.recipient') : t('lostItems.return.receiver')}>{item.returned.receiverName ?? '—'}</Field>
          {!shipped && <Field label={t('lostItems.detail.id')}>{item.returned.receiverIdChecked ? t('lostItems.detail.idSeen') : t('lostItems.detail.idNotSeen')}</Field>}
          {shipped && <Field label={t('lostItems.detail.carrier')}>{item.returned.carrier} · {item.returned.trackingNumber}</Field>}
          {shipped && item.returned.shippingAddress !== undefined && <Field label={t('lostItems.detail.address')}>{item.returned.shippingAddress}</Field>}
          {shipped && (
            <Field label={t('lostItems.detail.fee')}>
              {shippingPayerLabel(item.returned.shippingPayer)}
              {item.returned.shippingCost ? ` · ${formatMoney(item.returned.shippingCost)}` : ''}
            </Field>
          )}
          {item.returned.note && <Field label={t('lostItems.note')}>{item.returned.note}</Field>}
          <Field label={t('lostItems.detail.date')}>{formatTime(item.closedAt)} · {item.closedBy}</Field>
        </dl>
      </Card>
    );
  }
  if (item.disposal) {
    return (
      <Card title={t('lostItems.detail.closedAs', { method: disposalLabel(item.disposal.method) })}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <Field label={t('lostItems.reason')}>{item.disposal.reason}</Field>
          <Field label={t('lostItems.detail.date')}>{formatTime(item.closedAt)} · {item.closedBy}</Field>
        </dl>
      </Card>
    );
  }
  return null;
}

/**
 * İletişim notları ("aradım, açmadı"); en yeni üstte. Yazma teslim yetkisiyle.
 * @param {{ item: any, canWrite: boolean }} props
 */
function Notes({ item, canWrite }) {
  const t = useT();
  const channelOptions = LOST_ITEM_CONTACT_CHANNELS.map((value) => ({ value, label: channelLabel(value) }));
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState('PHONE');
  const [text, setText] = useState('');
  const [errors, setErrors] = useState({});
  const mutation = useMutation({
    mutationFn: (body) => apiPost(`/lost-items/${item.id}/notes`, body),
    onSuccess: () => {
      toastSuccess(t('lostItems.notes.added'));
      setText('');
      queryClient.invalidateQueries({ queryKey: lostItemKeys.detail(item.id) });
    },
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(lostItemContactSchema, { channel, text });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    mutation.mutate(checked.data);
  }
  return (
    <Card title={t('lostItems.notes.title')}>
      <div className="flex flex-col gap-4">
        {canWrite && (
          <form className="flex flex-col gap-2" onSubmit={submit} noValidate>
            {mutation.error && <Alert tone="danger" title={t('lostItems.notes.addFailed')}>{mutation.error.message}</Alert>}
            <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
              <Select label={t('lostItems.notes.channel')} value={channel} onChange={(event) => setChannel(event.target.value)} options={channelOptions} />
              <Textarea label={t('lostItems.note')} rows={2} placeholder={t('lostItems.notes.placeholder')} value={text} onChange={(event) => setText(event.target.value)} error={errors.text} />
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" icon="plus" disabled={mutation.isPending}>{t('lostItems.notes.add')}</Button>
            </div>
          </form>
        )}
        {item.notes.length === 0 ? (
          <EmptyState icon="message" title={t('lostItems.notes.empty')} description={canWrite ? t('lostItems.notes.emptyHint') : ''} />
        ) : (
          <ul className="flex flex-col gap-3">
            {item.notes.map((note) => (
              <li key={note.id} className="rounded-item border border-line px-3 py-2 text-sm">
                <p className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <Badge tone="neutral">{channelLabel(note.channel)}</Badge>
                  {note.createdBy} · {formatTime(note.createdAt)}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-ink">{note.text}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
