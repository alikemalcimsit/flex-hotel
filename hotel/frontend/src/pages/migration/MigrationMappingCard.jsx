import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MIGRATION_NEW_AGENCY, newAgencyCard } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Select, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { migrationKeys } from '../../lib/migration.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Hedef seçeneği: oda tipi / acente "KOD — Ad", pansiyon kodu. @param {{ id: string, code?: string | null, name: string }} target */
const targetLabel = (target) => (target.code && target.code !== target.name ? `${target.code} — ${target.name}` : target.name);

/**
 * Kod eşleştirme (modül 69): dosyadaki oda tipi / pansiyon / acente kodları → bizdeki kayıt. Kayıtlı olmayan satır
 * öneriyle gelir ("öneri" rozeti); kaydedince prova yeniden gerekir. Bizde olmayan acente için "yeni acente aç": aktarım
 * kartı açar (kod kaynaktan türetilir, seçenekte görünür).
 * @param {{ projectId: string, editable: boolean }} props
 */
export function MigrationMappingCard({ projectId, editable }) {
  const t = useT();
  const queryClient = useQueryClient();
  const mappings = useQuery({ queryKey: migrationKeys.mappings(projectId), queryFn: () => api(`/migration/projects/${projectId}/mappings`) });
  const [draft, setDraft] = useState(/** @type {Record<string, string>} */ ({}));

  useEffect(() => {
    if (!mappings.data) return;
    setDraft(Object.fromEntries(mappings.data.domains.flatMap((domain) => domain.rows.map((row) => [`${domain.domain}:${row.sourceCode}`, row.target ?? '']))));
  }, [mappings.data]);

  const save = useMutation({
    mutationFn: (body) => apiPut(`/migration/projects/${projectId}/mappings`, body),
    onSuccess: () => {
      toastSuccess(t('migration.mapping.saved'));
      queryClient.invalidateQueries({ queryKey: migrationKeys.mappings(projectId) });
      queryClient.invalidateQueries({ queryKey: migrationKeys.project(projectId) });
    },
    // Seçenekler yalnız geçerli hedeflerden: sunucu reddi (eşzamanlı silinen oda tipi) bildirimle gösterilir.
    onError: (error) => toastError(error.message),
  });

  if (mappings.isPending) return <Spinner />;
  if (mappings.isError) return <Alert tone="danger">{mappings.error.message}</Alert>;
  const domains = mappings.data?.domains.filter((domain) => domain.rows.length > 0) ?? [];
  if (domains.length === 0) return <p className="text-sm text-ink-muted">{t('migration.mapping.empty')}</p>;
  const entries = domains.flatMap((domain) => domain.rows.map((row) => ({ domain: domain.domain, sourceCode: row.sourceCode })));

  function submit() {
    save.mutate({
      mappings: entries
        .map((entry) => ({ ...entry, target: draft[`${entry.domain}:${entry.sourceCode}`] || null }))
        .filter((entry) => entry.target !== null || entry.domain === 'AGENCY'),
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {domains.map((domain) => {
        const options = [
          { value: '', label: domain.domain === 'AGENCY' ? t('migration.mapping.direct') : t('migration.mapping.pick') },
          ...domain.targets.map((target) => ({ value: target.id, label: targetLabel(target) })),
        ];
        return (
          <div key={domain.domain} className="overflow-x-auto rounded-card border border-line">
            {['ACCOUNT', 'TREASURY'].includes(domain.domain) && domain.targets.length === 0 && <p className="px-3 pt-2 text-sm text-warning-ink">{t('migration.mapping.noAccounting')}</p>}
            <table className="w-full text-sm">
              <caption className="px-3 py-2 text-left text-sm font-semibold text-ink">{t(`migration.domain.${domain.domain}`)}</caption>
              <thead className="bg-surface-muted text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left font-semibold">{t('migration.mapping.source')}</th>
                  <th scope="col" className="px-3 py-2 text-left font-semibold">{t('migration.mapping.target')}</th>
                </tr>
              </thead>
              <tbody>
                {domain.rows.map((row) => {
                  const key = `${domain.domain}:${row.sourceCode}`;
                  const rowOptions = domain.domain === 'AGENCY' ? [...options, { value: MIGRATION_NEW_AGENCY, label: t('migration.mapping.newAgency', { code: newAgencyCard(row.sourceCode).code }) }] : options;
                  return (
                    <tr key={key} className="border-t border-line">
                      <th scope="row" className="px-3 py-2 text-left font-mono font-semibold">
                        {row.sourceCode}
                        {row.suggested && row.target && <Badge tone="sky" className="ml-2">{t('migration.mapping.suggested')}</Badge>}
                      </th>
                      <td className="px-3 py-2">
                        <Select
                          compact
                          name={`migration-map-${key}`}
                          aria-label={`${t(`migration.domain.${domain.domain}`)}: ${row.sourceCode}`}
                          value={draft[key] ?? ''}
                          options={rowOptions}
                          onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
                          disabled={!editable || save.isPending}
                          className="min-w-56"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {domain.domain === 'AGENCY' && <p className="px-3 pb-2 text-xs text-ink-muted">{t('migration.mapping.newAgencyHint')}</p>}
          </div>
        );
      })}
      {editable && (
        <Button icon="check" onClick={submit} disabled={save.isPending} className="w-fit">
          {t('migration.mapping.save')}
        </Button>
      )}
    </div>
  );
}
