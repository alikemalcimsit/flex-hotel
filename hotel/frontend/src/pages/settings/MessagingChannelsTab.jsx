import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_ALLOWED_ORIGINS, webchatChannelSchema, whatsappChannelSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, Icon, Input, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';
import { API_URL, api, apiPost, apiPut } from '../../lib/api.js';
import { bookingWidgetSnippet, messagingChannelKeys, webhookUrl, widgetSnippet } from '../../lib/concierge.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { formatDateTime } from '../../lib/timeFormat.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Webhook doğrulama token'ı üretilirken kullanılan uzunluk (bayt). */
const VERIFY_TOKEN_BYTES = 24;

/**
 * Mesaj kanalları (modül 8): misafirin otele yazdığı WhatsApp hattı ve web
 * sitesindeki sohbet balonu. Gelen mesajlar Mesajlar ekranına düşer; AI
 * açıksa asistan cevap verir.
 *
 * Sırlar (erişim token'ı, uygulama sırrı, doğrulama token'ı) sunucuda şifreli
 * durur ve ekrana hiç gelmez; alan boş bırakılırsa kayıtlı olan korunur.
 */
export function MessagingChannelsTab() {
  const t = useT();
  const query = useQuery({ queryKey: messagingChannelKeys.all, queryFn: () => api('/messaging-channels') });
  if (!query.data) return <QueryFallback query={query} errorTitle={t('settings.channels.loadFailed')} />;
  const { whatsapp, webchat } = query.data;
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <WhatsAppCard key={`wa:${whatsapp.updatedAt}`} item={whatsapp} />
      <WebchatCard key={`wc:${webchat.updatedAt}:${webchat.publicKey}`} item={webchat} />
    </div>
  );
}

/**
 * Ortak form durumu: alanlar, hatalar, kaydetme.
 * @param {{ initial: object, path: string, schema: object, label: string }} options
 */
function useChannelForm({ initial, path, schema, label }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const mutation = useMutation({
    mutationFn: (values) => apiPut(`/messaging-channels/${path}`, values),
    onSuccess: (saved) => {
      queryClient.setQueryData(messagingChannelKeys.all, (current) => (current ? { ...current, [path]: saved } : current));
      toastSuccess(t('settings.channels.saved', { channel: label }));
    },
    onError: (error) => {
      toastError(error.message);
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: messagingChannelKeys.all });
    },
  });
  const setField = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };
  const dirty = Object.keys(initial).some((field) => form[field] !== initial[field]);

  /** @param {object} payload */
  function save(payload) {
    const result = validateWith(schema, payload);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    mutation.mutate(payload);
  }
  return { form, setForm, errors, setField, dirty, save, mutation };
}

/** Panoya kopyalar; tarayıcı izin vermezse kullanıcı elle seçer. @param {string} text */
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toastSuccess(tNow('settings.common.copied'));
  } catch {
    toastError(tNow('settings.common.copyFailed'));
  }
}

/** @param {{ label: string, value: string, name: string, multiline?: boolean }} props */
function CopyField({ label, value, name, multiline = false }) {
  const t = useT();
  const Field = multiline ? Textarea : Input;
  return (
    <div className="flex flex-col gap-2">
      <Field label={label} name={name} value={value} readOnly rows={multiline ? 2 : undefined} onFocus={(event) => event.target.select()} className="font-mono" />
      <div>
        <Button type="button" variant="outline" size="sm" icon="clipboard" onClick={() => copy(value)}>
          {t('settings.common.copy')}
        </Button>
      </div>
    </div>
  );
}

/**
 * Sır alanı: kayıtlı değer hiç gösterilmez; yazılırsa değiştirilir.
 * @param {{ name: string, label: string, saved: boolean, value: string, error?: string, onChange: Function, action?: React.ReactNode }} props
 */
function SecretInput({ name, label, saved, value, error, onChange, action }) {
  const t = useT();
  const [visible, setVisible] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <Input
        label={label}
        name={name}
        type={visible ? 'text' : 'password'}
        autoComplete="new-password"
        placeholder={saved ? t('settings.channels.secretSavedPlaceholder') : ''}
        value={value}
        error={error}
        onChange={onChange}
        trailing={
          <button
            type="button"
            onClick={() => setVisible((shown) => !shown)}
            aria-label={visible ? t('settings.channels.hide') : t('settings.channels.show')}
            aria-pressed={visible}
            className="grid size-9 place-items-center rounded-item text-ink-muted transition-colors duration-200 hover:bg-black/[0.05] hover:text-ink"
          >
            <Icon name={visible ? 'eyeOff' : 'eye'} className="size-[18px]" />
          </button>
        }
      />
      <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
        <Icon name="lock" className="size-3.5" />
        {saved ? t('settings.channels.secretSaved') : t('settings.channels.secretNotSaved')}
        {action}
      </span>
    </div>
  );
}

function SaveButton({ mutation, dirty, canManage }) {
  const t = useT();
  if (!canManage) return null;
  return (
    <Button type="submit" icon="check" disabled={mutation.isPending || !dirty}>
      {mutation.isPending ? t('common.saving') : t('common.save')}
    </Button>
  );
}

/** Rastgele doğrulama token'ı (Meta panelindeki "Verify token" ile aynı girilir). */
function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(VERIFY_TOKEN_BYTES));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/* ─────────────── WhatsApp ─────────────── */

/** @param {{ item: object }} props */
function WhatsAppCard({ item }) {
  const t = useT();
  const { timeZone } = useHotelToday();
  const canManage = useCan()(PERMISSIONS.SETTINGS_MANAGE);
  const { form, setForm, errors, setField, dirty, save, mutation } = useChannelForm({
    initial: {
      enabled: item.enabled,
      phoneNumberId: item.phoneNumberId ?? '',
      displayPhone: item.displayPhone ?? '',
      graphVersion: item.graphVersion ?? '',
      accessToken: '',
      appSecret: '',
      verifyToken: '',
    },
    path: 'whatsapp',
    schema: whatsappChannelSchema,
    label: 'WhatsApp',
  });
  const status = item.enabled
    ? item.lastError
      ? { tone: 'warning', label: t('settings.channels.statusError') }
      : { tone: 'success', label: t('settings.common.on') }
    : { tone: 'neutral', label: t('settings.common.off') };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save({ ...form, expectedUpdatedAt: item.updatedAt });
      }}
    >
      <Card
        title={t('settings.channels.waTitle')}
        description={t('settings.channels.waDescription')}
        actions={<Badge tone={status.tone}>{status.label}</Badge>}
      >
        <fieldset disabled={!canManage || mutation.isPending} className="flex flex-col gap-5">
          {!item.secretReadable && (
            <Alert tone="danger" title={t('settings.channels.secretsUnreadableTitle')}>
              {t('settings.channels.secretsUnreadableBody')}
            </Alert>
          )}
          {item.lastError && (
            <Alert tone="danger" title={item.lastErrorAt ? t('settings.channels.lastErrorAt', { time: formatDateTime(item.lastErrorAt, timeZone) }) : t('settings.channels.lastError')}>
              {item.lastError}
            </Alert>
          )}
          <Checkbox
            id="whatsapp-enabled"
            label={t('settings.channels.waEnabled')}
            hint={t('settings.channels.waEnabledHint')}
            checked={form.enabled}
            onChange={setField('enabled')}
          />
          <div className="grid gap-5 sm:grid-cols-3">
            <Input
              label={t('settings.channels.phoneNumberId')}
              name="phoneNumberId"
              inputMode="numeric"
              autoComplete="off"
              placeholder={t('settings.channels.phoneNumberIdPlaceholder')}
              value={form.phoneNumberId}
              error={errors.phoneNumberId}
              onChange={setField('phoneNumberId')}
            />
            <Input
              label={t('settings.channels.displayPhone')}
              name="displayPhone"
              placeholder="+90 850 000 00 00"
              value={form.displayPhone}
              error={errors.displayPhone}
              onChange={setField('displayPhone')}
            />
            <Input
              label={t('settings.channels.graphVersion')}
              name="graphVersion"
              placeholder={t('settings.channels.graphVersionPlaceholder')}
              value={form.graphVersion}
              error={errors.graphVersion}
              onChange={setField('graphVersion')}
            />
          </div>
          <div className="grid gap-5 sm:grid-cols-3">
            <SecretInput
              name="accessToken"
              label={t('settings.channels.accessToken')}
              saved={item.hasAccessToken}
              value={form.accessToken}
              error={errors.accessToken}
              onChange={setField('accessToken')}
            />
            <SecretInput
              name="appSecret"
              label={t('settings.channels.appSecret')}
              saved={item.hasAppSecret}
              value={form.appSecret}
              error={errors.appSecret}
              onChange={setField('appSecret')}
            />
            <SecretInput
              name="verifyToken"
              label={t('settings.channels.verifyToken')}
              saved={item.hasVerifyToken}
              value={form.verifyToken}
              error={errors.verifyToken}
              onChange={setField('verifyToken')}
              action={
                canManage && (
                  <button
                    type="button"
                    onClick={() => setForm((current) => ({ ...current, verifyToken: randomToken() }))}
                    className="rounded-item px-1 font-semibold text-ink-soft underline underline-offset-2 hover:text-ink"
                  >
                    {t('settings.channels.generate')}
                  </button>
                )
              }
            />
          </div>

          {item.webhookPath ? (
            <section aria-labelledby="wa-webhook" className="flex flex-col gap-3 rounded-control border border-line p-4">
              <h3 id="wa-webhook" className="text-sm font-bold text-ink">
                {t('settings.channels.webhookTitle')}
              </h3>
              <CopyField label="Callback URL" name="wa-webhook-url" value={webhookUrl(API_URL, item.webhookPath)} />
              <ol className="list-decimal space-y-1 pl-5 text-xs text-ink-soft">
                <li>{t('settings.channels.step1')}</li>
                <li>{t('settings.channels.step2')}</li>
                <li>{t('settings.channels.step3')}</li>
              </ol>
              <p className="text-xs text-ink-muted">
                {t('settings.channels.waLastInbound', { time: item.lastInboundAt ? formatDateTime(item.lastInboundAt, timeZone) : t('settings.common.notYet') })}
              </p>
            </section>
          ) : (
            <Alert tone="info">{t('settings.channels.waWebhookPending')}</Alert>
          )}
        </fieldset>
        {canManage && (
          <div className="mt-5 flex justify-end border-t border-line pt-4">
            <SaveButton mutation={mutation} dirty={dirty} canManage={canManage} />
          </div>
        )}
      </Card>
    </form>
  );
}

/* ─────────────── Web chat ─────────────── */

/** @param {{ item: object }} props */
function WebchatCard({ item }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { timeZone } = useHotelToday();
  const canManage = useCan()(PERMISSIONS.SETTINGS_MANAGE);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const { form, errors, setField, dirty, save, mutation } = useChannelForm({
    initial: {
      enabled: item.enabled,
      allowedOrigins: item.allowedOrigins.join('\n'),
      title: item.title,
      greeting: item.greeting ?? '',
      accentColor: item.accentColor,
      bookingEnabled: item.bookingEnabled ?? false,
    },
    path: 'webchat',
    schema: webchatChannelSchema,
    label: 'Web chat',
  });
  const rotate = useMutation({
    mutationFn: () => apiPost('/messaging-channels/webchat/rotate-key', { expectedUpdatedAt: item.updatedAt }),
    onSuccess: (saved) => {
      queryClient.setQueryData(messagingChannelKeys.all, (current) => (current ? { ...current, webchat: saved } : current));
      setConfirmRotate(false);
      toastSuccess(t('settings.channels.keyRotated'));
    },
    onError: (error) => {
      toastError(error.message);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: messagingChannelKeys.all });
    },
  });
  const origins = form.allowedOrigins
    .split(/[\n,]/)
    .map((value) => value.trim())
    .filter(Boolean);
  const originError = Object.entries(errors).find(([field]) => field.startsWith('allowedOrigins'))?.[1];

  return (
    <>
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save({
          enabled: form.enabled,
          allowedOrigins: origins,
          title: form.title,
          greeting: form.greeting,
          accentColor: form.accentColor,
          bookingEnabled: form.bookingEnabled,
          expectedUpdatedAt: item.updatedAt,
        });
      }}
    >
      <Card
        title={t('settings.channels.wcTitle')}
        description={t('settings.channels.wcDescription')}
        actions={<Badge tone={item.enabled ? 'success' : 'neutral'}>{item.enabled ? t('settings.common.on') : t('settings.common.off')}</Badge>}
      >
        <fieldset disabled={!canManage || mutation.isPending} className="flex flex-col gap-5">
          <Checkbox
            id="webchat-enabled"
            label={t('settings.channels.wcEnabled')}
            hint={t('settings.channels.wcEnabledHint')}
            checked={form.enabled}
            onChange={setField('enabled')}
          />
          <Checkbox
            id="webchat-booking"
            label={t('settings.channels.bookingEnabled')}
            hint={t('settings.channels.bookingEnabledHint')}
            checked={form.bookingEnabled}
            onChange={setField('bookingEnabled')}
          />
          <Textarea
            label={t('settings.channels.origins', { max: MAX_ALLOWED_ORIGINS })}
            name="allowedOrigins"
            rows={3}
            placeholder={'https://www.otelim.com\nhttps://otelim.com'}
            value={form.allowedOrigins}
            error={originError}
            onChange={setField('allowedOrigins')}
          />
          <p className="-mt-3 text-xs text-ink-muted">
            {t('settings.channels.originsHint')}
          </p>
          <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_10rem]">
            <Input label={t('settings.channels.title')} name="title" value={form.title} error={errors.title} onChange={setField('title')} />
            <Input
              label={t('settings.channels.greeting')}
              name="greeting"
              placeholder={t('settings.channels.greetingPlaceholder')}
              value={form.greeting}
              error={errors.greeting}
              onChange={setField('greeting')}
            />
            <div className="flex items-end gap-2">
              <Input
                label={t('settings.channels.color')}
                name="accentColor"
                value={form.accentColor}
                error={errors.accentColor}
                onChange={setField('accentColor')}
                className="min-w-0 flex-1"
              />
              <input
                type="color"
                aria-label={t('settings.channels.pickColor')}
                value={/^#[0-9a-fA-F]{6}$/.test(form.accentColor) ? form.accentColor : '#000000'}
                onChange={setField('accentColor')}
                className="mb-0.5 h-11 w-11 shrink-0 cursor-pointer rounded-control border border-line bg-surface p-1"
              />
            </div>
          </div>
        </fieldset>

        {item.publicKey ? (
          <section aria-labelledby="wc-embed" className="mt-5 flex flex-col gap-3 rounded-control border border-line p-4">
            <h3 id="wc-embed" className="text-sm font-bold text-ink">
              {t('settings.channels.embedTitle')}
            </h3>
            <CopyField label={t('settings.channels.embedLabel')} name="wc-snippet" value={widgetSnippet(API_URL, item.publicKey)} multiline />
            {item.bookingEnabled && (
              <CopyField
                label={t('settings.channels.bookingSnippet')}
                name="wc-booking-snippet"
                value={bookingWidgetSnippet(API_URL, item.publicKey)}
                multiline
              />
            )}
            <p className="text-xs text-ink-muted">
              {t('settings.channels.wcLastInbound', { time: item.lastInboundAt ? formatDateTime(item.lastInboundAt, timeZone) : t('settings.common.notYet') })}
            </p>
            {canManage && (
              <div>
                <Button type="button" variant="outline" size="sm" icon="refresh" onClick={() => setConfirmRotate(true)}>
                  {t('settings.channels.rotateKey')}
                </Button>
              </div>
            )}
          </section>
        ) : (
          <Alert tone="info" className="mt-5">
            {t('settings.channels.wcPending')}
          </Alert>
        )}

        {canManage && (
          <div className="mt-5 flex justify-end border-t border-line pt-4">
            <SaveButton mutation={mutation} dirty={dirty} canManage={canManage} />
          </div>
        )}
      </Card>
    </form>

      <ConfirmDialog
        open={confirmRotate}
        title={t('settings.channels.rotateTitle')}
        message={t('settings.channels.rotateMessage')}
        confirmLabel={t('settings.common.rotate')}
        confirmVariant="danger"
        confirmIcon="refresh"
        isPending={rotate.isPending}
        error={rotate.error}
        onConfirm={() => rotate.mutate()}
        onClose={() => setConfirmRotate(false)}
      />
    </>
  );
}
