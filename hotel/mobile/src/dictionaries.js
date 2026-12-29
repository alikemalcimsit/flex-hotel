import { mergeAreas } from '@panel/i18n/keys.js';
import enAuth from '@panel/i18n/en/auth.js';
import enCommon from '@panel/i18n/en/common.js';
import enComponents from '@panel/i18n/en/components.js';
import enLayout from '@panel/i18n/en/layout.js';
import enMobile from '@panel/i18n/en/mobile.js';
import enNav from '@panel/i18n/en/nav.js';
import trAuth from '@panel/i18n/tr/auth.js';
import trCommon from '@panel/i18n/tr/common.js';
import trComponents from '@panel/i18n/tr/components.js';
import trLayout from '@panel/i18n/tr/layout.js';
import trMobile from '@panel/i18n/tr/mobile.js';
import trNav from '@panel/i18n/tr/nav.js';

/**
 * Telefona inen sözlük: panelin sözlüğünden yalnız uygulamada görünen alanlar (`vite.config.js` panelinkinin yerine koyar). TR / EN
 * eşitliğini panelin sözlük testi denetler.
 */
export const DICTIONARIES = Object.freeze({
  tr: mergeAreas({ auth: trAuth, common: trCommon, components: trComponents, layout: trLayout, mobile: trMobile, nav: trNav }),
  en: mergeAreas({ auth: enAuth, common: enCommon, components: enComponents, layout: enLayout, mobile: enMobile, nav: enNav }),
});
