import { Icon } from '@hotelos/ui';

/** iPhone çoğunlukla yüzü, öteki cihazlar parmak izini sorar; tarayıcı hangisi olduğunu söylemez. */
const name = /iPhone/.test(navigator.userAgent) ? 'scanFace' : 'fingerprint';

export const PASSKEY_ICON = name;
/** @param {{ className?: string }} props */
export const PasskeyIcon = (props) => <Icon name={name} {...props} />;
