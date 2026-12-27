import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HOUSEKEEPING_STATUS_LABELS, ROOM_OCCUPANCY_LABELS } from '@hotelos/hotel-contracts';
import { Badge, Button, EmptyState, Icon } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { HOUSEKEEPING_TONES, HousekeepingBadge, OccupancyBadge } from '../../components/RoomStateBadges.jsx';
import { api } from '../../lib/api.js';
import { priorityLabel, taskStatusLabel, taskTypeLabel } from '../../lib/housekeeping.js';
import { HOUSEKEEPING_CHANNEL, INVENTORY_CHANNEL } from '../../lib/socket.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { RoomDayBadges } from './RoomDayBadges.jsx';

const OFFLINE_REFRESH_MS = 60_000;

/** Kutu arka planları: rozet tonlarıyla aynı anlam, harita yoğunluğunda. */
const BOX_TONES = Object.freeze({
  DIRTY: 'bg-amber-100 border-amber-300 text-amber-900',
  CLEANING: 'bg-sky-100 border-sky-300 text-sky-900',
  CLEAN: 'bg-emerald-100 border-emerald-300 text-emerald-900',
  INSPECTED: 'bg-violet-100 border-violet-300 text-violet-900',
});

/**
 * Oda durum haritası: kat kat renkli kutular. Renk kat hizmeti durumudur;
 * köşe işaretleri bugünkü giriş / çıkış, arıza ve açık görevi gösterir.
 * Kutuların anlamı yalnızca renkte değil: tıklayınca ayrıntı açılır.
 */
export function HousekeepingFloorMapTab() {
  const t = useT();
  const [selected, setSelected] = useState(null);

  // Hem görev hem oda durumu haberleri haritayı tazeler.
  const live = useLiveChannel(HOUSEKEEPING_CHANNEL, { queryKeys: [['housekeeping', 'floor-map']], minIntervalMs: 1500 });
  useLiveChannel(INVENTORY_CHANNEL, { queryKeys: [['housekeeping', 'floor-map']], minIntervalMs: 1500 });

  const map = useQuery({
    queryKey: ['housekeeping', 'floor-map'],
    queryFn: () => api('/housekeeping/floor-map'),
    refetchInterval: live.isLive ? false : OFFLINE_REFRESH_MS,
    placeholderData: (previous) => previous,
  });

  // Yükleniyor ve hata ayrı: hata "oda yok" diye okunmasın.
  if (!map.data) return <QueryFallback query={map} errorTitle={t('housekeeping.map.loadFailed')} />;
  const floors = map.data.floors;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {Object.keys(HOUSEKEEPING_STATUS_LABELS).map((status) => (
          <Badge key={status} tone={HOUSEKEEPING_TONES[status] ?? 'neutral'} dot>
            {t(`housekeeping.roomStatus.${status}`)}
          </Badge>
        ))}
        <span className="flex items-center gap-1 text-ink-muted">
          <Icon name="arrowRight" className="h-3.5 w-3.5" /> {t('housekeeping.map.arrival')}
        </span>
        <span className="flex items-center gap-1 text-ink-muted">
          <Icon name="logout" className="h-3.5 w-3.5" /> {t('housekeeping.map.departure')}
        </span>
        <span className="flex items-center gap-1 text-ink-muted">
          <Icon name="star" className="h-3.5 w-3.5" /> {t('housekeeping.map.vip')}
        </span>
        <span className="flex items-center gap-1 text-ink-muted">
          <Icon name="alertTriangle" className="h-3.5 w-3.5" /> {t('housekeeping.map.fault')}
        </span>
        <span className="flex items-center gap-1 text-ink-muted">
          <Icon name="sparkles" className="h-3.5 w-3.5" /> {t('housekeeping.map.task')}
        </span>
        <Badge tone={live.isLive ? 'success' : 'warning'} className="ml-auto">
          {live.isLive ? t('common.live') : t('common.notLive')}
        </Badge>
      </div>

      {floors.length === 0 ? (
        <EmptyState icon="bed" title={t('housekeeping.map.emptyTitle')} description={t('housekeeping.map.emptyDescription')} />
      ) : (
        floors.map((floor) => (
          <section key={floor.floor} className="flex flex-col gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wide text-ink-muted">{t('housekeeping.floorNumber', { floor: floor.floor })}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
              {floor.rooms.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => setSelected(room)}
                  className={`relative flex min-h-16 flex-col items-start justify-between rounded-item border p-2 text-left shadow-soft transition-transform hover:-translate-y-0.5 ${
                    BOX_TONES[room.housekeepingStatus] ?? 'border-line bg-surface'
                  } ${room.blocked ? 'opacity-60 ring-2 ring-red-400' : ''}`}
                >
                  <span className="text-sm font-black">{room.number}</span>
                  <span className="flex w-full items-center justify-between text-[11px] font-semibold">
                    <span>{room.occupancy === 'OCCUPIED' ? t('housekeeping.map.occupied') : t('housekeeping.map.vacant')}</span>
                    <span className="flex items-center gap-0.5">
                      {room.vipLevel && <Icon name="star" className="h-3 w-3" />}
                      {room.arrivalToday && <Icon name="arrowRight" className="h-3 w-3" />}
                      {room.departureToday && <Icon name="logout" className="h-3 w-3" />}
                      {(room.blocked || room.openTask?.issue) && <Icon name="alertTriangle" className="h-3 w-3" />}
                      {room.openTask && <Icon name="sparkles" className="h-3 w-3" />}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))
      )}

      {selected && <RoomDetailDialog room={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

/** @param {{ room: object, onClose: () => void }} props */
function RoomDetailDialog({ room, onClose }) {
  const t = useT();
  return (
    <Modal
      open
      title={t('housekeeping.roomNumber', { room: room.number })}
      onClose={onClose}
      size="sm"
      footer={
        <Button variant="outline" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap gap-2">
          <HousekeepingBadge status={room.housekeepingStatus} />
          <OccupancyBadge occupancy={room.occupancy} />
          {room.blocked && <Badge tone="danger">{t('housekeeping.map.blocked')}</Badge>}
          <RoomDayBadges day={room} />
        </div>
        {room.openTask ? (
          <div className="rounded-item bg-surface-muted p-3">
            <p className="font-semibold">
              {t('housekeeping.map.openTask', { type: taskTypeLabel(room.openTask.type), status: taskStatusLabel(room.openTask.status) })}
            </p>
            <p className="text-ink-muted">
              {t('housekeeping.map.taskMeta', { priority: priorityLabel(room.openTask.priority), name: room.openTask.assignedTo?.name ?? t('housekeeping.map.unassigned') })}
              {room.openTask.issue ? ` · ${t('housekeeping.map.issueReported')}` : ''}
            </p>
          </div>
        ) : (
          <p className="text-ink-muted">{t('housekeeping.map.noOpenTask')} {ROOM_OCCUPANCY_LABELS[room.occupancy] ? t(`housekeeping.occupancy.${room.occupancy}`) : ''}</p>
        )}
      </div>
    </Modal>
  );
}
