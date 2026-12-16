/**
 * Video oynatıcının saf yardımcıları (DOM'a dokunmaz, node:test ile sınanır).
 *
 * Kısayollar YouTube'daki alışkanlığı izler: boşluk/K oynat-durdur, ←/→ 5 sn,
 * J/L 10 sn, ↑/↓ ses, M sessiz, F tam ekran, N sıradaki, 0–9 videonun %0–90'ı.
 */
export const SEEK_STEP = 5
export const SEEK_STEP_LONG = 10
export const VOLUME_STEP = 0.1
export const SPEEDS = [0.75, 1, 1.25, 1.5, 2]

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/** 65 -> "1:05", 3725 -> "1:02:05"; geçersiz değer "0:00". */
export function formatClock(seconds) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = String(safe % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** İmlecin çubuk üstündeki konumu, 0–1 arasında. */
export function ratioFromPointer(clientX, rect) {
  if (!rect || !(rect.width > 0)) return 0
  return clamp((clientX - rect.left) / rect.width, 0, 1)
}

/**
 * Şu anki konumu içeren arabellek aralığının sonu (saniye). `ranges`
 * TimeRanges ya da aynı arayüzde bir nesne; konum hiçbir aralıkta değilse 0.
 */
export function bufferedEnd(ranges, current) {
  if (!ranges) return 0
  for (let i = 0; i < ranges.length; i += 1) {
    if (ranges.start(i) <= current + 0.5 && current <= ranges.end(i)) return ranges.end(i)
  }
  return 0
}

/**
 * Klavye olayı -> oynatıcı eylemi; oynatıcının işi olmayan tuşta null.
 * ↑/↓ ve Home/End yalnız odak oynatıcının içindeyken yakalanır; dışarıdayken
 * sayfa kaydırmasını bozmasınlar.
 */
export function keyAction({ key, ctrlKey, metaKey, altKey }, { insidePlayer = false } = {}) {
  if (ctrlKey || metaKey || altKey || typeof key !== 'string') return null
  const k = key.length === 1 ? key.toLocaleLowerCase('en') : key
  switch (k) {
    case ' ':
    case 'k':
      return { type: 'toggle' }
    case 'ArrowLeft':
      return { type: 'seek', by: -SEEK_STEP }
    case 'ArrowRight':
      return { type: 'seek', by: SEEK_STEP }
    case 'j':
      return { type: 'seek', by: -SEEK_STEP_LONG }
    case 'l':
      return { type: 'seek', by: SEEK_STEP_LONG }
    case 'ArrowUp':
      return insidePlayer ? { type: 'volume', by: VOLUME_STEP } : null
    case 'ArrowDown':
      return insidePlayer ? { type: 'volume', by: -VOLUME_STEP } : null
    case 'm':
      return { type: 'mute' }
    case 'f':
      return { type: 'fullscreen' }
    case 'n':
      return { type: 'next' }
    case 'Home':
      return insidePlayer ? { type: 'seekTo', ratio: 0 } : null
    case 'End':
      return insidePlayer ? { type: 'seekTo', ratio: 1 } : null
    default:
      return /^[0-9]$/.test(k) ? { type: 'seekTo', ratio: Number(k) / 10 } : null
  }
}
