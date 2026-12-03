import { useState } from 'react';
import { Alert, Button } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { API_URL } from '../../lib/api.js';
import { bridgeRunCommand } from '../../lib/devices.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Köprü anahtarı ve kurulum (modül 62): anahtar yalnız bu pencerede görünür. Kopyalanmadan kapatmak için onay istenir.
 * Köprünün çalıştırma komutları (Windows PowerShell / Linux-macOS) ve ayar dosyası hazır gösterilir.
 *
 * @param {{ name: string, token: string, onClose: () => void }} props
 */
export function BridgeTokenDialog({ name, token, onClose }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [warned, setWarned] = useState(false);
  // Panelin API adresi göreceli olabilir ("/api"): köprüye tam adres gerekir.
  const apiUrl = /^https?:\/\//.test(API_URL) ? API_URL : new URL(API_URL, window.location.origin).href.replace(/\/$/, '');
  const run = bridgeRunCommand(apiUrl, token);

  /** @param {string} text */
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toastSuccess(t('devices.token.copied'));
    } catch {
      toastError(t('devices.token.copyFailed'));
    }
  }

  function close() {
    if (!copied && !warned) {
      setWarned(true);
      return;
    }
    onClose();
  }

  const block = (label, text) => (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
        {label}
        <Button size="sm" variant="ghost" icon="clipboard" onClick={() => copy(text)}>
          {t('devices.token.copy')}
        </Button>
      </span>
      <code className="block select-all whitespace-pre-wrap break-all rounded-control border border-line bg-surface-muted px-3 py-2 font-mono text-xs text-ink [overflow-wrap:anywhere]">{text}</code>
    </div>
  );

  return (
    <Modal
      open
      size="lg"
      title={t('devices.token.title', { name })}
      onClose={close}
      footer={
        <Button icon="check" onClick={close}>
          {warned && !copied ? t('devices.token.closeWithoutCopy') : t('devices.token.close')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Alert tone="warning" title={t('devices.token.onlyNowTitle')}>
          {t('devices.token.onlyNowBody')}
        </Alert>
        {block(t('devices.token.key'), token)}
        <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
          <li>{t('devices.token.step1')}</li>
          <li>
            {t('devices.token.step2Before')} <code>device-bridge</code> {t('devices.token.step2After')}
          </li>
          <li>{t('devices.token.step3')}</li>
        </ol>
        {block('Windows (PowerShell)', run.windows)}
        {block('Linux / macOS', run.unix)}
        {block(t('devices.token.file'), run.file)}
        {warned && !copied && <p className="text-sm font-semibold text-danger-ink">{t('devices.token.notCopied')}</p>}
      </div>
    </Modal>
  );
}
