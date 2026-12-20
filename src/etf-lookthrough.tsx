import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { pilotFunds } from '../shared/etf-pilot.mjs';
import { assetHref } from './assets';
import { formatPercent, type Holding } from './holding-data';
import { LoadingPane } from './loading-pane';
import { formatMoney } from './portfolio';
import { Notice } from './workspace';

type Fund = keyof typeof pilotFunds;
type File = { symbol: Fund; date: string; weights: Record<string, number>; coverage: number };
type Feeds = Partial<Record<Fund, { stale: boolean; data: File | null }>>;
const isFund = (symbol: string): symbol is Fund => Object.hasOwn(pilotFunds, symbol);
const ticker = (symbol: string) => symbol.replaceAll('-', '.');

export default function EtfLookthrough({ holdings, loading }: { holdings: Holding[]; loading: boolean }) {
  const [result, setResult] = useState<{ key: string; data: Feeds; failed: boolean }>();
  const [overlapOnly, setOverlapOnly] = useState(false);
  const heldFunds = holdings.flatMap(row => row.kind === 'equity' && isFund(row.symbol)
    ? [{ symbol: row.symbol, value: row.marketValue }] : []);
  const key = heldFunds.map(fund => fund.symbol).sort().join(',');
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const query = new URLSearchParams(key.split(',').map(symbol => ['symbol', symbol]));
    fetch('/api/portfolio-lab/etf-holdings?' + query, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw Error('Issuer holdings unavailable');
      const data: Feeds = await response.json();
      if (!controller.signal.aborted) setResult({ key, data, failed: false });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, data: {}, failed: true });
    });
    return () => controller.abort();
  }, [key]);

  const current = result?.key === key ? result : undefined;
  const underlying = new Map<string, { symbol: string; amounts: { fund: Fund; value: number }[] }>();
  for (const { symbol, value } of heldFunds) {
    const file = current?.data[symbol]?.data;
    if (!file || value === null || value <= 0) continue;
    for (const [lineSymbol, weight] of Object.entries(file.weights)) {
      const id = ticker(lineSymbol);
      const row = underlying.get(id) ?? { symbol: id, amounts: [] };
      row.amounts.push({ fund: symbol, value: value * weight });
      underlying.set(id, row);
    }
  }
  const direct = new Map(holdings.filter(row => row.kind === 'equity' && !isFund(row.symbol)).map(row => [ticker(row.symbol), row]));
  const rows = [...underlying.values()].flatMap(row => {
    const position = direct.get(row.symbol);
    const held = Boolean(position && position.quantity > 0);
    if (overlapOnly && !held) return [];
    const indirect = row.amounts.reduce((sum, amount) => sum + amount.value, 0);
    const directValue = held ? position?.marketValue ?? null : 0;
    return [{ ...row, held, directValue, indirect, total: directValue === null ? null : directValue + indirect }];
  }).sort((a, b) => (b.total ?? b.indirect) - (a.total ?? a.indirect) || a.symbol.localeCompare(b.symbol)).slice(0, 10);
  const max = Math.max(1, ...rows.map(row => row.total ?? row.indirect));
  const pending = loading || Boolean(key && !current);

  return <section className="report-card lab-panel" id="etf-lookthrough" aria-labelledby="etf-lookthrough-heading">
    <div className="lab-heading"><div><h2 id="etf-lookthrough-heading">ETF look-through</h2>
      <p>See the stocks inside supported ETFs you hold in this account scope.</p></div></div>
    {pending ? <LoadingPane label="Loading issuer holdings…" /> : !key ? <p>No supported ETFs in this view. The pilot covers SPY, IVV, and SOXX.</p> : <>
      {current?.failed && <Notice>Issuer holdings could not be loaded.</Notice>}
      <div className="etf-funds">{heldFunds.map(({ symbol, value }) => {
        const feed = current?.data[symbol];
        const file = feed?.data;
        return <div key={symbol}>
          <a href={pilotFunds[symbol].url} target="_blank" rel="noreferrer">{symbol} · {pilotFunds[symbol].issuer} <ArrowUpRight size={12} aria-hidden /></a>
          <strong>{formatMoney(value)}</strong>
          <small>{file ? `Holdings as of ${file.date} · ${formatPercent(Math.min(1, file.coverage))} mapped${feed?.stale ? ' · Cached' : ''}` : 'Issuer holdings unavailable'}</small>
        </div>;
      })}</div>
      <label className="etf-filter"><input type="checkbox" checked={overlapOnly} onChange={event => setOverlapOnly(event.target.checked)} /> Only show stocks I also own directly</label>
      {rows.length > 0 ? <div className="table-scroll" tabIndex={0} role="region" aria-label="ETF look-through estimates">
        <table className="lab-table etf-table">
          <thead><tr><th scope="col">Stock</th><th scope="col">Direct</th><th scope="col">Through ETFs</th><th scope="col">Combined</th><th scope="col">Contributing funds</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.symbol}>
            <th scope="row"><a href={assetHref({ kind: 'equity', symbol: row.symbol }) + '?view=research'}>{row.symbol}</a>
              <span className="etf-exposure-bar" aria-hidden="true"><i style={{ width: (row.directValue ?? 0) / max * 100 + '%' }} />
                <i style={{ width: row.indirect / max * 100 + '%' }} /></span></th>
            <td>{formatMoney(row.directValue)}</td><td>{formatMoney(row.indirect)}</td><td>{formatMoney(row.total)}</td>
            <td>{row.amounts.map(amount => `${amount.fund} ${formatMoney(amount.value)}`).join(' · ')}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p>{overlapOnly ? 'No direct holdings overlap the available fund constituents.' : 'No priced look-through exposure is available.'}</p>}
      <p className="asset-source">Top 10 estimates. ETF market value × dated issuer weight. Blue bars show direct dollars and purple bars show indirect dollars.
        Coverage is the issuer weight mapped to equity tickers. Unsupported funds, unpriced positions, and unmapped weights are excluded.</p>
    </>}
  </section>;
}
