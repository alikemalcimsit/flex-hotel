import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DEFAULT_APP_LOCK_MINUTES } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Icon, Spinner } from '@hotelos/ui';
import { getIntlLocale } from '@panel/i18n/current.js';
import { useT } from '@panel/i18n/index.jsx';
import { useNavText } from '@panel/i18n/useNavText.js';
import { isPathLicensed, visibleSections } from '@panel/layout/navigation.js';
import { useManualTaskBadge } from '@panel/lib/actors.js';
import { api } from '@panel/lib/api.js';
import { isAppWindow } from '@panel/lib/appWindow.js';
import { useApprovalBadge } from '@panel/lib/approvals.js';
import { formatPercent } from '@panel/lib/format.js';
import { useFrontOfficeBadges } from '@panel/lib/frontOffice.js';
import { usePasskeySupport } from '@panel/lib/passkeys.js';
import { PERMISSIONS, useCan } from '@panel/lib/permissions.js';
import { useOnlineStatus } from '@panel/lib/onlineStatus.js';
import { formatListTime } from '@panel/lib/timeFormat.js';
import { useHotelContext, useHotelToday } from '@panel/lib/useHotel.js';
import { useNow } from '@panel/lib/useNow.js';
import { EnrolPasskey } from '@panel/pages/account/PasskeyCard.jsx';
import { usePasskeys } from '@panel/pages/account/usePasskeys.js';
import { useAuthStore } from '@panel/store/auth.js';
import { InstallCard, LaterButton, useCanInstall } from '../components/InstallCard.jsx';
import { PanelLink } from '../components/PanelLink.jsx';
import { PushCard, PushProblem } from '../components/PushCard.jsx';
import { dayTiles, greetingOf, tilesForRole } from '../lib/dayView.js';
import { INVITE, inviteSnooze, nextInvite } from '../lib/invites.js';
import { usePush } from '../lib/push.js';
import { PUSH } from '../lib/pushState.js';
import { shortcutsFor } from '../lib/shortcuts.js';

const REFRESH_MS = 60_000;
const snooze = inviteSnooze(window.localStorage);

/** Günün sayıları: kişinin iznine ve otelin lisansına göre; izni olmayan için istek de atılmaz. */
function useDayTiles() {
  const can = useCan();
  const modules = useAuthStore((s) => s.modules);
  const role = useAuthStore((s) => s.user?.role);
  const summary = (key, path, permission, screen) => ({
    queryKey: ['mobile', 'home', key],
    queryFn: () => api(path),
    enabled: can(permission) && isPathLicensed(screen, modules),
    refetchInterval: REFRESH_MS,
  });
  const dashboard = useQuery(summary('dashboard', '/dashboard/today', PERMISSIONS.DASHBOARD_VIEW, '/'));
  const frontDesk = useQuery(summary('front-desk', '/front-desk/summary', PERMISSIONS.STAYS_VIEW, '/on-buro'));
  const housekeeping = useQuery(summary('housekeeping', '/housekeeping/summary', PERMISSIONS.HOUSEKEEPING_VIEW, '/kat-hizmetleri'));
  const { messages, requests } = useFrontOfficeBadges();
  const approvals = useApprovalBadge();
  const tasks = useManualTaskBadge();

  const queries = [dashboard, frontDesk, housekeeping];
  const tiles = dayTiles({
    dashboard: dashboard.data,
    frontDesk: frontDesk.data,
    housekeeping: housekeeping.data,
    isCleaner: can(PERMISSIONS.HOUSEKEEPING_OPERATE) && !can(PERMISSIONS.HOUSEKEEPING_INSPECT),
    formatPercent,
    messages,
    requests,
    approvals,
    tasks,
  });
  return {
    tiles: tilesForRole(tiles, role),
    isLoading: queries.some((query) => query.isLoading),
    /** En eski sayının okunduğu an; sayı yoksa null. */
    readAt: queries.reduce((oldest, { data, dataUpdatedAt }) => (data ? Math.min(oldest ?? dataUpdatedAt, dataUpdatedAt) : oldest), /** @type {number | null} */ (null)),
    failed: queries.filter((query) => query.isError && !query.data),
  };
}

/** Kurulu uygulamada, telefonda yüz / parmak izi varsa ve daha açılmadıysa. */
function useCanUnlock() {
  const isLinked = useAuthStore((s) => Boolean(s.security?.passkey));
  const isCandidate = usePasskeySupport() === true && !isLinked && isAppWindow();
  return usePasskeys({ enabled: isCandidate }).data?.isAvailable === true && isCandidate;
}

/** Tek davet: önce ana ekrana ekleme, sonra bildirim, sonra yüz / parmak izi. */
function Invite() {
  const t = useT();
  const push = usePush();
  const canInstall = useCanInstall();
  const canUnlock = useCanUnlock();
  const [hidden, setHidden] = useState(/** @type {string[]} */ ([]));
  const later = (invite) => () => {
    snooze.start(invite);
    setHidden((current) => [...current, invite]);
  };
  // İzin penceresinde "Engelle" dendi: kart sessizce kaybolmasın, nereden açılacağı yazsın.
  if (push.state === PUSH.DENIED && push.turnOn.data === false) return <PushProblem state={push.state} />;
  const invite = nextInvite({ canInstall, canPush: push.state === PUSH.OFF, canUnlock, isLater: (name) => hidden.includes(name) || snooze.isActive(name) });
  if (invite === INVITE.INSTALL) return <InstallCard onLater={later(invite)} />;
  if (invite === INVITE.PUSH) return <PushCard push={push} onLater={later(invite)} />;
  if (invite === INVITE.UNLOCK) {
    return (
      <Card title={t('mobile.unlock.inviteTitle')} description={t('mobile.unlock.inviteText')}>
        <EnrolPasskey lockMinutes={DEFAULT_APP_LOCK_MINUTES} />
        <LaterButton onClick={later(invite)} />
      </Card>
    );
  }
  return null;
}

export function HomePage() {
  const t = useT();
  const nav = useNavText();
  const { unseenCount, capped } = useOutletContext();
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);
  const hotel = useHotelContext().data;
  const { timeZone } = useHotelToday();
  const now = new Date(useNow(REFRESH_MS));
  const { tiles, isLoading, readAt, failed } = useDayTiles();
  const isOnline = useOnlineStatus();

  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now));
  const today = new Intl.DateTimeFormat(getIntlLocale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone }).format(now);
  const shortcuts = shortcutsFor(user?.role, visibleSections(user?.role, permissions, hotel?.vertical));

  return (
    <div className="flex flex-col gap-6">
      <header>
        <p className="text-sm font-semibold text-ink-muted">{today}</p>
        <h1 className="mt-1 text-[1.6rem] font-bold leading-tight text-ink">{t(`mobile.home.greeting.${greetingOf(hour)}`, { name: user?.name ?? '' })}</h1>
      </header>

      <Invite />

      {unseenCount > 0 && (
        <Link to="/uyarilar" className="flex min-h-14 items-center gap-3 rounded-card bg-ink px-5 py-3 text-white shadow-card">
          <Icon name="bell" className="size-5 shrink-0 text-sec" />
          <span className="flex-1 text-sm font-bold">{capped ? t('layout.alertBell.unseenLiveMany') : t('layout.alertBell.unseenLive', { count: unseenCount })}</span>
          <Icon name="chevronRight" className="size-4 shrink-0" />
        </Link>
      )}

      {(tiles.length > 0 || isLoading || failed.length > 0) && (
        <section aria-labelledby="mobile-day">
          <h2 id="mobile-day" className="mb-3 text-sm font-bold text-ink">
            {isOnline || readAt === null ? t('mobile.home.day') : t('mobile.home.dayAsOf', { time: formatListTime(readAt, now.getTime(), timeZone) })}
          </h2>
          {tiles.length > 0 ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {tiles.map((tile) => (
                <li key={tile.id}>
                  <PanelLink to={tile.to} className="flex h-full min-h-24 flex-col rounded-panel bg-surface p-4 shadow-soft active:bg-surface-muted">
                    <span className="text-xs font-semibold leading-snug text-ink-muted">{t(`mobile.home.tile.${tile.id}`)}</span>
                    <span className={`mt-1 text-[1.7rem] font-bold leading-none tabular-nums ${tile.isUrgent ? 'text-sec-strong' : 'text-ink'}`}>{tile.value}</span>
                    {tile.isUrgent ? (
                      <span className="mt-auto pt-2 text-xs font-semibold text-sec-strong">{t(`mobile.home.urgent.${tile.id}`)}</span>
                    ) : (
                      tile.detail !== null && <span className="mt-auto pt-2 text-xs text-ink-muted">{t(`mobile.home.detail.${tile.id}`, { count: tile.detail })}</span>
                    )}
                  </PanelLink>
                </li>
              ))}
            </ul>
          ) : (
            isLoading && <Spinner className="py-8" />
          )}
          {failed.length > 0 && (
            <Alert
              tone="danger"
              className={tiles.length > 0 ? 'mt-3' : ''}
              title={t('mobile.home.loadFailed')}
              action={
                <Button variant="outline" size="sm" icon="refresh" onClick={() => failed.forEach((query) => query.refetch())}>
                  {t('common.retry')}
                </Button>
              }
            >
              {failed[0].error.message}
            </Alert>
          )}
        </section>
      )}

      <section aria-labelledby="mobile-shortcuts">
        <h2 id="mobile-shortcuts" className="mb-3 text-sm font-bold text-ink">
          {t('mobile.home.shortcuts')}
        </h2>
        <ul className="grid grid-cols-2 gap-3 min-[350px]:grid-cols-3">
          {shortcuts.map((item) => (
            <li key={item.to}>
              <PanelLink to={item.to} className="flex h-full min-h-24 flex-col items-center justify-center gap-2 rounded-panel bg-surface px-1 py-2 text-center shadow-soft active:bg-surface-muted">
                <Icon name={item.icon} className="size-6 text-ink-soft" />
                <span className="text-xs font-bold leading-tight text-ink [overflow-wrap:anywhere]">{nav.item(item)}</span>
              </PanelLink>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
