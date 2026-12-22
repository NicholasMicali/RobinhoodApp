import { useEffect, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { X } from 'lucide-react';
import { AppSelector } from './app-selector';
import type { Holding } from './holding-data';
import { Notice } from './workspace';

type Point = { date: string; value: number };
type Series = Record<string, Point[]>;
type Market = { series: Partial<Series>; feeds: Record<string, { stale: boolean }> };
type Trace = { key: string; label: string; points: Point[]; color: string };
type Row = { date: string } & Record<string, string | number>;
const colors = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)'];
const marketDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York', dateStyle: 'short' });
const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const signed = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const marketOptions = [
  { key: 'ndx', label: 'Nasdaq-100' },
  { key: 'vix', label: 'VIX' },
  { key: 'us10y', label: '10-year Treasury' },
];

function daysBefore(date: string, days: number) {
  return new Date(Date.parse(date) - days * 86400000).toISOString().slice(0, 10);
}

function useReplayData<T>(url: string, revision: number) {
  const [result, setResult] = useState<{ url: string; revision: number; data?: T; failed?: boolean }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal, cache: 'no-store' }).then(async response => {
      if (!response.ok) throw Error('Data unavailable');
      const data = await response.json() as T;
      if (!controller.signal.aborted) setResult({ url, revision, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ url, revision, failed: true });
    });
    return () => controller.abort();
  }, [url, revision]);
  return result?.url === url && result.revision === revision ? result : undefined;
}

export default function MarketReplay({ holdings, revision, market, marketPending }: {
  holdings: Holding[]; revision: number; market: Market | null; marketPending: boolean;
}) {
  const today = marketDay.format(new Date());
  const earliest = daysBefore(today, 365);
  const [start, setStart] = useState(() => daysBefore(today, 90));
  const [end, setEnd] = useState(today);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [factors, setFactors] = useState(['ndx', 'vix', 'us10y']);
  const equities = holdings.filter(holding => holding.kind === 'equity');
  const eligible = new Set(equities.map(row => row.symbol));
  const symbols = picked?.filter(symbol => eligible.has(symbol)) ?? [...equities]
    .sort((a, b) => (b.marketValue ?? 0) - (a.marketValue ?? 0)).slice(0, 3).map(row => row.symbol);
  const valid = start >= earliest && end <= today && start < end;
  const params = new URLSearchParams({ start, end });
  [...symbols].sort().forEach(symbol => params.append('symbol', symbol));
  const replay = useReplayData<Series>(valid && symbols.length ? '/api/portfolio-lab/replay?' + params : '', revision);
  const clip = (points: Point[] = []) => valid ? points.filter(point => point.date >= start && point.date <= end) : [];
  const prices: Trace[] = symbols.map((symbol, index) => ({
    key: 'holding' + index, label: symbol, points: clip(replay?.data?.[symbol]), color: colors[index],
  }));
  prices.push({ key: 'spx', label: 'S&P 500', points: clip(market?.series.spx), color: 'var(--muted)' });
  if (factors.includes('ndx')) prices.push({ key: 'ndx', label: 'Nasdaq-100', points: clip(market?.series.ndx), color: 'var(--chart-5)' });
  const context = marketOptions.filter(option => option.key !== 'ndx' && factors.includes(option.key)).map(option => ({
    ...option, points: clip(market?.series[option.key]), color: option.key === 'vix' ? 'var(--chart-8)' : 'var(--chart-3)',
  }));
  const dates = [...new Set([...prices, ...context].flatMap(trace => trace.points.map(point => point.date)))].sort();
  const rows: Row[] = dates.map(date => ({ date }));
  const byDate = new Map(rows.map(row => [row.date, row]));
  // Require the same starting close for all line comparisons.
  const available = prices.filter(trace => trace.points.length >= 2);
  const calendars = available.map(trace => new Set(trace.points.map(point => point.date)));
  const baseline = available.length ? dates.find(date => calendars.every(calendar => calendar.has(date))) : undefined;
  const comparisons = available.filter(trace => baseline && trace.points.some(point => point.date > baseline));
  for (const trace of comparisons) {
    const base = trace.points.find(point => point.date === baseline)!.value;
    for (const point of trace.points) {
      if (point.date >= baseline!) byDate.get(point.date)![trace.key] = (point.value / base - 1) * 100;
    }
  }
  for (const trace of context) {
    for (const point of trace.points) byDate.get(point.date)![trace.key] = point.value;
  }
  const missing = prices.filter(trace => !comparisons.includes(trace)).map(trace => trace.label);
  const busy = valid && (marketPending || (symbols.length > 0 && !replay));

  return <section className="report-card lab-panel" aria-labelledby="lab-replay">
    <div className="lab-heading"><div><h2 id="lab-replay">Market Replay</h2>
      <p>Compare current stock and ETF holdings with daily market observations.</p></div></div>
    <div className="replay-controls">
      <label className="market-prompt">Start date<input type="date" min={earliest} max={end || today}
        value={start} onChange={event => setStart(event.target.value)} /></label>
      <label className="market-prompt">End date<input type="date" min={start || earliest} max={today}
        value={end} onChange={event => setEnd(event.target.value)} /></label>
      <AppSelector label="Add holding" value="" placeholder={symbols.length >= 4 ? 'Four holdings selected' : 'Choose a ticker'}
        width={185} disabled={symbols.length >= 4 || equities.every(row => symbols.includes(row.symbol))}
        options={equities.filter(row => !symbols.includes(row.symbol)).sort((a, b) => a.symbol.localeCompare(b.symbol))
          .map(row => ({ label: row.symbol, value: row.symbol }))}
        onChange={symbol => { if (eligible.has(symbol) && !symbols.includes(symbol)) setPicked([...symbols, symbol]); }} />
    </div>
    <div className="replay-chips" aria-label="Selected holdings">
      {symbols.map((symbol, index) => <button key={symbol} type="button" aria-label={`Remove ${symbol}`}
        style={{ borderColor: colors[index] }} onClick={() => setPicked(symbols.filter(value => value !== symbol))}>
        {symbol}<X size={13} aria-hidden />
      </button>)}
      {equities.length === 0 && <span>No stock or ETF holdings in this account scope.</span>}
    </div>
    <fieldset className="replay-factors"><legend>Market factors</legend>
      {marketOptions.map(({ key, label }) => <label key={key}><input type="checkbox" checked={factors.includes(key)}
        onChange={event => setFactors(event.target.checked ? [...factors, key] : factors.filter(value => value !== key))} /> {label}</label>)}
    </fieldset>
    {!valid && <Notice>Choose an end date after the start date, within the past year.</Notice>}
    {busy && <p role="status">Loading daily market history…</p>}
    {valid && !busy && <>
      {(replay?.failed || !market) && <Notice>Some market history could not be loaded. Available series are shown.</Notice>}
      {market && Object.values(market.feeds).some(feed => feed.stale) && <p className="asset-source">A market feed may be cached or unavailable.</p>}
      {comparisons.length > 0 ? <ReplayChart title="Closing price change" units="%" rows={rows} traces={comparisons} />
        : <p>There are too few shared closing dates for a price comparison.</p>}
      {missing.length > 0 && <p className="asset-source">Insufficient shared history for {missing.join(', ')}.</p>}
      <div className="replay-factor-grid">{context.map(trace => trace.points.length > 0
        ? <ReplayChart key={trace.key} title={trace.label} units={trace.key === 'vix' ? ' points' : '%'} rows={rows} traces={[trace]} />
        : <p key={trace.key}>{trace.label} has no observations in this range.</p>)}</div>
      <p className="asset-source">{baseline && `Price change starts at 0% on ${baseline}, the first shared closing date. `}
        Split-adjusted equity closes exclude dividends. Index prices and yields are daily observations.</p>
    </>}
  </section>;
}

function ReplayChart({ title, units, rows, traces }: { title: string; units: string; rows: Row[]; traces: Trace[] }) {
  const percentageChange = title === 'Closing price change';
  const formatValue = (value: number) => (percentageChange ? signed.format(value) : value.toLocaleString('en-US', { maximumFractionDigits: 2 })) + units;
  return <div className="replay-chart">
    <h3>{title}</h3>
    {traces.length > 1 && <div className="lab-legend">{traces.map(trace => <span key={trace.key}>
      <i style={{ background: trace.color }} />{trace.label}</span>)}</div>}
    <ResponsiveContainer width="100%" height={percentageChange ? 300 : 185}>
      <LineChart data={rows} syncId="portfolio-market-replay" syncMethod="value" margin={{ top: 12, right: 22, bottom: 0, left: 4 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="date" minTickGap={24} tick={{ fontSize: 11 }} tickFormatter={date => dayLabel.format(new Date(date))} />
        <YAxis width={56} domain={['auto', 'auto']} tick={{ fontSize: 11 }} tickFormatter={formatValue} />
        <Tooltip formatter={value => typeof value === 'number' ? formatValue(value) : '—'} />
        {traces.map(trace => <Line key={trace.key} dataKey={trace.key} name={trace.label} dot={false} activeDot={{ r: 4 }}
          connectNulls stroke={trace.color} strokeWidth={2} strokeDasharray={trace.key === 'spx' ? '6 4' : undefined} isAnimationActive={false} />)}
      </LineChart>
    </ResponsiveContainer>
  </div>;
}
