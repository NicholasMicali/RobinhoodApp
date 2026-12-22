import { useEffect, useState } from 'react';
import type { Holding } from './holding-data';

type Change = { through: string; periods: { label: string; percent: number }[] };
type Changes = Record<string, Change | null>;
type Metadata = { changes: Changes | null; sectors: Record<string, string> };
export const priceChangePeriods = ['1D', '1M', 'YTD'];
export const signedPercent = new Intl.NumberFormat('en-US', {
  style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2,
}).format;

export function usePriceChanges(holdings: Holding[], refresh: number) {
  const symbols = [...new Set(holdings.filter(row => row.kind === 'equity').map(row => row.symbol))].sort();
  const query = new URLSearchParams(symbols.map(symbol => ['symbol', symbol])).toString();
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
  return { requested: Boolean(query), result: result?.query === query && result.refresh === refresh ? result : undefined };
}

export function holdingChange(holding: Holding, period: string, changes?: Changes | null) {
  if (period === '1D') return holding.dayChange;
  const change = changes?.[holding.symbol]?.periods.find(row => row.label === period)?.percent;
  return holding.kind === 'equity' && typeof change === 'number' && Number.isFinite(change) ? change / 100 : null;
}

export function changeTone(change: number | null) {
  if (change === null || change === 0) return undefined;
  return change > 0 ? 'gain-positive' : 'gain-negative';
}
