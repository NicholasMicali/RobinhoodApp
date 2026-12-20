import { LoadingPane } from './loading-pane';
import { useEffect, useState } from 'react';
import { AssetLookup } from './asset-lookup';
import { Button } from '@astryxdesign/core/Button';
import {
  ArrowRight, Bitcoin, BriefcaseBusiness, FileText, Landmark, Wallet,
} from 'lucide-react';
import {
  type Account, accountLabel, aggregate, formatMoney, typeLabel, useAccountSnapshot,
} from './portfolio';

import { AccountHeader, ALL_ACCOUNTS, connectionErrors, Freshness, Notice } from './workspace';

export function Overview() {
  const { snapshot, pending, networkError, refresh } = useAccountSnapshot<Account>('/api/portfolio');
  const [selection, select] = useState(ALL_ACCOUNTS);
  const accounts = snapshot?.accounts ?? [];
  const selected = accounts.find(account => account.id === selection);
  const visibleAccounts = selected ? [selected] : accounts;
  const stale = networkError || visibleAccounts.some(account => account.stale);
  const freshBalances = visibleAccounts.every(account => !account.stale);
  const balance = selected ? selected.balance : freshBalances ? aggregate(accounts) : null;
  const updateTimes = visibleAccounts.map(account => account.updatedAt).filter(Boolean) as string[];
  const lastUpdated = updateTimes.length ? [...updateTimes].sort()[0] : null;
  const message = networkError ? 'The local connection dropped. Try refreshing.'
    : snapshot?.error ? connectionErrors[snapshot.error]
    : stale ? 'Some account values could not be refreshed. Available balances are shown below.'
    : null;
  const loading = pending && !snapshot && !networkError;
  const scopeLabel = selected ? accountLabel(selected, accounts.indexOf(selected))
    : accounts.length ? `Across ${accounts.length} Robinhood ${accounts.length === 1 ? 'account' : 'accounts'}`
    : 'Robinhood brokerage accounts';

  return (
    <>
      <AccountHeader title="Portfolio Overview" description="Balances across your Robinhood accounts."
        accounts={accounts} selected={selected?.id} onSelect={select} pending={pending} refresh={refresh} />
      <Freshness pending={pending} loading={loading} warning={stale || Boolean(snapshot?.error)} updatedAt={lastUpdated} />
      {message && <Notice>{message}</Notice>}
      <section className="metrics overview-metrics" aria-label="Portfolio balances" aria-busy={loading}>
        <div className="hero">
          <div className="hero-decoration" aria-hidden="true"><i /><i /><i /></div>
          <div className="hero-inner">
            <div className="hero-icon"><Wallet size={22} /></div>
            <h2>Total portfolio value</h2>
            <div className={`hero-value ${loading ? 'loading-value' : ''}`}>{formatMoney(balance?.total, balance?.currency)}</div>
            <p>{scopeLabel}</p>
          </div>
        </div>
        <div className="supporting-metrics">
          <Metric label="Cash" icon={<Landmark size={20} />} value={formatMoney(balance?.cash, balance?.currency)} loading={loading} />
          <Metric label="Equity value" icon={<BriefcaseBusiness size={19} />} value={formatMoney(balance?.equity, balance?.currency)} loading={loading} />
          <Metric label="Crypto value" icon={<Bitcoin size={19} />} value={formatMoney(balance?.crypto, balance?.currency)} loading={loading} />
        </div>
      </section>
      <section className="accounts-panel" aria-labelledby="accounts-heading">
        <div className="panel-heading">
          <div>
            <h2 id="accounts-heading">Accounts</h2>
            <p>{accounts.length ? `${accounts.length} Robinhood ${accounts.length === 1 ? 'account' : 'accounts'}` : 'Robinhood brokerage'}</p>
          </div>
          {selected && <Button label="Show all accounts" variant="secondary" onClick={() => select(ALL_ACCOUNTS)} />}
        </div>
        {accounts.length ? (
          <div className="briefing-accounts">
            {accounts.map((account, index) => <AccountCard key={account.id} account={account} index={index}
              active={selected?.id === account.id} onSelect={() => select(account.id)} />)}
          </div>
        ) : (
          loading ? <LoadingPane label="Loading your accounts…" rows={3} /> : <p className="empty">{message ? 'Account data is unavailable.' : 'Robinhood returned no accounts.'}</p>
        )}
      </section>
      <LatestReport />
      {selected && <section className="report-card overview-funding" aria-labelledby="funding-heading">
        <h2 id="funding-heading">Account funds</h2>
        <p>{scopeLabel}</p>
        <dl>{([
          ['Buying power', selected.balance?.buyingPower],
          ['Unleveraged buying power', selected.balance?.unleveragedBuyingPower],
          ['Crypto buying power', selected.balance?.cryptoBuyingPower],
          ['Pending deposits', selected.balance?.pendingDeposits],
        ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{formatMoney(value, selected.balance?.currency)}</dd></div>)}</dl>
      </section>}
      <AssetLookup />
    </>
  );
}

function Metric({ label, value, loading, icon }: {
  label: string; value: string; loading: boolean; icon: React.ReactNode;
}) {
  return (
    <div className="metric">
      <div className="metric-icon">{icon}</div>
      <div>
        <h2>{label}</h2>
        <p className={loading ? 'loading-value' : undefined}>{value}</p>
      </div>
    </div>
  );
}

function AccountCard({ account, index, active, onSelect }: {
  account: Account; index: number; active: boolean; onSelect: () => void;
}) {
  const title = accountLabel(account, index);
  const type = typeLabel(account.type);
  const { balance } = account;
  return <button type="button" className="briefing-account" aria-pressed={active} onClick={onSelect}>
    <span className="briefing-account-heading">
      <span className="account-icon"><Landmark size={16} aria-hidden /></span>
      <span><strong>{title}</strong>{type && type !== title && <small>{type}</small>}</span>
    </span>
    <strong className="briefing-account-value">{formatMoney(balance?.total, balance?.currency)}</strong>
    <small>Cash {formatMoney(balance?.cash, balance?.currency)}</small>
    <small>Equities {formatMoney(balance?.equity, balance?.currency)}</small>
    {account.stale && <small className="value-stale">{balance ? 'Previous balance' : 'Unavailable'}</small>}
  </button>;
}

type ReportSummary = { id: string; title: string; summary?: string; editedAt: string };

function LatestReport() {
  const [report, setReport] = useState<ReportSummary>();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/reports', { signal: controller.signal, cache: 'no-store' }).then(async response => {
      if (!response.ok) return;
      const reports = await response.json() as ReportSummary[];
      if (!controller.signal.aborted) setReport(current => current ?? [...reports].sort((a, b) => b.editedAt.localeCompare(a.editedAt))[0]);
    }).catch(() => {});
    return () => controller.abort();
  }, []);

  async function generate() {
    setGenerating(true);
    setSaved(false);
    setError('');
    try {
      const response = await fetch('/api/reports/briefing', { method: 'POST', headers: { 'X-Investing-Analysis': '1' } });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.id) throw Error(result?.error ?? 'The briefing could not be generated.');
      setReport(result);
      setSaved(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The briefing could not be generated.');
    } finally {
      setGenerating(false);
    }
  }

  return <section className="report-card briefing-followup" aria-labelledby="briefing-followup">
    <div className="account-icon"><FileText size={18} aria-hidden /></div>
    <div><h2 id="briefing-followup">Portfolio briefing</h2>
      {report && <p><strong>{report.title}</strong></p>}
      {report?.summary && <p>{report.summary}</p>}
      {!report && <p>Capture price moves, upcoming earnings, and thesis reviews in Reports.</p>}
      {saved && <p role="status">Briefing saved to Reports.</p>}
      {error && <p role="alert">{error}</p>}</div>
    <div className="briefing-actions">
      <Button label="Generate briefing" variant="primary" isLoading={generating} isDisabled={generating} onClick={() => void generate()} />
    <a href={report ? '/reports/' + report.id : '/reports'}>{report ? 'Open report' : 'Browse Reports'} <ArrowRight size={15} aria-hidden /></a>
    </div>
  </section>;
}
