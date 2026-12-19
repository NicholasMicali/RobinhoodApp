import { z } from 'zod';

export const marketSources = {
  treasury: { title: 'U.S. Treasury daily yield curve', url: 'https://home.treasury.gov/treasury-daily-interest-rate-xml-feed' },
  indexes: { title: 'Robinhood index history', url: 'https://robinhood.com/us/en/support/articles/trading-with-your-agent/' },
};

export const metricCatalog = /** @type {const} */ ({
  us3m: { label: '3-month Treasury', unit: 'yield', source: 'treasury' },
  us2y: { label: '2-year Treasury', unit: 'yield', source: 'treasury' },
  us5y: { label: '5-year Treasury', unit: 'yield', source: 'treasury' },
  us10y: { label: '10-year Treasury', unit: 'yield', source: 'treasury' },
  us30y: { label: '30-year Treasury', unit: 'yield', source: 'treasury' },
  curve: { label: '10-year minus 2-year', unit: 'bps', source: 'treasury' },
  vix: { label: 'VIX close', unit: 'points', source: 'indexes' },
  spx: { label: 'S&P 500 close', unit: 'points', source: 'indexes' },
  ndx: { label: 'Nasdaq-100 close', unit: 'points', source: 'indexes' },
});

export const marketBoardSchema = z.object({
  title: z.string().trim().min(1).max(120),
  metrics: z.array(z.enum(metricCatalogKeys())).min(1).max(Object.keys(metricCatalog).length)
    .refine(values => new Set(values).size === values.length),
  lookback: z.union([z.literal(30), z.literal(90), z.literal(180), z.literal(365)]),
});

function metricCatalogKeys() {
  return /** @type {(keyof typeof metricCatalog)[]} */ (Object.keys(metricCatalog));
}

export const defaultBoard = marketBoardSchema.parse({
  title: 'Market Context', metrics: ['us10y', 'us2y', 'curve', 'vix'], lookback: 90,
});

/** @param {{ date: string, value: number }[]} points @param {number} days */
export function recentPoints(points, days) {
  const last = points.at(-1);
  if (!last) return [];
  const firstDay = new Date(Date.parse(last.date + 'T00:00:00Z') - days * 86_400_000).toISOString().slice(0, 10);
  return points.filter(point => point.date >= firstDay);
}

export function formatMarketValue(value, unit) {
  if (unit === 'yield') return value.toFixed(2) + '%';
  if (unit === 'bps') return Math.round(value) + ' bp';
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

export function formatMarketChange(current, previous, unit) {
  if (!previous) return '—';
  const delta = current.value - previous.value;
  const rounded = unit === 'yield' || unit === 'bps' ? Math.round(delta * (unit === 'yield' ? 100 : 1)) : Number(delta.toFixed(2));
  return (rounded > 0 ? '+' : '') + (unit === 'points' ? rounded.toFixed(2) + ' pts' : rounded + ' bp');
}
