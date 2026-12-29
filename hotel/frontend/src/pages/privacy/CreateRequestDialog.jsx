import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PRIVACY_MESSAGE_MAX, PRIVACY_REQUEST_KINDS, PRIVACY_REQUEST_MANUAL_CHANNELS, privacyRequestCreateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { privacyKeys } from '../../lib/privacy.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { GuestPicker, guestContact } from './GuestPicker.jsx';

/**
 * E-posta, dilekçe, KEP ya da elden gelen başvuruyu kaydeder. Kart seçilince boş ad karttan dolar; adres
 * bilerek boş kalır: karttaki adres yazılırsa başka yerden gelen istek de "adres aynı" diye doğrulanmış görünür.
 * @param {{ initialGuest: { id: string, name: string, phone: string | null, email: string | null } | null, onClose: () => void, onCreated: (id: string) => void }} props
 */
export function CreateRequestDialog({ initialGuest, onClose, onCreated }) {
  const t = useT();
  const formId = useId();
  const queryClient = useQueryClient();
  const { today } = useHotelToday();
  const [guest, setGuest] = useState(initialGuest);
  const [form, setForm] = useState(() => ({ kind: '', channel: '', name: initialGuest?.name ?? '', contact: '', receivedOn: today, message: '' }));
  const [errors, setErrors] = useState({});

  const save = useMutation({
    mutationFn: (values) => apiPost('/privacy/requests', values),
    onSuccess: ({ request }) => {
      queryClient.invalidateQueries({ queryKey: privacyKeys.all });
      toastSuccess(t('privacy.create.saved'));
      onCreated(request.id);
    },
    onError: (error) => {
      if (Object.keys(error.fields ?? {}).length > 0) setErrors(error.fields);
      else toastError(error.message);
    },
  });

  const setField = (key) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const pickGuest = (picked) => {
    setGuest(picked);
    setForm((current) => ({ ...current, name: current.name || picked.name }));
  };
  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(privacyRequestCreateSchema, { ...form, kind: form.kind || undefined, channel: form.channel || undefined, guestId: guest?.id ?? null });
    setErrors(result.ok ? {} : result.errors);
    if (result.ok) save.mutate(result.data);
  }
  const byEmail = form.channel === 'EMAIL';
  const options = (values, prefix) => [{ value: '', label: t('privacy.create.choose') }, ...values.map((value) => ({ value, label: t(`${prefix}${value}`) }))];

  return (
    <Modal
      open
      size="lg"
      title={t('privacy.create.title')}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} icon="check" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('privacy.create.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Select label={t('privacy.create.kind')} name="kind" value={form.kind} onChange={setField('kind')} error={errors.kind} options={options(PRIVACY_REQUEST_KINDS, 'privacy.kind.')} />
          <Select label={t('privacy.create.channel')} name="channel" value={form.channel} onChange={setField('channel')} error={errors.channel} options={options(PRIVACY_REQUEST_MANUAL_CHANNELS, 'privacy.channel.')} />
        </div>
        <Alert tone="info">{t('privacy.create.phoneNote')}</Alert>
        {guest ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface-muted px-4 py-3">
            <span className="min-w-0">
              <span className="block text-sm font-bold text-ink">{guest.name}</span>
              <span className="block truncate text-xs text-ink-muted">{guestContact(guest) || t('privacy.guest.noContact')}</span>
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => setGuest(null)}>
              {t('privacy.step.guestChange')}
            </Button>
          </div>
        ) : (
          <GuestPicker label={t('privacy.create.guest')} onPick={pickGuest} />
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          <Input label={t('privacy.create.name')} name="name" autoComplete="off" value={form.name} onChange={setField('name')} error={errors.name} />
          <Input label={t('privacy.create.receivedOn')} name="receivedOn" type="date" max={today} value={form.receivedOn} onChange={setField('receivedOn')} error={errors.receivedOn} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Input
            label={t(byEmail ? 'privacy.create.contactEmail' : 'privacy.create.contact')}
            name="contact"
            autoComplete="off"
            placeholder={byEmail ? undefined : t('privacy.create.contactPlaceholder')}
            value={form.contact}
            onChange={setField('contact')}
            error={errors.contact}
          />
          {byEmail && <p className="text-xs text-ink-muted">{t('privacy.create.contactEmailHint')}</p>}
        </div>
        <Textarea label={t('privacy.create.message')} name="message" rows={4} maxLength={PRIVACY_MESSAGE_MAX} value={form.message} onChange={setField('message')} error={errors.message} />
      </form>
    </Modal>
  );
}
