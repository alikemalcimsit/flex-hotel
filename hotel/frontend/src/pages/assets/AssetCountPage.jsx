import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, Checkbox, Icon, Input } from '@hotelos/ui';
import { CodeScanner } from '../../components/CodeScanner.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import {
  ASSET_COUNTS_PATH,
  ASSET_COUNT_STATUS_TONES,
  COUNT_ITEM_STATE_TONES,
  assetPath,
  locationValue,
  parseLocationValue,
  scanFeedback,
} from '../../lib/assets.js';
import { useAssetCount, useAssetCountScan, useAssetOptions, useAssetsLive } from '../../lib/assetQueries.js';
import { QR_FORMATS } from '../../lib/codeReader.js';
import { formatDateTime } from '../../lib/format.js';
import { hasCamera } from '../../lib/useCamera.js';
import { CancelAssetCountDialog, CloseAssetCountDialog } from './AssetCountDialogs.jsx';
import { LocationSelect, useAssetAccess } from './AssetFields.jsx';

/** Son okutmalardan ekranda kalan. */
const RECENT_SCANS = 8;
/** Sayım ekranının durum kutuları: süzgeç düğmesi + simge + renk. */
const TILES = Object.freeze([
  { state: 'MISSING', icon: 'alertCircle', tone: 'danger' },
  { state: 'MISPLACED', icon: 'arrowRight', tone: 'warning' },
  { state: 'EXTRA', icon: 'plus', tone: 'warning' },
  { state: 'FOUND', icon: 'checkCircle', tone: 'neutral' },
]);
const TOTAL_KEYS = Object.freeze({ MISSING: 'missing', MISPLACED: 'misplaced', EXTRA: 'extra', FOUND: 'found' });

/** "Şu an buradayım" seçimi sayım başına bu tarayıcıda hatırlanır. @param {string} countId */
const storageKey = (countId) => `hotelos:asset-count-location:${countId}`;
/** @param {string} key */
function readStored(key) {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}
/** @param {string} key @param {string} value */
function writeStored(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Gizli pencere / kapalı depolama: seçim yalnız bu oturumda kalır.
  }
}

/**
 * Kısa sesli uyarı: olumlu okutmada tiz ve kısa, sorunluda pes ve uzun (göz ekranda değilken).
 * @param {boolean} ok
 */
function beep(ok) {
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = ok ? 880 : 220;
    gain.gain.value = 0.08;
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = () => context.close();
    oscillator.start();
    oscillator.stop(context.currentTime + (ok ? 0.08 : 0.3));
  } catch {
    // Ses yoksa sessiz devam.
  }
}

/**
 * Demirbaş sayım ekranı (modül 46): sayımı yapan bulunduğu yeri seçer, etiketi el okuyucusuyla (klavye gibi yazar +
 * Enter), kamerayla (destekleyen tarayıcıda) ya da elle okutur. Her okutmanın sonucu renkli bantta ve sesle;
 * eksik / başka yerde / fazla / yerinde listeleri canlı (birden çok okuyucu aynı sayımda çalışabilir).
 */
export function AssetCountPage() {
  const t = useT();
  const { countId } = useParams();
  useAssetsLive();
  const query = useAssetCount(countId);
  if (!query.data) return <QueryFallback query={query} errorTitle={t('assets.count.loadFailed')} />;
  return <CountView count={query.data} />;
}

/** @param {{ count: any }} props */
function CountView({ count }) {
  const t = useT();
  const access = useAssetAccess();
  const [filter, setFilter] = useState(count.status === 'OPEN' ? 'MISSING' : '');
  const [dialog, setDialog] = useState(null);
  const open = count.status === 'OPEN';
  const items = filter ? count.items.filter((item) => item.state === filter) : count.items;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link to={ASSET_COUNTS_PATH} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted hover:text-ink">
            <Icon name="arrowLeft" className="size-3.5" /> {t('assets.count.back')}
          </Link>
          <h1 className="mt-1 text-[1.75rem] font-bold leading-tight text-ink">{count.title || count.scope.label}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
            <span className="font-mono font-semibold text-ink">{count.number}</span>
            <Badge tone={ASSET_COUNT_STATUS_TONES[count.status]}>{t(`assets.countStatus.${count.status}`)}</Badge>
            <span>{t('assets.count.scope', { scope: count.scope.label })}</span>
            <span>
              · {formatDateTime(count.openedAt)} · {count.openedBy}
            </span>
          </p>
        </div>
        {open && access.manage && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" icon="close" onClick={() => setDialog('cancel')}>
              {t('assets.countCancel.submit')}
            </Button>
            <Button type="button" icon="checkCheck" onClick={() => setDialog('close')}>
              {t('assets.count.close')}
            </Button>
          </div>
        )}
      </header>

      {count.status === 'CLOSED' && (
        <Alert tone="success" title={t('assets.count.closedTitle', { date: formatDateTime(count.closedAt), user: count.closedBy })}>
          {count.transferredCount ? `${t('assets.count.transferred', { count: count.transferredCount })} ` : ''}
          {count.totals.missing ? t('assets.count.missing', { count: count.totals.missing }) : t('assets.count.noMissing')}
          {count.note && <span className="block">{count.note}</span>}
        </Alert>
      )}
      {count.status === 'CANCELLED' && <Alert tone="warning" title={t('assets.count.cancelled')}>{count.cancelReason}</Alert>}

      {open && access.count && <ScanPanel count={count} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {TILES.map((tile) => (
          <SummaryTile
            key={tile.state}
            label={t(`assets.countItemState.${tile.state}`)}
            value={count.totals[TOTAL_KEYS[tile.state]]}
            hint={t(`assets.count.tileHint.${tile.state}`)}
            icon={tile.icon}
            tone={tile.state === 'MISSING' && count.totals.missing ? 'danger' : tile.tone === 'warning' && count.totals[TOTAL_KEYS[tile.state]] ? 'warning' : 'neutral'}
            selected={filter === tile.state}
            onClick={() => setFilter((current) => (current === tile.state ? '' : tile.state))}
          />
        ))}
      </div>

      <Card title={filter ? t(`assets.countItemState.${filter}`) : t('assets.count.allRows', { expected: count.totals.expected })}>
        {count.itemsTruncated && <p className="mb-3 text-xs text-warning-ink">{t('assets.count.truncated')}</p>}
        {items.length === 0 ? (
          <p className="text-sm text-ink-muted">{filter === 'MISSING' && open ? t('assets.count.noneMissing') : t('assets.count.emptyGroup')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th className="px-3 py-2">{t('assets.col.asset')}</th>
                  <th className="px-3 py-2">{t('assets.count.expectedPlace')}</th>
                  <th className="px-3 py-2">{t('assets.count.foundPlace')}</th>
                  <th className="px-3 py-2">{t('assets.count.scanned')}</th>
                  <th className="px-3 py-2">{t('assets.col.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((item) => (
                  <tr key={item.assetId}>
                    <td className="px-3 py-2">
                      <Link to={assetPath(item.assetId)} className="font-semibold hover:underline">
                        {item.name}
                      </Link>
                      <span className="block text-xs text-ink-muted">
                        <span className="font-mono">{item.code}</span> · {item.categoryName}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs">{item.expectedLabel ?? '—'}</td>
                    <td className="px-3 py-2 text-xs">{item.foundLabel ?? '—'}</td>
                    <td className="px-3 py-2 text-xs text-ink-muted">{item.foundAt ? `${formatDateTime(item.foundAt)} · ${item.foundBy}` : '—'}</td>
                    <td className="px-3 py-2">
                      <Badge tone={COUNT_ITEM_STATE_TONES[item.state]}>{t(`assets.countItemState.${item.state}`)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {dialog === 'close' && <CloseAssetCountDialog count={count} onClose={() => setDialog(null)} />}
      {dialog === 'cancel' && <CancelAssetCountDialog count={count} onClose={() => setDialog(null)} />}
    </div>
  );
}

/**
 * Okutma paneli: "şu an buradayım", okutma alanı (el okuyucusu klavye gibi yazıp Enter'a basar; her okutmadan sonra
 * alan temizlenip odakta kalır), kamera (destekleyen tarayıcıda) ve son okutmaların sonucu.
 * @param {{ count: any }} props
 */
function ScanPanel({ count }) {
  const t = useT();
  const options = useAssetOptions();
  const scan = useAssetCountScan(count.id);
  const inputRef = useRef(null);
  const [location, setLocation] = useState(() => readStored(storageKey(count.id)) || locationValue(count.scope));
  const [code, setCode] = useState('');
  const [camera, setCamera] = useState(false);
  const [sound, setSound] = useState(true);
  const [recent, setRecent] = useState([]);
  const [error, setError] = useState(null);
  const canCamera = hasCamera();

  useEffect(() => {
    writeStored(storageKey(count.id), location);
  }, [count.id, location]);

  /** @param {string} text */
  function send(text) {
    const raw = text.trim();
    if (!raw) return;
    const place = parseLocationValue(location);
    if (!place.roomId && !place.areaId) {
      setError(t('assets.scan.pickLocation'));
      if (sound) beep(false);
      return;
    }
    setError(null);
    // El okuyucusu art arda okutur: `mutate`'in çağrı başına geri çağrıları yalnız son istekte çalışır, önceki
    // okutmaların sonucu kaybolurdu. Her okutma kendi sözünü bekler.
    scan.mutateAsync({ code: raw, ...place }).then(
      (result) => {
        const feedback = scanFeedback(result);
        if (sound) beep(feedback.ok);
        setRecent((current) => [{ key: `${Date.now()}-${raw}`, ...feedback, code: result.code ?? raw, name: result.asset?.name ?? null }, ...current].slice(0, RECENT_SCANS));
      },
      (failure) => {
        if (sound) beep(false);
        setError(failure.message);
      },
    );
  }

  function submit(event) {
    event.preventDefault();
    send(code);
    setCode('');
    inputRef.current?.focus();
  }

  const latest = recent[0];
  return (
    <Card title={t('assets.scan.title')} description={t('assets.scan.description')}>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <LocationSelect label={t('assets.scan.here')} name="asset-count-here" value={location} onChange={setLocation} options={options.data} error={error && !location ? error : undefined} disabled={options.isPending} />
          <form onSubmit={submit} className="flex items-end gap-2">
            <Input
              ref={inputRef}
              label={t('assets.card.label')}
              name="asset-count-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder={t('assets.scan.placeholder')}
              autoFocus
              autoComplete="off"
              className="flex-1"
            />
            <Button type="submit" icon="check" disabled={!code.trim()}>
              {t('assets.scan.send')}
            </Button>
          </form>
          <div className="flex flex-wrap items-center gap-4">
            {canCamera && !camera && (
              <Button type="button" variant="outline" icon="camera" onClick={() => setCamera(true)}>
                {t('assets.scan.camera')}
              </Button>
            )}
            <Checkbox label={t('assets.scan.sound')} checked={sound} onChange={(event) => setSound(event.target.checked)} />
          </div>
          {camera && <CodeScanner formats={QR_FORMATS} onDetected={send} onClose={() => setCamera(false)} />}
        </div>
        <div className="flex flex-col gap-2">
          {error && location && <Alert tone="danger" title={t('assets.scan.failed')}>{error}</Alert>}
          {latest ? (
            <Alert tone={latest.tone} title={`${latest.title}${latest.code ? ` · ${latest.code}` : ''}`}>
              {latest.name && <span className="block font-semibold">{latest.name}</span>}
              {latest.message}
            </Alert>
          ) : (
            <p className="text-sm text-ink-muted">{t('assets.scan.resultHint')}</p>
          )}
          {recent.length > 1 && (
            <ul className="flex flex-col gap-1 text-xs text-ink-muted">
              {recent.slice(1).map((item) => (
                <li key={item.key}>
                  <span className="font-mono">{item.code}</span> · {item.title}
                  {item.name ? ` · ${item.name}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
