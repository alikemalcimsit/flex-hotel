import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Badge, Icon } from '@hotelos/ui';
import { guestApi, portalPath } from '../api.js';
import { usePortal } from '../App.jsx';
import { errorText, useI18n } from '../i18n.jsx';

/**
 * Portalın ana sayfası: karşılama, rezervasyon özeti, online check-in durumu ve konaklamaya göre açılan kutular
 * (hesap, istek, oda servisi, sohbet, kartla ödeme; dijital anahtar "yakında"). Apart'ta (modül 64) kiracının sözleşme kartı;
 * devremülkte (modül 66) malikin hakları.
 */
export function HomePage() {
  const { token, overview } = usePortal();
  const { t, fmt, language } = useI18n();
  const navigate = useNavigate();
  const [rsError, setRsError] = useState(null);
  const [rsBusy, setRsBusy] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const { reservation, hotel, checkin, features } = overview;
  const nights = fmt.nights(reservation.checkIn, reservation.checkOut);

  const openRoomService = async () => {
    setRsBusy(true);
    setRsError(null);
    try {
      const { path } = await guestApi(portalPath(token, '/room-service'), { method: 'POST' });
      if (path) navigate(path.replace(/^\/misafir/, ''));
    } catch (error) {
      setRsError(errorText(t, error));
    } finally {
      setRsBusy(false);
    }
  };

  // Sanal POS (50): açık bakiye için ödeme linki açılır (ya da açık olan kullanılır), ödeme sayfasına gidilir.
  const payOnline = async () => {
    setPayBusy(true);
    setRsError(null);
    try {
      const { code } = await guestApi(portalPath(token, '/pay'), { method: 'POST', body: {} });
      if (code) navigate(`/o/${encodeURIComponent(code)}`);
    } catch (error) {
      setRsError(errorText(t, error));
    } finally {
      setPayBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <section>
        <h1 className="font-brand text-2xl font-bold text-ink">{overview.guestName ? t('home.hello', { name: overview.guestName.split(' ')[0] }) : t('home.helloAnon')}</h1>
        <p className="mt-1 text-ink-soft">
          {reservation.status === 'CHECKED_IN' ? t('home.inStay') : reservation.status === 'CHECKED_OUT' ? t('home.after') : overview.welcome?.[language]}
        </p>
      </section>

      <section className="rounded-card border border-line bg-surface p-5 shadow-soft">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('home.reservation')}</p>
            <p className="mt-1 text-lg font-bold text-ink">{t('home.dates', { from: fmt.day(reservation.checkIn), to: fmt.day(reservation.checkOut) })}</p>
            <p className="text-sm text-ink-soft">
              {t('home.nights', { count: nights })} · {reservation.children ? t('home.party', { adults: reservation.adults, children: reservation.children }) : t('home.partyAdults', { adults: reservation.adults })}
            </p>
          </div>
          {reservation.roomNumber && <Badge tone="info">{t('home.room', { number: reservation.roomNumber })}</Badge>}
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-xs text-ink-muted">{t('home.code')}</dt>
            <dd className="font-mono font-semibold">{reservation.confirmationCode}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">{t('home.roomType')}</dt>
            <dd className="font-semibold">{reservation.roomTypeName ?? '—'}</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-ink-muted">{t('home.times', { checkIn: hotel.checkInTime, checkOut: hotel.checkOutTime })}</p>
      </section>

      {features.checkin && <CheckinCard checkin={checkin} token={token} />}

      {overview.lease && <LeaseCard lease={overview.lease} currency={hotel.currency} />}

      {overview.clinic && <ClinicCard clinic={overview.clinic} currency={hotel.currency} />}

      {overview.timeshare && <TimeshareCard timeshare={overview.timeshare} currency={hotel.currency} />}

      {overview.loyalty && <LoyaltyCard loyalty={overview.loyalty} currency={hotel.currency} />}

      <section className="grid grid-cols-2 gap-3">
        {features.folio && <Tile to={`/p/${token}/folyo`} icon="wallet" title={t('tile.folio')} hint={t('tile.folioHint')} />}
        {features.requests && <Tile to={`/p/${token}/istek`} icon="bell" title={t('tile.requests')} hint={t('tile.requestsHint')} />}
        {features.roomService && <Tile onClick={openRoomService} busy={rsBusy} icon="utensils" title={t('tile.roomService')} hint={t('tile.roomServiceHint')} />}
        {features.spa && <Tile to={`/p/${token}/spa`} icon="sparkles" title={t('tile.spa')} hint={t('tile.spaHint')} />}
        {features.survey && <Tile to={features.survey.path.replace(/^\/misafir/, '')} icon="star" title={t('tile.survey')} hint={t('tile.surveyHint')} />}
        {features.chatKey && <Tile icon="message" title={t('tile.chat')} hint={t('tile.chatHint')} />}
        <Tile icon="key" title={t('tile.digitalKey')} hint={t('common.soon')} disabled />
        {features.payOnline && <Tile onClick={payOnline} busy={payBusy} icon="creditCard" title={t('tile.payOnline')} hint={t('tile.payOnlineHint')} />}
      </section>
      {rsError && <Alert tone="warning">{rsError}</Alert>}

      {(hotel.phone || hotel.email) && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-line bg-surface-muted p-4 text-sm">
          <span className="font-semibold text-ink">{t('home.contact')}</span>
          <span className="flex gap-2">
            {hotel.phone && (
              <a href={`tel:${hotel.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1 rounded-item border border-line bg-surface px-3 py-1.5 font-semibold">
                <Icon name="phone" className="size-4" /> {t('home.call')}
              </a>
            )}
            {hotel.email && (
              <a href={`mailto:${hotel.email}`} className="inline-flex items-center gap-1 rounded-item border border-line bg-surface px-3 py-1.5 font-semibold">
                <Icon name="mail" className="size-4" /> {t('home.mail')}
              </a>
            )}
          </span>
        </section>
      )}

      <Link to={`/p/${token}/verilerim`} className="inline-flex items-center gap-1.5 self-center text-xs font-semibold text-ink-muted underline underline-offset-4">
        <Icon name="lock" className="size-3.5" /> {t('home.myData')}
      </Link>
    </div>
  );
}

/** Online check-in'in durumu ve eylemi. */
function CheckinCard({ checkin, token }) {
  const { t, fmt } = useI18n();
  const target = `/p/${token}/check-in`;
  const tone = { APPROVED: 'success', COMPLETED: 'success', REJECTED: 'warning', SUBMITTED: 'info' }[checkin.status] ?? 'neutral';
  let body;
  let action = null;
  if (checkin.status === 'REJECTED' && checkin.open) {
    body = (
      <>
        {t('checkinCard.REJECTED')} <strong>{checkin.rejectReason}</strong>
      </>
    );
    action = { label: t('checkinCard.fix'), primary: true };
  } else if (checkin.status) {
    body = t(`checkinCard.${checkin.status}`);
    action = { label: t('checkinCard.view'), primary: false };
  } else if (checkin.open) {
    body = t('checkinCard.open');
    action = { label: t('checkinCard.start'), primary: true };
  } else {
    body = t(`checkinCard.${checkin.reason}`, { date: fmt.day(checkin.opensOn) });
  }
  return (
    <section className={`rounded-card border p-5 ${tone === 'warning' ? 'border-warning-line bg-warning-soft' : tone === 'success' ? 'border-success-line bg-success-soft' : 'border-line bg-surface'}`}>
      <div className="flex items-center gap-2">
        <Icon name="user" className="size-5" />
        <h2 className="font-bold text-ink">{t('nav.checkin')}</h2>
      </div>
      <p className="mt-2 text-sm text-ink-soft">{body}</p>
      {action && (
        <Link to={target} className={`mt-4 inline-flex items-center gap-2 rounded-control px-4 py-2.5 text-sm font-semibold ${action.primary ? 'bg-ink text-white' : 'border border-line bg-surface text-ink'}`}>
          {action.label} <Icon name="arrowRight" className="size-4" />
        </Link>
      )}
    </section>
  );
}

/** Klinik hastası (modül 68): yaklaşan randevular ve tedavi planı (seans ilerlemesi, toplam, ödenen, kalan depozito). Tıbbi bilgi yok. */
function ClinicCard({ clinic, currency }) {
  const { t, fmt } = useI18n();
  const upcoming = clinic.appointments.filter((row) => row.upcoming);
  return (
    <section className="rounded-card border border-line bg-surface p-5 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Icon name="calendar" className="size-5" />
          <h2 className="font-bold text-ink">{t('clinic.title')}</h2>
        </div>
        <Badge tone="info">{t('clinic.file', { number: clinic.fileNo })}</Badge>
      </div>
      <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('clinic.appointments')}</h3>
      {upcoming.length === 0 ? (
        <p className="mt-2 text-sm text-ink-muted">{t('clinic.noAppointments')}</p>
      ) : (
        <ul className="mt-2 divide-y divide-line text-sm">
          {upcoming.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 py-2">
              <span>
                <span className="font-semibold text-ink">{fmt.day(row.day)} · {row.time}</span>
                <span className="block text-xs text-ink-muted">{row.doctor}{row.service ? ` · ${row.service}` : ''}</span>
              </span>
              <Badge tone={row.status === 'CONFIRMED' ? 'success' : 'neutral'}>{row.statusLabel}</Badge>
            </li>
          ))}
        </ul>
      )}
      {clinic.plans.map((plan) => (
        <div key={plan.id} className="mt-4 rounded-item bg-surface-muted px-3 py-2 text-sm">
          <p className="font-semibold text-ink">{t('clinic.plans')}: {plan.title} <span className="text-xs text-ink-muted">({plan.code} · {plan.statusLabel})</span></p>
          {plan.progress.total > 0 && <p className="text-xs text-ink-soft">{t('clinic.sessions', { done: plan.progress.done, total: plan.progress.total })}</p>}
          <dl className="mt-2 grid grid-cols-3 gap-2">
            <div><dt className="text-xs text-ink-muted">{t('clinic.total')}</dt><dd className="font-semibold tabular-nums">{fmt.money(plan.total, currency)}</dd></div>
            <div><dt className="text-xs text-ink-muted">{t('clinic.paid')}</dt><dd className="font-semibold tabular-nums">{fmt.money(plan.paid, currency)}</dd></div>
            <div><dt className="text-xs text-ink-muted">{t('clinic.depositDue')}</dt><dd className="font-semibold tabular-nums">{fmt.money(plan.depositDue, currency)}</dd></div>
          </dl>
          {plan.status === 'QUOTED' && plan.validUntil && <p className="mt-1 text-xs text-ink-muted">{t('clinic.validUntil', { date: fmt.day(plan.validUntil) })}</p>}
        </div>
      ))}
      <p className="mt-3 text-xs text-ink-muted">{t('clinic.hint')}</p>
    </section>
  );
}

/** Ay adı ("Aralık 2026"), portalın dilinde. @param {string} period "YYYY-AA" @param {string} language */
function monthLabel(period, language) {
  return new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${period}-01T00:00:00Z`));
}

/** Apart kiracısının sözleşmesi (modül 64): daire, tarihler, kira / aidat / depozito, cari bakiyesi, aylık dönemler, son sayaçlar. */
function LeaseCard({ lease, currency }) {
  const { t, fmt, language } = useI18n();
  const balance = Number(lease.balance);
  return (
    <section className="rounded-card border border-line bg-surface p-5 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Icon name="building" className="size-5" />
          <div>
            <h2 className="font-bold text-ink">{t('lease.title')}</h2>
            <p className="text-xs text-ink-muted">{t('home.dates', { from: fmt.day(lease.startDate), to: fmt.day(lease.endDate) })}</p>
          </div>
        </div>
        {lease.unit && <Badge tone="info">{t('lease.unit', { number: lease.unit })}</Badge>}
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-xs text-ink-muted">{t('lease.rent')}</dt>
          <dd className="font-semibold tabular-nums">{fmt.money(lease.monthlyRent, currency)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">{t('lease.dues')}</dt>
          <dd className="font-semibold tabular-nums">{fmt.money(lease.monthlyDues, currency)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">{t('lease.deposit')}</dt>
          <dd className="font-semibold tabular-nums">{fmt.money(lease.depositAmount, currency)}</dd>
        </div>
      </dl>
      <div className={`mt-4 rounded-item px-3 py-2 text-sm ${balance > 0 ? 'bg-warning-soft' : 'bg-surface-muted'}`}>
        {balance > 0 ? (
          <>
            <span className="text-ink-soft">{t('lease.balance')}: </span>
            <span className="font-bold tabular-nums text-ink">{fmt.money(lease.balance, currency)}</span>
          </>
        ) : balance < 0 ? (
          <span className="text-ink-soft">{t('lease.balanceCredit', { amount: fmt.money(-balance, currency) })}</span>
        ) : (
          <span className="text-ink-soft">{t('lease.balanceNone')}</span>
        )}
      </div>
      {lease.periods.length > 0 && (
        <>
          <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('lease.periods')}</h3>
          <ul className="mt-2 divide-y divide-line text-sm">
            {lease.periods.map((period) => (
              <li key={period.period} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <span className="font-semibold text-ink">{monthLabel(period.period, language)}</span>
                  {period.invoiceNumber && <span className="block text-xs text-ink-muted">{t('lease.invoice', { number: period.invoiceNumber })}</span>}
                </span>
                <span className="text-right">
                  {period.billed ? (
                    <>
                      <span className="font-semibold tabular-nums">{fmt.money(period.total, currency)}</span>
                      <span className="block text-xs text-success-ink">{t('lease.billed')}</span>
                    </>
                  ) : (
                    <span className="text-xs text-ink-muted">{t('lease.notBilled')}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {lease.readings.length > 0 && (
        <>
          <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('lease.readings')}</h3>
          <ul className="mt-2 divide-y divide-line text-sm">
            {lease.readings.map((reading, index) => (
              <li key={`${reading.kind}-${reading.readOn}-${index}`} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <span className="font-semibold text-ink">{t(`lease.kind.${reading.kind}`)}</span>
                  <span className="block text-xs text-ink-muted">{fmt.day(reading.readOn)} · {reading.consumption}</span>
                </span>
                <span className="font-semibold tabular-nums">{fmt.money(reading.amount, currency)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-3 text-xs text-ink-muted">{t('lease.hint')}</p>
    </section>
  );
}

const TIMESHARE_TONES = Object.freeze({ RESERVED: 'success', RENTAL: 'warning', BLOCKED: 'danger', CONFLICT: 'danger', SKIPPED: 'neutral' });

/** Devremülk malikinin hakları (modül 66, salt okunur): hisseler, bu ve gelecek yılın haftaları, puan, aidat borcu, açık takaslar. */
function TimeshareCard({ timeshare, currency }) {
  const { t, fmt } = useI18n();
  const overdue = Number(timeshare.dues.overdue);
  const open = Number(timeshare.dues.open);
  return (
    <section className="rounded-card border border-line bg-surface p-5 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Icon name="key" className="size-5" />
          <h2 className="font-bold text-ink">{t('timeshare.title')}</h2>
        </div>
        <Badge tone="info">{t('timeshare.owner', { number: timeshare.ownerNo })}</Badge>
      </div>
      <ul className="mt-3 divide-y divide-line text-sm">
        {timeshare.shares.map((share) => (
          <li key={`${share.unit}-${share.weekNumber}`} className="py-2">
            <span className="font-semibold text-ink">{t('timeshare.week', { unit: share.unit, week: share.weekNumber })}</span>
            <span className="ml-2 text-xs text-ink-muted">{t(`timeshare.season.${share.season}`)}</span>
            {share.usages.map((usage) => (
              <span key={usage.year} className="mt-1 flex items-center justify-between gap-3">
                <span className="text-xs text-ink-soft">
                  {usage.year}: {usage.checkIn ? t('home.dates', { from: fmt.day(usage.checkIn), to: fmt.day(usage.checkOut) }) : '—'}
                  {(usage.unit !== share.unit || usage.weekNumber !== share.weekNumber) && ` · ${t('timeshare.week', { unit: usage.unit, week: usage.weekNumber })}`}
                  {usage.ownerShare && ` · ${t('timeshare.share', { amount: fmt.money(usage.ownerShare, currency) })}`}
                </span>
                <Badge tone={TIMESHARE_TONES[usage.status] ?? 'neutral'}>{t(`timeshare.status.${usage.status}`)}</Badge>
              </span>
            ))}
          </li>
        ))}
      </ul>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
        {timeshare.points && (
          <div>
            <dt className="text-xs text-ink-muted">{t('timeshare.points')}</dt>
            <dd className="font-semibold tabular-nums">{timeshare.points.available.toLocaleString()}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-ink-muted">{t('timeshare.dues')}</dt>
          <dd className={`font-semibold tabular-nums ${overdue > 0 ? 'text-danger-ink' : ''}`}>
            {open > 0 ? fmt.money(timeshare.dues.open, currency) : t('timeshare.duesNone')}
            {overdue > 0 && <span className="block text-xs">{t('timeshare.overdue')}: {fmt.money(timeshare.dues.overdue, currency)}</span>}
          </dd>
        </div>
      </dl>
      {timeshare.openSwaps > 0 && <p className="mt-2 text-xs text-ink-soft">{t('timeshare.swaps', { count: timeshare.openSwaps })}</p>}
      <p className="mt-3 text-xs text-ink-muted">{t('timeshare.hint')}</p>
    </section>
  );
}

/** Sadakat programı (modül 56): seviye, puan bakiyesi ve karşılığı, sonraki seviyeye kalan, avantajlar. */
function LoyaltyCard({ loyalty, currency }) {
  const { t, fmt } = useI18n();
  return (
    <section className="rounded-card border border-line bg-surface p-5 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Icon name="star" className="size-5" />
          <div>
            <h2 className="font-bold text-ink">{loyalty.programName}</h2>
            <p className="text-xs text-ink-muted">{t('loyalty.member', { number: loyalty.number })}</p>
          </div>
        </div>
        <Badge tone="info">{loyalty.tier.name}</Badge>
      </div>
      <p className="mt-4 text-xs text-ink-muted">{t('loyalty.balance')}</p>
      <p className="text-2xl font-bold tabular-nums text-ink">{t('loyalty.points', { count: fmt.number(loyalty.balance) })}</p>
      <p className="text-sm text-ink-soft">{t('loyalty.worth', { amount: fmt.money(loyalty.balanceValue, currency) })}</p>
      <p className="mt-3 text-sm text-ink-soft">{loyalty.nextTier ? t('loyalty.toNext', { tier: loyalty.nextTier.name, count: fmt.number(loyalty.nextTier.toNext) }) : t('loyalty.top')}</p>
      {loyalty.tier.perks && (
        <p className="mt-3 rounded-item bg-surface-muted px-3 py-2 text-sm text-ink-soft">
          <span className="font-semibold text-ink">{t('loyalty.perks')}:</span> {loyalty.tier.perks}
        </p>
      )}
      <p className="mt-3 text-xs text-ink-muted">{t('loyalty.hint')}</p>
    </section>
  );
}

/** Ana sayfa kutusu (bağlantı, düğme ya da pasif "yakında"). */
function Tile({ to, onClick, icon, title, hint, disabled = false, busy = false }) {
  const content = (
    <>
      <Icon name={icon} className="size-6" />
      <span className="mt-2 font-semibold text-ink">{title}</span>
      <span className="text-xs text-ink-muted">{hint}</span>
    </>
  );
  const className = `flex min-h-28 flex-col items-start rounded-panel border border-line bg-surface p-4 text-left shadow-soft ${disabled ? 'opacity-50' : 'hover:border-line-strong'}`;
  if (to && !disabled) return <Link to={to} className={className}>{content}</Link>;
  if (onClick && !disabled) {
    return (
      <button type="button" onClick={onClick} disabled={busy} aria-busy={busy || undefined} className={`${className} ${busy ? 'cursor-wait opacity-70' : ''}`}>
        {content}
      </button>
    );
  }
  return (
    <div className={className} aria-disabled={disabled || undefined}>
      {content}
    </div>
  );
}
