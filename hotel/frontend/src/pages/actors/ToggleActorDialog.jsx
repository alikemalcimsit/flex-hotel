import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MAX_ACTOR_NOTE_LENGTH, actorToggleSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { actorKeys, taskKeys } from '../../lib/actors.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Aktörü açma / kapama isteği. Sunucu güncel detayı döndürür; liste ve detay
 * aynı anda tazelenir. Açık/kapalı açıkça gönderilir (anahtar değil): iki
 * yönetici aynı anda "kapat" derse sonuç yine kapalıdır.
 */
export function useActorToggle() {
  const t = useT();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name, enabled, note }) => apiPost(`/actors/${encodeURIComponent(name)}/${enabled ? 'enable' : 'disable'}`, note ? { note } : {}),
    onSuccess: (detail, { enabled }) => {
      queryClient.setQueryData(actorKeys.detail(detail.name), detail);
      queryClient.invalidateQueries({ queryKey: actorKeys.list });
      queryClient.invalidateQueries({ queryKey: taskKeys.all });
      toastSuccess(t(enabled ? 'actors.toggle.enabled' : 'actors.toggle.disabled', { actor: detail.title }));
    },
    onError: (error) => toastError(error.message),
  });
}

/**
 * Kapatma onayı: yöneticiye neyin duracağını söyler ve gerekçe ister
 * (isteğe bağlı; aktörün kartında ve denetim izinde görünür).
 *
 * @param {{
 *   actor: { name: string, title: string, type: string, fallbackModule: string, registered: boolean },
 *   downstream?: Array<{ name: string, title: string }> | null,
 *   onClose: () => void,
 * }} props
 */
export function DisableActorDialog({ actor, downstream = null, onClose }) {
  const t = useT();
  const toggle = useActorToggle();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const busy = toggle.isPending;

  function submit(event) {
    event.preventDefault();
    const result = validateWith(actorToggleSchema, { note });
    if (!result.ok) {
      setError(result.errors.note ?? t('actors.toggle.noteInvalid'));
      return;
    }
    setError('');
    toggle.mutate({ name: actor.name, enabled: false, note: result.data.note }, { onSuccess: onClose });
  }

  return (
    <Modal
      open
      size="md"
      title={t('actors.toggle.title', { actor: actor.title })}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="disable-actor-form" variant="danger" icon="close" disabled={busy}>
            {busy ? t('actors.toggle.closing') : t('actors.toggle.close')}
          </Button>
        </>
      }
    >
      <form id="disable-actor-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Alert tone="warning" title={t('actors.toggle.whatHappens')}>
          <ul className="list-inside list-disc space-y-1">
            <li>
              {t('actors.toggle.fallbackBefore')} <strong>“{actor.fallbackModule}”</strong> {t('actors.toggle.fallbackAfter')}
            </li>
            {actor.type === 'agent' && <li>{t('actors.toggle.agent')}</li>}
            {downstream && downstream.length > 0 && (
              <li>{t('actors.toggle.downstream', { actors: downstream.map((other) => other.title).join(', ') })}</li>
            )}
            <li>{t('actors.toggle.approved')}</li>
          </ul>
        </Alert>
        {!actor.registered && <p className="text-sm text-ink-soft">{t('actors.toggle.notRegistered')}</p>}
        <Textarea
          label={t('actors.toggle.note')}
          name="actor-note"
          rows={3}
          maxLength={MAX_ACTOR_NOTE_LENGTH}
          placeholder={t('actors.toggle.notePlaceholder')}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          error={error || undefined}
          disabled={busy}
        />
        <p className="text-right text-xs text-ink-muted">
          {note.length}/{MAX_ACTOR_NOTE_LENGTH}
        </p>
      </form>
    </Modal>
  );
}
