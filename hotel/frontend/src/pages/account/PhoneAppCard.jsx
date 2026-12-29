import { useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { MOBILE_APP_PATH } from '@hotelos/hotel-contracts';
import { Card, Icon } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { qrSvg } from '../../lib/qr.js';

/** Kullanıcı menüsündeki "Telefon uygulaması" bu karta iner. */
export const PHONE_APP_HASH = '#telefon';

/** Telefon uygulamasına (modül 73) geçiş: bilgisayardan kare kod okutulur, telefondan doğrudan açılır. */
export function PhoneAppCard() {
  const t = useT();
  const { hash } = useLocation();
  const ref = useRef(null);
  const url = `${window.location.origin}${MOBILE_APP_PATH}`;
  const qr = useMemo(() => qrSvg(url, { title: t('auth.phoneApp.qrTitle') }), [url, t]);

  useEffect(() => {
    if (hash === PHONE_APP_HASH) ref.current?.scrollIntoView({ block: 'center' });
  }, [hash]);

  return (
    <div ref={ref}>
      <Card title={t('auth.phoneApp.title')} description={t('auth.phoneApp.description')}>
        <div className="flex flex-wrap items-center gap-6">
          <div className="hidden w-36 shrink-0 rounded-panel border border-line bg-white p-1.5 sm:block" dangerouslySetInnerHTML={{ __html: qr }} />
          <div className="min-w-0 flex-1 basis-60">
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm leading-relaxed text-ink-soft marker:font-bold marker:text-ink">
              <li className="hidden sm:list-item">{t('auth.phoneApp.stepScan')}</li>
              <li>{t('auth.phoneApp.stepInstall')}</li>
              <li>{t('auth.phoneApp.stepNotify')}</li>
            </ol>
            <a href={MOBILE_APP_PATH} className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-ink underline underline-offset-4">
              <Icon name="phone" className="size-4" />
              {t('auth.phoneApp.openHere')}
            </a>
          </div>
        </div>
      </Card>
    </div>
  );
}
