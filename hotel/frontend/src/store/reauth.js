import { create } from 'zustand';

/**
 * Hassas işlem öncesi şifre sorusu (modül 71). `lib/api.js` sunucudan `REAUTH_REQUIRED` alınca `requestReauth()` çağırır;
 * pencereyi `components/ReauthHost.jsx` çizer. Aynı anda birkaç istek düşerse hepsi tek pencereyi bekler.
 */

/** @type {{ promise: Promise<boolean>, resolve: (confirmed: boolean) => void } | null} */
let waiting = null;

export const useReauthStore = create(() => ({ isOpen: false }));

/** @returns {Promise<boolean>} şifre doğrulandıysa true, vazgeçildiyse false */
export function requestReauth() {
  if (!waiting) {
    let resolve;
    const promise = new Promise((done) => {
      resolve = done;
    });
    waiting = { promise, resolve };
    useReauthStore.setState({ isOpen: true });
  }
  return waiting.promise;
}

/** Pencerenin sonucu. @param {boolean} confirmed */
export function finishReauth(confirmed) {
  const current = waiting;
  waiting = null;
  useReauthStore.setState({ isOpen: false });
  current?.resolve(confirmed);
}
