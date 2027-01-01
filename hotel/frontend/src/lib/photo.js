import { preparePhoto as prepare } from '@hotelos/ui';
import { tNow } from '../i18n/translate.js';

/**
 * Fotoğrafı yüklemeye hazırlar (`@hotelos/ui`); olmazsa nedenini kullanıcının dilinde söyler.
 * @param {File} file
 * @param {{ maxEdge: number, maxBytes: number, thumbEdge: number, thumbBytes: number }} limits
 */
export async function preparePhoto(file, limits) {
  try {
    return await prepare(file, limits);
  } catch (error) {
    if (error?.name !== 'PhotoError') throw error;
    throw new Error(tNow(`components.photo.${error.code}`), { cause: error });
  }
}
