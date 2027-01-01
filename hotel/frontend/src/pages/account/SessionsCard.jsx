import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { SessionList } from '../../components/SessionList.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost } from '../../lib/api.js';
import { countText, securityKeys } from '../../lib/security.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Kişinin açık oturumları: Hesabım sayfası ve telefon uygulamasının ayarları (modül 73). */
export function SessionsCard() {
  const t = useT();
  const queryClient = useQueryClient();
  const [isConfirming, setIsConfirming] = useState(false);
  const query = useQuery({ queryKey: securityKeys.ownSessions, queryFn: () => api('/auth/sessions') });

  const refresh = () => queryClient.invalidateQueries({ queryKey: securityKeys.ownSessions });
  const closeOne = useMutation({
    mutationFn: (session) => apiDelete(`/auth/sessions/${session.id}`),
    onSuccess: () => toastSuccess(t('auth.sessions.closed')),
    onError: (error) => toastError(error.message),
    onSettled: refresh,
  });
  const closeOthers = useMutation({
    mutationFn: () => apiPost('/auth/sessions/close-others', {}),
    onSuccess: ({ closed }) => {
      setIsConfirming(false);
      toastSuccess(countText(t, 'auth.sessions.othersClosed', closed));
    },
    onSettled: refresh,
  });
  const hasOthers = (query.data?.items ?? []).some((session) => !session.isCurrent);

  return (
    <Card
      title={t('auth.sessions.title')}
      description={t('auth.sessions.description')}
      actions={
        hasOthers && (
          <Button variant="outline" size="sm" icon="logout" onClick={() => setIsConfirming(true)}>
            {t('auth.sessions.closeOthers')}
          </Button>
        )
      }
    >
      {query.data ? (
        <SessionList
          items={query.data.items}
          total={query.data.total}
          onClose={(session) => closeOne.mutate(session)}
          closingId={closeOne.isPending ? closeOne.variables.id : null}
        />
      ) : query.isError ? (
        <Alert
          tone="danger"
          title={t('auth.sessions.loadFailed')}
          action={
            <Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {query.error.message}
        </Alert>
      ) : (
        <p className="text-sm text-ink-muted">{t(query.fetchStatus === 'paused' ? 'components.fallback.offlineTitle' : 'common.loading')}</p>
      )}
      <ConfirmDialog
        open={isConfirming}
        title={t('auth.sessions.closeOthers')}
        message={t('auth.sessions.closeOthersConfirm')}
        confirmLabel={t('auth.sessions.closeOthers')}
        confirmIcon="logout"
        isPending={closeOthers.isPending}
        error={closeOthers.error}
        onConfirm={() => closeOthers.mutate()}
        onClose={() => {
          setIsConfirming(false);
          closeOthers.reset();
        }}
      />
    </Card>
  );
}
