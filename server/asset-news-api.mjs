import { XMLParser } from 'fast-xml-parser';
import { assetSymbol } from '../shared/asset-schema.mjs';

const parser = new XMLParser({ processEntities: false, parseTagValue: false, trimValues: true });
const encoded = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const headline = value => typeof value === 'string' ? value.replace(/&(amp|lt|gt|quot|apos|#39);/g,
  (_, entity) => entity === '#39' ? "'" : encoded[entity]).trim().slice(0, 500) : '';

async function readNews(symbol) {
  const url = new URL('https://feeds.finance.yahoo.com/rss/2.0/headline');
  url.search = new URLSearchParams({ s: symbol.replaceAll('.', '-'), region: 'US', lang: 'en-US' });
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Error('News feed unavailable');
  const xml = await response.text();
  if (xml.length > 1_000_000 || /<!DOCTYPE/i.test(xml)) throw Error('Unexpected news response');
  const feed = parser.parse(xml).rss?.channel;
  if (!feed || typeof feed !== 'object' || Array.isArray(feed)) throw Error('Invalid RSS feed');
  const items = Array.isArray(feed.item) ? feed.item : feed.item ? [feed.item] : [];
  const seen = new Set();
  return items.flatMap(item => {
    const title = headline(item?.title);
    const link = headline(item?.link);
    const timestamp = Date.parse(item?.pubDate);
    let parsed;
    try { parsed = new URL(link); } catch { return []; }
    if (!title || parsed.protocol !== 'https:' || parsed.username || parsed.password || seen.has(link)) return [];
    seen.add(link);
    return [{ title, url: parsed.href, publishedAt: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null }];
  }).sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')).slice(0, 12);
}

export function assetNewsApi(sendJson) {
  const cache = new Map();
  return async function serve(query, request, response) {
    if (request.method !== 'GET') return response.writeHead(405, { Allow: 'GET' }).end();
    const parsed = assetSymbol.safeParse(new URLSearchParams(query).get('symbol'));
    if (!parsed.success) return sendJson(response, { error: 'Enter a valid stock ticker.' }, 400);
    const symbol = parsed.data;
    const entry = cache.get(symbol) ?? { data: null, pending: null, expires: 0, stale: false };
    cache.delete(symbol);
    cache.set(symbol, entry);
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    if (!entry.pending && Date.now() >= entry.expires) {
      entry.pending = readNews(symbol).then(items => {
        entry.data = { items, checkedAt: new Date().toISOString() };
        entry.stale = false;
      }).catch(() => { entry.stale = true; }).finally(() => {
        entry.expires = Date.now() + (entry.stale ? 2 : 30) * 60_000;
        entry.pending = null;
      });
    }
    await entry.pending;
    return entry.data ? sendJson(response, { ...entry.data, stale: entry.stale }) :
      sendJson(response, { error: 'The company news feed could not be loaded.' }, 502);
  };
}
