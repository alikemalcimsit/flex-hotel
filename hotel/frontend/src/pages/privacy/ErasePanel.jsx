import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Alert, Button, Checkbox } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';

/** Engelin kaydı hangi sayfada açılır, onu görmek için hangi izin gerekir. */
const BLOCKER_PAGES = Object.freeze({
  STAY: { path: '/rezervasyonlar', permission: PERMISSIONS.RESERVATIONS_VIEW },
  BALANCE: { path: '/folyolar', permission: PERMISSIONS.FOLIO_VIEW },
  KBS: { path: '/kbs/bildirimler', permission: PERMISSIONS.KBS_VIEW },
  INVOICE: { path: '/faturalar', permission: PERMISSIONS.INVOICES_VIEW },
  LOST_ITEM: { path: '/kayip-esya', permission: PERMISSIONS.LOST_ITEMS_VIEW },
  HOUSE_ACCOUNT: { path: '/musteri-hesaplari', permission: PERMISSIONS.FOLIO_VIEW },
});

/**
 * Silme adımı: ne gidecek, ne kalacak, ne engel oluyor. Onay kutusu işaretlenmeden düğme açılmaz; sunucu ayrıca şifreyi sorar
 * ve ekrandaki kapsam (`level`) arada değiştiyse durur.
 */
export function ErasePanel({ request, erasure, identified, canManage, base, onDone, onError }) {
  const t = useT();
  const [confirmed, setConfirmed] = useState(false);
  const erase = useMutation({
    mutationFn: () => apiPost(`${base}/erase`, { level: erasure.level, confirm: true }),
    onSuccess: onDone('privacy.toast.erased'),
    onError: (error) => {
      setConfirmed(false);
      onError(error);
    },
  });

  if (request.erasedAt) {
    return (
      <Alert tone="success" title={t(`privacy.step.erased${request.eraseLevel}`)}>
        {t('privacy.step.erasedBy', { who: request.erasedBy, date: formatDateTime(request.erasedAt) })}
        {erasure?.sharedWith.length > 0 && <Shared keys={erasure.sharedWith} />}
      </Alert>
    );
  }
  if (!identified || !erasure) return <p className="text-sm text-ink-muted">{t('privacy.step.needVerify')}</p>;
  const blocked = erasure.blockers.length > 0;

  return (
    <>
      <p className="text-sm text-ink-muted">{t(erasure.level === 'FULL' ? 'privacy.step.eraseFull' : 'privacy.step.eraseLimited')}</p>
      {blocked && (
        <Alert tone="warning" title={t('privacy.step.eraseBlocked')}>
          <Items items={erasure.blockers.map((key) => <Blocker key={key} name={key} recordId={erasure.blockerRefs[key]} />)} />
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-control border border-line p-4 text-sm">
          <h4 className="font-bold text-sec-strong">{t('privacy.step.eraseWill')}</h4>
          <Items items={erasure.erased.map((item) => t('privacy.itemCount', { item: t(`privacy.item.${item.key}`), count: item.count }))} />
        </section>
        {erasure.kept.length > 0 && (
          <section className="rounded-control border border-line p-4 text-sm">
            <h4 className="font-bold text-ink">{t('privacy.step.eraseKept')}</h4>
            <Items items={erasure.kept.map((item) => t(`privacy.kept.${item.key}`, { date: item.until ? formatDate(item.until) : '' }))} />
          </section>
        )}
      </div>
      {erasure.loyaltyPoints > 0 && <Alert tone="warning">{t('privacy.step.eraseLoyalty', { points: erasure.loyaltyPoints })}</Alert>}
      {erasure.similar.length > 0 && (
        <Alert tone="warning">
          {t('privacy.step.eraseSimilar')}
          <Items items={erasure.similar.map((guest) => guest.name)} />
        </Alert>
      )}
      {erasure.sharedWith.length > 0 && (
        <Alert tone="info">
          <Shared keys={erasure.sharedWith} />
        </Alert>
      )}
      {canManage && !blocked && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Checkbox name="eraseConfirm" label={t('privacy.step.eraseConfirm')} checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          <Button type="button" variant="danger" icon="trash" disabled={!confirmed || erase.isPending} onClick={() => erase.mutate()}>
            {t(erase.isPending ? 'privacy.step.eraseSubmitting' : 'privacy.step.eraseSubmit')}
          </Button>
        </div>
      )}
    </>
  );
}

function Blocker({ name, recordId }) {
  const t = useT();
  const can = useCan();
  const page = BLOCKER_PAGES[name];
  return (
    <>
      {t(`privacy.blocker.${name}`)}
      {recordId && page && can(page.permission) && (
        <>
          {' · '}
          <Link to={`${page.path}/${recordId}`} target="_blank" className="font-semibold underline underline-offset-4">
            {t('privacy.blocker.open')}
          </Link>
        </>
      )}
    </>
  );
}

function Shared({ keys }) {
  const t = useT();
  return (
    <div>
      {t('privacy.step.eraseShared')}
      <Items items={keys.map((key) => t(`privacy.shared.${key}`))} />
    </div>
  );
}

const Items = ({ items }) => (
  <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
    {items.map((item, index) => (
      <li key={index}>{item}</li>
    ))}
  </ul>
);
