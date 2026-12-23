import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { MIN_PASSWORD_LENGTH, ROLES, ROLE_LABELS, resetPasswordSchema, updateUserSchema, userInputSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { securityKeys } from '../../lib/security.js';
import { useCrudResource } from '../../lib/useCrudResource.js';
import { validateWith } from '../../lib/validate.js';
import { useAuthStore } from '../../store/auth.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { UserSecurityModal } from './UserSecurityModal.jsx';

/** Rol adı (etkin dilde; `layout.role.*`). @param {(key: string, fallback?: string) => string} t @param {string} role */
const roleLabel = (t, role) => t(`layout.role.${role}`, ROLE_LABELS[role] ?? role);
const ADMIN_ROLE = 'ADMIN';
const EMPTY = { email: '', name: '', role: 'FRONT_DESK', password: '', isActive: true };

/** Şifre alanının ipucu: otelin en kısa şifre kuralı (Ayarlar → Güvenlik). */
function usePasswordHint() {
  const t = useT();
  const { data } = useQuery({ queryKey: securityKeys.own, queryFn: () => api('/auth/security') });
  return t('settings.users.passwordPlaceholder', { min: data?.minPasswordLength ?? MIN_PASSWORD_LENGTH });
}

/** Kullanıcı yönetimi (modül 2) ve kişilerin güvenliği (modül 71). Ayarlar altındaki liste + form deseni. */
export function UsersTab() {
  const t = useT();
  const resource = useCrudResource({ basePath: '/users', queryKey: ['users'], labels: { singular: 'Kullanıcı' } });
  const [editing, setEditing] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [securityId, setSecurityId] = useState(null);
  const currentUser = useAuthStore((s) => s.user);
  const canManageUsers = useCan()(PERMISSIONS.USERS_MANAGE);
  /** Yönetici hesabına yalnız yönetici dokunur (sunucu da reddeder). */
  const canManage = (row) => canManageUsers && (row.role !== ADMIN_ROLE || currentUser?.role === ADMIN_ROLE);
  // Pencere listedeki güncel satırı okur: kilit açılınca uyarı kendiliğinden kalkar.
  const securityUser = resource.rows.find((row) => row.id === securityId);

  const columns = [
    {
      key: 'name',
      header: t('settings.common.name'),
      render: (row) => (
        <>
          <span className="block font-semibold">{row.name}</span>
          <span className="block text-ink-soft">{row.email}</span>
        </>
      ),
    },
    { key: 'role', header: t('settings.users.role'), render: (row) => <span className="whitespace-nowrap">{roleLabel(t, row.role)}</span> },
    {
      key: 'isActive',
      header: t('settings.common.status'),
      render: (row) =>
        row.isActive ? <Badge tone="success">{t('settings.common.active')}</Badge> : <Badge tone="neutral">{t('settings.common.inactive')}</Badge>,
    },
    {
      key: 'security',
      header: t('settings.users.twoFactor'),
      render: (row) => (
        <span className="flex flex-wrap gap-1.5">
          {row.twoFactorEnabled ? <Badge tone="success">{t('auth.twoFactor.on')}</Badge> : <Badge tone="neutral">{t('auth.twoFactor.off')}</Badge>}
          {row.lockedUntil && <Badge tone="danger">{t('settings.users.locked')}</Badge>}
        </span>
      ),
    },
    { key: 'lastSeenAt', header: t('settings.users.lastSeen'), render: (row) => <span className="whitespace-nowrap text-ink-muted">{formatDateTime(row.lastSeenAt)}</span> },
  ];

  const toggleActive = (row) =>
    resource.updateMutation.mutate({
      id: row.id,
      values: {
        email: row.email,
        name: row.name,
        role: row.role,
        isActive: !row.isActive,
        expectedUpdatedAt: row.updatedAt,
      },
    });

  return (
    <div className="flex flex-col gap-5">
      <Toolbar
        actions={
          canManageUsers && (
            <Button icon="plus" onClick={() => setEditing(EMPTY)}>
              {t('settings.users.new')}
            </Button>
          )
        }
      >
        <Input
          name="search"
          label={t('settings.common.search')}
          type="search"
          placeholder={t('settings.users.searchPlaceholder')}
          value={resource.search}
          onChange={(event) => resource.setSearch(event.target.value)}
          className="w-full sm:w-80"
        />
      </Toolbar>

      <DataTable
        columns={columns}
        rows={resource.rows}
        meta={resource.meta}
        isLoading={resource.isLoading}
        isFetching={resource.isFetching}
        error={resource.error}
        onRetry={resource.refetch}
        onPageChange={resource.setPage}
        emptyTitle={resource.search ? t('settings.users.emptySearch') : t('settings.users.empty')}
        emptyHint={t('settings.users.emptyHint')}
        rowActions={(row) => (
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" icon="key" onClick={() => setSecurityId(row.id)}>
              {t('settings.users.security')}
            </Button>
            {canManage(row) && (
              <>
                <Button variant="outline" size="sm" icon="pencil" onClick={() => setEditing(row)}>
                  {t('settings.common.edit')}
                </Button>
                <Button
                  variant={row.isActive ? 'dangerSoft' : 'outline'}
                  size="sm"
                  disabled={resource.updateMutation.isPending}
                  onClick={() => toggleActive(row)}
                >
                  {row.isActive ? t('settings.users.deactivate') : t('settings.users.activate')}
                </Button>
              </>
            )}
          </div>
        )}
      />

      {editing && (
        <UserFormModal
          key={editing.id ?? 'new'}
          initial={editing}
          isPending={resource.createMutation.isPending || resource.updateMutation.isPending}
          onClose={() => setEditing(null)}
          onSubmit={(values) => {
            const mutation = editing.id ? resource.updateMutation : resource.createMutation;
            const payload = editing.id ? { id: editing.id, values } : values;
            mutation.mutate(payload, { onSuccess: () => setEditing(null) });
          }}
        />
      )}

      {securityUser && (
        <UserSecurityModal
          user={securityUser}
          isSelf={securityUser.id === currentUser?.id}
          canManage={canManage(securityUser)}
          onResetPassword={() => setResetting(securityUser)}
          onClose={() => setSecurityId(null)}
        />
      )}
      {resetting && <PasswordResetModal user={resetting} onClose={() => setResetting(null)} />}
    </div>
  );
}

function UserFormModal({ initial, onSubmit, onClose, isPending }) {
  const t = useT();
  const passwordHint = usePasswordHint();
  const roleOptions = ROLES.map((role) => ({ value: role, label: roleLabel(t, role) }));
  const isEdit = Boolean(initial.id);
  const [form, setForm] = useState({
    email: initial.email ?? '',
    name: initial.name ?? '',
    role: initial.role ?? 'FRONT_DESK',
    password: '',
    isActive: initial.isActive ?? true,
  });
  const [errors, setErrors] = useState({});

  const setField = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    // Düzenlemede şifre yok; Güvenlik penceresinden sıfırlanır. expectedUpdatedAt
    // optimistic lock için forma girilmeden eklenir.
    const result = isEdit
      ? validateWith(updateUserSchema, {
          email: form.email,
          name: form.name,
          role: form.role,
          isActive: form.isActive,
          expectedUpdatedAt: initial.updatedAt,
        })
      : validateWith(userInputSchema, {
          email: form.email,
          name: form.name,
          role: form.role,
          password: form.password,
          isActive: form.isActive,
        });

    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onSubmit(result.data);
  }

  return (
    <Modal
      open
      title={isEdit ? t('settings.users.editTitle') : t('settings.users.new')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="user-form" icon="check" disabled={isPending}>
            {isPending ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={handleSubmit} className="grid gap-5 sm:grid-cols-2">
        <Input label={t('settings.common.name')} name="name" value={form.name} onChange={setField('name')} error={errors.name} />
        <Input
          label={t('settings.common.email')}
          name="email"
          type="email"
          autoComplete="off"
          value={form.email}
          onChange={setField('email')}
          error={errors.email}
        />
        <Select label={t('settings.users.role')} name="role" value={form.role} onChange={setField('role')} options={roleOptions} error={errors.role} />
        {isEdit ? (
          <div className="flex items-end pb-1">
            <Checkbox
              name="isActive"
              label={t('settings.common.active')}
              hint={t('settings.users.activeHint')}
              checked={form.isActive}
              onChange={setField('isActive')}
            />
          </div>
        ) : (
          <Input
            label={t('settings.users.password')}
            name="password"
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={setField('password')}
            error={errors.password}
            placeholder={passwordHint}
          />
        )}
      </form>
    </Modal>
  );
}

function PasswordResetModal({ user, onClose }) {
  const t = useT();
  const passwordHint = usePasswordHint();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const mutation = useMutation({
    mutationFn: (value) => apiPost(`/users/${user.id}/reset-password`, { password: value }),
    onSuccess: () => {
      toastSuccess(t('settings.users.passwordReset'));
      onClose();
    },
    onError: (mutationError) => {
      setError(mutationError.message);
      toastError(mutationError.message);
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(resetPasswordSchema, { password });
    if (!result.ok) {
      setError(result.errors.password ?? t('settings.users.passwordInvalid'));
      return;
    }
    setError('');
    mutation.mutate(result.data.password);
  }

  return (
    <Modal
      open
      title={t('settings.users.resetTitle', { name: user.name })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="reset-password-form" icon="check" disabled={mutation.isPending}>
            {mutation.isPending ? t('common.saving') : t('settings.users.updatePassword')}
          </Button>
        </>
      }
    >
      <form id="reset-password-form" onSubmit={handleSubmit}>
        <Input
          label={t('settings.users.newPassword')}
          name="password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setError('');
          }}
          error={error}
          placeholder={passwordHint}
        />
      </form>
      <Alert tone="info" className="mt-4">
        {t('settings.users.resetInfo')}
      </Alert>
    </Modal>
  );
}
