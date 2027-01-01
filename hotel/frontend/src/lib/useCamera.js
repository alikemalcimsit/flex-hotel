import { useCallback, useEffect, useRef, useState } from 'react';

/** Kamera bu tarayıcıda açılabilir mi (güvenli bağlantı ister)? */
export function hasCamera() {
  return Boolean(globalThis.navigator?.mediaDevices?.getUserMedia);
}

/**
 * Arka kamera: kare kod okuma ve belge tarama aynı yerden açar. `videoRef` görüntünün `<video>`'suna verilir.
 * Ekran kapanınca kamera bırakılır; izin sorusu sürerken kapanırsa sonradan açılan kamera da bırakılır.
 *
 * @returns {{ videoRef: React.RefObject<HTMLVideoElement | null>, status: 'idle' | 'starting' | 'live' | 'denied' | 'unsupported' | 'failed',
 *   start: () => Promise<void>, stop: () => void, torch: { isOn: boolean, toggle: () => Promise<void> } | null }}
 */
export function useCamera() {
  const videoRef = useRef(/** @type {HTMLVideoElement | null} */ (null));
  const streamRef = useRef(/** @type {MediaStream | null} */ (null));
  const turn = useRef(0);
  const [status, setStatus] = useState(/** @type {any} */ ('idle'));
  const [isTorchOn, setIsTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);

  const release = useCallback(() => {
    turn.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const stop = useCallback(() => {
    release();
    setStatus('idle');
    setHasTorch(false);
    setIsTorchOn(false);
  }, [release]);

  const start = useCallback(async () => {
    if (!hasCamera()) return setStatus('unsupported');
    release();
    const mine = turn.current;
    setStatus('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (mine !== turn.current) return stream.getTracks().forEach((track) => track.stop());
      streamRef.current = stream;
      const [track] = stream.getVideoTracks();
      // Telefon başka uygulamaya geçince ya da kamera çekilince akış kendiliğinden biter.
      track.addEventListener('ended', () => mine === turn.current && setStatus('failed'));
      setHasTorch(Boolean(/** @type {any} */ (track.getCapabilities?.())?.torch));
      setIsTorchOn(false);
      setStatus('live');
    } catch (error) {
      if (mine === turn.current) setStatus(error?.name === 'NotAllowedError' ? 'denied' : 'failed');
    }
  }, [release]);

  useEffect(() => release, [release]);

  // `<video>` ancak "live" olunca çizildiği için görüntü bir sonraki turda bağlanır.
  useEffect(() => {
    const video = videoRef.current;
    if (status !== 'live' || !video) return;
    video.srcObject = streamRef.current;
    video.play().catch(() => {});
  }, [status]);

  const toggleTorch = async () => {
    const [track] = streamRef.current?.getVideoTracks() ?? [];
    try {
      await track?.applyConstraints(/** @type {any} */ ({ advanced: [{ torch: !isTorchOn }] }));
      setIsTorchOn(!isTorchOn);
    } catch {
      setHasTorch(false);
    }
  };

  return { videoRef, status, start, stop, torch: hasTorch ? { isOn: isTorchOn, toggle: toggleTorch } : null };
}
