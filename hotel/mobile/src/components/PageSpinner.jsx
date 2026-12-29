import { Spinner } from '@hotelos/ui';
import { useT } from '@panel/i18n/index.jsx';

/** @param {{ label?: string }} props */
export function PageSpinner({ label }) {
  const t = useT();
  return <Spinner label={label ?? t('common.pageLoading')} className="py-20" />;
}
