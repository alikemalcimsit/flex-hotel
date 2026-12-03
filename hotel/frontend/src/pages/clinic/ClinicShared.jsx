import { Link } from 'react-router-dom';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';
import { useClinicLive } from '../../lib/clinic.js';
import { useHotelContext } from '../../lib/useHotel.js';

/**
 * Klinik ekranlarının ortak parçaları (modül 68).
 */

/**
 * Tesis klinik değilse ekran yerine açıklama (menüde zaten görünmez; adres elle yazılırsa). Klinikse canlı tazelemeyi açar.
 * @param {{ children: React.ReactNode }} props
 */
export function ClinicGuard({ children }) {
  const t = useT();
  const hotel = useHotelContext();
  if (hotel.isPending) return <Spinner label={t('clinic.shared.hotelLoading')} className="py-16" />;
  if (hotel.isError) {
    return (
      <Alert tone="danger" title={t('clinic.shared.hotelLoadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => hotel.refetch()}>{t('common.retry')}</Button>}>
        {hotel.error.message}
      </Alert>
    );
  }
  if (hotel.data.vertical !== 'CLINIC') {
    return (
      <Alert tone="info" title={t('clinic.shared.notClinicTitle')}>
        {t('clinic.shared.notClinicBody')}
      </Alert>
    );
  }
  return <ClinicLive>{children}</ClinicLive>;
}

/** @param {{ children: React.ReactNode }} props */
function ClinicLive({ children }) {
  useClinicLive();
  return children;
}

/** @param {{ tone: string, children: React.ReactNode }} props */
export function Tag({ tone, children }) {
  return <Badge tone={tone}>{children}</Badge>;
}

/** Hasta kartına bağlantı. @param {{ id: string, children: React.ReactNode }} props */
export function PatientLink({ id, children }) {
  return (
    <Link to={`/klinik/hastalar/${id}`} className="font-semibold text-ink hover:underline">
      {children}
    </Link>
  );
}

/** Tedavi planına bağlantı. @param {{ id: string, children: React.ReactNode }} props */
export function PlanLink({ id, children }) {
  return (
    <Link to={`/klinik/tedavi-planlari/${id}`} className="font-semibold text-ink hover:underline">
      {children}
    </Link>
  );
}

/**
 * Bir sorgunun yükleniyor / hata hâli; ikisi de değilse null. Bileşen değil, düz çağrılır (`QueryState({...}) ?? …`): kanca
 * kullanmaz, metin `tNow` ile.
 * @param {{ query: any, label: string, errorTitle: string }} props */
export function QueryState({ query, label, errorTitle }) {
  if (query.isPending) return <Spinner label={label} className="py-12" />;
  if (query.isError) {
    return (
      <Alert tone="danger" title={errorTitle} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{tNow('common.retry')}</Button>}>
        {query.error.message}
      </Alert>
    );
  }
  return null;
}

/** Bölüm kartı. @param {{ title: string, actions?: React.ReactNode, children: React.ReactNode, className?: string }} props */
export function Section({ title, actions, children, className = '' }) {
  return (
    <section className={`flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-ink">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Etiket / değer çifti. @param {{ label: string, children: React.ReactNode }} props */
export function Field({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="truncate text-sm font-semibold text-ink">{children ?? '—'}</dd>
    </div>
  );
}
