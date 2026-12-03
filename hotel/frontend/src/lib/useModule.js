import { useAuthStore } from '../store/auth.js';
import { hasModuleKey } from './licensedModules.js';

/**
 * Lisans (modül 72): otelin bu modülü kullanabilir mi? Oturum modül listesini bilmiyorsa `true` (bkz. `licensedModules.js`).
 *
 * @example
 *   const hasPos = useModule('pos');
 * @param {string} key modül anahtarı (`hotel/contracts/modules.js`)
 */
export function useModule(key) {
  return useAuthStore((state) => hasModuleKey(state.modules, key));
}

/** Oturumdaki lisans özeti (`{ legacy, state, packageName, endsAt, daysLeft }`) ve açık modül listesi. */
export function useLicense() {
  const license = useAuthStore((state) => state.license);
  const modules = useAuthStore((state) => state.modules);
  return { license, modules };
}
