import { ROLES, ROLE_LABELS } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';

const EMPTY_USER = Object.freeze({ name: '', email: '', role: 'FRONT_DESK' });
const MAX_USERS = 20;

/**
 * Adım 5: personel hesapları (isteğe bağlı). Parolayı sunucu üretir; kurulum bitince bir kez gösterilir.
 *
 * @param {{ value: { users: any[] }, errors: Record<string, string>, canManage: boolean, disabled: boolean, onChange: (next: { users: any[] }) => void }} props
 */
export function SetupUsersStep({ value, errors, canManage, disabled, onChange }) {
  const t = useT();
  const { users } = value;
  const set = (index, key, next) => onChange({ users: users.map((user, at) => (at === index ? { ...user, [key]: next } : user)) });
  const roleOptions = ROLES.map((role) => ({ value: role, label: t(`layout.role.${role}`, ROLE_LABELS[role] ?? role) }));

  if (!canManage) return <Alert tone="info">{t('setup.users.noPermission')}</Alert>;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-soft">{t('setup.users.hint')}</p>
      {users.length === 0 && <p className="text-sm text-ink-muted">{t('setup.users.empty')}</p>}
      {users.map((user, index) => (
        <div key={index} className="grid items-end gap-3 rounded-card border border-black/10 p-3 sm:grid-cols-[1.2fr_1.5fr_1fr_auto]">
          <Input label={t('setup.users.name')} value={user.name} onChange={(event) => set(index, 'name', event.target.value)} error={errors[`users.${index}.name`]} maxLength={120} disabled={disabled} />
          <Input label={t('setup.users.email')} type="email" value={user.email} onChange={(event) => set(index, 'email', event.target.value)} error={errors[`users.${index}.email`]} maxLength={200} disabled={disabled} />
          <Select label={t('setup.users.role')} value={user.role} options={roleOptions} onChange={(event) => set(index, 'role', event.target.value)} error={errors[`users.${index}.role`]} disabled={disabled} />
          <Button variant="outline" size="sm" icon="trash" aria-label={t('setup.users.remove')} disabled={disabled} onClick={() => onChange({ users: users.filter((_, at) => at !== index) })} />
        </div>
      ))}
      {errors.users && <p className="text-sm text-danger-ink">{errors.users}</p>}
      <div><Button variant="outline" size="sm" icon="plus" disabled={disabled || users.length >= MAX_USERS} onClick={() => onChange({ users: [...users, { ...EMPTY_USER }] })}>{t('setup.users.add')}</Button></div>
    </div>
  );
}
