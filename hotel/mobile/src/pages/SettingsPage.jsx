import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { APP_LOCALES, APP_LOCALE_LABELS, PUSH_LEVELS, PUSH_LEVEL_LABELS } from '@hotelos/hotel-contracts';
import { Button, Card, Icon, Input, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '@panel/components/ChoiceChips.jsx';
import { QueryFallback } from '@panel/components/QueryFallback.jsx';
import { Switch } from '@panel/components/Switch.jsx';
import { useLogout } from '@panel/components/work/useLogout.jsx';
import { useI18n, useT } from '@panel/i18n/index.jsx';
import { AlertKindPreferences } from '@panel/layout/AlertKindPreferences.jsx';
import { PasskeyCard } from '@panel/pages/account/PasskeyCard.jsx';
import { SessionsCard } from '@panel/pages/account/SessionsCard.jsx';
import { useAuthStore } from '@panel/store/auth.js';
import { toastError, toastSuccess } from '@panel/store/toast.js';
import { InstallCard } from '../components/InstallCard.jsx';
import { PanelLink } from '../components/PanelLink.jsx';
import { PushError, PushProblem } from '../components/PushCard.jsx';
import { usePush } from '../lib/push.js';
import { PUSH } from '../lib/pushState.js';

/** Sessiz saat ilk açıldığında önerilen aralık. */
const DEFAULT_QUIET = Object.freeze({ quietFrom: '22:00', quietTo: '07:00' });

/** @param {{ label: string, hint?: string, checked: boolean, busy?: boolean, disabled?: boolean, onChange: (next: boolean) => void }} props */
function SwitchRow({ label, hint, ...control }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{label}</p>
        {hint && <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{hint}</p>}
      </div>
      <Switch label={label} {...control} />
    </div>
  );
}

/**
 * Sessiz saat aralığı: yazarken değil, alandan çıkınca kaydedilir.
 * @param {{ preferences: any, timezone: string, onSave: (patch: object) => void }} props
 */
function QuietHours({ preferences, timezone, onSave }) {
  const t = useT();
  const saved = { quietFrom: preferences.quietFrom, quietTo: preferences.quietTo };
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft({ quietFrom: preferences.quietFrom, quietTo: preferences.quietTo }), [preferences.quietFrom, preferences.quietTo]);
  const isSame = draft.quietFrom === draft.quietTo;

  function commit() {
    if (!draft.quietFrom || !draft.quietTo) setDraft(saved);
    else if (!isSame && (draft.quietFrom !== saved.quietFrom || draft.quietTo !== saved.quietTo)) onSave(draft);
  }

  return (
    <div className="flex flex-col gap-4 rounded-panel bg-surface-muted p-4">
      <div className="grid grid-cols-2 gap-3">
        {['quietFrom', 'quietTo'].map((field) => (
          <Input
            key={field}
            type="time"
            label={t(`mobile.push.${field}`)}
            value={draft[field] ?? ''}
            onChange={(event) => setDraft((current) => ({ ...current, [field]: event.target.value }))}
            onBlur={commit}
            error={isSame && field === 'quietTo' ? t('mobile.push.quietSame') : undefined}
          />
        ))}
      </div>
      <p className="text-xs text-ink-muted">{t('mobile.push.quietZone', { zone: timezone })}</p>
      <SwitchRow label={t('mobile.push.urgentInQuiet')} hint={t('mobile.push.urgentInQuietHint')} checked={preferences.urgentInQuiet} onChange={(urgentInQuiet) => onSave({ urgentInQuiet })} />
    </div>
  );
}

/** @param {{ push: ReturnType<typeof usePush>, preferences: any, timezone: string }} props */
function PushPreferences({ push, preferences, timezone }) {
  const t = useT();
  const save = (patch) => push.savePreferences.mutate({ ...preferences, ...patch }, { onError: (error) => toastError(error.message) });
  const isQuiet = preferences.quietFrom !== null;
  return (
    <div className="flex flex-col gap-5 border-t border-line pt-5">
      <div>
        <p className="mb-2 text-sm font-semibold text-ink">{t('mobile.push.level')}</p>
        <ChoiceChips
          required
          label={t('mobile.push.level')}
          className="[&>button]:min-h-10 [&>button]:px-4 [&>button]:text-sm"
          options={PUSH_LEVELS.map((level) => ({ value: level, label: t(`mobile.push.levels.${level}`, PUSH_LEVEL_LABELS[level]) }))}
          value={preferences.level}
          onChange={(level) => save({ level })}
        />
        <p className="mt-2 text-xs leading-relaxed text-ink-muted">{t(`mobile.push.levelHint.${preferences.level}`)}</p>
      </div>
      <SwitchRow label={t('mobile.push.quiet')} hint={t('mobile.push.quietHint')} checked={isQuiet} onChange={(next) => save(next ? DEFAULT_QUIET : { quietFrom: null, quietTo: null })} />
      {isQuiet && <QuietHours preferences={preferences} timezone={timezone} onSave={save} />}
      <SwitchRow label={t('mobile.push.hideDetails')} hint={t('mobile.push.hideDetailsHint')} checked={preferences.hideDetails} onChange={(hideDetails) => save({ hideDetails })} />
    </div>
  );
}

function PushSettings() {
  const t = useT();
  const push = usePush();
  const { state, server, turnOn, turnOff, sendTest } = push;
  if (!server.data) return <QueryFallback query={server} errorTitle={t('mobile.push.loadFailed')} />;
  const isOn = state === PUSH.ON;
  const isBusy = turnOn.isPending || turnOff.isPending;

  return (
    <Card title={t('mobile.push.title')} description={t('mobile.push.text')}>
      <div className="flex flex-col gap-5">
        {state === PUSH.LOADING ? (
          <Spinner className="py-2" />
        ) : isOn || state === PUSH.OFF ? (
          <SwitchRow
            label={t(isOn ? 'mobile.push.isOn' : 'mobile.push.isOff')}
            checked={isOn}
            busy={isBusy}
            onChange={(next) => (next ? turnOn.mutate() : turnOff.mutate(undefined, { onError: (error) => toastError(error.message) }))}
          />
        ) : state === PUSH.NEEDS_INSTALL ? (
          <p className="text-sm leading-relaxed text-ink-soft">{t('mobile.push.needsInstall')}</p>
        ) : (
          <PushProblem state={state} />
        )}
        <PushError turnOn={turnOn} />
        {isOn && (
          <>
            <PushPreferences push={push} preferences={server.data.preferences} timezone={server.data.timezone} />
            <Button
              variant="outline"
              icon="send"
              className="min-h-12"
              disabled={sendTest.isPending}
              onClick={() => sendTest.mutate(undefined, { onSuccess: () => toastSuccess(t('mobile.push.testSent')), onError: (error) => toastError(error.message) })}
            >
              {sendTest.isPending ? t('mobile.push.testSending') : t('mobile.push.test')}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

/** Uyarı türleri uzun bir listedir; istenince açılır. */
function AlertKinds() {
  const t = useT();
  const { summary } = useOutletContext();
  const [isOpen, setIsOpen] = useState(false);
  if (!summary || summary.staffKnown === false) return null;
  return (
    <Card>
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
        <span className="text-[1.1rem] font-bold leading-snug text-ink">{t('layout.alertBell.preferencesTitle')}</span>
        <Icon name="chevronDown" className={`size-5 shrink-0 text-ink-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {isOpen && <AlertKindPreferences mutedKinds={summary.mutedKinds ?? []} className="mt-4" />}
    </Card>
  );
}

export function SettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { requestLogout, logoutDialog } = useLogout(() => navigate('/login'));

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-[1.6rem] font-bold leading-tight text-ink">{t('mobile.settings.title')}</h1>
        <p className="mt-1 text-sm text-ink-muted [overflow-wrap:anywhere]">
          {user?.name} · {user?.email}
        </p>
      </header>
      <InstallCard />
      <PushSettings />
      <PasskeyCard withLock />
      <AlertKinds />
      <SessionsCard />
      <Card title={t('layout.prefs.language')}>
        <ChoiceChips
          required
          label={t('layout.prefs.language')}
          className="[&>button]:min-h-10 [&>button]:px-4 [&>button]:text-sm"
          options={APP_LOCALES.map((code) => ({ value: code, label: APP_LOCALE_LABELS[code] }))}
          value={locale}
          onChange={setLocale}
        />
      </Card>
      <PanelLink to="/hesabim" className="flex min-h-14 items-center gap-3 rounded-card bg-surface px-5 text-sm font-bold text-ink shadow-card active:bg-surface-muted">
        <Icon name="lock" className="size-5 shrink-0 text-ink-muted" />
        <span className="flex-1">{t('mobile.settings.account')}</span>
        <Icon name="chevronRight" className="size-4 shrink-0 text-ink-muted" />
      </PanelLink>
      <Button variant="dangerSoft" icon="logout" className="min-h-12" onClick={requestLogout}>
        {t('auth.logout')}
      </Button>
      {logoutDialog}
    </div>
  );
}
