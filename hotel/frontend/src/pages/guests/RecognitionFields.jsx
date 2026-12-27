import { MAX_GUEST_MEMBERSHIPS, MAX_MEMBERSHIP_NUMBER_LENGTH, MAX_MEMBERSHIP_PROGRAM_LENGTH, VIP_LEVELS } from '@hotelos/hotel-contracts';
import { Button, Input, Select } from '@hotelos/ui';
import { useI18n, useT } from '../../i18n/index.jsx';
import { countryOptions, languageOptions } from '../../lib/countryNames.js';
import { vipLabel } from '../../lib/stayProfile.js';

/**
 * Misafiri tanıma alanları (paket A): geldiği ülke, konuştuğu dil, kalıcı VIP seviyesi, başka programlardaki üyelikler.
 * Yeni rezervasyondaki kısa misafir formu ve misafir kartı aynı alanları kullanır.
 */

/** @param {any} [guest] kayıtlı kart */
export const recognitionForm = (guest) => ({
  residenceCountry: guest?.residenceCountry ?? '',
  language: guest?.language ?? '',
  vipLevel: guest?.vipLevel ? String(guest.vipLevel) : '',
  memberships: (guest?.memberships ?? []).map(({ program, number }) => ({ program, number })),
});

/** Tamamen boş bırakılan üyelik satırı yok sayılır. @param {ReturnType<typeof recognitionForm>} form */
export const recognitionBody = (form) => ({
  residenceCountry: form.residenceCountry || null,
  language: form.language || null,
  vipLevel: form.vipLevel || null,
  memberships: form.memberships.filter((entry) => entry.program.trim() || entry.number.trim()),
});

/**
 * @param {{ value: ReturnType<typeof recognitionForm>, onChange: (next: any) => void, errors?: Record<string, string>, prefix: string, disabled?: boolean, showVip?: boolean }} props
 *   `errors` anahtarları `${prefix}.language` biçiminde
 */
export function RecognitionFields({ value, onChange, errors = {}, prefix, disabled = false, showVip = true }) {
  const t = useT();
  const { locale } = useI18n();
  const set = (field) => (event) => onChange({ ...value, [field]: event.target.value });
  const error = (field) => errors[`${prefix}.${field}`];
  const choose = { value: '', label: t('stay.guest.choose') };
  const setMembership = (index, field) => (event) =>
    onChange({ ...value, memberships: value.memberships.map((entry, at) => (at === index ? { ...entry, [field]: event.target.value } : entry)) });
  // Hata yolu gönderilen listenin sırasıyla gelir; boş satırlar gönderilmediği için sıra ona göre bulunur.
  const sentIndex = (index) => value.memberships.slice(0, index).filter((entry) => entry.program.trim() || entry.number.trim()).length;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select label={t('stay.guest.residence')} name={`${prefix}.residenceCountry`} value={value.residenceCountry} onChange={set('residenceCountry')} options={[choose, ...countryOptions(locale)]} error={error('residenceCountry')} disabled={disabled} />
        <Select label={t('stay.guest.language')} name={`${prefix}.language`} value={value.language} onChange={set('language')} options={[choose, ...languageOptions(locale)]} error={error('language')} disabled={disabled} />
        {showVip && (
          <Select
            label={t('stay.guest.vip')}
            name={`${prefix}.vipLevel`}
            value={value.vipLevel}
            onChange={set('vipLevel')}
            options={[{ value: '', label: t('stay.form.vipNone') }, ...VIP_LEVELS.map((level) => ({ value: String(level), label: vipLabel(level) }))]}
            error={error('vipLevel')}
            disabled={disabled}
          />
        )}
      </div>
      {showVip && <p className="-mt-1 text-xs text-ink-muted">{t('stay.guest.vipHint')}</p>}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('stay.guest.memberships')}</legend>
        {value.memberships.map((entry, index) => {
          const at = `memberships.${sentIndex(index)}`;
          const filled = entry.program.trim() || entry.number.trim();
          return (
            <div key={index} className="flex items-start gap-2">
              <Input className="min-w-0 flex-[3]" aria-label={t('stay.guest.program')} placeholder={t('stay.guest.programPlaceholder')} value={entry.program} onChange={setMembership(index, 'program')} error={filled ? error(`${at}.program`) : undefined} maxLength={MAX_MEMBERSHIP_PROGRAM_LENGTH} disabled={disabled} autoComplete="off" />
              <Input className="min-w-0 flex-[2]" aria-label={t('stay.guest.number')} placeholder={t('stay.guest.number')} value={entry.number} onChange={setMembership(index, 'number')} error={filled ? error(`${at}.number`) : undefined} maxLength={MAX_MEMBERSHIP_NUMBER_LENGTH} disabled={disabled} autoComplete="off" />
              <Button type="button" variant="ghost" size="sm" icon="trash" className="mt-1" aria-label={t('stay.guest.removeMembership', { index: index + 1 })} disabled={disabled} onClick={() => onChange({ ...value, memberships: value.memberships.filter((_, position) => position !== index) })} />
            </div>
          );
        })}
        {error('memberships') && <p className="text-xs font-semibold text-sec-strong">{error('memberships')}</p>}
        {value.memberships.length < MAX_GUEST_MEMBERSHIPS && (
          <div>
            <Button type="button" variant="outline" size="sm" icon="plus" disabled={disabled} onClick={() => onChange({ ...value, memberships: [...value.memberships, { program: '', number: '' }] })}>
              {t('stay.guest.addMembership')}
            </Button>
          </div>
        )}
        <p className="text-xs text-ink-muted">{t('stay.guest.membershipsHint')}</p>
      </fieldset>
    </div>
  );
}
