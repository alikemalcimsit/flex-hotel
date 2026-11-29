import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MARINA_BOAT_TYPES, MARINA_BOAT_TYPE_LABELS, marinaBoatCreateSchema, marinaBoatUpdateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { apiPost, apiPut } from '../../lib/api.js';
import { COUNTRY_OPTIONS } from '../../lib/front-desk.js';
import { marinaKeys } from '../../lib/marina.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const TYPE_OPTIONS = MARINA_BOAT_TYPES.map((value) => ({ value, label: MARINA_BOAT_TYPE_LABELS[value] }));
const FLAG_OPTIONS = [{ value: '', label: 'Seçin' }, ...COUNTRY_OPTIONS];

/** Kartın düzenlenen alanları (sahip hariç). */
/** "3.80" → "3,80" (formda ondalık virgül). */
const comma = (value) => (value === null || value === undefined ? '' : String(value).replace('.', ','));
const fieldsOf = (boat) => ({
  name: boat?.name ?? '',
  type: boat?.type ?? 'SAILBOAT',
  length: comma(boat?.length),
  beam: comma(boat?.beam),
  draft: comma(boat?.draft),
  flag: boat?.flag ?? 'TR',
  registrationNo: boat?.registrationNo ?? '',
  homePort: boat?.homePort ?? '',
  captainName: boat?.captainName ?? '',
  captainPhone: boat?.captainPhone ?? '',
  insuranceCompany: boat?.insuranceCompany ?? '',
  insurancePolicyNo: boat?.insurancePolicyNo ?? '',
  insuranceExpiresOn: boat?.insuranceExpiresOn ?? '',
  notes: boat?.notes ?? '',
});

/**
 * Tekne kartı (modül 67): yeni (sahip = misafir kartı; aynı telefon / e-postada başka adlı kart varsa "aynı kişi /
 * farklı kişi" seçimi) ya da düzenleme (sahip değişmez). Ölçüler metre, virgül kabul edilir.
 *
 * @param {{ boat?: any | null, onClose: () => void, onSaved?: (boat: any) => void }} props
 */
export function BoatFormDialog({ boat = null, onClose, onSaved }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(fieldsOf(boat));
  const [owner, setOwner] = useState({ firstName: '', lastName: '', phone: '', email: '', nationality: 'TR' });
  const [errors, setErrors] = useState({});
  const [candidates, setCandidates] = useState(null);

  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const setOwnerField = (key, value) => {
    setOwner((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [`owner.${key}`]: undefined, ownerGuestId: undefined }));
  };

  const save = useMutation({
    mutationFn: (body) => (boat ? apiPut(`/marina/boats/${boat.id}`, body) : apiPost('/marina/boats', body)),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      toastSuccess(boat ? `${saved.name} kaydedildi` : `${saved.name} için tekne kartı açıldı`);
      onSaved?.(saved);
      onClose();
    },
    onError: (error) => {
      if (error.code === 'GUEST_MATCH') {
        setCandidates(error.details?.candidates ?? []);
        return;
      }
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event, extra = {}) {
    event?.preventDefault();
    const card = { ...form, insuranceExpiresOn: form.insuranceExpiresOn || null };
    const body = boat ? { ...card, expectedUpdatedAt: boat.updatedAt } : { ...card, owner, ...extra };
    if (extra.ownerGuestId) delete body.owner;
    const checked = validateWith(boat ? marinaBoatUpdateSchema : marinaBoatCreateSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(body);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={boat ? `${boat.name} — tekne kartı` : 'Yeni tekne'}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" form="marina-boat-form" icon="check" disabled={save.isPending}>
            {save.isPending ? 'Kaydediliyor…' : boat ? 'Kaydet' : 'Tekne kartını aç'}
          </Button>
        </div>
      }
    >
      {candidates && (
        <Alert tone="warning" title="Bu telefon / e-posta başka bir misafir kartında var" className="mb-5">
          <p className="mb-3">Aynı kişiyse o kartı sahip seçin (konaklama ve folyo geçmişi birleşik kalır); farklı kişiyse yeni kart açın.</p>
          <div className="flex flex-col gap-2">
            {candidates.map((candidate) => (
              <div key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 py-2">
                <span className="text-sm">
                  <span className="font-semibold">{candidate.firstName} {candidate.lastName}</span>
                  <span className="ml-2 text-ink-muted">{candidate.phone ?? candidate.email}</span>
                </span>
                <Button size="sm" variant="outline" onClick={() => submit(null, { ownerGuestId: candidate.id })}>Aynı kişi, bu kartı kullan</Button>
              </div>
            ))}
            <div>
              <Button size="sm" variant="secondary" onClick={() => submit(null, { forceNewGuest: true })}>Farklı kişi, yeni kart aç</Button>
            </div>
          </div>
        </Alert>
      )}
      <form id="marina-boat-form" onSubmit={submit} noValidate className="flex flex-col gap-6">
        {!boat && (
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-bold text-ink">Sahip</legend>
            <Input label="Ad" value={owner.firstName} onChange={(event) => setOwnerField('firstName', event.target.value)} error={errors['owner.firstName'] ?? errors.ownerGuestId} required />
            <Input label="Soyad" value={owner.lastName} onChange={(event) => setOwnerField('lastName', event.target.value)} error={errors['owner.lastName']} required />
            <Input label="Telefon" type="tel" value={owner.phone} onChange={(event) => setOwnerField('phone', event.target.value)} error={errors['owner.phone']} placeholder="+90 5xx xxx xx xx" />
            <Input label="E-posta" type="email" value={owner.email} onChange={(event) => setOwnerField('email', event.target.value)} error={errors['owner.email']} />
            <Select label="Uyruk" value={owner.nationality} onChange={(event) => setOwnerField('nationality', event.target.value)} options={[{ value: '', label: 'Belirtilmedi' }, ...COUNTRY_OPTIONS]} error={errors['owner.nationality']} />
            <p className="self-end text-xs text-ink-muted">Sahibin kimliği girişte (bağlanırken) ön büroda alınır.</p>
          </fieldset>
        )}

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-bold text-ink">Tekne</legend>
          <Input label="Tekne adı" value={form.name} onChange={(event) => set('name', event.target.value)} error={errors.name} required />
          <Select label="Tür" value={form.type} onChange={(event) => set('type', event.target.value)} options={TYPE_OPTIONS} error={errors.type} />
          <Input label="Boy (LOA, m)" inputMode="decimal" value={form.length} onChange={(event) => set('length', event.target.value)} error={errors.length} placeholder="12,4" required />
          <Input label="En (m)" inputMode="decimal" value={form.beam} onChange={(event) => set('beam', event.target.value)} error={errors.beam} placeholder="3,9" required />
          <Input label="Su çekimi (m)" inputMode="decimal" value={form.draft} onChange={(event) => set('draft', event.target.value)} error={errors.draft} placeholder="1,9" />
          <Select label="Bayrak" value={form.flag} onChange={(event) => set('flag', event.target.value)} options={FLAG_OPTIONS} error={errors.flag} required />
          <Input label="Ruhsat / sicil no" value={form.registrationNo} onChange={(event) => set('registrationNo', event.target.value)} error={errors.registrationNo} />
          <Input label="Bağlama limanı" value={form.homePort} onChange={(event) => set('homePort', event.target.value)} error={errors.homePort} placeholder="Bodrum" />
          <Input label="Kaptan" value={form.captainName} onChange={(event) => set('captainName', event.target.value)} error={errors.captainName} />
          <Input label="Kaptan telefonu" type="tel" value={form.captainPhone} onChange={(event) => set('captainPhone', event.target.value)} error={errors.captainPhone} />
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-3 text-sm font-bold text-ink">Sigorta</legend>
          <Input label="Şirket" value={form.insuranceCompany} onChange={(event) => set('insuranceCompany', event.target.value)} error={errors.insuranceCompany} />
          <Input label="Poliçe no" value={form.insurancePolicyNo} onChange={(event) => set('insurancePolicyNo', event.target.value)} error={errors.insurancePolicyNo} />
          <Input label="Bitiş günü" type="date" value={form.insuranceExpiresOn} onChange={(event) => set('insuranceExpiresOn', event.target.value)} error={errors.insuranceExpiresOn} />
        </fieldset>

        <Textarea label="Not" value={form.notes} onChange={(event) => set('notes', event.target.value)} error={errors.notes} rows={2} />
      </form>
    </Modal>
  );
}
