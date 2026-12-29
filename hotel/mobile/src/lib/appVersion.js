import { create } from 'zustand';

/**
 * Uygulamanın arka plan betiği ve sürümü (modül 73).
 *
 * Betiğin adresi sürümü taşır (`sw.js?v=…`): canlıda önümüzdeki Cloudflare `.js` dosyalarını saatlerce saklar, sabit adla yeni sürüm
 * telefonlara geç giderdi. Geçerli sürüm hiç saklanmayan `surum.json`'dan okunur.
 */

const SCOPE = '/mobil/';
/** Uygulama arka plandan her dönüşünde değil, en çok bu aralıkla yeni sürüme bakar. */
const CHECK_INTERVAL_MS = 60 * 60_000;

export const isWorkerSupported = import.meta.env.PROD && 'serviceWorker' in navigator;

/** Kurulmuş, devreye girmeyi bekleyen sürüm. */
export const useVersionStore = create(() => ({ /** @type {ServiceWorker | null} */ waiting: null }));

let isReloadWanted = false;
let checkedAt = 0;
/** @type {Promise<ServiceWorkerRegistration> | null} */
let current = null;

async function register() {
  const response = await fetch(`${SCOPE}surum.json`, { cache: 'no-store' });
  const { version } = await response.json();
  return navigator.serviceWorker.register(`${SCOPE}sw.js?v=${encodeURIComponent(version)}`, { scope: SCOPE });
}

/** Kayıtlı betik; bağlantı yoksa telefonda duran sürüm. @returns {Promise<ServiceWorkerRegistration>} */
export function appRegistration() {
  current ??= register().catch(async (error) => {
    current = null;
    const existing = await navigator.serviceWorker.getRegistration(SCOPE);
    if (!existing) throw error;
    return existing;
  });
  return current;
}

/** @param {ServiceWorker} worker */
export function activate(worker) {
  isReloadWanted = true;
  worker.postMessage({ type: 'ACTIVATE' });
}

/** @param {ServiceWorkerRegistration} registration */
function watch(registration) {
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      // İlk kurulumda beklenen eski sürüm yoktur.
      if (worker.state === 'installed' && navigator.serviceWorker.controller) useVersionStore.setState({ waiting: worker });
    });
  });
}

/** Uygulama açılırken bir kez. */
export async function startWorker() {
  if (!isWorkerSupported) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (isReloadWanted) window.location.reload();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - checkedAt < CHECK_INTERVAL_MS) return;
    checkedAt = Date.now();
    current = null;
    appRegistration().catch(() => {});
  });
  checkedAt = Date.now();
  try {
    const registration = await appRegistration();
    watch(registration);
    // Geçen sefer inmiş sürüm: kişi uygulamayı yeni açtı, kaybedeceği bir iş yok.
    if (registration.waiting && navigator.serviceWorker.controller) activate(registration.waiting);
  } catch {
    // Betik kurulamadıysa uygulama yine çalışır; bildirim kartı durumu söyler.
  }
}
