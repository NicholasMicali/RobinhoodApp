import { readFile } from 'node:fs/promises';
import { metricCatalog, recentPoints } from '../shared/market-schema.mjs';
import { getReport, getSnapshot, listReports, listSnapshots, saveReport, saveSnapshot, setReportPinned } from '../server/report-store.mjs';

const endpoint = 'http://127.0.0.1:5173';
const datasets = {
  portfolio: '/api/portfolio', holdings: '/api/holdings', activity: '/api/activity',
  performance: '/api/performance?span=3month', unrealized: '/api/unrealized', market: '/api/market/data',
};
const [command, argument, id] = process.argv.slice(2);
const output = value => process.stdout.write(JSON.stringify(value, null, 2) + '\n');

async function capture(selection = 'portfolio,holdings') {
  const names = [...new Set(selection.split(',').map(name => name.trim()))];
  if (names.some(name => !Object.hasOwn(datasets, name))) throw new Error('Choose portfolio, holdings, activity, performance, unrealized, or market.');
  const readings = await Promise.all(names.map(async name => {
    let response;
    try {
      response = await fetch(endpoint + datasets[name], {
        method: 'POST', headers: { 'X-Investing-Refresh': '1', 'X-Investing-Analysis': '1' }, signal: AbortSignal.timeout(120_000),
      });
    } catch {
      throw new Error('Cannot reach the local Investing app. Start it with npm run dev.');
    }
    if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`);
    const snapshot = await response.json();
    if (name === 'market') {
      const settings = await fetch(endpoint + '/api/market/board', { signal: AbortSignal.timeout(10_000) });
      if (!settings.ok) throw new Error('Market board settings could not be read.');
      const board = await settings.json();
      snapshot.board = board;
      snapshot.series = Object.fromEntries(board.metrics.map(id => [id, recentPoints(snapshot.series[id] ?? [], board.lookback)]));
    }
    return [name, snapshot];
  }));
  if (!readings.some(([name, snapshot]) => name === 'market'
    ? Object.entries(snapshot.series).some(([id, points]) => points.length && !snapshot.feeds[metricCatalog[id].source].stale)
    : !snapshot.error && snapshot.accounts.some(account => !account.stale))) {
    throw new Error('No requested dataset returned fresh data.');
  }
  output(await saveSnapshot(Object.fromEntries(readings)));
}

try {
  if (command === 'snapshot') await capture(argument);
  else if (command === 'snapshots') output(await listSnapshots());
  else if (command === 'show-snapshot' || command === 'show') {
    const data = await (command === 'show-snapshot' ? getSnapshot(argument) : getReport(argument));
    if (!data) throw new Error('Record not found');
    output(data);
  } else if (command === 'pin' || command === 'unpin') {
    const report = await setReportPinned(argument, command === 'pin');
    output({ id: report.id, title: report.title, pinnedAt: report.pinnedAt, url: `${endpoint}/reports/${report.id}` });
  } else if (command === 'list') output(await listReports());
  else if (command === 'save' && argument) {
    const report = await saveReport(JSON.parse(await readFile(argument, 'utf8')), id);
    output({ id: report.id, title: report.title, editedAt: report.editedAt, url: `${endpoint}/reports/${report.id}` });
  } else {
    console.log('Usage: npm run reports -- snapshot [portfolio,holdings,activity,performance,unrealized,market] | snapshots | show-snapshot ID | save DRAFT.json [REPORT_ID] | show REPORT_ID | pin REPORT_ID | unpin REPORT_ID | list');
    if (command && command !== 'help') process.exitCode = 1;
  }
} catch (error) {
  console.error(error.name === 'ZodError'
    ? error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('\n')
    : error.message);
  process.exitCode = 1;
}
