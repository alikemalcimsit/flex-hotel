import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, EmptyState } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPatch, apiPost, withQuery } from '../../lib/api.js';
import { folioKeys } from '../../lib/folios.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { FOLIOS_CHANNEL } from '../../lib/socket.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { FolioPanel, FolioTabs } from '../folios/FolioPanel.jsx';
import { itemTypeText } from '../folios/labels.js';
import { HouseAccountDialog } from './HouseAccountDialog.jsx';

const OFFLINE_REFRESH_MS = 60_000;
/** Konaklamanın kimliğiyle gelse de hesabı etkileyebilen haberler (taşınan kalem, grubun yönlendirmesi). */
const CROSS_EVENTS = new Set(['folio.items.transferred', 'folio.item.split', 'folio.merged', 'folio.routes.changed']);

/**
 * Müşteri hesabının ekranı (paket B): kimliği, folyoları ve seçili folyonun dökümü. Harcama, tahsilat, iade, ara hesap
 * ve fatura konaklamanın folyosundaki parçalarla yürür. Grup ana hesabında hangi harcamaların buraya düştüğü yazar.
 */
export function HouseAccountPage() {
  const t = useT();
  const can = useCan();
  const { accountId } = useParams();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null);
  const requested = params.get('folyo');
  const { isLive } = useLiveChannel(FOLIOS_CHANNEL, {
    // Konaklamanın haberi yalnız taşıma ve yönlendirmede bu hesabı değiştirir; başka hesabınki hiç değiştirmez.
    queryKeys: (payload) =>
      !payload || payload.houseAccountId === accountId || (!payload.houseAccountId && (!payload.reservationId || CROSS_EVENTS.has(payload.event))) ? [folioKeys.all] : [],
    minIntervalMs: 1000,
  });
  const query = useQuery({
    queryKey: folioKeys.account(accountId, requested),
    queryFn: () => api(withQuery(`/house-accounts/${accountId}`, { folio: requested || undefined })),
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
    placeholderData: (previous) => previous,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: folioKeys.all });
  const openFolio = useMutation({
    mutationFn: () => apiPost(`/house-accounts/${accountId}/folios`, {}),
    onSuccess: ({ folioId }) => {
      toastSuccess(t('folio.stay.opened'));
      refresh();
      select(folioId);
    },
    onError: (error) => toastError(error.message),
  });
  const setActive = useMutation({
    mutationFn: ({ account, isActive }) =>
      apiPatch(`/house-accounts/${account.id}`, {
        name: account.name, phone: account.phone, email: account.email, note: account.note,
        guestId: account.guest?.id ?? null, ledgerAccountId: account.ledgerAccount?.id ?? null,
        isActive, expectedUpdatedAt: account.updatedAt,
      }),
    onSuccess: (_result, { isActive }) => {
      toastSuccess(t(isActive ? 'houseAccount.page.reopened' : 'houseAccount.page.closed'));
      setDialog(null);
      refresh();
    },
  });

  if (!query.data) return <QueryFallback query={query} errorTitle={t('houseAccount.page.loadFailed')} />;
  const { account, folios, olderFolios, activeRoutes } = query.data;
  const canPost = can(PERMISSIONS.FOLIO_POST);
  const selected = folios.find((folio) => folio.id === requested) ?? folios.find((folio) => folio.status === 'OPEN') ?? folios[0] ?? null;
  function select(folioId) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('folyo', folioId);
      return next;
    }, { replace: true });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={account.name}
        description={[account.code, account.phone, account.email].filter(Boolean).join(' · ')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={account.kind === 'GROUP' ? 'violet' : 'neutral'} dot={false}>{t(`houseAccount.kind.${account.kind}`)}</Badge>
            {!account.isActive && <Badge tone="warning">{t('houseAccount.page.passive')}</Badge>}
            {account.group && (
              <Link to={`/gruplar/${account.group.id}`}><Button size="sm" variant="outline" icon="users">{t('houseAccount.page.group')}</Button></Link>
            )}
            {account.guest && can(PERMISSIONS.GUESTS_VIEW) && (
              <Link to={`/misafirler/${account.guest.id}`}><Button size="sm" variant="outline" icon="user">{t('houseAccount.field.guest')}</Button></Link>
            )}
            {account.ledgerAccount && can(PERMISSIONS.ACCOUNTING_VIEW) && (
              <Link to={`/muhasebe/cariler/${account.ledgerAccount.id}`}><Button size="sm" variant="outline" icon="bookOpen">{account.ledgerAccount.name}</Button></Link>
            )}
            {canPost && <Button size="sm" variant="outline" icon="pencil" onClick={() => setDialog('edit')}>{t('houseAccount.page.edit')}</Button>}
            {canPost && account.isActive && <Button size="sm" variant="outline" icon="lock" onClick={() => setDialog('close')}>{t('houseAccount.page.close')}</Button>}
            {canPost && !account.isActive && (
              <Button size="sm" icon="rotateCcw" onClick={() => setActive.mutate({ account, isActive: true }, { onError: (error) => toastError(error.message) })} disabled={setActive.isPending}>{t('houseAccount.page.reopen')}</Button>
            )}
          </div>
        }
      />
      {account.note && <p className="-mt-2 whitespace-pre-wrap rounded-item bg-surface-muted px-4 py-3 text-sm text-ink-soft">{account.note}</p>}
      {account.kind === 'GROUP' && (
        <Alert tone="info" title={activeRoutes > 0 ? t('houseAccount.page.groupTitle', { count: activeRoutes }) : t('houseAccount.page.groupTitleNone')}>
          {account.routeTypes?.length ? t('houseAccount.page.groupBody', { types: account.routeTypes.map(itemTypeText).join(', ') }) : t('houseAccount.page.groupBodyNone')}
        </Alert>
      )}
      {!account.isActive && <Alert tone="warning" title={t('houseAccount.page.passiveTitle')}>{t('houseAccount.page.passiveBody')}</Alert>}

      {folios.length > 0 && <FolioTabs folios={folios} selectedId={selected?.id} onSelect={select} />}
      {olderFolios > 0 && <p className="-mt-3 text-xs text-ink-muted">{t('houseAccount.page.older', { count: olderFolios })}</p>}
      {account.isActive && !folios.some((folio) => folio.status === 'OPEN') && (
        <EmptyState
          icon="fileText"
          title={t('houseAccount.page.noOpenTitle')}
          description={t('houseAccount.page.noOpenBody')}
          action={canPost && <Button icon="plus" onClick={() => openFolio.mutate()} disabled={openFolio.isPending}>{openFolio.isPending ? t('folio.stay.opening') : t('folio.stay.openFolio')}</Button>}
        />
      )}
      {selected && (
        <FolioPanel key={selected.id} folio={selected} owner={{ account: true, inHouse: false, ended: true, activeRoutes, canAdvance: account.isActive }} siblings={folios} onChanged={refresh} onSelect={select} />
      )}

      {dialog === 'edit' && <HouseAccountDialog account={account} onClose={() => setDialog(null)} onSaved={refresh} />}
      <ConfirmDialog
        open={dialog === 'close'}
        title={t('houseAccount.page.closeTitle', { name: account.name })}
        message={t('houseAccount.page.closeMessage')}
        confirmLabel={t('houseAccount.page.close')}
        confirmIcon="lock"
        isPending={setActive.isPending}
        error={setActive.error}
        onConfirm={() => setActive.mutate({ account, isActive: false })}
        onClose={() => {
          setActive.reset();
          setDialog(null);
        }}
      />
    </div>
  );
}
