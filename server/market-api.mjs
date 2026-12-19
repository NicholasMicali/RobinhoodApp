import { randomUUID } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import { defaultBoard, formatMarketChange, formatMarketValue, marketBoardSchema, marketSources, metricCatalog, recentPoints } from '../shared/market-schema.mjs';
import { readRecord, saveRecord, saveReport, saveSnapshot } from './report-store.mjs';

const boardId = '63b174b7-97b9-4f25-9d12-5bf87d6521a2';
const parser = new XMLParser({ removeNSPrefix: true, processEntities: false });
const yieldColumns = { us3m: 'BC_3MONTH', us2y: 'BC_2YEAR', us5y: 'BC_5YEAR', us10y: 'BC_10YEAR', us30y: 'BC_30YEAR' };
const expiry = 30 * 60_000;
const retry = 2 * 60_000;

async function treasurySeries() {
  const year = new Date().getUTCFullYear();
  const files = await Promise.all([year - 1, year].map(async value => {
    const url = new URL('https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml');
    url.search = new URLSearchParams({ data: 'daily_treasury_yield_curve', field_tdr_date_value: String(value) });
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Treasury feed returned an error');
    const entries = parser.parse(await response.text()).feed?.entry;
    if (!entries) throw new Error('Treasury feed is empty');
    return Array.isArray(entries) ? entries : [entries];
  }));
  const rows = new Map();
  for (const entry of files.flat()) {
    const row = entry.content?.properties;
    const date = String(row?.NEW_DATE).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) rows.set(date, row);
  }
  const series = Object.fromEntries(Object.keys(yieldColumns).concat('curve').map(id => [id, []]));
  for (const [date, row] of [...rows].sort(([a], [b]) => a.localeCompare(b))) {
    for (const [metric, column] of Object.entries(yieldColumns)) {
      const value = row[column];
      if (typeof value === 'number' && Number.isFinite(value)) series[metric].push({ date, value });
    }
    if (typeof row.BC_10YEAR === 'number' && typeof row.BC_2YEAR === 'number') {
      series.curve.push({ date, value: Math.round((row.BC_10YEAR - row.BC_2YEAR) * 100) });
    }
  }
  if (!series.us10y.length) throw new Error('Treasury observations unavailable');
  return series;
}

function provider(load) {
  let last = null;
  let inflight = null;
  let checked = 0;
  let failed = false;
  return async force => {
    if (!inflight && (force || Date.now() - checked >= (failed ? retry : expiry))) {
      inflight = (async () => {
        try {
          last = { series: await load(), fetchedAt: new Date().toISOString() };
          failed = false;
        } catch { failed = true; }
        finally { checked = Date.now(); inflight = null; }
      })();
    }
    if (inflight) await inflight;
    return { series: last?.series ?? {}, fetchedAt: last?.fetchedAt ?? null, stale: failed };
  };
}

async function boardRecord() {
  const record = await readRecord('market', boardId);
  return record ?? { ...defaultBoard, editedAt: null };
}

function reportDraft(board, capture) {
  const sources = new Set();
  const rows = [];
  const charts = [];
  for (const id of board.metrics) {
    const meta = metricCatalog[id];
    const points = recentPoints(capture.series[id] ?? [], board.lookback);
    if (!points.length) {
      rows.push([meta.label, 'Unavailable', '—', '—', marketSources[meta.source].title]);
      continue;
    }
    sources.add(meta.source);
    const latest = points.at(-1);
    rows.push([meta.label, formatMarketValue(latest.value, meta.unit), formatMarketChange(latest, points.at(-2), meta.unit),
      latest.date, marketSources[meta.source].title + (capture.feeds[meta.source].stale ? ' (cached)' : '')]);
    const ordered = points.length <= 120 ? points
      : Array.from({ length: 120 }, (_, i) => points[Math.round(i * (points.length - 1) / 119)]);
    charts.push({ type: 'chart', variant: 'line', title: meta.label,
      format: meta.unit === 'yield' ? 'percent' : 'number',
      description: `${meta.unit === 'bps' ? 'Basis points. ' : ''}${marketSources[meta.source].title} · through ${latest.date}`,
      points: ordered.map(point => ({ label: point.date, value: point.value })) });
  }
  return {
    title: `${board.title.slice(0, 120)} · ${capture.checkedAt.slice(0, 10)}`,
    summary: 'Daily market observations saved from Analysis.',
    tags: ['Markets', 'Market Context'],
    sources: [...sources].map(source => marketSources[source]),
    blocks: [{ type: 'table', title: 'Market observations', columns: ['Metric', 'Latest', 'Change', 'Observation', 'Source'], rows }, ...charts],
  };
}

export function marketApi(sendJson, readIndexes, readBody) {
  const treasury = provider(treasurySeries);
  const indexes = provider(async () => {
    const result = await readIndexes();
    if (!result.series) throw new Error('Index history unavailable');
    return result.series;
  });
  const captures = new Map();
  let boardWrites = Promise.resolve();

  async function marketData(force) {
    const [rates, equity] = await Promise.all([treasury(force), indexes(force)]);
    const capture = {
      id: randomUUID(), checkedAt: new Date().toISOString(), series: { ...rates.series, ...equity.series },
      feeds: { treasury: { fetchedAt: rates.fetchedAt, stale: rates.stale }, indexes: { fetchedAt: equity.fetchedAt, stale: equity.stale } },
    };
    captures.set(capture.id, capture);
    if (captures.size > 16) captures.delete(captures.keys().next().value);
    return capture;
  }

  return async function serveMarket(path, request, response) {
    const readMethod = request.method === 'GET';
    const boardPath = path === '/api/market/board';
    const dataPath = path === '/api/market/data';
    const publishPath = path === '/api/market/publish';
    if (!boardPath && !dataPath && !publishPath) return sendJson(response, { error: 'Market page unavailable.' }, 404);
    try {
      if (readMethod && boardPath) return sendJson(response, await boardRecord());
      if (readMethod && dataPath) return sendJson(response, await marketData(false));
      if (request.headers['x-investing-analysis'] !== '1') return sendJson(response, { error: 'Expected a local analysis request.' }, 403);
      if (request.method === 'POST' && dataPath) return sendJson(response, await marketData(true));
      if (!(request.method === 'PUT' && boardPath) && !(request.method === 'POST' && publishPath)) {
        return sendJson(response, { error: 'Method unavailable.' }, 405);
      }
      if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) return sendJson(response, { error: 'Expected JSON.' }, 400);
      const body = await readBody(request);
      const validation = marketBoardSchema.safeParse(body?.board);
      if (!validation.success) return sendJson(response, { error: 'Name the board and choose at least one metric.' }, 400);
      const board = validation.data;
      if (boardPath) {
        const save = boardWrites.then(async () => {
          const previous = await boardRecord();
          if (previous.editedAt !== body.editedAt) return null;
          const record = { ...board, editedAt: new Date(Math.max(Date.now(), previous.editedAt ? Date.parse(previous.editedAt) + 1 : 0)).toISOString() };
          await saveRecord('market', boardId, record);
          return record;
        });
        boardWrites = save.catch(() => {});
        const record = await save;
        return record ? sendJson(response, record) : sendJson(response, { error: 'The board was edited elsewhere. Reload to use the latest settings.' }, 409);
      }
      const capture = captures.get(body.captureId);
      if (!capture || !board.metrics.some(id => capture.series[id]?.length)) {
        return sendJson(response, { error: 'Refresh the board to capture observations before publishing.' }, 409);
      }
      const series = Object.fromEntries(board.metrics.map(id => [id, recentPoints(capture.series[id] ?? [], board.lookback)]));
      const snapshot = await saveSnapshot({ market: { ...capture, board, series } });
      const report = await saveReport({ ...reportDraft(board, capture), snapshotIds: [snapshot.id] });
      return sendJson(response, { url: `/reports/${report.id}` }, 201);
    } catch {
      return sendJson(response, { error: 'The market request failed. Try again.' }, 500);
    }
  };
}
