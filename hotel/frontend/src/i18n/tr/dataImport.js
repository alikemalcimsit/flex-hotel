import { IMPORT_FIELDS, IMPORT_KIND_LABELS, IMPORT_ROW_STATUS_LABELS } from '@hotelos/hotel-contracts';
import { fromLabels } from '../keys.js';

const fieldTexts = (prop) =>
  Object.fromEntries(Object.entries(IMPORT_FIELDS).flatMap(([kind, fields]) => fields.filter((field) => field[prop]).map((field) => [`${kind}.${field.key}`, field[prop]])));

/** Ekran: pages/data-import (modül 60 çevirisi). Anahtarlar `dataImport.` ile başlar. */
export default Object.freeze({
  ...fromLabels('dataImport.kind.', IMPORT_KIND_LABELS),
  ...fromLabels('dataImport.rowStatus.', IMPORT_ROW_STATUS_LABELS),
  ...fromLabels('dataImport.field.', fieldTexts('label')),
  ...fromLabels('dataImport.fieldHint.', fieldTexts('hint')),
  'dataImport.target.GUESTS': 'Misafirlere git',
  'dataImport.target.RATE_PLANS': 'Fiyat planlarına git',
  'dataImport.filter.ALL': 'Hepsi',
  'dataImport.filter.ERROR': 'Hatalı',
  'dataImport.filter.SKIP': 'Atlanacak',
  'dataImport.filter.OK': 'Hazır',

  'dataImport.page.title': "Excel'den yükle",
  'dataImport.page.description': "Misafir listesini ya da fiyat planlarını Excel'den toplu yükleyin. Dosyanın sütunlarını alanlarla eşleştirin, satırlar denetlensin; hata yoksa tek seferde içe aktarılır.",
  'dataImport.page.noPermissionTitle': 'Yükleme yetkiniz yok',
  'dataImport.page.noPermissionDescription': 'Misafir yükleme misafir yönetimi, fiyat planı yükleme ayar yönetimi yetkisi ister.',
  'dataImport.page.whatToImport': 'Ne yüklenecek?',

  'dataImport.wizard.readFailed': 'Dosya okunamadı: {message}',
  'dataImport.wizard.templateFailed': 'Şablon hazırlanamadı: {message}',
  'dataImport.wizard.importedTitle': '{count} kayıt içe aktarıldı',
  'dataImport.wizard.skipped': '{count} satır sistemde zaten olduğu için atlandı.',
  'dataImport.wizard.noneSkipped': 'Atlanan satır yok.',
  'dataImport.wizard.replayed': ' (Bu yükleme daha önce yapılmıştı; yeniden yazılmadı.)',
  'dataImport.wizard.newFile': 'Yeni dosya yükle',
  'dataImport.wizard.stepFile': '1. Dosya',
  'dataImport.wizard.fileHint': 'Şablonu indirip doldurabilir ya da kendi dosyanızı seçebilirsiniz; ilk satır başlık olmalı. En fazla 2000 satır.',
  'dataImport.wizard.downloadTemplate': 'Şablonu indir',
  'dataImport.wizard.reading': 'Okunuyor…',
  'dataImport.wizard.pickAnother': 'Başka dosya seç',
  'dataImport.wizard.pickFile': 'Dosya seç (.xlsx)',
  'dataImport.wizard.fileInput': 'Excel dosyası',
  'dataImport.wizard.fileRows': '{name} · {count} satır',
  'dataImport.wizard.stepMapping': '2. Sütunları eşleştirin',
  'dataImport.wizard.mappingHint': 'Başlık adlarından önerildi; yanlışsa değiştirin. Yıldızlı alanlar zorunlu.',
  'dataImport.wizard.missingRequired': 'Eşlenmemiş zorunlu alan: {fields}',
  'dataImport.wizard.checking': 'Denetleniyor…',
  'dataImport.wizard.check': 'Denetle',
  'dataImport.wizard.stepResult': '3. Denetim sonucu',
  'dataImport.wizard.hasErrors': "Hatalı satırlar varken yükleme yapılmaz. Excel'de düzeltip dosyayı yeniden seçin ya da eşleştirmeyi değiştirip yeniden denetleyin.",
  'dataImport.wizard.importing': 'İçe aktarılıyor…',
  'dataImport.wizard.import': 'İçe aktar ({count} kayıt)',

  'dataImport.history.title': 'Yükleme geçmişi',
  'dataImport.history.loadFailed': 'Yükleme geçmişi okunamadı',
  'dataImport.history.empty': 'Henüz yükleme yapılmadı.',
  'dataImport.history.line': '{created} yüklendi · {skipped} atlandı · {total} satır · {user} · {time}',

  'dataImport.mapping.none': '— Eşleme yok —',
  'dataImport.mapping.field': 'Alan',
  'dataImport.mapping.column': 'Dosyadaki sütun',
  'dataImport.mapping.samples': 'Örnek değerler',
  'dataImport.mapping.columnAria': '{field} sütunu',

  'dataImport.result.total': '{count} satır',
  'dataImport.result.ok': '{count} hazır',
  'dataImport.result.skipped': '{count} zaten var',
  'dataImport.result.errors': '{count} hatalı',
  'dataImport.result.show': 'Göster',
  'dataImport.result.empty': 'Bu süzgeçte satır yok.',
  'dataImport.result.excelRow': 'Excel satırı',
  'dataImport.result.status': 'Durum',
  'dataImport.result.record': 'Kayıt',
  'dataImport.result.note': 'Açıklama',
  'dataImport.result.truncated': 'İlk {count} satır gösteriliyor.',
});
