import { useState } from 'react';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { groupsFromPaste, roomCountOf } from '../../lib/setupForm.js';

const EMPTY_TYPE = Object.freeze({ code: '', name: '', capacityAdults: 2, capacityChildren: 0, basePrice: '' });

/**
 * Adım 3: oda tipleri ve odalar. Oda grubu = bir oda tipine bağlı numara aralığı; toplam oda sayısı canlı hesaplanır.
 * Yurt / marinada (`ownRooms`: tesis türü) yalnız tipler girilir; yataklar ve bağlama yerleri kurulumdan sonra kendi
 * ekranında açılır.
 *
 * @param {{ value: { roomTypes: any[], groups: any[] }, ownRooms?: string | null, errors: Record<string, string>, disabled: boolean, onChange: (next: { roomTypes: any[], groups: any[] }) => void }} props
 */
export function SetupRoomsStep({ value, ownRooms = null, errors, disabled, onChange }) {
  const t = useT();
  const { roomTypes, groups } = value;
  const [pasted, setPasted] = useState('');
  const [pasteNote, setPasteNote] = useState(null);
  const total = roomCountOf(groups);
  const setType = (index, key, next) => onChange({ ...value, roomTypes: roomTypes.map((type, at) => (at === index ? { ...type, [key]: next } : type)) });
  const setGroup = (index, key, next) => onChange({ ...value, groups: groups.map((group, at) => (at === index ? { ...group, [key]: next } : group)) });
  const typeOptions = roomTypes.filter((type) => type.code.trim()).map((type) => ({ value: type.code.trim().toUpperCase(), label: `${type.code.trim().toUpperCase()} — ${type.name}` }));
  const applyPaste = () => {
    const result = groupsFromPaste(pasted, typeOptions.map((option) => option.value));
    if (result.error) {
      setPasteNote({ tone: 'danger', text: result.error });
      return;
    }
    onChange({ ...value, groups: result.groups });
    setPasteNote({ tone: 'success', text: t('setup.rooms.pasteApplied', { count: result.count }) });
    setPasted('');
  };

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3" aria-labelledby="setup-room-types">
        <h3 id="setup-room-types" className="text-sm font-semibold text-ink">{t('setup.rooms.typesTitle')}</h3>
        <p className="text-xs text-ink-muted">{t('setup.rooms.typesHint')}</p>
        {roomTypes.map((type, index) => (
          <div key={index} className="grid items-end gap-3 rounded-card border border-black/10 p-3 sm:grid-cols-[6rem_1fr_5rem_5rem_7rem_auto]">
            <Input label={t('setup.rooms.code')} value={type.code} onChange={(event) => setType(index, 'code', event.target.value.toUpperCase())} error={errors[`roomTypes.${index}.code`]} maxLength={20} disabled={disabled} />
            <Input label={t('setup.rooms.name')} value={type.name} onChange={(event) => setType(index, 'name', event.target.value)} error={errors[`roomTypes.${index}.name`]} maxLength={200} disabled={disabled} />
            <Input label={t('setup.rooms.adults')} type="number" min={1} max={20} value={type.capacityAdults} onChange={(event) => setType(index, 'capacityAdults', event.target.value)} error={errors[`roomTypes.${index}.capacityAdults`]} disabled={disabled} />
            <Input label={t('setup.rooms.children')} type="number" min={0} max={20} value={type.capacityChildren} onChange={(event) => setType(index, 'capacityChildren', event.target.value)} error={errors[`roomTypes.${index}.capacityChildren`]} disabled={disabled} />
            <Input label={t('setup.rooms.price')} inputMode="decimal" value={type.basePrice} onChange={(event) => setType(index, 'basePrice', event.target.value)} error={errors[`roomTypes.${index}.basePrice`]} disabled={disabled} />
            <Button variant="outline" size="sm" icon="trash" aria-label={t('setup.rooms.removeType')} disabled={disabled || roomTypes.length <= 1} onClick={() => onChange({ roomTypes: roomTypes.filter((_, at) => at !== index), groups: groups.filter((group) => group.roomTypeCode !== type.code.trim().toUpperCase()) })} />
          </div>
        ))}
        {errors.roomTypes && <p className="text-sm text-danger-ink">{errors.roomTypes}</p>}
        <div><Button variant="outline" size="sm" icon="plus" disabled={disabled} onClick={() => onChange({ ...value, roomTypes: [...roomTypes, { ...EMPTY_TYPE }] })}>{t('setup.rooms.addType')}</Button></div>
      </section>

      {ownRooms && <Alert tone="info" title={t('setup.rooms.ownScreenTitle')}>{t(`setup.rooms.ownScreen.${ownRooms}`)}</Alert>}
      {!ownRooms && (
        <>
          <section className="flex flex-col gap-3" aria-labelledby="setup-room-groups">
            <h3 id="setup-room-groups" className="text-sm font-semibold text-ink">{t('setup.rooms.groupsTitle')}</h3>
            <p className="text-xs text-ink-muted">{t('setup.rooms.groupsHint')}</p>
            {typeOptions.length === 0 && <Alert tone="warning">{t('setup.rooms.noTypes')}</Alert>}
            {groups.map((group, index) => (
              <div key={index} className="grid items-end gap-3 rounded-card border border-black/10 p-3 sm:grid-cols-[1fr_1.5fr_8rem_auto]">
                <Select label={t('setup.rooms.groupType')} value={group.roomTypeCode} options={typeOptions} onChange={(event) => setGroup(index, 'roomTypeCode', event.target.value)} error={errors[`groups.${index}.roomTypeCode`]} disabled={disabled} />
                <Input label={t('setup.rooms.groupRange')} value={group.range} placeholder={t('setup.rooms.rangePlaceholder')} onChange={(event) => setGroup(index, 'range', event.target.value)} error={errors[`groups.${index}.range`]} disabled={disabled} />
                <Input label={t('setup.rooms.groupFloor')} type="number" value={group.floor} onChange={(event) => setGroup(index, 'floor', event.target.value)} error={errors[`groups.${index}.floor`]} disabled={disabled} />
                <Button variant="outline" size="sm" icon="trash" aria-label={t('setup.rooms.removeGroup')} disabled={disabled} onClick={() => onChange({ ...value, groups: groups.filter((_, at) => at !== index) })} />
              </div>
            ))}
            {errors.groups && <p className="text-sm text-danger-ink">{errors.groups}</p>}
            <div className="flex flex-wrap items-center gap-4">
              <Button variant="outline" size="sm" icon="plus" disabled={disabled || typeOptions.length === 0} onClick={() => onChange({ ...value, groups: [...groups, { roomTypeCode: typeOptions[0].value, range: '', floor: '' }] })}>{t('setup.rooms.addGroup')}</Button>
              {total.error ? <span className="text-sm text-danger-ink">{total.error}</span> : <span className="text-sm font-semibold text-ink">{t('setup.rooms.total', { count: total.count })}</span>}
            </div>
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="setup-room-paste">
            <h3 id="setup-room-paste" className="text-sm font-semibold text-ink">{t('setup.rooms.pasteTitle')}</h3>
            <p className="text-xs text-ink-muted">{t('setup.rooms.pasteHint')}</p>
            <Textarea label={t('setup.rooms.pasteTitle')} rows={5} value={pasted} placeholder={t('setup.rooms.pastePlaceholder')} onChange={(event) => setPasted(event.target.value)} disabled={disabled || typeOptions.length === 0} />
            {pasteNote && <Alert tone={pasteNote.tone}>{pasteNote.text}</Alert>}
            <div><Button variant="outline" size="sm" disabled={disabled || pasted.trim() === ''} onClick={applyPaste}>{t('setup.rooms.pasteButton')}</Button></div>
          </section>
        </>
      )}
    </div>
  );
}
