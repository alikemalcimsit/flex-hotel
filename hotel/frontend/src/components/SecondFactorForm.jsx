import { useState } from 'react';
import { TWO_FACTOR_CODE_LENGTH, parseSecondFactor } from '@hotelos/hotel-contracts';
import { Button, Input } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { formatCountdown, lockSecondsOf, useLockCountdown } from '../lib/security.js';

/**
 * Girişin ikinci adımı: telefondaki 6 hane ya da yedek kod. Altıncı hane yazılınca kendiliğinden gönderilir. Otel girişi ile
 * platform girişi aynı bileşeni kullanır.
 *
 * @param {{ onSubmit: (code: string) => Promise<void>, onRestart: (error?: string) => void }} props
 *   `onSubmit`: kodu gönderir, başarıda sayfa değişir; `onRestart`: şifre adımına dönülür
 */
export function SecondFactorForm({ onSubmit, onRestart }) {
  const t = useT();
  const [isRecovery, setIsRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { secondsLeft, lock } = useLockCountdown();

  async function submit(value) {
    if (isSubmitting || secondsLeft > 0) return;
    // Kod kendiliğinden gönderildikten sonra basılan Enter: kutu boş, "kod hatalı" uyarısı yerinde kalır.
    if (error && !value) return;
    if (!parseSecondFactor(value)) {
      setError(t(isRecovery ? 'auth.code.invalidRecovery' : 'auth.code.invalid'));
      return;
    }
    setError('');
    setIsSubmitting(true);
    try {
      await onSubmit(value);
    } catch (submitError) {
      // Şifre adımının süresi doldu (ya da şifre bu arada değişti): baştan.
      if (submitError.status === 401) {
        onRestart(submitError.message);
        return;
      }
      const seconds = lockSecondsOf(submitError);
      if (seconds !== null) lock(seconds);
      else setError(submitError.fields?.code ?? submitError.message);
      setCode('');
      setIsSubmitting(false);
    }
  }

  function handleChange(event) {
    const { value } = event.target;
    setCode(value);
    setError('');
    if (!isRecovery && parseSecondFactor(value)?.kind === 'totp') submit(value);
  }

  return (
    <>
      <h2 className="text-[1.6rem] font-bold leading-tight text-ink">{t('auth.code.title')}</h2>
      <p className="mt-1.5 text-sm text-ink-muted">{t(isRecovery ? 'auth.code.recoveryHint' : 'auth.code.hint')}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit(code);
        }}
        className="mt-8 flex flex-col gap-5"
      >
        <Input
          key={isRecovery ? 'recovery' : 'app'}
          label={t(isRecovery ? 'auth.code.recoveryLabel' : 'auth.code.label')}
          name="code"
          inputMode={isRecovery ? 'text' : 'numeric'}
          autoComplete={isRecovery ? 'off' : 'one-time-code'}
          // "123 456" ve "ABCDE-FGHJK" yazımı da sığar.
          maxLength={isRecovery ? 20 : TWO_FACTOR_CODE_LENGTH + 1}
          placeholder={isRecovery ? 'ABCDE-FGHJK' : '123456'}
          autoFocus
          value={code}
          onChange={handleChange}
          readOnly={isSubmitting}
          error={secondsLeft > 0 ? t('auth.lock.wait', { time: formatCountdown(secondsLeft) }) : error}
        />
        <Button type="submit" icon="arrowRight" disabled={isSubmitting || secondsLeft > 0} className="mt-2 w-full flex-row-reverse">
          {isSubmitting ? t('auth.login.submitting') : t('auth.code.submit')}
        </Button>
      </form>
      <div className="mt-5 flex flex-wrap justify-between gap-x-4 gap-y-2 text-sm font-semibold">
        <button
          type="button"
          className="text-ink-soft underline underline-offset-4 hover:text-ink"
          onClick={() => {
            setIsRecovery((current) => !current);
            setCode('');
            setError('');
          }}
        >
          {t(isRecovery ? 'auth.code.useApp' : 'auth.code.useRecovery')}
        </button>
        <button type="button" className="text-ink-muted underline underline-offset-4 hover:text-ink" onClick={() => onRestart()}>
          {t('auth.code.otherAccount')}
        </button>
      </div>
    </>
  );
}
