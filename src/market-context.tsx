import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ArrowDown, ArrowUp, ArrowUpRight, CalendarDays, Clipboard, Plus, RefreshCw, X } from 'lucide-react';
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import type { z } from 'zod';
import { formatMarketChange, formatMarketValue, marketSources, metricCatalog, recentPoints, type marketBoardSchema } from '../shared/market-schema.mjs';
import { TradingViewFrame } from './tradingview-frame';
import TradingViewHeatmap from './tradingview-heatmap';
import MarketReplay from './market-replay';
import { groupHoldings, type HoldingsAccount } from './holding-data';
import { accountLabel, useAccountSnapshot } from './portfolio';
import { ALL_ACCOUNTS, Notice } from './workspace';
import { AppSelector } from './app-selector';

type Config = z.infer<typeof marketBoardSchema>;
type Board = Config & { editedAt: string | null };
type Metric = keyof typeof metricCatalog;
type Point = { date: string; value: number };
type Feed = { fetchedAt: string | null; stale: boolean };
type Capture = { id: string; checkedAt: string; series: Partial<Record<Metric, Point[]>>; feeds: Record<keyof typeof marketSources, Feed> };
const options = Object.keys(metricCatalog) as Metric[];
const headers = { 'Content-Type': 'application/json', 'X-Investing-Analysis': '1' };

async function marketRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api/market/' + path, { ...options, cache: 'no-store' });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw Error(result?.error ?? 'Market Context could not be loaded.');
  return result;
}

export default function MarketContext() {
  const holdings = useAccountSnapshot<HoldingsAccount>('/api/holdings', false);
  const [replayScope, setReplayScope] = useState(ALL_ACCOUNTS);
  const [replayRevision, setReplayRevision] = useState(0);
  const accounts = holdings.snapshot?.accounts ?? [];
  const replayAccount = accounts.find(account => account.id === replayScope);
  const replayHoldings = groupHoldings(replayAccount ? [replayAccount] : accounts).holdings;
  const [saved, setSaved] = useState<Board | null>(null);
  const [board, setBoard] = useState<Config | null>(null);
  const [data, setData] = useState<Capture | null>(null);
  const [pending, setPending] = useState<'refresh' | 'save' | 'publish' | null>('refresh');
  const [error, setError] = useState('');
  const [boardError, setBoardError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [report, setReport] = useState('');
  const [prompt, setPrompt] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    marketRequest<Board>('board', { signal: controller.signal }).then(value => { setSaved(value); setBoard(value); })
      .catch(error => { if (!controller.signal.aborted) setBoardError(error.message); });
    const update = (initial = false) => {
      if (!initial && document.visibilityState === 'hidden') return;
      marketRequest<Capture>('data', { signal: controller.signal }).then(setData)
        .catch(error => { if (!controller.signal.aborted) setError(error.message); })
        .finally(() => { if (!controller.signal.aborted) setPending(current => current === 'refresh' ? null : current); });
    };
    update(true);
    const timer = window.setInterval(() => update(), 30 * 60_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);

  const dirty = board !== null && saved !== null
    && (saved.title !== board.title.trim() || saved.lookback !== board.lookback || saved.metrics.join() !== board.metrics.join());
  const valid = Boolean(board?.title.trim()) && Boolean(board?.metrics.length);
  const selected = board?.metrics ?? [];
  const remaining = options.filter(id => !selected.includes(id));
  const withData = data && selected.some(id => data.series[id]?.length);
  const stale = data && selected.some(metric => data.feeds[metricCatalog[metric].source].stale || !data.series[metric]?.length);

  async function action(kind: 'refresh' | 'save' | 'publish') {
    if (pending || (kind !== 'refresh' && (!board || !valid))) return;
    setPending(kind);
    setFeedback('');
    setError('');
    try {
      if (kind === 'refresh') {
        holdings.refresh();
        setReplayRevision(value => value + 1);
        setData(await marketRequest<Capture>('data', { method: 'POST', headers }));
      }
      else if (kind === 'save') {
        const value = await marketRequest<Board>('board', {
          method: 'PUT', headers, body: JSON.stringify({ board, editedAt: saved?.editedAt ?? null }),
        });
        setSaved(value);
        setFeedback('Board saved.');
      } else {
        const value = await marketRequest<{ url: string }>('publish', {
          method: 'POST', headers, body: JSON.stringify({ board, captureId: data?.id }),
        });
        setFeedback('Published to Reports.');
        setReport(value.url);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The request failed.');
    } finally { setPending(null); }
  }

  function move(index: number, direction: -1 | 1) {
    setBoard(current => {
      if (!current || !current.metrics[index + direction]) return current;
      const metrics = [...current.metrics];
      [metrics[index], metrics[index + direction]] = [metrics[index + direction], metrics[index]];
      return { ...current, metrics };
    });
  }

  async function copyResearch() {
    if (!board || !data) return;
    const lines = board.metrics.map(id => {
      const meta = metricCatalog[id];
      const observations = data.series[id] ?? [];
      const last = observations.at(-1);
      const source = marketSources[meta.source];
      return last ? `- ${meta.label}: ${formatMarketValue(last.value, meta.unit)} on ${last.date}; change ${formatMarketChange(last, observations.at(-2), meta.unit)}. Source: ${source.url}`
        : `- ${meta.label}: unavailable in this capture. Source: ${source.url}`;
    });
    const text = `Research my ${JSON.stringify(board.title.trim())} board as of ${data.checkedAt}. Use the dated observations below as the starting point. Look for primary sources on material changes, distinguish evidence from possible explanations, and save a dated research report in Investing using AGENTS.md. Cite your sources and identify any missing data.\n\n${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      setPrompt('');
      setFeedback('Research prompt copied.');
    } catch {
      setPrompt(text);
    }
  }

  return <>
    <header className="page-header">
      <div><h1>Market</h1><p>Broad-market headlines, sector moves, rates, and indexes.</p></div>
      <Button label="Refresh market board" icon={<RefreshCw size={16} />} isLoading={pending === 'refresh'} isDisabled={Boolean(pending && pending !== 'refresh')} onClick={() => void action('refresh')} />
    </header>
    <div className="holdings-view-links"><a href="#market-heatmap">Heatmap</a><a href="#market-news">News</a><a href="#market-board">Market board</a><a href="#market-replay">Replay</a></div>
    <div className="market-widget-grid">
      <TradingViewHeatmap />
      <section className="report-card tradingview-panel" id="market-news" aria-labelledby="market-news-heading">
        <div className="lab-heading"><div><h2 id="market-news-heading">Market news</h2><p>Top stories across markets from TradingView.</p></div></div>
        <TradingViewFrame kind="news" title="Market headlines by TradingView" settings={{
          feedMode: 'all_symbols', displayMode: 'regular', colorTheme: 'light', locale: 'en', width: '100%', height: '100%',
        }} />
        <a className="asset-source" href="https://www.tradingview.com/news/" target="_blank" rel="noreferrer">
          More market news <ArrowUpRight size={13} aria-hidden /></a>
      </section>
    </div>
    <h2 className="market-board-heading" id="market-board">Market board</h2>
    {boardError && <Notice>{boardError}</Notice>}
    {error && <Notice>{error}</Notice>}
    {stale && <Notice>Some sources are unavailable. Cards with a previous reading show their saved observation date.</Notice>}
    {!board && !boardError && <p role="status">Loading board…</p>}
    {board && <>
      <section className="report-card market-toolbar" aria-label="Market board settings">
        <div className="market-fields">
          <label>Board name<input value={board.title} maxLength={120} onChange={event => setBoard({ ...board, title: event.target.value })} /></label>
          <AppSelector label="Chart range" icon={<CalendarDays size={15} aria-hidden />} value={String(board.lookback)}
            options={[{ value: '30', label: '1 month' }, { value: '90', label: '3 months' }, { value: '180', label: '6 months' }, { value: '365', label: '1 year' }]}
            onChange={value => setBoard({ ...board, lookback: Number(value) as Config['lookback'] })} />
          <AppSelector label="Add metric" icon={<Plus size={15} aria-hidden />} value="" disabled={!remaining.length}
            placeholder={remaining.length ? 'Choose a metric' : 'All metrics added'}
            options={remaining.map(id => ({ value: id, label: metricCatalog[id].label }))}
            onChange={value => {
              const id = value as Metric;
              if (remaining.includes(id)) setBoard({ ...board, metrics: [...board.metrics, id] });
            }} />
        </div>
        <div className="analysis-actions">
          <Button label="Save board" variant="primary" isDisabled={!valid || !dirty || Boolean(pending)} isLoading={pending === 'save'} onClick={() => void action('save')} />
          <Button label="Publish to Reports" isDisabled={!valid || !withData || Boolean(pending)} isLoading={pending === 'publish'} onClick={() => void action('publish')} />
          <Button label="Copy research prompt" icon={<Clipboard size={15} />} isDisabled={!data} onClick={() => void copyResearch()} />
        </div>
        {(feedback || dirty || report) && <div className="analysis-feedback" role="status">
          {feedback && <span>{feedback}</span>}{dirty && <span>Unsaved settings</span>}
          {report && <a href={report} target="_blank" rel="noreferrer">Open report <ArrowUpRight size={13} aria-hidden /></a>}
        </div>}
        {prompt && <label className="market-prompt">Research prompt<textarea readOnly value={prompt} rows={7} onFocus={event => event.currentTarget.select()} /></label>}
      </section>
      <div className="market-observations">
        {data && <p>Daily observations · Checked <time dateTime={data.checkedAt}>{new Date(data.checkedAt).toLocaleString()}</time></p>}
      </div>
      <div className="market-grid" aria-label={board.title || 'Market metrics'}>
        {selected.map((id, i) => <MetricCard key={id} id={id}
          points={recentPoints(data?.series[id] ?? [], board.lookback)}
          loading={!data && pending === 'refresh'}
          cached={data?.feeds[metricCatalog[id].source].stale}
          moveUp={i === 0 ? undefined : () => move(i, -1)}
          moveDown={i === selected.length - 1 ? undefined : () => move(i, 1)}
          remove={selected.length > 1 ? () => setBoard({ ...board, metrics: selected.filter(metric => metric !== id) }) : undefined} />)}
      </div>
    </>}
    <div className="market-replay-section" id="market-replay">
      <AppSelector label="Replay account" value={replayAccount?.id ?? ALL_ACCOUNTS} onChange={setReplayScope}
        width={220} options={[{ label: 'All accounts', value: ALL_ACCOUNTS }, ...accounts.map((account, index) => ({
          label: accountLabel(account, index), value: account.id,
        }))]} />
      {(holdings.networkError || holdings.snapshot?.error || accounts.some(account => account.stale || account.positions === null))
        && <Notice>Some holdings are unavailable or may show previous values.</Notice>}
      <MarketReplay key={replayAccount?.id ?? ALL_ACCOUNTS} holdings={replayHoldings} revision={replayRevision}
        market={data} marketPending={(!data && pending === 'refresh') || (holdings.pending && !holdings.snapshot)} />
    </div>
  </>;
}

function MetricCard({ id, points, loading, cached, moveUp, moveDown, remove }: {
  id: Metric; points: Point[]; loading: boolean; cached?: boolean; moveUp?: () => void; moveDown?: () => void; remove?: () => void;
}) {
  const meta = metricCatalog[id];
  const latest = points.at(-1);
  const previous = points.at(-2);
  const source = marketSources[meta.source];
  return <article className="report-card market-card">
    <div className="market-card-heading">
      <h2>{meta.label}</h2>
      <div className="market-order">
        <button type="button" disabled={!moveUp} onClick={moveUp} aria-label={`Move ${meta.label} up`}><ArrowUp size={15} /></button>
        <button type="button" disabled={!moveDown} onClick={moveDown} aria-label={`Move ${meta.label} down`}><ArrowDown size={15} /></button>
        <button type="button" disabled={!remove} onClick={remove} aria-label={`Remove ${meta.label}`}><X size={15} /></button>
      </div>
    </div>
    {latest ? <>
      <div className="market-value"><strong>{formatMarketValue(latest.value, meta.unit)}</strong>
        <span title={previous ? 'Change since ' + previous.date : undefined}>{formatMarketChange(latest, previous, meta.unit)}</span></div>
      <div className="market-sparkline">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 310, height: 76 }}>
          <LineChart data={points} margin={{ top: 5, right: 4, bottom: 5, left: 4 }}>
            <YAxis hide domain={['auto', 'auto']} />
            <Tooltip labelFormatter={(_, payload) => payload?.[0]?.payload?.date ?? ''}
              formatter={value => [formatMarketValue(Number(value), meta.unit), meta.label]} />
            <Line dataKey="value" stroke={meta.source === 'treasury' ? 'var(--chart-1)' : 'var(--chart-2)'} strokeWidth={2}
              dot={points.length === 1} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </> : <p className="market-empty">{loading ? 'Loading observations…' : 'No observations available.'}</p>}
    <div className="market-attribution">
      <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
      {latest && <time dateTime={latest.date}>{latest.date}</time>}
      {cached && latest && <span>Cached</span>}
    </div>
  </article>;
}
