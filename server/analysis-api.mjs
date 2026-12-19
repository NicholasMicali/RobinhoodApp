import { randomUUID } from 'node:crypto';
import { analysisDraftSchema, analysisSchema } from '../shared/analysis-schema.mjs';
import { recordId } from '../shared/report-schema.mjs';
import { assetSymbol } from '../shared/asset-schema.mjs';
import { getReport, listRecords, listReports, readRecord, saveRecord, saveReport } from './report-store.mjs';

async function getAnalysis(id) {
  const record = await readRecord('analyses', id);
  return record ? analysisSchema.parse(record) : null;
}

async function defaults() {
  const reports = await listReports();
  for (const summary of reports) {
    if (!summary.pinnedAt) continue;
    const report = await getReport(summary.id);
    const block = report?.blocks.find(block => block.type === 'projection');
    if (block) return { title: 'Portfolio projection', block: { ...block, title: 'Portfolio projection' }, source: summary.title };
  }
  return {
    title: 'Portfolio projection',
    source: null,
    block: { type: 'projection', title: 'Portfolio projection', startingBalance: 0,
      monthlyContribution: 0, years: 20, rates: [-5, 0, 5, 8],
      targets: [{ label: '$100,000', amount: 100000 }, { label: '$500,000', amount: 500000 }] },
  };
}

export async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= 32_768) chunks.push(chunk);
  }
  if (size > 32_768) return null;
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { return null; }
}

export function analysisApi(sendJson) {
  // Serialize updates so version checks and writes are atomic relative to other tabs.
  let writes = Promise.resolve();
  function save(draft, id, previousEdit) {
    const operation = writes.then(async () => {
      const previous = id ? await getAnalysis(id) : null;
      if (id && !previous) return [404, { error: 'Scenario not found.' }];
      if (previous && previousEdit !== previous.editedAt) {
        return [409, { error: 'This scenario was edited elsewhere. Open the latest version before saving again.' }];
      }
      const time = new Date(Math.max(Date.now(), previous ? Date.parse(previous.editedAt) + 1 : 0)).toISOString();
      const scenario = analysisSchema.parse({
        ...draft, id: id ?? randomUUID(), createdAt: previous?.createdAt ?? time, editedAt: time,
      });
      await saveRecord('analyses', scenario.id, scenario);
      return [id ? 200 : 201, scenario];
    });
    writes = operation.catch(() => {});
    return operation;
  }

  return async function serveAnalysis(path, request, response) {
    const suffix = path.slice('/api/analyses'.length);
    const id = recordId.safeParse(suffix.slice(1)).data;
    const target = suffix === '' ? 'list' : suffix === '/defaults' || suffix === '/defaults/valuation' ? 'defaults'
      : suffix === '/publish' ? 'publish' : id ? 'record' : null;
    if (!target) return sendJson(response, { error: 'Scenario not found.' }, 404);
    try {
      if (request.method === 'GET') {
        if (target === 'list') {
          const list = await listRecords('analyses', value => {
            const { id, title, editedAt, block } = analysisSchema.parse(value);
            return { id, title, editedAt, kind: block.type };
          });
          return sendJson(response, list.sort((a, b) => b.editedAt.localeCompare(a.editedAt) || a.id.localeCompare(b.id)));
        }
        if (target === 'defaults') return sendJson(response, suffix.endsWith('/valuation') ? {
          title: 'Stock valuation scenario',
          block: { type: 'valuation', title: 'EPS × P/E sensitivity', symbol: '', period: 'NTM',
            referencePrice: null, eps: [4, 5, 6], multiples: [15, 20, 25], inputNote: '' },
        } : await defaults());
        if (target === 'record') {
          const scenario = await getAnalysis(id);
          return scenario ? sendJson(response, scenario) : sendJson(response, { error: 'Scenario not found.' }, 404);
        }
      }
      const correctMethod = target === 'record' ? request.method === 'PUT'
        : (target === 'list' || target === 'publish') && request.method === 'POST';
      if (!correctMethod) return sendJson(response, { error: 'Method unavailable.' }, 405);
      if (request.headers['x-investing-analysis'] !== '1' || !/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
        return sendJson(response, { error: 'Expected a local analysis request.' }, 403);
      }
      const body = await readBody(request);
      const draft = analysisDraftSchema.safeParse(body);
      if (!draft.success) return sendJson(response, { error: 'Enter a name and valid projection inputs.' }, 400);
      if (target === 'publish') {
        const symbol = draft.data.block.type === 'valuation' ? assetSymbol.safeParse(draft.data.block.symbol).data : undefined;
        const report = await saveReport({
          title: draft.data.title,
          summary: draft.data.block.type === 'valuation'
            ? 'EPS and multiple sensitivity published from Analysis.' : 'Portfolio projection published from Analysis.',
          tags: ['Analysis', draft.data.block.type === 'valuation' ? 'Valuation' : 'Projection'],
          assets: symbol ? [{ kind: 'equity', symbol }] : [],
          blocks: [draft.data.block],
        });
        return sendJson(response, { id: report.id, url: `/reports/${report.id}` }, 201);
      }
      const [status, result] = await save(draft.data, target === 'record' ? id : null, body.editedAt);
      return sendJson(response, result, status);
    } catch {
      return sendJson(response, { error: 'The local analysis request failed. Try again.' }, 500);
    }
  };
}
