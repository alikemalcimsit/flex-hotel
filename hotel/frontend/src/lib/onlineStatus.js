import { useSyncExternalStore } from 'react';
import { isConnected, useConnection } from './connection.js';

function subscribe(onChange) {
  const stop = useConnection.subscribe(onChange);
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    stop();
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/** Bağlantı var mı: telefon / bilgisayar ağda ve sunucu cevap veriyor. */
export const useOnlineStatus = () => useSyncExternalStore(subscribe, isConnected, () => true);
