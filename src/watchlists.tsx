import { LoadingPane } from './loading-pane';
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ArrowUpRight, ListChecks, Plus, RefreshCw } from 'lucide-react';
import { PriceSparkline, useDailyHistory } from './daily-history';
import { AppSelector } from './app-selector';
import { assetHref } from './assets';
import { Notice } from './workspace';

type RemoteList = { id: string; name: string; count: number | null; description: string | null };
type RemoteItem = { id: string; kind: string | null; symbol: string | null };
type LocalList = { id: string; name: string; symbols: string[]; editedAt: string };
type Load<T> = { data?: T; error?: string };
const ticker = /^[A-Z0-9][A-Z0-9./_$^-]{0,31}$/;

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api/watchlists/' + path, { cache: 'no-store', ...options });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw Error(body?.error ?? 'Watchlists could not be loaded.');
  return body;
}

function useWatchlistData<T>(path: string | null, revision = 0): Load<T> {
  const [result, setResult] = useState<{ path: string; revision: number; value: Load<T> }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal })
      .then(data => setResult({ path, revision, value: { data } }))
      .catch(error => {
        if (!controller.signal.aborted) setResult({ path, revision, value: { error: error.message } });
      });
    return () => controller.abort();
  }, [path, revision]);
  return result && result.path === path && result.revision === revision ? result.value : {};
}

export default function Watchlists() {
  const [source, setSource] = useState<'robinhood' | 'local'>('robinhood');
  return <>
    <header className="page-header"><div><h1>Watchlists</h1><p>Follow assets and open their research workspace.</p></div><a className="position-back" href="/analysis/earnings?source=watched">Upcoming earnings <ArrowUpRight size={14} aria-hidden /></a></header>
    <div className="analysis-tabs asset-tabs" aria-label="Watchlist source">
      <button type="button" aria-pressed={source === 'robinhood'} onClick={() => setSource('robinhood')}>Robinhood</button>
      <button type="button" aria-pressed={source === 'local'} onClick={() => setSource('local')}>My lists</button>
    </div>
    {source === 'robinhood' ? <RobinhoodLists /> : <LocalLists />}
  </>;
}

function RobinhoodLists() {
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState('');
  const { data, error } = useWatchlistData<{ lists: RemoteList[] }>('robinhood', revision);
  const active = data?.lists.find(list => list.id === selected) ?? data?.lists.find(list => list.count !== 0) ?? data?.lists[0];
  const items = useWatchlistData<{ items: RemoteItem[] }>(
    active && active.count !== 0 ? 'robinhood?id=' + encodeURIComponent(active.id) : null, revision,
  );
  return <section className="report-card watchlist-panel">
    <div className="watchlist-heading">
      <div><h2>Robinhood lists</h2><p>Synced from Robinhood · Read-only</p></div>
      <Button label="Refresh lists" icon={<RefreshCw size={15} />} onClick={() => setRevision(value => value + 1)} />
    </div>
    {error && <Notice>{error}</Notice>}
    {!data && !error && <LoadingPane label="Loading Robinhood lists…" rows={4} />}
    {data?.lists.length === 0 && <p>No Robinhood watchlists found.</p>}
    {active && <>
      <AppSelector label="Robinhood list" value={active.id} icon={<ListChecks size={16} />} width="min(300px, 100%)"
        options={data!.lists.map(list => ({ value: list.id, label: list.name,
          description: list.count == null ? undefined : `${list.count} items` }))} onChange={setSelected} />
      {active.description && <p>{active.description}</p>}
      {items.error && <Notice>{items.error} Select another list or refresh to try again.</Notice>}
      {active.count === 0 ? <p>This list is empty.</p> : items.data
        ? <Tickers items={items.data.items} />
        : !items.error && <LoadingPane label="Loading list items…" rows={4} />}
    </>}
  </section>;
}

function researchSymbol(item: RemoteItem) {
  return item.symbol && ticker.test(item.symbol) && ['instrument', 'equity', 'stock'].includes(item.kind ?? '') ? item.symbol : null;
}

function Tickers({ items }: { items: RemoteItem[] }) {
  const history = useDailyHistory(items.flatMap(item => researchSymbol(item) ?? []));
  if (!items.length) return <p>This list is empty.</p>;
  return <><p className="asset-source">30-day closing trend · Stocks and ETFs</p><ul className="asset-links watchlist-items">{items.map((item, index) => {
    const research = researchSymbol(item);
    return <li key={`${item.kind}:${item.id}:${index}`}>
      {research ? <a href={assetHref({ kind: 'equity', symbol: item.symbol! }) + '?view=research'}>
        {item.symbol} <ArrowUpRight size={14} aria-hidden />
      </a> : <strong>{item.symbol || 'Symbol unavailable'}</strong>}
      <span>{research ? <PriceSparkline points={history?.data[research]} loading={!history} /> : item.kind?.replaceAll('_', ' ') || 'Asset'}</span>
    </li>;
  })}</ul></>;
}

function LocalLists() {
  const [revision, setRevision] = useState(0);
  const { data, error } = useWatchlistData<{ lists: LocalList[] }>('local', revision);
  const [selected, setSelected] = useState('');
  const [editor, setEditor] = useState<{ list?: LocalList } | null>(null);
  const active = data?.lists.find(list => list.id === selected) ?? data?.lists[0];
  return <section className="report-card watchlist-panel">
    <div className="watchlist-heading">
      <div><h2>My lists</h2><p>Saved in this app.</p></div>
      {!editor && <Button label="New list" variant="primary" icon={<Plus size={16} />} onClick={() => setEditor({})} />}
    </div>
    {error && <Notice>{error}</Notice>}
    {editor ? <ListEditor list={editor.list} onCancel={() => setEditor(null)} onSaved={list => {
      setSelected(list.id);
      setEditor(null);
      setRevision(value => value + 1);
    }} /> : active ? <>
      <div className="watchlist-controls">
        <AppSelector label="My list" value={active.id} width="min(300px, 100%)" icon={<ListChecks size={16} />}
          options={data!.lists.map(list => ({ value: list.id, label: list.name }))} onChange={setSelected} />
        <Button label="Edit list" onClick={() => setEditor({ list: active })} />
      </div>
      <Tickers items={active.symbols.map(symbol => ({ id: symbol, symbol, kind: 'equity' }))} />
    </> : data ? <p>Create a list to start tracking tickers.</p>
      : !error && <LoadingPane label="Loading your lists…" rows={4} />}
  </section>;
}

function ListEditor({ list, onCancel, onSaved }: {
  list?: LocalList; onCancel: () => void; onSaved: (list: LocalList) => void;
}) {
  const [name, setName] = useState(list?.name ?? '');
  const [text, setText] = useState(list?.symbols.join(', ') ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  return <form className="watchlist-editor" onSubmit={async event => {
    event.preventDefault();
    const symbols = [...new Set(text.trim().toUpperCase().split(/[\s,]+/).filter(Boolean))];
    if (!name.trim() || symbols.length > 200 || symbols.some(symbol => !ticker.test(symbol))) {
      setError('Enter a name and up to 200 valid stock or ETF tickers.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      onSaved(await request<LocalList>('local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Investing-Analysis': '1' },
        body: JSON.stringify({ id: list?.id, editedAt: list?.editedAt, name, symbols }),
      }));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save this list.');
      setSaving(false);
    }
  }}>
    {error && <Notice>{error}</Notice>}
    <label className="market-prompt">List name<input required maxLength={80} value={name} disabled={saving} onChange={event => setName(event.target.value)} /></label>
    <label className="market-prompt">Stock and ETF tickers
      <textarea rows={3} maxLength={8000} placeholder="HNST, VTI, BRK.B" value={text} disabled={saving}
        onChange={event => setText(event.target.value)} />
    </label>
    <p>Separate tickers with commas, spaces, or new lines.</p>
    <div className="watchlist-controls">
      <Button label="Cancel" isDisabled={saving} onClick={onCancel} />
      <Button label="Save list" type="submit" variant="primary" isLoading={saving} isDisabled={saving} />
    </div>
  </form>;
}
