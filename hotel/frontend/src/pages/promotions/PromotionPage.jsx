import { useState } from 'react';
import { Link, Outlet, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Icon } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { AVAILABILITY_TONES, PROMOTION_STATUS_TONES, promotionKeys, usePromotion, usePromotionLive } from '../../lib/promotions.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { usePromotionContext } from './usePromotionContext.js';


/**
 * Promosyon sayfasının kabuğu (modül 31): başlık, durum eylemleri (yayına al,
 * durdur, sil), yayına almayı engelleyen eksikler ve sekmeler (kurallar,
 * kuponlar, kullanım). Promosyon bir kez yüklenir, sekmelere bağlam olarak
 * verilir; canlı kanal kartı ve kullanımı tazeler.
 */
export function PromotionPage() {
  const t = useT();
  const { promotionId } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = usePromotion(promotionId);
  const { currency } = usePromotionContext();
  usePromotionLive({ withUsage: true });
  const [confirm, setConfirm] = useState(null);

  const action = useMutation({
    mutationFn: ({ kind, promotion }) =>
      kind === 'delete'
        ? apiPost(`/promotions/${promotion.id}/delete`, { expectedUpdatedAt: promotion.updatedAt })
        : apiPost(`/promotions/${promotion.id}/status`, { expectedUpdatedAt: promotion.updatedAt, status: kind === 'pause' ? 'PAUSED' : 'ACTIVE' }),
    onSuccess: (result, { kind }) => {
      setConfirm(null);
      queryClient.invalidateQueries({ queryKey: promotionKeys.all });
      if (kind === 'delete') {
        toastSuccess(t('promotions.page.deleted'));
        navigate('/promosyonlar');
        return;
      }
      toastSuccess(kind === 'pause' ? t('promotions.page.paused') : t('promotions.page.activated'));
      queryClient.setQueryData(promotionKeys.detail(result.id), result);
    },
    onError: (error) => {
      toastError(error.code === 'STALE_WRITE' ? t('promotions.page.stale') : error.message);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: promotionKeys.all });
    },
  });

  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink />
        <QueryFallback query={query} errorTitle={t('promotions.page.loadFailed')} />
      </div>
    );
  }

  const promotion = query.data;
  const canManage = can(PERMISSIONS.PROMOTIONS_MANAGE);
  const base = `/promosyonlar/${promotion.id}`;
  const busy = action.isPending;
  const run = (kind) => action.mutate({ kind, promotion });

  const actions = canManage && (
    <div className="flex flex-wrap gap-2">
      {promotion.status === 'ACTIVE' ? (
        <Button variant="outline" icon="clock" onClick={() => setConfirm('pause')} disabled={busy}>
          {t('promotions.page.pause')}
        </Button>
      ) : (
        <Button icon="send" onClick={() => run('activate')} disabled={busy || promotion.blockers.length > 0}>
          {promotion.status === 'DRAFT' ? t('promotions.page.publish') : t('promotions.page.republish')}
        </Button>
      )}
      {promotion.status !== 'ACTIVE' && promotion.usage.reservations + promotion.usage.cancelled === 0 && (
        <Button variant="ghost" icon="trash" onClick={() => setConfirm('delete')} disabled={busy}>
          {t('promotions.page.delete')}
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <PageHeader title={promotion.name} description={`${promotion.label} · ${promotion.requiresCoupon ? t('promotions.page.appliedByCoupon') : t('promotions.page.appliedAuto')}`} actions={actions} />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={PROMOTION_STATUS_TONES[promotion.status]}>{t(`promotions.status.${promotion.status}`)}</Badge>
        {promotion.availability && <Badge tone={AVAILABILITY_TONES[promotion.availability]}>{t(`promotions.availability.${promotion.availability}`)}</Badge>}
        <span className="text-sm text-ink-muted">
          {t('promotions.page.usage', { count: promotion.usage.reservations, amount: formatMoney(promotion.usage.discountTotal, currency) })}
          {promotion.usage.cancelled > 0 && t('promotions.page.cancelled', { count: promotion.usage.cancelled })}
        </span>
      </div>
      {promotion.blockers.length > 0 && promotion.status !== 'ACTIVE' && (
        <Alert tone="warning" title={t('promotions.page.blockersTitle')}>
          <ul className="list-disc pl-5">
            {promotion.blockers.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Alert>
      )}
      {promotion.warnings.length > 0 && (
        <Alert tone="info" title={t('promotions.page.warningsTitle')}>
          <ul className="list-disc pl-5">
            {promotion.warnings.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Alert>
      )}
      <TabNav
        label={t('promotions.layout.tabs')}
        tabs={[
          { to: base, label: t('promotions.page.tabRules'), icon: 'sliders', end: true },
          ...(promotion.requiresCoupon ? [{ to: `${base}/kuponlar`, label: t('promotions.page.tabCoupons', { count: promotion.coupons.total }), icon: 'percent' }] : []),
          { to: `${base}/kullanim`, label: t('promotions.page.tabUsage'), icon: 'chart' },
        ]}
      />
      <Outlet context={{ promotion }} />

      <ConfirmDialog
        open={confirm === 'pause'}
        title={t('promotions.page.pauseTitle')}
        message={t('promotions.page.pauseMessage')}
        confirmLabel={t('promotions.page.pause')}
        confirmIcon="clock"
        onConfirm={() => run('pause')}
        onClose={() => setConfirm(null)}
        isPending={busy}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        title={t('promotions.page.deleteTitle')}
        message={promotion.coupons.total ? t('promotions.page.deleteMessageCoupons', { count: promotion.coupons.total }) : t('promotions.page.deleteMessage')}
        confirmLabel={t('promotions.page.delete')}
        confirmVariant="danger"
        confirmIcon="trash"
        onConfirm={() => run('delete')}
        onClose={() => setConfirm(null)}
        isPending={busy}
      />
    </div>
  );
}

function BackLink() {
  const t = useT();
  return (
    <Link to="/promosyonlar" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-ink">
      <Icon name="arrowLeft" className="size-4" />
      {t('promotions.new.back')}
    </Link>
  );
}

/** Sekmelerin promosyonu okuduğu kanca. */
export function usePromotionOutlet() {
  return useOutletContext();
}
