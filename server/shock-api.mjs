import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { assetSchema } from '../shared/asset-schema.mjs';
import { calculateShock } from '../shared/shock-math.mjs';
import { saveReport, saveSnapshot } from './report-store.mjs';

const draft = z.object({
  captureId: z.uuid(),
  targetId: z.string().min(1).max(160),
  percent: z.number().min(-100).max(1000),
  title: z.string().trim().min(1).max(160),
});
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const formatValue = value => value === null ? 'Unavailable' : money.format(value);

export function shockApi(sendJson, readBody, readHoldings, readSectors) {
  const captures = new Map();
  let sectorCache;
  let pendingCapture;

  async function capture(refresh) {
    const holdings = await readHoldings(refresh);
    if (!holdings.accounts.some(account => Array.isArray(account.positions) && !account.stale)) return null;
    const assets = new Map();
    const accounts = holdings.accounts.map((account, index) => ({
      name: `${account.name?.trim() || account.type?.replaceAll('_', ' ') || 'Account'} · ${index + 1}`.slice(0, 150),
      stale: account.stale,
      updatedAt: account.updatedAt,
      positions: account.positions?.flatMap(position => {
        const result = assetSchema.safeParse(position);
        if (!result.success) return [];
        const { kind, symbol } = result.data;
        const id = `${kind}:${symbol}`;
        assets.set(id, result.data);
        const number = Number(position.marketValue);
        return [{ id, value: position.marketValue == null || !Number.isFinite(number) ? null : number }];
      }) ?? null,
    }));
    const symbols = [...assets.values()].filter(asset => asset.kind === 'equity').map(asset => asset.symbol).sort();
    const key = symbols.join(',');
    if (!sectorCache || sectorCache.key !== key || sectorCache.expires < Date.now()) {
      const batches = Array.from({ length: Math.ceil(symbols.length / 75) }, (_, index) => symbols.slice(index * 75, (index + 1) * 75));
      const results = await Promise.all(batches.map(readSectors));
      sectorCache = { key, expires: Date.now() + 15 * 60_000, sectors: Object.assign({}, ...results.map(result => result.sectors)) };
    }
    const sectors = new Map();
    const targets = [...assets].map(([id, asset]) => {
      const sector = asset.kind === 'crypto' ? 'Crypto' : sectorCache.sectors[asset.symbol] ?? 'Unclassified';
      if (!sectors.has(sector)) sectors.set(sector, []);
      sectors.get(sector).push(id);
      return { id, label: asset.symbol + (asset.kind === 'crypto' ? ' · Crypto' : ''), assets: [id] };
    }).sort((a, b) => a.label.localeCompare(b.label));
    for (const [label, ids] of [...sectors].sort(([a], [b]) => a.localeCompare(b))) {
      targets.push({ id: 'sector:' + label, label, assets: ids });
    }
    const saved = { id: randomUUID(), checkedAt: holdings.checkedAt, accounts, targets };
    captures.set(saved.id, { ...saved, assets, expires: Date.now() + 60 * 60_000 });
    if (captures.size > 32) captures.delete(captures.keys().next().value);
    return saved;
  }

  return async function serve(path, request, response) {
    try {
      const localPost = request.method === 'POST' && request.headers['x-investing-analysis'] === '1';
      if (path === '/api/portfolio-lab/shocks' && (request.method === 'GET' || localPost)) {
        pendingCapture ??= capture(localPost).finally(() => { pendingCapture = null; });
        const data = await pendingCapture;
        return data ? sendJson(response, data) : sendJson(response, { error: 'Fresh holdings are unavailable for this scenario.' }, 502);
      }
      if (path !== '/api/portfolio-lab/shocks/publish' || !localPost
        || !/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
        return sendJson(response, { error: 'Expected a local scenario request.' }, 405);
      }
      const input = draft.safeParse(await readBody(request));
      if (!input.success) return sendJson(response, { error: 'Enter a title and a price move from −100% to +1,000%.' }, 400);
      const { captureId, targetId, title, percent } = input.data;
      const data = captures.get(captureId);
      if (!data || data.expires < Date.now()) return sendJson(response, { error: 'Refresh holdings before saving this scenario.' }, 409);
      const target = data.targets.find(row => row.id === targetId);
      if (!target) return sendJson(response, { error: 'Choose a holding or sector.' }, 400);
      const result = calculateShock(data.accounts, target, percent);
      if (result.total === null) return sendJson(response, { error: 'This scenario has no priced exposure.' }, 400);
      const snapshot = await saveSnapshot({ shock: { checkedAt: data.checkedAt, target, percent, accounts: data.accounts.map(account => ({
        ...account, positions: account.positions?.filter(position => target.assets.includes(position.id)) ?? null,
      })) } });
      const report = await saveReport({
        title, summary: `${target.label} at ${percent}% · Estimated change ${formatValue(result.total)}`,
        tags: ['Analysis', 'Scenario'], assets: target.assets.slice(0, 24).map(id => data.assets.get(id)), snapshotIds: [snapshot.id],
        blocks: [
          { type: 'markdown', markdown: `One-time price move of **${percent}%** applied to **${target.label}** across all accounts. Holdings snapshot checked ${data.checkedAt}. Position values × assumed move, with quantities fixed. Sector groups use ticker-level labels. Cash and other positions are held constant.${result.partial ? ' The result includes only priced exposure and may reflect previous readings.' : ''}` },
          { type: 'chart', title: 'Estimated impact by account', variant: 'bar', format: 'usd',
            points: result.rows.filter(row => row.impact !== null).map(row => ({ label: row.name, value: row.impact })) },
          { type: 'table', title: 'Account estimates', columns: ['Account', 'Priced exposure', 'Estimated impact', 'Coverage'],
            rows: result.rows.map(row => [row.name, formatValue(row.exposure), formatValue(row.impact),
              row.impact === null ? 'Unavailable' : [row.stale && 'Previous reading', row.missing > 0 && `${row.missing} unpriced`].filter(Boolean).join(' · ') || 'Priced']) },
        ],
      });
      return sendJson(response, { url: `/reports/${report.id}` }, 201);
    } catch {
      return sendJson(response, { error: 'The scenario request failed. Try again.' }, 500);
    }
  };
}
