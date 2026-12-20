import { useEffect, useState } from 'react';
import { LoadingPane } from './loading-pane';
import { Pie, PieChart, ResponsiveContainer } from 'recharts';
import { ChartPie } from 'lucide-react';
import { type Holding, formatPercent } from './holding-data';
import { formatMoney } from './portfolio';

const categories = [
  { id: 'listed', name: 'Stocks & other listed equities', fill: 'var(--chart-1)' },
  { id: 'etf', name: 'ETFs', fill: 'var(--chart-2)' },
  { id: 'crypto', name: 'Crypto', fill: 'var(--chart-4)' },
  { id: 'unknown', name: 'Unclassified equities', fill: 'var(--chart-6)' },
] as const;
type EquityTypes = Record<string, 'listed' | 'etf'>;

export function Allocation({ holdings, total, loading }: {
  holdings: Holding[]; total: number; loading: boolean;
}) {
  const key = [...new Set(holdings.filter(row => row.kind === 'equity').map(row => row.symbol))].sort().join(',');
  const [result, setResult] = useState<{ key: string; types: EquityTypes; partial: boolean }>();
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const symbols = key.split(',');
    const batches = Array.from({ length: Math.ceil(symbols.length / 100) }, (_, index) => symbols.slice(index * 100, (index + 1) * 100));
    void Promise.allSettled(batches.map(async batch => {
      const query = new URLSearchParams(batch.map(symbol => ['symbol', symbol]));
      const response = await fetch('/api/assets/types?' + query, { signal: controller.signal });
      if (!response.ok) throw Error('Listing types unavailable');
      return await response.json() as { types: EquityTypes; partial: boolean };
    })).then(results => {
      if (controller.signal.aborted) return;
      const feeds = results.flatMap(entry => entry.status === 'fulfilled' ? [entry.value] : []);
      setResult({ key, types: Object.assign({}, ...feeds.map(feed => feed.types)),
        partial: feeds.length !== results.length || feeds.some(feed => feed.partial) });
    });
    return () => controller.abort();
  }, [key]);

  const data = result?.key === key ? result : undefined;
  const busy = loading || Boolean(key && !data);
  const totals = new Map<string, number>();
  for (const row of holdings) {
    if (row.weight === null || row.marketValue === null) continue;
    const category = row.kind === 'crypto' ? 'crypto' : data?.types[row.symbol] ?? 'unknown';
    totals.set(category, (totals.get(category) ?? 0) + row.marketValue);
  }
  const chartData = categories.flatMap(category => {
    const value = totals.get(category.id);
    return value ? [{ ...category, value }] : [];
  });

  return (
    <section className="allocation-panel" aria-labelledby="allocation-title">
      <div className="allocation-heading">
        <h2 id="allocation-title">Asset mix</h2>
        <p>Share of priced long positions</p>
      </div>
      {busy ? <LoadingPane label="Loading asset mix…" kind="chart" /> : !chartData.length ? (
        <div className="allocation-empty"><ChartPie size={23} />No priced long positions in this view.</div>
      ) : (
        <div className="allocation-content">
          <div className="allocation-visual">
            <div className="donut" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 216, height: 216 }}>
                <PieChart accessibilityLayer={false}>
                  <Pie data={chartData} dataKey="value" nameKey="name" innerRadius="74%" outerRadius="97%"
                    startAngle={90} endAngle={-270} stroke="var(--surface)" strokeWidth={2} isAnimationActive={false} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="allocation-total">
              <span>Priced long value</span>
              <strong>{formatMoney(total)}</strong>
            </div>
          </div>
          <ul className="allocation-legend" aria-label="Allocation by asset type">
            {chartData.map(slice => (
              <li key={slice.id}>
                <span className="slice-key" style={{ backgroundColor: slice.fill }} />
                <span className="slice-name">{slice.name}</span>
                <span title={formatMoney(slice.value)} className="slice-percent">{formatPercent(slice.value / total)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data?.partial && <p className="asset-source">Some listing types could not be refreshed.</p>}
    </section>
  );
}
