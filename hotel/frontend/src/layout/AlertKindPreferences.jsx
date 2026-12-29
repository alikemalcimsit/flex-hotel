import { useMutation, useQueryClient } from '@tanstack/react-query';
import { STAFF_ALERT_KINDS } from '@hotelos/hotel-contracts';
import { Checkbox } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { apiPut } from '../lib/api.js';
import { staffAlertKeys } from '../lib/notifications.js';
import { toastError } from '../store/toast.js';

/**
 * Hangi uyarı türleri gelsin: zilin ve telefon bildiriminin (modül 73) ortak tercihi.
 * @param {{ mutedKinds: string[], className?: string }} props
 */
export function AlertKindPreferences({ mutedKinds, className = '' }) {
  const t = useT();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (kinds) => apiPut('/staff-alerts/preferences', { mutedKinds: kinds }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: staffAlertKeys.all }),
    onError: (error) => toastError(error.message),
  });
  return (
    <fieldset className={`flex flex-col gap-3 ${className}`}>
      <legend className="sr-only">{t('layout.alertBell.kindsLegend')}</legend>
      <p className="text-xs text-ink-muted">{t('layout.alertBell.kindsHelp')}</p>
      {STAFF_ALERT_KINDS.map((kind) => (
        <Checkbox
          key={kind}
          id={`alert-kind-${kind}`}
          label={t(`layout.alertKind.${kind}`)}
          checked={!mutedKinds.includes(kind)}
          disabled={save.isPending}
          onChange={(event) => save.mutate(event.target.checked ? mutedKinds.filter((entry) => entry !== kind) : [...mutedKinds, kind])}
        />
      ))}
    </fieldset>
  );
}
