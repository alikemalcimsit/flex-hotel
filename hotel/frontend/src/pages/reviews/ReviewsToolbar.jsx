import { REVIEW_DEPARTMENTS, REVIEW_REPLY_STATUSES, REVIEW_SOURCES, SURVEY_SENTIMENTS, SURVEY_TOPICS } from '@hotelos/hotel-contracts';
import { Input, Select } from '@hotelos/ui';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';


/** Süzgeç anahtarları (adres satırında tutulur; `analysisStatus` özet kutusundan). */
export const REVIEW_FILTER_KEYS = Object.freeze(['source', 'sentiment', 'topic', 'department', 'replyStatus', 'analysisStatus', 'from', 'to', 'sort']);

/**
 * Yorum listesi süzgeçleri.
 * @param {{ values: Record<string, string>, onChange: (key: string, value: string) => void, searchText: string, onSearch: (text: string) => void, actions?: React.ReactNode }} props
 */
export function ReviewsToolbar({ values, onChange, searchText, onSearch, actions }) {
  const t = useT();
  const optionsOf = (codes, prefix) => [{ value: '', label: t('reviews.toolbar.any') }, ...codes.map((value) => ({ value, label: t(`${prefix}${value}`, value) }))];
  const sortOptions = [
    { value: 'recent', label: t('reviews.toolbar.sortRecent') },
    { value: 'lowest', label: t('reviews.toolbar.sortLowest') },
    { value: 'highest', label: t('reviews.toolbar.sortHighest') },
  ];
  const select = (key, label, options, width = 'sm:w-40') => (
    <Select label={label} name={`reviews-${key}`} options={options} value={values[key] ?? ''} onChange={(event) => onChange(key, event.target.value)} className={`w-full ${width}`} />
  );
  return (
    <Toolbar actions={actions}>
      {select('source', t('reviews.toolbar.source'), optionsOf(REVIEW_SOURCES, 'reviews.source.'))}
      {select('sentiment', t('reviews.toolbar.sentiment'), optionsOf(SURVEY_SENTIMENTS, 'reviews.sentiment.'), 'sm:w-36')}
      {select('topic', t('reviews.toolbar.topic'), optionsOf(SURVEY_TOPICS, 'reviews.topic.'))}
      {select('department', t('reviews.toolbar.department'), optionsOf(REVIEW_DEPARTMENTS, 'reviews.department.'), 'sm:w-44')}
      {select('replyStatus', t('reviews.toolbar.reply'), optionsOf(REVIEW_REPLY_STATUSES, 'reviews.replyStatus.'))}
      <Input label={t('reviews.toolbar.from')} name="reviews-from" type="date" value={values.from ?? ''} onChange={(event) => onChange('from', event.target.value)} className="w-full sm:w-40" />
      <Input label={t('reviews.toolbar.to')} name="reviews-to" type="date" value={values.to ?? ''} onChange={(event) => onChange('to', event.target.value)} className="w-full sm:w-40" />
      <Input label={t('reviews.toolbar.search')} name="reviews-search" placeholder={t('reviews.toolbar.searchPlaceholder')} value={searchText} onChange={(event) => onSearch(event.target.value)} className="w-full sm:w-56" />
      <Select label={t('reviews.toolbar.sort')} name="reviews-sort" options={sortOptions} value={values.sort || 'recent'} onChange={(event) => onChange('sort', event.target.value)} className="w-full sm:w-40" />
    </Toolbar>
  );
}
