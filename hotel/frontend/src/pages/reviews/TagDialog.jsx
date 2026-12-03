import { useState } from 'react';
import { REVIEW_DEPARTMENTS, SURVEY_SENTIMENTS, SURVEY_TOPICS, reviewTagSchema } from '@hotelos/hotel-contracts';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { MultiChips } from '../../components/MultiChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPut } from '../../lib/api.js';
import { toastSuccess } from '../../store/toast.js';
import { ReviewDialog, useReviewSubmit } from './ReviewDialog.jsx';

const FORM_ID = 'review-tag-form';

/**
 * "Etiketi düzelt" (modül 54, `reviews.manage`): duygu, en çok 5 konu, en çok 4 departman. Personel etiketi AI etiketinin yerine
 * geçer; "Yeniden analiz" onu siler.
 * @param {{ review: any, onClose: () => void }} props
 */
export function TagDialog({ review, onClose }) {
  const t = useT();
  const sentimentOptions = SURVEY_SENTIMENTS.map((value) => ({ value, label: t(`reviews.sentiment.${value}`) }));
  const topicOptions = SURVEY_TOPICS.map((value) => ({ value, label: t(`reviews.topic.${value}`) }));
  const departmentOptions = REVIEW_DEPARTMENTS.map((value) => ({ value, label: t(`reviews.department.${value}`) }));
  const [sentiment, setSentiment] = useState(review.analysis.sentiment ?? '');
  const [topics, setTopics] = useState(/** @type {string[]} */ (review.analysis.topics ?? []));
  const [departments, setDepartments] = useState(/** @type {string[]} */ (review.analysis.departments ?? []));
  const { submit, errors, serverError, busy } = useReviewSubmit({
    schema: reviewTagSchema,
    request: (body) => apiPut(`/reviews/${review.id}/tags`, body),
    onSuccess: () => {
      toastSuccess(t('reviews.tag.saved'));
      onClose();
    },
  });
  return (
    <ReviewDialog title={t('reviews.tag.title')} formId={FORM_ID} busy={busy} onClose={onClose} submitLabel={t('reviews.tag.save')} serverError={serverError}>
      <form
        id={FORM_ID}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit({ sentiment: sentiment || undefined, topics, departments });
        }}
      >
        <ChoiceChips label={t('reviews.tag.sentiment')} options={sentimentOptions} value={sentiment} onChange={(value) => value && setSentiment(value)} />
        {errors.sentiment && <p className="-mt-3 text-xs font-semibold text-sec-strong">{errors.sentiment}</p>}
        <MultiChips label={t('reviews.tag.topics')} options={topicOptions} values={topics} onChange={setTopics} disabled={busy} error={errors.topics} />
        <MultiChips label={t('reviews.tag.departments')} options={departmentOptions} values={departments} onChange={setDepartments} disabled={busy} error={errors.departments} />
      </form>
    </ReviewDialog>
  );
}
