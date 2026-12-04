import { useState } from 'react';
import { sendQuoteSchema } from '@hotelos/hotel-contracts';
import { Button, Input } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { validateWith } from '../../lib/validate.js';

/** Gönderim seçeneği (radyo kartı). */
function SendOption({ checked, onChange, label, hint }) {
  return (
    <label className={`flex cursor-pointer items-start gap-2 rounded-item border p-2.5 ${checked ? 'border-ink' : 'border-line'}`}>
      <input type="radio" name="quote-send-mode" className="mt-1" checked={checked} onChange={onChange} />
      <span className="flex flex-col">
        <span className="text-sm font-semibold text-ink">{label}</span>
        <span className="text-xs text-ink-muted">{hint}</span>
      </span>
    </label>
  );
}

/**
 * Teklifi gönder: e-postayla (PDF ekli, bildirim kanalından) ya da yalnız "gönderildi" işaretle (PDF elle iletildi).
 * Fırsatın e-postası varsa e-posta seçili gelir.
 * @param {{ open: boolean, quote: { code: string, updatedAt: string }, leadEmail: string | null, isPending: boolean, onSend: (body: object) => void, onClose: () => void }} props
 */
export function SendQuoteDialog({ open, quote, leadEmail, isPending, onSend, onClose }) {
  const t = useT();
  const [mode, setMode] = useState(leadEmail ? 'EMAIL' : 'MARK');
  const [emailTo, setEmailTo] = useState(leadEmail ?? '');
  const [error, setError] = useState(null);

  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: quote.updatedAt, emailTo: mode === 'EMAIL' ? emailTo : null };
    const result = validateWith(sendQuoteSchema, body);
    if (mode === 'EMAIL' && !emailTo.trim()) return setError(t('agencies.sales.quoteRow.emailRequired'));
    if (!result.ok) return setError(result.errors.emailTo ?? Object.values(result.errors)[0]);
    setError(null);
    onSend(body);
  }

  return (
    <Modal
      open={open}
      title={t('agencies.sales.quoteRow.sendDialogTitle', { code: quote.code })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="quote-send-form" icon={mode === 'EMAIL' ? 'send' : 'check'} disabled={isPending}>
            {mode === 'EMAIL' ? t('agencies.sales.quoteRow.sendEmail') : t('agencies.sales.quoteRow.sendConfirm')}
          </Button>
        </>
      }
    >
      <form id="quote-send-form" onSubmit={submit} className="flex flex-col gap-3">
        <SendOption checked={mode === 'EMAIL'} onChange={() => setMode('EMAIL')} label={t('agencies.sales.quoteRow.modeEmail')} hint={t('agencies.sales.quoteRow.modeEmailHint')} />
        {mode === 'EMAIL' && (
          <Input
            label={t('agencies.sales.quoteRow.emailTo')}
            type="email"
            name="emailTo"
            value={emailTo}
            onChange={(event) => {
              setEmailTo(event.target.value);
              setError(null);
            }}
            error={error}
          />
        )}
        <SendOption checked={mode === 'MARK'} onChange={() => setMode('MARK')} label={t('agencies.sales.quoteRow.modeMark')} hint={t('agencies.sales.quoteRow.sendMessage')} />
      </form>
    </Modal>
  );
}
