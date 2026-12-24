import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Badge, Icon } from '@hotelos/ui';
import { api } from '../lib/api.js';
import { formatPercent } from '../lib/format.js';
import { PERMISSIONS, useCan } from '../lib/permissions.js';
import { SetupNotice } from './setup/SetupNotice.jsx';
import { socket } from '../lib/socket.js';
import { useHotelContext } from '../lib/useHotel.js';
import { visibleSections } from '../layout/navigation.js';
import { getIntlLocale } from '../i18n/current.js';
import { useT } from '../i18n/index.jsx';
import { useNavText } from '../i18n/useNavText.js';
import { useAuthStore } from '../store/auth.js';
import { DashboardOverview } from './dashboard/DashboardOverview.jsx';

/**
 * Sistem durumu kartlarının tazelenmesi. Canlı bağlantı durumu socket'ten
 * anında gelir; sunucu/veritabanı kontrolü seyrek yeter (her açık panel sorar).
 */
const HEALTH_POLL_MS = 30_000;

/**
 * Panel ana sayfası.
 *
 * Günlük durumu görme izni olan (müdür, muhasebe) en üstte günü görür:
 * doluluk, gelecek / gidecek, oda durumu, gelir, haftalık doluluk, bekleyen
 * işler (modül 13). Herkes altta sistem durumunu ve rolüne açık bölümlere
 * hızlı erişimi görür.
 */

/** Hızlı erişim kartlarının alt yazısı (sözlük anahtarı `home.hint.<id>`); menüde olmayan bilgi. */
const SHORTCUT_HINTS = Object.freeze({
  '/odalar/liste': 'roomList',
  '/odalar/musaitlik': 'availability',
  '/odalar/atama': 'roomAssignment',
  '/ayarlar/otel': 'hotel',
  '/ayarlar/oda-tipleri': 'roomTypes',
  '/ayarlar/vergiler': 'taxes',
  '/ayarlar/sezonlar': 'seasons',
  '/ayarlar/genel': 'general',
});

export function HomePage() {
  const t = useT();
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);
  const modules = useAuthStore((s) => s.modules);
  const isSupport = useAuthStore((s) => s.support !== null);
  const canDashboard = useCan()(PERMISSIONS.DASHBOARD_VIEW);
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => api('/health'),
    retry: false,
    refetchInterval: HEALTH_POLL_MS,
  });
  const hotelQuery = useHotelContext();
  const [socketConnected, setSocketConnected] = useState(socket.connected);

  useEffect(() => {
    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    // Çizim ile dinleyicinin kaydı arasında bağlantı kurulmuş olabilir (ilk bağlantı token'ı beklerken ya da otel
    // geçişinde yeniden kurulurken): o olay kaçırılır, kart "Kopuk"ta kalırdı. Kayıttan sonra gerçek durum okunur.
    setSocketConnected(socket.connected);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  const cache = health.data?.cache;
  const statuses = [
    {
      key: 'backend',
      icon: 'server',
      label: t('home.status.server'),
      ...(health.isPending
        ? { tone: 'neutral', text: t('home.status.checking') }
        : health.isError
          ? { tone: 'danger', text: t('home.status.noResponse') }
          : { tone: 'success', text: t('home.status.running') }),
      detail: health.isError ? health.error.message : t('home.status.serverDetail'),
    },
    {
      key: 'db',
      icon: 'database',
      label: t('home.status.database'),
      ...(!health.data
        ? { tone: 'neutral', text: t('home.status.unknown') }
        : health.data.db === 'ok'
          ? { tone: 'success', text: t('home.status.connected') }
          : { tone: 'danger', text: t('home.status.noConnection') }),
      detail: 'PostgreSQL',
    },
    {
      key: 'socket',
      icon: 'zap',
      label: t('home.status.live'),
      ...(socketConnected ? { tone: 'success', text: t('home.status.connected') } : { tone: 'danger', text: t('home.status.disconnected') }),
      detail: t('home.status.liveDetail'),
    },
    {
      key: 'cache',
      icon: 'layers',
      label: t('home.status.cache'),
      ...(cache
        ? { tone: 'info', text: t('home.status.hitRate', { rate: formatPercent(Math.round(cache.hitRate * 100)) }) }
        : { tone: 'neutral', text: t('home.status.unknown') }),
      detail: cache ? t('home.status.cacheDetail', { entries: cache.entries, hits: cache.hits, misses: cache.misses }) : t('home.status.awaiting'),
    },
  ];

  const nav = useNavText();
  const shortcutGroups = visibleSections(user?.role, permissions, hotelQuery.data?.vertical, modules, { isSupport })
    .flatMap((section) => section.items)
    .filter((item) => item.children?.length);

  const today = new Intl.DateTimeFormat(getIntlLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(),
  );

  return (
    <div className="flex flex-col gap-7">
      <SetupNotice />
      <section className="relative overflow-hidden rounded-card bg-ink px-7 py-8 text-white shadow-card sm:px-9 sm:py-10">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-sec/25 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-sm font-semibold capitalize text-white/60">{today}</p>
            <h1 className="mt-2 text-[1.9rem] font-bold leading-tight sm:text-[2.2rem]">
              {user?.name ? t('home.welcomeName', { name: user.name }) : t('home.welcome')}
            </h1>
            <p className="mt-2 max-w-xl text-sm text-white/70">
              {hotelQuery.data?.name ? `${t('home.hotelPanel', { name: hotelQuery.data.name })} ` : ''}
              {canDashboard ? t('home.introDashboard') : t('home.introSystem')}
            </p>
          </div>
          <Link
            to="/odalar/musaitlik"
            className="inline-flex items-center gap-2 rounded-control bg-white px-5 py-2.5 text-sm font-bold text-ink transition-colors duration-200 hover:bg-white/90"
          >
            <Icon name="calendar" className="size-4" />
            {t('home.checkAvailability')}
          </Link>
        </div>
      </section>

      {canDashboard && <DashboardOverview />}

      <section aria-labelledby="system-status-title">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="system-status-title" className="text-lg font-bold text-ink">
            {t('home.systemStatus')}
          </h2>
          {health.dataUpdatedAt > 0 && (
            <p className="text-xs font-semibold text-ink-muted">
              {t('home.lastCheck', { time: new Date(health.dataUpdatedAt).toLocaleTimeString(getIntlLocale()), seconds: HEALTH_POLL_MS / 1000 })}
            </p>
          )}
        </div>
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {statuses.map((status) => (
            <li key={status.key} className="flex flex-col rounded-card bg-surface p-6 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <span className="grid size-11 place-items-center rounded-control bg-black/[0.05] text-ink">
                  <Icon name={status.icon} className="size-5" />
                </span>
                <Badge tone={status.tone}>{status.text}</Badge>
              </div>
              <p className="mt-5 text-base font-bold text-ink">{status.label}</p>
              <p className="mt-1 break-words text-xs text-ink-muted">{status.detail}</p>
            </li>
          ))}
        </ul>
      </section>

      {shortcutGroups.map((group) => (
        <section key={group.to} aria-labelledby={`shortcuts-${group.icon}`}>
          <h2 id={`shortcuts-${group.icon}`} className="mb-4 text-lg font-bold text-ink">
            {nav.item(group)}
          </h2>
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
            {group.children.map((child) => (
              <li key={child.to}>
                <Link
                  to={child.to}
                  className="group flex h-full items-center gap-4 rounded-card bg-surface p-5 shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-float"
                >
                  <span className="grid size-12 shrink-0 place-items-center rounded-control bg-ink text-white transition-colors duration-200 group-hover:bg-sec-strong">
                    <Icon name={child.icon} className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold text-ink">{nav.child(child, group)}</span>
                    {SHORTCUT_HINTS[child.to] && (
                      <span className="mt-0.5 block text-xs text-ink-muted">{t(`home.hint.${SHORTCUT_HINTS[child.to]}`)}</span>
                    )}
                  </span>
                  <Icon
                    name="arrowRight"
                    className="size-4 shrink-0 text-ink-muted transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-ink"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
