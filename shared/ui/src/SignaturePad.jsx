import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { isSigned, refit } from './ink.js';

const INK = '#101010';
const LINE_WIDTH = 2.2;
const MAX_PIXEL_RATIO = 3;

/**
 * İmza alanı: parmak / fare / kalemle çizim, ekran yoğunluğuna göre keskin; telefon çevrilince imza silinmez. Çizerken
 * sayfa kaymaz. `toPng()` imza yoksa `null`, varsa base64 PNG (saydam zemin) döner; `clear()` siler. `onChange(isEmpty)`
 * yalnız durum değişince çağrılır (yanlışlıkla dokunmak imza sayılmaz).
 *
 * @type {React.ForwardRefExoticComponent<{ label: string, onChange?: (isEmpty: boolean) => void, className?: string } & React.RefAttributes<{ toPng: () => string | null, clear: () => void }>>}
 */
export const SignaturePad = forwardRef(function SignaturePad({ label, onChange, className = 'h-40' }, ref) {
  const canvas = useRef(null);
  const strokes = useRef([]);
  const current = useRef(null);
  const signed = useRef(false);
  const notify = useRef(onChange);
  notify.current = onChange;

  const settle = () => {
    const next = isSigned(strokes.current);
    if (next === signed.current) return;
    signed.current = next;
    notify.current?.(!next);
  };

  useEffect(() => {
    const element = canvas.current;
    let size = null;
    const layout = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width === 0 || height === 0 || (size?.width === width && size.height === height)) return;
      if (size) strokes.current = refit(strokes.current, size, { width, height });
      size = { width, height };
      const ratio = Math.max(1, Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1));
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      const context = element.getContext('2d');
      context.scale(ratio, ratio);
      Object.assign(context, { lineWidth: LINE_WIDTH, lineCap: 'round', lineJoin: 'round', strokeStyle: INK, fillStyle: INK });
      for (const stroke of strokes.current) stroke.forEach((point, index) => mark(context, stroke[index - 1], point));
    };
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const add = (event) => {
    const element = canvas.current;
    const rect = element.getBoundingClientRect();
    const point = { x: event.clientX - rect.left - element.clientLeft, y: event.clientY - rect.top - element.clientTop };
    mark(element.getContext('2d'), current.current.at(-1), point);
    current.current.push(point);
  };
  const down = (event) => {
    // İkinci parmak ya da avuç içi, süren imzaya çizgi eklemez.
    if (!event.isPrimary) return;
    event.preventDefault();
    canvas.current.setPointerCapture?.(event.pointerId);
    current.current = [];
    strokes.current.push(current.current);
    add(event);
  };
  const move = (event) => {
    if (!current.current || !event.isPrimary) return;
    event.preventDefault();
    add(event);
    settle();
  };
  const up = (event) => {
    if (event.isPrimary) current.current = null;
  };

  useImperativeHandle(ref, () => ({
    toPng: () => (isSigned(strokes.current) ? canvas.current.toDataURL('image/png').replace(/^data:[^,]*,/, '') : null),
    clear: () => {
      const element = canvas.current;
      element.getContext('2d').clearRect(0, 0, element.width, element.height);
      strokes.current = [];
      current.current = null;
      settle();
    },
  }));

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={label}
      className={`w-full touch-none select-none rounded-panel border-2 border-dashed border-line-strong bg-white ${className}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    />
  );
});

/** Önceki noktadan çizgi; ilk noktada küçük benek (i'nin noktası da görünsün). */
function mark(context, from, to) {
  context.beginPath();
  if (from) {
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
  } else {
    context.arc(to.x, to.y, LINE_WIDTH / 2, 0, Math.PI * 2);
    context.fill();
  }
}
