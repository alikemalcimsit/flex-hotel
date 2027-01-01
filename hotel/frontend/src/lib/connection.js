import { create } from 'zustand';
import { API_URL } from './apiCore.js';

/**
 * Sunucuya ulaşılıyor mu? Telefonun "internet var" demesi yetmez: otelin kablosuzuna bağlı ama internet kesik olabilir. Bir istek
 * cevapsız kalınca sunucuya kısa bir yoklama gider; o da dönmezse bağlantı yok sayılır ve dönene kadar yoklanır.
 */

const PROBE_TIMEOUT_MS = 5_000;
const PROBE_INTERVAL_MS = 10_000;

export const useConnection = create(() => ({ isReachable: true }));

/** @type {ReturnType<typeof setTimeout> | null} */
let timer = null;
let isProbing = false;

const settle = (isReachable) => {
  if (useConnection.getState().isReachable !== isReachable) useConnection.setState({ isReachable });
};

async function probe() {
  if (isProbing) return;
  isProbing = true;
  clearTimeout(timer);
  try {
    // Hangi cevabın geldiği önemsiz: cevap geldiyse yol açık.
    await fetch(`${API_URL}/health`, { cache: 'no-store', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    settle(true);
  } catch {
    settle(false);
    timer = setTimeout(probe, PROBE_INTERVAL_MS);
    // Testte süreci açık tutmasın (tarayıcıda yok).
    timer.unref?.();
  } finally {
    isProbing = false;
  }
}

/** Sunucudan cevap geldi. */
export function reportAnswer() {
  if (useConnection.getState().isReachable) return;
  clearTimeout(timer);
  settle(true);
}

/** İstek cevapsız kaldı. */
export const reportNoAnswer = () => {
  probe();
};

/** Şu an istek atmaya değer mi? */
export const isConnected = () => globalThis.navigator?.onLine !== false && useConnection.getState().isReachable;

// Telefon ağa yeniden bağlandı: sıradaki yoklama beklenmez.
globalThis.addEventListener?.('online', () => {
  if (!useConnection.getState().isReachable) probe();
});
