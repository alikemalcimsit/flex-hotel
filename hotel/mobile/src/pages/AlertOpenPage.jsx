import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Card } from '@hotelos/ui';
import { useT } from '@panel/i18n/index.jsx';
import { api, apiPost } from '@panel/lib/api.js';
import { consumeSwitchFlag, switchHotel } from '@panel/lib/chain.js';
import { formatDateTime } from '@panel/lib/format.js';
import { staffAlertKeys } from '@panel/lib/notifications.js';
import { queryClient } from '@panel/lib/queryClient.js';
import { useAuthStore } from '@panel/store/auth.js';
import { PageSpinner } from '../components/PageSpinner.jsx';
import { PanelLink } from '../components/PanelLink.jsx';
import { phonePathOf } from '../lib/panelPaths.js';

/**
 * Uyarının oteline geçer, uyarıyı okur ve okundu işaretler. İşaret konamazsa (bağlantı koptu) uyarı yine açılır.
 * @param {string} alertId @param {string | null} hotelId
 */
async function openAlert(alertId, hotelId) {
  if (hotelId && hotelId !== useAuthStore.getState().hotel?.id) {
    await switchHotel(hotelId);
    consumeSwitchFlag();
  }
  const alert = await api(`/staff-alerts/${encodeURIComponent(alertId)}`);
  await apiPost(`/staff-alerts/${encodeURIComponent(alertId)}/read`, {}).catch(() => {});
  return alert;
}

/** Bağlantı yokken: uyarının telefonda duran hâli. @param {string} alertId @param {any} error */
function savedAlert(alertId, error) {
  if (error.code !== 'NETWORK' && error.code !== 'TIMEOUT') return null;
  const lists = queryClient.getQueriesData({ queryKey: staffAlertKeys.list }).flatMap(([, data]) => data?.pages ?? []);
  return lists.flatMap((page) => page.items).find((item) => item.id === alertId) ?? null;
}

/** Bildirime ya da listedeki uyarıya dokununca: ilgili panel ekranı doğrudan açılır, ekranı olmayan uyarı burada okunur. */
export function AlertOpenPage() {
  const t = useT();
  const navigate = useNavigate();
  const { alertId = '' } = useParams();
  const [params] = useSearchParams();
  const hotelId = params.get('otel');
  const [result, setResult] = useState(/** @type {{ alert?: any, error?: Error }} */ ({}));

  useEffect(() => {
    let isCurrent = true;
    setResult({});
    openAlert(alertId, hotelId).then(
      (alert) => {
        if (!isCurrent) return;
        const phonePath = alert.link && phonePathOf(alert.link);
        if (phonePath) navigate(phonePath, { replace: true });
        else if (alert.link) window.location.replace(alert.link);
        else setResult({ alert });
      },
      (error) => {
        if (!isCurrent) return;
        const alert = savedAlert(alertId, error);
        setResult(alert ? { alert } : { error });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [alertId, hotelId, navigate]);

  const { alert, error } = result;
  if (!alert && !error) return <PageSpinner label={t('mobile.alert.opening')} />;
  return (
    <div className="flex flex-col gap-5">
      {error ? (
        <Alert tone="warning" title={t('mobile.alert.failed')}>
          {error.message}
        </Alert>
      ) : (
        <Card title={alert.title} description={formatDateTime(alert.occurredAt)}>
          {alert.body && <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{alert.body}</p>}
          {alert.link && (
            <PanelLink to={alert.link} className="mt-4 inline-flex min-h-11 items-center text-sm font-bold text-ink underline underline-offset-4">
              {t('mobile.alert.screen')}
            </PanelLink>
          )}
        </Card>
      )}
      <Link to="/uyarilar" className="inline-flex min-h-11 items-center self-start text-sm font-bold text-ink underline underline-offset-4">
        {t('mobile.alert.all')}
      </Link>
    </div>
  );
}
