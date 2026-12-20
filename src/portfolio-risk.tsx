import { LoadingPane } from './loading-pane';
import { useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { AppSelector } from './app-selector';
import { assetHref } from './assets';
import { useDailyHistory } from './daily-history';
import { formatPercent, type Holding } from './holding-data';
import { Notice } from './workspace';

const minimumReturns = 20;
const maxSymbols = 8;
const windows = [{ value: '90', label: '90 days' }, { value: '180', label: '180 days' }, { value: '365', label: '1 year' }];
const formatCorrelation = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format;

function centered(values: number[]) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.map(value => value - mean);
}

function sumSquares(values: number[]) {
  return values.reduce((sum, value) => sum + value * value, 0);
}

function compare(a: Map<string, number>, b: Map<string, number>) {
  const first: number[] = [];
  const second: number[] = [];
  for (const [date, value] of a) {
    const other = b.get(date);
    if (other === undefined) continue;
    first.push(value);
    second.push(other);
  }
  const count = first.length;
  if (count < minimumReturns) return { value: null, count };
  const x = centered(first);
  const y = centered(second);
  const spread = Math.sqrt(sumSquares(x) * sumSquares(y));
  const covariance = x.reduce((sum, value, index) => sum + value * y[index], 0);
  return { value: spread > 0 ? Math.max(-1, Math.min(1, covariance / spread)) : null, count };
}

function riskStats(points: { value: number }[], daily: Map<string, number>) {
  let peak = 0;
  let drawdown = 0;
  for (const { value } of points) {
    peak = Math.max(peak, value);
    drawdown = Math.min(drawdown, value / peak - 1);
  }
  const values = [...daily.values()];
  const volatility = values.length >= minimumReturns
    ? Math.sqrt(sumSquares(centered(values)) / (values.length - 1) * 252) : null;
  return { drawdown: points.length >= 2 ? drawdown : null, volatility };
}

export default function PortfolioRisk({ holdings, loading }: { holdings: Holding[]; loading: boolean }) {
  const [period, setPeriod] = useState('90');
  const [picked, setPicked] = useState<string[] | null>(null);
  const equities = holdings.filter(row => row.kind === 'equity');
  const eligible = new Set(equities.map(row => row.symbol));
  const symbols = picked?.filter(symbol => eligible.has(symbol)) ?? [...equities]
    .sort((a, b) => (b.marketValue ?? 0) - (a.marketValue ?? 0) || a.symbol.localeCompare(b.symbol))
    .slice(0, 5).map(row => row.symbol);
  const history = useDailyHistory(symbols, Number(period));
  const series = history?.data ?? {};
  const sessions = [...new Set(symbols.flatMap(symbol => (series[symbol] ?? []).map(point => point.date)))].sort();
  const inputs = symbols.map(symbol => {
    const points = series[symbol] ?? [];
    const closes = new Map(points.map(point => [point.date, point.value]));
    const daily = new Map<string, number>();
    for (let index = 1; index < sessions.length; index++) {
      const end = closes.get(sessions[index]);
      const start = closes.get(sessions[index - 1]);
      if (start !== undefined && end !== undefined) daily.set(sessions[index], end / start - 1);
    }
    return { symbol, daily, points, ...riskStats(points, daily) };
  });
  const options = [...eligible].filter(symbol => !symbols.includes(symbol)).sort();
  const busy = loading || (symbols.length > 0 && !history);
  return <section className="report-card lab-panel" aria-labelledby="lab-risk">
    <div className="lab-heading"><div><h2 id="lab-risk">Correlation and risk</h2>
      <p>Compare daily price moves for stocks and ETFs in the selected account scope.</p></div></div>
    <div className="replay-controls">
      <AppSelector label="Risk window" width={150} value={period} options={windows} onChange={setPeriod} />
      <AppSelector label="Add asset to risk comparison" width={210} value="" options={options.map(symbol => ({ value: symbol, label: symbol }))}
        placeholder={symbols.length === maxSymbols ? 'Eight assets selected' : 'Choose a ticker'}
        disabled={symbols.length >= maxSymbols || !options.length}
        onChange={symbol => { if (options.includes(symbol)) setPicked([...symbols, symbol]); }} />
    </div>
    <div className="replay-chips" aria-label="Risk comparison assets">
      {symbols.map(symbol => <button key={symbol} type="button" aria-label={`Remove ${symbol} from risk comparison`}
        onClick={() => setPicked(symbols.filter(value => value !== symbol))}>{symbol}<X size={13} aria-hidden /></button>)}
    </div>
    {history?.failed && <Notice>Some price history could not be loaded.</Notice>}
    {busy ? <LoadingPane label="Loading daily closes…" /> : !symbols.length ? <p>Choose a stock or ETF to compare.</p> : <>
      {inputs.length > 1 && <>
        <div className="risk-legend"><span>−1 Moves opposite</span><i aria-hidden="true" /><span>+1 Moves together</span></div>
        <div className="table-scroll" role="region" aria-label="Daily return correlations" tabIndex={0}>
          <table className="lab-table risk-matrix">
            <thead><tr><th scope="col">Pair</th>{inputs.map(({ symbol }) => <th scope="col" key={symbol}>{symbol}</th>)}</tr></thead>
            <tbody>{inputs.map(row => <tr key={row.symbol}><th scope="row">{row.symbol}</th>
              {inputs.map(column => {
                const { value, count } = compare(row.daily, column.daily);
                const color = (value ?? 0) < 0 ? 'var(--chart-5)' : 'var(--chart-1)';
                const intensity = value === null ? 0 : Math.abs(value) * 30;
                return <td key={column.symbol} style={{ background: `color-mix(in srgb, ${color} ${intensity}%, var(--surface))` }}>
                  <strong>{value === null ? '—' : formatCorrelation(value)}</strong><small>{count} pairs</small>
                </td>;
              })}</tr>)}</tbody>
          </table>
        </div>
      </>}
      <div className="table-scroll risk-stats" role="region" aria-label="Individual asset risk" tabIndex={0}>
        <table className="lab-table">
          <thead><tr><th scope="col">Asset</th><th scope="col">Annualized volatility</th><th scope="col">Max drawdown</th><th scope="col">Daily returns</th></tr></thead>
          <tbody>{inputs.map(({ symbol, daily, volatility, drawdown }) => <tr key={symbol}>
            <th scope="row"><a href={assetHref({ symbol, kind: 'equity' }) + '?view=research'}>{symbol} <ArrowUpRight size={12} aria-hidden /></a></th>
            <td>{volatility === null ? '—' : formatPercent(volatility)}</td>
            <td>{drawdown === null ? '—' : formatPercent(drawdown)}</td>
            <td>{daily.size}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="asset-source">Pearson correlation uses overlapping daily returns. Correlation and volatility require at least {minimumReturns} observations.
        Drawdown measures the largest peak-to-trough decline in each asset’s available closes. Split-adjusted closes exclude dividends.</p>
    </>}
  </section>;
}
