import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import EtfLookthrough from './etf-lookthrough';
import PortfolioShocks from './portfolio-shocks';
import PortfolioRisk from './portfolio-risk';
import { assetHref } from './assets';
import { formatPercent, groupHoldings, type Holding, type HoldingsAccount } from './holding-data';
import { accountLabel, formatMoney, useAccountSnapshot } from './portfolio';
import { AccountHeader, ALL_ACCOUNTS, connectionErrors, Freshness, Notice } from './workspace';

function ResearchLink({ holding }: { holding: Holding }) {
  return <a href={assetHref(holding) + '?view=research'}>Open {holding.symbol} research <ArrowUpRight size={14} aria-hidden /></a>;
}

export default function PortfolioLab() {
  const { snapshot, pending, networkError, refresh } = useAccountSnapshot<HoldingsAccount>('/api/holdings');
  const [scope, setScope] = useState(ALL_ACCOUNTS);
  const [selected, setSelected] = useState('');
  const accounts = snapshot?.accounts ?? [];
  const account = accounts.find(row => row.id === scope);
  const all = groupHoldings(accounts).holdings;
  const scoped = account ? groupHoldings([account]).holdings : all;
  const active = all.find(row => row.id === selected);
  const accountValues = accounts.map(row => {
    const { holdings } = groupHoldings([row]);
    return { account: row, byId: new Map(holdings.map(holding => [holding.id, holding])) };
  });
  const stale = networkError || Boolean(snapshot?.error) || accounts.some(row => row.stale || row.positions === null);
  const updatedAt = accounts.flatMap(row => row.updatedAt ? [row.updatedAt] : []).sort()[0] ?? null;
  const loading = pending && !snapshot;
  const rows = [...all].sort((a, b) => (b.marketValue ?? -Infinity) - (a.marketValue ?? -Infinity) || a.symbol.localeCompare(b.symbol));

  return <>
    <AccountHeader title="Portfolio Lab" description="Compare the positions you hold across Robinhood accounts."
      accounts={accounts} selected={account?.id} onSelect={setScope} pending={pending} refresh={refresh} />
    <Freshness pending={pending} loading={loading} warning={stale} updatedAt={updatedAt} />
    {stale && <Notice>{snapshot?.error ? connectionErrors[snapshot.error] : 'Some holdings could not be refreshed. Coverage may be partial or include previous values.'}</Notice>}
    <PortfolioRisk key={account?.id ?? ALL_ACCOUNTS} holdings={scoped} loading={loading} />
    <section className="report-card lab-panel" aria-labelledby="lab-overlap">
      <div className="lab-heading"><div><h2 id="lab-overlap">Account Overlap</h2>
        <p>{all.filter(row => row.accountCount > 1).length} shared holdings · Cells show weight within each account’s priced longs.</p></div></div>
      {rows.length > 0 ? <div className="table-scroll" role="region" aria-label="Account overlap table" tabIndex={0}>
        <table className="lab-table">
          <thead><tr><th scope="col">Asset</th>{accountValues.map(({ account: row }, index) =>
            <th scope="col" className={row.id === account?.id ? 'lab-account-active' : undefined} key={row.id}>{accountLabel(row, index)}</th>)}
            <th scope="col">Combined value</th></tr></thead>
          <tbody>{rows.map(row => (
            <tr key={row.id} data-selected={row.id === selected}>
              <th scope="row"><button type="button" aria-pressed={row.id === selected} onClick={() => setSelected(row.id)}>
                {row.symbol} <small>{row.kind === 'crypto' ? 'Crypto' : row.accountCount > 1 ? `${row.accountCount} accounts` : ''}</small>
              </button></th>
              {accountValues.map(({ account, byId }) => {
                const position = byId.get(row.id);
                const weight = position?.weight;
                return <td key={account.id}>
                  {account.positions === null ? 'Unavailable' : !position ? '—' : weight == null
                    ? position.marketValue == null ? 'Unpriced' : formatMoney(position.marketValue)
                    : <span className="lab-weight" title={formatMoney(position.marketValue)}
                        style={{ background: `color-mix(in srgb, var(--accent) ${8 + weight * 34}%, var(--surface))` }}>
                      {formatPercent(weight)}
                    </span>}
                </td>;
              })}
              <td>{accounts.some(row => row.positions === null) ? '—' : formatMoney(row.marketValue)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div> : <p>{loading ? 'Loading account positions…' : 'No holdings available.'}</p>}
      {active && <div className="lab-selection"><span><strong>{active.symbol}</strong> · Held in {active.accountCount} {active.accountCount === 1 ? 'account' : 'accounts'}</span>
        <ResearchLink holding={active} /></div>}
      <p className="asset-source">Weights exclude cash, shorts, and unpriced positions. A dash in an account column means the asset is absent from the available holdings.</p>
    </section>
    <EtfLookthrough holdings={scoped} loading={loading} />
    <PortfolioShocks />
  </>;
}
