import { useState } from 'react';
import { Icon, Input } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';

/**
 * Şifre alanı: gözle göster / gizle düğmesiyle. `autoComplete` verilmelidir (`current-password` / `new-password`): tarayıcının
 * şifre yöneticisi doğru alanı doldursun.
 *
 * @param {React.ComponentProps<typeof Input>} props
 */
export function PasswordInput(props) {
  const t = useT();
  const [isVisible, setIsVisible] = useState(false);
  return (
    <Input
      {...props}
      type={isVisible ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          onClick={() => setIsVisible((visible) => !visible)}
          aria-label={isVisible ? t('auth.login.hidePassword') : t('auth.login.showPassword')}
          aria-pressed={isVisible}
          className="grid size-9 place-items-center rounded-item text-ink-muted transition-colors duration-200 hover:bg-black/[0.05] hover:text-ink"
        >
          <Icon name={isVisible ? 'eyeOff' : 'eye'} className="size-[18px]" />
        </button>
      }
    />
  );
}
