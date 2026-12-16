import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import VideoPlayer from './VideoPlayer.jsx'
import { CATEGORIES, formatDuration, VIDEO_DIR, VIDEOS } from '../data/videos.js'

const labelOf = (key) => CATEGORIES.find((c) => c.key === key)?.label ?? ''
const inCategory = (key) => VIDEOS.filter((v) => v.category === key)

/**
 * FlexHotel tanıtım videoları: üstte sitenin kendi oynatıcısı, altında bölüm
 * sekmeleri ve o bölümün videoları.
 *
 * Listeden seçilen video oynatıcıya gelir ve kendiliğinden başlar; ilk açılışta
 * hiçbir şey otomatik oynamaz (sesli video izinsiz başlamamalı). Seçimden sonra
 * odak oynatıcıya geçer: boşluk tuşu listedeki kartı yeniden tıklamak yerine
 * videoyu durdurur. "Sıradaki" bütün listede ilerler; bölüm biterse sonraki
 * bölüme geçer ve sekme de onunla gider. Videolar `preload="none"`: sayfayı
 * açan herkes yüzlerce MB indirmesin diye yalnız kapak yüklenir.
 */
export default function VideoShowcase() {
  const [index, setIndex] = useState(0)
  const [tab, setTab] = useState(VIDEOS[0].category)
  const [autoStart, setAutoStart] = useState(false)
  const [focusToken, setFocusToken] = useState(0)
  const scopeRef = useRef(null)
  const playerAnchorRef = useRef(null)
  const tabsRef = useRef(null)
  const active = VIDEOS[index]
  const next = index < VIDEOS.length - 1 ? VIDEOS[index + 1] : null
  const activeGroup = inCategory(active.category)
  const activePos = activeGroup.indexOf(active) + 1

  // Oynatıcıdaki video başka bölüme geçince (sıradaki / N) sekme de onu izlesin.
  useEffect(() => {
    setTab(VIDEOS[index].category)
  }, [index])

  // Telefonda sekmeler yana kayar: seçili sekme görünür yerde dursun (sayfa dikeyde kaymadan).
  useEffect(() => {
    const box = tabsRef.current
    const el = box?.querySelector('[aria-selected="true"]')
    if (!box || !el) return
    box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2 })
  }, [tab])

  function select(i, { scroll = true } = {}) {
    setIndex(i)
    setAutoStart(true)
    setFocusToken((t) => t + 1)
    // Tam ekrandayken sayfayı kaydırmak anlamsız (ve bazı tarayıcıda tam ekrandan düşürür).
    if (scroll && !document.fullscreenElement) {
      playerAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const playNext = useCallback(() => {
    setIndex((i) => Math.min(i + 1, VIDEOS.length - 1))
    setAutoStart(true)
  }, [])

  const shown = inCategory(tab)
  const tabInfo = CATEGORIES.find((c) => c.key === tab)

  return (
    <div ref={scopeRef} className="space-y-8">
      <div ref={playerAnchorRef} className="scroll-mt-24">
        <div className="tpl-box p-1 sm:p-2">
          <VideoPlayer
            src={`${VIDEO_DIR}/${active.slug}.mp4`}
            poster={`${VIDEO_DIR}/${active.slug}.jpg`}
            title={active.title}
            meta={`${labelOf(active.category)} · ${activePos} / ${activeGroup.length}`}
            durationHint={active.seconds}
            next={next}
            onNext={playNext}
            autoStart={autoStart}
            focusToken={focusToken}
            keyScopeRef={scopeRef}
            vertical={Boolean(active.vertical)}
          />
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm text-ink-muted">
              {labelOf(active.category)} · {formatDuration(active.seconds)}
            </p>
            <h3 lang={active.lang} className="mt-1 text-2xl font-medium text-ink">{active.title}</h3>
            <p lang={active.lang} className="mt-1 max-w-2xl leading-relaxed text-ink-muted">{active.summary}</p>
          </div>
          {next ? (
            <button type="button" className="tpl-btn shrink-0" onClick={() => select(index + 1, { scroll: false })}>
              Sıradaki video
              <Icon name="arrowRight" className="h-5 w-5" />
            </button>
          ) : null}
        </div>
        <p className="mt-3 hidden text-xs text-ink-muted md:block">
          Kısayollar: boşluk oynat/durdur · ← → 5 sn · J L 10 sn · M sessiz · F tam ekran · N sıradaki
        </p>
      </div>

      <div>
        <div
          ref={tabsRef}
          role="tablist"
          aria-label="Video bölümleri"
          className="relative -mx-1 flex gap-2 overflow-x-auto px-1 pb-2 [scrollbar-width:none]"
        >
          {CATEGORIES.map((c) => {
            const selected = c.key === tab
            return (
              <button
                key={c.key}
                type="button"
                role="tab"
                id={`video-tab-${c.key}`}
                aria-selected={selected}
                aria-controls="video-tab-panel"
                onClick={() => setTab(c.key)}
                className={`shrink-0 rounded-full border px-4 py-2 text-sm transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sec ${
                  selected ? 'border-sec bg-sec text-white' : 'border-line text-ink-muted hover:border-ink-muted hover:text-ink'
                }`}
              >
                {c.label}
                <span className={`ml-2 tabular-nums ${selected ? 'text-white/80' : 'text-ink-muted/70'}`}>
                  {inCategory(c.key).length}
                </span>
              </button>
            )
          })}
        </div>
        {tabInfo?.note ? <p className="mt-2 text-sm text-ink-muted">{tabInfo.note}</p> : null}

        <ul
          id="video-tab-panel"
          role="tabpanel"
          aria-labelledby={`video-tab-${tab}`}
          className={`mt-4 grid gap-4 ${
            tab === 'kisa' ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
          }`}
        >
          {shown.map((video, pos) => {
            const i = VIDEOS.indexOf(video)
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
                      width={video.vertical ? 540 : 960}
                      height={video.vertical ? 960 : 540}
                      className={`${video.vertical ? 'aspect-[9/16]' : 'aspect-video'} w-full object-cover`}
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
                  <span className={`block ${video.vertical ? 'p-3' : 'p-4'}`}>
                    <span className={`block text-sm ${current ? 'text-sec' : 'text-ink-muted'}`}>
                      {current ? 'Şimdi oynatıcıda' : `${pos + 1}. video`}
                    </span>
                    <span lang={video.lang} className={`mt-1 block leading-snug text-ink ${video.vertical ? 'text-base' : 'text-lg'}`}>
                      {video.title}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
