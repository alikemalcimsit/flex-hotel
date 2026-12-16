import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { formatDuration, VIDEO_DIR, VIDEOS } from '../data/videos.js'

/**
 * FlexHotel tanıtım videoları: üstte büyük oynatıcı, altında 14 videonun listesi.
 *
 * Listeden seçilen video oynatıcıya gelir ve kendiliğinden başlar; ilk açılışta
 * hiçbir şey otomatik oynamaz (sesli video izinsiz başlamamalı). Videolar
 * `preload="none"`: sayfayı açan herkes 200 MB indirmesin diye yalnız kapak
 * yüklenir, video oynatılınca gelir.
 */
export default function VideoShowcase() {
  const [index, setIndex] = useState(0)
  const [autoPlay, setAutoPlay] = useState(false)
  const playerRef = useRef(null)
  const wrapRef = useRef(null)
  const active = VIDEOS[index]

  useEffect(() => {
    if (!autoPlay || !playerRef.current) return
    playerRef.current.play().catch(() => {})
  }, [index, autoPlay])

  function select(next) {
    setIndex(next)
    setAutoPlay(true)
    wrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const hasNext = index < VIDEOS.length - 1

  return (
    <div className="space-y-8">
      <div ref={wrapRef} className="scroll-mt-24">
        <div className="tpl-box overflow-hidden p-2">
          <video
            key={active.slug}
            ref={playerRef}
            className="aspect-video w-full rounded-xl bg-black"
            src={`${VIDEO_DIR}/${active.slug}.mp4`}
            poster={`${VIDEO_DIR}/${active.slug}.jpg`}
            controls
            playsInline
            preload="none"
          >
            Tarayıcınız video oynatmayı desteklemiyor.
          </video>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm text-ink-muted">
              {index + 1} / {VIDEOS.length} · {formatDuration(active.seconds)}
            </p>
            <h3 className="mt-1 text-2xl font-medium text-ink">{active.title}</h3>
            <p className="mt-1 max-w-2xl leading-relaxed text-ink-muted">{active.summary}</p>
          </div>
          {hasNext ? (
            <button type="button" className="tpl-btn shrink-0" onClick={() => select(index + 1)}>
              Sıradaki video
              <Icon name="arrowRight" className="h-5 w-5" />
            </button>
          ) : null}
        </div>
      </div>

      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {VIDEOS.map((video, i) => {
          const current = i === index
          return (
            <li key={video.slug}>
              <button
                type="button"
                onClick={() => select(i)}
                aria-pressed={current}
                aria-label={`${video.title} videosunu oynat (${formatDuration(video.seconds)})`}
                className={`tpl-box group block w-full overflow-hidden text-left transition duration-300 hover:bg-line-soft ${
                  current ? 'border-sec' : ''
                }`}
              >
                <span className="relative block">
                  <img
                    src={`${VIDEO_DIR}/${video.slug}.jpg`}
                    alt=""
                    loading="lazy"
                    width="960"
                    height="540"
                    className="aspect-video w-full object-cover"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition duration-300 group-hover:opacity-100">
                    <span className="rounded-full bg-sec p-3 text-white">
                      <Icon name="play" className="h-6 w-6" />
                    </span>
                  </span>
                  <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-2 py-0.5 text-xs text-white">
                    {formatDuration(video.seconds)}
                  </span>
                </span>
                <span className="block p-4">
                  <span className={`block text-sm ${current ? 'text-sec' : 'text-ink-muted'}`}>
                    {current ? 'Şimdi oynatıcıda' : `Video ${i + 1}`}
                  </span>
                  <span className="mt-1 block text-lg leading-snug text-ink">{video.title}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
