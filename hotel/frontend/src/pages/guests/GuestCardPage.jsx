import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ID_DOCUMENT_TYPE_LABELS, SUGGESTED_GUEST_TAGS, guestCardUpdateSchema, hasLoyalTag, maskIdNumber } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Icon, Input } from '@hotelos/ui';
import { IdReadBadge, IdScanDialog } from '../../components/IdScanDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { StandingBadges } from '../../components/StandingBadges.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useI18n, useT } from '../../i18n/index.jsx';
import { countryName } from '../../lib/countryNames.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { contactText, useCardActions, useGuestCard } from '../../lib/crm.js';
import { PRIVACY_PATH } from '../../lib/privacy.js';
import { stillFromDocument } from '../../lib/idScan.js';
import { kbsExtrasBody, kbsExtrasForm } from '../../lib/kbsFormat.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';
import { IdentityFields, identityBody, toIdentityForm } from '../front-desk/IdentityFields.jsx';
import { KbsIdentityFields } from '../front-desk/KbsIdentityFields.jsx';
import { PreferencesTab } from './PreferencesTab.jsx';
import { NotesTab } from './NotesTab.jsx';
import { StaysTab } from './StaysTab.jsx';
import { SpendTab } from './SpendTab.jsx';
import { MergeDialog } from './MergeDialog.jsx';
import { GuestContactCard } from './GuestContactCard.jsx';
import { GuestRecognitionCard } from './GuestRecognitionCard.jsx';
import { RecognitionFields, recognitionBody, recognitionForm } from './RecognitionFields.jsx';
import { LoyaltyGuestBox } from '../loyalty/LoyaltyGuestBox.jsx';

const TABS = ['prefs', 'stays', 'spend', 'notes'];

/** Misafir kartı (modül 22): özet, tercihler, geçmiş, harcama, notlar, birleştirme. */
export function GuestCardPage() {
  const t = useT();
  const { locale } = useI18n();
  const { id } = useParams();
  const can = useCan();
  const query = useGuestCard(id);
  const actions = useCardActions(id);
  const [tab, setTab] = useState('prefs');
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);

  if (query.isPending || query.isError) return <QueryFallback query={query} errorTitle={t('guests.card.loadFailed')} />;
  const guest = query.data;
  const canManage = can(PERMISSIONS.GUESTS_MANAGE);

  const toggleTag = (tag) => {
    const next = guest.tags.includes(tag) ? guest.tags.filter((item) => item !== tag) : [...guest.tags, tag];
    actions.update.mutate({ tags: next });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={guest.name}
        description={contactText(guest)}
        actions={
          <span className="flex gap-2">
            {canManage && <Button variant="outline" icon="pencil" onClick={() => setEditing(true)}>{t('guests.card.edit')}</Button>}
            {can(PERMISSIONS.GUESTS_MERGE) && <Button variant="outline" icon="checkCheck" onClick={() => setMerging(true)}>{t('guests.card.merge')}</Button>}
          </span>
        }
      />

      {guest.privacyState === 'LIMITED' && (
        <Alert tone="info" title={t('guests.card.privacyTitle')}>
          {t('guests.card.privacyText')}
        </Alert>
      )}

      {/* İşaretler (VIP, sorunlu, sadık) ve etiketler; "Sadık" etiketi varken aynı söz iki kez yazılmaz */}
      <div className="flex flex-wrap items-center gap-2">
        <StandingBadges standing={guest.standing && { ...guest.standing, isLoyal: guest.standing.isLoyal && !hasLoyalTag(guest.tags) }} />
        {guest.tags.map((tag) => (
          <Badge key={tag} tone="neutral">
            {tag}
            {canManage && <button type="button" className="ml-1" onClick={() => toggleTag(tag)} aria-label={t('guests.card.removeTag', { tag })}><Icon name="close" className="size-3" /></button>}
          </Badge>
        ))}
        {canManage && SUGGESTED_GUEST_TAGS.filter((tag) => !guest.tags.includes(tag)).map((tag) => (
          <button key={tag} type="button" onClick={() => toggleTag(tag)} className="rounded-full border border-dashed border-line-strong px-3 py-1 text-xs font-semibold text-ink-muted hover:border-ink hover:text-ink">
            + {tag}
          </button>
        ))}
      </div>

      {/* Kimlik (modül 59: belgeden okunduysa rozet) */}
      <p className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
        <Icon name="user" className="size-4 text-ink-muted" />
        {guest.idType ? `${ID_DOCUMENT_TYPE_LABELS[guest.idType] ? t(`frontDesk.idType.${guest.idType}`) : guest.idType} · ${maskIdNumber(guest.idNumber) ?? '—'}${guest.nationality ? ` · ${countryName(guest.nationality, locale)}` : ''}${guest.birthDate ? ` · ${formatDate(guest.birthDate)}` : ''}` : `${t('guests.card.noIdentity')}${guest.nationality ? ` · ${countryName(guest.nationality, locale)}` : ''}`}
        <IdReadBadge read={guest.idRead} />
        {/* KVKK (modül 71): resepsiyonda "verimi silin" diyen misafirin başvurusu buradan açılır. */}
        {can(PERMISSIONS.PRIVACY_MANAGE) && (
          <Link to={PRIVACY_PATH} state={{ guest: { id: guest.id, name: guest.name, phone: guest.phone, email: guest.email } }} className="ml-auto text-xs font-semibold text-ink-muted underline underline-offset-4 hover:text-ink">
            {t('guests.card.privacyRequest')}
          </Link>
        )}
      </p>

      {/* Özet */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryTile label={t('guests.card.stays')} value={guest.summary.stayCount} hint={guest.summary.firstStayOn ? t('guests.card.firstStay', { date: formatDate(guest.summary.firstStayOn) }) : t('guests.card.noStaysYet')} icon="bed" />
        <SummaryTile label={t('guests.card.totalSpend')} value={formatMoney(guest.summary.totalSpend)} hint={t('guests.card.totalSpendHint')} icon="wallet" />
        <SummaryTile label={t('guests.card.lastStay')} value={guest.summary.lastStay ? formatDate(guest.summary.lastStay.checkIn) : '—'} hint={guest.summary.lastStay?.confirmationCode ?? ''} icon="calendar" />
      </div>

      <GuestRecognitionCard guest={guest} actions={actions} canManage={canManage} />

      <GuestContactCard guest={guest} canManage={canManage} />

      {/* Sadakat (modül 56) */}
      {can(PERMISSIONS.LOYALTY_VIEW) && <LoyaltyGuestBox guestId={guest.id} />}

      {/* Sekmeler */}
      <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-control border border-line bg-surface p-1 shadow-soft">
        {TABS.map((key) => (
          <button key={key} type="button" onClick={() => setTab(key)}
            className={`shrink-0 whitespace-nowrap rounded-item px-4 py-2 text-sm font-semibold transition-colors ${tab === key ? 'bg-ink text-white' : 'text-ink-muted hover:bg-black/[0.04] hover:text-ink'}`}>
            {t(`guests.card.tab.${key}`)}
          </button>
        ))}
      </div>

      {tab === 'prefs' && <PreferencesTab preferences={guest.preferences} actions={actions} canManage={canManage} />}
      {tab === 'stays' && <StaysTab guestId={id} />}
      {tab === 'spend' && <SpendTab guestId={id} />}
      {tab === 'notes' && <NotesTab notes={guest.notes} actions={actions} canManage={canManage} />}

      {editing && <EditCardModal guest={guest} actions={actions} onClose={() => setEditing(false)} />}
      <MergeDialog open={merging} onClose={() => setMerging(false)} target={guest} />
    </div>
  );
}

/**
 * Kart düzenleme. Kimlik girişteki kurallarla (TC no sağlaması, uyruk listesi, eksiksiz belge) ve girişteki
 * bileşenle; "Kimlik tara" (modül 59) okunanı alan alan karşılaştırıp forma yazar. Boş bırakılan telefon /
 * e-posta silinir.
 */
function EditCardModal({ guest, actions, onClose }) {
  const t = useT();
  const { today } = useHotelToday();
  const [form, setForm] = useState({ firstName: guest.firstName, lastName: guest.lastName, phone: guest.phone ?? '', email: guest.email ?? '' });
  // Belgesi olmayan kartta tür tahmin edilmez: tahmin, yalnız uyruğu düzelten kişiden belge numarası isterdi.
  const initialIdentity = { ...toIdentityForm({ idType: guest.idType, idNumber: guest.idNumber, nationality: guest.nationality, birthDate: guest.birthDate }), idType: guest.idType ?? '' };
  const [identity, setIdentity] = useState(initialIdentity);
  // KBS ek alanları (modül 58): boş bırakılan karttan silinir.
  const [extras, setExtras] = useState(() => kbsExtrasForm(guest));
  const [recognition, setRecognition] = useState(() => recognitionForm(guest));
  const [read, setRead] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [errors, setErrors] = useState({});
  const set = (k, v) => setForm({ ...form, [k]: v });
  const identityChanged = !stillFromDocument(identityBody(identity), identityBody(initialIdentity));
  const documentRead = read && stillFromDocument(identityBody(identity), read.snapshot) ? read.documentRead : null;

  const save = () => {
    const body = {
      firstName: form.firstName,
      lastName: form.lastName,
      phone: form.phone,
      email: form.email,
      ...(identityChanged || documentRead ? identityBody(identity) : {}),
      ...kbsExtrasBody(extras),
      ...recognitionBody(recognition),
      documentRead,
    };
    const result = validateWith(guestCardUpdateSchema, body);
    if (!result.ok) {
      setErrors(Object.fromEntries(Object.entries(result.errors).map(([key, message]) => [`card.${key}`, message])));
      return;
    }
    setErrors({});
    actions.update.mutate(body, {
      onSuccess: () => {
        toastSuccess(t('guests.edit.saved'));
        onClose();
      },
      onError: (error) => {
        if (error.fields) setErrors(Object.fromEntries(Object.entries(error.fields).map(([key, message]) => [`card.${key}`, message])));
      },
    });
  };
  const error = (key) => errors[`card.${key}`];
  const busy = actions.update.isPending;

  return (
    <Modal open title={t('guests.edit.title')} onClose={busy ? () => {} : onClose} size="lg"
      footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button><Button icon="check" onClick={save} disabled={busy}>{busy ? t('common.saving') : t('common.save')}</Button></div>}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label={t('guests.field.firstName')} value={form.firstName} onChange={(e) => set('firstName', e.target.value)} error={error('firstName')} disabled={busy} />
          <Input label={t('guests.field.lastName')} value={form.lastName} onChange={(e) => set('lastName', e.target.value)} error={error('lastName')} disabled={busy} />
          <Input label={t('guests.field.phone')} type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} error={error('phone')} disabled={busy} />
          <Input label={t('guests.field.email')} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} error={error('email')} disabled={busy} />
        </div>
        <p className="-mt-2 text-xs text-ink-muted">{t('guests.edit.phoneHint')}</p>
        <section className="flex flex-col gap-3" aria-labelledby="card-recognition">
          <h3 id="card-recognition" className="text-sm font-bold text-ink">{t('stay.guest.recognition')}</h3>
          <RecognitionFields value={recognition} onChange={setRecognition} errors={errors} prefix="card" disabled={busy} />
        </section>
        <section className="flex flex-col gap-3" aria-labelledby="card-identity">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="card-identity" className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
              {t('guests.edit.identity')}
              <IdReadBadge read={documentRead ? { at: null } : !identityChanged && !read ? guest.idRead : null} />
              {read && !documentRead && <Badge tone="warning">{t('guests.edit.changedAfterRead')}</Badge>}
            </h3>
            <Button size="sm" variant="outline" icon="camera" onClick={() => setScanning(true)} disabled={busy}>{t('guests.edit.scanId')}</Button>
          </div>
          {error('documentRead') && <p className="text-xs font-semibold text-sec-strong">{error('documentRead')}</p>}
          <IdentityFields value={identity} onChange={setIdentity} errors={errors} prefix="card" optional disabled={busy} />
          <KbsIdentityFields value={extras} onChange={setExtras} errors={errors} prefix="card" disabled={busy} />
        </section>
      </div>
      {scanning && (
        <IdScanDialog
          title={t('guests.edit.scanIdTitle', { name: guest.name })}
          current={{ firstName: form.firstName, lastName: form.lastName, ...identity }}
          today={today}
          matchEndpoint="/guests/identity-matches"
          excludeGuestIds={[guest.id]}
          onApply={({ values, documentRead: fromDocument }) => {
            const next = { idType: values.idType ?? '', idNumber: values.idNumber ?? '', nationality: values.nationality ?? '', birthDate: values.birthDate ?? '' };
            setIdentity(next);
            setRead(fromDocument ? { snapshot: identityBody(next), documentRead: fromDocument } : null);
            setForm((current) => ({ ...current, firstName: values.firstName || current.firstName, lastName: values.lastName || current.lastName }));
            setErrors({});
          }}
          onClose={() => setScanning(false)}
        />
      )}
    </Modal>
  );
}
