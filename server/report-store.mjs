import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordId, reportDraftSchema, reportSchema } from '../shared/report-schema.mjs';

const root = process.env.INVESTING_DATA_DIR
  ? resolve(process.env.INVESTING_DATA_DIR)
  : fileURLToPath(new URL('../.investing', import.meta.url));

function pathFor(collection, id) {
  return join(root, collection, `${recordId.parse(id)}.json`);
}

export async function readRecord(collection, id) {
  try {
    return JSON.parse(await readFile(pathFor(collection, id), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function saveRecord(collection, id, data) {
  const file = pathFor(collection, id);
  const directory = join(root, collection);
  await mkdir(root, { recursive: true, mode: 0o700 });
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, `.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

export async function listRecords(collection, summarize) {
  let files;
  try {
    files = await readdir(join(root, collection));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const ids = files.filter(file => file.endsWith('.json')).map(file => file.slice(0, -5))
    .filter(id => recordId.safeParse(id).success);
  const records = await Promise.all(ids.map(id => readRecord(collection, id)));
  return records.filter(Boolean).map(summarize);
}

export const getSnapshot = id => readRecord('snapshots', id);
function snapshotInfo({ id, capturedAt, data }) {
  return { id, capturedAt, datasets: Object.keys(data) };
}

export async function saveSnapshot(data) {
  const snapshot = { id: randomUUID(), capturedAt: new Date().toISOString(), data };
  await saveRecord('snapshots', snapshot.id, snapshot);
  return { ...snapshotInfo(snapshot), path: pathFor('snapshots', snapshot.id) };
}

export async function listSnapshots() {
  return (await listRecords('snapshots', snapshotInfo))
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt) || a.id.localeCompare(b.id));
}

export async function getReport(id) {
  const record = await readRecord('reports', id);
  return record ? reportSchema.parse(record) : null;
}

export async function deleteReport(id, editedAt) {
  const current = await getReport(id);
  if (!current) return 'missing';
  if (current.editedAt !== editedAt) return 'changed';
  try {
    await unlink(pathFor('reports', id));
    return 'deleted';
  } catch (error) {
    if (error.code === 'ENOENT') return 'missing';
    throw error;
  }
}

async function reportSnapshots(ids) {
  return Promise.all(ids.map(async snapshotId => {
    const snapshot = await getSnapshot(snapshotId);
    if (!snapshot) throw new Error(`Snapshot not found: ${snapshotId}`);
    return snapshotInfo(snapshot);
  }));
}

export async function validateReport(input) {
  const draft = reportDraftSchema.parse(input);
  return { draft, snapshots: await reportSnapshots(draft.snapshotIds) };
}

export async function previewReport(input) {
  const { draft, snapshots } = await validateReport(input);
  const now = new Date().toISOString();
  const report = reportSchema.parse({ ...draft, snapshots, id: randomUUID(), createdAt: now, editedAt: now });
  const previews = await listRecords('report-previews', value => value);
  const expired = previews.filter(value => Date.now() - Date.parse(value.createdAt) > 24 * 60 * 60_000);
  await Promise.all(expired.map(value => unlink(pathFor('report-previews', value.id)).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  })));
  await saveRecord('report-previews', report.id, report);
  return report;
}

export async function getReportPreview(id) {
  const record = await readRecord('report-previews', id);
  return record && Date.now() - Date.parse(record.createdAt) <= 24 * 60 * 60_000 ? reportSchema.parse(record) : null;
}

export async function saveReport(input, id) {
  const draft = reportDraftSchema.parse(input);
  const existing = id ? await getReport(id) : null;
  if (id && !existing) throw new Error('Report ID not found');
  const snapshots = await reportSnapshots(draft.snapshotIds);
  const editedAt = new Date(Math.max(Date.now(), existing ? Date.parse(existing.editedAt) + 1 : 0)).toISOString();
  const report = reportSchema.parse({
    ...draft, snapshots, id: id ?? randomUUID(), createdAt: existing?.createdAt ?? editedAt, editedAt,
    pinnedAt: existing?.pinnedAt ?? null,
  });
  await saveRecord('reports', report.id, report);
  return report;
}

export async function setReportPinned(id, pinned) {
  const report = await getReport(id);
  if (!report) throw new Error('Report ID not found');
  const pinnedAt = pinned ? report.pinnedAt ?? new Date().toISOString() : null;
  if (pinnedAt === report.pinnedAt) return report;
  const updated = { ...report, pinnedAt };
  await saveRecord('reports', id, updated);
  return updated;
}

export async function listReports() {
  const reports = await listRecords('reports', value => {
    const { id, title, summary, tags, editedAt, pinnedAt } = reportSchema.parse(value);
    return { id, title, summary, tags, editedAt, pinnedAt };
  });
  return reports.sort((a, b) => Number(Boolean(b.pinnedAt)) - Number(Boolean(a.pinnedAt))
    || b.editedAt.localeCompare(a.editedAt) || a.id.localeCompare(b.id));
}
