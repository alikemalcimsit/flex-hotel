import { mergeAreas } from '@panel/i18n/keys.js';
import enAuth from '@panel/i18n/en/auth.js';
import enCommon from '@panel/i18n/en/common.js';
import enComponents from '@panel/i18n/en/components.js';
import enHousekeeping from '@panel/i18n/en/housekeeping.js';
import enLayout from '@panel/i18n/en/layout.js';
import enMobile from '@panel/i18n/en/mobile.js';
import enNav from '@panel/i18n/en/nav.js';
import enStay from '@panel/i18n/en/stay.js';
import trAuth from '@panel/i18n/tr/auth.js';
import trCommon from '@panel/i18n/tr/common.js';
import trComponents from '@panel/i18n/tr/components.js';
import trHousekeeping from '@panel/i18n/tr/housekeeping.js';
import trLayout from '@panel/i18n/tr/layout.js';
import trMobile from '@panel/i18n/tr/mobile.js';
import trNav from '@panel/i18n/tr/nav.js';
import trStay from '@panel/i18n/tr/stay.js';

/**
 * Telefona inen sözlük: panelin sözlüğünden yalnız uygulamada görünen alanlar (`vite.config.js` panelinkinin yerine koyar). TR / EN
 * eşitliğini panelin sözlük testi denetler.
 */
export const DICTIONARIES = Object.freeze({
  tr: mergeAreas({ auth: trAuth, common: trCommon, components: trComponents, housekeeping: trHousekeeping, layout: trLayout, mobile: trMobile, nav: trNav, stay: trStay }),
  en: mergeAreas({ auth: enAuth, common: enCommon, components: enComponents, housekeeping: enHousekeeping, layout: enLayout, mobile: enMobile, nav: enNav, stay: enStay }),
});
