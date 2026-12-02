import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEVICE_ACTION_LABELS, DEVICE_COMMAND_STATUS_LABELS, MAX_DOOR_KEYS } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input, Select, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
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
  useDevicesLive();
  const can = useCan();
  const canOperate = can(PERMISSIONS.DEVICES_OPERATE);
  const [dialog, setDialog] = useState(/** @type {'keys' | 'phone' | null} */ (null));
  const query = useQuery({ queryKey: deviceKeys.reservation(reservationId), queryFn: () => api(`/devices/reservations/${reservationId}`) });
  if (query.isPending) return <Card title="Kapı kartı ve telefon"><Spinner label="Yükleniyor…" className="py-4" /></Card>;
  if (query.isError) return null;
  const { lock, pbx, commands } = query.data;
  if (!lock && !pbx && commands.length === 0) return null;
  const failed = commands.filter((row) => row.status === 'FAILED');

  return (
    <Card title="Kapı kartı ve telefon" description={[lock && `Kilit: ${lock.device.name}`, pbx && `Santral: ${pbx.device.name}`].filter(Boolean).join(' · ')}>
      <div className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap gap-2">
          {lock && <Badge tone={lock.activeRoom ? 'success' : 'neutral'}>{lock.activeRoom ? `Kart oda ${lock.activeRoom} için` : 'Geçerli kart yok'}</Badge>}
          {pbx && <Badge tone={pbx.activeRoom ? 'success' : 'neutral'}>{pbx.activeRoom ? `Hat açık (oda ${pbx.activeRoom})` : 'Hat kapalı'}</Badge>}
        </div>
        {failed.length > 0 && (
          <Alert tone="danger" title="Yapılamayan işlem var">
            {failed.length} komut cihaza işlenemedi; <Link to="/donanim/komutlar" className="font-semibold underline">Donanım → Komutlar</Link>'dan tekrar deneyin ya da elle yapıp işaretleyin.
          </Alert>
        )}
        {canOperate && inHouse && (
          <div className="flex flex-wrap gap-2">
            {lock && (
              <Button size="sm" variant="outline" icon="key" onClick={() => setDialog('keys')}>
                Kart kopyala / yeniden kodla
              </Button>
            )}
            {pbx && (
              <Button size="sm" variant="outline" icon="phone" onClick={() => setDialog('phone')}>
                Rahatsız etmeyin / uyandırma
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
                    {DEVICE_ACTION_LABELS[row.action] ?? row.action}
                    {row.keyCount ? ` · ${row.keyCount} kart` : ''}
                  </Link>
                  <span className="block text-xs text-ink-muted">
                    Oda {commandRoomText(row)} · {formatDateTime(row.createdAt)}
                    {row.status === 'FAILED' && row.errorMessage ? ` · ${row.errorMessage}` : ''}
                  </span>
                </span>
                <Badge tone={commandTone(row.status)}>{DEVICE_COMMAND_STATUS_LABELS[row.status] ?? row.status}</Badge>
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
  const queryClient = useQueryClient();
  const encoders = lock.device.options.encoders;
  const [action, setAction] = useState('DUPLICATE_KEY');
  const [keyCount, setKeyCount] = useState('1');
  const [encoderCode, setEncoderCode] = useState(encoders[0]?.code ?? '');
  const mutation = useMutation({
    mutationFn: () => apiPost(`/devices/reservations/${reservationId}/keys`, { action, keyCount: Number(keyCount), encoderCode: encoderCode || null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      toastSuccess('Kart kodlayıcıya gönderildi; kartı kodlayıcıya koyun');
      onClose();
    },
  });
  const canEncode = lock.device.capabilities.includes('encodeKey');
  return (
    <Modal
      open
      title="Kart kopyala / yeniden kodla"
      onClose={mutation.isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>Vazgeç</Button>
          <Button icon="key" onClick={() => mutation.mutate()} disabled={mutation.isPending}>{mutation.isPending ? 'Gönderiliyor…' : 'Gönder'}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {mutation.isError && <Alert tone="danger" title="Gönderilmedi">{mutation.error.message}</Alert>}
        <Select
          label="İşlem"
          name="key-action"
          options={[
            { value: 'DUPLICATE_KEY', label: 'Kart kopyala — eski kartlar geçerli kalır' },
            ...(canEncode ? [{ value: 'ENCODE_KEY', label: 'Yeniden kodla — eski kartlar geçersiz olur (kayıp kart)' }] : []),
          ]}
          value={action}
          onChange={(event) => setAction(event.target.value)}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Kart sayısı" name="key-count" options={Array.from({ length: MAX_DOOR_KEYS }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))} value={keyCount} onChange={(event) => setKeyCount(event.target.value)} />
          {encoders.length > 0 && <Select label="Kodlayıcı" name="key-encoder" options={encoders.map((encoder) => ({ value: encoder.code, label: encoder.label }))} value={encoderCode} onChange={(event) => setEncoderCode(event.target.value)} />}
        </div>
        <p className="text-xs text-ink-muted">Kart, misafirin şu anki odası ({lock.activeRoom ?? 'oda'}) ve çıkış tarihine kadar geçerli kodlanır.</p>
      </div>
    </Modal>
  );
}

/** @param {{ reservationId: string, pbx: any, onClose: () => void }} props */
function PhoneDialog({ reservationId, pbx, onClose }) {
  const queryClient = useQueryClient();
  const [at, setAt] = useState('');
  const send = useMutation({
    mutationFn: (body) => apiPost(`/devices/reservations/${reservationId}/phone`, body),
    onSuccess: (_result, body) => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      toastSuccess(body.action === 'WAKEUP_CALL' ? 'Uyandırma kuruldu' : 'Santrale gönderildi');
      onClose();
    },
  });
  const supports = (capability) => pbx.device.capabilities.includes(capability);
  return (
    <Modal open title="Oda telefonu" onClose={send.isPending ? () => {} : onClose} footer={<Button variant="outline" onClick={onClose} disabled={send.isPending}>Kapat</Button>}>
      <div className="flex flex-col gap-4">
        {send.isError && <Alert tone="danger" title="Gönderilmedi">{send.error.message}</Alert>}
        {supports('setDnd') && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" icon="bellOff" onClick={() => send.mutate({ action: 'SET_DND', enabled: true })} disabled={send.isPending}>Rahatsız etmeyin aç</Button>
            <Button variant="outline" icon="bell" onClick={() => send.mutate({ action: 'SET_DND', enabled: false })} disabled={send.isPending}>Kapat</Button>
          </div>
        )}
        {supports('wakeupCall') && (
          <div className="flex flex-wrap items-end gap-2">
            <Input label="Uyandırma (otel saati)" name="wakeup-at" type="datetime-local" value={at} onChange={(event) => setAt(event.target.value)} className="w-full sm:w-64" />
            <Button icon="alarm" onClick={() => send.mutate({ action: 'WAKEUP_CALL', at })} disabled={send.isPending || !at}>Uyandırma kur</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
