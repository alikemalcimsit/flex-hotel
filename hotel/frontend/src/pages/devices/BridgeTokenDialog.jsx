import { useState } from 'react';
import { Alert, Button } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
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
      toastSuccess('Kopyalandı');
    } catch {
      toastError('Kopyalanamadı; metni seçip elle kopyalayın.');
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
          Kopyala
        </Button>
      </span>
      <code className="block select-all whitespace-pre-wrap break-all rounded-control border border-line bg-surface-muted px-3 py-2 font-mono text-xs text-ink [overflow-wrap:anywhere]">{text}</code>
    </div>
  );

  return (
    <Modal
      open
      size="lg"
      title={`Köprü anahtarı: ${name}`}
      onClose={close}
      footer={
        <Button icon="check" onClick={close}>
          {warned && !copied ? 'Kopyalamadan kapat' : 'Kaydettim, kapat'}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Alert tone="warning" title="Yalnız şimdi görünür">
          Anahtarı köprünün çalışacağı bilgisayara girin. Kaybolursa Köprüler sekmesinden "Anahtarı yenile" deyin.
        </Alert>
        {block('Anahtar', token)}
        <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
          <li>Bilgisayara Node.js 20 ya da üstünü kurun (nodejs.org).</li>
          <li>FlexHotel destek ekibinden aldığınız <code>device-bridge</code> klasörünü bilgisayara kopyalayın; o klasörde bir komut penceresi açın.</li>
          <li>Aşağıdaki komutu çalıştırın. "FlexHotel donanım köprüsü başladı" yazısı gelince Köprüler sekmesinde durum "Çevrim içi" olur.</li>
        </ol>
        {block('Windows (PowerShell)', run.windows)}
        {block('Linux / macOS', run.unix)}
        {block('Ya da ayar dosyası (kopru.json → node cli.js kopru.json)', run.file)}
        {warned && !copied && <p className="text-sm font-semibold text-danger-ink">Kopyalamadınız: kapatınca anahtar bir daha gösterilmez, yenisini üretmeniz gerekir.</p>}
      </div>
    </Modal>
  );
}
