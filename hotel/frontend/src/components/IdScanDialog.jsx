import { useEffect, useRef, useState } from 'react';
import { ID_DOCUMENT_TYPE_LABELS, mrzProblems, readMrz } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Icon, Spinner, Textarea } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { tNow } from '../i18n/translate.js';
import { apiBlob, apiPost } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { COUNTRY_OPTIONS } from '../lib/front-desk.js';
import { applyScan, compareScan } from '../lib/idScan.js';
import { readMrzFromImage } from '../lib/mrzReader.js';
import { Modal } from './Modal.jsx';

const countryName = (code) => COUNTRY_OPTIONS.find((option) => option.value === code)?.label ?? code;
/** Alan değerinin ekrandaki hali. */
function display(key, value) {
  if (!value) return '—';
  if (key === 'idType') return tNow(`components.idType.${value}`, ID_DOCUMENT_TYPE_LABELS[value] ?? value);
  if (key === 'nationality') return countryName(value);
  if (key === 'birthDate') return formatDate(value);
  return value;
}
/** Okuyucunun (tesseract) ilerleme durumu → sözlük anahtarı. */
const STATUS_KEYS = {
  'loading tesseract core': 'components.idScan.status.loadingCore',
  'initializing tesseract': 'components.idScan.status.preparing',
  'loading language traineddata': 'components.idScan.status.loadingLanguage',
  'initializing api': 'components.idScan.status.preparing',
  'recognizing text': 'components.idScan.status.recognizing',
};

/**
 * Kimlik / pasaport tarama (modül 59): kamera, dosya ya da online check-in'de misafirin yüklediği fotoğraf →
 * cihazda MRZ okuma → okunanla kayıttakinin alan alan karşılaştırması → personelin seçimi → forma yazılır.
 *
 * Görüntü bu sekmeden çıkmaz ve saklanmaz; forma ve sunucuya yalnız seçilen değerler ile MRZ satırları gider
 * (sunucu satırları yeniden sağlar).
 *
 * @param {{
 *   title: string,
 *   current: import('../lib/idScan.js').PersonValues,
 *   today: string,
 *   onlineDocuments?: Array<{ id: string, label: string, path: string }>,
 *   matchEndpoint?: string | null,
 *   excludeGuestIds?: string[],
 *   onApply: (result: ReturnType<typeof applyScan>) => void,
 *   onClose: () => void,
 * }} props
 */
export function IdScanDialog({ title, current, today, onlineDocuments = [], matchEndpoint = null, excludeGuestIds = [], onApply, onClose }) {
  const t = useT();
  const [step, setStep] = useState('source');
  const [via, setVia] = useState('STAFF_SCAN');
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [lines, setLines] = useState('');
  const [rows, setRows] = useState(null);
  const [matches, setMatches] = useState([]);
  const abortRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const parsed = lines ? readMrz(lines, { today }) : null;
  const problems = parsed ? mrzProblems(parsed) : [];

  async function read(blob, source) {
    setVia(source);
    setError(null);
    setStep('reading');
    setProgress({ status: t('components.idScan.status.preparing'), progress: 0 });
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await readMrzFromImage(blob, {
        today,
        signal: controller.signal,
        onProgress: ({ status, progress: value }) => setProgress({ status: t(STATUS_KEYS[status] ?? 'components.idScan.status.reading'), progress: value }),
      });
      if (controller.signal.aborted) return;
      if (!result) {
        setError(t('components.idScan.noMrz'));
        setStep('source');
        return;
      }
      setLines(result.text);
      setStep('result');
    } catch (cause) {
      if (cause?.name === 'AbortError') return;
      setError(t('components.idScan.readerFailed', { message: cause?.message ?? String(cause) }));
      setStep('source');
    } finally {
      setProgress(null);
    }
  }

  async function readOnline(doc) {
    try {
      await read(await apiBlob(doc.path), 'ONLINE_PHOTO');
    } catch (cause) {
      setError(cause.message);
      setStep('source');
    }
  }

  async function compare() {
    if (!parsed) return;
    setRows(compareScan(current, parsed));
    setStep('compare');
    setMatches([]);
    const idNumber = parsed.nationality === 'TR' && parsed.turkishIdNumber ? parsed.turkishIdNumber : parsed.documentNumber;
    if (matchEndpoint && idNumber) {
      try {
        const found = await apiPost(matchEndpoint, { idNumber, nationality: parsed.nationality, excludeGuestIds });
        setMatches(found.items);
      } catch {
        // Uyarı amaçlı; okumayı engellemez.
      }
    }
  }

  const choose = (key, choice) => setRows((list) => list.map((row) => (row.key === key ? { ...row, choice } : row)));
  const outcome = rows ? applyScan(rows, lines, via) : null;

  const footer =
    step === 'result' ? (
      <>
        <Button variant="outline" onClick={() => { setLines(''); setStep('source'); }}>{t('components.idScan.rescan')}</Button>
        <Button icon="arrowRight" onClick={compare} disabled={!parsed || problems.length > 0}>{t('components.idScan.compare')}</Button>
      </>
    ) : step === 'compare' ? (
      <>
        <Button variant="outline" onClick={() => setStep('result')}>{t('components.idScan.back')}</Button>
        <Button icon="check" onClick={() => { onApply(outcome); onClose(); }}>{t('components.idScan.apply')}</Button>
      </>
    ) : step === 'reading' ? (
      <Button variant="outline" onClick={() => { abortRef.current?.abort(); setStep('source'); }}>{t('common.cancel')}</Button>
    ) : (
      <Button variant="outline" onClick={onClose}>{t('common.close')}</Button>
    );

  return (
    <Modal open size="lg" title={title} onClose={step === 'reading' ? () => {} : onClose} footer={footer}>
      <div className="flex flex-col gap-4 text-sm">
        {step === 'source' && (
          <>
            <p className="text-ink-soft">
              {t('components.idScan.sourceHintBefore')} <strong>{t('components.idScan.sourceHintBack')}</strong>{t('components.idScan.sourceHintAfter')}
            </p>
            {error && <Alert tone="warning" title={t('components.idScan.unreadable')}>{error}</Alert>}
            <CameraCapture onCapture={(blob) => read(blob, 'STAFF_SCAN')} />
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" icon="upload" onClick={() => fileRef.current?.click()}>{t('components.idScan.chooseFile')}</Button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) read(file, 'STAFF_SCAN');
                }}
              />
              <Button variant="ghost" icon="pencil" onClick={() => { setError(null); setLines(''); setStep('result'); }}>{t('components.idScan.typeLines')}</Button>
            </div>
            {onlineDocuments.length > 0 && (
              <div className="flex flex-col gap-2 rounded-panel border border-line bg-surface-muted p-3">
                <p className="text-xs font-bold text-ink-muted">{t('components.idScan.onlineDocuments')}</p>
                <div className="flex flex-wrap gap-2">
                  {onlineDocuments.map((doc) => (
                    <Button key={doc.id} size="sm" variant="outline" icon="fileText" onClick={() => readOnline(doc)}>
                      {doc.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {step === 'reading' && (
          <div className="flex flex-col items-center gap-3 py-8">
            <Spinner label={progress?.status ?? t('components.idScan.readingEllipsis')} />
            {progress?.progress > 0 && progress.progress < 1 && (
              <div className="h-1.5 w-56 overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-valuenow={Math.round(progress.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-ink transition-all" style={{ width: `${Math.round(progress.progress * 100)}%` }} />
              </div>
            )}
          </div>
        )}

        {step === 'result' && (
          <>
            <Textarea
              name="mrz-lines"
              label={t('components.idScan.linesLabel')}
              rows={3}
              value={lines}
              onChange={(event) => setLines(event.target.value.toUpperCase())}
              className="font-mono text-xs tracking-wider"
              spellCheck={false}
              autoComplete="off"
              placeholder={'P<TURYILMAZ<<AYSE<<<<<<<<<<<<<<<<<<<<<<<<<<<\nU123456784TUR8503161F3301102<<<<<<<<<<<<<<06'}
            />
            {lines && !parsed && <Alert tone="warning">{t('components.idScan.notMrz')}</Alert>}
            {parsed && <ReadSummary parsed={parsed} problems={problems} />}
          </>
        )}

        {step === 'compare' && rows && (
          <>
            <p className="text-ink-soft">{t('components.idScan.compareHint')}</p>
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-ink-muted">
                <tr>
                  <th className="py-1 pr-2 font-semibold">{t('components.idScan.colField')}</th>
                  <th className="py-1 pr-2 font-semibold">{t('components.idScan.colCurrent')}</th>
                  <th className="py-1 font-semibold">{t('components.idScan.colRead')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className="border-t border-line">
                    <td className="py-2 pr-2 font-semibold text-ink">
                      {t(`components.idScan.field.${row.key}`)}
                      {row.same ? <Badge tone="success" className="ml-2">{t('components.idScan.same')}</Badge> : row.current && row.read ? <Badge tone="warning" className="ml-2">{t('components.idScan.different')}</Badge> : null}
                    </td>
                    <td className="py-2 pr-2">
                      <Choice name={row.key} checked={row.choice === 'current'} disabled={!row.current && !row.read} onChange={() => choose(row.key, 'current')} label={display(row.key, row.current)} />
                    </td>
                    <td className="py-2">
                      <Choice name={row.key} checked={row.choice === 'read'} disabled={!row.read} onChange={() => choose(row.key, 'read')} label={display(row.key, row.read)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {outcome && !outcome.documentRead && (
              <Alert tone="info">{t('components.idScan.manualIdentity')}</Alert>
            )}
            {outcome?.nameChanged && <Alert tone="info">{t('components.idScan.nameChanged')}</Alert>}
            {matches.length > 0 && (
              <Alert tone="warning" title={t('components.idScan.duplicateTitle')}>
                {t('components.idScan.duplicateBody', { matches: matches.map((match) => `${match.name} (${match.idNumber})`).join(', ') })}
              </Alert>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

/** @param {{ name: string, checked: boolean, disabled: boolean, onChange: () => void, label: string }} props */
function Choice({ name, checked, disabled, onChange, label }) {
  return (
    <label className={`flex items-center gap-2 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <input type="radio" name={`scan-${name}`} checked={checked} disabled={disabled} onChange={onChange} className="accent-ink" />
      <span className="[overflow-wrap:anywhere]">{label}</span>
    </label>
  );
}

/** Okunanın özeti ve sağlamalar. */
function ReadSummary({ parsed, problems }) {
  const t = useT();
  const turkish = parsed.nationality === 'TR' && parsed.turkishIdNumber;
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
        <Item label={t('components.idScan.document')}>{t(`components.idScan.docType.${parsed.documentType === 'PASSPORT' || parsed.documentType === 'NATIONAL_ID' ? parsed.documentType : 'OTHER'}`)} ({parsed.format})</Item>
        <Item label={t('components.idScan.fullName')}>{`${parsed.givenNames} ${parsed.surname}`.trim() || '—'}</Item>
        <Item label={t('components.idScan.field.nationality')}>{parsed.nationality ? countryName(parsed.nationality) : parsed.nationalityCode || '—'}</Item>
        <Item label={t('components.idScan.documentNumber')}><span className="font-mono">{parsed.documentNumber || '—'}</span></Item>
        {turkish && <Item label={t('components.idScan.turkishId')}><span className="font-mono">{parsed.turkishIdNumber}</span></Item>}
        <Item label={t('components.idScan.field.birthDate')}>{parsed.birthDate ? formatDate(parsed.birthDate) : '—'}</Item>
        <Item label={t('components.idScan.expiry')}>{parsed.expiryDate ? formatDate(parsed.expiryDate) : '—'}</Item>
      </dl>
      {problems.length === 0 ? (
        <Alert tone="success" title={t('components.idScan.checksumOk')}>
          {parsed.corrected ? t('components.idScan.verifiedCorrected') : t('components.idScan.verified')}
        </Alert>
      ) : (
        <Alert tone="warning" title={t('components.idScan.notVerified')}>
          {t('components.idScan.problems', { problems: problems.join('; ') })}
        </Alert>
      )}
      {parsed.expired && <Alert tone="danger" title={t('components.idScan.expiredTitle')}>{t('components.idScan.expiredBody', { date: formatDate(parsed.expiryDate) })}</Alert>}
      {parsed.nameTruncated && <Alert tone="info">{t('components.idScan.nameTruncated')}</Alert>}
    </div>
  );
}

function Item({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}

/**
 * Canlı kamera: arka kamera, belge çerçevesi, "Çek". Kamera yoksa ya da izin verilmezse dosya seçimine yönlendirir.
 * Kapanınca kamera bırakılır.
 * @param {{ onCapture: (blob: Blob) => void }} props
 */
function CameraCapture({ onCapture }) {
  const t = useT();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [state, setState] = useState('idle');
  const [message, setMessage] = useState(null);

  useEffect(() => () => stop(), []);

  function stop() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('unavailable');
      setMessage(t('components.idScan.cameraUnsupported'));
      return;
    }
    setState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      streamRef.current = stream;
      setState('live');
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (cause) {
      setState('unavailable');
      setMessage(cause?.name === 'NotAllowedError' ? t('components.idScan.cameraDenied') : t('components.idScan.cameraFailed'));
    }
  }

  function capture() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        canvas.width = 0;
        canvas.height = 0;
        stop();
        setState('idle');
        if (blob) onCapture(blob);
      },
      'image/jpeg',
      0.92,
    );
  }

  if (state === 'live' || state === 'starting') {
    return (
      <div className="flex flex-col gap-2">
        <div className="relative overflow-hidden rounded-panel bg-black">
          <video ref={videoRef} playsInline muted className="block max-h-[50vh] w-full object-contain" />
          {/* Belge çerçevesi: MRZ alt bantta. */}
          <div className="pointer-events-none absolute inset-[8%] rounded-item border-2 border-white/80">
            <div className="absolute inset-x-[4%] bottom-[6%] h-[24%] rounded border border-dashed border-white/80" />
            <span className="absolute bottom-[32%] left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-black/60 px-2 py-0.5 text-xs text-white">
              {t('components.idScan.frameHint')}
            </span>
          </div>
        </div>
        <div className="flex gap-2">
          <Button icon="camera" onClick={capture} disabled={state !== 'live'}>{t('components.idScan.capture')}</Button>
          <Button variant="outline" onClick={() => { stop(); setState('idle'); }}>{t('components.idScan.closeCamera')}</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {message && <Alert tone="info">{message}</Alert>}
      <div>
        <Button icon="camera" onClick={start}>
          <span>{t('components.idScan.scanWithCamera')}</span>
        </Button>
      </div>
    </div>
  );
}

/** Kişinin kimliği belgeden okunduysa küçük rozet. */
export function IdReadBadge({ read }) {
  const t = useT();
  if (!read) return null;
  return (
    <Badge tone="success">
      <Icon name="checkCircle" className="inline size-3.5" />
      {read.at ? t('components.idScan.readBadgeAt', { date: formatDate(read.at.slice(0, 10)) }) : t('components.idScan.readBadge')}
    </Badge>
  );
}
