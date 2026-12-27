import { Icon } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';

/**
 * Aynı odada kalan diğer misafirler (paket C); paylaşılmıyorsa hiçbir şey çizmez.
 * @param {{ sharers?: string[], className?: string }} props
 */
export function SharersLine({ sharers, className = '' }) {
  const t = useT();
  if (!sharers?.length) return null;
  return (
    <span className={`flex items-center gap-1 text-xs text-ink-muted ${className}`}>
      <Icon name="users" className="size-3.5 shrink-0" />
      {t('stay.share.with', { names: sharers.join(', ') })}
    </span>
  );
}
