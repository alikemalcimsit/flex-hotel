import { Alert, Button, Card } from '@hotelos/ui';
import { useT } from '@panel/i18n/index.jsx';
import { isAppleHandheld } from '../lib/device.js';
import { PUSH } from '../lib/pushState.js';
import { LaterButton } from './InstallCard.jsx';

/** Açılamayan bildirimin nedeni ve kişinin yapabileceği. @param {{ state: string }} props */
export function PushProblem({ state }) {
  const t = useT();
  if (state === PUSH.UNAVAILABLE) return <Alert tone="warning">{t('mobile.push.unavailable')}</Alert>;
  if (state === PUSH.UNSUPPORTED) return <Alert tone="warning">{t('mobile.push.unsupported')}</Alert>;
  if (state === PUSH.DENIED) {
    return (
      <Alert tone="warning" title={t('mobile.push.deniedTitle')}>
        {t(isAppleHandheld() ? 'mobile.push.deniedApple' : 'mobile.push.deniedAndroid')}
      </Alert>
    );
  }
  return null;
}

/** Açma isteği başarısız olduysa nedeni. @param {{ turnOn: import('@tanstack/react-query').UseMutationResult }} props */
export function PushError({ turnOn }) {
  const t = useT();
  if (!turnOn.isError) return null;
  // Sunucunun iletisi zaten anlaşılır; tarayıcınınki İngilizce ve tekniktir.
  const { status, message } = /** @type {{ status?: number, message: string }} */ (turnOn.error);
  return <Alert tone="danger">{status ? message : t('mobile.push.serviceError')}</Alert>;
}

/** Ana ekrandaki davet: bildirim açılınca kaybolur. @param {{ push: ReturnType<typeof import('../lib/push.js').usePush>, onLater: () => void }} props */
export function PushCard({ push, onLater }) {
  const t = useT();
  return (
    <Card title={t('mobile.push.inviteTitle')} description={t('mobile.push.inviteText')}>
      <div className="flex flex-col gap-3">
        <Button icon="bell" className="min-h-12 w-full" disabled={push.turnOn.isPending} onClick={() => push.turnOn.mutate()}>
          {push.turnOn.isPending ? t('mobile.push.turningOn') : t('mobile.push.turnOn')}
        </Button>
        <PushError turnOn={push.turnOn} />
      </div>
      <LaterButton onClick={onLater} />
    </Card>
  );
}
