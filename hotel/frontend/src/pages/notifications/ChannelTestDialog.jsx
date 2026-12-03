import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { channelTestSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Input } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { notificationKeys } from '../../lib/notifications.js';
import { validateWith } from '../../lib/validate.js';
import { STATUS_TONES } from './notificationTheme.js';

const FORM_ID = 'channel-test-form';

const DELIVERY_HINT_KEYS = Object.freeze({
  EMAIL: 'notifications.test.hintEmail',
  SMS: 'notifications.test.hintSms',
});

/**
 * Kanalın kayıtlı ayarıyla gerçek bir test iletisi gönderir ve sonucu
 * hemen gösterir (sağlayıcının hata metniyle). Test iletisi geçmişte
 * "Kanal testi" olarak görünür.
 *
 * @param {{ channel: 'EMAIL' | 'SMS', onClose: () => void }} props
 */
export function ChannelTestDialog({ channel, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [to, setTo] = useState('');
  const [error, setError] = useState('');

  const mutation = useMutation({
    mutationFn: (values) => apiPost('/notifications/channels/test', values),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: notificationKeys.channels });
      queryClient.invalidateQueries({ queryKey: notificationKeys.histories });
      queryClient.invalidateQueries({ queryKey: notificationKeys.summary });
    },
    onError: (failure) => setError(failure.fields?.to ?? ''),
  });

  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(channelTestSchema, { channel, to });
    if (!result.ok) {
      setError(result.errors.to ?? t('notifications.test.checkRecipient'));
      return;
    }
    setError('');
    mutation.mutate(result.data);
  }

  const result = mutation.data;
  const ok = result && (result.status === 'SENT' || result.status === 'DELIVERED');
  const label = t(`notifications.channel.${channel}`);

  return (
    <Modal
      open
      size="sm"
      title={t('notifications.test.title', { channel: label })}
      onClose={mutation.isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>
            {t('common.close')}
          </Button>
          <Button type="submit" form={FORM_ID} icon="send" disabled={mutation.isPending}>
            {mutation.isPending ? t('notifications.test.sending') : result ? t('common.retry') : t('notifications.test.send')}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="flex flex-col gap-4">
        <p className="text-sm text-ink-muted">
          {channel === 'EMAIL' ? t('notifications.test.introEmail') : t('notifications.test.introSms')}
        </p>
        <Input
          label={channel === 'EMAIL' ? t('notifications.test.recipientEmail') : t('notifications.test.recipientPhone')}
          name="to"
          type={channel === 'EMAIL' ? 'email' : 'tel'}
          placeholder={channel === 'EMAIL' ? t('notifications.test.placeholderEmail') : '0532 000 00 00'}
          value={to}
          error={error}
          onChange={(event) => {
            setTo(event.target.value);
            setError('');
          }}
        />

        <div aria-live="polite">
          {mutation.isError && !error && (
            <Alert tone="danger" title={t('notifications.test.failed')}>
              {mutation.error.message}
            </Alert>
          )}
          {result && (
            <Alert
              tone={ok ? 'success' : 'danger'}
              title={ok ? t('notifications.test.accepted') : t('notifications.test.notSent')}
            >
              <span className="flex flex-col gap-1.5">
                <span>
                  <Badge tone={STATUS_TONES[result.status]}>{t(`notifications.status.${result.status}`)}</Badge>
                </span>
                {ok ? (
                  <span>{DELIVERY_HINT_KEYS[channel] ? t(DELIVERY_HINT_KEYS[channel]) : null}</span>
                ) : (
                  <span>{result.error ?? t('notifications.test.noProviderError')}</span>
                )}
              </span>
            </Alert>
          )}
        </div>
      </form>
    </Modal>
  );
}
