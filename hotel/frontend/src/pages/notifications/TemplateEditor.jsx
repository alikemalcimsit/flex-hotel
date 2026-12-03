import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  notificationTemplateSchema,
  renderTemplate,
  smsInfo,
  TEMPLATE_SAMPLE_VALUES,
  TRIGGER_VARIABLES,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Checkbox, Input, Textarea } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPut } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { notificationKeys } from '../../lib/notifications.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const BODY_ROWS = Object.freeze({ EMAIL: 12, SMS: 4, WHATSAPP: 6 });

/**
 * Kapalı metnin sonucu (sunucu: misafirin dilinde açık metin yoksa Türkçeye
 * düşülür; o da yoksa bildirim gitmez).
 */
const ACTIVE_HINT_KEYS = Object.freeze({
  tr: 'notifications.editor.activeHintTr',
  en: 'notifications.editor.activeHintEn',
});

/**
 * Tek şablonun düzenleyicisi: konu (e-posta), metin, değişkenler, açık/kapalı
 * ve örnek değerlerle önizleme.
 *
 * Değişken çipi imlecin olduğu yere `{degisken}` ekler (son odaklanan alan:
 * konu ya da metin). SMS'te karakter ve parça sayısı örnek değerlerle
 * hesaplanır; Türkçe harf (ç, ğ, ı, ş, İ) iki karakter sayılır.
 *
 * Kaydederken ekranın gördüğü sürüm gönderilir; başkası bu arada
 * değiştirdiyse kayıt reddedilir ve güncel metin yüklenir.
 *
 * @param {{
 *   item: { key: string, channel: string, language: string, template: object | null, defaultTemplate: { subject: string | null, body: string } | null },
 *   channelAvailable: boolean,
 *   channelEnabled: boolean | null,
 *   onDirtyChange: (dirty: boolean) => void,
 * }} props
 */
export function TemplateEditor({ item, channelAvailable, channelEnabled, onDirtyChange }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { key, channel, language, template, defaultTemplate } = item;
  const initial = useMemo(
    () => ({
      subject: template?.subject ?? defaultTemplate?.subject ?? '',
      body: template?.body ?? defaultTemplate?.body ?? '',
      isActive: template?.isActive ?? true,
    }),
    [template, defaultTemplate],
  );
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const subjectRef = useRef(null);
  const bodyRef = useRef(null);
  const lastFocused = useRef('body');

  // Önerilen metne göz atmak "değişiklik" değildir; yalnızca elle yapılan düzenleme sorulur.
  const dirty = form.subject !== initial.subject || form.body !== initial.body || form.isActive !== initial.isActive;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const saveMutation = useMutation({
    mutationFn: (values) => apiPut('/notifications/templates', values),
    onSuccess: (saved) => {
      queryClient.setQueryData(notificationKeys.templates, (current) =>
        current
          ? {
              ...current,
              items: current.items.map((entry) =>
                entry.key === saved.key && entry.channel === saved.channel && entry.language === saved.language
                  ? { ...entry, template: saved }
                  : entry,
              ),
            }
          : current,
      );
      toastSuccess(t('notifications.editor.saved'));
    },
    onError: (error) => {
      toastError(error.message);
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: notificationKeys.templates });
    },
  });

  const setField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  function insertVariable(name) {
    const field = channel === 'EMAIL' ? lastFocused.current : 'body';
    const element = (field === 'subject' ? subjectRef : bodyRef).current;
    const token = `{${name}}`;
    const value = form[field] ?? '';
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    setField(field, value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function handleSubmit(event) {
    event.preventDefault();
    const values = {
      key,
      channel,
      language,
      subject: channel === 'EMAIL' ? form.subject : null,
      body: form.body,
      isActive: form.isActive,
      expectedUpdatedAt: template?.updatedAt ?? null,
    };
    const result = validateWith(notificationTemplateSchema, values);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    saveMutation.mutate(values);
  }

  const variables = TRIGGER_VARIABLES[key] ?? [];
  const preview = {
    subject: renderTemplate(form.subject, TEMPLATE_SAMPLE_VALUES),
    body: renderTemplate(form.body, TEMPLATE_SAMPLE_VALUES),
  };
  const sms = channel === 'SMS' ? smsInfo(preview.body) : null;
  const channelLabel = t(`notifications.channel.${channel}`);
  const restorable =
    defaultTemplate && (form.body !== defaultTemplate.body || (channel === 'EMAIL' && form.subject !== defaultTemplate.subject));

  return (
    <form onSubmit={handleSubmit} className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Card
        title={template ? t('notifications.editor.savedTitle') : t('notifications.editor.newTitle')}
        description={
          template
            ? template.updatedBy
              ? t('notifications.editor.lastChangeBy', { time: formatDateTime(template.updatedAt), user: template.updatedBy })
              : t('notifications.editor.lastChange', { time: formatDateTime(template.updatedAt) })
            : defaultTemplate
              ? t('notifications.editor.unsavedDefault')
              : t('notifications.editor.noDefault')
        }
      >
        <div className="flex flex-col gap-4">
          {channel === 'WHATSAPP' && (
            <Alert
              tone="info"
              title={channelAvailable ? t('notifications.editor.whatsappTemplate') : t('notifications.editor.whatsappNotConnected')}
            >
              {t('notifications.editor.whatsappBody')}
            </Alert>
          )}
          {channel !== 'WHATSAPP' && channelEnabled === false && (
            <Alert tone="warning">
              {t('notifications.editor.channelOff', { channel: channelLabel })}
            </Alert>
          )}

          {channel === 'EMAIL' && (
            <Input
              label={t('notifications.editor.subject')}
              name="subject"
              value={form.subject}
              maxLength={200}
              error={errors.subject}
              onChange={(event) => setField('subject', event.target.value)}
              onFocus={(event) => {
                subjectRef.current = event.target;
                lastFocused.current = 'subject';
              }}
            />
          )}
          <Textarea
            label={t('notifications.editor.body')}
            name="body"
            rows={BODY_ROWS[channel]}
            value={form.body}
            error={errors.body}
            onChange={(event) => setField('body', event.target.value)}
            onFocus={(event) => {
              bodyRef.current = event.target;
              lastFocused.current = 'body';
            }}
          />

          <div>
            <p className="mb-2 text-xs font-bold text-ink-soft">
              {channel === 'EMAIL' ? t('notifications.editor.addVariableEmail') : t('notifications.editor.addVariable')}
            </p>
            <div role="group" aria-label={t('notifications.editor.variables')} className="flex flex-wrap gap-1.5">
              {variables.map((name) => (
                <button
                  key={name}
                  type="button"
                  title={t(`notifications.variable.${name}`)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insertVariable(name)}
                  className="rounded-full border border-line-strong bg-surface px-2.5 py-1 font-mono text-xs text-ink-soft transition-colors hover:border-ink hover:text-ink"
                >
                  {`{${name}}`}
                  <span className="sr-only"> — {t(`notifications.variable.${name}`)}</span>
                </button>
              ))}
            </div>
            {key === 'RESERVATION_CONFIRMED' && (
              <p className="mt-2 text-xs text-ink-muted">
                {t('notifications.editor.noRoomHint')}
              </p>
            )}
          </div>

          <Checkbox
            id={`template-active-${channel}-${language}`}
            label={t('notifications.editor.active')}
            hint={ACTIVE_HINT_KEYS[language] ? t(ACTIVE_HINT_KEYS[language]) : undefined}
            checked={form.isActive}
            onChange={(event) => setField('isActive', event.target.checked)}
          />

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
            {restorable && (
              <Button
                type="button"
                variant="ghost"
                icon="rotateCcw"
                onClick={() => {
                  setField('body', defaultTemplate.body);
                  if (channel === 'EMAIL') setField('subject', defaultTemplate.subject ?? '');
                }}
              >
                {t('notifications.editor.restoreDefault')}
              </Button>
            )}
            {template && dirty && (
              <Button type="button" variant="outline" onClick={() => setForm(initial)} disabled={saveMutation.isPending}>
                {t('notifications.editor.revert')}
              </Button>
            )}
            <Button type="submit" icon="check" disabled={saveMutation.isPending || (template && !dirty)}>
              {saveMutation.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </div>
      </Card>

      <Card title={t('notifications.editor.preview')} description={t('notifications.editor.previewHint')}>
        <div className="flex flex-col gap-3">
          <div className="rounded-panel border border-line bg-surface-muted p-4">
            {channel === 'EMAIL' && (
              <p className="mb-2 border-b border-line pb-2 text-sm font-bold text-ink">{preview.subject || t('notifications.editor.noSubject')}</p>
            )}
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-soft">
              {preview.body || t('notifications.editor.emptyBody')}
            </p>
          </div>
          {sms && <SmsMeter info={sms} />}
        </div>
      </Card>
    </form>
  );
}

/**
 * SMS uzunluğu. Parça sayısı ücreti belirler; tahmini (misafir adı uzunsa artar).
 * @param {{ info: ReturnType<typeof smsInfo> }} props
 */
function SmsMeter({ info }) {
  const t = useT();
  const tone = info.tooLong || info.invalidChars.length > 0 ? 'text-sec-strong' : info.segments > 1 ? 'text-warning-ink' : 'text-ink';
  return (
    <div className="flex flex-col gap-2 text-xs" aria-live="polite">
      <p className={`font-bold tabular-nums ${tone}`}>
        {t('notifications.editor.smsLength', { length: info.length, max: info.maxLength, segments: info.segments })}
      </p>
      <p className="text-ink-muted">
        {info.encoding === 'TR'
          ? t('notifications.editor.smsTr')
          : t('notifications.editor.smsStandard')}{' '}
        {t('notifications.editor.smsSample')}
      </p>
      {info.invalidChars.length > 0 && (
        <p className="font-semibold text-sec-strong">{t('notifications.editor.smsInvalid', { chars: info.invalidChars.join(' ') })}</p>
      )}
    </div>
  );
}
