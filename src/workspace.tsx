import type { ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { AppSelector } from './app-selector';
import { BriefcaseBusiness, ChartNoAxesCombined, Globe2, FileText, CircleAlert, Clock3, Landmark, Layers3, LayoutGrid, RefreshCw, ShieldCheck } from 'lucide-react';
import { accountLabel, typeLabel, type AccountIdentity, updatedLabel } from './portfolio';

export const ALL_ACCOUNTS = 'all';
export const connectionErrors = {
  authentication: 'Robinhood needs you to sign in again through RobinhoodBot.',
  setup: 'The local RobinhoodBot client could not be found. Check the project setup.',
  unavailable: 'Robinhood could not be reached. Try refreshing in a moment.',
};

const navigation = [
  { href: '/', label: 'Overview', Icon: LayoutGrid },
  { href: '/holdings', label: 'Holdings', Icon: BriefcaseBusiness },
  { href: '/accounts', label: 'Accounts', Icon: Landmark },
  { href: '/market', label: 'Market', Icon: Globe2 },
  { href: '/analysis', label: 'Analysis', Icon: ChartNoAxesCombined },
  { href: '/reports', label: 'Reports', Icon: FileText },
];

export function Workspace({ page, appearance, onAppearanceChange, children }: {
  page: string; appearance: string; onAppearanceChange: (value: string) => void; children: ReactNode;
}) {
  return (
    <div className="workspace">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="Portfolio home">
          <span className="brand-mark"><Layers3 size={20} strokeWidth={2} /></span>
          Portfolio
        </a>
        <nav className="navigation" aria-label="Workspace">
          {navigation.map(({ href, label, Icon }) => (
            <a key={href} href={href} aria-current={page === href ? 'page' : undefined}><Icon size={17} /> {label}</a>
          ))}
        </nav>
        <div className="sidebar-footer">
          <SegmentedControl className="sidebar-appearance" label="Appearance" size="sm"
            value={appearance} onChange={onAppearanceChange}>
            <SegmentedControlItem value="slate" label="Slate" />
            <SegmentedControlItem value="light" label="Light" />
            <SegmentedControlItem value="dark" label="Dark" />
          </SegmentedControl>
          <div className="connection">
            <span className="connection-icon"><ShieldCheck size={18} /></span>
            <div><strong>Robinhood</strong><small>Read-only connection</small></div>
          </div>
        </div>
      </aside>
      <main className="main" id="main-content">
        <div className="content">
          {children}
          <footer className="main-footer"><ShieldCheck size={15} /> Portfolio data from Robinhood</footer>
        </div>
      </main>
    </div>
  );
}

export function AccountHeader({ title, description, accounts, selected, onSelect, pending, refresh, extra }: {
  title: string;
  description: string;
  accounts: AccountIdentity[];
  selected?: string;
  onSelect: (id: string) => void;
  pending: boolean;
  refresh: () => void;
  extra?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div><h1>{title}</h1><p>{description}</p></div>
      <div className="page-actions">
        {extra}
        <AppSelector label="Account" hideLabel icon={<Landmark size={15} aria-hidden />}
          options={[
            { value: ALL_ACCOUNTS, label: 'All accounts' },
            ...accounts.map((account, index) => {
              const label = accountLabel(account, index);
              const type = typeLabel(account.type);
              return { value: account.id, label, description: type && type !== label ? type : undefined };
            }),
          ]}
          value={selected ?? ALL_ACCOUNTS} onChange={onSelect} width={188} />
        <Button label="Refresh" icon={<RefreshCw size={15} />} size="lg" isLoading={pending} onClick={refresh} />
      </div>
    </header>
  );
}

export function Freshness({ pending, loading, warning, updatedAt }: {
  pending: boolean; loading: boolean; warning: boolean; updatedAt: string | null;
}) {
  return (
    <div className="freshness" role="status">
      <span className={`status-dot ${warning ? 'status-warning' : updatedAt ? 'status-ok' : ''}`} />
      <span>{loading ? 'Connecting to Robinhood' : pending ? 'Refreshing' : warning ? 'Refresh needed' : updatedAt ? 'Up to date' : 'Awaiting data'}</span>
      {updatedAt && <>
        <span className="status-divider" />
        <Clock3 size={14} />
        <time dateTime={updatedAt} title={new Date(updatedAt).toLocaleString()}>
          Last updated {updatedLabel(updatedAt)}
        </time>
      </>}
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return <div className="notice" role="alert"><CircleAlert size={17} />{children}</div>;
}
