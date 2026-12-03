import { Button } from '@hotelos/ui';
import { SearchPicker } from '../../components/SearchPicker.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { clinicKeys } from '../../lib/clinic.js';

/** Hasta arama sorgusu (ad, soyad, dosya no, telefon, e-posta). @param {string} search */
const patientQuery = (search) => ({
  queryKey: clinicKeys.patients({ search, picker: true }),
  queryFn: () => api(withQuery('/clinic/patients', { search: search || undefined, pageSize: 20 })),
});

/**
 * Hasta seçimi (klinik formları): seçiliyse kart, değilse arama.
 * @param {{ value: { id: string, name: string, fileNo: string } | null, onChange: (value: any) => void, error?: string, disabled?: boolean }} props
 */
export function PatientField({ value, onChange, error, disabled = false }) {
  const t = useT();
  if (value) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-ink">{t('clinic.common.patient')}</span>
        <div className="flex items-center justify-between gap-3 rounded-item border border-line-strong bg-surface px-3 py-2">
          <span className="min-w-0">
            <span className="block truncate font-semibold text-ink">{value.name}</span>
            <span className="block text-xs text-ink-muted">{value.fileNo}</span>
          </span>
          {!disabled && <Button type="button" size="sm" variant="ghost" icon="close" onClick={() => onChange(null)}>{t('clinic.patientField.change')}</Button>}
        </div>
        {error && <p className="text-xs font-semibold text-sec-strong">{error}</p>}
      </div>
    );
  }
  return (
    <SearchPicker
      label={t('clinic.common.patient')}
      placeholder={t('clinic.patientField.placeholder')}
      queryOf={patientQuery}
      itemsOf={(data) => data?.items ?? []}
      renderItem={(item) => (
        <span className="min-w-0">
          <span className="block truncate font-semibold">{item.name}</span>
          <span className="block text-xs text-ink-muted">{item.fileNo} · {item.phone ?? item.email ?? t('clinic.patientField.noContact')}</span>
        </span>
      )}
      onPick={(item) => onChange({ id: item.id, name: item.name, fileNo: item.fileNo })}
      emptyText={t('clinic.patientField.empty')}
      disabled={disabled}
      error={error}
    />
  );
}
