import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  channelConfigSchema,
  MAX_SMS_HEADER_LENGTH,
  SMS_PROVIDER_LABELS,
  SMS_PROVIDERS,
  SMTP_SECURITY_MODES,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, Icon, Input, Select } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { notificationKeys } from '../../lib/notifications.js';
import { formatDateTime } from '../../lib/timeFormat.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ChannelTestDialog } from './ChannelTestDialog.jsx';

const PROVIDER_OPTIONS = SMS_PROVIDERS.map((value) => ({ value, label: SMS_PROVIDER_LABELS[value] }));

/** SMS hesabının kullanıcı alanı sağlayıcıya göre: Netgsm abone numarası ("kullanıcı kodu"), diğerleri kullanıcı adı. */
const SMS_USERNAME_FIELD = Object.freeze({
  NETGSM: { label: 'notifications.channels.userCode', placeholder: '850XXXXXXX' },
  PRATIKSMS: { label: 'notifications.channels.username', placeholder: '' },
});

/** Güvenlik seçilince önerilen port (kullanıcı portu elle değiştirmediyse). */
const DEFAULT_PORTS = Object.freeze({ TLS: 465, STARTTLS: 587, NONE: 25 });

/**
 * Bildirim kanalları: otelin kendi SMTP ve SMS hesabı.
 *
 * - Parolalar sunucuda şifreli durur ve ekrana hiç gelmez; alan boş
 *   bırakılırsa kayıtlı parola korunur.
 * - "Test gönder" kayıtlı ayarla gerçek bir ileti yollar; sonuç kanalda
 *   saklanır. Kanal kapalıyken de test yapılabilir (açmadan önce denemek için).
 * - Son gönderim hatası (ör. parola değişmiş) kanalın üstünde görünür.
 */
export function ChannelsTab() {
  const t = useT();
  const query = useQuery({
    queryKey: notificationKeys.channels,
    queryFn: () => api('/notifications/channels'),
  });
  const [testChannel, setTestChannel] = useState(null);

  if (!query.data) return <QueryFallback query={query} errorTitle={t('notifications.channels.loadFailed')} />;

  const { items, secretKeyConfigured } = query.data;
  const byChannel = Object.fromEntries(items.map((item) => [item.channel, item]));

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      {!secretKeyConfigured && (
        <Alert tone="danger" title={t('notifications.secretKey.title')}>
          {t('notifications.secretKey.channelsBefore')}
          <code className="mx-1 rounded bg-black/[0.06] px-1">SETTINGS_SECRET_KEY</code>
          {t('notifications.secretKey.channelsAfter')} <code className="rounded bg-black/[0.06] px-1">.env.example</code>{' '}
          {t('notifications.secretKey.channelsEnd')}
        </Alert>
      )}

      <EmailChannelCard key={`EMAIL:${byChannel.EMAIL.updatedAt}`} item={byChannel.EMAIL} onTest={setTestChannel} />
      <SmsChannelCard key={`SMS:${byChannel.SMS.updatedAt}`} item={byChannel.SMS} onTest={setTestChannel} />
      <WhatsAppChannelCard key={`WHATSAPP:${byChannel.WHATSAPP.updatedAt}`} item={byChannel.WHATSAPP} />

      {testChannel && (
        <ChannelTestDialog key={testChannel} channel={testChannel} onClose={() => setTestChannel(null)} />
      )}
    </div>
  );
}

/**
 * Kanal formlarının ortak durumu: alanlar, hatalar, kaydetme.
 * @param {object} item
 * @param {object} initial
 */
function useChannelForm(item, initial) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});

  const mutation = useMutation({
    mutationFn: (values) => apiPut(`/notifications/channels/${item.channel}`, values),
    onSuccess: (saved) => {
      queryClient.setQueryData(notificationKeys.channels, (current) =>
        current
          ? { ...current, items: current.items.map((entry) => (entry.channel === saved.channel ? saved : entry)) }
          : current,
      );
      queryClient.invalidateQueries({ queryKey: notificationKeys.templates });
      toastSuccess(t('notifications.channels.saved', { channel: t(`notifications.channel.${item.channel}`) }));
    },
    onError: (error) => {
      toastError(error.message);
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: notificationKeys.channels });
    },
  });

  const setField = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const dirty = Object.keys(initial).some((field) => form[field] !== initial[field]);

  /** @param {object} values gönderilecek alanlar */
  function save(values) {
    const payload = {
      ...values,
      channel: item.channel,
      // Boş parola: kayıtlı olan korunur.
      ...(values.password ? { password: values.password } : { password: undefined }),
      expectedUpdatedAt: item.updatedAt,
    };
    const result = validateWith(channelConfigSchema, payload);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    mutation.mutate(payload);
  }

  return { form, setForm, errors, setField, dirty, save, mutation };
}

/**
 * @param {{
 *   item: object,
 *   title: string,
 *   description: string,
 *   children: React.ReactNode,
 *   footer?: React.ReactNode,
 * }} props
 */
function ChannelCard({ item, title, description, children, footer }) {
  const t = useT();
  const { timeZone } = useHotelToday();
  const failureCurrent = failureStillRelevant(item);
  return (
    <Card
      title={title}
      description={description}
      actions={<Badge tone={item.enabled ? 'success' : 'neutral'}>{item.enabled ? t('notifications.channels.on') : t('notifications.channels.off')}</Badge>}
    >
      <div className="flex flex-col gap-5">
        {(item.lastTestAt || failureCurrent) && (
          <div className="flex flex-col gap-2">
            {failureCurrent && (
              <Alert tone="danger" title={t('notifications.channels.lastFailure', { time: formatDateTime(item.lastFailureAt, timeZone) })}>
                {item.lastFailureError}
              </Alert>
            )}
            {item.lastTestAt && (
              <p
                className={`flex items-center gap-2 text-xs font-semibold ${
                  item.lastTestOk ? 'text-success-ink' : 'text-sec-strong'
                }`}
              >
                <Icon name={item.lastTestOk ? 'checkCircle' : 'alertCircle'} className="size-4" />
                {item.lastTestOk
                  ? t('notifications.channels.lastTestOk', { time: formatDateTime(item.lastTestAt, timeZone) })
                  : t('notifications.channels.lastTestFailed', {
                      time: formatDateTime(item.lastTestAt, timeZone),
                      error: item.lastTestError ?? t('notifications.channels.unknownError'),
                    })}
              </p>
            )}
          </div>
        )}
        {children}
        {footer && <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">{footer}</div>}
      </div>
    </Card>
  );
}

/**
 * Son gönderim hatası hâlâ geçerli mi? Sonrasında ayar değiştiyse ya da test
 * başarılı olduysa eski hata gösterilmez.
 * @param {{ lastFailureAt: string | null, updatedAt: string | null, secretUpdatedAt: string | null, lastTestAt: string | null, lastTestOk: boolean | null }} item
 */
function failureStillRelevant(item) {
  if (!item.lastFailureAt) return false;
  const failedAt = Date.parse(item.lastFailureAt);
  const after = (value) => Boolean(value) && Date.parse(value) > failedAt;
  if (after(item.updatedAt) || after(item.secretUpdatedAt)) return false;
  return !(item.lastTestOk && after(item.lastTestAt));
}

/**
 * Parola alanı: kayıtlı parola hiç gösterilmez; yazılırsa değiştirilir.
 * @param {{ name: string, label: string, hasSecret: boolean, secretUpdatedAt: string | null, value: string, error?: string, onChange: Function }} props
 */
function SecretInput({ name, label, hasSecret, secretUpdatedAt, value, error, onChange }) {
  const t = useT();
  const { timeZone } = useHotelToday();
  const [visible, setVisible] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <Input
        label={label}
        name={name}
        type={visible ? 'text' : 'password'}
        autoComplete="new-password"
        placeholder={hasSecret ? t('notifications.channels.secretPlaceholder') : ''}
        value={value}
        error={error}
        onChange={onChange}
        trailing={
          <button
            type="button"
            onClick={() => setVisible((shown) => !shown)}
            aria-label={visible ? t('notifications.channels.hidePassword') : t('notifications.channels.showPassword')}
            aria-pressed={visible}
            className="grid size-9 place-items-center rounded-item text-ink-muted transition-colors duration-200 hover:bg-black/[0.05] hover:text-ink"
          >
            <Icon name={visible ? 'eyeOff' : 'eye'} className="size-[18px]" />
          </button>
        }
      />
      <span className="flex items-center gap-1.5 text-xs text-ink-muted">
        <Icon name="lock" className="size-3.5" />
        {!hasSecret
          ? t('notifications.channels.noSecret')
          : secretUpdatedAt
            ? t('notifications.channels.secretSavedAt', { time: formatDateTime(secretUpdatedAt, timeZone) })
            : t('notifications.channels.secretSaved')}
      </span>
    </div>
  );
}

function TestButton({ item, dirty, onTest }) {
  const t = useT();
  const blocked = !item.updatedAt
    ? t('notifications.channels.saveFirst')
    : dirty
      ? t('notifications.channels.unsavedTest')
      : null;
  return (
    <>
      {blocked && <span className="text-xs text-ink-muted">{blocked}</span>}
      <Button type="button" variant="outline" icon="send" disabled={Boolean(blocked)} onClick={() => onTest(item.channel)}>
        {t('notifications.channels.sendTest')}
      </Button>
    </>
  );
}

function SaveButton({ mutation, dirty }) {
  const t = useT();
  return (
    <Button type="submit" icon="check" disabled={mutation.isPending || !dirty}>
      {mutation.isPending ? t('common.saving') : t('common.save')}
    </Button>
  );
}

/** @param {{ item: object, onTest: (channel: string) => void }} props */
function EmailChannelCard({ item, onTest }) {
  const t = useT();
  const { settings } = item;
  const securityOptions = SMTP_SECURITY_MODES.map((value) => ({ value, label: t(`notifications.smtpSecurity.${value}`) }));
  const { form, setForm, errors, setField, dirty, save, mutation } = useChannelForm(item, {
    enabled: item.enabled,
    host: settings.host,
    port: String(settings.port),
    security: settings.security,
    username: settings.username,
    password: '',
    fromName: settings.fromName,
    fromAddress: settings.fromAddress,
    replyTo: settings.replyTo,
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save(form);
      }}
    >
      <ChannelCard
        item={item}
        title={t('notifications.channels.emailTitle')}
        description={t('notifications.channels.emailDescription')}
        footer={
          <>
            <TestButton item={item} dirty={dirty} onTest={onTest} />
            <SaveButton mutation={mutation} dirty={dirty} />
          </>
        }
      >
        <Checkbox
          id="email-enabled"
          label={t('notifications.channels.emailEnabled')}
          hint={t('notifications.channels.emailEnabledHint')}
          checked={form.enabled}
          onChange={setField('enabled')}
        />
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_8rem_minmax(0,1fr)]">
          <Input label={t('notifications.channels.smtpHost')} name="email-host" placeholder={t('notifications.channels.smtpHostPlaceholder')} value={form.host} error={errors.host} onChange={setField('host')} />
          <Input label={t('notifications.channels.port')} name="email-port" inputMode="numeric" value={form.port} error={errors.port} onChange={setField('port')} />
          <Select
            label={t('notifications.channels.security')}
            name="email-security"
            value={form.security}
            options={securityOptions}
            error={errors.security}
            onChange={(event) => {
              const security = event.target.value;
              setForm((current) => ({
                ...current,
                security,
                // Port hâlâ önceki modun varsayılanıysa yenisine geçer.
                port: current.port === String(DEFAULT_PORTS[current.security]) ? String(DEFAULT_PORTS[security]) : current.port,
              }));
            }}
          />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label={t('notifications.channels.username')}
            name="email-username"
            autoComplete="off"
            placeholder={t('notifications.channels.usernamePlaceholder')}
            value={form.username}
            error={errors.username}
            onChange={setField('username')}
          />
          <SecretInput
            name="email-password"
            label={t('notifications.channels.password')}
            hasSecret={item.hasSecret}
            secretUpdatedAt={item.secretUpdatedAt}
            value={form.password}
            error={errors.password}
            onChange={setField('password')}
          />
        </div>
        <div className="grid gap-5 sm:grid-cols-3">
          <Input
            label={t('notifications.channels.fromName')}
            name="email-from-name"
            placeholder={t('notifications.channels.fromNamePlaceholder')} value={form.fromName} error={errors.fromName} onChange={setField('fromName')} />
          <Input
            label={t('notifications.channels.fromAddress')}
            name="email-from-address"
            type="email"
            value={form.fromAddress}
            error={errors.fromAddress}
            onChange={setField('fromAddress')}
          />
          <Input
            label={t('notifications.channels.replyTo')}
            name="email-reply-to"
            type="email"
            placeholder={t('notifications.channels.replyToPlaceholder')}
            value={form.replyTo}
            error={errors.replyTo}
            onChange={setField('replyTo')}
          />
        </div>
      </ChannelCard>
    </form>
  );
}

/** @param {{ item: object, onTest: (channel: string) => void }} props */
function SmsChannelCard({ item, onTest }) {
  const t = useT();
  const { settings } = item;
  const { form, errors, setField, dirty, save, mutation } = useChannelForm(item, {
    enabled: item.enabled,
    provider: settings.provider,
    username: settings.username,
    password: '',
    sender: settings.sender,
    quietHoursStart: settings.quietHoursStart ?? '',
    quietHoursEnd: settings.quietHoursEnd ?? '',
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save(form);
      }}
    >
      <ChannelCard
        item={item}
        title={t('notifications.channels.smsTitle')}
        description={t('notifications.channels.smsDescription')}
        footer={
          <>
            <TestButton item={item} dirty={dirty} onTest={onTest} />
            <SaveButton mutation={mutation} dirty={dirty} />
          </>
        }
      >
        <Checkbox
          id="sms-enabled"
          label={t('notifications.channels.smsEnabled')}
          hint={t('notifications.channels.smsEnabledHint')}
          checked={form.enabled}
          onChange={setField('enabled')}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <Select
            label={t('notifications.channels.provider')}
            name="sms-provider"
            value={form.provider}
            options={PROVIDER_OPTIONS}
            error={errors.provider}
            onChange={setField('provider')}
          />
          <Input
            label={t('notifications.channels.sender')}
            name="sms-sender"
            maxLength={MAX_SMS_HEADER_LENGTH}
            placeholder={t('notifications.channels.senderPlaceholder')}
            value={form.sender}
            error={errors.sender}
            onChange={setField('sender')}
          />
          <Input
            label={t((SMS_USERNAME_FIELD[form.provider] ?? SMS_USERNAME_FIELD.NETGSM).label)}
            name="sms-username"
            autoComplete="off"
            placeholder={(SMS_USERNAME_FIELD[form.provider] ?? SMS_USERNAME_FIELD.NETGSM).placeholder}
            value={form.username}
            error={errors.username}
            onChange={setField('username')}
          />
          <SecretInput
            name="sms-password"
            label={t('notifications.channels.apiPassword')}
            hasSecret={item.hasSecret}
            secretUpdatedAt={item.secretUpdatedAt}
            value={form.password}
            error={errors.password}
            onChange={setField('password')}
          />
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-bold text-ink">{t('notifications.channels.quietHours')}</legend>
          <p className="text-xs text-ink-muted">{t('notifications.channels.quietHoursHint')}</p>
          <div className="grid max-w-md gap-5 sm:grid-cols-2">
            <Input
              label={t('notifications.channels.quietStart')}
              name="sms-quiet-start"
              type="time"
              value={form.quietHoursStart}
              error={errors.quietHoursStart}
              onChange={setField('quietHoursStart')}
            />
            <Input
              label={t('notifications.channels.quietEnd')}
              name="sms-quiet-end"
              type="time"
              value={form.quietHoursEnd}
              error={errors.quietHoursEnd}
              onChange={setField('quietHoursEnd')}
            />
          </div>
        </fieldset>
      </ChannelCard>
    </form>
  );
}

/** @param {{ item: object }} props */
function WhatsAppChannelCard({ item }) {
  const t = useT();
  const { form, setField, dirty, save, mutation } = useChannelForm(item, { enabled: item.enabled });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save({ enabled: form.enabled });
      }}
    >
      <ChannelCard
        item={item}
        title={t('notifications.channels.whatsappTitle')}
        description={t('notifications.channels.whatsappDescription')}
        footer={item.available ? <SaveButton mutation={mutation} dirty={dirty} /> : undefined}
      >
        {item.available ? (
          <Checkbox
            id="whatsapp-enabled"
            label={t('notifications.channels.whatsappEnabled')}
            hint={t('notifications.channels.whatsappEnabledHint')}
            checked={form.enabled}
            onChange={setField('enabled')}
          />
        ) : (
          <Alert tone="info" title={t('notifications.channels.whatsappUnavailable')}>
            {t('notifications.channels.whatsappUnavailableBody')}
          </Alert>
        )}
      </ChannelCard>
    </form>
  );
}
