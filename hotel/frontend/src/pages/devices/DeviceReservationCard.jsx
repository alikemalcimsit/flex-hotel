import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_DOOR_KEYS } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input, Select, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { commandRoomText, commandTone, deviceKeys, useDevicesLive } from '../../lib/devices.js';
import { formatDateTime } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastSuccess } from '../../store/toast.js';

/** Kartta gösterilen en çok komut. */
const CARD_LIMIT = 8;

/**
 * Rezervasyon ayrıntısındaki kapı kartı / oda telefonu kartı (modül 62, `devices.view`; açık kilit / santral yoksa çizilmez):
 * kartın ve hattın hangi odada açık olduğu, son komutlar. İçerideki misafirde (`devices.operate`): kart kopyala (eski kartlar
 * geçerli), yeniden kodla (eskiler geçersiz), rahatsız etmeyin, uyandırma.
 *
 * @param {{ reservationId: string, inHouse: boolean }} props
 */
export function DeviceReservationCard({ reservationId, inHouse }) {
  const t = useT();
  useDevicesLive();
  const can = useCan();
  const canOperate = can(PERMISSIONS.DEVICES_OPERATE);
  const [dialog, setDialog] = useState(/** @type {'keys' | 'phone' | null} */ (null));
  const query = useQuery({ queryKey: deviceKeys.reservation(reservationId), queryFn: () => api(`/devices/reservations/${reservationId}`) });
  if (query.isPending) return <Card title={t('devices.card.title')}><Spinner label={t('common.loading')} className="py-4" /></Card>;
  if (query.isError) return null;
  const { lock, pbx, commands } = query.data;
  if (!lock && !pbx && commands.length === 0) return null;
  const failed = commands.filter((row) => row.status === 'FAILED');

  return (
    <Card title={t('devices.card.title')} description={[lock && t('devices.card.lock', { name: lock.device.name }), pbx && t('devices.card.pbx', { name: pbx.device.name })].filter(Boolean).join(' · ')}>
      <div className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap gap-2">
          {lock && <Badge tone={lock.activeRoom ? 'success' : 'neutral'}>{lock.activeRoom ? t('devices.card.keyFor', { room: lock.activeRoom }) : t('devices.card.noKey')}</Badge>}
          {pbx && <Badge tone={pbx.activeRoom ? 'success' : 'neutral'}>{pbx.activeRoom ? t('devices.card.lineOpen', { room: pbx.activeRoom }) : t('devices.card.lineClosed')}</Badge>}
        </div>
        {failed.length > 0 && (
          <Alert tone="danger" title={t('devices.card.failedTitle')}>
            {t('devices.card.failedBefore', { count: failed.length })}{' '}
            <Link to="/donanim/komutlar" className="font-semibold underline">
              {t('devices.card.failedLink')}
            </Link>
            {t('devices.card.failedAfter')}
          </Alert>
        )}
        {canOperate && inHouse && (
          <div className="flex flex-wrap gap-2">
            {lock && (
              <Button size="sm" variant="outline" icon="key" onClick={() => setDialog('keys')}>
                {t('devices.card.keys')}
              </Button>
            )}
            {pbx && (
              <Button size="sm" variant="outline" icon="phone" onClick={() => setDialog('phone')}>
                {t('devices.card.phone')}
              </Button>
            )}
          </div>
        )}
        {commands.length > 0 && (
          <ul className="divide-y divide-line">
            {commands.slice(0, CARD_LIMIT).map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <Link to={`/donanim/komutlar?komut=${row.id}`} className="font-semibold text-ink hover:underline">
                    {t(`devices.action.${row.action}`, row.action)}
                    {row.keyCount ? t('devices.common.keyCountSuffix', { count: row.keyCount }) : ''}
                  </Link>
                  <span className="block text-xs text-ink-muted">
                    {t('devices.card.roomLine', { room: commandRoomText(row), time: formatDateTime(row.createdAt) })}
                    {row.status === 'FAILED' && row.errorMessage ? ` · ${row.errorMessage}` : ''}
                  </span>
                </span>
                <Badge tone={commandTone(row.status)}>{t(`devices.commandStatus.${row.status}`, row.status)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
      {dialog === 'keys' && lock && <KeyDialog reservationId={reservationId} lock={lock} onClose={() => setDialog(null)} />}
      {dialog === 'phone' && pbx && <PhoneDialog reservationId={reservationId} pbx={pbx} onClose={() => setDialog(null)} />}
    </Card>
  );
}

/** @param {{ reservationId: string, lock: any, onClose: () => void }} props */
function KeyDialog({ reservationId, lock, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const encoders = lock.device.options.encoders;
  const [action, setAction] = useState('DUPLICATE_KEY');
  const [keyCount, setKeyCount] = useState('1');
  const [encoderCode, setEncoderCode] = useState(encoders[0]?.code ?? '');
  const mutation = useMutation({
    mutationFn: () => apiPost(`/devices/reservations/${reservationId}/keys`, { action, keyCount: Number(keyCount), encoderCode: encoderCode || null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      toastSuccess(t('devices.card.keySent'));
      onClose();
    },
  });
  const canEncode = lock.device.capabilities.includes('encodeKey');
  return (
    <Modal
      open
      title={t('devices.card.keys')}
      onClose={mutation.isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>{t('common.cancel')}</Button>
          <Button icon="key" onClick={() => mutation.mutate()} disabled={mutation.isPending}>{mutation.isPending ? t('devices.card.sending') : t('devices.card.send')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {mutation.isError && <Alert tone="danger" title={t('devices.common.notSent')}>{mutation.error.message}</Alert>}
        <Select
          label={t('devices.card.action')}
          name="key-action"
          options={[
            { value: 'DUPLICATE_KEY', label: t('devices.card.duplicate') },
            ...(canEncode ? [{ value: 'ENCODE_KEY', label: t('devices.card.encode') }] : []),
          ]}
          value={action}
          onChange={(event) => setAction(event.target.value)}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label={t('devices.card.keyCount')} name="key-count" options={Array.from({ length: MAX_DOOR_KEYS }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))} value={keyCount} onChange={(event) => setKeyCount(event.target.value)} />
          {encoders.length > 0 && <Select label={t('devices.card.encoder')} name="key-encoder" options={encoders.map((encoder) => ({ value: encoder.code, label: encoder.label }))} value={encoderCode} onChange={(event) => setEncoderCode(event.target.value)} />}
        </div>
        <p className="text-xs text-ink-muted">{t('devices.card.keyHint', { room: lock.activeRoom ?? t('devices.card.roomFallback') })}</p>
      </div>
    </Modal>
  );
}

/** @param {{ reservationId: string, pbx: any, onClose: () => void }} props */
function PhoneDialog({ reservationId, pbx, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [at, setAt] = useState('');
  const send = useMutation({
    mutationFn: (body) => apiPost(`/devices/reservations/${reservationId}/phone`, body),
    onSuccess: (_result, body) => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      toastSuccess(body.action === 'WAKEUP_CALL' ? t('devices.card.wakeupSet') : t('devices.card.sentToPbx'));
      onClose();
    },
  });
  const supports = (capability) => pbx.device.capabilities.includes(capability);
  return (
    <Modal open title={t('devices.card.phoneTitle')} onClose={send.isPending ? () => {} : onClose} footer={<Button variant="outline" onClick={onClose} disabled={send.isPending}>{t('common.close')}</Button>}>
      <div className="flex flex-col gap-4">
        {send.isError && <Alert tone="danger" title={t('devices.common.notSent')}>{send.error.message}</Alert>}
        {supports('setDnd') && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" icon="bellOff" onClick={() => send.mutate({ action: 'SET_DND', enabled: true })} disabled={send.isPending}>{t('devices.card.dndOn')}</Button>
            <Button variant="outline" icon="bell" onClick={() => send.mutate({ action: 'SET_DND', enabled: false })} disabled={send.isPending}>{t('common.close')}</Button>
          </div>
        )}
        {supports('wakeupCall') && (
          <div className="flex flex-wrap items-end gap-2">
            <Input label={t('devices.card.wakeupAt')} name="wakeup-at" type="datetime-local" value={at} onChange={(event) => setAt(event.target.value)} className="w-full sm:w-64" />
            <Button icon="alarm" onClick={() => send.mutate({ action: 'WAKEUP_CALL', at })} disabled={send.isPending || !at}>{t('devices.card.wakeupSubmit')}</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
