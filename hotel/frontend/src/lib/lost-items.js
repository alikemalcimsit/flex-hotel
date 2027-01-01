import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  LOST_ITEM_CATEGORY_LABELS,
  LOST_ITEM_CONTACT_CHANNEL_LABELS,
  LOST_ITEM_DISPOSAL_LABELS,
  LOST_ITEM_PHOTO_MAX_BYTES,
  LOST_ITEM_PHOTO_MAX_EDGE,
  LOST_ITEM_RETURN_METHOD_LABELS,
  LOST_ITEM_SHIPPING_PAYER_LABELS,
  LOST_ITEM_STATUS_LABELS,
  LOST_ITEM_THUMB_MAX_BYTES,
  LOST_ITEM_THUMB_MAX_EDGE,
} from '@hotelos/hotel-contracts';
import { tNow } from '../i18n/translate.js';
import { apiBlob } from './api.js';

/**
 * Kayıp eşya ekranlarının ortakları (modül 21).
 */

export const lostItemKeys = Object.freeze({
  all: ['lost-items'],
  list: (filters) => ['lost-items', 'list', filters],
  summary: () => ['lost-items', 'summary'],
  detail: (id) => ['lost-items', 'detail', id],
  candidates: (id) => ['lost-items', 'candidates', id],
  owners: (q) => ['lost-items', 'owners', q],
  settings: () => ['lost-items', 'settings'],
});

export const categoryLabel = (value) => tNow(`lostItems.categoryCode.${value}`, LOST_ITEM_CATEGORY_LABELS[value] ?? value);
export const statusLabel = (value) => tNow(`lostItems.status.${value}`, LOST_ITEM_STATUS_LABELS[value] ?? value);
export const channelLabel = (value) => tNow(`lostItems.channel.${value}`, LOST_ITEM_CONTACT_CHANNEL_LABELS[value] ?? value);
export const disposalLabel = (value) => tNow(`lostItems.disposal.${value}`, LOST_ITEM_DISPOSAL_LABELS[value] ?? value);
export const returnMethodLabel = (value) => tNow(`lostItems.returnMethod.${value}`, LOST_ITEM_RETURN_METHOD_LABELS[value] ?? value);
export const shippingPayerLabel = (value) => tNow(`lostItems.shippingPayer.${value}`, LOST_ITEM_SHIPPING_PAYER_LABELS[value] ?? value);

export const STATUS_TONES = Object.freeze({ STORED: 'info', MATCHED: 'warning', RETURNED: 'success', DISPOSED: 'neutral' });

/** Eşyanın ekran yolu. */
export const lostItemPath = (id) => `/kayip-esya/${id}`;

/** Fotoğrafın API yolu (oturumla okunur). */
export const photoPath = (itemId, photoId, size = 'full') => `/lost-items/${itemId}/photos/${photoId}?size=${size}`;

/** Bulunduğu yer: "Oda 203" ya da yazılı yer. */
export const placeText = (item) => (item.roomNumber ? tNow('lostItems.room', { room: item.roomNumber }) : item.locationText ?? '—');

/** Fotoğrafın tarayıcıda küçültme sınırları (sunucu aynılarını denetler). */
export const LOST_ITEM_PHOTO_LIMITS = Object.freeze({
  maxEdge: LOST_ITEM_PHOTO_MAX_EDGE,
  maxBytes: LOST_ITEM_PHOTO_MAX_BYTES,
  thumbEdge: LOST_ITEM_THUMB_MAX_EDGE,
  thumbBytes: LOST_ITEM_THUMB_MAX_BYTES,
});

/* ─────────────── Oturumla okunan görüntü ─────────────── */

/** Görüntü önbellekte kalma süresi (bellek): liste sayfaları arasında gidip gelince yeniden inmesin. */
const IMAGE_CACHE_MS = 10 * 60_000;

/**
 * Yetki isteyen görüntünün tarayıcı adresi (`blob:`). Bileşen kalkınca adres
 * bırakılır; dosyanın kendisi sorgu önbelleğinde kalır.
 *
 * @param {string | null} path API yolu; `null` → görüntü yok
 * @returns {{ url: string | null, isPending: boolean, isError: boolean }}
 */
export function useProtectedImage(path) {
  const query = useQuery({
    queryKey: ['protected-file', path],
    queryFn: ({ signal }) => apiBlob(path, { signal }),
    enabled: Boolean(path),
    staleTime: Infinity,
    gcTime: IMAGE_CACHE_MS,
    retry: 1,
  });
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!query.data) {
      setUrl(null);
      return undefined;
    }
    const next = URL.createObjectURL(query.data);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [query.data]);
  return { url, isPending: Boolean(path) && query.isPending, isError: query.isError };
}
