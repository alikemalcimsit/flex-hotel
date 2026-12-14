import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, Checkbox, Input } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { EXPORT_READINESS_TONES, accountingExportKeys } from '../../lib/accountingExport.js';
import { api, apiPut } from '../../lib/api.js';
import { ledgerKeys } from '../../lib/ledger.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Dış muhasebe aktarımının ayarı (modül 96): hedef program (doküman bekleyen seçilemez), gün kapanışından sonra otomatik
 * parti, eşleme — hesap ve cari → hedef programdaki kod (boş = kendi kodu). Yazma `ledger.setup`.
 */
export function AccountingExportSettingsPage() {
  const t = useT();
  const settings = useQuery({ queryKey: accountingExportKeys.settings, queryFn: () => api('/accounting-export/settings') });
  const mappings = useQuery({ queryKey: accountingExportKeys.mappings, queryFn: () => api('/accounting-export/mappings') });
  if (!settings.data || !mappings.data) return <QueryFallback query={settings.data ? mappings : settings} errorTitle={t('ledger.export.loadFailed')} />;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link to="/genel-muhasebe/dis-aktarim" className="text-sm font-semibold text-ink underline">
          {t('ledger.export.back')}
        </Link>
      </div>
      <TargetCard data={settings.data} />
      <MappingCard data={mappings.data} />
    </div>
  );
}

/** @param {{ data: { settings: any, targets: Array<{ code: string, readiness: string }> } }} props */
function TargetCard({ data }) {
  const t = useT();
  const canSetup = useCan()(PERMISSIONS.LEDGER_SETUP);
  const queryClient = useQueryClient();
  const [target, setTarget] = useState(data.settings.target);
  const [auto, setAuto] = useState(data.settings.autoAfterNightAudit);
  const save = useMutation({
    mutationFn: () => apiPut('/accounting-export/settings', { target, autoAfterNightAudit: auto, expectedUpdatedAt: data.settings.updatedAt }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
      toastSuccess(t('ledger.export.settingsSaved'));
    },
    onError: (error) => toastError(error.message),
  });
  return (
    <Card title={t('ledger.export.targetTitle')} description={t('ledger.export.targetDescription')}>
      <fieldset className="flex flex-col gap-2" disabled={!canSetup || save.isPending}>
        <legend className="sr-only">{t('ledger.export.target')}</legend>
        {data.targets.map((row) => (
          <label key={row.code} className={`flex items-start gap-3 rounded-item border p-3 ${target === row.code ? 'border-ink' : 'border-line'} ${row.readiness === 'DOCS_PENDING' ? 'opacity-60' : 'cursor-pointer'}`}>
            <input type="radio" name="export-target" value={row.code} checked={target === row.code} disabled={row.readiness === 'DOCS_PENDING'} onChange={() => setTarget(row.code)} className="mt-1" />
            <span className="flex flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2 font-semibold">
                {t(`ledger.exportTarget.${row.code}`)}
                <Badge tone={EXPORT_READINESS_TONES[row.readiness]}>{t(`ledger.exportReadiness.${row.readiness}`)}</Badge>
              </span>
              <span className="text-xs text-ink-muted">{t(`ledger.exportHowTo.${row.code}`)}</span>
            </span>
          </label>
        ))}
        <Checkbox label={t('ledger.export.autoLabel')} hint={t('ledger.export.autoHint')} checked={auto} onChange={(event) => setAuto(event.target.checked)} />
      </fieldset>
      {canSetup && (
        <div className="mt-4 flex justify-end">
          <Button type="button" disabled={save.isPending} onClick={() => save.mutate()}>
            {t('common.save')}
          </Button>
        </div>
      )}
    </Card>
  );
}

/**
 * Eşleme tablosu: yalnız değişen satırlar gönderilir. Varsayılan görünüm fişlerde kullanılan hesaplar.
 * @param {{ data: { accounts: any[], ledgers: any[] } }} props
 */
function MappingCard({ data }) {
  const t = useT();
  const canSetup = useCan()(PERMISSIONS.LEDGER_SETUP);
  const queryClient = useQueryClient();
  const [edits, setEdits] = useState(() => new Map());
  const [onlyUsed, setOnlyUsed] = useState(true);
  const [search, setSearch] = useState('');
  const key = (kind, id) => `${kind}:${id}`;
  const valueOf = (kind, row) => edits.get(key(kind, row.id)) ?? row.targetCode ?? '';
  const edit = (kind, id, value) => setEdits((current) => new Map(current).set(key(kind, id), value));
  const needle = search.trim().toLocaleLowerCase('tr');
  const matches = (row) => !needle || `${row.code} ${row.name}`.toLocaleLowerCase('tr').includes(needle);
  const accounts = useMemo(() => data.accounts.filter((row) => (!onlyUsed || row.used || row.targetCode) && matches(row)), [data.accounts, onlyUsed, needle]);
  const ledgers = useMemo(() => data.ledgers.filter(matches), [data.ledgers, needle]);
  const changed = [...edits.entries()].map(([composite, value]) => {
    const [kind, sourceId] = composite.split(':');
    return { kind, sourceId, targetCode: value.trim() || null };
  });
  const save = useMutation({
    mutationFn: () => apiPut('/accounting-export/mappings', { mappings: changed }),
    onSuccess: () => {
      setEdits(new Map());
      queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
      toastSuccess(t('ledger.export.mappingSaved', { count: changed.length }));
    },
    onError: (error) => toastError(error.message),
  });

  const table = (kind, rows, extra) => (
    <div className="overflow-x-auto rounded-item border border-line">
      <table className="w-full text-sm">
        <thead className="border-b border-line bg-surface-muted text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
          <tr>
            <th className="px-4 py-2.5 font-bold">{t('ledger.export.ourCode')}</th>
            <th className="px-4 py-2.5 font-bold">{t('ledger.export.name')}</th>
            <th className="px-4 py-2.5 font-bold">{t('ledger.export.targetCode')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.length === 0 && (
            <tr>
              <td colSpan={3} className="px-4 py-4 text-center text-ink-muted">
                {t('ledger.export.noRows')}
              </td>
            </tr>
          )}
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="whitespace-nowrap px-4 py-2 font-mono text-xs">{row.code}</td>
              <td className="px-4 py-2">
                {row.name}
                {extra?.(row)}
              </td>
              <td className="px-4 py-2">
                <input
                  aria-label={t('ledger.export.targetCodeFor', { code: row.code })}
                  className="w-40 rounded-control border border-line-strong bg-surface px-2.5 py-1.5 font-mono text-xs"
                  placeholder={kind === 'ACCOUNT' ? row.code : t('ledger.export.ledgerDefault')}
                  value={valueOf(kind, row)}
                  maxLength={40}
                  disabled={!canSetup}
                  onChange={(event) => edit(kind, row.id, event.target.value)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <Card title={t('ledger.export.mappingTitle')} description={t('ledger.export.mappingDescription')}>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Input label={t('ledger.export.search')} name="export-mapping-search" value={search} onChange={(event) => setSearch(event.target.value)} className="w-full sm:w-64" />
        <Checkbox label={t('ledger.export.onlyUsed')} checked={onlyUsed} onChange={(event) => setOnlyUsed(event.target.checked)} />
      </div>
      <h3 className="mb-2 text-sm font-semibold">{t('ledger.export.accounts')}</h3>
      {table('ACCOUNT', accounts)}
      <h3 className="mb-2 mt-5 text-sm font-semibold">{t('ledger.export.ledgers')}</h3>
      <p className="mb-2 text-xs text-ink-muted">{t('ledger.export.ledgersHint')}</p>
      {table('LEDGER', ledgers, (row) => row.taxNumber && <span className="block text-xs text-ink-muted">{t('ledger.export.taxNumber', { number: row.taxNumber })}</span>)}
      {changed.length > 0 && (
        <Alert tone="info" className="mt-4">
          {t('ledger.export.unsaved', { count: changed.length })}
        </Alert>
      )}
      {canSetup && (
        <div className="mt-4 flex justify-end">
          <Button type="button" disabled={save.isPending || changed.length === 0} onClick={() => save.mutate()}>
            {t('ledger.export.saveMapping')}
          </Button>
        </div>
      )}
    </Card>
  );
}
