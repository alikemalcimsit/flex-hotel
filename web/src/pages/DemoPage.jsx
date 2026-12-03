import { useState } from 'react'
import { Link } from 'react-router-dom'
import { COMPANY } from '../data/content.js'
import { browserDigest, demoApiUrl, fetchChallenge, solveChallenge, submitDemoRequest } from '../lib/demoApi.js'

const TEMPLATES = [
  ['BOUTIQUE', 'Butik otel'],
  ['CITY', 'Şehir oteli'],
  ['RESORT', 'Resort / tatil köyü'],
  ['DORMITORY', 'Öğrenci yurdu'],
  ['MARINA', 'Marina'],
  ['APARTMENT', 'Apart / rezidans'],
]
const BANDS = ['1-10', '11-30', '31-60', '61+']

const EMPTY = { name: '', email: '', phone: '', hotelName: '', templateKey: 'BOUTIQUE', roomsBand: '11-30', kvkk: false, website: '' }

/**
 * FlexHotel demo talebi: form → e-posta doğrulama → örnek veriyle dolu, 14 günlük deneme oteli. Robot koruması: görünmez
 * tuzak alan + tarayıcıda çözülen iş kanıtı (CAPTCHA yok, üçüncü taraf betik yok). Başarıda yalnız "e-postanızı kontrol
 * edin" denir; e-postanın kayıtlı olup olmadığı söylenmez.
 */
export default function DemoPage() {
  const [values, setValues] = useState(EMPTY)
  const [status, setStatus] = useState('idle')
  const [message, setMessage] = useState('')
  const unavailable = demoApiUrl() === null

  const set = (key) => (event) =>
    setValues((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }))

  async function submit(event) {
    event.preventDefault()
    setStatus('working')
    setMessage('')
    try {
      const challenge = await solveChallenge(await fetchChallenge(), browserDigest)
      await submitDemoRequest({ ...values, kvkk: values.kvkk === true ? true : undefined, challenge })
      setStatus('sent')
    } catch (error) {
      setStatus('idle')
      setMessage(error.message)
    }
  }

  if (status === 'sent') {
    return (
      <section className="section-shell pt-28">
        <div className="section-inner max-w-2xl">
          <h1 className="section-heading mb-4">E-postanızı kontrol edin</h1>
          <p className="mb-4 text-ink-muted">
            {values.email} adresine bir doğrulama bağlantısı gönderdik. Bağlantıya 24 saat içinde tıkladığınızda demo
            otelinizi hazırlayıp giriş bilgilerinizi göstereceğiz. E-posta birkaç dakika içinde gelmezse gereksiz
            klasörüne bakın.
          </p>
          <Link to="/" className="tpl-btn">Ana sayfaya dön</Link>
        </div>
      </section>
    )
  }

  const busy = status === 'working'
  return (
    <section className="section-shell pt-28">
      <div className="section-inner max-w-2xl">
        <p className="section-label shiny-sec">FlexHotel</p>
        <h1 className="section-heading mb-3">Ücretsiz demo hesabı açın</h1>
        <p className="mb-8 text-ink-muted">
          Kart gerekmez. Tesis türünüzü seçin, örnek odalar, fiyatlar ve rezervasyonlarla dolu kendi deneme otelinizi 14 gün
          kullanın. Dış bağlantılar (KBS, e-Fatura, sanal POS, SMS) demoda yalnız test ortamındadır.
        </p>

        {unavailable && (
          <p role="alert" className="mb-6 rounded-lg border border-line-soft bg-panel p-4 text-ink-muted">
            Demo formu şu an kapalı. Bize <a className="text-ink underline" href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a> adresinden
            yazın, hesabınızı elle açalım.
          </p>
        )}

        <form onSubmit={submit} className="flex flex-col gap-4" noValidate={false}>
          <label className="flex flex-col gap-1 text-sm text-ink-muted">Ad soyad
            <input className="tpl-input" name="name" autoComplete="name" required minLength={2} maxLength={120} value={values.name} onChange={set('name')} disabled={busy || unavailable} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm text-ink-muted">E-posta
              <input className="tpl-input" type="email" name="email" autoComplete="email" required maxLength={200} value={values.email} onChange={set('email')} disabled={busy || unavailable} />
            </label>
            <label className="flex flex-col gap-1 text-sm text-ink-muted">Telefon
              <input className="tpl-input" type="tel" name="phone" autoComplete="tel" required maxLength={30} value={values.phone} onChange={set('phone')} disabled={busy || unavailable} />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm text-ink-muted">Tesis adı
            <input className="tpl-input" name="hotelName" required minLength={2} maxLength={200} value={values.hotelName} onChange={set('hotelName')} disabled={busy || unavailable} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm text-ink-muted">Tesis türü
              <select className="tpl-input" name="templateKey" value={values.templateKey} onChange={set('templateKey')} disabled={busy || unavailable}>
                {TEMPLATES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm text-ink-muted">Oda sayısı
              <select className="tpl-input" name="roomsBand" value={values.roomsBand} onChange={set('roomsBand')} disabled={busy || unavailable}>
                {BANDS.map((band) => <option key={band} value={band}>{band}</option>)}
              </select>
            </label>
          </div>

          {/* Tuzak alan: insan görmez ve doldurmaz; botlar doldurur. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label>Web sitesi <input tabIndex={-1} autoComplete="off" name="website" value={values.website} onChange={set('website')} /></label>
          </div>

          <label className="flex items-start gap-3 text-sm text-ink-muted">
            <input type="checkbox" required className="mt-1" checked={values.kvkk} onChange={set('kvkk')} disabled={busy || unavailable} />
            <span>
              Kişisel verilerimin (ad, e-posta, telefon, tesis adı) demo hesabımı açmak ve benimle iletişim kurmak amacıyla işlenmesini,
              demo süresi bittikten 30 gün sonra anonimleştirileceğini okudum, kabul ediyorum.
            </span>
          </label>

          {message && <p role="alert" className="rounded-lg border border-line-soft bg-panel p-3 text-ink">{message}</p>}

          <button type="submit" className="tpl-btn self-start" disabled={busy || unavailable}>
            {busy ? 'Hazırlanıyor…' : 'Demo hesabı iste'}
          </button>
        </form>
      </div>
    </section>
  )
}
