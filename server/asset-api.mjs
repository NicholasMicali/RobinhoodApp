import { createHash } from 'node:crypto';
import { assetSchema, thesisSchema } from '../shared/asset-schema.mjs';
import { analysisSchema } from '../shared/analysis-schema.mjs';
import { reportSchema } from '../shared/report-schema.mjs';
import { listRecords, readRecord, saveRecord } from './report-store.mjs';

const blank = { thesis: '', strengthens: '', weakens: '', checkpoint: '', reviewDate: null, editedAt: null };

function storageId({ kind, symbol }) {
  const bytes = createHash('sha256').update(`asset-thesis:${kind}:${symbol}`).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function readAssetThesis(asset) {
  return readRecord('theses', storageId(asset));
}

function matchesTicker(report, asset) {
  if (report.assets.some(item => item.kind === asset.kind && item.symbol === asset.symbol)) return true;
  if (asset.kind !== 'equity') return false;
  return report.blocks.some(block => block.type === 'valuation' && block.symbol.toUpperCase() === asset.symbol)
    || report.tags.some(tag => tag.toUpperCase() === asset.symbol);
}

async function localWorkspace(asset) {
  const [models, reports, thesis] = await Promise.all([
    listRecords('analyses', value => {
      const model = analysisSchema.parse(value);
      return model.block.type === 'valuation' && asset.kind === 'equity' && model.block.symbol.toUpperCase() === asset.symbol
        ? { id: model.id, title: model.title, editedAt: model.editedAt } : null;
    }),
    listRecords('reports', value => {
      const report = reportSchema.parse(value);
      return matchesTicker(report, asset) ? { id: report.id, title: report.title, editedAt: report.editedAt } : null;
    }),
    readAssetThesis(asset),
  ]);
  const recent = items => items.filter(Boolean).sort((a, b) => b.editedAt.localeCompare(a.editedAt));
  return { models: recent(models), reports: recent(reports), thesis: thesis ?? blank };
}

export function assetApi(sendJson, readResearch, readBody) {
  const researchCache = new Map();
  let writes = Promise.resolve();

  function company(symbol, force) {
    let entry = researchCache.get(symbol);
    if (!entry) entry = { snapshot: null, checked: 0, pending: null, failed: false };
    researchCache.delete(symbol);
    researchCache.set(symbol, entry);
    if (researchCache.size > 48) researchCache.delete(researchCache.keys().next().value);
    const wait = entry.failed ? 60_000 : 15 * 60_000;
    if (!entry.pending && (force || Date.now() - entry.checked > wait)) {
      entry.pending = readResearch(symbol).then(result => {
        entry.failed = Boolean(result.error);
        if (!entry.failed) entry.snapshot = result;
      }).finally(() => { entry.checked = Date.now(); entry.pending = null; });
    }
    return Promise.resolve(entry.pending).then(() => ({
      data: entry.snapshot, stale: entry.failed,
    }));
  }

  async function saveThesis(asset, draft, editedAt) {
    const id = storageId(asset);
    const current = await readRecord('theses', id) ?? blank;
    if (current.editedAt !== editedAt) return null;
    const time = new Date(Math.max(Date.now(), editedAt ? Date.parse(editedAt) + 1 : 0)).toISOString();
    const saved = { ...draft, editedAt: time };
    await saveRecord('theses', id, saved);
    return saved;
  }

  return async function serveAsset(path, query, request, response) {
    const params = new URLSearchParams(query);
    const asset = assetSchema.safeParse({ kind: params.get('kind'), symbol: params.get('symbol') });
    if (!asset.success) return sendJson(response, { error: 'Enter a valid ticker.' }, 400);
    try {
      if (path === '/api/assets/workspace' && request.method === 'GET') {
        return sendJson(response, await localWorkspace(asset.data));
      }
      const localWrite = request.headers['x-investing-analysis'] === '1';
      if (path === '/api/assets/research' && asset.data.kind === 'equity'
        && (request.method === 'GET' || (request.method === 'POST' && localWrite))) {
        return sendJson(response, await company(asset.data.symbol, request.method === 'POST'));
      }
      if (path === '/api/assets/thesis' && request.method === 'PUT' && localWrite
        && /^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
        const body = await readBody(request);
        const draft = thesisSchema.safeParse(body?.thesis);
        if (!draft.success) return sendJson(response, { error: 'Check the thesis fields and review date.' }, 400);
        const operation = writes.then(() => saveThesis(asset.data, draft.data, body.editedAt));
        writes = operation.catch(() => {});
        const saved = await operation;
        return saved ? sendJson(response, saved)
          : sendJson(response, { error: 'This thesis changed in another view. Reopen it to load the latest version.' }, 409);
      }
      return sendJson(response, { error: 'This asset request is unavailable.' }, 405);
    } catch {
      return sendJson(response, { error: 'The asset workspace could not be loaded. Try again.' }, 500);
    }
  };
}
