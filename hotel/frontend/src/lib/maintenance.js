import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MAINTENANCE_CATEGORY_LABELS,
  MAINTENANCE_PHOTO_MAX_BYTES,
  MAINTENANCE_STATUS_LABELS,
  MAINTENANCE_STATUS_TONES,
  MAINTENANCE_THUMB_MAX_BYTES,
} from '@hotelos/hotel-contracts';
import { api, apiDelete, apiPatch, apiPost, withQuery } from './api.js';
import { tNow } from '../i18n/translate.js';
import { toastError } from '../store/toast.js';

/**
 * Teknik servis / arıza-bakım (modül 20): sorgu anahtarları, React Query
 * kancaları ve etiketler. Canlı kanal yok —
 * işlemden sonra `['maintenance']` ağacı elle tazelenir.
 */

export const maintenanceKeys = Object.freeze({
  all: ['maintenance'],
  tickets: (filters) => ['maintenance', 'tickets', filters],
  ticket: (id) => ['maintenance', 'ticket', id],
  plans: (filters) => ['maintenance', 'plans', filters],
});

export const categoryLabel = (value) => tNow(`maintenance.category.${value}`, MAINTENANCE_CATEGORY_LABELS[value] ?? value);
export const statusLabel = (value) => tNow(`maintenance.status.${value}`, MAINTENANCE_STATUS_LABELS[value] ?? value);
export const statusTone = (value) => MAINTENANCE_STATUS_TONES[value] ?? 'neutral';

/** Etiket okunduğu anda etkin dilde (getter): dil değişince seçenekler de değişir. */
const priorityOption = (value) => Object.freeze({ value, get label() { return tNow(`maintenance.priority.${value}`); } });
export const PRIORITY_OPTIONS = Object.freeze([1, 2, 3, 4, 5].map(priorityOption));
export const priorityLabel = (value) => PRIORITY_OPTIONS.find((o) => o.value === Number(value))?.label ?? String(value);

/** Biletin ekran yolu (personel uyarısı da buraya bağlanır). */
export const ticketPath = (id) => `/teknik-servis/${id}`;
/** Yetki isteyen fotoğrafın API yolu. */
export const photoPath = (ticketId, photoId, size = 'full') => `/maintenance/tickets/${ticketId}/photos/${photoId}?size=${size}`;
/** Konum metni: "Oda 203" ya da yazılı yer. */
export const placeText = (t) => (t.roomNumber ? tNow('maintenance.roomNumber', { room: t.roomNumber }) : t.locationText ?? '—');

/* ─────────────── Sorgular ─────────────── */

export function useTickets(filters) {
  return useQuery({ queryKey: maintenanceKeys.tickets(filters), queryFn: () => api(withQuery('/maintenance/tickets', filters)) });
}

export function useTicket(id) {
  return useQuery({ queryKey: maintenanceKeys.ticket(id), queryFn: () => api(`/maintenance/tickets/${id}`), enabled: Boolean(id) });
}

export function usePlans(filters) {
  return useQuery({ queryKey: maintenanceKeys.plans(filters), queryFn: () => api(withQuery('/maintenance/plans', filters)) });
}

/** Oda seçici için basit oda listesi (numarasıyla). */
export function useRoomOptions() {
  return useQuery({
    queryKey: ['rooms', 'options'],
    queryFn: async () => {
      const data = await api(withQuery('/rooms', { pageSize: 500 }));
      const rows = Array.isArray(data) ? data : data.items ?? [];
      return rows.map((r) => ({ value: r.id, number: r.number }));
    },
    select: (rooms) => rooms.map((r) => ({ value: r.value, label: tNow('maintenance.roomNumber', { room: r.number }) })),
    staleTime: 60_000,
  });
}

/* ─────────────── İşlemler ─────────────── */

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: maintenanceKeys.all });
}

export function useCreateTicket() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (body) => apiPost('/maintenance/tickets', body), onSuccess: invalidate });
}

export function useTicketAction(id) {
  const invalidate = useInvalidate();
  const run = (fn) => ({ mutationFn: fn, onSuccess: invalidate, onError: (e) => toastError(e) });
  return {
    update: useMutation(run((body) => apiPatch(`/maintenance/tickets/${id}`, body))),
    assign: useMutation(run((body) => apiPost(`/maintenance/tickets/${id}/assign`, body))),
    start: useMutation(run(() => apiPost(`/maintenance/tickets/${id}/start`, {}))),
    resolve: useMutation(run((body) => apiPost(`/maintenance/tickets/${id}/resolve`, body))),
    cancel: useMutation(run((body) => apiPost(`/maintenance/tickets/${id}/cancel`, body))),
    addPhoto: useMutation(run((body) => apiPost(`/maintenance/tickets/${id}/photos`, body))),
    removePhoto: useMutation(run((photoId) => apiDelete(`/maintenance/tickets/${id}/photos/${photoId}`))),
  };
}

export function usePlanActions() {
  const invalidate = useInvalidate();
  const run = (fn) => ({ mutationFn: fn, onSuccess: invalidate, onError: (e) => toastError(e) });
  return {
    create: useMutation(run((body) => apiPost('/maintenance/plans', body))),
    update: useMutation(run(({ id, body }) => apiPatch(`/maintenance/plans/${id}`, body))),
    remove: useMutation(run((id) => apiDelete(`/maintenance/plans/${id}`))),
  };
}

/** Fotoğrafın tarayıcıda küçültme sınırları (sunucu aynılarını denetler). */
export const MAINTENANCE_PHOTO_LIMITS = Object.freeze({ maxEdge: 1600, maxBytes: MAINTENANCE_PHOTO_MAX_BYTES, thumbEdge: 320, thumbBytes: MAINTENANCE_THUMB_MAX_BYTES });
