import { LoadingPane } from './loading-pane';
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { AppSelector } from './app-selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { CalendarDays, ArrowDownLeft, ArrowUpRight, Check, Clock3, List, Search, X } from 'lucide-react';
import { formatQuantity } from './holding-data';
import { type Order, orderStatus, statusLabel } from './order-data';
import { accountLabel, formatMoney, type AccountIdentity, typeLabel, useAccountSnapshot } from './portfolio';
import { AccountHeader, ALL_ACCOUNTS, connectionErrors, Freshness, Notice } from './workspace';

type ActivityAccount = AccountIdentity & { orders: Order[] | null };
type ActivityOrder = Order & { account: string; stale: boolean };
type Filter = ReturnType<typeof orderStatus> | 'all';

const pageSize = 25;
const day = 86_400_000;
const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
const timeLabel = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const ranges = [7, 30, 90].map(days => ({ value: String(days), label: `Last ${days} days` }));
const filters = [
  { id: 'all', title: 'All orders', Icon: List },
  { id: 'filled', title: 'Filled', Icon: Check },
  { id: 'open', title: 'Open', Icon: Clock3 },
  { id: 'canceled', title: 'Canceled', Icon: X },
  { id: 'other', title: 'Other', Icon: List },
] as const;

function groupByDay(orders: ActivityOrder[]) {
  const groups = new Map<string, ActivityOrder[]>();
  for (const order of orders) {
    const label = dateLabel.format(new Date(order.updatedAt));
    const group = groups.get(label) ?? [];
    group.push(order);
    groups.set(label, group);
  }
  return groups;
}

export default function Activity() {
  const { snapshot, pending, networkError, refresh } = useAccountSnapshot<ActivityAccount>('/api/activity');
  const [selection, select] = useState(ALL_ACCOUNTS);
  const [range, setRange] = useState('90');
  const [symbol, setSymbol] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const accounts = snapshot?.accounts ?? [];
  const selected = accounts.find(account => account.id === selection);
  const visible = selected ? [selected] : accounts;
  const cutoff = Date.now() - Number(range) * day;
  const query = symbol.trim().toUpperCase();
  const orders = visible.flatMap(account => (account.orders ?? []).map(order => ({
    ...order, account: accountLabel(account, accounts.indexOf(account)), stale: account.stale || networkError,
  }))).filter(order => Date.parse(order.updatedAt) >= cutoff && order.symbol.includes(query));
  const counts = { all: orders.length, filled: 0, open: 0, canceled: 0, other: 0 };
  for (const order of orders) counts[orderStatus(order.state)] += 1;
  const matching = orders.filter(order => filter === 'all' || orderStatus(order.state) === filter)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id));
  const pages = Math.max(1, Math.ceil(matching.length / pageSize));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * pageSize;
  const days = groupByDay(matching.slice(start, start + pageSize));

  const stale = networkError || visible.some(account => account.stale);
  const loading = pending && !snapshot && !networkError;
  const available = visible.some(account => account.orders !== null);
  const lastUpdated = visible.flatMap(account => account.updatedAt ? [account.updatedAt] : []).sort()[0] ?? null;
  const message = networkError ? 'The local connection dropped. Try refreshing.'
    : snapshot?.error ? connectionErrors[snapshot.error]
    : stale ? 'Some accounts could not be refreshed. Available orders may show previous statuses.'
    : null;

  return (
    <>
      <AccountHeader title="Activity" description="Equity orders and fills across your Robinhood accounts."
        accounts={accounts} selected={selected?.id} onSelect={id => { select(id); setPage(1); }} pending={pending} refresh={refresh} />
      <Freshness pending={pending} loading={loading} warning={stale || Boolean(snapshot?.error)} updatedAt={lastUpdated} />
      {message && <Notice>{message}</Notice>}
      <section className="accounts-panel activity-panel" aria-labelledby="activity-heading" aria-busy={loading}>
        <div className="panel-heading activity-heading">
          <h2 id="activity-heading">Order history</h2>
          <div className="activity-controls">
            <TextInput label="Filter by symbol" isLabelHidden placeholder="Filter by symbol" startIcon={<Search size={15} />}
              size="lg" width={176} value={symbol} hasClear onChange={value => { setSymbol(value); setPage(1); }} />
            <AppSelector label="Date range" hideLabel icon={<CalendarDays size={15} aria-hidden />} options={ranges} value={range} width={156}
              onChange={value => { setRange(value); setPage(1); }} />
          </div>
        </div>
        <div className="activity-filters" role="group" aria-label="Filter by order status">
          {filters.filter(({ id }) => id !== 'other' || counts.other > 0 || filter === 'other').map(({ id, title, Icon }) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => { setFilter(id); setPage(1); }}>
              <Icon size={15} aria-hidden="true" />{title}<span>{available ? counts[id] : '—'}</span>
            </button>
          ))}
        </div>
        {matching.length ? (
          <>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Equity order timeline">
              <table className="activity-table">
                <thead>
                  <tr>
                    <th scope="col">Order</th>
                    <th scope="col">Account</th>
                    <th scope="col">Status</th>
                    <th scope="col">Filled / ordered</th>
                    <th scope="col">Avg. fill price</th>
                    <th scope="col">Updated</th>
                  </tr>
                </thead>
                {[...days].map(([date, entries]) => (
                  <tbody key={date}>
                    <tr className="activity-date"><th colSpan={6} scope="rowgroup">{date}</th></tr>
                    {entries.map(order => <OrderRow key={order.id} order={order} />)}
                  </tbody>
                ))}
              </table>
            </div>
            <div className="activity-pagination">
              <p role="status">{start + 1}–{Math.min(start + pageSize, matching.length)} of {matching.length} orders</p>
              {pages > 1 && <div>
                <Button variant="secondary" label="Previous" isDisabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} />
                <Button variant="secondary" label="Next" isDisabled={currentPage === pages} onClick={() => setPage(currentPage + 1)} />
              </div>}
            </div>
          </>
        ) : (
          loading ? <LoadingPane label="Loading activity…" /> : <p className="empty">{available ? 'No orders match this view.' : 'Order history is unavailable.'}</p>
        )}
      </section>
    </>
  );
}

function OrderRow({ order }: { order: ActivityOrder }) {
  const side = typeLabel(order.side);
  const Icon = order.side === 'buy' ? ArrowDownLeft : order.side === 'sell' ? ArrowUpRight : List;
  const filled = order.filledQuantity === null ? '—' : formatQuantity(Number(order.filledQuantity));
  const quantity = order.quantity === null ? '—' : formatQuantity(Number(order.quantity));
  return (
    <tr className="activity-row">
      <th scope="row">
        <div className="holding-asset">
          <span className={`account-icon order-side-${order.side}`}><Icon size={17} aria-hidden="true" /></span>
          <div>
            <span className="account-name">{order.symbol}</span>
            <small>{[side, typeLabel(order.type)].filter(Boolean).join(' · ') || 'Equity order'}</small>
          </div>
        </div>
      </th>
      <td>{order.account}{order.stale && <small className="activity-stale">Previous data</small>}</td>
      <td><span className={`order-status order-status-${orderStatus(order.state)}`}>{statusLabel(order)}</span></td>
      <td><strong>{filled}</strong><span className="quantity-divider"> / </span>{quantity}</td>
      <td>{formatMoney(order.averageFillPrice)}</td>
      <td><time dateTime={order.updatedAt}>{timeLabel.format(new Date(order.updatedAt))}</time></td>
    </tr>
  );
}
