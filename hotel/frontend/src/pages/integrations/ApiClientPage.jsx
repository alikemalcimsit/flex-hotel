import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MAX_ACTIVE_API_KEYS_PER_CLIENT, MAX_WEBHOOKS_PER_CLIENT } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Icon } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPatch, apiPost } from '../../lib/api.js';
import { CLIENT_STATUS_TONES, KEY_STATE_TONES, WEBHOOK_STATUS_TONES, integrationKeys, useApiClient, useIntegrationTime } from '../../lib/integrations.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ApiClientDialog } from './ApiClientDialog.jsx';
import { ApiKeyDialog } from './ApiKeyDialog.jsx';
import { SecretReveal } from './SecretReveal.jsx';
import { WebhookDialog } from './WebhookDialog.jsx';


/**
 * Uygulama kartı (modül 61): ayarlar, anahtarlar (önek, kapsam, son kullanım, iptal) ve webhook abonelikleri (durum,
 * son 24 saatin teslimatları, duraklat / aç, deneme gönder, sır yenile, sil). Anahtar ve sır yalnız oluştururken bir
 * kez gösterilir.
 */
export function ApiClientPage() {
  const t = useT();
  const { clientId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const can = useCan();
  const formatTime = useIntegrationTime();
  const query = useApiClient(clientId);
  const [dialog, setDialog] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [revealed, setRevealed] = useState(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: integrationKeys.all });
  const action = useMutation({
    mutationFn: async ({ kind, target }) => {
      const client = query.data;
      const base = `/integrations/clients/${client.id}`;
      if (kind === 'toggle-client') return apiPatch(base, { expectedUpdatedAt: client.updatedAt, status: client.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE' });
      if (kind === 'delete-client') return api(base, { method: 'DELETE', body: JSON.stringify({ expectedUpdatedAt: client.updatedAt }) });
      if (kind === 'revoke-key') return apiPost(`${base}/keys/${target.id}/revoke`, {});
      if (kind === 'toggle-webhook') return apiPatch(`${base}/webhooks/${target.id}`, { expectedUpdatedAt: target.updatedAt, status: target.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' });
      if (kind === 'test-webhook') return apiPost(`${base}/webhooks/${target.id}/test`, {});
      if (kind === 'rotate-webhook') return apiPost(`${base}/webhooks/${target.id}/rotate-secret`, { expectedUpdatedAt: target.updatedAt });
      if (kind === 'delete-webhook') return api(`${base}/webhooks/${target.id}`, { method: 'DELETE', body: JSON.stringify({ expectedUpdatedAt: target.updatedAt }) });
      throw new Error(`bilinmeyen işlem: ${kind}`);
    },
    onSuccess: (result, { kind }) => {
      setConfirm(null);
      refresh();
      if (kind === 'delete-client') {
        toastSuccess(t('integrations.client.deleted'));
        navigate('/entegrasyonlar/uygulamalar');
        return;
      }
      if (kind === 'rotate-webhook') setRevealed(result.secret);
      const messages = {
        'toggle-client': result?.status === 'ACTIVE' ? t('integrations.client.enabled') : t('integrations.client.disabled'),
        'revoke-key': t('integrations.client.keyRevoked'),
        'toggle-webhook': result?.status === 'ACTIVE' ? t('integrations.client.webhookResumed') : t('integrations.client.webhookPaused'),
        'test-webhook': t('integrations.client.testQueued'),
        'rotate-webhook': t('integrations.client.secretRotated'),
        'delete-webhook': t('integrations.client.webhookDeleted'),
      };
      if (messages[kind]) toastSuccess(messages[kind]);
    },
    onError: (error) => {
      if (error.code === 'STALE_WRITE') refresh();
      toastError(error.code === 'STALE_WRITE' ? t('integrations.client.stale') : error.message);
    },
  });

  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink />
        <QueryFallback query={query} errorTitle={t('integrations.client.loadFailed')} />
      </div>
    );
  }

  const client = query.data;
  const canManage = can(PERMISSIONS.INTEGRATIONS_MANAGE);
  const busy = action.isPending;
  const run = (kind, target) => action.mutate({ kind, target });
  const activeKeys = client.keys.filter((key) => key.state === 'ACTIVE').length;

  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <PageHeader
        title={client.name}
        description={client.description ?? t('integrations.client.noDescription')}
        actions={
          canManage && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon="pencil" onClick={() => setDialog({ kind: 'client' })} disabled={busy}>{t('integrations.common.edit')}</Button>
              <Button variant="outline" icon={client.status === 'ACTIVE' ? 'lock' : 'check'} onClick={() => (client.status === 'ACTIVE' ? setConfirm({ kind: 'toggle-client' }) : run('toggle-client'))} disabled={busy}>
                {client.status === 'ACTIVE' ? t('integrations.client.disable') : t('integrations.client.enable')}
              </Button>
              <Button variant="ghost" icon="trash" onClick={() => setConfirm({ kind: 'delete-client' })} disabled={busy}>{t('integrations.common.delete')}</Button>
            </div>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
        <Badge tone={CLIENT_STATUS_TONES[client.status]}>{t(`integrations.clientStatus.${client.status}`, client.status)}</Badge>
        <span>{t('integrations.client.ratePerMinute', { count: client.rateLimitPerMinute })}</span>
        <span aria-hidden>·</span>
        <span>{t(`integrations.booking.${client.bookingStatus}`, client.bookingStatus)}</span>
        {client.contactEmail && (
          <>
            <span aria-hidden>·</span>
            <span>{client.contactEmail}</span>
          </>
        )}
      </div>
      {client.status !== 'ACTIVE' && <Alert tone="warning" title={t('integrations.client.offTitle')}>{t('integrations.client.offBody')}</Alert>}

      <Card
        title={t('integrations.client.keysTitle')}
        description={t('integrations.client.keysDescription', { max: MAX_ACTIVE_API_KEYS_PER_CLIENT })}
        actions={canManage && <Button icon="key" onClick={() => setDialog({ kind: 'key' })} disabled={busy || activeKeys >= MAX_ACTIVE_API_KEYS_PER_CLIENT}>{t('integrations.client.newKey')}</Button>}
      >
        {client.keys.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('integrations.client.noKeys')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {client.keys.map((key) => (
              <li key={key.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{key.name}</span>
                    <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-xs text-ink-soft">{key.display}</code>
                    <Badge tone={KEY_STATE_TONES[key.state]}>{t(`integrations.keyState.${key.state}`, key.state)}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted [overflow-wrap:anywhere]">
                    {key.scopes.map((scope) => t(`integrations.scope.${scope}`, scope)).join(' · ')}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {key.lastUsedAt
                      ? key.lastUsedIp
                        ? t('integrations.client.lastUsedIp', { time: formatTime(key.lastUsedAt), ip: key.lastUsedIp })
                        : t('integrations.client.lastUsed', { time: formatTime(key.lastUsedAt) })
                      : t('integrations.client.lastUsedNever')}
                    {key.expiresAt && t(key.state === 'EXPIRED' ? 'integrations.client.expired' : 'integrations.client.expires', { time: formatTime(key.expiresAt) })}
                    {key.revokedAt && t('integrations.client.revokedAt', { time: formatTime(key.revokedAt), user: key.revokedBy })}
                  </p>
                </div>
                {canManage && key.state !== 'REVOKED' && (
                  <Button variant="ghost" size="sm" icon="trash" onClick={() => setConfirm({ kind: 'revoke-key', target: key })} disabled={busy}>
                    {t('integrations.common.revoke')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title={t('integrations.client.webhooksTitle')}
        description={t('integrations.client.webhooksDescription', { max: MAX_WEBHOOKS_PER_CLIENT })}
        actions={canManage && <Button icon="plus" onClick={() => setDialog({ kind: 'webhook' })} disabled={busy || client.subscriptions.length >= MAX_WEBHOOKS_PER_CLIENT}>{t('integrations.client.newWebhook')}</Button>}
      >
        {client.subscriptions.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('integrations.client.noWebhooks')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {client.subscriptions.map((subscription) => (
              <li key={subscription.id} className="flex flex-col gap-3 py-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink [overflow-wrap:anywhere]">{subscription.url}</span>
                      <Badge tone={WEBHOOK_STATUS_TONES[subscription.status]}>{t(`integrations.webhookStatus.${subscription.status}`, subscription.status)}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">{subscription.events.map((type) => t(`integrations.event.${type}`, type)).join(' · ')}</p>
                    <p className="text-xs text-ink-muted">
                      {t('integrations.client.last24h', {
                        succeeded: subscription.last24h.SUCCEEDED ?? 0,
                        waiting: (subscription.last24h.RETRYING ?? 0) + (subscription.last24h.PENDING ?? 0),
                        failed: subscription.last24h.FAILED ?? 0,
                      })}
                      {subscription.lastSuccessAt && t('integrations.client.lastSuccess', { time: formatTime(subscription.lastSuccessAt) })}
                    </p>
                    {subscription.previousSecretValidUntil && <p className="text-xs text-info-ink">{t('integrations.client.previousSecret', { time: formatTime(subscription.previousSecretValidUntil) })}</p>}
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap gap-1.5">
                      <Button variant="outline" size="sm" icon="send" onClick={() => run('test-webhook', subscription)} disabled={busy || subscription.status !== 'ACTIVE' || client.status !== 'ACTIVE'}>{t('integrations.client.sendTest')}</Button>
                      <Button variant="outline" size="sm" icon={subscription.status === 'ACTIVE' ? 'clock' : 'play'} onClick={() => run('toggle-webhook', subscription)} disabled={busy}>
                        {subscription.status === 'ACTIVE' ? t('integrations.client.pause') : t('integrations.client.resume')}
                      </Button>
                      <Button variant="ghost" size="sm" icon="pencil" onClick={() => setDialog({ kind: 'webhook', subscription })} disabled={busy}>{t('integrations.common.edit')}</Button>
                      <Button variant="ghost" size="sm" icon="rotateCcw" onClick={() => setConfirm({ kind: 'rotate-webhook', target: subscription })} disabled={busy}>{t('integrations.client.rotateSecret')}</Button>
                      <Button variant="ghost" size="sm" icon="trash" onClick={() => setConfirm({ kind: 'delete-webhook', target: subscription })} disabled={busy}>{t('integrations.common.delete')}</Button>
                    </div>
                  )}
                </div>
                {subscription.status === 'DISABLED' && (
                  <Alert tone="danger" title={t('integrations.client.disabledTitle')}>
                    {subscription.disabledReason} {t('integrations.client.disabledBody')}
                  </Alert>
                )}
                {subscription.status === 'ACTIVE' && subscription.consecutiveFailures > 0 && (
                  <Alert tone="warning" title={t('integrations.client.failingTitle')}>
                    {t('integrations.client.failingBody', { count: subscription.consecutiveFailures, time: formatTime(subscription.failingSince) })}{' '}
                    <Link className="font-semibold underline" to={`/entegrasyonlar/teslimatlar?subscriptionId=${subscription.id}`}>{t('integrations.client.viewDeliveries')}</Link>
                  </Alert>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {dialog?.kind === 'client' && <ApiClientDialog client={client} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'key' && <ApiKeyDialog client={client} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'webhook' && <WebhookDialog client={client} subscription={dialog.subscription} onClose={() => setDialog(null)} />}
      {revealed && (
        <SecretReveal
          title={t('integrations.client.newSecretTitle')}
          label={t('integrations.common.signingSecret')}
          value={revealed}
          hint={t('integrations.client.newSecretHint')}
          onClose={() => setRevealed(null)}
        />
      )}

      <ConfirmDialog
        open={confirm?.kind === 'toggle-client'}
        title={t('integrations.client.disableTitle')}
        message={t('integrations.client.disableMessage')}
        confirmLabel={t('integrations.client.disable')}
        confirmIcon="lock"
        onConfirm={() => run('toggle-client')}
        onClose={() => setConfirm(null)}
        isPending={busy}
      />
      <ConfirmDialog
        open={confirm?.kind === 'delete-client'}
        title={t('integrations.client.deleteTitle')}
        message={t('integrations.client.deleteMessage')}
        confirmLabel={t('integrations.common.delete')}
        onConfirm={() => run('delete-client')}
        onClose={() => setConfirm(null)}
        isPending={busy}
      />
      <ConfirmDialog
        open={confirm?.kind === 'revoke-key'}
        title={t('integrations.client.revokeTitle')}
        message={t('integrations.client.revokeMessage', { name: confirm?.target?.name ?? '', display: confirm?.target?.display ?? '' })}
        confirmLabel={t('integrations.common.revoke')}
        onConfirm={() => run('revoke-key', confirm.target)}
        onClose={() => setConfirm(null)}
        isPending={busy}
      />
      <ConfirmDialog
        open={confirm?.kind === 'rotate-webhook'}
        title={t('integrations.client.rotateTitle')}
        message={t('integrations.client.rotateMessage')}
        confirmLabel={t('integrations.common.rotate')}
        confirmVariant="primary"
        confirmIcon="rotateCcw"
        onConfirm={() => run('rotate-webhook', confirm.target)}
        onClose={() => setConfirm(null)}
        isPending={busy}
      />
      <ConfirmDialog
        open={confirm?.kind === 'delete-webhook'}
        title={t('integrations.client.deleteWebhookTitle')}
        message={t('integrations.client.deleteWebhookMessage')}
        confirmLabel={t('integrations.common.delete')}
        onConfirm={() => run('delete-webhook', confirm.target)}
        onClose={() => setConfirm(null)}
        isPending={busy}
      />
    </div>
  );
}

function BackLink() {
  const t = useT();
  return (
    <Link to="/entegrasyonlar/uygulamalar" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-ink">
      <Icon name="arrowLeft" className="size-4" />
      {t('integrations.client.back')}
    </Link>
  );
}

