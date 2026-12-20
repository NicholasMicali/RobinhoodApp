import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { capture, captureAsset, compareSnapshots, endpoint, fetchLocal } from './report-data.mjs';
import { getReport, getSnapshot, listReports, listSnapshots, previewReport, saveReport, setReportPinned, validateReport } from '../server/report-store.mjs';

const output = value => process.stdout.write(JSON.stringify(value, null, 2) + '\n');
const readDraft = async filename => JSON.parse(await readFile(filename, 'utf8'));
const help = `Reports commands

  accounts                           List connected account labels and current opaque IDs
  snapshot [DATASETS]                 Capture a private, dated snapshot
    --account ID                      Repeat for multiple accounts
    --symbol TICKER                   Repeat for multiple tickers
    --span ytd                        Performance span (week, month, 3month, ytd, year)
    --from YYYY-MM-DD --to YYYY-MM-DD   Filter trade/order dates in Pacific time
  asset SYMBOL [--kind crypto]         Capture research, position, headlines, and saved work
  snapshots | show-snapshot ID
  compare BEFORE_ID AFTER_ID          Compare aggregate holdings snapshots
  validate DRAFT.json                 Check the schema and attached snapshots
  preview DRAFT.json                  Render a private draft for 24 hours
  save DRAFT.json [REPORT_ID]         Publish or revise
  list | show REPORT_ID
  pin REPORT_ID | unpin REPORT_ID

Datasets: portfolio, holdings, activity, performance, unrealized, market, earnings, macro.`;

try {
  const { positionals: [command, argument, id], values } = parseArgs({
    allowPositionals: true,
    options: {
      account: { type: 'string', multiple: true }, symbol: { type: 'string', multiple: true },
      span: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, kind: { type: 'string' },
    },
  });
  if (command === 'snapshot') output(await capture(argument, values));
  else if (command === 'asset' && argument) output(await captureAsset(argument, values));
  else if (command === 'accounts') {
    const snapshot = await fetchLocal('/api/portfolio');
    output({ checkedAt: snapshot.checkedAt, error: snapshot.error, accounts: snapshot.accounts.map(({ id, name, type, updatedAt, stale }) =>
      ({ id, name, type, updatedAt, stale })) });
  } else if (command === 'compare' && argument && id) output(await compareSnapshots(argument, id));
  else if (command === 'validate' && argument) {
    const { draft, snapshots } = await validateReport(await readDraft(argument));
    output({ title: draft.title, blocks: draft.blocks.map(block => block.type), snapshots });
  } else if (command === 'preview' && argument) {
    const report = await previewReport(await readDraft(argument));
    output({ id: report.id, title: report.title, url: `${endpoint}/reports/preview/${report.id}` });
  } else if (command === 'snapshots') output(await listSnapshots());
  else if (command === 'show-snapshot' || command === 'show') {
    const data = await (command === 'show-snapshot' ? getSnapshot(argument) : getReport(argument));
    if (!data) throw Error('Record not found');
    output(data);
  } else if (command === 'pin' || command === 'unpin') {
    const report = await setReportPinned(argument, command === 'pin');
    output({ id: report.id, title: report.title, pinnedAt: report.pinnedAt, url: `${endpoint}/reports/${report.id}` });
  } else if (command === 'list') output(await listReports());
  else if (command === 'save' && argument) {
    const report = await saveReport(await readDraft(argument), id);
    output({ id: report.id, title: report.title, editedAt: report.editedAt, url: `${endpoint}/reports/${report.id}` });
  } else {
    console.log(help);
    if (command && command !== 'help') process.exitCode = 1;
  }
} catch (error) {
  console.error(error.name === 'ZodError'
    ? error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('\n')
    : error.message);
  process.exitCode = 1;
}
