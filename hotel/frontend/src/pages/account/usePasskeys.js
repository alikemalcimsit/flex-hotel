import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPatch, apiPost } from '../../lib/api.js';
import { askChallenge, createPasskey, forgetOnDevice, isAlreadyOnDevice, isPromptClosed, passkeyMemory, signWithPasskey } from '../../lib/passkeys.js';
import { securityKeys } from '../../lib/security.js';
import { useAuthStore } from '../../store/auth.js';
import { toastSuccess } from '../../store/toast.js';

/** Kişinin yüz / parmak iziyle giren cihazları (modül 73). @param {{ enabled?: boolean }} [options] */
export const usePasskeys = ({ enabled = true } = {}) => useQuery({ queryKey: securityKeys.passkeys, queryFn: () => api('/auth/passkeys'), enabled });

function useSecurityWriter() {
  const queryClient = useQueryClient();
  /** Oturumun güvenlik bilgisi ve listeler. @param {{ passkey?: object | null, lockMinutes: number | null }} patch */
  return (patch) => {
    useAuthStore.getState().updateSecurity(patch);
    passkeyMemory.write(useAuthStore.getState().security);
    queryClient.invalidateQueries({ queryKey: securityKeys.passkeys });
    queryClient.invalidateQueries({ queryKey: securityKeys.ownSessions });
  };
}

/** Kayıt ayarları beş dakika geçerlidir. */
const STEP_FRESH_MS = 4 * 60_000;

/** Telefonun penceresi yeni bir dokunuş istiyor: şifre yazılırken önceki dokunuşun süresi geçti. */
class NeedsTapError extends Error {}
const assertTapped = () => {
  if (navigator.userActivation && !navigator.userActivation.isActive) throw new NeedsTapError();
};

/**
 * Bu cihazı ekler. Cihazda kayıt zaten varsa (çıkıp şifreyle girilmiş ya da anahtar iCloud ile gelmiş) yenisi açılmaz, o kayıt bu
 * oturuma bağlanır.
 *
 * `needsTap`: ayarlar hazır, pencere için bir dokunuş daha gerekiyor; ekran "Devam et" düğmesini gösterir ve aynı işi yeniden çağırır.
 */
export function useEnrolPasskey() {
  const t = useT();
  const save = useSecurityWriter();
  const [needsTap, setNeedsTap] = useState(false);
  /** @type {React.RefObject<{ at: number, link?: string[], question?: any, options?: any, challengeToken?: string } | null>} */
  const step = useRef(null);

  async function nextStep() {
    if (step.current && Date.now() - step.current.at < STEP_FRESH_MS) return step.current;
    const known = passkeyMemory.read()?.credentialId;
    return known ? { at: Date.now(), link: [known], question: await askChallenge() } : { at: Date.now(), ...(await apiPost('/auth/passkeys/options', {})) };
  }

  async function link({ link: ids, question }, lockMinutes) {
    assertTapped();
    try {
      const credential = await signWithPasskey(question, ids);
      return await apiPost('/auth/reauthenticate/passkey', { challengeToken: question.challengeToken, credential, lockMinutes });
    } catch (error) {
      // Kayıt telefondan ya da hesaptan silinmiş olabilir: bir sonraki dokunuş yeni kayıt açar.
      if (isPromptClosed(error) || error.code === 'PASSKEY_UNKNOWN') {
        passkeyMemory.clear();
        step.current = null;
      }
      throw error;
    }
  }

  const enrol = useMutation({
    /** @param {number | null} lockMinutes */
    mutationFn: async (lockMinutes) => {
      setNeedsTap(false);
      step.current = await nextStep();
      if (step.current.link) return link(step.current, lockMinutes);
      assertTapped();
      const { options, challengeToken } = step.current;
      let credential;
      try {
        credential = await createPasskey(options);
      } catch (error) {
        if (!isAlreadyOnDevice(error)) throw error;
        step.current = { at: Date.now(), link: options.excludeCredentials.map(({ id }) => id), question: await askChallenge() };
        return link(step.current, lockMinutes);
      }
      // Soru gönderilince tükenir; hata olursa baştan başlanır.
      step.current = null;
      return apiPost('/auth/passkeys', { challengeToken, credential, lockMinutes });
    },
    onSuccess: ({ passkey, lockMinutes }) => {
      step.current = null;
      save({ passkey, lockMinutes });
      toastSuccess(t('auth.passkey.added'));
    },
    onError: (error) => setNeedsTap(error instanceof NeedsTapError),
  });
  return { ...enrol, needsTap, error: enrol.error instanceof NeedsTapError ? null : enrol.error };
}

/** Bu cihazdaki uygulamanın kilit süresi. */
export function useSetAppLock() {
  const save = useSecurityWriter();
  return useMutation({ mutationFn: (minutes) => apiPatch('/auth/app-lock', { minutes }), onSuccess: ({ lockMinutes }) => save({ lockMinutes }) });
}

/** Cihazı hesaptan kaldırır. */
export function useRemovePasskey() {
  const save = useSecurityWriter();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ id: string, isCurrent: boolean }} passkey */
    mutationFn: ({ id }) => apiDelete(`/auth/passkeys/${id}`),
    onSuccess: (_, { isCurrent }) => {
      if (!isCurrent) {
        queryClient.invalidateQueries({ queryKey: securityKeys.passkeys });
        queryClient.invalidateQueries({ queryKey: securityKeys.ownSessions });
        return;
      }
      const credentialId = useAuthStore.getState().security?.passkey?.credentialId;
      save({ passkey: null, lockMinutes: null });
      if (credentialId) forgetOnDevice(credentialId);
    },
  });
}
