import { Link } from 'react-router-dom';
import { Icon } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { useOfflineDeskAvailable } from '../lib/offlineDesk.js';
import { useOnlineStatus } from '../lib/onlineStatus.js';

/** Bağlantı kesilince üstte kırmızı şerit; ön büro izni olana çevrimdışı ekranın bağlantısı (modül 70). */
export function OfflineBanner() {
  const t = useT();
  const isOnline = useOnlineStatus();
  const available = useOfflineDeskAvailable();
  if (isOnline) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-sec-strong px-5 py-2.5 text-sm font-semibold text-white sm:px-8 xl:px-10 print:hidden">
      <span className="inline-flex items-center gap-2">
        <Icon name="alertTriangle" className="size-4" />
        {t('layout.offline.message')}
      </span>
      {available && (
        <Link to="/on-buro/cevrimdisi" className="underline underline-offset-2">
          {t('layout.offline.openDesk')}
        </Link>
      )}
    </div>
  );
}
