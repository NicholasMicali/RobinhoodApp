import { blsReleases, macroMetrics } from '../shared/macro-schema.mjs';

const easternDay = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'America/New_York' });
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const okDay = value => typeof value === 'string' && dayPattern.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function macroPoints(rows, transform) {
  const observations = new Map();
  for (const row of rows) {
    if (!okDay(row.date) || typeof row.value !== 'string' || !row.value.trim()) continue;
    const value = Number(row.value);
    if (Number.isFinite(value)) observations.set(row.date, value);
  }
  return [...observations].sort(([a], [b]) => a.localeCompare(b)).flatMap(([date, value]) => {
    if (transform === 'yearAgo') {
      const previous = observations.get((Number(date.slice(0, 4)) - 1) + date.slice(4));
      return previous > 0 ? [{ date, value: (value / previous - 1) * 100 }] : [];
    }
    if (transform === 'priorMonth') {
      const previousDate = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10);
      const previous = observations.get(previousDate);
      return previous !== undefined ? [{ date, value: value - previous }] : [];
    }
    if (transform === 'basisPoints') return [{ date, value: Math.round(value * 100) }];
    if (transform === 'thousands') return [{ date, value: value / 1000 }];
    return [{ date, value }];
  });
}

export function releaseDates(body, title, from, to) {
  const events = [];
  let recognized = false;
  for (const match of body.matchAll(/<tr\b[^>]*class="release-list-(?:even|odd)-row"[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...match[1].matchAll(/<td\b[^>]*>([^<]*)<\/td>/gi)].map(cell => cell[1].trim());
    const time = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(cells[2]);
    const stamp = Date.parse(cells[1] + ' UTC');
    if (!time || !Number.isFinite(stamp) || !/^[A-Za-z]+\.? \d{1,2}, \d{4}$/.test(cells[1])) continue;
    recognized = true;
    const date = new Date(stamp).toISOString().slice(0, 10);
    const hour = String(Number(time[1]) % 12 + (time[3] === 'PM' ? 12 : 0)).padStart(2, '0');
    if (date >= from && date <= to) events.push({ title, date, time: `${hour}:${time[2]}` });
  }
  if (!recognized) throw Error('Invalid BLS release schedule');
  return events;
}

function resource(load) {
  let value = null;
  let cachedUntil = 0;
  let stale = false;
  let pending;
  return async force => {
    if (!pending && (force || Date.now() >= cachedUntil)) {
      pending = Promise.resolve().then(load).then(data => {
        value = { data, fetchedAt: new Date().toISOString() };
        stale = false;
      }).catch(() => { stale = true; }).finally(() => {
        cachedUntil = Date.now() + (stale ? 2 : 60) * 60_000;
        pending = null;
      });
    }
    await pending;
    return { data: value?.data ?? null, fetchedAt: value?.fetchedAt ?? null, stale };
  };
}

export function macroApi(sendJson, apiKey, fetchSource = fetch) {
  const metrics = Object.entries(macroMetrics).map(([id, meta]) => [id, resource(async () => {
    const since = new Date();
    since.setUTCMonth(since.getUTCMonth() - 38, 1);
    const query = new URLSearchParams({
      series_id: id, observation_start: since.toISOString().slice(0, 10), api_key: apiKey,
      file_type: 'json',
    });
    const response = await fetchSource('https://api.stlouisfed.org/fred/series/observations?' + query, { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw Error('FRED series unavailable');
    const data = await response.json();
    if (!Array.isArray(data.observations)) throw Error('Invalid FRED response');
    const points = macroPoints(data.observations, meta.transform);
    if (points.length < 2) throw Error('FRED series has insufficient observations');
    return points;
  })]);

  const releases = resource(async () => {
    const today = easternDay.format(new Date());
    const end = new Date(Date.parse(today) + 59 * 86400000).toISOString().slice(0, 10);
    const schedules = await Promise.all(blsReleases.map(async ({ title, url }) => {
      const response = await fetchSource(url, { signal: AbortSignal.timeout(12_000) });
      if (!response.ok) throw Error('BLS schedule unavailable');
      return releaseDates(await response.text(), title, today, end);
    }));
    return schedules.flat().sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
  });

  return async function serveMacro(request, response) {
    const force = request.method === 'POST' && request.headers['x-investing-refresh'] === '1';
    if (request.method !== 'GET' && !force) return response.writeHead(405, { Allow: 'GET, POST' }).end();
    const [series, calendar] = await Promise.all([
      apiKey ? Promise.all(metrics.map(async ([id, get]) => [id, await get(force)])) : [],
      releases(force),
    ]);
    return sendJson(response, { configured: Boolean(apiKey), series: Object.fromEntries(series), calendar });
  };
}
