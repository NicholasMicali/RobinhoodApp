import { LoadingPane } from './loading-pane';
import { useEffect, useState } from 'react';
import { ResponsiveContainer, Treemap, type TreemapNode } from 'recharts';
import { AppSelector } from './app-selector';
import { formatPercent, type Holding } from './holding-data';
import { formatMoney } from './portfolio';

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

function tone(change: number | undefined) {
  if (change === undefined) return 'unavailable';
  if (change < -0.005) return change <= -0.05 ? 'down-strong' : 'down';
  if (change > 0.005) return change >= 0.05 ? 'up-strong' : 'up';
  return 'flat';
}

export default function HoldingsVisuals({ holdings, pricedLongValue, scope, revision, loading, view, selected, onSelect }: {
  holdings: Holding[]; pricedLongValue: number; scope: string; revision: number; loading: boolean;
  view: 'map' | 'sectors'; selected: string; onSelect: (id: string) => void;
}) {
  const [period, setPeriod] = useState('1M');
  const unpriced = holdings.filter(row => row.marketValue === null).length;
  const mapped = holdings.filter(row => row.weight !== null).sort((a, b) => b.marketValue! - a.marketValue!);
  const symbols = [...new Set(holdings.filter(row => row.kind === 'equity').map(row => row.symbol))].sort();
  const query = new URLSearchParams(symbols.map(symbol => ['symbol', symbol])).toString();
  const history = usePriceChanges(query, revision);
  const tiles = mapped.map(holding => {
    const series = holding.kind === 'equity' ? history?.data.changes?.[holding.symbol] : null;
    const change = series?.periods.find(row => row.label === period)?.percent;
    return { ...holding, change: change === undefined ? undefined : change / 100, through: series?.through };
  });
  if (view === 'sectors') return <SectorBreakdown holdings={mapped} total={pricedLongValue}
    sectors={history?.data.sectors} loading={loading || Boolean(query && !history)} selected={selected} onSelect={onSelect} />;
  return <section className="report-card lab-panel" aria-labelledby="lab-map">
      <div className="lab-heading"><div><h2 id="lab-map">Holdings Map</h2>
        <p>{scope} · {formatMoney(pricedLongValue)} in priced long positions</p></div>
        <AppSelector label="Price change period" value={period} onChange={setPeriod} width={150}
          options={periods.map(value => ({ value, label: value + ' change' }))} />
      </div>
      {unpriced > 0 && <p className="asset-source">{unpriced} {unpriced === 1 ? 'holding has' : 'holdings have'} incomplete quotes and appear in the positions table.</p>}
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
                  onClick={() => onSelect(tile.id)} onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSelect(tile.id);
                    }
                  }}>
                  <title>{tile.symbol} · {formatMoney(tile.marketValue)} · {label}{tile.through && tile.change !== undefined ? ` through ${tile.through}` : ''}</title>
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
      </> : loading ? <LoadingPane label="Loading holdings map…" rows={6} /> : <p>No priced long positions in this view.</p>}
    </section>;
}

function SectorBreakdown({ holdings, total, sectors, loading, selected, onSelect }: {
  holdings: Holding[]; total: number; sectors?: Record<string, string>; loading: boolean;
  selected: string; onSelect: (id: string) => void;
}) {
  const grouped = new Map<string, { value: number; assets: Holding[] }>();
  for (const holding of holdings) {
    const sector = holding.kind === 'crypto' ? 'Crypto' : sectors?.[holding.symbol] ?? 'Unclassified';
    const row = grouped.get(sector) ?? { value: 0, assets: [] };
    row.value += holding.marketValue ?? 0;
    row.assets.push(holding);
    grouped.set(sector, row);
  }
  const rows = [...grouped].sort(([, a], [, b]) => b.value - a.value);
  return <section className="report-card lab-panel" aria-labelledby="lab-sectors">
    <div className="lab-heading"><div><h2 id="lab-sectors">Sector exposure</h2>
      <p>Share of priced long positions in the selected account scope.</p></div></div>
    {loading ? <LoadingPane label="Loading sector classifications…" rows={4} /> : rows.length > 0 ? <ul className="lab-sector-list">
      {rows.map(([sector, row]) => <li key={sector}>
        <div><strong>{sector}</strong><span>{formatMoney(row.value)} · {formatPercent(row.value / total)}</span></div>
        <div className="lab-sector-track" aria-hidden="true"><i style={{ width: formatPercent(row.value / total) }} /></div>
        <div className="sector-assets">{row.assets.map(asset => <button type="button" key={asset.id}
          aria-pressed={selected === asset.id} onClick={() => onSelect(asset.id)}>{asset.symbol}</button>)}</div>
      </li>)}
    </ul> : <p>No priced long positions in this view.</p>}
    <p className="asset-source">Sector labels come from Robinhood. Funds are shown at the ticker level, and holdings without a sector are unclassified.</p>
  </section>;
}
