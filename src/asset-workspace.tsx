import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ArrowLeft, ArrowUpRight, RefreshCw } from 'lucide-react';
import { assetHref, type Asset } from './assets';
import CompanyNews from './company-news';
import { DailyPriceChart } from './daily-history';
import Position from './position';
import { formatMoney } from './portfolio';
import { Notice } from './workspace';

type SavedLink = { id: string; title: string; editedAt: string };
type Thesis = { thesis: string; strengthens: string; weakens: string; checkpoint: string; reviewDate: string | null; editedAt: string | null };
type WorkspaceData = { models: SavedLink[]; reports: SavedLink[]; thesis: Thesis };
type Earnings = { year: number; quarter: number; estimate: string | null; actual: string | null; date: string | null; verified: boolean };
type Research = {
  checkedAt: string;
  quote: { price: string; timestamp: string | null; previousClose: string | null } | null;
  fundamentals: { sector: string | null; industry: string | null; marketCap: string | null; trailingPE: string | null } | null;
  earnings: Earnings[] | null;
  priceChanges?: { through: string; periods: { label: string; from: string; percent: number }[] } | null;
  filings: { form: string; date: string; url: string }[] | null;
};
type Company = { data: Research | null; stale: boolean };
const headers = { 'Content-Type': 'application/json', 'X-Investing-Analysis': '1' };
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const dateTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

function dayLabel(value: string) {
  return new Date(value + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

async function request<T>(endpoint: string, params: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/assets/${endpoint}?${params}`, { cache: 'no-store', ...options });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw Error(body?.error ?? 'The asset workspace is unavailable.');
  return body;
}

function useAssetData<T>(endpoint: string, params: string, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    request<T>(endpoint, params, { signal: controller.signal }).then(setData)
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [endpoint, params, enabled]);
  return { data, setData, error, setError };
}

export default function AssetWorkspace({ asset }: { asset: Asset }) {
  const mode = new URLSearchParams(window.location.search).get('view');
  const view = mode === 'research' || mode === 'thesis' ? mode : 'position';
  const params = new URLSearchParams(asset).toString();
  const route = assetHref(asset);
  return <>
    <a className="position-back" href="/holdings"><ArrowLeft size={16} /> Holdings</a>
    <nav className="analysis-tabs asset-tabs" aria-label="Asset sections">
      <a href={route} aria-current={view === 'position' ? 'page' : undefined}>Position</a>
      <a href={route + '?view=research'} aria-current={view === 'research' ? 'page' : undefined}>Research</a>
      <a href={route + '?view=thesis'} aria-current={view === 'thesis' ? 'page' : undefined}>Thesis</a>
    </nav>
    {view === 'position' ? <Position asset={asset} /> : view === 'research'
      ? <ResearchView asset={asset} params={params} /> : <ThesisView asset={asset} params={params} />}
  </>;
}

function ResearchView({ asset, params }: { asset: Asset; params: string }) {
  const equity = asset.kind === 'equity';
  const local = useAssetData<WorkspaceData>('workspace', params);
  const company = useAssetData<Company>('research', params, equity);
  const [refreshing, setRefreshing] = useState(false);
  const data = company.data?.data;
  const quote = data?.quote;
  const stamp = quote?.timestamp ? new Date(quote.timestamp) : null;
  const quoteTime = stamp && Number.isFinite(stamp.getTime()) ? dateTime.format(stamp) : null;
  const earnings = data?.earnings?.filter(row => row.date && isoDate.test(row.date))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')) ?? [];
  const recent = earnings.filter(row => row.actual !== null).slice(0, 4);
  const today = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const next = [...earnings].reverse().find(row => row.actual === null && (row.date ?? '') >= today);
  const pe = data?.fundamentals?.trailingPE;
  const saved = local.data;
  const busy = equity && !company.data && !company.error;

  return <>
    <header className="page-header"><div><h1>{asset.symbol}</h1><p>Research and saved work</p></div>
      {equity && <Button label="Refresh research" icon={<RefreshCw size={15} />} isLoading={refreshing || busy} onClick={async () => {
        setRefreshing(true);
        company.setError('');
        try { company.setData(await request<Company>('research', params, { method: 'POST', headers })); }
        catch (error) { company.setError(error instanceof Error ? error.message : 'Research refresh failed.'); }
        finally { setRefreshing(false); }
      }} />}
    </header>
    {company.error && <Notice>{company.error}</Notice>}
    {company.data?.stale && <Notice>{data ? 'Company data could not be refreshed. Previous readings are shown.' : 'Robinhood company data is unavailable.'}</Notice>}
    {equity && <>
      <div className="asset-research-metrics">
        <div className="position-metric"><h2>Regular-session quote</h2><strong>{formatMoney(quote?.price)}</strong>
          {quoteTime && <small>Quote time · {quoteTime}</small>}</div>
        <div className="position-metric"><h2>Trailing P/E</h2><strong>{pe == null || Number(pe) <= 0 ? '—' : `${Number(pe).toFixed(2)}×`}</strong>
          <small>Robinhood fundamentals</small></div>
        <div className="position-metric"><h2>Next earnings</h2><strong>{next?.date ? dayLabel(next.date) : '—'}</strong>
          <small>{next ? next.verified ? 'Date verified by provider' : 'Estimated date' : 'No upcoming date supplied'}</small></div>
      </div>
      <DailyPriceChart key={asset.symbol} symbol={asset.symbol} />
      <PriceChanges changes={data?.priceChanges} busy={busy} />
      <div className="asset-research-grid">
        <section className="report-card">
          <h2>Recent earnings</h2>
          {recent.length ? <table className="report-table">
            <thead><tr><th scope="col">Period</th><th scope="col">Reported</th><th scope="col">EPS actual</th><th scope="col">Estimate</th></tr></thead>
            <tbody>{recent.map(row => <tr key={`${row.year}-${row.quarter}`}>
              <td>Q{row.quarter} {row.year}</td><td>{dayLabel(row.date!)}</td><td>{formatMoney(row.actual)}</td><td>{formatMoney(row.estimate)}</td>
            </tr>)}</tbody>
          </table> : <p>{busy ? 'Loading earnings…' : 'Earnings data is unavailable.'}</p>}
          {recent.length > 0 && <p className="asset-source">EPS as supplied by Robinhood. Check the filing for the reporting basis.</p>}
        </section>
        <section className="report-card"><h2>Recent SEC filings</h2>
          {data?.filings?.length ? <ul className="asset-links">{data.filings.map(filing => <li key={filing.url}>
            <a href={filing.url} target="_blank" rel="noreferrer">{filing.form}<ArrowUpRight size={13} aria-hidden /></a><span>{isoDate.test(filing.date) ? dayLabel(filing.date) : filing.date}</span>
          </li>)}</ul> : <p>{busy ? 'Loading filings…' : 'No recent filings available.'}</p>}
        </section>
      </div>
      {data?.checkedAt && <p className="asset-source">Company data from Robinhood · Checked {dateTime.format(new Date(data.checkedAt))}</p>}
      <CompanyNews key={asset.symbol} symbol={asset.symbol} />
    </>}
    {local.error && <Notice>{local.error}</Notice>}
    <div className="asset-research-grid">
      <SavedWork title="Valuation models" items={saved?.models} path="/analysis/"
        action={equity ? <a href={'/analysis/new/valuation?symbol=' + encodeURIComponent(asset.symbol)}>New valuation <ArrowUpRight size={13} aria-hidden /></a> : undefined} />
      <SavedWork title="Research reports" items={saved?.reports} path="/reports/" />
    </div>
  </>;
}

const returnPeriods = ['1D', '1W', '1M', '3M', 'YTD', '1Y'];
const formatChange = new Intl.NumberFormat('en-US', {
  style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero',
});

function PriceChanges({ changes, busy }: { changes: Research['priceChanges']; busy: boolean }) {
  return <section className="report-card price-changes">
    <h2>Price change</h2>
    {changes?.periods.length ? <>
      <dl className="price-change-grid">{returnPeriods.map(label => {
        const period = changes.periods.find(row => row.label === label);
        return <div key={label}>
          <dt>{label}</dt>
          <dd className={period && period.percent > 0 ? 'gain-positive' : period && period.percent < 0 ? 'gain-negative' : undefined}>
            {period ? formatChange.format(period.percent / 100) : '—'}
          </dd>
          {period && <small>From {dayLabel(period.from)}</small>}
        </div>;
      })}</dl>
      <p className="asset-source">Through {dayLabel(changes.through)} · Split-adjusted regular-session closes from Robinhood · Excludes dividends</p>
    </> : <p>{busy ? 'Loading historical prices…' : 'Historical price changes are unavailable.'}</p>}
  </section>;
}

function SavedWork({ title, items, path, action }: { title: string; items?: SavedLink[]; path: string; action?: React.ReactNode }) {
  return <section className="report-card">
    <div className="asset-panel-heading"><h2>{title}</h2>{action}</div>
    {items?.length ? <ul className="asset-links">{items.map(item => <li key={item.id}>
      <a href={path + item.id}>{item.title}</a><span>{dateTime.format(new Date(item.editedAt))}</span>
    </li>)}</ul> : <p>{items ? 'Nothing saved for this asset yet.' : 'Loading saved work…'}</p>}
  </section>;
}

function ThesisView({ asset, params }: { asset: Asset; params: string }) {
  const local = useAssetData<WorkspaceData>('workspace', params);
  return <><header className="page-header"><div><h1>{asset.symbol}</h1><p>Investment thesis and review checkpoints</p></div></header>
    {local.error ? <Notice>{local.error}</Notice> : local.data ? <ThesisEditor initial={local.data.thesis} params={params} /> : <p role="status">Loading thesis…</p>}
  </>;
}

function ThesisEditor({ initial, params }: { initial: Thesis; params: string }) {
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const fields = [
    ['thesis', 'Thesis', 'What do you believe about this company?', 4000],
    ['strengthens', 'What would strengthen it?', 'What evidence would increase your conviction?', 2500],
    ['weakens', 'What would weaken it?', 'What evidence would make you revisit the thesis?', 2500],
    ['checkpoint', 'Next checkpoint', 'What will you check at the next review?', 2500],
  ] as const;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  return <section className="report-card asset-thesis">
    {error && <Notice>{error}</Notice>}
    {fields.map(([key, label, placeholder, maxLength]) => <label className="market-prompt" key={key}>{label}
      <textarea aria-label={label} rows={3} maxLength={maxLength} placeholder={placeholder} value={draft[key]} onChange={event => {
        setDraft({ ...draft, [key]: event.target.value }); setFeedback('');
      }} />
    </label>)}
    <div className="asset-thesis-footer">
      <label className="market-prompt">Review date<input type="date" aria-label="Review date" value={draft.reviewDate ?? ''} onChange={event => {
        setDraft({ ...draft, reviewDate: event.target.value || null }); setFeedback('');
      }} /></label>
      <Button label="Save thesis" variant="primary" isLoading={pending} isDisabled={!dirty || pending} onClick={async () => {
        setPending(true); setError(''); setFeedback('');
        try {
          const next = await request<Thesis>('thesis', params, { method: 'PUT', headers, body: JSON.stringify({ thesis: draft, editedAt: saved.editedAt }) });
          setSaved(next);
          setDraft(current => current === draft ? next : current);
          setFeedback('Thesis saved.');
        } catch (error) { setError(error instanceof Error ? error.message : 'The thesis could not be saved.'); }
        finally { setPending(false); }
      }} />
    </div>
    <p className="asset-source" role="status">{feedback || (dirty ? 'Unsaved changes' : saved.editedAt ? `Edited ${dateTime.format(new Date(saved.editedAt))}` : '')}</p>
  </section>;
}
