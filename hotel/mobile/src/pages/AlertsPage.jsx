import { useNavigate, useOutletContext } from 'react-router-dom';
import { Alert, Button } from '@hotelos/ui';
import { useT } from '@panel/i18n/index.jsx';
import { AlertList } from '@panel/layout/AlertList.jsx';
import { useStaffAlertList } from '@panel/lib/notifications.js';

/** Kişiye düşen uyarılar; dokununca okundu olur ve ilgili ekran açılır. */
export function AlertsPage() {
  const t = useT();
  const navigate = useNavigate();
  const bell = useOutletContext();
  const staffKnown = bell.summary?.staffKnown !== false;
  const list = useStaffAlertList(bell, { enabled: staffKnown });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h1 className="text-[1.6rem] font-bold leading-tight text-ink">{t('layout.alertBell.title')}</h1>
        {list.items.some((item) => !item.read) && (
          <Button variant="ghost" size="sm" icon="checkCheck" disabled={list.isMarkingAll} onClick={list.markAllRead}>
            {t('layout.alertBell.markAllRead')}
          </Button>
        )}
      </div>
      {staffKnown ? (
        <div className="overflow-hidden rounded-card bg-surface shadow-card">
          {/* Sayfa değişirken istek yarıda kalmasın diye okundu işareti uyarının kendi sayfasında konur. */}
          <AlertList query={list.query} items={list.items} mutedCount={bell.summary?.mutedKinds?.length ?? 0} onOpen={(alert) => navigate(`/uyari/${alert.id}`)} />
        </div>
      ) : (
        <Alert tone="warning" title={t('layout.alertBell.noStaffTitle')}>
          {t('layout.alertBell.noStaffBody')}
        </Alert>
      )}
    </div>
  );
}
