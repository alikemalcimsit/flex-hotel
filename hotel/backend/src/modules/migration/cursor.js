import { MIGRATION_ENTITIES, MIGRATION_LEGACY_ENTITY_ORDER } from '@hotelos/hotel-contracts';

/**
 * Göçün uzun iş imleci (modül 69): hangi varlıkta olunduğu adıyla tutulur (`entity`; bitince null). Kontratlar eklenmeden
 * önce başlamış işin imleci sırayı `entityIndex` ile tutuyordu; o imleç eski sıradan okunur ki yayın sırasında süren iş
 * yanlış varlığa atlamasın.
 */

/** @param {any} state @returns {string | null} */
export function cursorEntity(state) {
  if (state && 'entity' in state) return state.entity;
  return MIGRATION_LEGACY_ENTITY_ORDER[state?.entityIndex ?? 0] ?? null;
}

/** Sıradaki varlığın başlangıç imleci (önceki varlığın eklerini taşır, ör. kapasite yükü). @param {any} state @param {string} entity */
export function advanceCursor(state, entity) {
  const { entityIndex: _legacy, ...rest } = state;
  return { ...rest, entity: MIGRATION_ENTITIES[MIGRATION_ENTITIES.indexOf(entity) + 1] ?? null, after: -1, ref: null, nullsDone: false };
}

/** İlk imleç. @param {Record<string, unknown>} [extra] */
export const firstCursor = (extra = {}) => ({ entity: MIGRATION_ENTITIES[0], after: -1, ref: null, nullsDone: false, ...extra });
