import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, EmptyState, Input } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { prepListHtml, printHtml } from '../../lib/posPrint.js';
import { RS_STATUS_TONES, clockText, orderPath, rsKeys } from '../../lib/roomService.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { toastError } from '../../store/toast.js';
import { RoomServiceTabs } from './RoomServiceTabs.jsx';

const OFFLINE_REFRESH_MS = 60_000;

/** @param {string} day "YYYY-AA-GG" @param {number} offset gün */
const shiftDay = (day, offset) => new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * Hazırlık listesi (modül 41, kahvaltı kartı): seçilen gün teslim saatli siparişler — günün üretim toplamı (ürün başına
 * adet, notlu kalem ayrı) ve 15 dakikalık teslim aralıkları (aralığın toplamı, odalar ve kalemleri, durumları).
 * Mutfak sabah bu listeyle hazırlar; yazdırılabilir. Gün otelin günüdür.
 */
export function RoomServicePrepPage() {
  const t = useT();
  const { isLive = true } = useOutletContext() ?? {};
  const { today, timeZone } = useHotelToday();
  const [date, setDate] = useState('');
  const day = date || shiftDay(today, 1);
  const query = useQuery({
    queryKey: rsKeys.prep({ date: day }),
    queryFn: () => api(withQuery('/pos/room-service/prep', { date: day })),
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
    placeholderData: keepPreviousData,
  });
  const prep = query.data;
  const print = () => {
    if (!printHtml(prepListHtml(prep))) toastError(t('purchasing.common.printBlocked'));
  };

  return (
    <div className="flex flex-col gap-4">
      <RoomServiceTabs />
      <div className="flex flex-wrap items-end gap-3">
        <ChoiceChips
          label={t('banquet.docs.day')}
          options={[
            { value: today, label: t('common.today') },
            { value: shiftDay(today, 1), label: t('common.tomorrow') },
          ]}
          value={day}
          onChange={(value) => setDate(value || '')}
        />
        <Input label={t('pos.rsPrep.otherDay')} name="rs-prep-date" type="date" value={day} onChange={(event) => setDate(event.target.value)} className="w-44" />
        {prep && prep.total > 0 && (
          <Button type="button" variant="outline" icon="fileText" onClick={print}>
            {t('purchasing.common.print')}
          </Button>
        )}
      </div>
      {query.isPending || query.isError ? (
        <QueryFallback query={query} errorTitle={t('pos.rsPrep.loadFailed')} />
      ) : prep.total === 0 ? (
        <Card>
          <EmptyState icon="calendar" title={t('pos.rsPrep.empty')} description={t('pos.rsPrep.emptyHint')} />
        </Card>
      ) : (
        <>
          {prep.truncated && <Alert tone="warning" title={t('pos.rsPrep.truncatedTitle')}>{t('pos.rsPrep.truncated', { count: prep.total })}</Alert>}
          <section aria-label={t('banquet.page.summary')} className="flex flex-wrap gap-x-6 gap-y-2 rounded-panel border border-line bg-surface px-4 py-3 text-sm shadow-soft">
            <span>
              {t('pos.rsPrep.orders', { count: prep.total })}
            </span>
            <span>{t('pos.rsPrep.scheduled', { count: prep.counts.scheduled })}</span>
            <span>{t('pos.rsPrep.inKitchen', { count: prep.counts.inKitchen })}</span>
            <span>{t('pos.rsPrep.out', { count: prep.counts.out })}</span>
          </section>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <Card title={t('pos.rsPrep.dayList')} description={t('pos.rsPrep.dayListHint')}>
              <ItemTotals items={prep.items} />
            </Card>
            <div className="flex flex-col gap-4">
              {prep.slots.map((slot) => (
                <Card key={slot.time} title={`${slot.time} · ${t('pos.print.rooms', { count: slot.orders.length })}`} description={t('pos.rsPrep.slot', { minutes: prep.slotMinutes })}>
                  <ItemTotals items={slot.items} compact />
                  <ul className="mt-3 flex flex-col divide-y divide-line">
                    {slot.orders.map((order) => (
                      <li key={order.id} className="py-2 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link to={orderPath(order.id)} className="font-bold text-ink hover:underline">
                            {t('pos.check.room', { room: order.movedTo ?? order.roomNumber })}
                          </Link>
                          <span className="text-ink-soft">{clockText(order.deliverAt, timeZone)} · {t('pos.print.covers', { count: order.covers })} · {order.guestName}</span>
                          <Badge tone={RS_STATUS_TONES[order.status]}>{t(`pos.rsStatus.${order.status}`)}</Badge>
                        </div>
                        <p className="text-ink-soft">
                          {order.items.map((item) => `${item.quantity} × ${item.name}${item.note ? ` (${item.note})` : ''}`).join(', ')}
                        </p>
                        {order.note && <p className="text-xs italic text-ink-muted">{t('kitchen.print.note', { note: order.note })}</p>}
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** @param {{ items: Array<{ menuItemId: string, name: string, note: string | null, quantity: number }>, compact?: boolean }} props */
function ItemTotals({ items, compact = false }) {
  const t = useT();
  if (!items.length) return <p className="text-sm text-ink-muted">{t('pos.rsPrep.noItems')}</p>;
  return (
    <ul className={`grid gap-1 ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1'}`}>
      {items.map((item) => (
        <li key={`${item.menuItemId}|${item.note ?? ''}`} className="flex items-baseline justify-between gap-2 rounded-item bg-surface-muted px-2.5 py-1.5 text-sm">
          <span className="min-w-0 truncate">
            {item.name}
            {item.note && <span className="ml-1 text-xs italic text-ink-soft">({item.note})</span>}
          </span>
          <strong className="tabular-nums text-ink">{item.quantity}</strong>
        </li>
      ))}
    </ul>
  );
}
