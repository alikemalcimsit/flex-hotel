import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { useApprovalSummary } from '../../lib/approvals.js';
import { formatElapsed } from '../../lib/timeFormat.js';
import { useNow } from '../../lib/useNow.js';
import { ApprovalList } from './ApprovalList.jsx';

/** "En uzun bekleyen" yazısının tazelenmesi. */
const CLOCK_TICK_MS = 60_000;

/**
 * Bekleyen onaylar: özet kutuları ve en uzun bekleyenden başlayan liste.
 * Yetkisi olan satırdan tek tıkla onaylar / reddeder.
 */
export function PendingTab() {
  const t = useT();
  const summary = useApprovalSummary().data;
  const now = useNow(CLOCK_TICK_MS);
  const oldest = summary?.oldestPendingAt ? formatElapsed(summary.oldestPendingAt, now) : null;

  return (
    <ApprovalList view="PENDING">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryTile label={t('approvals.pending.pending')} value={summary?.pending} hint={t('approvals.pending.pendingHint')} icon="checkCheck" />
        <SummaryTile
          label={t('approvals.pending.expiringSoon')}
          value={summary?.expiringSoon}
          hint={t('approvals.pending.expiringSoonHint')}
          icon="alarm"
          tone={summary?.expiringSoon > 0 ? 'danger' : 'neutral'}
        />
        <SummaryTile
          label={t('approvals.pending.oldest')}
          value={summary ? (oldest ?? t('approvals.pending.none')) : undefined}
          hint={oldest ? t('approvals.pending.oldestHint') : t('approvals.pending.noneHint')}
          icon="clock"
          tone={summary?.pending > 0 ? 'warning' : 'neutral'}
        />
      </div>
    </ApprovalList>
  );
}
