import { useState } from 'react';
import { MAX_REQUEST_NOTE_LENGTH } from '@hotelos/hotel-contracts';
import { Alert, Button, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';

/** Hızlı seçenek anahtarları; seçilen metin (etkin dilde) not olarak kaydedilir. */
const CANCEL_REASONS = Object.freeze(['guestChangedMind', 'duplicate', 'wrongRoom', 'guestLeft'].map((id) => `requests.status.cancelReason.${id}`));
const DONE_NOTES = Object.freeze(['leftInRoom', 'handedToGuest', 'fixedByTech', 'guestCalled'].map((id) => `requests.status.doneNote.${id}`));

const COPY = Object.freeze({
  DONE: { confirm: 'requests.common.complete', icon: 'check', chips: DONE_NOTES },
  CANCELLED: { confirm: 'requests.common.cancelRequest', icon: 'close', chips: CANCEL_REASONS },
});

/**
 * Tamamlama ve iptal için not penceresi.
 *
 * İptal sebebi zorunlu (sözleşme de ister): "neden yapılmadı" sorusu şikâyet
 * incelemesinde ilk sorulan şey. Tamamlama notu isteğe bağlı ama gece
 * vardiyasının "ne yapıldı" sorusunu cevaplar.
 *
 * @param {{
 *   request: { title: string, room: { number: string } | null },
 *   status: 'DONE' | 'CANCELLED',
 *   isPending: boolean,
 *   onConfirm: (note: string) => void,
 *   onClose: () => void,
 * }} props
 */
export function RequestStatusDialog({ request, status, isPending, onConfirm, onClose }) {
  const t = useT();
  const copy = COPY[status];
  const chips = copy.chips.map((key) => ({ value: t(key), label: t(key) }));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const submit = (event) => {
    event.preventDefault();
    if (status === 'CANCELLED' && !note.trim()) {
      setError(t('requests.status.reasonRequired'));
      return;
    }
    onConfirm(note);
  };

  return (
    <Modal
      open
      size="sm"
      title={t(`requests.status.${status}.title`)}
      onClose={isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            {t('requests.common.cancel')}
          </Button>
          <Button
            type="submit"
            form="request-status-form"
            variant={status === 'CANCELLED' ? 'danger' : 'primary'}
            icon={copy.icon}
            disabled={isPending}
          >
            {isPending ? t('requests.status.processing') : t(copy.confirm)}
          </Button>
        </>
      }
    >
      <form id="request-status-form" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-ink-soft">
          <span className="font-bold text-ink">{request.title}</span>
          {request.room ? ` · ${t('requests.common.roomNumber', { number: request.room.number })}` : ''}
        </p>
        <Textarea
          label={t(`requests.status.${status}.label`)}
          name="statusNote"
          rows={3}
          value={note}
          maxLength={MAX_REQUEST_NOTE_LENGTH}
          placeholder={t(`requests.status.${status}.placeholder`)}
          error={error}
          onChange={(event) => {
            setNote(event.target.value);
            setError('');
          }}
        />
        <ChoiceChips
          label={t('requests.status.quickOptions')}
          options={chips}
          value={note}
          onChange={(value) => {
            setNote(value);
            setError('');
          }}
          disabled={isPending}
        />
        {status === 'CANCELLED' && (
          <Alert tone="info">{t('requests.status.cancelInfo')}</Alert>
        )}
      </form>
    </Modal>
  );
}
