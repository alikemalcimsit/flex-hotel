import { MOBILE_APP_PATH } from '@hotelos/hotel-contracts';
import { Icon } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { isAppWindow } from '../lib/appWindow.js';

/** Panel telefondaki uygulamanın içinde açıldıysa uygulamanın ana ekranına dönüş (modül 73); tarayıcıda görünmez. */
export function AppWindowBar() {
  const t = useT();
  if (!isAppWindow()) return null;
  return (
    <a href={MOBILE_APP_PATH} className="flex min-h-11 items-center gap-2 bg-ink px-5 text-sm font-bold text-white print:hidden sm:px-8">
      <Icon name="arrowLeft" className="size-4" />
      {t('layout.backToApp')}
    </a>
  );
}
