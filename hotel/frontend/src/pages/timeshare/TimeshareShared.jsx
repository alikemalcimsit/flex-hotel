import { Link } from 'react-router-dom';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';
import { useTimeshareLive } from '../../lib/timeshare.js';
import { useHotelContext } from '../../lib/useHotel.js';

/**
 * Devremülk ekranlarının ortak parçaları (modül 66).
 */

/**
 * Tesis devremülk değilse ekran yerine açıklama (menüde zaten görünmez; adres elle yazılırsa). Devremülkse canlı tazelemeyi açar.
 * @param {{ children: React.ReactNode }} props
 */
export function TimeshareGuard({ children }) {
  const t = useT();
  const hotel = useHotelContext();
  if (hotel.isPending) return <Spinner label={t('timeshare.guard.loading')} className="py-16" />;
  if (hotel.isError) {
    return (
      <Alert tone="danger" title={t('timeshare.guard.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => hotel.refetch()}>{t('timeshare.common.retry')}</Button>}>
        {hotel.error.message}
      </Alert>
    );
  }
  if (hotel.data.vertical !== 'TIMESHARE') {
    return (
      <Alert tone="info" title={t('timeshare.guard.notTimeshareTitle')}>
        {t('timeshare.guard.notTimeshareBody')}
      </Alert>
    );
  }
  return <TimeshareLive>{children}</TimeshareLive>;
}

/** @param {{ children: React.ReactNode }} props */
function TimeshareLive({ children }) {
  useTimeshareLive();
  return children;
}

/** Malik kartına bağlantı. @param {{ id: string, children: React.ReactNode }} props */
export function OwnerLink({ id, children }) {
  return (
    <Link to={`/devremulk/malikler/${id}`} className="font-semibold text-ink hover:underline">
      {children}
    </Link>
  );
}

/** @param {{ tone: string, children: React.ReactNode }} props */
export function Tag({ tone, children }) {
  return <Badge tone={tone}>{children}</Badge>;
}

/** Bir sorgunun yükleniyor / hata hâli; ikisi de değilse null (bileşen değil, düz çağrılır: `tNow`). @param {{ query: any, label: string, errorTitle: string }} props */
export function QueryState({ query, label, errorTitle }) {
  if (query.isPending) return <Spinner label={label} className="py-12" />;
  if (query.isError) {
    return (
      <Alert tone="danger" title={errorTitle} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{tNow('timeshare.common.retry')}</Button>}>
        {query.error.message}
      </Alert>
    );
  }
  return null;
}

/** Bölüm kartı. @param {{ title: string, actions?: React.ReactNode, children: React.ReactNode }} props */
export function Section({ title, actions, children }) {
  return (
    <section className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-ink">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Hata alanları: sunucu `fields` (ya da `details.fields`) döndüyse forma. @param {any} error */
export const fieldErrorsOf = (error) => (error?.fields && Object.keys(error.fields).length ? error.fields : {});
