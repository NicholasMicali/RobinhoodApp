import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { assetHref } from './assets';
import { useEquityTypes } from './equity-types';
import { formatPercent, type Holding } from './holding-data';
import { formatMoney } from './portfolio';

const groups = [
  { id: 'cash', label: 'Cash' }, { id: 'listed', label: 'Stocks & other equities' },
  { id: 'etf', label: 'ETFs' }, { id: 'crypto', label: 'Crypto' },
  { id: 'unknown', label: 'Unclassified equities' },
] as const;

export function PortfolioRibbon({ holdings, cash, loading, partial }: {
  holdings: Holding[]; cash: number | null; loading: boolean; partial: boolean;
}) {
  const { data, requested } = useEquityTypes(holdings);
  const [selected, select] = useState<string>();
  const busy = loading || (requested && !data);
  const slices = groups.map(group => {
    const positions = holdings.filter(row => row.weight !== null &&
      (row.kind === 'crypto' ? 'crypto' : data?.types[row.symbol] ?? 'unknown') === group.id)
      .sort((a, b) => b.marketValue! - a.marketValue! || a.symbol.localeCompare(b.symbol));
    const value = group.id === 'cash' ? Math.max(cash ?? 0, 0) : positions.reduce((sum, row) => sum + (row.marketValue ?? 0), 0);
    return { ...group, positions, value };
  }).filter(slice => slice.value > 0);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const active = slices.find(slice => slice.id === selected);
  const leaders = active?.positions.slice(0, 5) ?? [];
  const remainder = active ? active.value - leaders.reduce((sum, position) => sum + (position.marketValue ?? 0), 0) : 0;
  const segments = active ? [
    ...leaders.map(row => ({ id: row.id, label: row.symbol, value: row.marketValue ?? 0, kind: active.id })),
    ...(remainder > .005 ? [{ id: 'other', label: 'Other positions', value: remainder, kind: active.id }] : []),
  ] : slices.map(slice => ({ ...slice, kind: slice.id }));

  return <section className="portfolio-ribbon" aria-labelledby="ribbon-heading" aria-busy={busy}>
    <div className="ribbon-heading">
      <div><h2 id="ribbon-heading">{active ? active.label : 'Portfolio mix'}</h2>
        <p>{active ? formatMoney(active.value) + ' across ' + active.positions.length + (active.positions.length === 1 ? ' position' : ' positions') : 'Positive cash and priced long positions'}</p></div>
      {active && <Button label="All assets" variant="secondary" onClick={() => select(undefined)} />}
    </div>
    {busy ? <div className="ribbon-loading skeleton" role="status" aria-label="Loading portfolio mix" />
      : !total ? <p className="ribbon-empty">No allocation values available.</p>
      : <>
        <div className="ribbon-band" aria-hidden="true">
          {segments.map(segment => <div key={segment.id} data-kind={segment.kind}
            style={{ width: (segment.value / (active?.value ?? total) * 100) + "%" }}>
            {segment.value / (active?.value ?? total) >= .16 && segment.label}
          </div>)}
        </div>
        {active ? <ul className="ribbon-positions">
          {leaders.map(row => <li key={row.id}><a href={assetHref(row)}>{row.symbol}<ArrowUpRight size={13} aria-hidden /></a>
            <span>{formatMoney(row.marketValue)}</span></li>)}
          {remainder > .005 && <li><span>Other positions</span><span>{formatMoney(remainder)}</span></li>}
        </ul> : <ul className="ribbon-legend">
          {slices.map(slice => <li key={slice.id}>
            {slice.positions.length ? <button type="button" onClick={() => select(slice.id)} data-kind={slice.id}>
              <span>{slice.label}</span><strong>{formatPercent(slice.value / total)}</strong><ArrowUpRight size={13} aria-hidden />
            </button> : <div data-kind={slice.id}><span>{slice.label}</span><strong>{formatPercent(slice.value / total)}</strong></div>}
          </li>)}
        </ul>}
      </>}
    {partial && <p className="ribbon-empty">Some balances, positions, or prices are unavailable.</p>}
    {data?.partial && <p className="ribbon-empty">Some equity listings could not be classified.</p>}
  </section>;
}
