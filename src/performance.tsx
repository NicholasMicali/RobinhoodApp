import { LoadingPane } from './loading-pane';
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { AppSelector } from './app-selector';
import { CalendarDays, ChartNoAxesColumnIncreasing } from 'lucide-react';
import { formatQuantity } from './holding-data';
import { accountLabel, formatMoney, formatGain, type AccountIdentity, typeLabel, updatedLabel, useAccountSnapshot } from './portfolio';
import { AccountHeader, ALL_ACCOUNTS, connectionErrors, Freshness, Notice } from './workspace';

type Trade = {
  id: number; timestamp: string; symbol: string; side: string | null;
  quantity: string | null; price: string | null; gain: string;
};
type PerformanceAccount = AccountIdentity & { performance: { realized: string; trades: Trade[] | null } | null };
type Equity = { symbol: string; marketValue: string | null; costBasis: string | null; gain: string | null };
type UnrealizedAccount = AccountIdentity & { equities: Equity[] | null };

const ranges = [
  { value: 'week', label: 'Last week' },
  { value: 'month', label: 'Last month' },
  { value: '3month', label: 'Last 3 months' },
  { value: 'ytd', label: 'Year to date' },
  { value: 'year', label: 'Last year' },
];
const tradeTime = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
});
const pageSize = 15;

function sumMoney(values: (string | number)[]) {
  return values.reduce<number>((sum, value) => sum + Number(value), 0);
}

function Gain({ value }: { value: string | number | null }) {
  if (value === null) return <span>—</span>;
  const gain = Number(value);
  return <span className={gain < 0 ? 'gain-negative' : gain > 0 ? 'gain-positive' : undefined}>{formatGain(gain)}</span>;
}

export default function Performance() {
  const [span, setSpan] = useState('3month');
  const [selection, select] = useState(ALL_ACCOUNTS);
  const [checkEquities, setCheckEquities] = useState(false);

  return (
    <>
      <RealizedReport key={span} span={span} onSpan={setSpan} selection={selection} select={select} />
      <section className="accounts-panel performance-unrealized" aria-labelledby="unrealized-heading">
        <div className="panel-heading">
          <div><h2 id="unrealized-heading">Unrealized equity P&amp;L</h2><p>Current equity quotes and reconciled open tax lots.</p></div>
          {!checkEquities && <Button label="Check open positions" size="lg" onClick={() => setCheckEquities(true)} />}
        </div>
        {checkEquities && <UnrealizedReport selection={selection} />}
      </section>
    </>
  );
}

function RealizedReport({ span, onSpan, selection, select }: {
  span: string; onSpan: (span: string) => void; selection: string; select: (id: string) => void;
}) {
  const { snapshot, pending, networkError, refresh } = useAccountSnapshot<PerformanceAccount>(`/api/performance?span=${span}`);
  const [page, setPage] = useState(1);
  const accounts = snapshot?.accounts ?? [];
  const selected = accounts.find(account => account.id === selection);
  const visible = selected ? [selected] : accounts;
  const range = ranges.find(range => range.value === span)?.label;
  const prior = networkError || visible.some(account => account.stale);
  const complete = visible.length > 0 && visible.every(account => account.performance && (selected || !account.stale));
  const total = complete ? sumMoney(visible.flatMap(account => account.performance?.realized ?? [])) : null;
  const updated = visible.flatMap(account => account.updatedAt ? [account.updatedAt] : []).sort()[0] ?? null;
  const loading = pending && !snapshot && !networkError;
  const tradesComplete = visible.length > 0 && visible.every(account => account.performance?.trades != null);
  const trades = visible.flatMap(account => (account.performance?.trades ?? []).map(trade => ({
    ...trade, accountId: account.id, account: accountLabel(account, accounts.indexOf(account)),
  }))).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
    || a.account.localeCompare(b.account) || a.id - b.id);
  const tradeTotal = sumMoney(trades.map(trade => trade.gain));
  const summaryMismatch = total !== null && tradesComplete && !prior && Math.abs(tradeTotal - total) > .011;
  const maxPage = Math.max(1, Math.ceil(trades.length / pageSize));
  const activePage = Math.min(page, maxPage);
  const start = (activePage - 1) * pageSize;
  const message = networkError ? 'The local connection dropped. Available values are from the last successful refresh.'
    : snapshot?.error ? connectionErrors[snapshot.error]
    : prior ? 'Some account data could not be refreshed. Available values may be from a previous refresh.'
    : null;
  const accountScope = selected ? accountLabel(selected, accounts.indexOf(selected))
    : accounts.length ? `Across ${accounts.length} Robinhood accounts` : 'All accounts';

  return (
    <>
      <AccountHeader title="Performance" description="Realized gains and losses across your Robinhood accounts."
        accounts={accounts} selected={selected?.id} onSelect={id => { select(id); setPage(1); }} pending={pending} refresh={refresh}
        extra={<AppSelector label="P&L date range" hideLabel icon={<CalendarDays size={15} aria-hidden />} options={ranges} value={span} onChange={onSpan} width={170} />} />
      <Freshness pending={pending} loading={loading} warning={prior || Boolean(snapshot?.error)} updatedAt={updated} />
      {message && <Notice>{message}</Notice>}
      <div className="performance-summary">
        <section className="holdings-scope" aria-labelledby="realized-heading">
          <div className="hero-decoration" aria-hidden="true"><i /><i /><i /></div>
          <div className="hero-inner">
            <div className="hero-icon"><ChartNoAxesColumnIncreasing size={20} /></div>
            <h2 id="realized-heading">Realized P&amp;L</h2>
            <div className="performance-value">{total === null ? '—' : formatGain(total)}</div>
            <span className="holdings-scope-label">{range} · {accountScope}</span>
            <a className="unrealized-jump" href="#unrealized-heading">View unrealized equity P&amp;L</a>
          </div>
        </section>
        <AccountBreakdown accounts={accounts} selected={selected?.id} />
      </div>
      <section className="accounts-panel" aria-labelledby="realized-trades">
        <div className="panel-heading">
          <div><h2 id="realized-trades">Realized trades</h2><p>{range} · Newest first</p></div>
        </div>
        {!tradesComplete && !loading && !snapshot?.error && <p className="performance-note">Trade details are unavailable for some accounts.</p>}
        {summaryMismatch && <p className="performance-note">Listed trades sum to {formatGain(tradeTotal)}. The headline uses Robinhood’s realized P&amp;L summary.</p>}
        {trades.length ? (
          <>
            <div className="table-scroll" role="region" aria-label="Realized trades table" tabIndex={0}>
              <table className="performance-table">
                <thead><tr><th scope="col">Trade</th><th scope="col">Account</th><th scope="col">Quantity</th><th scope="col">Price</th><th scope="col">Realized P&amp;L</th></tr></thead>
                <tbody>
                  {trades.slice(start, start + pageSize).map(trade => (
                    <tr key={`${trade.accountId}:${trade.id}`}>
                      <th scope="row">
                        <div className="performance-row-label">
                          <span className="account-name">{trade.symbol}</span>
                          <small>{typeLabel(trade.side) || 'Trade'} · <time dateTime={trade.timestamp}>{tradeTime.format(new Date(trade.timestamp))}</time></small>
                        </div>
                      </th>
                      <td>{trade.account}</td>
                      <td>{trade.quantity === null ? '—' : formatQuantity(Number(trade.quantity))}</td>
                      <td>{formatMoney(trade.price)}</td>
                      <td className="primary-number"><Gain value={trade.gain} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="activity-pagination">
              <p role="status">{start + 1}–{Math.min(start + pageSize, trades.length)} of {trades.length} {trades.length === 1 ? 'trade' : 'trades'}</p>
              {maxPage > 1 && <div>
                <Button label="Previous" isDisabled={activePage === 1} onClick={() => setPage(activePage - 1)} />
                <Button label="Next" isDisabled={activePage === maxPage} onClick={() => setPage(activePage + 1)} />
              </div>}
            </div>
          </>
        ) : loading ? <LoadingPane label="Loading realized trades…" /> : <p className="empty">{tradesComplete ? 'No realized trades in this period.' : 'Trade history is unavailable.'}</p>}
      </section>
    </>
  );
}

function AccountBreakdown({ accounts, selected }: { accounts: PerformanceAccount[]; selected?: string }) {
  const max = Math.max(0, ...accounts.map(account => Math.abs(Number(account.performance?.realized ?? 0))));
  return (
    <section className="allocation-panel performance-breakdown" aria-labelledby="performance-accounts">
      <div className="allocation-heading"><h2 id="performance-accounts">Realized P&amp;L by account</h2></div>
      {accounts.length ? (
        <ul className="performance-bars">
          {accounts.map((account, index) => {
            const value = account.performance?.realized ?? null;
            const numeric = Number(value);
            const width = max ? Math.abs(numeric) / max * 50 : 0;
            return (
              <li key={account.id} className={selected === account.id ? 'selected-performance-account' : undefined}>
                <span className="performance-account-name">{accountLabel(account, index)}{account.stale && <small>Previous data</small>}</span>
                <div className="performance-bar-track" aria-hidden="true">
                  <span className={numeric < 0 ? 'bar-loss' : 'bar-profit'}
                    style={{ left: `${numeric < 0 ? 50 - width : 50}%`, width: `${width}%` }} />
                </div>
                <strong><Gain value={value} /></strong>
              </li>
            );
          })}
        </ul>
      ) : <p className="performance-note">Account totals appear after the first successful refresh.</p>}
    </section>
  );
}

function UnrealizedReport({ selection }: { selection: string }) {
  const { snapshot, pending, networkError, refresh } = useAccountSnapshot<UnrealizedAccount>('/api/unrealized', false);
  const accounts = snapshot?.accounts ?? [];
  const selected = accounts.find(account => account.id === selection);
  const visible = selected ? [selected] : accounts;
  const complete = visible.length > 0 && visible.every(account => account.equities !== null && !account.stale) && !networkError;
  const rows = visible.flatMap(account => (account.equities ?? []).map(row => ({
    ...row, account: accountLabel(account, accounts.indexOf(account)), accountId: account.id,
  })));
  const checked = rows.filter(row => row.gain !== null);
  const total = complete && checked.length > 0 ? sumMoney(checked.flatMap(row => row.gain ?? [])) : null;
  const updated = visible.flatMap(account => account.updatedAt ? [account.updatedAt] : []).sort()[0] ?? null;
  const scopeLabel = selected ? accountLabel(selected, accounts.indexOf(selected)) : 'All accounts';

  return (
    <div className="unrealized-content" aria-busy={pending}>
      {networkError ? <Notice>The local connection dropped. Try checking positions again.</Notice>
        : snapshot?.error ? <Notice>{connectionErrors[snapshot.error]}</Notice>
        : !pending && !complete ? <Notice>Some account positions are unavailable. A combined estimate would be incomplete.</Notice>
        : null}
      <div className="unrealized-toolbar">
        <div>
          <strong className="unrealized-value"><Gain value={total} /></strong>
          <p>{pending ? 'Matching open positions to Robinhood tax lots…'
            : rows.length ? `${checked.length} of ${rows.length} equity positions verified · ${scopeLabel}`
            : complete ? 'No open equity positions in this account scope.' : 'Equity estimate unavailable.'}</p>
          {updated && <p>Prices checked <time dateTime={updated}>{updatedLabel(updated)}</time></p>}
        </div>
        <Button label="Check again" isLoading={pending} onClick={refresh} />
      </div>
      {rows.length > 0 && (
        <details className="unrealized-details">
          <summary>View equity positions</summary>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Equity cost basis table">
            <table className="performance-table">
              <thead><tr><th scope="col">Symbol</th><th scope="col">Account</th><th scope="col">Verified basis</th><th scope="col">Market value</th><th scope="col">Est. P&amp;L</th></tr></thead>
              <tbody>{rows.map((row, index) => (
                <tr key={`${row.accountId}:${row.symbol}:${index}`}>
                  <th scope="row"><div className="performance-row-label">
                    {row.symbol}
                    {row.costBasis === null ? <small>Cost basis unverified</small> : row.marketValue === null && <small>Quote unavailable</small>}
                  </div></th><td>{row.account}</td>
                  <td>{formatMoney(row.costBasis)}</td><td>{formatMoney(row.marketValue)}</td>
                  <td className="primary-number"><Gain value={row.gain} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
