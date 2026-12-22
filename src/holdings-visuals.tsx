import { LoadingPane } from './loading-pane';
import { ResponsiveContainer, Treemap, type TreemapNode } from 'recharts';
import { AppSelector } from './app-selector';
import { holdingChange, priceChangePeriods, signedPercent, usePriceChanges } from './holding-changes';
import { formatPercent, type Holding } from './holding-data';
import { formatMoney } from './portfolio';

function tone(change: number | undefined) {
  if (change === undefined) return 'unavailable';
  if (change < -0.005) return change <= -0.05 ? 'down-strong' : 'down';
  if (change > 0.005) return change >= 0.05 ? 'up-strong' : 'up';
  return 'flat';
}

export default function HoldingsVisuals({ holdings, pricedLongValue, scope, revision, loading, view, selected, onSelect, period, setPeriod }: {
  holdings: Holding[]; pricedLongValue: number; scope: string; revision: number; loading: boolean;
  period: string; setPeriod: (period: string) => void;
  view: 'map' | 'sectors'; selected: string; onSelect: (id: string) => void;
}) {
  const unpriced = holdings.filter(row => row.marketValue === null).length;
  const mapped = holdings.filter(row => row.weight !== null).sort((a, b) => b.marketValue! - a.marketValue!);
  const { requested, result: history } = usePriceChanges(view === 'map' && period === '1D' ? [] : holdings, revision);
  const tiles = mapped.map(holding => ({
    ...holding,
    change: holdingChange(holding, period, history?.data.changes) ?? undefined,
    through: period === '1D' ? undefined : history?.data.changes?.[holding.symbol]?.through,
  }));
  if (view === 'sectors') return <SectorBreakdown holdings={mapped} total={pricedLongValue}
    sectors={history?.data.sectors} loading={loading || Boolean(requested && !history)} selected={selected} onSelect={onSelect} />;
  return <section className="report-card lab-panel" aria-labelledby="lab-map">
      <div className="lab-heading"><div><h2 id="lab-map">Holdings Map</h2>
        <p>{scope} · {formatMoney(pricedLongValue)} in priced long positions</p></div>
        <AppSelector label="Price change period" value={period} onChange={setPeriod} width={150}
          options={priceChangePeriods.map(value => ({ value, label: value + ' change' }))} />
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
        <p className="asset-source">{requested && !history ? 'Loading price changes…' : history?.failed ? 'Some historical prices could not be loaded. ' : ''}
          Tile area shows position value. Color shows {period === '1D' ? 'the latest equity trade versus the previous close' : 'split-adjusted equity close change, excluding dividends'}. Crypto tiles show size.</p>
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
