import { useEffect, useRef, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { TextInput } from '@astryxdesign/core/TextInput';
import { LoadingPane } from './loading-pane';
import { Button } from '@astryxdesign/core/Button';
import { ArrowLeft, ArrowUpRight, ChevronRight, FileText, Pin, RefreshCw, Search, Trash2 } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { z } from 'zod';
import type { reportSchema } from '../shared/report-schema.mjs';
import { ReportComparison } from './report-comparison';
import { ReportEvidence, ReportFindings } from './report-evidence';
import { ReportChart } from './report-chart';
import { Projection } from './projection';
import { Valuation } from './valuation';
import { Notice } from './workspace';

type Report = z.infer<typeof reportSchema>;
type ReportItem = Pick<Report, 'id' | 'title' | 'summary' | 'tags' | 'editedAt' | 'pinnedAt'>;
const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

function useReports<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [version, update] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    fetch(url, { cache: 'no-store', signal: controller.signal })
      .then(response => {
        if (!response.ok) throw Error(response.status === 404 ? 'This report could not be found.' : 'Reports could not be loaded.');
        return response.json();
      })
      .then(setData)
      .catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [url, version]);
  return { data, error, loading, refresh: () => update(value => value + 1) };
}

function Tags({ tags }: { tags: string[] }) {
  return tags.length ? <ul className="report-tags" aria-label="Tags">{tags.map((tag, index) => <li key={index}>{tag}</li>)}</ul> : null;
}

function DateStamp({ value }: { value: string }) {
  return <time dateTime={value}>{date.format(new Date(value))}</time>;
}

export default function Reports({ id }: { id?: string }) {
  if (id === undefined) return <ReportLibrary />;
  const preview = id.startsWith('preview/');
  return <ReportDetail id={preview ? id.slice('preview/'.length) : id} preview={preview} />;
}

function ReportLibrary() {
  const { data, error, loading, refresh } = useReports<ReportItem[]>('/api/reports');
  const [query, setQuery] = useState('');
  const [deleted] = useState(() => new URLSearchParams(window.location.search).has('deleted'));
  useEffect(() => {
    if (!deleted) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('deleted');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, [deleted]);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = data?.filter(report => {
    const content = [report.title, report.summary, ...report.tags].join(' ').toLowerCase();
    return terms.every(term => content.includes(term));
  });
  return <>
    <header className="page-header">
      <div><h1>Reports</h1><p>Saved portfolio audits and research.</p></div>
      <Button label="Refresh library" icon={<RefreshCw size={15} />} isLoading={loading} onClick={refresh} />
    </header>
    {error && <Notice>{error}</Notice>}
    {deleted && <p className="report-library-feedback" role="status">Report deleted.</p>}
    <section className="accounts-panel reports-library" aria-labelledby="report-library-heading" aria-busy={loading}>
      <div className="panel-heading">
        <h2 id="report-library-heading">Report library</h2>
        <div className="report-library-tools">
          <TextInput label="Search reports" isLabelHidden placeholder="Search reports" value={query} onChange={setQuery}
            startIcon={<Search size={15} aria-hidden />} hasClear width="min(220px, 100%)" />
          <span className="report-sort-label">{terms.length && data ? `${matches?.length ?? 0} of ${data.length}` : 'Last edited'}</span>
        </div>
      </div>
      {matches?.length ? <ul className="report-list">
        {matches.map(report => <li key={report.id}>
          <a href={`/reports/${report.id}`}>
            <span className="account-icon"><FileText size={17} /></span>
            <div className="report-list-copy">
              <strong>{report.title}</strong>{report.pinnedAt && <span className="report-pin"><Pin size={12} aria-hidden />Pinned</span>}
              {report.summary && <p>{report.summary}</p>}
              <Tags tags={report.tags} />
            </div>
            <DateStamp value={report.editedAt} /><ChevronRight className="report-row-chevron" size={16} aria-hidden />
          </a>
        </li>)}
      </ul> : loading && !data ? <LoadingPane label="Loading reports…" /> : <p className="empty">{error ? 'The library is unavailable.'
        : data?.length ? 'No reports match your search.'
        : 'No saved reports yet. Ask Codex in this project to audit your portfolio and save a report.'}</p>}
    </section>
  </>;
}

function ReportDetail({ id, preview }: { id: string; preview: boolean }) {
  const { data: report, error, loading, refresh } = useReports<Report>(`/api/reports/${preview ? 'preview/' : ''}${encodeURIComponent(id)}`);
  const [confirm, setConfirm] = useState(false);
  const deleting = useRef(false);
  const [pending, setPending] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  async function remove() {
    if (!report || deleting.current) return;
    deleting.current = true;
    setPending(true);
    setDeleteError('');
    try {
      const response = await fetch('/api/reports/' + encodeURIComponent(report.id), {
        method: 'DELETE', headers: { 'X-Investing-Analysis': '1', 'If-Match': '"' + report.editedAt + '"' },
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw Error(result?.error ?? 'The report could not be deleted.');
      }
      window.location.replace('/reports?deleted=1');
    } catch (error) {
      setConfirm(false);
      setDeleteError(error instanceof Error ? error.message : 'The report could not be deleted.');
      deleting.current = false;
      setPending(false);
    }
  }
  useEffect(() => {
    if (report) document.title = `${report.title} · Investing`;
  }, [report]);
  return <>
    <a className="position-back" href="/reports"><ArrowLeft size={16} /> Reports</a>
    {error && <Notice>{error}</Notice>}
    {deleteError && <Notice>{deleteError}</Notice>}
    {loading && !report && <LoadingPane label="Loading report…" kind="page" />}
    {report && <>
      <header className="page-header report-header">
        <div><h1>{report.title}</h1>{report.summary && <p>{report.summary}</p>}</div>
        {!preview && <div className="report-detail-actions">
          <Button label="Reload report" icon={<RefreshCw size={15} />} isLoading={loading} isDisabled={pending} onClick={refresh} />
          <Button label="Delete report" icon={<Trash2 size={15} />} isDisabled={loading || pending}
            onClick={() => { setDeleteError(''); setConfirm(true); }} />
        </div>}
      </header>
      {preview && <Notice>Draft preview. Publish through the Reports CLI when it is ready.</Notice>}
      <AlertDialog isOpen={confirm} onOpenChange={open => { if (!deleting.current) setConfirm(open); }}
        title="Delete this report?" actionLabel="Delete report" onAction={() => void remove()} isActionLoading={pending}
        description={`“${report.title}” will be permanently removed from Reports. ${report.pinnedAt ? 'This report is pinned. ' : ''}Saved data snapshots are kept for reuse.`} />
      <div className="report-meta">{report.pinnedAt && <span className="report-pin"><Pin size={12} aria-hidden />Pinned</span>}<span>Edited <DateStamp value={report.editedAt} /></span><Tags tags={report.tags} /></div>
      {report.snapshots.length > 0 && <aside className="report-snapshots" aria-label="Data snapshots">
        {report.snapshots.map(snapshot => <div key={snapshot.id}><strong>Data captured</strong> <DateStamp value={snapshot.capturedAt} /> <span>· {snapshot.datasets.join(', ')}</span></div>)}
      </aside>}
      <div className="report-blocks">
        {report.blocks.map((block, index) => <div id={`report-block-${index + 1}`} key={index} className="report-block">
          <ReportBlock block={block} />
        </div>)}
      </div>
      {report.sources.length > 0 && <section className="report-card report-sources">
        <h2>Sources</h2>
        <ul>{report.sources.map((source, index) => <li key={index}>
          <a href={source.url} target="_blank" rel="noreferrer noopener">{source.title}<ArrowUpRight size={13} aria-hidden /></a>
          {source.accessedOn && <span> · Checked <time dateTime={source.accessedOn}>{source.accessedOn}</time></span>}
        </li>)}</ul>
      </section>}
    </>}
  </>;
}

function ReportBlock({ block }: { block: Report['blocks'][number] }) {
  if (block.type === 'markdown') return <section className="report-markdown">
    <Markdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={['img']}
      urlTransform={url => /^(https?:\/\/|\/(?!\/)|#)/i.test(url) && !url.includes('\\') ? url : ''}
      components={{ a: ({ href, children }) => href ? <a href={href}
        target={/^https?:/i.test(href) ? '_blank' : undefined}
        rel={/^https?:/i.test(href) ? 'noreferrer noopener' : undefined}>{children}</a> : <>{children}</> }}>
      {block.markdown}
    </Markdown>
  </section>;
  if (block.type === 'metrics') return <div className="report-metrics">
    {block.items.map((item, itemIndex) => <div className="position-metric" key={itemIndex}>
      <h2>{item.label}</h2><strong>{item.value}</strong>{item.detail && <small>{item.detail}</small>}
    </div>)}
  </div>;
  if (block.type === 'valuation') return <Valuation block={block} />;
  if (block.type === 'projection') return <Projection block={block} />;
  if (block.type === 'chart') return <ReportChart block={block} />;
  if (block.type === 'comparison-chart') return <ReportComparison block={block} />;
  if (block.type === 'findings') return <ReportFindings block={block} />;
  return <ReportEvidence block={block} />;
}
