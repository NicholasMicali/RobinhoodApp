import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { recordId } from '../shared/report-schema.mjs';
import { listRecords, readRecord, saveRecord } from './report-store.mjs';

const collection = 'watchlists';
const draftSchema = z.object({
  name: z.string().trim().min(1).max(80),
  symbols: z.array(z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9./_$^-]{0,31}$/)).max(200),
});
const revision = z.string().datetime();

export function watchlistApi(sendJson, readRobinhood, readBody) {
  let writes = Promise.resolve();

  async function save(body) {
    const draft = draftSchema.safeParse(body);
    if (!draft.success) return [400, { error: 'Use a list name and up to 200 valid stock or ETF tickers.' }];
    const editing = body.id !== undefined;
    if (editing && (!recordId.safeParse(body.id).success || !revision.safeParse(body.editedAt).success)) {
      return [400, { error: 'Invalid watchlist revision.' }];
    }
    const current = editing ? await readRecord(collection, body.id) : null;
    if (editing && current?.editedAt !== body.editedAt) {
      return [409, { error: 'This list changed in another view. Reopen Watchlists before editing again.' }];
    }
    const saved = {
      ...draft.data, symbols: [...new Set(draft.data.symbols)], id: current?.id ?? randomUUID(),
      editedAt: new Date(Math.max(Date.now(), current ? Date.parse(current.editedAt) + 1 : 0)).toISOString(),
    };
    await saveRecord(collection, saved.id, saved);
    return [200, saved];
  }

  return async function serve(path, query, request, response) {
    try {
      if (path === '/api/watchlists/robinhood' && request.method === 'GET') {
        const id = new URLSearchParams(query).get('id');
        if (id !== null && !recordId.safeParse(id).success) return sendJson(response, { error: 'Invalid Robinhood list.' }, 400);
        const result = await readRobinhood(...(id === null ? [] : [id]));
        return result.error
          ? sendJson(response, { error: id ? 'Robinhood could not load this list.' : 'Robinhood watchlists could not be loaded.' }, 502)
          : sendJson(response, result);
      }
      if (path === '/api/watchlists/local' && request.method === 'GET') {
        const lists = await listRecords(collection, value => value);
        return sendJson(response, { lists: lists.sort((a, b) => b.editedAt.localeCompare(a.editedAt)) });
      }
      if (path === '/api/watchlists/local' && request.method === 'POST' && request.headers['x-investing-analysis'] === '1'
        && /^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
        const body = await readBody(request);
        const operation = writes.then(() => save(body));
        writes = operation.catch(() => {});
        const [status, result] = await operation;
        return sendJson(response, result, status);
      }
      return sendJson(response, { error: 'Watchlist request is unavailable.' }, 405);
    } catch {
      return sendJson(response, { error: 'The watchlist request failed. Try again.' }, 500);
    }
  };
}
