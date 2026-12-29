import { useState } from 'react';
import { Alert, Badge, Button, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { guestApi, portalPath } from '../api.js';
import { usePortal } from '../App.jsx';
import { errorText, useI18n } from '../i18n.jsx';
import { PRIVACY_MESSAGE_MAX, PRIVACY_REQUEST_KINDS } from '../limits.js';
import { useLoad } from '../useLoad.js';

const STATUS_TONES = Object.freeze({ OPEN: 'info', ANSWERED: 'success', REJECTED: 'warning', WITHDRAWN: 'neutral' });
/** Neyin yanlış olduğu ya da neye itiraz edildiği yazılmadan yürütülemeyen başvurular. */
const NEEDS_MESSAGE = Object.freeze(['CORRECT', 'OBJECT']);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMPTY = Object.freeze({ kind: '', contact: '', message: '' });

/**
 * Kişisel verilerim (KVKK, modül 71): misafir bilgisinin dökümünü, düzeltilmesini ya da silinmesini ister. Başvuru otelin KVKK
 * sayfasına düşer; cevap e-postayla gelir (burada yalnız durumu görünür).
 */
export function MyDataPage() {
  const { token } = usePortal();
  const { t, fmt } = useI18n();
  const path = portalPath(token, '/privacy-requests');
  const list = useLoad(path);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState(null);
  const [sending, setSending] = useState(false);
  const needsMessage = NEEDS_MESSAGE.includes(form.kind);

  const set = (key) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const submit = async (event) => {
    event.preventDefault();
    const next = {};
    if (!form.kind) next.kind = t('error.required');
    if (!EMAIL.test(form.contact.trim())) next.contact = t('error.email');
    if (needsMessage && !form.message.trim()) next.message = t('error.required');
    setErrors(next);
    setStatus(null);
    if (Object.keys(next).length) return;
    setSending(true);
    try {
      list.setData(await guestApi(path, { method: 'POST', body: { kind: form.kind, contact: form.contact.trim(), message: form.message.trim() || null } }));
      setForm(EMPTY);
      setStatus({ sent: true });
    } catch (error) {
      setStatus({ error });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-brand text-2xl font-bold text-ink">{t('mydata.title')}</h1>
        <p className="mt-2 text-sm text-ink-soft">{t('mydata.intro')}</p>
      </div>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4">
        <Select
          label={t('mydata.kind')}
          name="kind"
          value={form.kind}
          onChange={set('kind')}
          error={errors.kind}
          options={[{ value: '', label: t('field.choose') }, ...PRIVACY_REQUEST_KINDS.map((value) => ({ value, label: t(`mydata.kind.${value}`) }))]}
        />
        {form.kind && form.kind !== 'ACCESS' && <Alert tone="info">{t(`mydata.hint.${form.kind}`)}</Alert>}
        <Textarea label={t(needsMessage ? 'mydata.messageRequired' : 'mydata.message')} name="message" rows={3} maxLength={PRIVACY_MESSAGE_MAX} value={form.message} onChange={set('message')} error={errors.message} />
        <Input label={t('mydata.email')} name="contact" type="email" inputMode="email" autoComplete="email" maxLength={200} value={form.contact} onChange={set('contact')} error={errors.contact} />
        {status && <Alert tone={status.sent ? 'success' : 'danger'}>{status.sent ? t('mydata.sent') : errorText(t, status.error)}</Alert>}
        <Button type="submit" icon="send" disabled={sending} className="self-end">
          {sending ? t('checkin.submitting') : t('mydata.send')}
        </Button>
      </form>

      <section>
        <h2 className="mb-2 font-bold text-ink">{t('mydata.list')}</h2>
        {list.loading && !list.data ? (
          <Spinner label={t('common.loading')} className="py-6" />
        ) : list.error && !list.data ? (
          <Alert tone="danger" action={<Button type="button" size="sm" variant="outline" onClick={() => list.reload()}>{t('common.retry')}</Button>}>
            {errorText(t, list.error)}
          </Alert>
        ) : list.data.items.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('mydata.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.data.items.map((item) => (
              <li key={item.reference} className="flex items-start justify-between gap-3 rounded-panel border border-line bg-surface p-3 text-sm">
                <span className="min-w-0">
                  <span className="block font-semibold">{t(`mydata.kind.${item.kind}`)}</span>
                  <span className="block text-xs text-ink-muted">
                    {fmt.day(item.receivedOn)} · {item.status === 'OPEN' ? t('mydata.due', { date: fmt.day(item.dueOn) }) : t('mydata.answered', { date: fmt.day(item.answeredAt) })}
                  </span>
                  <span className="font-mono text-xs text-ink-muted">{item.reference}</span>
                </span>
                <Badge tone={STATUS_TONES[item.status]}>{t(`mydata.status.${item.status}`)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
