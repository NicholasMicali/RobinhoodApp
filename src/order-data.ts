import { typeLabel } from './portfolio';

export type Order = {
  id: string;
  symbol: string;
  type: string | null;
  side: string | null;
  state: string | null;
  quantity: string | null;
  filledQuantity: string | null;
  averageFillPrice: string | null;
  updatedAt: string;
};
type Status = 'filled' | 'open' | 'canceled' | 'other';
const openStates = new Set(['queued', 'unconfirmed', 'confirmed', 'partially_filled', 'open', 'pending', 'pending_cancel', 'pending_cancellation', 'triggered']);

export function orderStatus(state: string | null): Status {
  if (state === 'filled') return 'filled';
  if (state === 'cancelled' || state === 'canceled') return 'canceled';
  return state && openStates.has(state) ? 'open' : 'other';
}

export function statusLabel(order: Order) {
  const status = orderStatus(order.state);
  if (status === 'filled') return 'Filled';
  if (status === 'canceled') return 'Canceled';
  if (status === 'open' && Number(order.filledQuantity) > 0) return 'Partially filled';
  return typeLabel(order.state) || 'Unknown';
}
