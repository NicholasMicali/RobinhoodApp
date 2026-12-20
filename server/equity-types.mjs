import { assetSymbol } from '../shared/asset-schema.mjs';

async function directory(name) {
  const url = 'https://www.nasdaqtrader.com/dynamic/SymDir/' + name + '.txt';
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw Error('Listing directory unavailable');
  const [header, ...rows] = (await response.text()).split(/\r?\n/);
  const columns = header.split('|');
  const symbol = columns.indexOf(name === 'nasdaqlisted' ? 'Symbol' : 'ACT Symbol');
  const etf = columns.indexOf('ETF');
  const test = columns.indexOf('Test Issue');
  if ([symbol, etf, test].includes(-1)) throw Error('Invalid listing directory');
  return rows.flatMap(row => {
    const fields = row.split('|');
    if (fields[test] !== 'N' || !['Y', 'N'].includes(fields[etf]) || !assetSymbol.safeParse(fields[symbol]).success) return [];
    return [[fields[symbol], fields[etf] === 'Y' ? 'etf' : 'listed']];
  });
}

export function equityTypesApi(sendJson) {
  let cache = new Map();
  let expires = 0;
  let pending;
  let partial = false;
  return async function serve(query, request, response) {
    if (request.method !== 'GET') return response.writeHead(405, { Allow: 'GET' }).end();
    const requested = [...new Set(new URLSearchParams(query).getAll('symbol'))];
    if (!requested.length || requested.length > 100 || requested.some(symbol => !assetSymbol.safeParse(symbol).success)) {
      return sendJson(response, { error: 'Enter up to 100 valid symbols.' }, 400);
    }
    if (Date.now() >= expires) {
      pending ??= Promise.allSettled([directory('nasdaqlisted'), directory('otherlisted')]).then(results => {
        partial = results.some(result => result.status === 'rejected');
        cache = new Map([...(partial ? cache : []), ...results.flatMap(result => result.status === 'fulfilled' ? result.value : [])]);
        expires = Date.now() + (partial ? 2 : 60) * 60_000;
      }).finally(() => { pending = null; });
      await pending;
    }
    return sendJson(response, {
      types: Object.fromEntries(requested.flatMap(symbol => {
        const type = cache.get(symbol) ?? cache.get(symbol.replaceAll('.', '-'));
        return type ? [[symbol, type]] : [];
      })),
      partial,
    });
  };
}
