import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiDelete, apiPost, apiPut } from '@panel/lib/api.js';
import { isAppWindow } from '@panel/lib/appWindow.js';
import { useAuthStore } from '@panel/store/auth.js';
import { appRegistration, isWorkerSupported } from './appVersion.js';
import { isAppleHandheld } from './device.js';
import { PUSH, keyBytes, pushOwner, pushStateOf, sameKey } from './pushState.js';

/**
 * Bu telefonun bildirim kaydı (modül 73). Kaydın iki ucu var: tarayıcı ve sunucu. İkisi de sorgu önbelleğindedir; kişi değişince
 * birlikte boşalır.
 */

const pushKeys = Object.freeze({ all: ['push'], server: ['push', 'server'], device: ['push', 'device'] });
const isSupported = isWorkerSupported && 'PushManager' in window && 'Notification' in window;
const needsInstall = isAppleHandheld() && !isAppWindow();
const owner = pushOwner(window.localStorage);

async function readDevice() {
  const registration = await appRegistration();
  const subscription = await registration.pushManager.getSubscription();
  return { endpoint: subscription?.endpoint ?? null, key: subscription?.options.applicationServerKey ?? null, permission: Notification.permission };
}

/** Telefonun bildirim servisine ilk kaydı uzayabilir; bu süreden sonra beklenmez. Kayıt arkada biterse ikinci deneme hemen geçer. */
const SUBSCRIBE_TIMEOUT_MS = 30_000;

/** @template T @param {Promise<T>} work @returns {Promise<T>} */
const withinTimeout = (work) => {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Bildirim servisi cevap vermedi')), SUBSCRIBE_TIMEOUT_MS);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
};

/** Tarayıcıda kayıt açar (varsa kullanır) ve sunucuya bildirir. @param {string} publicKey */
async function registerDevice(publicKey) {
  const { pushManager } = await appRegistration();
  const applicationServerKey = keyBytes(publicKey);
  const existing = await pushManager.getSubscription();
  // Sunucunun anahtarı değiştiyse eski kayıt artık bildirim alamaz.
  if (existing && !sameKey(existing.options.applicationServerKey, applicationServerKey)) await existing.unsubscribe();
  const { endpoint, keys } = (await withinTimeout(pushManager.subscribe({ userVisibleOnly: true, applicationServerKey }))).toJSON();
  await apiPut('/push/subscription', { endpoint, keys });
}

/** Bildirimin durumu ve düğmeleri. */
export function usePush() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);
  const server = useQuery({ queryKey: pushKeys.server, queryFn: () => api('/push') });
  // İzin telefonun ayarlarından değişmiş olabilir: uygulamaya her dönüşte yeniden bakılır.
  const device = useQuery({ queryKey: pushKeys.device, queryFn: readDevice, enabled: isSupported, retry: false, staleTime: 0, refetchOnWindowFocus: true });

  const publicKey = server.data?.publicKey ?? null;
  const isCurrentKey = Boolean(publicKey && device.data && sameKey(device.data.key, keyBytes(publicKey)));
  const state = pushStateOf({
    isSupported: isSupported && !device.isError,
    needsInstall,
    permission: device.data?.permission ?? null,
    deviceEndpoint: device.data ? (isCurrentKey ? device.data.endpoint : null) : undefined,
    server: server.data,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: pushKeys.all });

  const turnOn = useMutation({
    mutationFn: async () => {
      // iPhone izin penceresini yalnız dokunuşun hemen ardından açar: önünde başka bekleme olmamalı.
      if ((await Notification.requestPermission()) !== 'granted') return false;
      await registerDevice(publicKey);
      owner.write(userId);
      return true;
    },
    onSettled: refresh,
  });
  const turnOff = useMutation({
    mutationFn: async () => {
      owner.write(null);
      await apiDelete('/push/subscription');
      const registration = await appRegistration();
      await (await registration.pushManager.getSubscription())?.unsubscribe();
    },
    onSettled: refresh,
  });
  const savePreferences = useMutation({
    mutationFn: (preferences) => apiPut('/push/preferences', preferences),
    onMutate: (preferences) => queryClient.setQueryData(pushKeys.server, (current) => current && { ...current, preferences }),
    onError: refresh,
  });
  const sendTest = useMutation({ mutationFn: () => apiPost('/push/test', {}), onError: refresh });

  return { state, server, publicKey, turnOn, turnOff, savePreferences, sendTest };
}

/**
 * Bildirimi bu telefonda açmış kişinin kaydı düştüyse (yeniden girdi, tarayıcı adresi yeniledi, sunucunun anahtarı değişti) sormadan
 * yeniler. Telefona başka biri girdiyse dokunmaz. Uygulamanın kabuğunda bir kez çağrılır.
 */
export function usePushRenewal() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);
  const { state, publicKey } = usePush();
  /** Aynı kişi ve anahtarla bir kez denenir: sunucu reddediyorsa döngüye girmesin. */
  const tried = useRef('');

  useEffect(() => {
    const attempt = `${userId}|${publicKey}`;
    if (state !== PUSH.OFF || !publicKey || Notification.permission !== 'granted' || owner.read() !== userId || tried.current === attempt) return;
    tried.current = attempt;
    registerDevice(publicKey)
      .then(() => queryClient.invalidateQueries({ queryKey: pushKeys.all }))
      .catch(() => {});
  }, [state, publicKey, userId, queryClient]);
}
