import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Icon } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { useAgencyBonusLive, useBonusRule } from '../../lib/agencyBonus.js';
import { agencyKeys } from '../../lib/agencies.js';
import { api, withQuery } from '../../lib/api.js';
import { BonusRuleForm } from './BonusRuleForm.jsx';

/**
 * Yeni prim kuralı (modül 35). Acente kartından gelinirse (`?acente=`) acente
 * seçili gelir.
 */
export function NewBonusRulePage() {
  const t = useT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const agencyId = params.get('acente');
  const preset = useQuery({
    queryKey: agencyKeys.options({ id: agencyId }),
    queryFn: () => api(withQuery('/agencies/options', { id: agencyId })),
    enabled: Boolean(agencyId),
  });
  const agency = preset.data?.items?.[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <BackLink to={agencyId ? `/acenteler/${agencyId}/prim` : '/acente-primleri'} label={agencyId ? t('agencyBonus.formPage.agency') : t('agencyBonus.formPage.back')} />
      <PageHeader title={t('agencyBonus.formPage.newTitle')} description={t('agencyBonus.formPage.newDescription')} />
      {agencyId && (preset.isPending || preset.isError) ? (
        <QueryFallback query={preset} errorTitle={t('agencyBonus.formPage.agencyFailed')} />
      ) : (
        <BonusRuleForm
          key={agency?.id ?? 'empty'}
          defaultAgency={agency ? { id: agency.id, code: agency.code, name: agency.name } : null}
          onSaved={(rule) => navigate(`/acente-primleri/kural/${rule.id}`)}
          onCancel={() => navigate(-1)}
        />
      )}
    </div>
  );
}

/** Kuralı düzenler (taslak ya da yürürlükte; hak edişi onaya gitmemişse). */
export function EditBonusRulePage() {
  const t = useT();
  const { ruleId } = useParams();
  const navigate = useNavigate();
  const query = useBonusRule(ruleId);
  useAgencyBonusLive();

  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink to={`/acente-primleri/kural/${ruleId}`} label={t('agencyBonus.formPage.rule')} />
        <QueryFallback query={query} errorTitle={t('agencyBonus.formPage.ruleFailed')} />
      </div>
    );
  }
  const rule = query.data;
  const locked = rule.status === 'CANCELLED' || (rule.bonus && rule.bonus.status !== 'DRAFT');
  return (
    <div className="flex flex-col gap-6">
      <BackLink to={`/acente-primleri/kural/${rule.id}`} label={rule.name} />
      <PageHeader title={t('agencyBonus.formPage.editTitle')} description={`${rule.agency.name} · ${rule.name}`} />
      {locked ? (
        <Alert tone="warning" title={t('agencyBonus.formPage.lockedTitle')}>
          {rule.status === 'CANCELLED' ? t('agencyBonus.formPage.lockedCancelled') : t('agencyBonus.formPage.lockedSubmitted')}
        </Alert>
      ) : (
        <BonusRuleForm rule={rule} onSaved={() => navigate(`/acente-primleri/kural/${rule.id}`)} onCancel={() => navigate(`/acente-primleri/kural/${rule.id}`)} />
      )}
    </div>
  );
}

/** @param {{ to: string, label: string }} props */
function BackLink({ to, label }) {
  return (
    <Link to={to} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-ink">
      <Icon name="arrowLeft" className="size-4" />
      {label}
    </Link>
  );
}
