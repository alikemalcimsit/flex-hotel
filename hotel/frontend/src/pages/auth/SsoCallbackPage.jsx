import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { SSO_PROVIDER_LABELS } from '@hotelos/hotel-contracts';
import { Spinner } from '@hotelos/ui';
import { SecondFactorForm } from '../../components/SecondFactorForm.jsx';
import { useT } from '../../i18n/index.jsx';
import { AuthLayout, localePick } from '../../layout/AuthLayout.jsx';
import { apiPost } from '../../lib/api.js';
import { safeReturnTo } from '../../lib/returnTo.js';
import { ssoAnswerOf, ssoErrorText, takeSsoFlow } from '../../lib/ssoFlow.js';
import { useAuthStore } from '../../store/auth.js';
import { useFinishLogin } from './useFinishLogin.js';

/**
 * Google / Microsoft'tan dönüş (`/giris/kurumsal?code=…&state=…`, modül 71). Kod tek kullanımlıktır: bir kez gönderilir, adres
 * hemen temizlenir ki yenileme ya da geri tuşu aynı kodu bir daha göndermesin. Hata adresin durumunda durur: dil değişince
 * sayfa yeniden kurulur, ileti yeni dilde yine görünür.
 */
export function SsoCallbackPage() {
  const t = useT();
  const navigate = useNavigate();
  const { pathname, search, state } = useLocation();
  const finish = useFinishLogin();
  const [challengeToken, setChallengeToken] = useState(null);
  const isHandled = useRef(false);
  const from = state?.from;
  const failure = state?.failure ?? null;

  /** @param {{ code?: string, message?: string, details?: object }} error @param {unknown} returnTo */
  const fail = ({ code, message, details }, returnTo) => navigate(pathname, { replace: true, state: { from: returnTo, failure: { code, message, details } } });

  const complete = useMutation({
    mutationFn: ({ body }) => apiPost('/auth/sso/callback', body),
    onSuccess: (data, { returnTo }) => (data.twoFactorRequired ? setChallengeToken(data.challengeToken) : finish(data, returnTo)),
    onError: (error, { returnTo }) => fail(error, returnTo),
  });

  function handleAnswer() {
    const answer = ssoAnswerOf(search, Boolean(useAuthStore.getState().accessToken));
    if (answer.isDone) return navigate(safeReturnTo(from), { replace: true });
    const flow = takeSsoFlow(answer.state);
    if (flow?.isLocalePicked) localePick.mark();
    if (answer.failure) return fail({ code: answer.failure }, flow?.from);
    if (!flow) return fail({ code: 'EXPIRED' });
    navigate(pathname, { replace: true, state: { from: flow.from } });
    return complete.mutate({ body: { flowToken: flow.flowToken, code: answer.code, state: answer.state }, returnTo: flow.from });
  }

  useEffect(() => {
    if (isHandled.current || failure) return;
    isHandled.current = true;
    handleAnswer();
  });

  return (
    <AuthLayout>
      {challengeToken ? (
        <SecondFactorForm
          onSubmit={async (code) => finish(await apiPost('/auth/login/two-factor', { challengeToken, code }), from)}
          onRestart={(message) => {
            if (!message) return navigate('/login', { replace: true, state: { from } });
            setChallengeToken(null);
            return fail({ message }, from);
          }}
        />
      ) : failure ? (
        <div role="alert">
          <h2 className="text-[1.6rem] font-bold leading-tight text-ink">{t('auth.login.failed')}</h2>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft [overflow-wrap:anywhere]">{ssoErrorText(t, failure, SSO_PROVIDER_LABELS)}</p>
          <Link to="/login" replace state={{ from }} className="mt-7 inline-block text-sm font-semibold text-ink underline underline-offset-4">
            {t('auth.forgot.backToLogin')}
          </Link>
        </div>
      ) : (
        <Spinner label={t('auth.login.submitting')} className="py-12" />
      )}
    </AuthLayout>
  );
}
