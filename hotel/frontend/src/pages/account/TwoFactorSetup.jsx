import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { TWO_FACTOR_CODE_LENGTH, twoFactorConfirmSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { qrSvg } from '../../lib/qr.js';
import { groupSecret } from '../../lib/security.js';
import { validateWith } from '../../lib/validate.js';
import { RecoveryCodes } from './RecoveryCodes.jsx';

/**
 * İki adımlı girişin kurulumu: uygulamayı indir → QR kodu okut → koddaki 6 haneyi yaz → yedek kodları sakla. Hesabım
 * sayfasında ve zorunlu kurulum ekranında aynı bileşen çalışır.
 *
 * QR kod tarayıcıda çizilir: gizli anahtar hiçbir dış servise gitmez.
 *
 * @param {{ onDone: () => void, onCancel?: () => void, isFinishing?: boolean }} props `onDone`: kodlar saklandı
 */
export function TwoFactorSetup({ onDone, onCancel, isFinishing = false }) {
  const t = useT();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  const start = useMutation({
    mutationFn: () => apiPost('/auth/two-factor/setup', {}),
    onSuccess: () => {
      setCode('');
      setError('');
    },
  });
  const confirm = useMutation({
    mutationFn: (value) => apiPost('/auth/two-factor/confirm', { code: value }),
    onError: (confirmError) => {
      setCode('');
      setError(confirmError.fields?.code ?? confirmError.message);
    },
  });

  const setup = start.data;
  const qr = useMemo(() => (setup ? qrSvg(setup.uri, { title: t('auth.setup.qrTitle') }) : ''), [setup, t]);

  function submitCode(value) {
    if (confirm.isPending) return;
    const result = validateWith(twoFactorConfirmSchema, { code: value });
    if (!result.ok) {
      setError(result.errors.code);
      return;
    }
    setError('');
    confirm.mutate(result.data.code);
  }

  if (confirm.data) return <RecoveryCodes codes={confirm.data.recoveryCodes} onDone={onDone} isPending={isFinishing} />;

  if (!setup) {
    return (
      <div className="flex flex-col gap-5">
        <ol className="flex flex-col gap-4">
          {['app', 'scan', 'code'].map((step, index) => (
            <li key={step} className="flex items-start gap-3.5 text-sm">
              <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-white">
                {index + 1}
              </span>
              <span className="pt-1 leading-relaxed text-ink-soft">{t(`auth.setup.step.${step}`)}</span>
            </li>
          ))}
        </ol>
        {start.isError && <Alert tone="danger">{start.error.message}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button icon="lock" disabled={start.isPending} onClick={() => start.mutate()}>
            {start.isPending ? t('auth.setup.starting') : t('auth.setup.start')}
          </Button>
          {onCancel && (
            <Button variant="outline" onClick={onCancel} disabled={start.isPending}>
              {t('common.cancel')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
        {/* Kitaplığın ürettiği SVG; içerik sunucunun verdiği kurulum adresi, başlık kaçışlanmış. */}
        <div className="size-48 shrink-0 rounded-control border border-line bg-white p-2 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: qr }} />
        <div className="min-w-0 text-sm leading-relaxed text-ink-soft">
          <p>{t('auth.setup.scanHint')}</p>
          <p className="mt-4 text-xs font-bold text-ink">{t('auth.setup.manual')}</p>
          <p className="mt-1 select-all break-words font-mono text-sm font-semibold text-ink">{groupSecret(setup.secret)}</p>
        </div>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitCode(code);
        }}
        className="flex flex-col gap-4"
      >
        <Input
          label={t('auth.setup.codeLabel')}
          name="setup-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={TWO_FACTOR_CODE_LENGTH + 1}
          placeholder="123456"
          autoFocus
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setError('');
          }}
          error={error}
          className="max-w-60"
        />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" icon="check" disabled={confirm.isPending}>
            {confirm.isPending ? t('auth.setup.confirming') : t('auth.setup.confirm')}
          </Button>
          <Button variant="outline" icon="refresh" disabled={start.isPending || confirm.isPending} onClick={() => start.mutate()}>
            {t('auth.setup.newQr')}
          </Button>
          {onCancel && (
            <Button variant="ghost" onClick={onCancel} disabled={confirm.isPending}>
              {t('common.cancel')}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
