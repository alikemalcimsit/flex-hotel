import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BOARD_TYPES, MAX_CONTRACT_NAME_LENGTH, updateContractSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState, Icon, Input, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiDelete, apiPatch, apiPost, apiPut } from '../../lib/api.js';
import { CONTRACT_STATUS_TONES, agencyKeys, useAgencyLive, useContract } from '../../lib/agencies.js';
import { rateSignature, ratesToBlocks, validateBlocks } from '../../lib/rateBlocks.js';
import { formatDate } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { useRoomTypes } from '../rooms/useRoomTypes.js';
import { EndContractDialog, StopSaleDialog } from './AgencyDialogs.jsx';
import { RateGrid } from './RateGrid.jsx';

/**
 * Kontrat sayfası (modül 29): başlık (ad, dönem), fiyat tablosu (dönem blokları ×
 * oda tipi × pansiyon) ve stop-sale. Taslak satışa kapalıdır; "Satışa aç" ile
 * acente adına açılan rezervasyonlar bu fiyatları alır. Satıştaki kontratın
 * fiyatı değişebilir: yalnızca sonradan açılan rezervasyonlar etkilenir.
 * Düzenleme `agencies.manage` ister; sonlandırılmış kontrat salt okunurdur.
 */
export function ContractPage() {
  const t = useT();
  const { contractId } = useParams();
  const query = useContract(contractId);
  useAgencyLive();
  const fallback = <QueryFallback query={query} errorTitle={t('agencies.contract.loadFailed')} />;
  if (query.isPending || query.isError) return <div className="flex flex-col gap-6">{fallback}</div>;
  return <ContractView key={contractId} contract={query.data} />;
}

/** @param {{ contract: any }} props */
function ContractView({ contract }) {
  const t = useT();
  const STALE_TEXT = t('agencies.contract.stale');
  const can = useCan();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { roomTypes } = useRoomTypes();
  const defaultBoard = useHotelContext().data?.defaultBoardType ?? 'BB';
  const [dialog, setDialog] = useState(null);
  const [removing, setRemoving] = useState(null);
  const editable = can(PERMISSIONS.AGENCIES_MANAGE) && contract.status !== 'ENDED';
  const refresh = () => queryClient.invalidateQueries({ queryKey: agencyKeys.all });

  /* ── Fiyat tablosu: sunucudaki hale göre sıfırlanır, ama yazılanı silmez ── */
  const [blocks, setBlocks] = useState(() => ratesToBlocks(contract.rates));
  const [base, setBase] = useState({ version: contract.updatedAt, signature: rateSignature(contract.rates) });
  const [serverChanged, setServerChanged] = useState(false);
  const [rateError, setRateError] = useState('');
  const validation = useMemo(() => validateBlocks(blocks, contract), [blocks, contract]);
  const dirty = rateSignature(validation.rates) !== base.signature;
  const invalid = Object.keys(validation.blockErrors).length + Object.keys(validation.cellErrors).length > 0;

  const loadServer = (detail) => {
    setBlocks(ratesToBlocks(detail.rates));
    setBase({ version: detail.updatedAt, signature: rateSignature(detail.rates) });
    setServerChanged(false);
    setRateError('');
  };

  // Başkası kaydettiyse (sürüm değişti) ve yerelde yazılmış bir şey yoksa sessizce yenilenir;
  // yazılmışsa silinmez, uyarı gösterilir.
  useEffect(() => {
    if (contract.updatedAt === base.version) return;
    if (dirty) setServerChanged(true);
    else loadServer(contract);
    // `dirty` ve `base` bilerek bağımlılık dışı: yalnızca sunucu sürümü değişince karar verilir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contract.updatedAt]);

  const saveRates = useMutation({
    mutationFn: (rates) => apiPut(`/agencies/contracts/${contract.id}/rates`, { expectedUpdatedAt: base.version, rates }),
    onSuccess: (detail) => {
      queryClient.setQueryData(agencyKeys.contract(contract.id), detail);
      refresh();
      loadServer(detail);
      toastSuccess(contract.status === 'ACTIVE' ? t('agencies.contract.ratesSavedActive') : t('agencies.contract.ratesSaved'));
    },
    onError: (error) => {
      if (error.code === 'STALE_WRITE') {
        setServerChanged(true);
        refresh();
        toastError(STALE_TEXT);
      } else {
        setRateError(error.message);
        toastError(error.message);
      }
    },
  });

  function submitRates() {
    if (invalid) {
      toastError(t('agencies.contract.ratesInvalid'));
      return;
    }
    setRateError('');
    saveRates.mutate(validation.rates);
  }

  /* ── Başlık formu ── */
  const [header, setHeader] = useState({ name: contract.name, startDate: contract.startDate, endDate: contract.endDate, notes: contract.notes ?? '' });
  const [headerBase, setHeaderBase] = useState({ version: contract.updatedAt, values: header });
  const [headerErrors, setHeaderErrors] = useState({});
  const headerDirty = JSON.stringify(header) !== JSON.stringify(headerBase.values);
  const headerFromServer = (detail) => ({ name: detail.name, startDate: detail.startDate, endDate: detail.endDate, notes: detail.notes ?? '' });
  useEffect(() => {
    if (contract.updatedAt === headerBase.version || headerDirty) return;
    const values = headerFromServer(contract);
    setHeader(values);
    setHeaderBase({ version: contract.updatedAt, values });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contract.updatedAt]);

  const saveHeader = useMutation({
    mutationFn: (payload) => apiPatch(`/agencies/contracts/${contract.id}`, payload),
    onSuccess: (detail) => {
      queryClient.setQueryData(agencyKeys.contract(contract.id), detail);
      refresh();
      const values = headerFromServer(detail);
      setHeader(values);
      setHeaderBase({ version: detail.updatedAt, values });
      toastSuccess(t('agencies.contract.headerSaved'));
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setHeaderErrors(error.fields);
      toastError(error.code === 'STALE_WRITE' ? STALE_TEXT : error.message);
      if (error.code === 'STALE_WRITE') refresh();
    },
  });

  function submitHeader(event) {
    event.preventDefault();
    const payload = { ...header, expectedUpdatedAt: headerBase.version };
    const checked = validateWith(updateContractSchema, payload);
    if (!checked.ok) {
      setHeaderErrors(checked.errors);
      return;
    }
    setHeaderErrors({});
    saveHeader.mutate(payload);
  }

  /* ── Durum işlemleri ── */
  const activate = useMutation({
    mutationFn: () => apiPost(`/agencies/contracts/${contract.id}/activate`, { expectedUpdatedAt: contract.updatedAt }),
    onSuccess: (detail) => {
      queryClient.setQueryData(agencyKeys.contract(contract.id), detail);
      refresh();
      toastSuccess(t('agencies.contract.activated'));
    },
    onError: (error) => {
      toastError(error.code === 'STALE_WRITE' ? STALE_TEXT : error.message);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => apiPost(`/agencies/contracts/${contract.id}/delete`, { expectedUpdatedAt: contract.updatedAt }),
    onSuccess: () => {
      toastSuccess(t('agencies.contract.deleted'));
      refresh();
      navigate(`/acenteler/${contract.agency.id}/kontratlar`, { replace: true });
    },
    onError: (error) => {
      toastError(error.code === 'STALE_WRITE' ? STALE_TEXT : error.message);
      setDialog(null);
      refresh();
    },
  });
  const removeStopSale = useMutation({
    mutationFn: (stopSaleId) => apiDelete(`/agencies/contracts/${contract.id}/stop-sales/${stopSaleId}`),
    onSuccess: () => {
      toastSuccess(t('agencies.contract.stopSaleRemoved'));
      setRemoving(null);
      refresh();
    },
    onError: (error) => {
      toastError(error.message);
      setRemoving(null);
      refresh();
    },
  });

  const unsaved = dirty || headerDirty;
  const typeName = (id) => roomTypes.find((type) => type.id === id)?.name ?? t('agencies.contract.deletedRoomType');

  return (
    <div className="flex flex-col gap-6">
      <Link to={`/acenteler/${contract.agency.id}/kontratlar`} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-ink">
        <Icon name="arrowLeft" className="size-4" />
        {contract.agency.name}
      </Link>
      <PageHeader
        title={contract.name}
        description={`${contract.agency.name} · ${formatDate(contract.startDate)} – ${formatDate(contract.endDate)} · ${contract.currency}`}
        actions={
          <>
            <Badge tone={CONTRACT_STATUS_TONES[contract.status]}>{t(`agencies.contractStatus.${contract.status}`)}</Badge>
            {editable && contract.status === 'DRAFT' && (
              <>
                <Button variant="dangerSoft" icon="trash" onClick={() => setDialog('delete')}>{t('agencies.contract.deleteDraft')}</Button>
                <Button icon="check" disabled={contract.blockers.length > 0 || unsaved || activate.isPending} onClick={() => activate.mutate()}>
                  {activate.isPending ? t('agencies.contract.opening') : t('agencies.contract.activate')}
                </Button>
              </>
            )}
            {editable && contract.status === 'ACTIVE' && (
              <Button variant="dangerSoft" icon="lock" onClick={() => setDialog('end')}>{t('agencies.contract.end')}</Button>
            )}
          </>
        }
      />

      {contract.status === 'DRAFT' && contract.blockers.length > 0 && (
        <Alert tone="warning" title={t('agencies.contract.blockersTitle')}>
          <ul className="list-disc pl-5">
            {contract.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </Alert>
      )}
      {contract.status === 'DRAFT' && contract.blockers.length === 0 && unsaved && (
        <Alert tone="info" title={t('agencies.contract.unsavedTitle')}>{t('agencies.contract.unsavedBody')}</Alert>
      )}
      {contract.status === 'ACTIVE' && (
        <Alert tone="info" title={t('agencies.contract.activeTitle')}>
          {t('agencies.contract.activeBody')}
        </Alert>
      )}
      {contract.status === 'ENDED' && (
        <Alert tone="info" title={t('agencies.contract.endedTitle')}>
          {t('agencies.contract.endedBody', { date: formatDate(contract.endedAt), by: contract.endedBy, reason: contract.endReason })}
        </Alert>
      )}

      <Card>
        <form onSubmit={submitHeader} noValidate className="flex flex-col gap-4 p-1">
          <h2 className="text-lg font-bold text-ink">{t('agencies.contract.info')}</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label={t('agencies.contract.name')} name="contract-name" value={header.name} maxLength={MAX_CONTRACT_NAME_LENGTH} onChange={(event) => setHeader({ ...header, name: event.target.value })} error={headerErrors.name} disabled={!editable} className="sm:col-span-1" />
            <Input label={t('agencies.contract.from')} name="contract-start" type="date" value={header.startDate} onChange={(event) => setHeader({ ...header, startDate: event.target.value })} error={headerErrors.startDate} disabled={!editable} />
            <Input label={t('agencies.contract.toInclusive')} name="contract-end" type="date" min={header.startDate || undefined} value={header.endDate} onChange={(event) => setHeader({ ...header, endDate: event.target.value })} error={headerErrors.endDate} disabled={!editable} />
          </div>
          <Textarea label={t('agencies.contract.note')} name="contract-notes" rows={2} value={header.notes} onChange={(event) => setHeader({ ...header, notes: event.target.value })} error={headerErrors.notes} disabled={!editable} />
          {editable && (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" icon="check" disabled={!headerDirty || saveHeader.isPending}>{saveHeader.isPending ? t('common.saving') : t('agencies.contract.saveInfo')}</Button>
              {headerDirty && <Button type="button" variant="outline" onClick={() => { setHeader(headerBase.values); setHeaderErrors({}); }}>{t('agencies.contract.discard')}</Button>}
              <p className="text-xs text-ink-muted">{t('agencies.contract.periodHint')}</p>
            </div>
          )}
        </form>
      </Card>

      <section className="flex flex-col gap-4" aria-labelledby="rates-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="rates-title" className="text-lg font-bold text-ink">{t('agencies.contract.rates')}</h2>
            <p className="text-sm text-ink-muted">{t('agencies.contract.ratesHint', { currency: contract.currency })}</p>
          </div>
        </div>
        {serverChanged && (
          <Alert
            tone="warning"
            title={t('agencies.contract.changedTitle')}
            action={<Button variant="outline" size="sm" icon="refresh" onClick={() => loadServer(contract)}>{t('agencies.contract.loadServer')}</Button>}
          >
            {t('agencies.contract.changedBody')}
          </Alert>
        )}
        {rateError && <Alert tone="danger" title={t('agencies.contract.ratesFailed')}>{rateError}</Alert>}
        <RateGrid
          blocks={blocks}
          onChange={setBlocks}
          roomTypes={roomTypes}
          contract={contract}
          defaultBoard={defaultBoard}
          blockErrors={validation.blockErrors}
          cellErrors={validation.cellErrors}
          readOnly={!editable}
        />
        {editable && (
          <div className="flex flex-wrap items-center gap-3 rounded-card bg-surface px-5 py-4 shadow-card">
            <Button icon="check" disabled={!dirty || saveRates.isPending} onClick={submitRates}>{saveRates.isPending ? t('common.saving') : t('agencies.contract.saveRates')}</Button>
            {dirty && <Button variant="outline" onClick={() => loadServer(contract)} disabled={saveRates.isPending}>{t('agencies.contract.discard')}</Button>}
            <span className="text-xs text-ink-muted">
              {t('agencies.contract.rateRows', { count: validation.rates.length })}
              {dirty ? t('agencies.contract.unsavedSuffix') : ''}
              {invalid ? t('agencies.contract.invalidSuffix') : ''}
            </span>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="stop-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="stop-title" className="text-lg font-bold text-ink">{t('agencies.contract.stopSale')}</h2>
            <p className="text-sm text-ink-muted">{t('agencies.contract.stopSaleHint')}</p>
          </div>
          {editable && <Button variant="outline" icon="plus" onClick={() => setDialog('stop')}>{t('agencies.contract.addStopSale')}</Button>}
        </div>
        {contract.stopSales.length === 0 ? (
          <EmptyState icon="alertTriangle" title={t('agencies.contract.noStopSale')} description={t('agencies.contract.noStopSaleHint')} />
        ) : (
          <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card bg-surface shadow-card">
            {contract.stopSales.map((stop) => (
              <li key={stop.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0">
                  <span className="font-semibold text-ink">{formatDate(stop.startDate)}{stop.endDate !== stop.startDate ? ` – ${formatDate(stop.endDate)}` : ''}</span>
                  <span className="ml-2 text-ink-soft">{stop.roomTypeId ? typeName(stop.roomTypeId) : t('agencies.contract.allRoomTypes')}</span>
                  {stop.reason && <span className="block text-xs text-ink-muted">{stop.reason}</span>}
                </span>
                {editable && <Button variant="dangerSoft" size="sm" icon="trash" onClick={() => setRemoving(stop)}>{t('agencies.contract.remove')}</Button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {contract.status !== 'DRAFT' && (
        <p className="text-xs text-ink-muted">
          {contract.activatedAt && t('agencies.contract.activatedLine', { date: formatDate(contract.activatedAt), by: contract.activatedBy })}
          {t('agencies.contract.boardCodes', { list: BOARD_TYPES.map((code) => `${code} = ${t(`reservations.board.${code}`).split(' — ')[1]}`).join(', ') })}
        </p>
      )}

      {dialog === 'end' && <EndContractDialog contract={contract} onClose={() => setDialog(null)} onDone={() => setDialog(null)} />}
      {dialog === 'stop' && <StopSaleDialog contract={contract} onClose={() => setDialog(null)} onDone={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog === 'delete'}
        title={t('agencies.contract.deleteTitle')}
        message={t('agencies.contract.deleteMessage', { name: contract.name })}
        confirmLabel={t('agencies.contract.delete')}
        isPending={remove.isPending}
        error={remove.error}
        onConfirm={() => remove.mutate()}
        onClose={() => setDialog(null)}
      />
      <ConfirmDialog
        open={Boolean(removing)}
        title={t('agencies.contract.removeStopTitle')}
        message={removing ? t('agencies.contract.removeStopMessage', { from: formatDate(removing.startDate), to: formatDate(removing.endDate) }) : ''}
        confirmLabel={t('agencies.contract.remove')}
        confirmVariant="primary"
        confirmIcon="check"
        isPending={removeStopSale.isPending}
        onConfirm={() => removeStopSale.mutate(removing.id)}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}
