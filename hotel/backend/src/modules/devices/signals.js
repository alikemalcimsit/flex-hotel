/**
 * Kuyruk sinyalleri (modül 62): yeni komut sıraya girince bekleyen köprünün uzun beklemesi hemen uyandırılır, köprüsüz
 * (Test) cihazlar için bulut çalıştırıcısı tetiklenir. Süreç içi; birden çok sunucu örneğinde köprü en geç bekleme
 * süresinin sonunda (≤ 5 sn'lik denetim aralığı) zaten yeniden sorar.
 */

/** @type {Map<string, Set<() => void>>} */
const waiters = new Map();
/** @type {() => void} */
let cloudKick = () => {};

/** Bulut çalıştırıcısının tetiği (dispatcher bağlar; döngüsel içe aktarmayı önler). @param {() => void} fn */
export function onCloudQueued(fn) {
  cloudKick = fn;
}

/**
 * Köprü için iş gelene ya da süre dolana kadar bekler.
 * @param {string} bridgeId @param {number} ms @returns {Promise<void>}
 */
export function waitForWork(bridgeId, ms) {
  return new Promise((resolve) => {
    const set = waiters.get(bridgeId) ?? new Set();
    waiters.set(bridgeId, set);
    const done = () => {
      clearTimeout(timer);
      set.delete(done);
      if (set.size === 0) waiters.delete(bridgeId);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref?.();
    set.add(done);
  });
}

/** @param {string} bridgeId */
export function wakeBridge(bridgeId) {
  for (const done of [...(waiters.get(bridgeId) ?? [])]) done();
}

/**
 * Sıraya giren komutların cihazlarına haber ver.
 * @param {Array<{ bridgeId: string | null }>} devices
 */
export function signalQueued(devices) {
  let cloud = false;
  for (const device of devices) {
    if (device.bridgeId) wakeBridge(device.bridgeId);
    else cloud = true;
  }
  if (cloud) cloudKick();
}
