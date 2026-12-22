import { LoadingPane } from './loading-pane';
import { useEffect, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppSelector } from './app-selector';
import { formatMoney } from './portfolio';

type Point = { date: string; value: number };
type Series = Record<string, Point[]>;
const marketDate = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'America/New_York' });
const axisDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const priceChange = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });

function dateBefore(end: string, days: number) {
  return new Date(Date.parse(end) - days * 86400000).toISOString().slice(0, 10);
}

export function useDailyHistory(symbols: string[], days = 30) {
  const tickerKey = [...new Set(symbols)].sort().join(',');
  const end = marketDate.format(new Date());
  const start = dateBefore(end, days);
  const key = `${start}:${end}:${tickerKey}`;
  const [result, setResult] = useState<{ key: string; data: Series; failed: boolean }>();
  useEffect(() => {
    if (!tickerKey) return;
    const controller = new AbortController();
    const tickers = tickerKey.split(',');
    const batchSize = days > 31 ? 8 : 75;
    const batches = Array.from({ length: Math.ceil(tickers.length / batchSize) }, (_, index) => tickers.slice(index * batchSize, (index + 1) * batchSize));
    void Promise.allSettled(batches.map(async batch => {
      const params = new URLSearchParams({ start, end });
      batch.forEach(symbol => params.append('symbol', symbol));
      const response = await fetch('/api/assets/daily-history?' + params, { signal: controller.signal });
      if (!response.ok) throw Error('Daily prices unavailable');
      return await response.json() as Series;
    })).then(batches => {
      if (controller.signal.aborted) return;
      const data = Object.assign({}, ...batches.flatMap(batch => batch.status === 'fulfilled' ? [batch.value] : []));
      setResult({ key, data, failed: batches.some(batch => batch.status === 'rejected') });
    });
    return () => controller.abort();
  }, [days, end, key, start, tickerKey]);
  return result?.key === key ? result : undefined;
}

export function PriceSparkline({ points, loading }: { points?: Point[]; loading: boolean }) {
  if (!points || points.length < 2) return <span className="price-history-empty" aria-label={loading ? 'Loading trend' : 'Trend unavailable'}>—</span>;
  const change = points.at(-1)!.value / points[0].value - 1;
  const color = change < 0 ? 'var(--negative)' : change > 0 ? 'var(--positive)' : 'var(--muted)';
  const label = priceChange.format(change);
  return <span className="price-sparkline" title={`${label} · ${points[0].date} to ${points.at(-1)!.date}`}>
    <span aria-hidden="true"><LineChart width={70} height={24} data={points} accessibilityLayer={false}>
      <YAxis hide domain={['dataMin', 'dataMax']} />
      <Line dataKey="value" stroke={color} strokeWidth={1.5} dot={false} isAnimationActive={false} />
    </LineChart></span>
    <span style={{ color }} aria-label={label + ' over available 30-day closes'}>{label}</span>
  </span>;
}

export function DailyPriceChart({ symbol }: { symbol: string }) {
  const [range, setRange] = useState('90');
  const history = useDailyHistory([symbol], 365);
  const start = dateBefore(marketDate.format(new Date()), Number(range));
  const points = (history?.data[symbol] ?? []).filter(point => point.date >= start);
  return <section className="report-card daily-price-card" aria-labelledby="daily-price-heading">
    <div className="lab-heading"><div><h2 id="daily-price-heading">Daily price</h2>
      <p>Split-adjusted regular-session closes · USD</p></div>
      <AppSelector label="Price history range" value={range} onChange={setRange} width={155}
        options={[{ value: '30', label: '1 month' }, { value: '90', label: '3 months' },
          { value: '180', label: '6 months' }, { value: '365', label: '1 year' }]} />
    </div>
    {points.length > 1 ? <div className="daily-price-chart">
      <ResponsiveContainer width="100%" height={248}>
        <LineChart data={points} margin={{ top: 10, right: 24, bottom: 0, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={24} tickFormatter={date => axisDate.format(new Date(date))} />
          <YAxis domain={['auto', 'auto']} width={62} tick={{ fontSize: 11 }} tickFormatter={value => formatMoney(value)} />
          <Tooltip formatter={value => [formatMoney(Number(value)), 'Close']} />
          <Line dataKey="value" stroke="var(--chart-1)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div> : !history ? <LoadingPane label="Loading historical prices…" rows={5} />
      : <p role="status">{history.failed ? 'Price history could not be loaded.' : 'Too few closing prices in this range.'}</p>}
  </section>;
}
