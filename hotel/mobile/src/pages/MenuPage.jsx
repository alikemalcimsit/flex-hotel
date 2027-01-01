import { useState } from 'react';
import { EmptyState, Icon, Input } from '@hotelos/ui';
import { useT } from '@panel/i18n/index.jsx';
import { useNavText } from '@panel/i18n/useNavText.js';
import { visibleSections } from '@panel/layout/navigation.js';
import { useHotelContext } from '@panel/lib/useHotel.js';
import { useAuthStore } from '@panel/store/auth.js';
import { PanelLink } from '../components/PanelLink.jsx';
import { searchMenu } from '../lib/shortcuts.js';

/** @param {{ entries: Array<{ to: string, icon: string, label: string, parent?: string | null }> }} props */
function LinkList({ entries }) {
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface shadow-card">
      {entries.map((entry) => (
        <li key={`${entry.parent ?? ''}${entry.to}`}>
          <PanelLink to={entry.to} className="flex min-h-13 items-center gap-3 px-4 py-2.5 active:bg-surface-muted">
            <Icon name={entry.icon} className="size-5 shrink-0 text-ink-muted" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ink">{entry.label}</span>
              {entry.parent && <span className="block text-xs text-ink-muted">{entry.parent}</span>}
            </span>
            <Icon name="chevronRight" className="size-4 shrink-0 text-ink-muted" />
          </PanelLink>
        </li>
      ))}
    </ul>
  );
}

/** Panelin bütün ekranları: kişinin yan menüsüyle aynı liste. */
export function MenuPage() {
  const t = useT();
  const nav = useNavText();
  const role = useAuthStore((s) => s.user?.role);
  const permissions = useAuthStore((s) => s.permissions);
  const vertical = useHotelContext().data?.vertical;
  const [term, setTerm] = useState('');
  const sections = visibleSections(role, permissions, vertical);
  const isSearching = term.trim() !== '';
  const found = isSearching ? searchMenu(sections, term, t) : [];

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-[1.6rem] font-bold leading-tight text-ink">{t('mobile.menu.title')}</h1>
      <Input type="search" label={t('mobile.menu.search')} value={term} onChange={(event) => setTerm(event.target.value)} autoComplete="off" enterKeyHint="search" />
      {isSearching ? (
        found.length > 0 ? (
          <LinkList entries={found} />
        ) : (
          <EmptyState icon="search" title={t('mobile.menu.nothing')} description={t('mobile.menu.nothingHint')} />
        )
      ) : (
        sections.map((section) => (
          <section key={section.id} aria-labelledby={`menu-${section.id}`}>
            <h2 id={`menu-${section.id}`} className="mb-2 px-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
              {nav.section(section)}
            </h2>
            <LinkList entries={section.items.map((item) => ({ to: item.to, icon: item.icon, label: nav.item(item) }))} />
          </section>
        ))
      )}
    </div>
  );
}
