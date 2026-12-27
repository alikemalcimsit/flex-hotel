import { useState } from 'react';
import { MAX_PROBLEM_REASON_LENGTH, guestCardUpdateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useI18n, useT } from '../../i18n/index.jsx';
import { countryName, languageName } from '../../lib/countryNames.js';
import { formatDate } from '../../lib/format.js';
import { vipLabel } from '../../lib/stayProfile.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';

/**
 * Misafir kartında tanıma bölümü (paket A): geldiği ülke, dili, kalıcı VIP seviyesi, üyelikleri ve sorunlu misafir
 * işareti. İşaret sebebiyle birlikte konur; kaldırılınca sebep karttan silinir (kim, ne zaman yaptı denetim izinde).
 *
 * @param {{ guest: any, actions: ReturnType<typeof import('../../lib/crm.js').useCardActions>, canManage: boolean }} props
 */
export function GuestRecognitionCard({ guest, actions, canManage }) {
  const t = useT();
  const { locale } = useI18n();
  /** `mark` | `clear` | null */
  const [dialog, setDialog] = useState(null);
  const { problem } = guest;

  return (
    <Card
      title={t('stay.guest.recognition')}
      actions={
        canManage ? (
          problem ? (
            <>
              <Button size="sm" variant="ghost" icon="pencil" onClick={() => setDialog('mark')}>{t('stay.guest.editProblem')}</Button>
              <Button size="sm" variant="outline" icon="check" onClick={() => setDialog('clear')}>{t('stay.guest.clearProblem')}</Button>
            </>
          ) : (
            <Button size="sm" variant="outline" icon="alertTriangle" onClick={() => setDialog('mark')}>{t('stay.guest.markProblem')}</Button>
          )
        ) : null
      }
    >
      {problem && (
        <Alert tone="danger" title={t('stay.notice.problem')} className="mb-4">
          <p className="whitespace-pre-wrap text-sm text-ink">{problem.reason ?? t('stay.notice.noReason')}</p>
          <p className="mt-1 text-xs">{problem.by ? t('stay.guest.problemBy', { name: problem.by, date: formatDate(problem.at) }) : t('stay.notice.problemAt', { date: formatDate(problem.at) })}</p>
        </Alert>
      )}
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Fact label={t('stay.guest.residence')}>{guest.residenceCountry ? countryName(guest.residenceCountry, locale) : '—'}</Fact>
        <Fact label={t('stay.guest.language')}>{guest.language ? languageName(guest.language, locale) : '—'}</Fact>
        <Fact label={t('stay.guest.vip')}>{guest.vipLevel ? vipLabel(guest.vipLevel) : t('stay.form.vipNone')}</Fact>
        <Fact label={t('stay.guest.memberships')}>
          {guest.memberships.length === 0
            ? t('stay.guest.noMemberships')
            : guest.memberships.map((entry) => (
                <span key={`${entry.program}-${entry.number}`} className="block">
                  {entry.program} <span className="font-mono text-xs text-ink-muted">{entry.number}</span>
                </span>
              ))}
        </Fact>
      </dl>
      {dialog === 'mark' && <ProblemDialog guest={guest} actions={actions} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog === 'clear'}
        title={t('stay.guest.clearProblem')}
        message={t('stay.guest.clearProblemMessage', { name: guest.name })}
        confirmLabel={t('stay.guest.clearProblem')}
        confirmVariant="primary"
        confirmIcon="check"
        isPending={actions.update.isPending}
        onConfirm={() =>
          actions.update.mutate({ problem: null }, {
            onSuccess: () => {
              toastSuccess(t('stay.guest.problemCleared'));
              setDialog(null);
            },
            onError: () => setDialog(null),
          })
        }
        onClose={() => setDialog(null)}
      />
    </Card>
  );
}

/** @param {{ label: string, children: React.ReactNode }} props */
function Fact({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}

/** Sorunlu işareti ve sebebi. @param {{ guest: any, actions: any, onClose: () => void }} props */
function ProblemDialog({ guest, actions, onClose }) {
  const t = useT();
  const [reason, setReason] = useState(guest.problem?.reason ?? '');
  const [error, setError] = useState(null);
  const busy = actions.update.isPending;

  function submit(event) {
    event.preventDefault();
    const body = { problem: { reason } };
    const result = validateWith(guestCardUpdateSchema, body);
    if (!result.ok) {
      setError(result.errors['problem.reason'] ?? Object.values(result.errors)[0]);
      return;
    }
    setError(null);
    actions.update.mutate(body, {
      onSuccess: () => {
        toastSuccess(t('stay.guest.problemSaved'));
        onClose();
      },
      onError: (failure) => setError(failure.fields?.['problem.reason'] ?? failure.message),
    });
  }

  return (
    <Modal
      open
      size="md"
      title={t('stay.guest.problemTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="guest-problem-form" icon="check" disabled={busy}>{busy ? t('common.saving') : t('common.save')}</Button>
        </>
      }
    >
      <form id="guest-problem-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <Textarea label={t('stay.guest.problemReason')} rows={3} maxLength={MAX_PROBLEM_REASON_LENGTH} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t('stay.guest.problemPlaceholder')} error={error ?? undefined} disabled={busy} />
        <p className="text-xs text-ink-muted">{t('stay.guest.problemHint')}</p>
      </form>
    </Modal>
  );
}
