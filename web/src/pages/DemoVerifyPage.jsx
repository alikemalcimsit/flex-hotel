import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { verifyDemoToken } from '../lib/demoApi.js'

/**
 * E-postadaki doğrulama bağlantısının sayfası. Bağlantı açılınca hiçbir şey yapılmaz: demo yalnız düğmeye basınca kurulur
 * (e-posta tarayıcıları / güvenlik tarayıcıları bağlantıyı önceden gezer; GET ile tüketilseydi kullanıcı bağlantıyı yanmış
 * bulurdu). Parola yanıtta bir kez görünür.
 */
export default function DemoVerifyPage() {
  // Belirteç URL parçasında (#token=…): sunucuya, Referer'a ve proxy günlüklerine gitmez. Eski bağlantılar (?token=) da okunur.
  const [token, setToken] = useState('')
  const [ready, setReady] = useState(false)
  const [state, setState] = useState({ status: 'idle' })

  useEffect(() => {
    const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('token')
    const fromQuery = new URLSearchParams(window.location.search).get('token')
    // StrictMode efekti iki kez çalıştırır; ikinci çalışmada adres temizlenmiş olur, bulunan belirteç boşla ezilmemeli.
    const found = fromHash ?? fromQuery
    if (found) setToken(found)
    setReady(true)
    // Bu sayfadan çıkan istekler adresi taşımasın; adres çubuğundan da kaldırılır.
    const meta = document.createElement('meta')
    meta.name = 'referrer'
    meta.content = 'no-referrer'
    document.head.appendChild(meta)
    if (fromHash || fromQuery) window.history.replaceState(null, '', window.location.pathname)
    return () => meta.remove()
  }, [])

  async function open() {
    setState({ status: 'working' })
    try {
      setState({ status: 'done', result: await verifyDemoToken(token) })
    } catch (error) {
      setState({ status: 'error', message: error.message })
    }
  }

  if (state.status === 'done') {
    const { result } = state
    return (
      <section className="section-shell pt-28">
        <div className="section-inner max-w-2xl">
          <h1 className="section-heading mb-4">Demo oteliniz hazır</h1>
          <p className="mb-4 text-ink-muted">{result.hotelName} hesabınız açıldı. Giriş bilgilerinizi ayrıca e-postanıza da gönderdik.</p>
          <dl className="mb-6 grid gap-3 rounded-lg border border-line-soft bg-panel p-5 text-ink">
            <div><dt className="text-sm text-ink-muted">Giriş adresi</dt><dd><a className="underline" href={result.loginUrl}>{result.loginUrl}</a></dd></div>
            <div><dt className="text-sm text-ink-muted">E-posta</dt><dd>{result.email}</dd></div>
            <div><dt className="text-sm text-ink-muted">Geçici parola</dt><dd className="font-mono">{result.password}</dd></div>
            <div><dt className="text-sm text-ink-muted">Açık kalacağı tarih</dt><dd>{result.expiresAt.slice(0, 10)}</dd></div>
          </dl>
          <p className="mb-6 text-sm text-ink-muted">Bu parola bir daha gösterilmez; ilk girişte değiştirmenizi öneririz.</p>
          <a href={result.loginUrl} className="tpl-btn">Panele giriş yap</a>
        </div>
      </section>
    )
  }

  return (
    <section className="section-shell pt-28">
      <div className="section-inner max-w-2xl">
        <h1 className="section-heading mb-4">Demo hesabınızı doğrulayın</h1>
        {!ready ? null : token.length < 20 ? (
          <p className="mb-6 text-ink-muted">Bağlantı eksik görünüyor. E-postanızdaki bağlantıya yeniden tıklayın.</p>
        ) : (
          <>
            <p className="mb-6 text-ink-muted">Düğmeye bastığınızda demo otelinizi hazırlayıp giriş bilgilerinizi göstereceğiz. Birkaç saniye sürebilir.</p>
            {state.status === 'error' && <p role="alert" className="mb-4 rounded-lg border border-line-soft bg-panel p-3 text-ink">{state.message}</p>}
            <button type="button" className="tpl-btn" onClick={open} disabled={state.status === 'working'}>
              {state.status === 'working' ? 'Hazırlanıyor…' : 'Demoyu aç'}
            </button>
          </>
        )}
        <p className="mt-8"><Link to="/demo" className="text-ink-muted underline">Yeni demo iste</Link></p>
      </div>
    </section>
  )
}
