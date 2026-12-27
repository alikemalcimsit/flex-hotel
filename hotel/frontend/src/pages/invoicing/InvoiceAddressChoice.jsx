import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { invoiceKeys } from '../../lib/invoicing.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Çıkışta faturanın adresi (107, paket C): taslak açıksa misafirin kayıtlı adresleri düğme olarak dizilir, seçilen
 * taslağın alıcısına yazılır. Kayıtlı adresi olmayan ya da cariye kesilen faturada görünmez.
 *
 * @param {{ invoiceId: string }} props
 */
export function InvoiceAddressChoice({ invoiceId }) {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: invoiceKeys.detail(invoiceId), queryFn: () => api(`/invoices/${invoiceId}`) });
  const choose = useMutation({
    mutationFn: (addressId) => apiPost(`/invoices/${invoiceId}/guest-address`, { addressId, expectedUpdatedAt: query.data.invoice.updatedAt }),
    onSuccess: (data) => {
      queryClient.setQueryData(invoiceKeys.detail(invoiceId), data);
      queryClient.invalidateQueries({ queryKey: invoiceKeys.all });
      toastSuccess(t('invoices.address.saved'));
    },
    onError: (error) => {
      queryClient.invalidateQueries({ queryKey: invoiceKeys.detail(invoiceId) });
      toastError(error.message);
    },
  });
  const addresses = query.data?.guestAddresses ?? [];
  if (addresses.length === 0) return null;
  const selected = addresses.find((row) => row.selected);
  return (
    <div className="flex w-full flex-col gap-1.5">
      <span className="text-xs font-semibold text-ink-muted">{t('invoices.address.label')}</span>
      <ChoiceChips
        label={t('invoices.address.label')}
        options={addresses.map((row) => ({ value: row.id, label: addressLabel(t, row) }))}
        value={selected?.id ?? ''}
        onChange={(value) => value && value !== selected?.id && choose.mutate(value)}
        disabled={choose.isPending}
        required
      />
      {selected && <p className="text-xs text-ink-muted">{[selected.name, selected.place].filter(Boolean).join(' · ')}</p>}
    </div>
  );
}

/** "Fatura · Demir A.Ş." ya da "Ev · Ankara". @param {(key: string) => string} t @param {any} row */
export const addressLabel = (t, row) => `${t(`guests.addressKind.${row.kind}`)} · ${row.name ?? row.buyer.city}`;
