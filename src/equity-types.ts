import { useEffect, useState } from 'react';
import type { Holding } from './holding-data';

type EquityTypes = Record<string, 'listed' | 'etf'>;

export function useEquityTypes(holdings: Holding[]) {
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

  return { data: result?.key === key ? result : undefined, requested: Boolean(key) };
}
