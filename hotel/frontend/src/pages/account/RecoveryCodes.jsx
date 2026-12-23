import { useState } from 'react';
import { Alert, Button, Checkbox } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { toastError, toastSuccess } from '../../store/toast.js';

const FILE_NAME = 'flexhotel-yedek-kodlar.txt';

/**
 * Yedek kodlar — yalnız bir kez gösterilir. Kişi "kaydettim" demeden devam edemez: telefonu kaybolursa hesabına girişin tek
 * yolu bunlardır.
 *
 * @param {{ codes: string[], onDone: () => void, isPending?: boolean }} props
 */
export function RecoveryCodes({ codes, onDone, isPending = false }) {
  const t = useT();
  const [isSaved, setIsSaved] = useState(false);
  const text = codes.join('\n');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toastSuccess(t('auth.recovery.copied'));
    } catch {
      toastError(t('settings.common.copyFailed'));
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([`${t('auth.recovery.fileTitle')}\n\n${text}\n`], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = FILE_NAME;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-5">
      <Alert tone="warning" title={t('auth.recovery.title')}>
        {t('auth.recovery.hint')}
      </Alert>
      <ol aria-label={t('auth.recovery.listLabel')} className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-control border border-line bg-surface-muted p-5 font-mono text-[0.95rem] font-semibold tracking-wide text-ink min-[24rem]:grid-cols-2">
        {codes.map((code) => (
          <li key={code} className="text-center">
            {code}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" size="sm" icon="clipboard" onClick={copy}>
          {t('settings.common.copy')}
        </Button>
        <Button variant="outline" size="sm" icon="download" onClick={download}>
          {t('auth.recovery.download')}
        </Button>
      </div>
      <Checkbox name="recovery-saved" label={t('auth.recovery.saved')} checked={isSaved} onChange={(event) => setIsSaved(event.target.checked)} />
      <Button icon="check" disabled={!isSaved || isPending} onClick={onDone} className="self-start">
        {isPending ? t('common.loading') : t('auth.recovery.done')}
      </Button>
    </div>
  );
}
