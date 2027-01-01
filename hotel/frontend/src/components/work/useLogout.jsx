import { useState } from 'react';
import { useT } from '../../i18n/index.jsx';
import { isConnected } from '../../lib/connection.js';
import { countWork, sendWork } from '../../lib/offline/workQueue.js';
import { useAuthStore } from '../../store/auth.js';
import { ConfirmDialog } from '../ConfirmDialog.jsx';

/** Çıkmadan önce bekleyen işlerin gönderilmesine tanınan süre. */
const SEND_WAIT_MS = 4_000;

/** Kalan bekleyen iş sayısı; bağlantı varsa önce gönderilir. */
async function unsentCount() {
  if ((await countWork()) === 0) return 0;
  if (isConnected()) await Promise.race([sendWork(), new Promise((resolve) => setTimeout(resolve, SEND_WAIT_MS))]);
  return countWork();
}

/**
 * Çıkış düğmesi: gönderilmemiş iş varsa kişi bilmeden çıkmasın.
 * @param {() => void} [onDone] çıkıştan sonra
 */
export function useLogout(onDone = () => {}) {
  const t = useT();
  const [unsent, setUnsent] = useState(0);

  const leave = () => {
    setUnsent(0);
    useAuthStore.getState().logout();
    onDone();
  };
  return {
    requestLogout: async () => {
      const count = await unsentCount().catch(() => 0);
      if (count > 0) setUnsent(count);
      else leave();
    },
    logoutDialog: (
      <ConfirmDialog
        open={unsent > 0}
        title={t('components.work.logoutTitle')}
        message={t('components.work.logoutText', { count: unsent })}
        confirmLabel={t('components.work.logoutAnyway')}
        confirmIcon="logout"
        onConfirm={leave}
        onClose={() => setUnsent(0)}
      />
    ),
  };
}
