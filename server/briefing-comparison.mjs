import { getReport, getSnapshot, listReports } from './report-store.mjs';

const date = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short',
});
const units = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format;
const id = row => row.kind + ':' + row.symbol;
const byId = rows => new Map(rows.map(row => [id(row), row]));

export async function previousBriefing() {
  const reports = (await listReports()).filter(report => report.tags.includes('Briefing'));
  let latest;
  for (const summary of reports) {
    const report = await getReport(summary.id);
    // The first matching snapshot is the current capture, even for a comparison report.
    const info = report?.snapshots.find(snapshot => snapshot.datasets.includes('holdings'));
    if (!info || (latest && latest.info.capturedAt >= info.capturedAt)) continue;
    const snapshot = await getSnapshot(info.id);
    if (snapshot?.data.holdings) latest = { report, info, snapshot };
  }
  return latest;
}

function full(snapshot) {
  return !snapshot?.error && snapshot?.accounts?.length > 0
    && snapshot.accounts.every(account => !account.stale && Array.isArray(account.positions));
}

function compareHoldings(before, after) {
  const prior = byId(before);
  const next = byId(after);
  const changes = [];
  for (const [key, row] of new Map([...prior, ...next])) {
    const old = prior.get(key);
    const current = next.get(key);
    if (!old || !current) changes.push({ asset: row, action: current ? 'New in snapshot' : 'Exited in snapshot',
      from: old ? units(old.quantity) : '—', to: current ? units(current.quantity) : '—' });
    else if (Math.abs(old.quantity - current.quantity) > 1e-8) changes.push({ asset: row,
      action: current.quantity > old.quantity ? 'Increased' : 'Reduced', from: units(old.quantity), to: units(current.quantity) });
  }
  return changes;
}

function weights(rows) {
  const denominator = rows.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  if (!(denominator > 0)) return new Map();
  return new Map(rows.filter(row => row.value > 0).map(row => [id(row), row.value / denominator * 100]));
}

function compareWeights(before, after) {
  if ([...before, ...after].some(row => row.value === null)) return [];
  const old = weights(before);
  const next = weights(after);
  if (!old.size || !next.size) return [];
  return [...new Map([...byId(before), ...byId(after)])].map(([key, asset]) => ({
    asset, value: (next.get(key) ?? 0) - (old.get(key) ?? 0),
  })).filter(row => Math.abs(row.value) >= 0.05).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 6);
}

export function comparisonBlocks(previous, current, holdingValues, day) {
  if (!previous) return {
    assets: [], blocks: [{ type: 'markdown', markdown: '## Since the previous briefing\nThis capture sets the baseline for your next briefing.' }],
  };
  const prior = previous.snapshot.data;
  const snapshotTime = current.holdings.checkedAt ?? new Date().toISOString();
  const beforeTime = prior.holdings.checkedAt ?? previous.info.capturedAt;
  const markdown = `## Since the previous briefing\n${date.format(new Date(beforeTime))} → ${date.format(new Date(snapshotTime))} Pacific\n\n[Open previous briefing](/reports/${previous.report.id})`;
  const blocks = [{ type: 'markdown', markdown }];
  const assets = [];
  if (full(prior.holdings) && full(current.holdings) && prior.holdings.accounts.length === current.holdings.accounts.length) {
    const beforeRows = holdingValues(prior.holdings.accounts);
    const afterRows = holdingValues(current.holdings.accounts);
    const changes = compareHoldings(beforeRows, afterRows).sort((a, b) => a.action.localeCompare(b.action) || a.asset.symbol.localeCompare(b.asset.symbol));
    blocks.push(changes.length
      ? { type: 'table', title: 'Position quantity changes', columns: ['Asset', 'Change', 'Previous units', 'Current units'],
        rows: changes.slice(0, 20).map(row => [row.asset.symbol, row.action, row.from, row.to]) }
      : { type: 'markdown', markdown: 'No aggregate position quantities changed between the two captures.' });
    if (changes.length > 20) blocks.push({ type: 'markdown', markdown: `Showing 20 of ${changes.length} quantity changes.` });
    assets.push(...changes.slice(0, 20).map(row => row.asset));
    const shifts = compareWeights(beforeRows, afterRows);
    if (shifts.length) {
      blocks.push({
        type: 'chart', variant: 'bar', format: 'number', title: 'Largest allocation shifts',
        description: 'Percentage-point change in share of priced long positions. Changes reflect both prices and quantities.',
        points: shifts.map(row => ({ label: row.asset.symbol, value: Number(row.value.toFixed(2)) })),
      });
      assets.push(...shifts.map(row => row.asset));
    }
  } else blocks.push({ type: 'markdown', markdown: 'Position comparison was skipped because fresh account coverage differed between captures.' });

  const oldEvents = new Map((prior.earnings?.events ?? []).filter(event => event.year != null && event.quarter != null)
    .map(event => [`${event.symbol}:${event.year}:${event.quarter}`, event]));
  const moved = !prior.earnings?.error && !current.earnings.error ? current.earnings.events.flatMap(event => {
    const old = oldEvents.get(`${event.symbol}:${event.year}:${event.quarter}`);
    return old && old.date !== event.date ? [{ event, old }] : [];
  }) : [];
  const oldReviews = byId((prior.thesisCheckpoints ?? []).map(row => ({ ...row.asset, reviewDate: row.reviewDate })));
  const overdue = current.thesisCheckpoints.filter(row => {
    const old = oldReviews.get(id(row.asset));
    return row.reviewDate < day && (!old || old.reviewDate >= beforeTime.slice(0, 10));
  });
  const updates = [
    ...moved.slice(0, 8).map(({ event, old }) => `- **${event.symbol} earnings** moved from ${old.date} to ${event.date}.`),
    ...overdue.slice(0, 8).map(row => `- **${row.asset.symbol}** review due ${row.reviewDate} is now overdue.`),
  ];
  if (updates.length) blocks.push({ type: 'markdown', markdown: '### Calendar and thesis changes\n' + updates.join('\n') });
  return { assets, blocks };
}
