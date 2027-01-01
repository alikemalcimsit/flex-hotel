import { useEffect, useRef, useState } from 'react';
import { Alert, Button } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { PRODUCT_FORMATS, createRepeatGuard, openCodeReader } from '../lib/codeReader.js';
import { useCamera } from '../lib/useCamera.js';

/** Kare tarama aralığı. */
const SCAN_INTERVAL_MS = 250;

/**
 * Kamerayla kare kod ve barkod okuma: açılınca arka kamerayı açar, okunan her yeni kodu `onDetected`'a verir; kamera
 * kapatılana kadar okumayı sürdürür. Karanlık depoda telefonun ışığı açılabilir. Gösterilmeden önce `hasCamera()`.
 *
 * @param {{ onDetected: (text: string) => void, onClose: () => void, formats?: readonly string[] }} props
 */
export function CodeScanner({ onDetected, onClose, formats = PRODUCT_FORMATS }) {
  const t = useT();
  const { videoRef, status, start, torch } = useCamera();
  const [isReaderBroken, setIsReaderBroken] = useState(false);
  const detected = useRef(onDetected);
  detected.current = onDetected;
  const wanted = formats.join();

  useEffect(() => {
    start();
  }, [start]);

  useEffect(() => {
    if (status !== 'live') return undefined;
    let timer = null;
    let isStopped = false;
    const isNew = createRepeatGuard();
    (async () => {
      let read;
      try {
        read = await openCodeReader(wanted.split(','));
      } catch {
        if (!isStopped) setIsReaderBroken(true);
        return;
      }
      const tick = async () => {
        if (isStopped) return;
        const text = await read(videoRef.current);
        if (isStopped) return;
        if (text && isNew(text, Date.now())) {
          navigator.vibrate?.(40);
          detected.current(text);
        }
        timer = setTimeout(tick, SCAN_INTERVAL_MS);
      };
      tick();
    })();
    return () => {
      isStopped = true;
      clearTimeout(timer);
    };
  }, [status, wanted, videoRef]);

  const problem = isReaderBroken ? 'reader' : ['denied', 'unsupported', 'failed'].includes(status) ? status : null;
  return (
    <div className="flex flex-col gap-3">
      {problem ? (
        <Alert tone="danger" title={t('components.scanner.title')}>
          {t(`components.scanner.${problem}`)}
        </Alert>
      ) : (
        <div className="relative overflow-hidden rounded-card bg-black">
          <video ref={videoRef} muted playsInline className="block aspect-[4/3] w-full object-cover" aria-label={t('components.scanner.view')} />
          <div className="pointer-events-none absolute inset-x-[12%] inset-y-[18%] rounded-item border-2 border-white/80" />
          <span className="absolute inset-x-3 bottom-3 text-center text-xs font-semibold text-white [text-shadow:0_1px_3px_#000]">
            {t(status === 'live' ? 'components.scanner.hint' : 'components.scanner.starting')}
          </span>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {problem && status !== 'unsupported' && !isReaderBroken && (
          <Button type="button" icon="refresh" onClick={start}>
            {t('common.retry')}
          </Button>
        )}
        {torch && (
          <Button type="button" variant="outline" icon="zap" aria-pressed={torch.isOn} onClick={torch.toggle}>
            {t(torch.isOn ? 'components.scanner.lightOff' : 'components.scanner.lightOn')}
          </Button>
        )}
        <Button type="button" variant="outline" icon="close" onClick={onClose}>
          {t('components.scanner.close')}
        </Button>
      </div>
    </div>
  );
}
