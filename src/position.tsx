import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Bitcoin, Building2, RefreshCw } from 'lucide-react';
import type { Asset } from './assets';
import { formatQuantity } from './holding-data';
import { type Order, orderStatus, statusLabel } from './order-data';
import { accountLabel, formatGain, formatMoney, type AccountIdentity, typeLabel, useAccountSnapshot } from './portfolio';
import { connectionErrors, Freshness, Notice } from './workspace';

type Holding = {
  quantity: string; costBasis: string | null; marketValue: string | null;
  gain: string | null; heldForSell: string | null;
};
type DetailAccount = AccountIdentity & {
  detail: {
    holding: Holding | null; positionAvailable: boolean; orders: Order[] | null;
    realized: string | null; price: string | null;
  } | null;
};

const orderPageSize = 12;
const orderTime = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
});
const smallPrice = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 10,
});

function unitPrice(value: string | null) {
  return value !== null && Number(value) < 1 ? smallPrice.format(Number(value)) : formatMoney(value);
}

function sumAvailable(values: (string | null)[]) {
  if (!values.length || values.some(value => value === null)) return null;
  return values.reduce<number>((sum, value) => sum + Number(value), 0);
}

function quantity(value: string | number | null) {
  return value === null ? '—' : formatQuantity(Number(value));
}

function Gain({ value }: { value: string | number | null }) {
  return value === null ? <span>—</span>
    : <span className={Number(value) < 0 ? 'gain-negative' : Number(value) > 0 ? 'gain-positive' : undefined}>{formatGain(Number(value))}</span>;
}

export default function Position({ asset }: { asset: Asset }) {
  const params = new URLSearchParams({ kind: asset.kind, symbol: asset.symbol });
  const { snapshot, pending, networkError, refresh } = useAccountSnapshot<DetailAccount>(`/api/position?${params}`);
  const [page, setPage] = useState(1);
  const accounts = snapshot?.accounts ?? [];
  const crypto = asset.kind === 'crypto';
  const Icon = crypto ? Bitcoin : Building2;
  const assetLabel = crypto ? 'Crypto position' : 'Equity position';
  const unitLabel = crypto ? 'Units' : 'Shares';
  const available = accounts.length > 0 && accounts.every(account => account.detail?.positionAvailable && !account.stale);
  const represented = accounts.flatMap(account => account.detail?.holding ?? []);
  const priced = represented.flatMap(holding => holding.marketValue ?? []);
  const verified = represented.flatMap(holding => holding.gain ?? []);
  const units = available ? represented.reduce((sum, holding) => sum + Number(holding.quantity), 0) : null;
  const price = accounts.find(account => !account.stale && account.detail?.price != null)?.detail?.price
    ?? accounts.find(account => account.detail?.price != null)?.detail?.price ?? null;
  const marketValue = available && priced.length === represented.length
    ? priced.reduce((sum, value) => sum + Number(value), 0) : null;
  const openGain = available ? sumAvailable(verified) : null;
  const realized = sumAvailable(accounts.map(account => account.stale ? null : account.detail?.realized ?? null));
  const heldForSell = available && crypto ? sumAvailable(represented.map(holding => holding.heldForSell)) : null;
  const currentTime = accounts.flatMap(account => account.updatedAt ? [account.updatedAt] : []).sort()[0] ?? null;
  const loading = pending && !snapshot && !networkError;
  const stale = networkError || accounts.some(account => account.stale);
  const incompletePositions = accounts.length > 0 && !available;
  const incompleteOrders = accounts.some(account => account.detail?.orders == null);
  const message = networkError ? 'The local connection dropped. Available data is from the last successful refresh.'
    : snapshot?.error ? connectionErrors[snapshot.error]
    : stale ? 'Some account data could not be refreshed. Available figures may be from a previous refresh.'
    : incompletePositions ? 'Positions are unavailable for some accounts. Combined ownership totals are unavailable.'
    : null;

  const orders = accounts.flatMap((account, index) => (account.detail?.orders ?? []).map(order => ({
    ...order, account: accountLabel(account, index), stale: account.stale || networkError,
  }))).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id));
  const maxPage = Math.max(1, Math.ceil(orders.length / orderPageSize));
  const currentPage = Math.min(page, maxPage);
  const start = (currentPage - 1) * orderPageSize;

  return (
    <>
      <header className="page-header position-header">
        <div className="position-identity">
          <span className={`account-icon asset-${asset.kind}`}><Icon size={22} aria-hidden="true" /></span>
          <div><h1>{asset.symbol}</h1><p>{assetLabel} · All accounts</p></div>
        </div>
        <div className="page-actions">
          <Button label="Refresh" icon={<RefreshCw size={15} />} size="lg" isLoading={pending} onClick={refresh} />
        </div>
      </header>
      <Freshness pending={pending} loading={loading} warning={stale || incompletePositions || Boolean(snapshot?.error)} updatedAt={currentTime} />
      {message && <Notice>{message}</Notice>}
      <section className="position-summary" aria-label="Asset metrics" aria-busy={loading}>
        <div className="holdings-scope position-value">
          <div className="hero-decoration" aria-hidden="true"><i /><i /><i /></div>
          <div className="hero-inner">
            <h2>Market value</h2>
            <div className="performance-value">{formatMoney(marketValue)}</div>
            <span className="holdings-scope-label">{quantity(units)} {crypto ? asset.symbol : 'shares'} across your accounts</span>
          </div>
        </div>
        <div className="position-metrics">
          <PositionMetric title={crypto ? 'Mark price' : 'Last trade price'} value={unitPrice(price)} />
          {crypto ? <PositionMetric title="Units held for orders" value={quantity(heldForSell)} />
            : <PositionMetric title="Est. unrealized P&L" value={<Gain value={openGain} />}
              description={available && represented.length ? `${verified.length} of ${represented.length} accounts with open positions verified` : undefined} />}
          <PositionMetric title="Realized trade P&L" value={<Gain value={realized} />} description="Last 3 months" />
        </div>
      </section>
      <section className="accounts-panel" aria-labelledby="position-accounts">
        <div className="panel-heading">
          <div><h2 id="position-accounts">Positions by account</h2>
            <p>{crypto ? 'Crypto cost basis is currently unverified.' : 'Cost basis uses reconciled open tax lots.'}</p></div>
        </div>
        {accounts.length ? (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Position balances by account">
            <table className="position-table">
              <thead><tr>
                <th scope="col">Account</th><th scope="col">{unitLabel}</th><th scope="col">Market value</th>
                {crypto ? <th scope="col">Units held for orders</th>
                  : <><th scope="col">Verified cost basis</th><th scope="col">Est. unrealized P&amp;L</th></>}
                <th scope="col">Realized P&amp;L · 3 mo.</th>
              </tr></thead>
              <tbody>{accounts.map((account, index) => {
                const holding = account.detail?.holding;
                const hint = account.stale ? 'Previous data' : !account.detail?.positionAvailable ? 'Position unavailable'
                  : !holding ? 'No open position' : holding.costBasis === null && !crypto ? 'Cost basis unverified' : '';
                return <tr key={account.id}>
                  <th scope="row"><div className="performance-row-label"><span className="account-name">{accountLabel(account, index)}</span>{hint && <small>{hint}</small>}</div></th>
                  <td>{holding ? quantity(holding.quantity) : account.detail?.positionAvailable ? '0' : '—'}</td>
                  <td className="primary-number">{formatMoney(holding?.marketValue)}</td>
                  {crypto ? <td>{quantity(holding?.heldForSell ?? null)}</td>
                    : <><td>{formatMoney(holding?.costBasis)}</td><td><Gain value={holding?.gain ?? null} /></td></>}
                  <td><Gain value={account.detail?.realized ?? null} /></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        ) : <p className="empty">{loading ? 'Loading account positions…' : 'Account data is unavailable.'}</p>}
      </section>
      <section className="accounts-panel" aria-labelledby="position-orders">
        <div className="panel-heading"><div><h2 id="position-orders">Related orders</h2><p>Last 90 days · All accounts</p></div></div>
        {incompleteOrders && !loading && <p className="performance-note">Order history is unavailable for some accounts.</p>}
        {orders.length ? <>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Related orders">
            <table className="position-table position-orders-table">
              <thead><tr><th scope="col">Order</th><th scope="col">Account</th><th scope="col">Status</th><th scope="col">Filled / ordered</th><th scope="col">Avg. fill price</th></tr></thead>
              <tbody>{orders.slice(start, start + orderPageSize).map(order => (
                <tr key={order.id}>
                  <th scope="row"><div className="performance-row-label">
                    <span className="account-name">{[typeLabel(order.side), typeLabel(order.type)].filter(Boolean).join(' · ') || 'Order'}</span>
                    <small><time dateTime={order.updatedAt}>{orderTime.format(new Date(order.updatedAt))}</time></small>
                  </div></th>
                  <td>{order.account}{order.stale && <small className="activity-stale">Previous data</small>}</td>
                  <td><span className={`order-status order-status-${orderStatus(order.state)}`}>{statusLabel(order)}</span></td>
                  <td>{quantity(order.filledQuantity)} / {quantity(order.quantity)}</td>
                  <td className="primary-number">{unitPrice(order.averageFillPrice)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {maxPage > 1 && <div className="activity-pagination">
            <p role="status">{start + 1}–{Math.min(start + orderPageSize, orders.length)} of {orders.length} orders</p>
            <div><Button label="Previous" isDisabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} />
              <Button label="Next" isDisabled={currentPage === maxPage} onClick={() => setPage(currentPage + 1)} /></div>
          </div>}
        </> : <p className="empty">{loading ? 'Loading orders…' : incompleteOrders || !accounts.length ? 'Related order history is unavailable.' : 'No related orders in this period.'}</p>}
      </section>
    </>
  );
}

function PositionMetric({ title, value, description }: { title: string; value: React.ReactNode; description?: string }) {
  return <div className="position-metric"><h2>{title}</h2><strong>{value}</strong>{description && <small>{description}</small>}</div>;
}
