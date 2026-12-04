/**
 * Gönderim reddedilince ilk hatalı alana gider: uzun formda hata ekranın dışında kalıyor, kullanıcı düğmeye basınca
 * "hiçbir şey olmadı" sanıyordu. Hata işaretleri çizildikten sonra çalışsın diye bir kare bekler. Yalnız gönderimde
 * çağrılır (yazarken odağı çalmaz).
 * @param {ParentNode} [root]
 */
export function focusFirstInvalid(root = document) {
  requestAnimationFrame(() => {
    const field = root.querySelector('[aria-invalid="true"]');
    if (!field) return;
    field.scrollIntoView({ block: 'center', behavior: 'smooth' });
    field.focus({ preventScroll: true });
  });
}
