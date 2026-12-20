import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ArrowUpRight, CalendarDays, RefreshCw } from 'lucide-react';
import { assetHref } from './assets';
import type { HoldingsAccount } from './holding-data';
import { formatMoney, useAccountSnapshot } from './portfolio';
import { Notice } from './workspace';

type Event = { symbol: string; date: string; year: number; quarter: number; confirmed: boolean; timing: string | null; estimate: string | null };
type Calendar = { events: Event[]; start: string; end: string; checkedAt: string };
type Sources = { watched: Set<string>; failed: number };
type Filter = 'all' | 'held' | 'watched';
const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const eventDate = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

async function request<T>(path: string, signal: AbortSignal, refresh = false): Promise<T> {
  const response = await fetch(path, { signal, cache: 'no-store', ...(refresh ? {
    method: 'POST', headers: { 'X-Investing-Refresh': '1' },
  } : {}) });
  if (!response.ok) throw Error('Data unavailable');
  return await response.json() as T;
}

async function watchlistSymbols(signal: AbortSignal): Promise<Sources> {
  const paths = '/api/watchlists/';
  const [local, remote] = await Promise.allSettled([
    request<{ lists: { symbols: string[] }[] }>(paths + 'local', signal),
    request<{ lists: { id: string; count: number | null }[] }>(paths + 'robinhood', signal),
  ]);
  const watched = new Set(local.status === 'fulfilled' ? local.value.lists.flatMap(list => list.symbols) : []);
  let failed = Number(local.status === 'rejected') + Number(remote.status === 'rejected');
  if (remote.status === 'fulfilled') {
    const lists = await Promise.allSettled(remote.value.lists.filter(list => list.count !== 0).map(list =>
      request<{ items: { symbol: string | null; kind: string | null }[] }>(paths + 'robinhood?id=' + encodeURIComponent(list.id), signal)));
    for (const list of lists) {
      if (list.status === 'rejected') failed++;
      else for (const item of list.value.items) {
        if (item.symbol && ['instrument', 'equity', 'stock'].includes(item.kind ?? '')) watched.add(item.symbol);
      }
    }
  }
  return { watched, failed };
}

function timingLabel(timing: string | null) {
  if (timing === 'am') return 'Before market open';
  if (timing === 'pm') return 'After market close';
  return 'Time TBD';
}

export default function EarningsCalendar() {
  const holdings = useAccountSnapshot<HoldingsAccount>('/api/holdings');
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState<Filter>(() => {
    const source = new URLSearchParams(window.location.search).get('source');
    return source === 'held' || source === 'watched' ? source : 'all';
  });
  const [calendar, setCalendar] = useState<Calendar>();
  const [sources, setSources] = useState<Sources>();
  const [calendarError, setCalendarError] = useState(false);
  const [pending, setPending] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setPending(true);
    setCalendarError(false);
    void Promise.allSettled([
      request<Calendar>('/api/market/earnings', signal, revision > 0),
      watchlistSymbols(signal),
    ]).then(([earnings, watchlists]) => {
      if (signal.aborted) return;
      if (earnings.status === 'fulfilled') setCalendar(earnings.value);
      else setCalendarError(true);
      setSources(watchlists.status === 'fulfilled' ? watchlists.value : { watched: new Set(), failed: 1 });
      setPending(false);
    });
    return () => controller.abort();
  }, [revision]);

  const accounts = holdings.snapshot?.accounts ?? [];
  const held = new Set(accounts.flatMap(account => (account.positions ?? []).filter(position => position.kind === 'equity').map(position => position.symbol)));
  const allowed = filter === 'held' ? held : filter === 'watched' ? sources?.watched : new Set([...held, ...(sources?.watched ?? [])]);
  const rows = (calendar?.events ?? []).filter(event => allowed?.has(event.symbol))
    .sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol));
  const busy = pending || (holdings.pending && !holdings.snapshot);
  const holdingsIncomplete = holdings.networkError || holdings.snapshot?.error || accounts.some(account => account.stale || account.positions === null);

  return <>
    <header className="page-header"><div><h1>Earnings calendar</h1><p>Upcoming reports for stocks you hold or follow.</p></div>
      <Button label="Refresh" icon={<RefreshCw size={16} />} isLoading={busy} onClick={() => {
        holdings.refresh();
        setRevision(value => value + 1);
      }} />
    </header>
    {(holdingsIncomplete || Boolean(sources?.failed)) && <Notice>Some holdings or watchlists could not be refreshed. The calendar may be incomplete.</Notice>}
    {calendarError && <Notice>{calendar ? 'The refresh failed. Showing the previous earnings calendar.' : 'The Robinhood earnings calendar is unavailable.'}</Notice>}
    <section className="report-card lab-panel" aria-labelledby="earnings-upcoming">
      <div className="lab-heading"><div><h2 id="earnings-upcoming"><CalendarDays size={17} aria-hidden /> Next 30 days</h2>
        {calendar && <p>{dateLabel.format(new Date(calendar.start))} – {dateLabel.format(new Date(calendar.end))} · US market dates</p>}</div>
        <div className="explorer-tabs" role="group" aria-label="Earnings source">
          {([{ key: 'all', label: 'All' }, { key: 'held', label: 'Holdings' }, { key: 'watched', label: 'Watchlists' }] as const)
            .map(({ key, label }) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
      </div>
      {busy && <p role="status">Checking upcoming earnings…</p>}
      {rows.length > 0 ? <div className="table-scroll" role="region" tabIndex={0} aria-label="Upcoming earnings">
        <table className="lab-table earnings-calendar-table">
          <thead><tr>{['Company', 'Report date', 'Date status', 'EPS estimate', 'Source'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={`${row.symbol}:${row.date}:${row.year}:${row.quarter}`}>
            <th scope="row"><a href={assetHref({ symbol: row.symbol, kind: 'equity' }) + '?view=research'}>{row.symbol} <ArrowUpRight size={13} aria-hidden /></a>
              {row.year && row.quarter && <small>Q{row.quarter} FY{row.year}</small>}</th>
            <td><time dateTime={row.date}>{eventDate.format(new Date(row.date))}</time><small>{timingLabel(row.timing)}</small></td>
            <td><span className={row.confirmed ? 'earnings-confirmed' : 'earnings-estimated'}>{row.confirmed ? 'Confirmed' : 'Estimated'}</span></td>
            <td>{formatMoney(row.estimate)}</td>
            <td>{held.has(row.symbol) ? sources?.watched.has(row.symbol) ? 'Held & watched' : 'Held' : 'Watched'}</td>
          </tr>)}</tbody>
        </table>
      </div> : calendar && !busy && <p>No matching reports in this window.</p>}
      {calendar && <p className="asset-source">Robinhood earnings calendar · Checked {new Date(calendar.checkedAt).toLocaleString()}. Estimated dates and times may change.</p>}
    </section>
  </>;
}
