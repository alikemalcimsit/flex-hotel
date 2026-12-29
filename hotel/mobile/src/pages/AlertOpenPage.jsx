import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Card } from '@hotelos/ui';
import { useT } from '@panel/i18n/index.jsx';
import { api, apiPost } from '@panel/lib/api.js';
import { consumeSwitchFlag, switchHotel } from '@panel/lib/chain.js';
import { formatDateTime } from '@panel/lib/format.js';
import { useAuthStore } from '@panel/store/auth.js';
import { PageSpinner } from '../components/PageSpinner.jsx';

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

/** Bildirime ya da listedeki uyarıya dokununca: ilgili panel ekranı doğrudan açılır, ekranı olmayan uyarı burada okunur. */
export function AlertOpenPage() {
  const t = useT();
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
        if (alert.link) window.location.replace(alert.link);
        else setResult({ alert });
      },
      (error) => isCurrent && setResult({ error }),
    );
    return () => {
      isCurrent = false;
    };
  }, [alertId, hotelId]);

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
        </Card>
      )}
      <Link to="/uyarilar" className="inline-flex min-h-11 items-center self-start text-sm font-bold text-ink underline underline-offset-4">
        {t('mobile.alert.all')}
      </Link>
    </div>
  );
}
