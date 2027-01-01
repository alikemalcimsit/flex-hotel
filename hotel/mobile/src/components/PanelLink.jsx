import { Link } from 'react-router-dom';
import { useT } from '@panel/i18n/index.jsx';
import { isConnected } from '@panel/lib/connection.js';
import { toastError } from '@panel/store/toast.js';
import { phonePathOf } from '../lib/panelPaths.js';

/**
 * Panel ekranına bağlantı. Telefonda karşılığı olan ekran uygulamanın içinde açılır; ötekiler ayrı paket olduğu için sayfa baştan
 * yüklenir, bağlantı yokken tarayıcının hata sayfası yerine nedeni söylenir.
 * @param {{ to: string } & React.AnchorHTMLAttributes<HTMLAnchorElement>} props
 */
export function PanelLink({ to, children, ...props }) {
  const t = useT();
  const phonePath = phonePathOf(to);
  if (phonePath) {
    return (
      <Link to={phonePath} {...props}>
        {children}
      </Link>
    );
  }
  return (
    <a
      href={to}
      onClick={(event) => {
        if (isConnected()) return;
        event.preventDefault();
        toastError(t('mobile.needsInternet'));
      }}
      {...props}
    >
      {children}
    </a>
  );
}
