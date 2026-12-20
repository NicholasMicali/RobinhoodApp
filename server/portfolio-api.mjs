import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { deleteReport, getReport, getReportPreview, listReports } from './report-store.mjs';
import { pilotFunds } from '../shared/etf-pilot.mjs';
import { recordId } from '../shared/report-schema.mjs';
import { analysisApi, readBody } from './analysis-api.mjs';
import { macroApi } from './macro-api.mjs';
import { marketApi } from './market-api.mjs';
import { equityTypesApi } from './equity-types.mjs';
import { assetNewsApi } from './asset-news-api.mjs';
import { assetApi } from './asset-api.mjs';

import { generateBriefing } from './briefing.mjs';
import { shockApi } from './shock-api.mjs';
import { watchlistApi } from './watchlist-api.mjs';

const execute = promisify(execFile);
const cacheDuration = 50_000;
const retryDuration = 10_000;

async function readRobinhood(key, script, ...args) {
  const bridge = fileURLToPath(new URL(script, import.meta.url));
  const bot = resolve(process.env.ROBINHOOD_BOT_DIR || join(homedir(), 'Documents', 'RobinhoodBot'));
  const python = process.env.ROBINHOOD_PYTHON || join(bot, '.venv', 'bin', 'python');
  try {
    const { stdout } = await execute(python, ['-B', bridge, ...args], {
      cwd: bot,
      env: {
        ...process.env,
        PYTHONPATH: [bot, process.env.PYTHONPATH].filter(Boolean).join(delimiter),
        INVESTING_ACCOUNT_KEY: key,
      },
      timeout: 45_000,
      maxBuffer: 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch (error) {
    return { error: error.code === 'ENOENT' ? 'setup' : 'unavailable' };
  }
}

function resource(getData, field) {
  let snapshot = null;
  let inflight = null;
  let checkedAt = 0;

  async function refresh() {
    const result = await getData();
    checkedAt = Date.now();
    if (result.error) {
      snapshot = {
        accounts: (snapshot?.accounts ?? []).map(account => ({ ...account, stale: true })),
        checkedAt: new Date(checkedAt).toISOString(),
        error: result.error,
      };
    } else {
      const previous = new Map(snapshot?.accounts.map(account => [account.id, account]));
      snapshot = {
        accounts: result.accounts.map(account => ({
          ...account,
          [field]: account[field] ?? previous.get(account.id)?.[field] ?? null,
          updatedAt: account.updatedAt ?? previous.get(account.id)?.updatedAt ?? null,
          stale: account[field] == null,
        })),
        checkedAt: result.checkedAt,
        error: null,
      };
    }
    return snapshot;
  }

  return async manual => {
    const needsRetry = snapshot?.error || snapshot?.accounts.some(account => account.stale);
    const maxAge = needsRetry ? retryDuration : cacheDuration;
    if (!inflight && (manual || Date.now() - checkedAt > maxAge || !snapshot)) {
      inflight = refresh().finally(() => { inflight = null; });
    }
    return inflight ?? snapshot;
  };
}

export function portfolioApi({ fredApiKey } = {}) {
  const key = randomBytes(32).toString('hex');
  let queue = Promise.resolve();
  function read(script, ...args) {
    // Serialize Robinhood reads so the resources share a single OAuth refresh at a time.
    const request = queue.then(() => readRobinhood(key, script, ...args));
    queue = request.catch(() => {});
    return request;
  }

  const routes = new Map([
    ['/api/portfolio', resource(() => read('./read_portfolio.py'), 'balance')],
    ['/api/holdings', resource(() => read('./read_holdings.py'), 'positions')],
    ['/api/activity', resource(() => read('./read_activity.py'), 'orders')],
    ['/api/unrealized', resource(() => read('./read_unrealized.py'), 'equities')],
  ]);

  const performance = new Map(['week', 'month', '3month', 'ytd', 'year'].map(span => [
    span, resource(() => read('./read_performance.py', span), 'performance'),
  ]));

  const positions = new Map();
  function positionResource(kind, symbol) {
    if (!['equity', 'crypto'].includes(kind) || !/^[A-Z0-9][A-Z0-9./_$^-]{0,31}$/.test(symbol ?? '')) return;
    const id = kind + ':' + symbol;
    const cached = positions.get(id);
    positions.delete(id);
    const getSnapshot = cached ?? resource(() => read('./read_position.py', kind, symbol), 'detail');
    positions.set(id, getSnapshot);
    if (positions.size > 48) positions.delete(positions.keys().next().value);
    return getSnapshot;
  }

  async function serveReport(path, request, response) {
    if (path.startsWith('/api/reports/preview/')) {
      if (request.method !== 'GET') return response.writeHead(405, { Allow: 'GET' }).end();
      const id = recordId.safeParse(path.slice('/api/reports/preview/'.length));
      if (!id.success) return response.writeHead(404).end();
      try {
        const preview = await getReportPreview(id.data);
        return preview ? sendJson(response, preview) : response.writeHead(404).end();
      } catch {
        return response.writeHead(500, { 'Cache-Control': 'no-store' }).end();
      }
    }
    const id = path === '/api/reports' ? null : path.slice('/api/reports/'.length);
    if (id !== null && !recordId.safeParse(id).success) return response.writeHead(404).end();
    try {
      if (request.method === 'DELETE' && id !== null) {
        if (request.headers['x-investing-analysis'] !== '1') {
          return sendJson(response, { error: 'Expected a local report request.' }, 403);
        }
        const revision = request.headers['if-match'];
        if (typeof revision !== 'string' || !/^"[^"]+"$/.test(revision)) {
          return sendJson(response, { error: 'Reload this report before deleting it.' }, 428);
        }
        const result = await deleteReport(id, revision.slice(1, -1));
        if (result === 'changed') return sendJson(response, { error: 'This report changed. Reload it before deleting.' }, 409);
        return response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
      }
      if (request.method !== 'GET') return response.writeHead(405, { Allow: id === null ? 'GET' : 'GET, DELETE' }).end();
      const data = id === null ? await listReports() : await getReport(id);
      if (data === null) return response.writeHead(404).end();
      return sendJson(response, data);
    } catch {
      return response.writeHead(500, { 'Cache-Control': 'no-store' }).end();
    }
  }

  const serveAnalysis = analysisApi(sendJson);
  const serveMacro = macroApi(sendJson, fredApiKey?.trim());
  const serveMarket = marketApi(sendJson, () => read('./read_market_indexes.py'), readBody);
  const serveEquityTypes = equityTypesApi(sendJson);
  const serveAssetNews = assetNewsApi(sendJson);
  const serveAsset = assetApi(sendJson, symbol => read('./read_asset_research.py', symbol), readBody);

  const serveWatchlist = watchlistApi(sendJson, (...args) => read('./read_watchlists.py', ...args), readBody);

  const serveShock = shockApi(sendJson, readBody, routes.get('/api/holdings'), symbols => read('./read_asset_research.py', '--sectors', ...symbols));

  const priceHistoryCache = new Map();

  function equityHistory(symbols, start, end) {
    const sorted = [...symbols].sort();
    const key = JSON.stringify([start, end, sorted]);
    const existing = priceHistoryCache.get(key);
    if (existing && existing.expires > Date.now()) return existing.result;
    const result = read('./read_asset_research.py', '--replay', start, end, ...sorted);
    const entry = { expires: Infinity, result };
    priceHistoryCache.set(key, entry);
    if (priceHistoryCache.size > 64) priceHistoryCache.delete(priceHistoryCache.keys().next().value);
    void result.then(data => {
      entry.expires = Date.now() + (data.error ? 15_000 : 15 * 60_000);
    });
    return result;
  }

  let earningsCache = null;
  let earningsPending = null;
  async function earningsCalendar(force) {
    if (!earningsPending && (force || !earningsCache || Date.now() >= earningsCache.expires)) {
      earningsPending = read('./read_earnings_calendar.py').then(result => {
        earningsCache = { result, expires: Date.now() + (result.error ? 15_000 : 15 * 60_000) };
        return result;
      }).finally(() => { earningsPending = null; });
    }
    return earningsPending ?? earningsCache.result;
  }

  let briefingPending = null;

  async function serveBriefing(request, response) {
    if (request.method !== 'POST' || request.headers['x-investing-analysis'] !== '1') {
      return response.writeHead(405, { Allow: 'POST' }).end();
    }
    try {
      briefingPending ??= generateBriefing({
        readPortfolio: routes.get('/api/portfolio'),
        readHoldings: routes.get('/api/holdings'),
        equityHistory,
        earningsCalendar,
        readWatchlists: (...args) => read('./read_watchlists.py', ...args),
      }).finally(() => { briefingPending = null; });
      const report = await briefingPending;
      return report ? sendJson(response, report, 201)
        : sendJson(response, { error: 'Fresh holdings are required. Check the Robinhood connection and try again.' }, 502);
    } catch {
      return sendJson(response, { error: 'The briefing could not be saved. Try again.' }, 500);
    }
  }

  const issuerCache = new Map();
  async function serveEtf(query, request, response) {
    if (request.method !== 'GET') return response.writeHead(405, { Allow: 'GET' }).end();
    const symbols = [...new Set(new URLSearchParams(query).getAll('symbol'))];
    if (!symbols.length || symbols.some(symbol => !Object.hasOwn(pilotFunds, symbol))) {
      return sendJson(response, { error: 'Choose a supported ETF.' }, 400);
    }
    const entries = await Promise.all(symbols.map(async symbol => {
      let entry = issuerCache.get(symbol);
      if (!entry) {
        entry = { data: null, pending: null, expires: 0, stale: false };
        issuerCache.set(symbol, entry);
      }
      if (!entry.pending && Date.now() >= entry.expires) {
        entry.pending = readRobinhood(key, './read_etf_holdings.py', symbol).then(result => {
          entry.stale = Boolean(result.error);
          if (!entry.stale) entry.data = result;
          entry.expires = Date.now() + (entry.stale ? 2 * 60_000 : 6 * 60 * 60_000);
        }).finally(() => { entry.pending = null; });
      }
      await entry.pending;
      return [symbol, { data: entry.data, stale: entry.stale }];
    }));
    return sendJson(response, Object.fromEntries(entries));
  }

  function attach(server) {
    server.middlewares.use(async (request, response, next) => {
      const [path, query] = (request.url ?? '').split('?', 2);
      const scoped = path === '/api/performance' || path === '/api/position';
      const isBriefing = path === '/api/reports/briefing';
      const isReport = path === '/api/reports' || path.startsWith('/api/reports/');
      const isAnalysis = path === '/api/analyses' || path.startsWith('/api/analyses/');
      const isMarket = path.startsWith('/api/market/');
      const isEarnings = path === '/api/market/earnings';
      const isAsset = path.startsWith('/api/assets/');
      const isPriceChanges = path === '/api/portfolio-lab/price-changes';
      const isHistory = path === '/api/assets/daily-history';
      const isReplay = path === '/api/portfolio-lab/replay';
      const isEtf = path === '/api/portfolio-lab/etf-holdings';
      const isShock = path === '/api/portfolio-lab/shocks' || path === '/api/portfolio-lab/shocks/publish';
      const isWatchlist = path.startsWith('/api/watchlists/');
      if (!isEtf && !isShock && !isReplay && !isPriceChanges && !isWatchlist && !scoped && !isReport && !isAnalysis && !isMarket && !isAsset && !routes.has(path)) return next();
      const host = request.headers.host ?? '';
      const origin = request.headers.origin;
      if (!/^127\.0\.0\.1(?::\d+)?$/.test(host) || (origin && origin !== 'http://' + host)) {
        response.writeHead(403).end();
        return;
      }
      if (isBriefing) return serveBriefing(request, response);
      if (isReport) return serveReport(path, request, response);
      if (isAnalysis) return serveAnalysis(path, request, response);
      if (isEarnings) {
        const refresh = request.method === 'POST' && request.headers['x-investing-refresh'] === '1';
        if (request.method !== 'GET' && !refresh) return response.writeHead(405, { Allow: 'GET, POST' }).end();
        const result = await earningsCalendar(refresh);
        return sendJson(response, result, result.error ? 502 : 200);
      }
      if (path === '/api/market/macro') return serveMacro(request, response);
      if (isMarket) return serveMarket(path, request, response);
      if (isEtf) return serveEtf(query, request, response);
      if (isShock) return serveShock(path, request, response);
      if (isWatchlist) return serveWatchlist(path, query, request, response);
      if (path === '/api/assets/types') return serveEquityTypes(query, request, response);
      if (path === '/api/assets/news') return serveAssetNews(query, request, response);
      if (isAsset && !isHistory) return serveAsset(path, query, request, response);
      const params = new URLSearchParams(query);
      if (isPriceChanges || isReplay || isHistory) {
        if (request.method !== 'GET') return response.writeHead(405, { Allow: 'GET' }).end();
        const symbols = [...new Set(params.getAll('symbol'))];
        if (!symbols.length || symbols.length > (isReplay ? 4 : 75) || symbols.some(symbol => !/^[A-Z0-9][A-Z0-9./_$^-]{0,31}$/.test(symbol))) {
          return sendJson(response, { error: 'Invalid equity symbols.' }, 400);
        }
        const start = params.get('start') ?? '';
        const end = params.get('end') ?? '';
        if ((isReplay || isHistory) && (!validDay(start) || !validDay(end) || start >= end || Date.parse(end) - Date.parse(start) > 366 * 86400000)) {
          return sendJson(response, { error: 'Choose a date range of up to one year.' }, 400);
        }
        if (isHistory && symbols.length > 8 && Date.parse(end) - Date.parse(start) > 31 * 86400000) {
          return sendJson(response, { error: 'For ranges over 31 days, request up to eight symbols.' }, 400);
        }
        const result = isReplay || isHistory ? await equityHistory(symbols, start, end)
          : await read('./read_asset_research.py', '--changes', ...symbols);
        return sendJson(response, result, result.error ? 502 : 200);
      }
      const getSnapshot = path === '/api/position' ? positionResource(params.get('kind'), params.get('symbol'))
        : path === '/api/performance' ? performance.get(params.get('span') ?? '3month') : routes.get(path);
      if (!getSnapshot) return response.writeHead(400).end();
      const manual = request.method === 'POST';
      if ((!manual && request.method !== 'GET') || (manual && request.headers['x-investing-refresh'] !== '1')) {
        response.writeHead(405, { Allow: 'GET, POST' }).end();
        return;
      }
      const data = await getSnapshot(manual);
      sendJson(response, data);
    });
  }

  return { name: 'local-portfolio-api', configureServer: attach, configurePreviewServer: attach };
}

function sendJson(response, data, status = 200) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  response.end(JSON.stringify(data));
}

function validDay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}
