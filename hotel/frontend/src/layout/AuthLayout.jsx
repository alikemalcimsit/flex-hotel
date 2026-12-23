import { APP_LOCALES, APP_LOCALE_LABELS } from '@hotelos/hotel-contracts';
import { Icon } from '@hotelos/ui';
import { Logo } from '../components/Logo.jsx';
import { useI18n } from '../i18n/index.jsx';

/** Tanıtım panelinde sayılan başlıklar — yalnızca bugün panelde gerçekten olan bölümler. */
const HIGHLIGHTS = [
  { icon: 'bed', key: 'rooms' },
  { icon: 'calendar', key: 'availability' },
  { icon: 'key', key: 'assignment' },
];

/**
 * Dil değişince uygulama ağacı yeniden kurulur (bileşen durumu sıfırlanır); "giriş öncesi ekranlarda dil seçildi" bilgisi bu
 * yüzden modül düzeyinde tutulur. Girişte kullanıcının tercihine yazılır.
 */
export const localePick = { isPicked: false, mark() { this.isPicked = true; } };

/** Dil seçimi. Seçilmezse girişten sonra kullanıcının kayıtlı dili geçerli olur. */
function LanguageSwitch() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div role="group" aria-label={t('layout.prefs.language')} className="flex justify-end gap-1 text-xs font-bold">
      {APP_LOCALES.map((code) => (
        <button
          key={code}
          type="button"
          aria-pressed={locale === code}
          onClick={() => {
            localePick.mark();
            setLocale(code);
          }}
          className={`rounded-item px-2.5 py-1 transition-colors duration-150 ${locale === code ? 'bg-ink text-white' : 'text-ink-muted hover:bg-black/[0.05] hover:text-ink'}`}
        >
          {APP_LOCALE_LABELS[code]}
        </button>
      ))}
    </div>
  );
}

/**
 * Giriş öncesi ekranların ortak yerleşimi: giriş, şifremi unuttum, yeni şifre (modül 2, 71).
 * @param {{ children: React.ReactNode }} props kartın içi
 */
export function AuthLayout({ children }) {
  const { t } = useI18n();
  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-ink lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-sec/20 blur-3xl"
        />
        <Logo className="relative text-[2rem]" />

        <div className="relative max-w-md">
          <h1 className="text-[2.4rem] font-bold leading-[1.1] tracking-tight">
            {t('auth.login.headline')} <span className="text-sec">{t('auth.login.headlineAccent')}</span>
          </h1>
          <ul className="mt-10 flex flex-col gap-6">
            {HIGHLIGHTS.map((item) => (
              <li key={item.key} className="flex items-start gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-control border border-sidebar-line bg-white/[0.05] text-sec">
                  <Icon name={item.icon} className="size-5" />
                </span>
                <span>
                  <span className="block font-bold">{t(`auth.login.highlight.${item.key}.title`)}</span>
                  <span className="mt-0.5 block text-sm text-sidebar-muted">{t(`auth.login.highlight.${item.key}.text`)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-sidebar-muted">{t('auth.login.footer')}</p>
      </aside>

      <main className="flex items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-[26rem]">
          <LanguageSwitch />
          <Logo className="mb-10 mt-4 block text-[1.9rem] lg:hidden" />

          <div className="rounded-card bg-surface p-7 shadow-card sm:p-9">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
