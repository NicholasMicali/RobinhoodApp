import { LoadingPane } from './loading-pane';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Bitcoin, Building2, ChevronRight, LayoutGrid, List, ChartBar, X, ArrowUpRight } from 'lucide-react';
import { PriceSparkline, useDailyHistory } from './daily-history';
import { AppSelector } from './app-selector';
import { changeTone, holdingChange, priceChangePeriods, signedPercent, usePriceChanges } from './holding-changes';
import { Allocation } from './allocation';
import HoldingsVisuals from './holdings-visuals';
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
  { key: 'change', label: 'Price change' },
] as const;

type SortColumn = typeof columns[number]['key'];
type Sort = { key: SortColumn; direction: 'ascending' | 'descending' };

type PositionRow = Holding & { change: number | null };

function compare(a: PositionRow, b: PositionRow, sort: Sort) {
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
  const [view, setView] = useState<'table' | 'map' | 'sectors'>(() =>
    window.location.hash === '#lab-map' ? 'map' : window.location.hash === '#lab-sectors' ? 'sectors' : 'table');
  const [period, setPeriod] = useState('1M');
  const [inspected, inspect] = useState('');
  const [revision, setRevision] = useState(0);
  const [selection, select] = useState(ALL_ACCOUNTS);
  const [sort, setSort] = useState<Sort>({ key: 'marketValue', direction: 'descending' });
  const accounts = snapshot?.accounts ?? [];
  const selected = accounts.find(account => account.id === selection);
  const visible = selected ? [selected] : accounts;
  const { holdings, pricedLongValue } = groupHoldings(visible);
  const history = useDailyHistory(view === 'table' ? holdings.filter(row => row.kind === 'equity').map(row => row.symbol) : []);
  const detail = holdings.find(row => row.id === inspected);
  const { requested, result: changes } = usePriceChanges(view === 'table' && period !== '1D' ? holdings : [], revision);
  const rows = holdings.map(holding => ({
    ...holding,
    change: networkError && period === '1D' ? null : holdingChange(holding, period, changes?.data.changes),
  })).sort((a, b) => compare(a, b, sort));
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
        accounts={accounts} selected={selected?.id} onSelect={select} pending={pending} refresh={() => { refresh(); setRevision(value => value + 1); }} />
      <AssetLookup />
      <div className="holdings-view-links"><a href="/analysis/earnings?source=held">Upcoming earnings</a></div>
      <Freshness pending={pending} loading={loading} warning={stale || Boolean(snapshot?.error)} updatedAt={lastUpdated} />
      {sourceNotice && <Notice>{sourceNotice}</Notice>}
      {missingQuotes && !sourceNotice && <Notice>Some quotes are unavailable. Allocation uses positions with a price.</Notice>}
      <Allocation holdings={holdings} total={pricedLongValue} loading={loading} />
      <div className="explorer-toolbar">
        <div className="explorer-tabs" role="group" aria-label="Holdings view">
          {([{ id: 'table', label: 'Table', Icon: List }, { id: 'map', label: 'Map', Icon: LayoutGrid },
            { id: 'sectors', label: 'Sectors', Icon: ChartBar }] as const).map(({ id, label, Icon }) =>
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}><Icon size={16} aria-hidden />{label}</button>)}
        </div>
        <span>{accountDataAvailable ? `${holdings.length} holdings` : scope} · {formatMoney(accountDataAvailable || pricedLongValue > 0 ? pricedLongValue : null)} in priced longs</span>
      </div>
      <div className={`explorer-layout${detail ? ' explorer-with-detail' : ''}`}>
      <div className="explorer-view pane-enter" key={view}>{view === 'table' ?
      <section className="accounts-panel holdings-panel" aria-labelledby="positions-heading">
        <div className="panel-heading">
          <div>
            <h2 id="positions-heading">Positions</h2>
            <p>{selected ? scope : 'Grouped by asset and symbol'}</p>
            <p>{period === '1D' ? 'Latest equity trade vs. previous close' : 'Split-adjusted equity closes'}
              {requested && !changes ? ' · Loading changes…' : changes?.failed ? ' · Some prices unavailable' : ''}</p>
          </div>
          <AppSelector label="Price change period" value={period} onChange={setPeriod} width={150}
            options={priceChangePeriods.map(value => ({ value, label: value + ' change' }))} />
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
                          {key === 'change' ? period + ' change' : label}<Icon size={13} aria-hidden="true" />
                        </button>
                      </th>
                    );
                  })}
                  <th scope="col">30-day trend</th>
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
                        <button type="button" className="holding-asset holding-link explorer-asset-button" aria-pressed={inspected === row.id} onClick={() => inspect(row.id)}>
                          <span className={`account-icon asset-${row.kind}`}><AssetIcon size={16} aria-hidden="true" /></span>
                          <div><span className="account-name">{row.symbol}</span><small>{label}</small></div>
                          <ChevronRight className="holding-chevron" size={16} aria-hidden="true" />
                        </button>
                      </th>
                      <td>{formatQuantity(row.quantity)}</td>
                      <td className="primary-number">{formatMoney(row.marketValue)}</td>
                      <td>{accountDataAvailable && row.weight !== null ? formatPercent(row.weight) : '—'}</td>
                      <td className={changeTone(row.change)}
                        title={period !== '1D' && row.change !== null ? changes?.data.changes?.[row.symbol]?.through : undefined}>
                        {row.change === null ? '—' : signedPercent(row.change)}
                      </td>
                      <td><PriceSparkline points={row.kind === 'equity' ? history?.data[row.symbol] : undefined}
                        loading={row.kind === 'equity' && !history} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          loading ? <LoadingPane label="Loading positions…" /> : <p className="empty">{accountDataAvailable ? 'No open positions in this view.' : 'Holdings data is unavailable.'}</p>
        )}
      </section>
      : <HoldingsVisuals holdings={holdings} pricedLongValue={pricedLongValue} scope={scope} revision={revision}
          loading={loading} view={view} period={period} setPeriod={setPeriod} selected={inspected} onSelect={inspect} />}</div>
        {detail && <HoldingDetail holding={detail} accounts={accounts} onClose={() => inspect('')} />}
      </div>
    </>
  );
}

function HoldingDetail({ holding, accounts, onClose }: { holding: Holding; accounts: HoldingsAccount[]; onClose: () => void }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (window.matchMedia('(max-width: 900px)').matches) panel.current?.scrollIntoView({ block: 'nearest' });
  }, [holding.id]);
  return <aside ref={panel} className="report-card explorer-detail" aria-label={holding.symbol + ' position details'}>
    <div className="explorer-detail-header"><div><h2>{holding.symbol}</h2><p>{holding.kind === 'crypto' ? 'Crypto' : 'Equity'} · {formatMoney(holding.marketValue)} in view</p></div>
      <button type="button" aria-label="Close position details" onClick={onClose}><X size={18} aria-hidden /></button></div>
    <h3>Across accounts</h3>
    <dl>{accounts.map((account, index) => {
      const entry = groupHoldings([account]).holdings.find(row => row.id === holding.id);
      if (!entry && account.positions !== null) return null;
      return <div key={account.id}><dt>{accountLabel(account, index)}</dt>
        <dd>{entry ? formatMoney(entry.marketValue) : 'Unavailable'}
          {entry && <small>{formatQuantity(entry.quantity)} {holding.kind === 'crypto' ? 'units' : 'shares'}{account.stale ? ' · Previous reading' : ''}</small>}</dd></div>;
    })}</dl>
    <div className="explorer-detail-links">
      <a href={assetHref(holding)}>Open position <ArrowUpRight size={14} aria-hidden /></a>
      <a href={assetHref(holding) + '?view=research'}>Open research <ArrowUpRight size={14} aria-hidden /></a>
    </div>
  </aside>;
}
