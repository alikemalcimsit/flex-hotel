import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  MENU_IMAGE_MAX_BYTES,
  MENU_IMAGE_MAX_EDGE,
  MENU_IMAGE_THUMB_MAX_BYTES,
  MENU_IMAGE_THUMB_MAX_EDGE,
  publicMenuGuestPath,
} from "@hotelos/hotel-contracts";
import { Alert, Button, Card, Icon, Select, Spinner } from "@hotelos/ui";
import { apiDelete, apiPost } from "../../lib/api.js";
import { preparePhoto, useProtectedImage } from "../../lib/lost-items.js";
import { posKeys, usePosOutlets } from "../../lib/pos.js";
import { escapeHtml, printHtml } from "../../lib/posPrint.js";
import { qrSvg } from "../../lib/qr.js";
import { useHotelContext } from "../../lib/useHotel.js";
import { toastError, toastSuccess } from "../../store/toast.js";

/**
 * Menü görseli ve QR menü (modül 38'in kalanı): ürün listesinin küçük görseli, ürün formunun görsel alanı (yükle /
 * değiştir / kaldır) ve politika bölümünün QR menü kartı (bağlantı, QR, masa kartı).
 */

/** Menü görselinin tarayıcıda küçültme sınırları (sunucu aynılarını denetler). */
const MENU_IMAGE_LIMITS = Object.freeze({
  maxEdge: MENU_IMAGE_MAX_EDGE,
  maxBytes: MENU_IMAGE_MAX_BYTES,
  thumbEdge: MENU_IMAGE_THUMB_MAX_EDGE,
  thumbBytes: MENU_IMAGE_THUMB_MAX_BYTES,
});

/**
 * Personelin okuduğu görsel adresi. Görsel kimliği sorgu önbelleğinin anahtarına girer: görsel değişince yeniden iner.
 * @param {{ id: string, image: { id: string } | null }} item @param {'full' | 'thumb'} size
 */
const staffImagePath = (item, size) =>
  item.image
    ? `/pos/menu/items/${item.id}/image?size=${size}&v=${item.image.id}`
    : null;

/**
 * Ürün listesinin küçük görseli (yoksa simge).
 * @param {{ item: { id: string, name: string, image: { id: string } | null }, className?: string }} props
 */
export function MenuThumb({ item, className = "size-10" }) {
  const image = useProtectedImage(staffImagePath(item, "thumb"));
  return (
    <span
      className={`grid shrink-0 place-items-center overflow-hidden rounded-item border border-line bg-surface-muted ${className}`}
    >
      {image.url ? (
        <img
          src={image.url}
          alt={item.name}
          className="size-full object-cover"
        />
      ) : image.isPending ? (
        <Spinner />
      ) : (
        <Icon
          name={image.isError ? "alertTriangle" : "utensils"}
          className="size-4 text-ink-muted"
        />
      )}
    </span>
  );
}

/**
 * Ürün formunun görsel alanı: tek görsel; yeni yükleme eskisinin yerini alır. Görsel ürünün sürümünü ilerletir —
 * form güncel ürünü `onChanged` ile alır (kaydet "kayıt değişti" hatasına düşmesin).
 *
 * @param {{ item: any, disabled?: boolean, onChanged: (item: any) => void }} props
 */
export function MenuImageField({ item, disabled = false, onChanged }) {
  const queryClient = useQueryClient();
  const inputRef = useRef(null);
  const [preparing, setPreparing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const preview = useProtectedImage(staffImagePath(item, "full"));
  const done = (message) => (updated) => {
    queryClient.invalidateQueries({ queryKey: posKeys.all });
    setConfirmRemove(false);
    toastSuccess(message);
    onChanged(updated);
  };
  const upload = useMutation({
    mutationFn: (body) => apiPost(`/pos/menu/items/${item.id}/image`, body),
    onSuccess: done("Görsel kaydedildi"),
    onError: (error) => toastError(error.message),
  });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/pos/menu/items/${item.id}/image`),
    onSuccess: done("Görsel kaldırıldı"),
    onError: (error) => toastError(error.message),
  });
  const busy = disabled || preparing || upload.isPending || remove.isPending;

  async function onFile(event) {
    const [file] = event.target.files ?? [];
    event.target.value = "";
    if (!file) return;
    setPreparing(true);
    try {
      upload.mutate(await preparePhoto(file, MENU_IMAGE_LIMITS));
    } catch (error) {
      toastError(error.message || "Görsel hazırlanamadı");
    } finally {
      setPreparing(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold text-ink">Görsel</span>
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-28 shrink-0 place-items-center overflow-hidden rounded-item border border-line bg-surface-muted">
          {preview.url ? (
            <img
              src={preview.url}
              alt={item.name}
              className="size-full object-cover"
            />
          ) : preview.isPending || preparing || upload.isPending ? (
            <Spinner />
          ) : (
            <Icon name="camera" className="size-6 text-ink-muted" />
          )}
        </span>
        <div className="flex flex-col items-start gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={onFile}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            icon="upload"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {preparing
              ? "Hazırlanıyor…"
              : upload.isPending
                ? "Yükleniyor…"
                : item.image
                  ? "Görseli değiştir"
                  : "Görsel yükle"}
          </Button>
          {item.image &&
            (confirmRemove ? (
              <span className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  icon="trash"
                  disabled={busy}
                  onClick={() => remove.mutate()}
                >
                  {remove.isPending ? "Kaldırılıyor…" : "Evet, kaldır"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setConfirmRemove(false)}
                >
                  Vazgeç
                </Button>
              </span>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="dangerSoft"
                icon="trash"
                disabled={busy}
                onClick={() => setConfirmRemove(true)}
              >
                Görseli kaldır
              </Button>
            ))}
        </div>
      </div>
      <p className="text-xs text-ink-muted">
        Görsel tarayıcıda küçültülür (uzun kenar en fazla {MENU_IMAGE_MAX_EDGE}{" "}
        piksel) ve JPEG'e çevrilir; telefonun konum bilgisi silinir. QR menüde
        ve oda servisi sayfasında görünür. Görsel hemen kaydedilir; formdaki
        diğer değişiklikler için ayrıca “Kaydet”.
      </p>
    </div>
  );
}

/**
 * QR menü kartı (politika bölümü): misafirin menü sayfasının bağlantısı, satış noktasına göre QR ve masa kartı.
 * @param {{ enabled: boolean }} props
 */
export function PublicMenuCard({ enabled }) {
  const hotel = useHotelContext();
  const outlets = usePosOutlets();
  const [outletCode, setOutletCode] = useState("");
  const dining = (outlets.data?.items ?? []).filter(
    (outlet) => outlet.isActive && outlet.kind === "DINING",
  );
  const outlet = dining.find((row) => row.code === outletCode) ?? null;
  const code = hotel.data?.code ?? "";
  const url = code
    ? `${window.location.origin}${publicMenuGuestPath(code, outlet?.code ?? null)}`
    : "";
  const qr = useMemo(
    () => (url ? qrSvg(url, { title: "QR menü bağlantısı" }) : ""),
    [url],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toastSuccess("Bağlantı kopyalandı");
    } catch {
      toastError("Kopyalanamadı; bağlantıyı seçip elle kopyalayın.");
    }
  };
  const printCard = () => {
    const html =
      '<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>QR menü</title>' +
      "<style>body{font-family:system-ui,sans-serif;width:90mm;margin:8mm auto;text-align:center;color:#000}h1{font-size:18px;margin:0 0 2mm}h2{font-size:14px;font-weight:600;margin:0 0 4mm}.qr{width:55mm;height:55mm;margin:0 auto 4mm}.qr svg{width:100%;height:100%}p{font-size:11px;margin:0 0 2mm}.url{word-break:break-all;color:#444;font-size:9px}</style></head><body>" +
      `<h1>${escapeHtml(hotel.data?.name ?? "")}</h1><h2>${escapeHtml(outlet ? outlet.name : "Menü")}</h2>` +
      `<div class="qr">${qr}</div>` +
      "<p>Menü · Menu · Speisekarte · Меню</p>" +
      "<p>Menüyü görmek için telefonunuzun kamerasıyla okutun. Scan with your phone camera.</p>" +
      `<p class="url">${escapeHtml(url)}</p></body></html>`;
    if (!printHtml(html))
      toastError(
        "Yazdırma penceresi açılamadı; tarayıcının açılır pencere iznini verin.",
      );
  };

  return (
    <Card
      title="QR menü"
      description="Masadaki QR kodu ya da web sitesindeki bağlantı: misafir menüyü fiyatları, görselleri ve alerjenleriyle telefonunda 4 dilde görür. Sipariş alınmaz."
    >
      <div className="flex max-w-2xl flex-col gap-4">
        {!enabled && (
          <Alert tone="warning" title="QR menü kapalı">
            Bağlantı misafire “bulunamadı” gösterir. Yukarıdaki politikada “QR
            menü herkese açık” anahtarını açıp kaydedin.
          </Alert>
        )}
        <Select
          label="Satış noktası"
          value={outletCode}
          onChange={(event) => setOutletCode(event.target.value)}
          options={[
            { value: "", label: "Bütün menü (web sitesi)" },
            ...dining.map((row) => ({
              value: row.code,
              label: `${row.name} (masa QR'ı)`,
            })),
          ]}
        />
        {url ? (
          <>
            <div
              className="mx-auto size-48 rounded-item border border-line bg-white p-1"
              dangerouslySetInnerHTML={{ __html: qr }}
            />
            <input
              readOnly
              value={url}
              aria-label="QR menü bağlantısı"
              className="w-full rounded-control border border-line bg-surface-muted px-3 py-2 font-mono text-xs"
              onFocus={(event) => event.target.select()}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" icon="link" onClick={copy}>
                Kopyala
              </Button>
              <Button
                type="button"
                variant="outline"
                icon="fileText"
                onClick={printCard}
              >
                Masa kartı yazdır
              </Button>
              <Button
                type="button"
                variant="outline"
                icon="eye"
                onClick={() => window.open(url, "_blank", "noopener")}
                disabled={!enabled}
              >
                Misafir gibi aç
              </Button>
            </div>
            <p className="text-xs text-ink-muted">
              Bağlantı kalıcıdır (otel kodu ve satış noktası kodu): menü, fiyat,
              görsel ya da “tükendi” değişince basılı QR'ı yenilemek gerekmez.
              Değişiklik misafire en geç 1 dakikada yansır.
            </p>
          </>
        ) : (
          <Spinner label="Otel bilgisi okunuyor…" />
        )}
      </div>
    </Card>
  );
}
