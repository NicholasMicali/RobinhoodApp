import { LoadingPane } from './loading-pane';
import { useEffect, useState } from 'react';
import { assetHref } from './assets';
import { groupHoldings, type HoldingsAccount } from './holding-data';
import { changeTone, signedPercent } from './holding-changes';
import { PortfolioRibbon } from './portfolio-ribbon';
import { AssetLookup } from './asset-lookup';
import { Button } from '@astryxdesign/core/Button';
import {
  ArrowRight, FileText, Landmark,
} from 'lucide-react';
import {
  type Account, accountLabel, aggregate, formatMoney, typeLabel, useAccountSnapshot,
} from './portfolio';

import { AccountHeader, ALL_ACCOUNTS, connectionErrors, Freshness, Notice } from './workspace';

export function Overview() {
  const { snapshot, pending, networkError, refresh } = useAccountSnapshot<Account>('/api/portfolio');
  const holdings = useAccountSnapshot<HoldingsAccount>('/api/holdings');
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
  const scopedHoldings = (holdings.snapshot?.accounts ?? []).filter(account => !selected || account.id === selected.id);
  const currentHoldings = holdings.networkError ? [] : scopedHoldings.filter(account => !account.stale);
  const mix = groupHoldings(currentHoldings).holdings;
  const scopeLabel = selected ? accountLabel(selected, accounts.indexOf(selected))
    : accounts.length ? `Across ${accounts.length} Robinhood ${accounts.length === 1 ? 'account' : 'accounts'}`
    : 'Robinhood brokerage accounts';

  return (
    <div className="overview-edition">
      <AccountHeader title="Portfolio Overview" description="Balances across your Robinhood accounts."
        accounts={accounts} selected={selected?.id} onSelect={select} pending={pending || holdings.pending} refresh={() => { refresh(); holdings.refresh(); }} />
      <Freshness pending={pending} loading={loading} warning={stale || Boolean(snapshot?.error)} updatedAt={lastUpdated} />
      {message && <Notice>{message}</Notice>}
      <section className="edition-balance" aria-label="Portfolio balances" aria-busy={loading}>
        <div className="edition-balance-header">
          <div><h2>Total portfolio value</h2>
            <div className={`edition-total ${loading ? 'loading-value' : ''}`}>{formatMoney(balance?.total, balance?.currency)}</div>
            <p>{scopeLabel}</p></div>
          <dl>{([
            ['Cash', balance?.cash], ['Equities', balance?.equity], ['Crypto', balance?.crypto],
          ] as const).map(([label, value]) => <div key={label}>
            <dt>{label}</dt><dd>{formatMoney(value, balance?.currency)}</dd>
          </div>)}</dl>
        </div>
        <PortfolioRibbon key={selected?.id ?? ALL_ACCOUNTS} holdings={mix}
          cash={!stale && balance?.currency === 'USD' && balance.cash !== null ? Number(balance.cash) : null}
          loading={loading || (holdings.pending && !holdings.snapshot)}
          partial={stale || holdings.networkError || currentHoldings.length < visibleAccounts.length ||
            currentHoldings.some(account => account.positions === null) || mix.some(row => row.marketValue === null)} />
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
      <AssetLookup />
      <TopMovers accounts={holdings.snapshot?.accounts ?? []} accountId={selected?.id}
        loading={holdings.pending && !holdings.snapshot} unavailable={holdings.networkError || Boolean(holdings.snapshot?.error)} />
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
    </div>
  );
}

function TopMovers({ accounts, accountId, loading, unavailable }: {
  accounts: HoldingsAccount[]; accountId?: string; loading: boolean; unavailable: boolean;
}) {
  const scoped = accountId ? accounts.filter(account => account.id === accountId) : accounts;
  const partial = scoped.some(account => account.stale || account.positions === null);
  const movers = groupHoldings(scoped).holdings
    .flatMap(holding => holding.dayChange === null ? [] : [{ ...holding, change: holding.dayChange }])
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.symbol.localeCompare(b.symbol))
    .slice(0, 7);
  const scale = Math.abs(movers[0]?.change ?? 0) || 1;

  return <section className="accounts-panel overview-movers" aria-labelledby="movers-heading" aria-busy={loading}>
    <div className="panel-heading">
      <div><h2 id="movers-heading">Today’s biggest movers</h2>
        <p>Held stocks and ETFs · latest trade vs. previous close</p></div>
      <a href="/holdings">Holdings <ArrowRight size={14} aria-hidden /></a>
    </div>
    {loading ? <LoadingPane label="Loading today’s movers…" rows={2} />
      : unavailable ? <p className="empty">Latest price changes are unavailable.</p>
      : movers.length ? <ul className="movers-list">
        {movers.map(mover => <li key={mover.id}><a href={assetHref(mover)}>
          <strong>{mover.symbol}</strong>
          <span className={changeTone(mover.change)}>{signedPercent(mover.change)}</span>
          <span className="mover-track" aria-hidden="true"><i data-loss={mover.change < 0}
            style={{ width: (Math.abs(mover.change) / scale * 50) + '%' }} /></span>
        </a></li>)}
      </ul> : <p className="empty">No price changes available for these holdings.</p>}
    {!unavailable && partial && <p className="movers-note">Some accounts couldn’t be refreshed.</p>}
  </section>;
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
    <div className="edition-report-icon"><FileText size={24} aria-hidden /></div>
    <div><h2 id="briefing-followup">Portfolio briefing</h2>
      {report && <><time dateTime={report.editedAt}>{new Date(report.editedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</time>
        <h3>{report.title}</h3></>}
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
