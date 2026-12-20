import { lazy, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ArrowLeft, ArrowUpRight, ChartNoAxesCombined, ChevronRight, Grid3X3, Plus } from 'lucide-react';
import type { z } from 'zod';
import type { analysisSchema } from '../shared/analysis-schema.mjs';
import { Projection } from './projection';
import { Valuation } from './valuation';
import { Notice } from './workspace';
import MarketContext from './market-context';

const EarningsCalendar = lazy(() => import('./earnings-calendar'));
const PortfolioLab = lazy(() => import('./portfolio-lab'));

type Saved = z.infer<typeof analysisSchema>;
type Summary = Pick<Saved, 'id' | 'title' | 'editedAt'> & { kind: Saved['block']['type'] };
type Initial = Pick<Saved, 'title' | 'block'> & Partial<Saved> & { source?: string | null };
const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

const templates = [{
  id: 'projection',
  title: 'Portfolio projection',
  description: 'Compare annual return assumptions and see when each crosses your targets.',
  Icon: ChartNoAxesCombined,
}, {
  id: 'valuation', title: 'Stock valuation',
  description: 'Test earnings per share and exit P/E assumptions in a sensitivity table.',
  Icon: Grid3X3,
}] as const;

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api/analyses' + path, options);
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw Error(body?.error ?? 'Analysis could not be loaded.');
  return body;
}

function useAnalysis<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal, cache: 'no-store' })
      .then(setData).catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [path]);
  return { data, error };
}

export default function Analysis({ route }: { route?: string }) {
  const markets = route === undefined || route === 'market';
  const lab = route === 'portfolio-lab';
  const earnings = route === 'earnings';
  return <>
    <nav className="analysis-tabs" aria-label="Analysis sections">
      <a href="/analysis" aria-current={markets ? 'page' : undefined}>Market Context</a>
      <a href="/analysis/portfolio-lab" aria-current={lab ? 'page' : undefined}>Portfolio Lab</a>
      <a href="/analysis/earnings" aria-current={earnings ? 'page' : undefined}>Earnings</a>
      <a href="/analysis/models" aria-current={markets || lab || earnings ? undefined : 'page'}>Models</a>
    </nav>
    {markets ? <MarketContext /> : lab ? <PortfolioLab /> : earnings ? <EarningsCalendar /> : route === 'models' ? <Dashboard /> : <OpenScenario route={route} />}
  </>;
}

function Dashboard() {
  const { data, error } = useAnalysis<Summary[]>('');
  return <>
    <header className="page-header">
      <div><h1>Models</h1><p>Build scenarios, save assumptions, and publish the results to Reports.</p></div>
    </header>
    <section className="analysis-templates" aria-labelledby="new-analysis">
      <h2 id="new-analysis">New analysis</h2>
      <div className="analysis-template-grid">
        {templates.map(({ id, title, description, Icon }) => (
          <a className="analysis-template" href={`/analysis/new/${id}`} key={id}>
            <span className="account-icon"><Icon size={19} aria-hidden /></span>
            <span><strong>{title}</strong><small>{description}</small></span>
            <Plus size={18} aria-hidden />
          </a>
        ))}
      </div>
    </section>
    <section className="accounts-panel reports-library" aria-labelledby="scenario-library">
      <div className="panel-heading"><h2 id="scenario-library">Saved scenarios</h2><span className="report-sort-label">Last edited</span></div>
      {error && <Notice>{error}</Notice>}
      {data?.length ? <ul className="report-list">
        {data.map(scenario => {
          const template = templates.find(item => item.id === scenario.kind) ?? templates[0];
          return (
            <li key={scenario.id}>
              <a href={`/analysis/${scenario.id}`}>
                <span className="account-icon"><template.Icon size={17} aria-hidden /></span>
                <div className="report-list-copy"><strong>{scenario.title}</strong><p>{template.title}</p></div>
                <time dateTime={scenario.editedAt}>{date.format(new Date(scenario.editedAt))}</time>
                <ChevronRight className="report-row-chevron" size={16} aria-hidden />
              </a>
            </li>
          );
        })}
      </ul> : <p className="empty">{error ? 'Saved scenarios are unavailable.' : data ? 'Save a model to reopen it here.' : 'Loading scenarios…'}</p>}
    </section>
  </>;
}

function OpenScenario({ route }: { route: string }) {
  const newTemplate = templates.find(template => route === 'new/' + template.id);
  const url = newTemplate ? newTemplate.id === 'valuation' ? '/defaults/valuation' : '/defaults' : '/' + encodeURIComponent(route);
  const { data, error } = useAnalysis<Initial>(url);
  const ticker = new URLSearchParams(window.location.search).get('symbol')?.trim().toUpperCase();
  const initial = data && newTemplate?.id === 'valuation' && data.block.type === 'valuation'
    && ticker && /^[A-Z0-9][A-Z0-9./_$^-]{0,23}$/.test(ticker)
    ? { ...data, title: `${ticker} · valuation`, block: { ...data.block, symbol: ticker } } : data;
  return <>
    <a className="position-back" href="/analysis/models"><ArrowLeft size={16} /> Models</a>
    {error ? <Notice>{error}</Notice> : initial ? <ScenarioEditor initial={initial} /> : <p role="status">Loading model…</p>}
  </>;
}

function ScenarioEditor({ initial }: { initial: Initial }) {
  const [title, setTitle] = useState(initial.title);
  const [block, setBlock] = useState<Saved['block'] | null>(initial.block);
  const [saved, setSaved] = useState<Initial | null>(initial.id ? initial : null);
  const [pending, setPending] = useState<'save' | 'publish' | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [report, setReport] = useState('');
  const baseline = saved?.block ?? initial.block;
  const template = templates.find(item => item.id === baseline.type) ?? templates[0];
  const cleanTitle = title.trim();
  const changed = !saved || cleanTitle !== saved.title || JSON.stringify(block) !== JSON.stringify(saved.block);
  const canWrite = Boolean(cleanTitle && cleanTitle.length <= 160 && block && !pending);

  async function persist(action: 'save' | 'publish') {
    if (!canWrite || !block) return;
    setPending(action);
    setError('');
    setMessage('');
    setReport('');
    try {
      const path = action === 'publish' ? '/publish' : saved?.id ? '/' + saved.id : '';
      const options = {
        method: action === 'save' && saved?.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Investing-Analysis': '1' },
        body: JSON.stringify({ title: cleanTitle, block, editedAt: saved?.editedAt }),
      };
      if (action === 'publish') {
        const published = await request<{ url: string }>(path, options);
        setReport(published.url);
        setMessage('Published to Reports.');
      } else {
        const updated = await request<Saved>(path, options);
        setSaved(updated);
        window.history.replaceState(null, '', '/analysis/' + updated.id);
        setMessage('Scenario saved.');
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to complete the request.');
    } finally {
      setPending(null);
    }
  }

  return <>
    <header className="page-header analysis-editor-heading">
      <div><h1>{saved ? 'Edit scenario' : 'New ' + template.title.toLowerCase()}</h1>
        <p>{!saved && initial.source ? `Starting assumptions from ${initial.source}.` : template.description}</p></div>
    </header>
    <section className="report-card analysis-editor-toolbar" aria-label="Scenario actions">
      <TextInput label="Scenario name" placeholder="Name this scenario" size="lg" value={title} onChange={value => setTitle(value.slice(0, 160))} />
      <div className="analysis-actions">
        <Button label="Save scenario" variant="primary" size="lg" isDisabled={!canWrite || !changed}
          isLoading={pending === 'save'} onClick={() => void persist('save')} />
        <Button label="Publish to Reports" size="lg" isDisabled={!canWrite}
          isLoading={pending === 'publish'} onClick={() => void persist('publish')} />
      </div>
      {(message || saved) && <div className="analysis-feedback" role="status">
        <span>{message && (message !== 'Scenario saved.' || !changed) ? message
          : changed ? 'Unsaved changes' : saved?.editedAt ? `Saved ${date.format(new Date(saved.editedAt))}` : null}</span>
        {report && <a href={report} target="_blank" rel="noreferrer">Open report <ArrowUpRight size={13} aria-hidden /></a>}
      </div>}
    </section>
    {error && <Notice>{error}</Notice>}
    {baseline.type === 'projection' ? <Projection block={baseline} onDraftChange={setBlock} />
      : <Valuation block={baseline} onDraftChange={setBlock} />}
  </>;
}
