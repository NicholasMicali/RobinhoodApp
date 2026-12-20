import { assetSchema, assetSymbol } from '../shared/asset-schema.mjs';
import { metricCatalog, recentPoints } from '../shared/market-schema.mjs';
import { getSnapshot, saveSnapshot } from '../server/report-store.mjs';

export const endpoint = 'http://127.0.0.1:5173';
const datasets = {
  portfolio: '/api/portfolio', holdings: '/api/holdings', activity: '/api/activity',
  performance: '/api/performance', unrealized: '/api/unrealized', market: '/api/market/data',
  earnings: '/api/market/earnings', macro: '/api/market/macro',
};
const positionFields = { holdings: 'positions', activity: 'orders', unrealized: 'equities' };
const spans = ['week', 'month', '3month', 'ytd', 'year'];
const pacificDay = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'America/Los_Angeles' });
const headers = { 'X-Investing-Refresh': '1', 'X-Investing-Analysis': '1' };

export async function fetchLocal(path, method = 'GET') {
  let response;
  try {
    response = await fetch(endpoint + path, { method, headers, signal: AbortSignal.timeout(120_000) });
  } catch {
    throw Error('Cannot reach the local Investing app at ' + endpoint + '.');
  }
  if (!response.ok) throw Error(`${path.split('?')[0]} returned HTTP ${response.status}.`);
  return response.json();
}

async function readDataset(name, span) {
  const path = datasets[name] + (name === 'performance' ? '?span=' + span : '');
  const snapshot = await fetchLocal(path, 'POST');
  if (name === 'market') {
    const board = await fetchLocal('/api/market/board');
    snapshot.board = board;
    snapshot.series = Object.fromEntries(board.metrics.map(id => [id, recentPoints(snapshot.series[id] ?? [], board.lookback)]));
  }
  return snapshot;
}

function dateOption(value) {
  return value === undefined || (/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value);
}

function rangeMatch(value, from, to) {
  if (!(from || to)) return true;
  const stamp = new Date(value);
  if (!Number.isFinite(stamp.getTime())) return false;
  const day = pacificDay.format(stamp);
  return (!from || day >= from) && (!to || day <= to);
}

function applyScope(name, snapshot, scope) {
  if (!Array.isArray(snapshot.accounts)) {
    return name === 'earnings' && scope.symbols.length
      ? { ...snapshot, events: snapshot.events.filter(event => scope.symbols.includes(event.symbol)) } : snapshot;
  }
  const accounts = snapshot.accounts.filter(account => !scope.accounts.length || scope.accounts.includes(account.id)).map(account => {
    const isSelected = row => !scope.symbols.length || scope.symbols.includes(row.symbol);
    if (name === 'performance' && account.performance && (scope.symbols.length || scope.from || scope.to)) {
      return { ...account, performance: {
        ...account.performance, realized: null,
        trades: account.performance.trades?.filter(row => isSelected(row) && rangeMatch(row.timestamp, scope.from, scope.to)) ?? null,
      } };
    }
    const field = positionFields[name];
    if (field && (scope.symbols.length || (name === 'activity' && (scope.from || scope.to))) && Array.isArray(account[field])) {
      return { ...account, [field]: account[field].filter(row => isSelected(row)
        && (name !== 'activity' || rangeMatch(row.updatedAt, scope.from, scope.to))) };
    }
    return account;
  });
  return { ...snapshot, accounts };
}

function coverage(name, data) {
  if (data.error) return { fresh: false, error: data.error };
  if (Array.isArray(data.accounts)) {
    const field = positionFields[name] ?? (name === 'performance' ? 'performance' : 'balance');
    const freshAccounts = data.accounts.filter(account => !account.stale && account[field] !== null).length;
    return { fresh: freshAccounts > 0, freshAccounts, accounts: data.accounts.length, checkedAt: data.checkedAt };
  }
  if (name === 'market') return { fresh: Object.entries(data.series).some(([id, rows]) => rows.length && !data.feeds[metricCatalog[id].source].stale), checkedAt: data.checkedAt };
  if (name === 'macro') return {
    fresh: Object.values(data.series).some(feed => feed.data?.length && !feed.stale) || Boolean(data.calendar.data && !data.calendar.stale),
    configured: data.configured,
  };
  return { fresh: Array.isArray(data.events), checkedAt: data.checkedAt };
}

export async function capture(selection = 'portfolio,holdings', flags) {
  const names = [...new Set(selection.split(',').map(name => name.trim()))];
  if (names.some(name => !Object.hasOwn(datasets, name))) throw Error('Choose ' + Object.keys(datasets).join(', ') + '.');
  const scope = {
    accounts: [...new Set(flags.account ?? [])].sort(),
    symbols: [...new Set((flags.symbol ?? []).map(symbol => assetSymbol.parse(symbol)))].sort(),
    span: flags.span ?? '3month', from: flags.from ?? null, to: flags.to ?? null,
  };
  if (!spans.includes(scope.span)) throw Error('Choose week, month, 3month, ytd, or year.');
  if ((scope.from && !dateOption(scope.from)) || (scope.to && !dateOption(scope.to))
    || (scope.from && scope.to && scope.from > scope.to)) throw Error('Use valid YYYY-MM-DD dates in ascending order.');
  const results = await Promise.allSettled(names.map(name => readDataset(name, scope.span)));
  const readings = Object.fromEntries(results.map((result, index) => {
    const name = names[index];
    return [name, result.status === 'fulfilled' ? applyScope(name, result.value, scope) : { error: result.reason.message }];
  }));
  const observedIds = new Set(results.flatMap(result => result.status === 'fulfilled' ? (result.value.accounts ?? []).map(account => account.id) : []));
  if (scope.accounts.some(id => !observedIds.has(id))) throw Error('Account scope could not be verified. Use reports -- accounts for current IDs.');
  const status = Object.fromEntries(Object.entries(readings).map(([name, snapshot]) => [name, coverage(name, snapshot)]));
  if (!Object.values(status).some(result => result.fresh)) {
    throw Error('No requested dataset returned fresh data. ' + Object.entries(status).map(([name, result]) => name + ': ' + (result.error ?? 'unavailable')).join(' · '));
  }
  return { ...await saveSnapshot({ ...readings, scope }), scope, coverage: status };
}

export async function captureAsset(symbol, flags) {
  const asset = assetSchema.parse({ symbol, kind: flags.kind ?? 'equity' });
  const query = new URLSearchParams(asset);
  const tickerQuery = new URLSearchParams({ symbol: asset.symbol });
  const end = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.parse(end) - 365 * 86400000).toISOString().slice(0, 10);
  const historyQuery = new URLSearchParams({ start, end, symbol: asset.symbol });
  const routes = {
    workspace: '/api/assets/workspace?' + query,
    position: '/api/position?' + query,
    ...(asset.kind === 'equity' ? {
      research: '/api/assets/research?' + query,
      news: '/api/assets/news?' + tickerQuery,
      dailyCloses: '/api/assets/daily-history?' + historyQuery,
    } : {}),
  };
  const results = await Promise.allSettled(Object.values(routes).map(path => fetchLocal(path)));
  const data = Object.fromEntries(Object.keys(routes).map((key, index) => {
    const result = results[index];
    return [key, result.status === 'fulfilled' ? result.value : { error: result.reason.message }];
  }));
  if (Object.values(data).every(value => value.error)) throw Error('None of the asset datasets could be loaded.');
  if (data.workspace?.models?.length) {
    data.models = await Promise.all(data.workspace.models.slice(0, 6).map(async model => {
      try { return await fetchLocal('/api/analyses/' + encodeURIComponent(model.id)); }
      catch { return { id: model.id, error: 'Model could not be loaded' }; }
    }));
  }
  return { ...await saveSnapshot({ asset, ...data }), asset, coverage: Object.fromEntries(Object.entries(data).map(([key, value]) =>
    [key, value.error ? 'Unavailable' : value.stale || value.accounts?.some(account => account.stale) ? 'Partial or cached' : 'Available'])) };
}

function positions(data) {
  const mapped = new Map();
  for (const account of data.holdings.accounts) {
    for (const position of account.positions) {
      const key = position.kind + ':' + position.symbol;
      const prior = mapped.get(key);
      const amount = position.marketValue == null ? null : Number(position.marketValue);
      mapped.set(key, { kind: position.kind, symbol: position.symbol,
        quantity: (prior?.quantity ?? 0) + Number(position.quantity),
        marketValue: amount === null || !Number.isFinite(amount) || prior?.marketValue === null ? null : (prior?.marketValue ?? 0) + amount,
      });
    }
  }
  return mapped;
}

function complete(data) {
  return !data.holdings?.error && data.holdings?.accounts?.length
    && data.holdings.accounts.every(account => !account.stale && Array.isArray(account.positions));
}

export async function compareSnapshots(beforeId, afterId) {
  const [before, after] = await Promise.all([getSnapshot(beforeId), getSnapshot(afterId)]);
  if (!before || !after) throw Error('One or both snapshots could not be found.');
  if (!complete(before.data) || !complete(after.data)) throw Error('Both snapshots need fresh holdings for every included account.');
  for (const key of ['accounts', 'symbols']) {
    const selection = data => [...(data.scope?.[key] ?? [])].sort().join(',');
    if (selection(before.data) !== selection(after.data)) throw Error('Holdings snapshots must use the same account and ticker scopes.');
  }
  if (before.data.holdings.accounts.length !== after.data.holdings.accounts.length) throw Error('Account coverage changed between captures.');
  const prior = positions(before.data);
  const next = positions(after.data);
  const denominator = map => [...map.values()].every(row => row.marketValue !== null)
    ? [...map.values()].reduce((sum, row) => sum + Math.max(0, row.marketValue), 0) : null;
  const oldTotal = denominator(prior);
  const newTotal = denominator(next);
  const rows = [...new Map([...prior, ...next])].map(([id, asset]) => {
    const old = prior.get(id);
    const current = next.get(id);
    const oldValue = old ? old.marketValue : 0;
    const newValue = current ? current.marketValue : 0;
    const quantityChange = (current?.quantity ?? 0) - (old?.quantity ?? 0);
    return {
      kind: asset.kind, symbol: asset.symbol,
      status: !old ? 'new' : !current ? 'exited' : Math.abs(quantityChange) > 1e-8 ? 'resized' : 'same quantity',
      beforeQuantity: old?.quantity ?? 0, afterQuantity: current?.quantity ?? 0,
      beforeValue: oldValue, afterValue: newValue,
      weightChangePoints: oldTotal > 0 && newTotal > 0
        ? (Math.max(0, newValue) / newTotal - Math.max(0, oldValue) / oldTotal) * 100 : null,
    };
  });
  rows.sort((a, b) => Math.abs(b.weightChangePoints ?? 0) - Math.abs(a.weightChangePoints ?? 0) || a.symbol.localeCompare(b.symbol));
  return {
    before: { id: before.id, capturedAt: before.capturedAt }, after: { id: after.id, capturedAt: after.capturedAt },
    pricedLongValue: { before: oldTotal, after: newTotal }, rows,
    method: 'Aggregate by asset class and symbol within matching scopes. Position value changes can include trading and price movements. Weight changes require complete pricing.',
  };
}
