import { useEffect, useRef, useState } from 'react'
import { bufferedEnd, clamp, formatClock, keyAction, ratioFromPointer, SPEEDS } from '../lib/player.js'

/**
 * Sitenin kendi video oynatıcısı (tarayıcının hazır denetimleri yerine).
 *
 * Neden: hazır denetimlerde boşluk tuşu, odaktaki düğmeye (tam ekran, listedeki
 * kart) basıyordu; görünüş de tarayıcıdan tarayıcıya değişiyordu. Burada:
 * - Kısayollar belgenin tamamında dinlenir ama yalnız odak oynatıcıda/vitrinde
 *   ya da oynatıcı kullanılmışken sayfanın gövdesindeyse çalışır; form alanına
 *   yazarken asla.
 * - Tam ekran video değil sarmalayıcıdır, denetimler tam ekranda da bizimdir.
 *   iPhone sarmalayıcıyı tam ekran yapamaz; orada videonun kendi tam ekranı.
 * - Kaynak değişince oynatıcı yeniden kurulmaz (tam ekrandayken sıradaki
 *   videoya geçince tam ekrandan düşmesin diye); durum elle sıfırlanır.
 * - Ses, sessiz ve hız tarayıcıda hatırlanır.
 */
const HIDE_AFTER_MS = 2600
const NEXT_COUNTDOWN_S = 8
const FLASH_MS = 750
const PREFS_KEY = 'flexai-oynatici'
const RING = 2 * Math.PI * 26

function Glyph({ name, className = 'h-6 w-6' }) {
  const filled = name === 'play' || name === 'pause' || name === 'next'
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {GLYPHS[name]}
    </svg>
  )
}

const SPEAKER =
  'M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z'

const GLYPHS = {
  play: <path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.6-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z" />,
  pause: (
    <>
      <rect x="6" y="4.5" width="4" height="15" rx="1.2" />
      <rect x="14" y="4.5" width="4" height="15" rx="1.2" />
    </>
  ),
  next: (
    <>
      <path d="M5 5.5v13a1 1 0 0 0 1.55.83l9.2-6.5a1 1 0 0 0 0-1.66l-9.2-6.5A1 1 0 0 0 5 5.5z" />
      <rect x="17" y="5" width="2.6" height="14" rx="1" />
    </>
  ),
  volume: (
    <>
      <path d={SPEAKER} />
      <path d="M16 9a5 5 0 0 1 0 6" />
      <path d="M19.364 18.364a9 9 0 0 0 0-12.728" />
    </>
  ),
  volumeLow: (
    <>
      <path d={SPEAKER} />
      <path d="M16 9a5 5 0 0 1 0 6" />
    </>
  ),
  mute: (
    <>
      <path d={SPEAKER} />
      <path d="m22 9-6 6M16 9l6 6" />
    </>
  ),
  enterFull: <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />,
  exitFull: <path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3" />,
  back: (
    <>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <text x="12.5" y="15.6" fontSize="7.5" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">
        10
      </text>
    </>
  ),
  forward: (
    <>
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <text x="11.5" y="15.6" fontSize="7.5" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">
        10
      </text>
    </>
  ),
  replay: (
    <>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </>
  ),
}

function ControlButton({ label, onClick, children, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`rounded-lg p-2 text-white/90 outline-none transition duration-200 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-sec ${className}`}
    >
      {children}
    </button>
  )
}

function readPrefs() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? '{}')
    return {
      volume: Number.isFinite(raw.volume) ? clamp(raw.volume, 0, 1) : 1,
      muted: raw.muted === true,
      rate: SPEEDS.includes(raw.rate) ? raw.rate : 1,
    }
  } catch {
    return { volume: 1, muted: false, rate: 1 }
  }
}

export default function VideoPlayer({
  src,
  poster,
  title,
  meta,
  durationHint = 0,
  next = null,
  onNext,
  autoStart = false,
  focusToken = 0,
  keyScopeRef,
  vertical = false,
}) {
  const wrapRef = useRef(null)
  const videoRef = useRef(null)
  const barRef = useRef(null)
  const hideTimer = useRef(0)
  const flashTimer = useRef(0)
  const engaged = useRef(false)
  const resumeAfterScrub = useRef(false)
  const lastPointer = useRef('mouse')
  const handledSpace = useRef(false)
  const prefsReady = useRef(false)

  const [playing, setPlaying] = useState(false)
  const [started, setStarted] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(durationHint)
  const [buffered, setBuffered] = useState(0)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [rate, setRate] = useState(1)
  const [fullscreen, setFullscreen] = useState(false)
  const [active, setActive] = useState(true)
  const [waiting, setWaiting] = useState(false)
  const [ended, setEnded] = useState(false)
  const [scrub, setScrub] = useState(null)
  const [hover, setHover] = useState(null)
  const [speedOpen, setSpeedOpen] = useState(false)
  const [countdown, setCountdown] = useState(null)
  const [flash, setFlash] = useState(null)

  const video = () => videoRef.current
  const length = duration > 0 ? duration : durationHint

  // --- tercihler (ses, sessiz, hız) -------------------------------------
  useEffect(() => {
    const prefs = readPrefs()
    setVolume(prefs.volume)
    setMuted(prefs.muted)
    setRate(prefs.rate)
    prefsReady.current = true
  }, [])

  useEffect(() => {
    const v = video()
    if (!v) return
    v.volume = volume
    v.muted = muted
  }, [volume, muted])

  useEffect(() => {
    const v = video()
    if (!v) return
    // Yeni kaynak yüklenince playbackRate varsayılana döner; ikisi birden.
    v.defaultPlaybackRate = rate
    v.playbackRate = rate
  }, [rate, src])

  useEffect(() => {
    if (!prefsReady.current) return
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ volume, muted, rate }))
    } catch {
      /* gizli sekme: hatırlamasa da çalışır */
    }
  }, [volume, muted, rate])

  // --- kaynak değişimi ---------------------------------------------------
  useEffect(() => {
    setTime(0)
    setBuffered(0)
    setDuration(durationHint)
    setEnded(false)
    setCountdown(null)
    setScrub(null)
    setWaiting(false)
    setStarted(false)
    if (autoStart) play()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src])

  useEffect(() => {
    if (focusToken > 0) wrapRef.current?.focus({ preventScroll: true })
  }, [focusToken])

  // Oynarken konum her karede (timeupdate saniyede ~4 kez, çubuk kesik akar).
  useEffect(() => {
    if (!playing || scrub !== null) return undefined
    let frame = 0
    const tick = () => {
      const v = video()
      if (v) setTime(v.currentTime)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, scrub])

  // Sıradaki videoya geri sayım. onNext her çizimde yeni bir işlev; bağımlılıkta
  // olsaydı fare her kıpırdadığında sayaç baştan başlardı.
  const onNextRef = useRef(onNext)
  onNextRef.current = onNext
  useEffect(() => {
    if (countdown === null) return undefined
    if (countdown <= 0) {
      setCountdown(null)
      onNextRef.current?.()
      return undefined
    }
    const id = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000)
    return () => clearTimeout(id)
  }, [countdown])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === wrapRef.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(
    () => () => {
      clearTimeout(hideTimer.current)
      clearTimeout(flashTimer.current)
    },
    [],
  )

  // Hız menüsü dışına tıklayınca / Esc ile kapanır.
  useEffect(() => {
    if (!speedOpen) return undefined
    const close = (e) => {
      if (!e.target.closest?.('[data-speed-menu]')) setSpeedOpen(false)
    }
    const esc = (e) => e.key === 'Escape' && setSpeedOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [speedOpen])

  // --- eylemler -----------------------------------------------------------
  function poke() {
    setActive(true)
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setActive(false), HIDE_AFTER_MS)
  }

  function showFlash(content) {
    setFlash({ content, id: Date.now() })
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS)
  }

  function play() {
    const v = video()
    if (!v) return
    engaged.current = true
    setCountdown(null)
    const p = v.play()
    if (p && typeof p.catch === 'function') p.catch(() => setPlaying(false))
  }

  function toggle() {
    const v = video()
    if (!v) return
    if (ended) {
      v.currentTime = 0
      setEnded(false)
      play()
    } else if (v.paused) {
      play()
    } else {
      v.pause()
    }
  }

  function seekTo(seconds) {
    const v = video()
    if (!v || !(length > 0)) return
    const target = clamp(seconds, 0, length)
    v.currentTime = target
    setTime(target)
    if (target < length) {
      setEnded(false)
      setCountdown(null)
    }
  }

  function changeVolume(value) {
    const next = clamp(Math.round(value * 100) / 100, 0, 1)
    setVolume(next)
    setMuted(next === 0)
  }

  function toggleFullscreen() {
    const wrap = wrapRef.current
    const v = video()
    if (document.fullscreenElement) {
      document.exitFullscreen?.()
    } else if (wrap?.requestFullscreen) {
      wrap.requestFullscreen().catch(() => {})
    } else if (v?.webkitEnterFullscreen) {
      v.webkitEnterFullscreen()
    }
  }

  function run(action) {
    const v = video()
    switch (action.type) {
      case 'toggle':
        showFlash(<Glyph name={v && !v.paused && !ended ? 'pause' : 'play'} className="h-9 w-9" />)
        toggle()
        break
      case 'seek':
        seekTo((v?.currentTime ?? time) + action.by)
        showFlash(`${action.by > 0 ? '+' : '−'}${Math.abs(action.by)} sn`)
        break
      case 'seekTo':
        seekTo(action.ratio * length)
        showFlash(formatClock(action.ratio * length))
        break
      case 'volume': {
        const base = muted ? 0 : volume
        changeVolume(base + action.by)
        showFlash(`Ses %${Math.round(clamp(base + action.by, 0, 1) * 100)}`)
        break
      }
      case 'mute':
        setMuted((m) => !m)
        showFlash(muted ? 'Ses açık' : 'Sessiz')
        break
      case 'fullscreen':
        toggleFullscreen()
        break
      case 'next':
        if (next) onNext?.()
        break
      default:
        break
    }
    poke()
  }

  // Kısayollar: belge düzeyinde, ama yalnız oynatıcının "kapsamında".
  const runRef = useRef(run)
  runRef.current = run
  const nextRef = useRef(next)
  nextRef.current = next

  useEffect(() => {
    function inScope(target, insidePlayer) {
      if (insidePlayer) return true
      if (keyScopeRef?.current?.contains(target)) return true
      const onBody = target === document.body || target === document.documentElement
      if (!onBody || !engaged.current) return false
      // Sayfanın başka yerindeyken boşluk sayfayı kaydırsın, görünmeyen videoyu değil.
      const rect = wrapRef.current?.getBoundingClientRect()
      return Boolean(rect && rect.bottom > 0 && rect.top < window.innerHeight)
    }

    function onKeyDown(e) {
      handledSpace.current = false
      if (e.defaultPrevented || e.isComposing) return
      const target = e.target
      if (target?.closest?.('input, textarea, select, [contenteditable="true"], [data-speed-menu]')) return
      const insidePlayer = Boolean(wrapRef.current?.contains(target))
      if (!inScope(target, insidePlayer)) return
      const action = keyAction(e, { insidePlayer })
      if (!action || (action.type === 'next' && !nextRef.current)) return
      e.preventDefault()
      if (e.key === ' ') handledSpace.current = true
      if (e.repeat && action.type === 'toggle') return
      runRef.current(action)
    }

    // Firefox odaktaki düğmeyi boşluğun keyup'ında tıklar; onu da yutuyoruz.
    function onKeyUp(e) {
      if (e.key === ' ' && handledSpace.current) {
        e.preventDefault()
        handledSpace.current = false
      }
    }

    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('keyup', onKeyUp)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keyup', onKeyUp)
    }
  }, [keyScopeRef])

  // --- ilerleme çubuğu (sürükleyerek sarma) --------------------------------
  function barRatio(e) {
    return ratioFromPointer(e.clientX, barRef.current?.getBoundingClientRect())
  }

  function onBarDown(e) {
    if (!(length > 0) || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    barRef.current.setPointerCapture?.(e.pointerId)
    const v = video()
    resumeAfterScrub.current = Boolean(v && !v.paused)
    v?.pause()
    const r = barRatio(e)
    setScrub(r)
    seekTo(r * length)
  }

  function onBarMove(e) {
    const r = barRatio(e)
    setHover(r)
    if (scrub === null) return
    setScrub(r)
    seekTo(r * length)
  }

  function onBarUp(e) {
    if (scrub === null) return
    barRef.current.releasePointerCapture?.(e.pointerId)
    seekTo(barRatio(e) * length)
    setScrub(null)
    if (resumeAfterScrub.current) play()
  }

  // --- görünüm ------------------------------------------------------------
  const shownTime = scrub !== null ? scrub * length : time
  const played = length > 0 ? clamp(shownTime / length, 0, 1) : 0
  const loaded = length > 0 ? clamp(buffered / length, 0, 1) : 0
  const controlsVisible = !playing || active || speedOpen || scrub !== null || ended
  const volumeGlyph = muted || volume === 0 ? 'mute' : volume < 0.5 ? 'volumeLow' : 'volume'
  const volumeShown = muted ? 0 : volume

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      role="region"
      aria-label={`Video oynatıcı: ${title}`}
      aria-keyshortcuts="Space K J L ArrowLeft ArrowRight M F N"
      className={`group/player relative isolate overflow-hidden bg-black outline-none focus-visible:ring-2 focus-visible:ring-sec ${
        fullscreen
          ? 'h-full w-full'
          : vertical
            ? 'mx-auto aspect-[9/16] h-[min(78vh,860px)] max-w-full rounded-xl'
            : 'aspect-video w-full rounded-xl'
      } ${controlsVisible ? '' : 'cursor-none'}`}
      onPointerMove={(e) => {
        lastPointer.current = e.pointerType
        poke()
      }}
      onPointerLeave={() => playing && setActive(false)}
      onFocus={poke}
    >
      <video
        ref={videoRef}
        className="absolute inset-0 h-full w-full object-contain"
        src={src}
        poster={poster}
        preload="none"
        playsInline
        onPlay={() => {
          setPlaying(true)
          setStarted(true)
          setEnded(false)
          engaged.current = true
          poke()
        }}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => scrub === null && !playing && setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onDurationChange={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
        onProgress={(e) => setBuffered(bufferedEnd(e.currentTarget.buffered, e.currentTarget.currentTime))}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onSeeked={(e) => setBuffered(bufferedEnd(e.currentTarget.buffered, e.currentTarget.currentTime))}
        onEnded={() => {
          setPlaying(false)
          setEnded(true)
          setActive(true)
          if (next) setCountdown(NEXT_COUNTDOWN_S)
        }}
      />

      {/* Tıklama yüzeyi: tek tık oynat/durdur, çift tık tam ekran. Dokunmatikte
          denetimler gizliyken ilk dokunuş yalnız denetimleri gösterir. */}
      <div
        className="absolute inset-0"
        aria-hidden="true"
        onPointerDown={(e) => {
          lastPointer.current = e.pointerType
        }}
        onClick={() => {
          if (lastPointer.current === 'touch' && !controlsVisible) {
            poke()
            return
          }
          toggle()
        }}
        onDoubleClick={toggleFullscreen}
      />

      {/* Üst şerit: başlık */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/75 to-transparent px-5 pb-10 pt-4 transition-opacity duration-300 ${
          fullscreen ? '' : 'hidden sm:block'
        } ${controlsVisible && started ? 'opacity-100' : 'opacity-0'}`}
      >
        <p className="text-xs uppercase tracking-[0.18em] text-white/60">{meta}</p>
        <p className="mt-1 text-lg font-medium text-white md:text-xl">{title}</p>
      </div>

      {/* Ortadaki büyük düğme */}
      {!playing && !ended && !waiting ? (
        <button
          type="button"
          onClick={toggle}
          aria-label="Oynat"
          className={`absolute left-1/2 top-1/2 h-14 w-14 sm:h-20 sm:w-20 ${started && !fullscreen ? 'hidden sm:flex' : 'flex'} -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-sec/95 text-white shadow-[0_0_0_10px_rgba(239,68,68,0.18),0_18px_50px_rgba(0,0,0,0.55)] outline-none transition duration-300 hover:scale-105 hover:bg-sec focus-visible:ring-4 focus-visible:ring-white/70 md:h-24 md:w-24`}
        >
          <Glyph name="play" className="ml-1 h-7 w-7 sm:h-9 sm:w-9 md:h-10 md:w-10" />
        </button>
      ) : null}

      {/* Yükleniyor */}
      {waiting && playing ? (
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 animate-spin rounded-full border-[3px] border-white/20 border-t-sec" />
      ) : null}

      {/* Kısayol geri bildirimi */}
      {flash ? (
        <div
          key={flash.id}
          className="pointer-events-none absolute left-1/2 top-1/2 flex min-h-16 min-w-16 -translate-x-1/2 -translate-y-1/2 animate-[player-flash_750ms_ease-out_forwards] items-center justify-center rounded-2xl bg-black/65 px-5 py-3 text-lg font-medium text-white backdrop-blur-sm"
        >
          {flash.content}
        </div>
      ) : null}

      {/* Bitti: sıradaki video */}
      {ended ? (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
          <div className="flex max-w-md flex-col items-center text-center">
            {next ? (
              <>
                <p className="text-xs uppercase tracking-[0.2em] text-white/60">Sıradaki video</p>
                <p className="mt-2 text-xl font-medium text-white md:text-2xl">{next.title}</p>
                <div className="mt-5 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNext?.()}
                    aria-label={`Şimdi oynat: ${next.title}`}
                    className="relative flex h-16 w-16 items-center justify-center rounded-full text-white outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <svg viewBox="0 0 60 60" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
                      <circle cx="30" cy="30" r="26" fill="rgba(239,68,68,0.9)" />
                      {countdown !== null ? (
                        <circle
                          cx="30"
                          cy="30"
                          r="26"
                          fill="none"
                          stroke="white"
                          strokeWidth="3"
                          strokeDasharray={RING}
                          strokeDashoffset={RING * (countdown / NEXT_COUNTDOWN_S)}
                          className="transition-[stroke-dashoffset] duration-1000 ease-linear"
                        />
                      ) : null}
                    </svg>
                    <Glyph name="play" className="relative ml-0.5 h-7 w-7" />
                  </button>
                </div>
                <p className="mt-3 h-5 text-sm text-white/70">
                  {countdown !== null ? `${countdown} saniye içinde başlıyor` : ''}
                </p>
                <div className="mt-3 flex gap-2">
                  {countdown !== null ? (
                    <button type="button" className="tpl-btn px-4 py-2 text-sm" onClick={() => setCountdown(null)}>
                      İptal
                    </button>
                  ) : null}
                  <button type="button" className="tpl-btn px-4 py-2 text-sm" onClick={toggle}>
                    <Glyph name="replay" className="h-4 w-4" />
                    Tekrar izle
                  </button>
                </div>
              </>
            ) : (
              <button type="button" className="tpl-btn" onClick={toggle}>
                <Glyph name="replay" className="h-5 w-5" />
                Tekrar izle
              </button>
            )}
          </div>
        </div>
      ) : null}

      {/* Alt denetimler */}
      <div
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2 pb-1 pt-8 transition-opacity sm:px-3 sm:pb-2 sm:pt-14 duration-300 md:px-4 ${
          controlsVisible && (started || ended) ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {/* İlerleme çubuğu */}
        <div
          ref={barRef}
          role="slider"
          tabIndex={0}
          aria-label="Videoda konum"
          aria-valuemin={0}
          aria-valuemax={Math.round(length)}
          aria-valuenow={Math.round(shownTime)}
          aria-valuetext={`${formatClock(shownTime)} / ${formatClock(length)}`}
          className="group/bar relative flex h-5 cursor-pointer touch-none items-center outline-none focus-visible:ring-2 focus-visible:ring-sec"
          onPointerDown={onBarDown}
          onPointerMove={onBarMove}
          onPointerUp={onBarUp}
          onPointerCancel={onBarUp}
          onPointerLeave={() => setHover(null)}
        >
          <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/20 transition-[height] duration-150 group-hover/bar:h-1.5">
            <div className="absolute inset-y-0 left-0 bg-white/30" style={{ width: `${loaded * 100}%` }} />
            {hover !== null && scrub === null ? (
              <div className="absolute inset-y-0 left-0 bg-white/20" style={{ width: `${hover * 100}%` }} />
            ) : null}
            <div className="absolute inset-y-0 left-0 bg-sec" style={{ width: `${played * 100}%` }} />
          </div>
          <div
            className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sec shadow-[0_0_0_4px_rgba(239,68,68,0.25)] transition-transform duration-150 ${
              scrub !== null ? 'scale-125' : 'scale-0 group-hover/bar:scale-100'
            }`}
            style={{ left: `${played * 100}%` }}
          />
          {hover !== null || scrub !== null ? (
            <div
              className="pointer-events-none absolute bottom-6 -translate-x-1/2 rounded-md bg-black/85 px-2 py-1 text-xs font-medium tabular-nums text-white"
              style={{ left: `clamp(24px, ${(scrub ?? hover) * 100}%, calc(100% - 24px))` }}
            >
              {formatClock((scrub ?? hover) * length)}
            </div>
          ) : null}
        </div>

        <div className="mt-1 flex items-center gap-0.5 md:gap-1">
          <ControlButton label={playing ? 'Durdur (boşluk)' : 'Oynat (boşluk)'} onClick={toggle}>
            <Glyph name={playing ? 'pause' : 'play'} />
          </ControlButton>
          <ControlButton label="10 saniye geri (J)" onClick={() => run({ type: 'seek', by: -10 })} className="hidden sm:block">
            <Glyph name="back" />
          </ControlButton>
          <ControlButton label="10 saniye ileri (L)" onClick={() => run({ type: 'seek', by: 10 })} className="hidden sm:block">
            <Glyph name="forward" />
          </ControlButton>

          <div className="group/vol flex items-center">
            <ControlButton label={muted ? 'Sesi aç (M)' : 'Sessiz (M)'} onClick={() => setMuted((m) => !m)}>
              <Glyph name={volumeGlyph} />
            </ControlButton>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={volumeShown}
              onChange={(e) => changeVolume(Number(e.target.value))}
              aria-label="Ses düzeyi"
              className="player-range hidden w-0 opacity-0 transition-all duration-200 focus-visible:w-20 focus-visible:opacity-100 group-hover/vol:w-20 group-hover/vol:opacity-100 md:block"
              style={{ '--fill': `${volumeShown * 100}%` }}
            />
          </div>

          <p className="ml-1 select-none whitespace-nowrap text-xs tabular-nums text-white/85 sm:ml-2 sm:text-sm">
            {formatClock(shownTime)}
            <span className="text-white/45"> / {formatClock(length)}</span>
          </p>

          <div className="ml-auto flex items-center gap-0.5 md:gap-1">
            <div className="relative" data-speed-menu>
              <button
                type="button"
                onClick={() => setSpeedOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={speedOpen}
                aria-label={`Oynatma hızı: ${rate}×`}
                title="Oynatma hızı"
                className="min-w-12 rounded-lg px-2 py-2 text-sm font-semibold tabular-nums text-white/90 outline-none transition hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-sec"
              >
                {rate}×
              </button>
              {speedOpen ? (
                <div
                  role="menu"
                  className="absolute bottom-12 right-0 z-30 min-w-28 overflow-hidden rounded-xl border border-white/10 bg-[#141414]/95 py-1 shadow-2xl backdrop-blur"
                >
                  {SPEEDS.map((speed) => (
                    <button
                      key={speed}
                      type="button"
                      role="menuitemradio"
                      aria-checked={speed === rate}
                      onClick={() => {
                        setRate(speed)
                        setSpeedOpen(false)
                        showFlash(`${speed}×`)
                      }}
                      className={`flex w-full items-center justify-between gap-4 px-4 py-2 text-left text-sm tabular-nums outline-none transition hover:bg-white/10 focus-visible:bg-white/10 ${
                        speed === rate ? 'text-sec' : 'text-white/85'
                      }`}
                    >
                      {speed === 1 ? 'Normal' : `${speed}×`}
                      {speed === rate ? <span aria-hidden="true">●</span> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {next ? (
              <ControlButton label={`Sıradaki: ${next.title} (N)`} onClick={() => onNext?.()} className="hidden sm:block">
                <Glyph name="next" />
              </ControlButton>
            ) : null}
            <ControlButton label={fullscreen ? 'Tam ekrandan çık (F)' : 'Tam ekran (F)'} onClick={toggleFullscreen}>
              <Glyph name={fullscreen ? 'exitFull' : 'enterFull'} />
            </ControlButton>
          </div>
        </div>
      </div>
    </div>
  )
}
