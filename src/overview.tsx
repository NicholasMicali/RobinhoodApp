import { useState } from 'react';
import { AssetLookup } from './asset-lookup';
import { Button } from '@astryxdesign/core/Button';
import {
  ArrowDownRight, ArrowRight, Bitcoin, BriefcaseBusiness, Landmark, Wallet,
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
      <AssetLookup />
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
      <section className="accounts-panel" aria-labelledby="accounts-heading">
        <div className="panel-heading">
          <div>
            <h2 id="accounts-heading">Accounts</h2>
            <p>{accounts.length ? `${accounts.length} Robinhood ${accounts.length === 1 ? 'account' : 'accounts'}` : 'Robinhood brokerage'}</p>
          </div>
          {selected && <Button label="Show all accounts" variant="secondary" onClick={() => select(ALL_ACCOUNTS)} />}
        </div>
        {accounts.length ? (
          <div className="table-scroll">
            <table className="overview-accounts-table">
              <thead>
                <tr><th scope="col">Account</th><th scope="col">Portfolio value</th><th scope="col">Cash</th><th scope="col">Equity value</th></tr>
              </thead>
              <tbody>
                {accounts.map((account, index) => (
                  <AccountRow key={account.id} account={account} index={index}
                    active={selected?.id === account.id} onSelect={() => select(account.id)} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">{loading ? 'Loading your accounts…' : message ? 'Account data is unavailable.' : 'Robinhood returned no accounts.'}</p>
        )}
      </section>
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

function AccountRow({ account, index, active, onSelect }: {
  account: Account; index: number; active: boolean; onSelect: () => void;
}) {
  const title = accountLabel(account, index);
  const type = typeLabel(account.type);
  const { balance } = account;
  return (
    <tr className={active ? 'active-row' : undefined}>
      <th scope="row">
        <button className="account-link" type="button" aria-pressed={active} onClick={onSelect}>
          <span className="account-icon"><Landmark size={17} /></span>
          <span className="account-text">
            <span className="account-name">{title}</span>
            {type && type !== title && <small>{type}</small>}
            {account.stale && <small className="value-stale">{balance ? 'Previous balance' : 'Unavailable'}</small>}
          </span>
          {active ? <ArrowDownRight size={15} className="row-arrow" /> : <ArrowRight size={15} className="row-arrow" />}
        </button>
      </th>
      <td className="primary-number">{formatMoney(balance?.total, balance?.currency)}</td>
      <td>{formatMoney(balance?.cash, balance?.currency)}</td>
      <td>{formatMoney(balance?.equity, balance?.currency)}</td>
    </tr>
  );
}
