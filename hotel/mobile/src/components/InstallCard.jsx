import { Button, Card, Icon } from '@hotelos/ui';
import { useT } from '@panel/i18n/index.jsx';
import { isAppWindow } from '@panel/lib/appWindow.js';
import { isAppleHandheld } from '../lib/device.js';
import { askInstall, useInstallStore } from '../lib/install.js';

/** Daveti bir süre susturur. @param {{ onClick: () => void }} props */
export function LaterButton({ onClick }) {
  const t = useT();
  return (
    <button type="button" onClick={onClick} className="mt-2 min-h-11 w-full text-sm font-semibold text-ink-muted underline-offset-4 hover:underline">
      {t('mobile.later')}
    </button>
  );
}

const APPLE_STEPS = Object.freeze(['share', 'add', 'open']);

/** Bu telefonda uygulama ana ekrana eklenebilir mi? (Zaten uygulamanın içindeyse hayır.) */
export function useCanInstall() {
  const prompt = useInstallStore((s) => s.prompt);
  return !isAppWindow() && (isAppleHandheld() || prompt !== null);
}

/**
 * Uygulamayı ana ekrana ekleme: Android'de tek düğme, iPhone'da üç adım.
 * @param {{ onLater?: () => void }} props `onLater`: ana ekrandaki davette "Sonra" düğmesi
 */
export function InstallCard({ onLater }) {
  const t = useT();
  const canInstall = useCanInstall();
  if (!canInstall) return null;
  const later = onLater && <LaterButton onClick={onLater} />;
  if (isAppleHandheld()) {
    return (
      <Card title={t('mobile.install.title')} description={t('mobile.install.appleText')}>
        <ol className="flex flex-col gap-3">
          {APPLE_STEPS.map((step, index) => (
            <li key={step} className="flex items-start gap-3 text-sm leading-relaxed text-ink">
              <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-white">
                {index + 1}
              </span>
              <span className="pt-0.5">
                {t(`mobile.install.${step}`)}
                {step === 'share' && <Icon name="upload" className="ml-1.5 inline size-4 align-text-bottom text-info-ink" />}
              </span>
            </li>
          ))}
        </ol>
        {later}
      </Card>
    );
  }
  return (
    <Card title={t('mobile.install.title')} description={t('mobile.install.text')}>
      <Button icon="download" className="min-h-12 w-full" onClick={() => askInstall().catch(() => {})}>
        {t('mobile.install.button')}
      </Button>
      {later}
    </Card>
  );
}
