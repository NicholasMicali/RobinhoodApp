import { useEffect, useState } from 'react';
import { ResponsiveContainer, Treemap, type TreemapNode } from 'recharts';
import { ArrowUpRight } from 'lucide-react';
import MarketReplay from './market-replay';
import { AppSelector } from './app-selector';
import { assetHref } from './assets';
import { formatPercent, groupHoldings, type Holding, type HoldingsAccount } from './holding-data';
import { accountLabel, formatMoney, useAccountSnapshot } from './portfolio';
import { AccountHeader, ALL_ACCOUNTS, connectionErrors, Freshness, Notice } from './workspace';

type Change = { through: string; periods: { label: string; percent: number }[] };
type Changes = Record<string, Change | null>;
type Metadata = { changes: Changes | null; sectors: Record<string, string> };
const periods = ['1D', '1M', 'YTD'];
const signedPercent = new Intl.NumberFormat('en-US', {
  style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2,
}).format;

function usePriceChanges(query: string, refresh: number) {
  const [result, setResult] = useState<{ query: string; refresh: number; data: Metadata; failed: boolean }>();
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const entries = query.split('&');
    const batches = Array.from({ length: Math.ceil(entries.length / 75) }, (_, index) => entries.slice(index * 75, index * 75 + 75).join('&'));
    Promise.allSettled(batches.map(async batch => {
      const response = await fetch('/api/portfolio-lab/price-changes?' + batch, { signal: controller.signal });
      if (!response.ok) throw Error('History unavailable');
      return await response.json() as Metadata;
    })).then(results => {
      if (controller.signal.aborted) return;
      const responses = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      const data = {
        changes: Object.assign({}, ...responses.map(response => response.changes)),
        sectors: Object.assign({}, ...responses.map(response => response.sectors)),
      };
      setResult({ query, refresh, data, failed: responses.some(response => response.changes === null) || results.some(result => result.status === 'rejected') });
    });
    return () => controller.abort();
  }, [query, refresh]);
  return result?.query === query && result.refresh === refresh ? result : undefined;
}

function ResearchLink({ holding }: { holding: Holding }) {
  return <a href={assetHref(holding) + '?view=research'}>Open {holding.symbol} research <ArrowUpRight size={14} aria-hidden /></a>;
}

function tone(change: number | undefined) {
  if (change === undefined) return 'unavailable';
  if (change < -0.005) return change <= -0.05 ? 'down-strong' : 'down';
  if (change > 0.005) return change >= 0.05 ? 'up-strong' : 'up';
  return 'flat';
}

export default function PortfolioLab() {
  const { snapshot, pending, networkError, refresh } = useAccountSnapshot<HoldingsAccount>('/api/holdings');
  const [scope, setScope] = useState(ALL_ACCOUNTS);
  const [selected, setSelected] = useState('');
  const [period, setPeriod] = useState('1M');
  const [revision, setRevision] = useState(0);
  const accounts = snapshot?.accounts ?? [];
  const account = accounts.find(row => row.id === scope);
  const visible = account ? [account] : accounts;
  const all = groupHoldings(accounts).holdings;
  const { holdings, pricedLongValue } = groupHoldings(visible);
  const unpriced = holdings.filter(row => row.marketValue === null).length;
  const mapped = holdings.filter(row => row.weight !== null).sort((a, b) => b.marketValue! - a.marketValue!);
  const symbols = [...new Set(all.filter(row => row.kind === 'equity').map(row => row.symbol))].sort();
  const query = new URLSearchParams(symbols.map(symbol => ['symbol', symbol])).toString();
  const history = usePriceChanges(query, revision);
  const active = all.find(row => row.id === selected);
  const accountValues = accounts.map(row => {
    const { holdings } = groupHoldings([row]);
    return { account: row, byId: new Map(holdings.map(holding => [holding.id, holding])) };
  });
  const stale = networkError || Boolean(snapshot?.error) || accounts.some(row => row.stale || row.positions === null);
  const updatedAt = accounts.flatMap(row => row.updatedAt ? [row.updatedAt] : []).sort()[0] ?? null;
  const loading = pending && !snapshot;
  const tiles = mapped.map(holding => {
    const series = holding.kind === 'equity' ? history?.data.changes?.[holding.symbol] : null;
    const change = series?.periods.find(row => row.label === period)?.percent;
    return { ...holding, change: change === undefined ? undefined : change / 100, through: series?.through };
  });
  const focused = tiles.find(row => row.id === selected);
  const rows = [...all].sort((a, b) => (b.marketValue ?? -Infinity) - (a.marketValue ?? -Infinity) || a.symbol.localeCompare(b.symbol));

  return <>
    <AccountHeader title="Portfolio Lab" description="Explore position size, price moves, and overlap across your Robinhood accounts."
      accounts={accounts} selected={account?.id} onSelect={setScope} pending={pending} refresh={() => {
        refresh();
        setRevision(value => value + 1);
      }} />
    <Freshness pending={pending} loading={loading} warning={stale} updatedAt={updatedAt} />
    {stale && <Notice>{snapshot?.error ? connectionErrors[snapshot.error] : 'Some holdings could not be refreshed. Coverage may be partial or include previous values.'}</Notice>}
    <section className="report-card lab-panel" aria-labelledby="lab-map">
      <div className="lab-heading"><div><h2 id="lab-map">Holdings Map</h2>
        <p>{account ? accountLabel(account, accounts.indexOf(account)) : 'All accounts'} · {formatMoney(pricedLongValue)} in priced long positions</p></div>
        <AppSelector label="Price change period" value={period} onChange={setPeriod} width={150}
          options={periods.map(value => ({ value, label: value + ' change' }))} />
      </div>
      {unpriced > 0 && <p className="asset-source">{unpriced} {unpriced === 1 ? 'holding has' : 'holdings have'} incomplete quotes and appear in the overlap table.</p>}
      {tiles.length > 0 ? <>
        <div className="lab-map">
          <ResponsiveContainer width="100%" height="100%">
            <Treemap data={tiles} dataKey="marketValue" nameKey="symbol" nodeGap={3} isAnimationActive={false}
              content={(node: TreemapNode) => {
                const tile = tiles.find(row => row.id === node.id);
                if (!tile) return <g />;
                const { x, y, width, height } = node;
                const color = tone(tile.change);
                const label = tile.change === undefined ? 'Price change unavailable' : signedPercent(tile.change);
                return <g className={`lab-tile lab-${color}`} role="button" tabIndex={0}
                  aria-pressed={selected === tile.id} aria-label={`${tile.symbol}, ${formatMoney(tile.marketValue)}, ${label}`}
                  onFocus={() => setSelected(tile.id)} onClick={() => setSelected(tile.id)} onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setSelected(tile.id);
                    }
                  }}>
                  <title>{tile.symbol} · {formatMoney(tile.marketValue)} · {label}</title>
                  <rect x={x} y={y} width={width} height={height} rx={Math.min(6, width / 2, height / 2)} />
                  {width >= tile.symbol.length * 9 + 20 && height >= 28 && <text x={x + 9} y={y + 19}>{tile.symbol}</text>}
                  {width >= 65 && height >= 47 && <text className="lab-tile-change" x={x + 9} y={y + 38}>
                    {tile.change === undefined ? '—' : label}
                  </text>}
                </g>;
              }} />
          </ResponsiveContainer>
        </div>
        <div className="lab-legend" aria-label="Price change color legend">
          {Object.entries({ 'down-strong': '≤ −5%', down: 'Down', flat: 'Flat', up: 'Up', 'up-strong': '≥ +5%', unavailable: 'Unavailable' })
            .map(([key, label]) => <span key={key}><i className={`lab-${key}`} />{label}</span>)}
        </div>
        <p className="asset-source">{query && !history ? 'Loading price changes…' : history?.failed ? 'Some historical prices could not be loaded. ' : ''}
          Tile area shows position value. Color shows split-adjusted equity close change, excluding dividends. Crypto tiles show size.</p>
        {active && <div className="lab-selection">
          <span><strong>{active.symbol}</strong> · {focused ? formatMoney(focused.marketValue) : 'Outside current map scope'}
            {focused && ` · ${formatPercent(focused.weight!)} of priced longs`}
            {focused?.change !== undefined && ` · ${signedPercent(focused.change)} through ${focused.through}`}</span>
          <ResearchLink holding={active} />
        </div>}
      </> : <p>{loading ? 'Loading holdings…' : 'No priced long positions in this view.'}</p>}
    </section>
    <SectorBreakdown holdings={mapped} total={pricedLongValue} sectors={history?.data.sectors}
      loading={loading || Boolean(query && !history)} />
    <MarketReplay key={account?.id ?? ALL_ACCOUNTS} holdings={holdings} revision={revision} />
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
  </>;
}

function SectorBreakdown({ holdings, total, sectors, loading }: {
  holdings: Holding[]; total: number; sectors?: Record<string, string>; loading: boolean;
}) {
  const grouped = new Map<string, { value: number; symbols: string[] }>();
  for (const holding of holdings) {
    const sector = holding.kind === 'crypto' ? 'Crypto' : sectors?.[holding.symbol] ?? 'Unclassified';
    const row = grouped.get(sector) ?? { value: 0, symbols: [] };
    row.value += holding.marketValue ?? 0;
    row.symbols.push(holding.symbol);
    grouped.set(sector, row);
  }
  const rows = [...grouped].sort(([, a], [, b]) => b.value - a.value);
  return <section className="report-card lab-panel" aria-labelledby="lab-sectors">
    <div className="lab-heading"><div><h2 id="lab-sectors">Sector exposure</h2>
      <p>Share of priced long positions in the selected account scope.</p></div></div>
    {loading ? <p role="status">Loading sector classifications…</p> : rows.length > 0 ? <ul className="lab-sector-list">
      {rows.map(([sector, row]) => <li key={sector}>
        <div><strong>{sector}</strong><span>{formatMoney(row.value)} · {formatPercent(row.value / total)}</span></div>
        <div className="lab-sector-track" aria-hidden="true"><i style={{ width: formatPercent(row.value / total) }} /></div>
        <small>{row.symbols.join(', ')}</small>
      </li>)}
    </ul> : <p>No priced long positions in this view.</p>}
    <p className="asset-source">Sector labels come from Robinhood. Funds are shown at the ticker level, and holdings without a sector are unclassified.</p>
  </section>;
}
