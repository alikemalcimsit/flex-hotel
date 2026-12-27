import { useState } from 'react';
import { REGISTRATION_CARD_LANGUAGES, REGISTRATION_CARD_MAX } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Select } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { withQuery } from '../../lib/api.js';
import { openPdf } from '../../lib/pdf.js';

/**
 * Konaklama belgesini yazdır (paket B): bir ya da birçok rezervasyon, her biri kendi sayfasında. Dil seçilmezse her
 * misafirin belgesi kendi dilinde çıkar.
 *
 * @param {{ ids: string[], onClose: () => void }} props
 */
export function RegistrationCardDialog({ ids, onClose }) {
  const t = useT();
  const [lang, setLang] = useState('auto');
  const [showPrice, setShowPrice] = useState(true);
  const tooMany = ids.length > REGISTRATION_CARD_MAX;
  const print = () => {
    openPdf(withQuery('/front-desk/registration-cards', { ids: ids.join(','), lang, showPrice }), t('frontDesk.card.fileName'));
    onClose();
  };
  return (
    <Modal
      open
      size="sm"
      title={ids.length > 1 ? t('frontDesk.card.titleMany', { count: ids.length }) : t('frontDesk.card.title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button icon="fileText" onClick={print} disabled={tooMany}>{t('frontDesk.card.print')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-soft">{t('frontDesk.card.hint')}</p>
        {tooMany && <Alert tone="warning" title={t('frontDesk.card.tooMany', { max: REGISTRATION_CARD_MAX })} />}
        <Select
          label={t('frontDesk.card.language')}
          value={lang}
          onChange={(event) => setLang(event.target.value)}
          options={REGISTRATION_CARD_LANGUAGES.map((value) => ({ value, label: t(`frontDesk.card.language.${value}`) }))}
        />
        <Checkbox label={t('frontDesk.card.showPrice')} hint={t('frontDesk.card.showPriceHint')} checked={showPrice} onChange={(event) => setShowPrice(event.target.checked)} />
      </div>
    </Modal>
  );
}
