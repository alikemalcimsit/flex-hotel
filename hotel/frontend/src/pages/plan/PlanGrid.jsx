import { memo, useMemo } from 'react';
import { Icon } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { formatDate, formatPercent } from '../../lib/format.js';
import { countText, guestsText } from './planText.jsx';
import {
  BLOCK_TONES,
  DROP_TONES,
  RESERVATION_TONES,
  conflictOnRow,
  dayLabel,
  occupancyTone,
  remainingStay,
  standingMarks,
} from './planTheme.js';
import { StandingMarks } from './StandingMarks.jsx';
import { vipLabel } from '../../lib/stayProfile.js';
import { canResize, dayIndexAt, ghostFor } from './dateDrag.js';

/**
 * Oda planı ızgarası: satır oda, sütun gece.
 *
 * ### Neden tek bir CSS grid
 *
 * Her satır, başlıkla aynı sütun şablonunu kullanan bir grid. Barlar
 * `grid-column: start / span n` ile yerleşir; böylece piksel hesabı yok,
 * sütun genişliği değişince (7 gün ↔ 45 gün) barlar kendiliğinden oturur.
 * Zemin hücreleri, arıza barları ve rezervasyon barları aynı satırda üst üste
 * durur — DOM sırası katmanları belirler.
 *
 * ### Çıkış günü boyanmaz
 *
 * Bir sütun bir **gece**dir. 15-18 rezervasyonu üç sütun kaplar (15, 16, 17);
 * 18 sütunu boştur, çünkü o sabah oda boşalır ve aynı gün tekrar satılabilir.
 *
 * ### Büyük otelde akıcılık
 *
 * 100 oda × 45 gün 4500 hücre demek. Satırlar `memo` ile sarılı: sürükleme
 * sırasında yalnızca ipucu değişen satırlar yeniden çizilir. Satır sınırında
 * `dragleave` iç öğeler arasında geçerken de tetiklenir; hedefin gerçekten
 * satırdan çıkıp çıkmadığına bakılır, yoksa satır yanıp söner.
 *
 * ### Tarih sürükleme (modül 5)
 *
 * Bar **aynı satırda** yatay bırakılırsa tarihler kayar; sağ kenardaki
 * tutamaç yalnızca çıkışı değiştirir. Hangi sütuna bırakıldığı fare konumundan
 * hesaplanır (`dayIndexAt`): gece sütunları eşit genişlikte olduğu için satırın
 * genişliğinden sütun genişliği çıkar. Sürüklerken hedef satırda kesik çizgili
 * "hayalet" bar yeni tarihleri gösterir. Kurallar saf: `dateDrag.js`.
 *
 * ### Sürükle-bırak bir kısayol, tek yol değil
 *
 * Dokunmatik ekranda ve klavyeyle sürükleme çalışmaz; her bar odaklanabilir ve
 * Enter ile detay çekmecesini açar, oda değişikliği oradan da yapılabilir.
 * Sürüklerken gösterilen yeşil/kırmızı çerçeve yalnızca **ipucu**: kararı
 * (arıza kaydı, kapasite, overbooking) sunucu verir.
 */

/** Bir gecenin en dar hâli; altına inince yatay kaydırma başlar. */
const MIN_CELL_PX = 54;

/** Solda sabit duran oda sütununun genişliği. */
const ROOM_COLUMN_PX = 188;

/** Satır yüksekliği; oda paylaşılıyorsa (paket C) her misafir kendi şeridinde durur ve satır uzar. */
const ROW_HEIGHT_PX = 48;
const LANE_HEIGHT_PX = 28;
const LANE_GAP_PX = 4;

/** @param {number} lane @param {number} laneCount @returns {React.CSSProperties} */
const laneStyle = (lane, laneCount) => (laneCount > 1 ? { alignSelf: 'start', height: LANE_HEIGHT_PX - LANE_GAP_PX, marginTop: LANE_GAP_PX + lane * LANE_HEIGHT_PX } : {});

/** Taşınabilir durumlar: çıkış yapmış konaklama artık hareket ettirilemez. */
const MOVABLE_STATUSES = new Set(['PENDING', 'CONFIRMED', 'CHECKED_IN']);

/**
 * Olayın fare konumu, verilen satırın hangi gece sütununa düşüyor?
 * @param {{ clientX: number }} event @param {Element | null} rowElement @param {number} dayCount
 */
function dayIndexFromEvent(event, rowElement, dayCount) {
  if (!rowElement) return null;
  const rect = rowElement.getBoundingClientRect();
  return dayIndexAt({ clientX: event.clientX, rowLeft: rect.left, rowWidth: rect.width, roomColumnPx: ROOM_COLUMN_PX, dayCount });
}

/**
 * Sürükleme sırasında satırın ipucu: `valid` / `invalid` / `null` (çerçevesiz).
 * Oda değişikliğinde kendi satırı geçersizdir ama aynı satırda tarih kaydırılabilir:
 * orada yalnızca hayalet bar varsa yeşil çerçeve.
 */
function rowHint({ dragging, room, stay, ghost }) {
  if (!dragging) return null;
  if (dragging.mode === 'RESIZE') return dragging.roomId === room.id ? 'valid' : 'invalid';
  if (dragging.roomId === room.id) return ghost ? 'valid' : null;
  return conflictOnRow(room, stay, dragging.reservationId, dragging.shareId) ? 'invalid' : 'valid';
}

const HOUSEKEEPING_DOTS = Object.freeze({
  DIRTY: 'bg-warning',
  CLEANING: 'bg-sky-500',
  CLEAN: 'bg-success',
  INSPECTED: 'bg-violet-500',
});

/** @param {(key: string, fallback?: string) => string} t @param {{ occupancy: string, housekeepingStatus: string }} room */
function roomStateLabel(t, room) {
  const occupancy = t(`roomPlan.occupancy.${room.occupancy}`, room.occupancy);
  const housekeeping = t(`roomPlan.housekeeping.${room.housekeepingStatus}`, room.housekeepingStatus);
  return `${occupancy} · ${housekeeping}`;
}

/**
 * Arama kelimelerinin hepsi barın adında ya da onay kodunda geçiyor mu?
 * (Sunucu odayı bu kelimelerle buldu; ekran hangi barın eşleştiğini gösterir.)
 * @param {object} bar
 * @param {string[]} tokens küçük harfe çevrilmiş
 */
function barMatches(bar, tokens) {
  if (tokens.length === 0) return false;
  const haystack = `${bar.guestName ?? ''} ${bar.confirmationCode}`.toLocaleLowerCase('tr');
  return tokens.every((token) => haystack.includes(token));
}

/**
 * @param {(key: string, vars?: object) => string} t
 * @param {string} date
 * @param {object | undefined} stats
 */
function summaryTitle(t, date, stats) {
  const { dayMonth } = dayLabel(date);
  if (!stats) return dayMonth;
  return t('roomPlan.grid.daySummary', { ...stats, date: dayMonth, occupancy: formatPercent(stats.occupancyPct) });
}

/**
 * @param {{
 *   window: { dates: string[], today: string },
 *   summary: Array<object>,
 *   rooms: Array<object>,
 *   canOperate: boolean,
 *   canEditDates: boolean,
 *   dragging: { mode?: 'MOVE' | 'RESIZE', reservationId: string, checkIn: string, checkOut: string, status: string, roomId: string | null, grabIndex?: number | null } | null,
 *   dropTarget: { roomId: string, dayIndex: number | null } | null,
 *   search: string,
 *   onDragStartReservation: (payload: object) => void,
 *   onDragEnd: () => void,
 *   onDropOnRoom: (room: object, dayIndex: number | null) => void,
 *   onHoverRoom: (roomId: string | null, dayIndex?: number | null) => void,
 *   onSelectReservation: (reservationId: string) => void,
 *   onCreateReservation?: (room: object, date: string) => void,
 * }} props
 *
 * `onCreateReservation` verilirse (rezervasyon açma yetkisi) bugünden itibaren
 * boş hücreler tıklanabilir: o odaya o gün girişli yeni rezervasyon formu açılır.
 *
 * `canOperate` (oda işlemleri) oda değişikliğini, `canEditDates` (rezervasyon
 * yönetimi) tarih sürüklemeyi açar; ikisinden biri varsa bar sürüklenebilir.
 */
export function PlanGrid({
  window: planWindow,
  summary,
  rooms,
  canOperate,
  canEditDates,
  dragging,
  dropTarget,
  search,
  onDragStartReservation,
  onDragEnd,
  onDropOnRoom,
  onHoverRoom,
  onSelectReservation,
  onCreateReservation,
}) {
  const t = useT();
  const { dates, today } = planWindow;
  const template = `${ROOM_COLUMN_PX}px repeat(${dates.length}, minmax(${MIN_CELL_PX}px, 1fr))`;
  const summaryByDate = useMemo(() => new Map(summary.map((entry) => [entry.date, entry])), [summary]);
  const days = useMemo(
    () => dates.map((date) => ({ date, ...dayLabel(date), isToday: date === today, isPast: date < today })),
    [dates, today],
  );
  const tokens = useMemo(
    () =>
      (search ?? '')
        .toLocaleLowerCase('tr')
        .split(/\s+/)
        .filter(Boolean),
    [search],
  );

  // Sürüklenen konaklamanın yeni odada geçireceği geceler (içerideki misafir için bugünden).
  const stay = dragging ? remainingStay(dragging, today) : null;

  return (
    // Kaydırma ızgaranın **kendi içinde**: başlık satırı yukarıda yapışık
    // kalsın (40 odalık sayfada 20. satırdayken hangi gündeyiz sorusu).
    <div className="max-h-[68vh] overflow-auto rounded-card bg-surface shadow-card">
      <div className="min-w-max">
        {/* ── Başlık: günler ve günlük özet ── */}
        <div
          className="sticky top-0 z-30 border-b border-line bg-surface-muted"
          style={{ display: 'grid', gridTemplateColumns: template }}
        >
          <div className="sticky left-0 z-10 border-r border-line bg-surface-muted px-4 py-2 text-[0.7rem] font-bold uppercase tracking-[0.08em] text-ink-muted">
            {t('roomPlan.grid.room')}
          </div>
          {days.map((day) => {
            const stats = summaryByDate.get(day.date);
            return (
              <div
                key={day.date}
                aria-current={day.isToday ? 'date' : undefined}
                title={summaryTitle(t, day.date, stats)}
                className={`border-l border-line px-1 py-1.5 text-center ${day.isWeekend ? 'bg-info-soft/60' : ''} ${
                  day.isToday ? 'shadow-[inset_0_-3px_0_var(--color-sec)]' : ''
                }`}
              >
                <div className={`text-[0.7rem] font-bold capitalize ${day.isToday ? 'text-sec-strong' : 'text-ink-muted'}`}>
                  {day.isToday ? t('common.today') : day.weekday}
                </div>
                <div className="text-xs font-semibold tabular-nums text-ink">{day.dayMonth}</div>
                {stats && (
                  <div className="mt-0.5 flex items-center justify-center gap-1 text-[0.65rem] font-bold tabular-nums leading-none">
                    <span className="text-success-ink">
                      <span aria-hidden="true">↓</span>
                      {stats.arrivals}
                      <span className="sr-only"> {t('roomPlan.grid.srArrivals')},</span>
                    </span>
                    <span className="text-ink-muted">
                      <span aria-hidden="true">↑</span>
                      {stats.departures}
                      <span className="sr-only"> {t('roomPlan.grid.srDepartures')},</span>
                    </span>
                  </div>
                )}
                {stats && (
                  <div className={`text-[0.65rem] font-bold tabular-nums ${occupancyTone(stats.occupancyPct)}`}>
                    <span className="sr-only">{t('roomPlan.grid.srOccupancy')} </span>{formatPercent(stats.occupancyPct)}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {rooms.map((room) => {
          const isTarget = dropTarget?.roomId === room.id;
          const ghost =
            isTarget && dragging
              ? ghostFor({ payload: dragging, roomId: room.id, dropIndex: dropTarget.dayIndex, dates, today })
              : null;
          const hint = rowHint({ dragging, room, stay, ghost });
          return (
            <RoomRow
              key={room.id}
              room={room}
              days={days}
              template={template}
              hint={hint}
              isTarget={isTarget}
              ghost={ghost}
              canOperate={canOperate}
              canEditDates={canEditDates}
              draggingKey={dragging?.key ?? null}
              tokens={tokens}
              onDragStartReservation={onDragStartReservation}
              onDragEnd={onDragEnd}
              onDropOnRoom={onDropOnRoom}
              onHoverRoom={onHoverRoom}
              onSelectReservation={onSelectReservation}
              onCreateReservation={onCreateReservation}
            />
          );
        })}
      </div>
    </div>
  );
}

const RoomRow = memo(function RoomRow({
  room,
  days,
  template,
  hint,
  isTarget,
  ghost,
  canOperate,
  canEditDates,
  draggingKey,
  tokens,
  onDragStartReservation,
  onDragEnd,
  onDropOnRoom,
  onHoverRoom,
  onSelectReservation,
  onCreateReservation,
}) {
  const t = useT();
  const stateLabel = roomStateLabel(t, room);
  const canDrop = canOperate || canEditDates;
  const laneCount = 1 + Math.max(0, ...room.reservations.map((bar) => bar.lane));
  const cellHeight = laneCount > 1 ? laneCount * LANE_HEIGHT_PX + LANE_GAP_PX : ROW_HEIGHT_PX;
  const sharersOf = (bar) =>
    bar.shareId ? room.reservations.filter((other) => other.shareId === bar.shareId && other.id !== bar.id).map((other) => other.guestName ?? other.confirmationCode) : [];
  return (
    <div
      style={{ display: 'grid', gridTemplateColumns: template }}
      // Sürükleme sırasında dolu satırlar soluklaşır (nereye bırakabileceğim
      // bir bakışta görünsün), üzerine gelinen satır yeşil/kırmızı çerçeve alır.
      className={`border-b border-line/70 transition-colors duration-150 ${isTarget && hint ? DROP_TONES[hint] : ''} ${
        hint === 'invalid' && !isTarget ? 'opacity-50' : ''
      }`}
      onDragOver={(event) => {
        if (!canDrop) return;
        // preventDefault olmadan tarayıcı "bırakılamaz" der.
        event.preventDefault();
        onHoverRoom(room.id, dayIndexFromEvent(event, event.currentTarget, days.length));
      }}
      onDragLeave={(event) => {
        // İç öğeler arasında geçmek satırdan çıkmak değildir.
        if (event.currentTarget.contains(event.relatedTarget)) return;
        onHoverRoom(null);
      }}
      onDrop={(event) => {
        if (!canDrop) return;
        event.preventDefault();
        // Sürüklenen kaydın ne olduğuna ebeveyn karar verir (ref'ten okur):
        // bu kapanış, sürükleme başladığı anda çizilmiş olabilir.
        onDropOnRoom(room, dayIndexFromEvent(event, event.currentTarget, days.length));
      }}
    >
      <div className="sticky left-0 z-10 flex items-center gap-2 border-r border-line bg-surface px-4 py-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-bold tabular-nums text-ink">{room.number}</span>
            <span className="truncate text-[0.7rem] font-semibold text-ink-muted">{room.roomTypeCode}</span>
            {room.condition !== 'IN_SERVICE' && (
              <span
                title={BLOCK_TONES[room.condition] ? t(BLOCK_TONES[room.condition].labelKey) : undefined}
                className={`rounded-full px-1.5 py-0.5 text-[0.6rem] font-bold ${
                  room.condition === 'OUT_OF_ORDER' ? 'bg-danger-soft text-danger-ink' : 'bg-black/[0.06] text-ink-soft'
                }`}
              >
                {room.condition === 'OUT_OF_ORDER' ? t('roomPlan.grid.outOfOrderShort') : t('roomPlan.grid.outOfServiceShort')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[0.7rem] text-ink-muted" title={stateLabel}>
            <span
              aria-hidden="true"
              className={`size-1.5 rounded-full ${room.occupancy === 'OCCUPIED' ? 'bg-info' : 'bg-ink-muted/40'}`}
            />
            <span
              aria-hidden="true"
              className={`size-1.5 rounded-full ${HOUSEKEEPING_DOTS[room.housekeepingStatus] ?? 'bg-ink-muted/40'}`}
            />
            <span className="truncate">{t('roomPlan.shared.floor', { floor: room.floor })}</span>
            <span className="sr-only">, {stateLabel}</span>
          </div>
        </div>
      </div>

      {/* Zemin hücreleri: hafta sonu tonu, bugün çizgisi, boş satırda bırakma alanı */}
      {days.map((day, index) => {
        const cell = { gridColumn: index + 2, gridRow: 1, height: cellHeight };
        const tone = `border-l border-line/60 ${day.isWeekend ? 'bg-info-soft/30' : ''} ${
          day.isToday ? 'shadow-[inset_2px_0_0_var(--color-sec)]' : ''
        }`;
        // Rezervasyon çubukları ve arıza kayıtları hücrenin üstünde durur;
        // tıklama yalnızca gerçekten boş kalan yere düşer.
        if (!onCreateReservation || day.isPast) {
          return <div key={day.date} style={cell} className={tone} />;
        }
        return (
          <button
            key={day.date}
            type="button"
            style={cell}
            className={`${tone} cursor-cell transition-colors hover:bg-info-soft/60 focus-visible:bg-info-soft/60 focus-visible:outline-none`}
            aria-label={t('roomPlan.grid.createAria', { room: room.number, date: day.date })}
            title={t('roomPlan.grid.createTitle')}
            onClick={() => onCreateReservation(room, day.date)}
          />
        );
      })}

      {/* Arıza kayıtları rezervasyonların altında kalır. */}
      {room.blocks.map((block) => (
        <div
          key={block.id}
          style={{ gridColumn: `${block.startIndex + 2} / span ${block.span}`, gridRow: 1 }}
          className={`z-10 m-1 flex items-center gap-1 self-center overflow-hidden rounded-item px-2 py-1 text-[0.7rem] font-semibold ${
            BLOCK_TONES[block.type]?.bar ?? ''
          }`}
          title={t('roomPlan.grid.blockTitle', {
            type: BLOCK_TONES[block.type] ? t(BLOCK_TONES[block.type].labelKey) : block.type,
            reason: block.reason,
            from: formatDate(block.startDate),
            to: block.endDate ? formatDate(block.endDate) : t('roomPlan.shared.openEnded'),
          })}
        >
          <Icon name="alertTriangle" className="size-3 shrink-0" />
          <span className="truncate">{block.reason}</span>
        </div>
      ))}

      {ghost && (
        <div
          aria-hidden="true"
          style={{ gridColumn: `${ghost.startIndex + 2} / span ${ghost.span}`, gridRow: 1 }}
          className="pointer-events-none z-30 m-1 flex h-8 items-center justify-center self-center overflow-hidden rounded-item border-2 border-dashed border-sec bg-sec/10 px-2 text-[0.7rem] font-bold tabular-nums text-sec-strong"
        >
          <span className="truncate">
            {formatDate(ghost.checkIn)} → {formatDate(ghost.checkOut)}
          </span>
        </div>
      )}

      {room.reservations.map((bar) => (
        <ReservationBar
          key={bar.key}
          bar={bar}
          room={room}
          laneCount={laneCount}
          sharers={sharersOf(bar)}
          dayCount={days.length}
          canOperate={canOperate}
          canEditDates={canEditDates}
          isDragging={draggingKey === bar.key}
          isMatch={barMatches(bar, tokens)}
          onDragStart={onDragStartReservation}
          onDragEnd={onDragEnd}
          onSelect={onSelectReservation}
        />
      ))}
    </div>
  );
});

function ReservationBar({ bar, room, laneCount, sharers, dayCount, canOperate, canEditDates, isDragging, isMatch, onDragStart, onDragEnd, onSelect }) {
  const t = useT();
  const tone = RESERVATION_TONES[bar.status] ?? RESERVATION_TONES.CONFIRMED;
  // Kapanmış dilim (misafir buradan taşındı) geçmiştir; sürüklenemez.
  const draggable = (canOperate || canEditDates) && !bar.movedOut && MOVABLE_STATUSES.has(bar.status);
  const resizable = canEditDates && canResize(bar);
  const basePayload = {
    key: bar.key,
    reservationId: bar.id,
    roomId: room.id,
    checkIn: bar.checkIn,
    checkOut: bar.checkOut,
    status: bar.status,
    guestName: bar.guestName,
    confirmationCode: bar.confirmationCode,
    roomNumber: room.number,
    shareId: bar.shareId,
  };
  const summary = [
    `${bar.guestName ?? t('roomPlan.shared.guest')} · ${bar.confirmationCode} · ${t(tone.labelKey)}`,
    t('roomPlan.grid.barDates', {
      checkIn: formatDate(bar.checkIn),
      checkOut: formatDate(bar.checkOut),
      nights: countText(t, 'roomPlan.shared.nights', bar.nights),
      guests: guestsText(t, bar.adults, bar.children),
    }),
    standingMarks(bar.standing).map((mark) => (mark === 'VIP' ? vipLabel(bar.standing.vipLevel) : t(`stay.standing.${mark}`))).join(', ') || null,
    sharers.length ? t('stay.share.with', { names: sharers.join(', ') }) : null,
    bar.movedIn ? t('roomPlan.grid.movedIn', { date: formatDate(bar.sliceFrom) }) : null,
    bar.movedOut
      ? t(bar.moveReason ? 'roomPlan.grid.movedOutReason' : 'roomPlan.grid.movedOut', {
          date: formatDate(bar.sliceTo),
          reason: bar.moveReason,
        })
      : null,
    bar.typeMismatch ? t('roomPlan.grid.typeMismatch', { guestType: bar.roomTypeCode, roomType: room.roomTypeCode }) : null,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    // Bilerek `div role="button"`: tarayıcılar `<button>` üzerinden HTML5
    // sürüklemeyi güvenilir biçimde başlatmıyor. Klavye ve ekran okuyucu
    // davranışı elle korunuyor: odaklanabilir, Enter/Space ile açılır.
    <div
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onSelect(bar.id);
      }}
      draggable={draggable}
      onDragStart={(event) => {
        // Bazı tarayıcılar veri taşımayan sürüklemeyi başlatmıyor.
        event.dataTransfer.setData('text/plain', bar.id);
        event.dataTransfer.effectAllowed = 'move';
        // Barın hangi gecesinden tutulduğu: bırakılan sütunla farkı kaç gece kayacağını verir.
        const grabIndex = dayIndexFromEvent(event, event.currentTarget.parentElement, dayCount);
        onDragStart({ ...basePayload, mode: 'MOVE', grabIndex });
      }}
      onDragEnd={onDragEnd}
      onClick={() => onSelect(bar.id)}
      style={{ gridColumn: `${bar.startIndex + 2} / span ${bar.span}`, gridRow: 1, ...laneStyle(bar.lane, laneCount) }}
      title={summary}
      aria-label={summary.replaceAll('\n', ' · ')}
      className={`group relative z-20 m-1 flex h-8 items-center gap-1 self-center overflow-hidden rounded-item px-2 text-left text-xs font-semibold shadow-soft transition-all duration-150 hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sec ${
        tone.bar
      } ${bar.movedOut ? 'opacity-60' : ''} ${isMatch ? 'ring-2 ring-sec ring-offset-1' : ''} ${
        draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
      } ${isDragging ? 'opacity-40' : ''}`}
    >
      {bar.continuesBefore && <span aria-hidden="true">‹</span>}
      {bar.movedIn && (
        <span aria-hidden="true" className="shrink-0" title={t('roomPlan.grid.movedInTitle')}>
          ↳
        </span>
      )}
      <StandingMarks standing={bar.standing} limit={bar.span > 1 ? undefined : 1} />
      <span className="truncate">{bar.guestName ?? bar.confirmationCode}</span>
      {bar.typeMismatch && (
        <span aria-hidden="true" className="shrink-0 opacity-80">
          ⇄
        </span>
      )}
      {bar.movedOut && (
        <span aria-hidden="true" className="ml-auto shrink-0">
          →
        </span>
      )}
      {bar.continuesAfter && !bar.movedOut && (
        <span aria-hidden="true" className="ml-auto">
          ›
        </span>
      )}
      {resizable && (
        // Fare işi; klavye ve dokunmatikte aynı değişiklik rezervasyon sayfasındaki
        // "Düzenle" ile yapılır (bkz. kılavuz). Barın kendi sürüklemesini başlatmasın diye olay yukarı çıkmaz.
        <span
          aria-hidden="true"
          draggable
          title={t('roomPlan.dateDrag.handleTitle')}
          onClick={(event) => event.stopPropagation()}
          onDragStart={(event) => {
            event.stopPropagation();
            event.dataTransfer.setData('text/plain', bar.id);
            event.dataTransfer.effectAllowed = 'move';
            onDragStart({ ...basePayload, key: `${bar.key}:resize`, mode: 'RESIZE', grabIndex: null });
          }}
          onDragEnd={(event) => {
            event.stopPropagation();
            onDragEnd();
          }}
          className="absolute inset-y-0 right-0 w-2.5 cursor-ew-resize rounded-r-item bg-black/10 opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:bg-black/25 hover:opacity-100"
        />
      )}
    </div>
  );
}
