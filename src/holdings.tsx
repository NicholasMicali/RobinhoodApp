import { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Bitcoin, Building2, ChevronRight } from 'lucide-react';
import { Allocation } from './allocation';
import { assetHref } from './assets';
import { AssetLookup } from './asset-lookup';
import { formatPercent, formatQuantity, groupHoldings, type Holding, type HoldingsAccount } from './holding-data';
import { accountLabel, formatMoney, useAccountSnapshot } from './portfolio';
import { AccountHeader, ALL_ACCOUNTS, connectionErrors, Freshness, Notice } from './workspace';

const columns = [
  { key: 'symbol', label: 'Asset' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'marketValue', label: 'Market value' },
  { key: 'weight', label: '% of priced longs' },
] as const;

type SortColumn = typeof columns[number]['key'];
type Sort = { key: SortColumn; direction: 'ascending' | 'descending' };

function compare(a: Holding, b: Holding, sort: Sort) {
  const first = a[sort.key];
  const second = b[sort.key];
  if (first === null || second === null) {
    if (first !== second) return first === null ? 1 : -1;
    return a.id.localeCompare(b.id);
  }
  const ordered = typeof first === 'string' ? first.localeCompare(String(second)) : first - Number(second);
  return ordered * (sort.direction === 'ascending' ? 1 : -1) || a.id.localeCompare(b.id);
}

export default function Holdings() {
  const { snapshot, pending, networkError, refresh } = useAccountSnapshot<HoldingsAccount>('/api/holdings');
  const [selection, select] = useState(ALL_ACCOUNTS);
  const [sort, setSort] = useState<Sort>({ key: 'marketValue', direction: 'descending' });
  const accounts = snapshot?.accounts ?? [];
  const selected = accounts.find(account => account.id === selection);
  const visible = selected ? [selected] : accounts;
  const { holdings, pricedLongValue } = groupHoldings(visible);
  const rows = [...holdings].sort((a, b) => compare(a, b, sort));
  const accountDataAvailable = visible.length > 0 && visible.every(account => account.positions !== null);
  const missingQuotes = holdings.some(holding => holding.marketValue === null);
  const stale = networkError || visible.some(account => account.stale);
  const loading = pending && !snapshot && !networkError;
  const lastUpdated = visible.flatMap(account => account.updatedAt ? [account.updatedAt] : []).sort()[0] ?? null;
  const sourceNotice = networkError ? 'The local connection dropped. Try refreshing.'
    : snapshot?.error ? connectionErrors[snapshot.error]
    : stale ? 'Some positions could not be refreshed. Available rows may show previous values.'
    : null;
  const scope = selected ? accountLabel(selected, accounts.indexOf(selected))
    : accounts.length ? `Across ${accounts.length} ${accounts.length === 1 ? 'account' : 'accounts'}` : 'All accounts';

  function sortBy(key: SortColumn) {
    setSort(prior => ({
      key,
      direction: prior.key === key
        ? prior.direction === 'ascending' ? 'descending' : 'ascending'
        : key === 'symbol' ? 'ascending' : 'descending',
    }));
  }

  return (
    <>
      <AccountHeader title="Holdings" description="Stocks, ETFs, and crypto across your Robinhood accounts."
        accounts={accounts} selected={selected?.id} onSelect={select} pending={pending} refresh={refresh} />
      <AssetLookup />
      <Freshness pending={pending} loading={loading} warning={stale || Boolean(snapshot?.error)} updatedAt={lastUpdated} />
      {sourceNotice && <Notice>{sourceNotice}</Notice>}
      {missingQuotes && !sourceNotice && <Notice>Some quotes are unavailable. Allocation uses positions with a price.</Notice>}
      <div className="holdings-summary">
        <section className="holdings-scope" aria-labelledby="scope-heading">
          <div className="hero-decoration" aria-hidden="true"><i /><i /><i /></div>
          <div className="hero-inner">
            <span className="holdings-scope-label">{scope}</span>
            <div className="holdings-count">{accountDataAvailable ? holdings.length : '—'}</div>
            <h2 id="scope-heading">{holdings.length === 1 ? 'Holding' : 'Holdings'}{!selected && ' grouped by symbol'}</h2>
          </div>
        </section>
        <Allocation holdings={holdings} total={pricedLongValue}
          placeholder={loading ? 'Loading allocation…' : !accountDataAvailable ? 'Allocation is unavailable for this account scope.' : undefined} />
      </div>
      <section className="accounts-panel holdings-panel" aria-labelledby="positions-heading">
        <div className="panel-heading">
          <div>
            <h2 id="positions-heading">Positions</h2>
            <p>{selected ? scope : 'Grouped by asset and symbol'}</p>
          </div>
        </div>
        {rows.length > 0 ? (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Sortable holdings table">
            <table className="holdings-table">
              <thead>
                <tr>
                  {columns.map(({ key, label }) => {
                    const active = sort.key === key;
                    const Icon = !active ? ArrowUpDown : sort.direction === 'ascending' ? ArrowUp : ArrowDown;
                    return (
                      <th key={key} scope="col" aria-sort={active ? sort.direction : undefined}>
                        <button type="button" className="sort-button" onClick={() => sortBy(key)}>
                          {label}<Icon size={13} aria-hidden="true" />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map(row => {
                  const AssetIcon = row.kind === 'crypto' ? Bitcoin : Building2;
                  const kind = row.kind === 'crypto' ? 'Crypto' : 'Equity';
                  const label = selected ? kind : `${kind} · ${row.accountCount} ${row.accountCount === 1 ? 'account' : 'accounts'}`;
                  return (
                    <tr key={row.id}>
                      <th scope="row">
                        <a className="holding-asset holding-link" href={assetHref(row)}>
                          <span className={`account-icon asset-${row.kind}`}><AssetIcon size={16} aria-hidden="true" /></span>
                          <div><span className="account-name">{row.symbol}</span><small>{label}</small></div>
                          <ChevronRight className="holding-chevron" size={16} aria-hidden="true" />
                        </a>
                      </th>
                      <td>{formatQuantity(row.quantity)}</td>
                      <td className="primary-number">{formatMoney(row.marketValue)}</td>
                      <td>{accountDataAvailable && row.weight !== null ? formatPercent(row.weight) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">{loading ? 'Loading positions…' : accountDataAvailable ? 'No open positions in this view.' : 'Holdings data is unavailable.'}</p>
        )}
      </section>
    </>
  );
}
