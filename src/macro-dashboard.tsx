import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fredSeriesUrl, macroMetrics } from '../shared/macro-schema.mjs';
import { AppSelector } from './app-selector';
import { Notice } from './workspace';

type Metric = keyof typeof macroMetrics;
type Observation = { date: string; value: number };
type Feed<T> = { data: T | null; fetchedAt: string | null; stale: boolean };
type Release = { title: string; date: string; time: string };
type Macro = { configured: boolean; series: Partial<Record<Metric, Feed<Observation[]>>>; calendar: Feed<Release[]> };
const sections = [
  { title: 'Inflation', ids: ['CPIAUCSL', 'PCEPILFE'] },
  { title: 'Labor market', ids: ['UNRATE', 'PAYEMS', 'ICSA'] },
  { title: 'Rates and financial conditions', ids: ['DFII10', 'BAMLH0A0HYM2', 'NFCI'] },
] as const satisfies readonly { title: string; ids: readonly Metric[] }[];
const day = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' });
const axisDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: '2-digit', month: 'short' });
const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export default function MacroDashboard() {
  const [data, setData] = useState<Macro>();
  const [revision, setRevision] = useState(0);
  const [months, setMonths] = useState('12');
  const [pending, setPending] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setPending(true);
    setError(false);
    fetch('/api/market/macro', {
      signal: controller.signal,
      ...(revision ? { method: 'POST', headers: { 'X-Investing-Refresh': '1' } } : {}),
    }).then(async response => {
      if (!response.ok) throw Error('Macro data unavailable');
      const result: Macro = await response.json();
      if (!controller.signal.aborted) setData(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    }).finally(() => {
      if (!controller.signal.aborted) setPending(false);
    });
    return () => controller.abort();
  }, [revision]);

  return <>
    <header className="page-header"><div><h1>Macro</h1><p>Inflation, the labor market, and credit conditions.</p></div>
      <Button label="Refresh data" icon={<RefreshCw size={16} />} isLoading={pending} isDisabled={pending} onClick={() => setRevision(value => value + 1)} />
    </header>
    {error && <Notice>{data ? 'Refresh failed. Showing the previous reading.' : 'Macro data could not be loaded.'}</Notice>}
    {!data && pending && <p role="status">Loading macro feeds…</p>}
    {data?.configured === false && <div className="macro-setup">
      <Notice>FRED charts need a server key. Set <code>FRED_API_KEY</code> in <code>.env.local</code> and restart the app.</Notice>
      <a href="https://fred.stlouisfed.org/docs/api/api_key.html" target="_blank" rel="noreferrer">Get a FRED API key <ArrowUpRight size={13} aria-hidden /></a>
    </div>}
    {data?.configured && <>
      <div className="macro-toolbar"><AppSelector label="Macro chart range" value={months} width={170} onChange={setMonths}
        options={[{ value: '6', label: '6 months' }, { value: '12', label: '1 year' }, { value: '24', label: '2 years' }]} /></div>
      {sections.map(({ title, ids }) => <section className="macro-group" key={title} aria-label={title}>
        <h2>{title}</h2>
        <div className="macro-grid">{ids.map(id => <MacroCard key={id} id={id} feed={data.series[id]} months={Number(months)} />)}</div>
      </section>)}
    </>}
    <section className="report-card macro-calendar" aria-labelledby="macro-releases">
      <h2 id="macro-releases">Upcoming releases</h2>
      <p>CPI and Employment Situation · Next 60 days · Eastern time</p>
      {data?.calendar.stale && <Notice>{data.calendar.data ? 'Showing the last available BLS schedule.' : 'The BLS release calendar is unavailable.'}</Notice>}
      {data?.calendar.data?.length ? <ul className="asset-links">{data.calendar.data.map(release => <li key={release.title + release.date}>
        <strong>{release.title}</strong>
        <time dateTime={release.date}>{day.format(new Date(release.date))} · {release.time} ET</time>
      </li>)}</ul> : data?.calendar.data && <p>No matching releases published for this window.</p>}
      <a href="https://www.bls.gov/schedule/" target="_blank" rel="noreferrer">BLS release schedule <ArrowUpRight size={13} aria-hidden /></a>
    </section>
  </>;
}

function MacroCard({ id, feed, months }: { id: Metric; feed?: Feed<Observation[]>; months: number }) {
  const meta = macroMetrics[id];
  const latest = feed?.data?.at(-1);
  const start = latest ? new Date(latest.date) : new Date();
  start.setUTCMonth(start.getUTCMonth() - months, 1);
  const points = (feed?.data ?? []).filter(point => Date.parse(point.date) >= start.getTime())
    .map(point => ({ ...point, timestamp: Date.parse(point.date) }));
  const unit = meta.unit === '%' ? '%' : meta.unit === 'index' ? '' : ' ' + meta.unit;
  const display = (value: number) => format.format(value) + unit;
  return <section className="report-card macro-card" aria-label={meta.title}>
    <h2>{meta.title}</h2><p>{meta.detail}</p>
    {latest ? <>
      <strong className="macro-reading">{display(latest.value)}</strong>
      <span className="asset-source">Observation {day.format(new Date(latest.date))}{feed?.stale && ' · Cached'}</span>
      <div className="macro-chart">
        <ResponsiveContainer width="100%" height={185}>
          <LineChart data={points} margin={{ top: 10, right: 18, bottom: 0, left: 2 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="timestamp" type="number" domain={['dataMin', 'dataMax']} tickCount={5} minTickGap={14}
              tick={{ fontSize: 11 }} tickFormatter={value => axisDate.format(value)} />
            <YAxis tick={{ fontSize: 11 }} width={66} domain={['auto', 'auto']} tickFormatter={display} />
            <Tooltip labelFormatter={value => day.format(Number(value))} formatter={value => [display(Number(value)), meta.title]} />
            <Line dataKey="value" stroke="var(--chart-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </> : <p>FRED observations unavailable.</p>}
    <a className="asset-source" href={fredSeriesUrl(id)} target="_blank" rel="noreferrer">{meta.source} via FRED <ArrowUpRight size={12} aria-hidden /></a>
  </section>;
}
